package auth_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"go.uber.org/mock/gomock"

	"github.com/cybericebox/backend/internal/delivery/repository/postgres"
	authModel "github.com/cybericebox/backend/internal/model/auth"
	participantModel "github.com/cybericebox/backend/internal/model/participant"
	"github.com/cybericebox/backend/internal/session"
	"github.com/cybericebox/backend/internal/useCase/auth"
)

func past() pgtype.Timestamptz {
	return pgtype.Timestamptz{Time: time.Now().Add(-time.Minute), Valid: true}
}

func ago(d time.Duration) pgtype.Timestamptz {
	return pgtype.Timestamptz{Time: time.Now().Add(-d), Valid: true}
}

func liveState() postgres.GetEventSessionStateRow {
	return postgres.GetEventSessionStateRow{
		Tag: "ctf", LifecycleConfigured: true, ParticipantStatus: int16(participantModel.StatusApproved),
		SignInCodeEnabled: true,
		FinishAt:          pgtype.Timestamptz{Time: time.Now().Add(time.Hour), Valid: true},
	}
}

// everything that keeps a person out of an event-only session: the change to a live state or account, and the error
// the issue of a session answers with.
var eventSessionRefusals = map[string]struct {
	role, status string
	state        func(*postgres.GetEventSessionStateRow)
	want         error
}{
	"platform role":    {role: "admin", want: authModel.ErrAuthEventSessionStaff.Err()},
	"super admin":      {role: "super_admin", want: authModel.ErrAuthEventSessionStaff.Err()},
	"staff somewhere":  {state: func(s *postgres.GetEventSessionStateRow) { s.IsStaff = true }, want: authModel.ErrAuthEventSessionStaff.Err()},
	"blocked":          {status: "blocked", want: authModel.ErrAuthEventSessionBlocked.Err()},
	"not in the event": {state: func(s *postgres.GetEventSessionStateRow) { s.ParticipantStatus = 0 }, want: authModel.ErrAuthEventSessionNotMember.Err()},
	"rejected or removed": {state: func(s *postgres.GetEventSessionStateRow) {
		s.ParticipantStatus = int16(participantModel.StatusRejected)
	}, want: authModel.ErrAuthEventSessionNotMember.Err()},
	"applied, not invited": {state: func(s *postgres.GetEventSessionStateRow) { s.ParticipantStatus = int16(participantModel.StatusPending) }, want: authModel.ErrAuthEventSessionNotMember.Err()},
	// Long finished: past the time an open session outlives the finish, too.
	"finished": {state: func(s *postgres.GetEventSessionStateRow) { s.FinishAt = ago(13 * time.Hour) }, want: authModel.ErrAuthEventSessionEventOver.Err()},
	"finished by hand": {state: func(s *postgres.GetEventSessionStateRow) {
		s.FinishAt, s.ManualFinishedAt = pgtype.Timestamptz{}, ago(13*time.Hour)
	}, want: authModel.ErrAuthEventSessionEventOver.Err()},
	"withdrawn":    {state: func(s *postgres.GetEventSessionStateRow) { s.WithdrawAt = past() }, want: authModel.ErrAuthEventSessionEventOver.Err()},
	"switched off": {state: func(s *postgres.GetEventSessionStateRow) { s.SignInCodeEnabled = false }, want: authModel.ErrAuthEventSessionDisabled.Err()},
	"archived":     {state: func(s *postgres.GetEventSessionStateRow) { s.ArchiveAt = past() }, want: authModel.ErrAuthEventSessionEventOver.Err()},
}

func eventPass(userID, eventID uuid.UUID) auth.SessionPass {
	ticket := session.NewTicket(uuid.Must(uuid.NewV7()), userID, time.Now(), testLifetimes)
	ticket.EventID = eventID
	return auth.SessionPass{Ticket: ticket}
}

func orDefault(v, d string) string {
	if v == "" {
		return d
	}
	return v
}

func TestLoadCaller_EventSession(t *testing.T) {
	rt := testSessions(t)
	uc, repo := sessionUC(t, rt)
	rt.Seen.SetWriter(noSeenWrites{})
	userID, eventID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	pass := eventPass(userID, eventID)
	params := postgres.GetEventSessionStateParams{UserID: userID, EventID: eventID}

	invited := liveState()
	invited.ParticipantStatus, invited.Invited = int16(participantModel.StatusPending), true
	for _, state := range []postgres.GetEventSessionStateRow{liveState(), invited} {
		repo.EXPECT().GetUserAccess(gomock.Any(), userID).Return(postgres.GetUserAccessRow{Role: "user", Status: "active"}, nil)
		repo.EXPECT().GetEventSessionState(gomock.Any(), params).Return(state, nil)
		claims, err := uc.LoadCaller(context.Background(), pass)
		if err != nil || claims.EventID != eventID || claims.EventTag != "ctf" {
			t.Fatalf("claims %+v err %v", claims, err)
		}
	}

	// Anything that no longer holds is a dead session.
	for name, c := range eventSessionRefusals {
		t.Run(name, func(t *testing.T) {
			state := liveState()
			if c.state != nil {
				c.state(&state)
			}
			status := orDefault(c.status, "active")
			repo.EXPECT().GetUserAccess(gomock.Any(), userID).Return(postgres.GetUserAccessRow{Role: orDefault(c.role, "user"), Status: status}, nil)
			if status != "blocked" { // refused before the event is read
				repo.EXPECT().GetEventSessionState(gomock.Any(), params).Return(state, nil)
			}
			if _, err := uc.LoadCaller(context.Background(), pass); !errors.Is(err, authModel.ErrAuthInvalidSession.Err()) {
				t.Fatalf("want ErrAuthInvalidSession, got %v", err)
			}
		})
	}

	repo.EXPECT().GetUserAccess(gomock.Any(), userID).Return(postgres.GetUserAccessRow{Role: "user", Status: "active"}, nil)
	repo.EXPECT().GetEventSessionState(gomock.Any(), params).Return(postgres.GetEventSessionStateRow{}, pgx.ErrNoRows)
	if _, err := uc.LoadCaller(context.Background(), pass); !errors.Is(err, authModel.ErrAuthInvalidSession.Err()) {
		t.Fatalf("event gone: %v", err)
	}
}

// An open session outlives the finish by 12 hours (results, closing forms); no session is opened after the finish.
// Withdrawal and archiving end it at once.
func TestEventSession_AfterTheFinish(t *testing.T) {
	rt := testSessions(t)
	uc, repo := sessionUC(t, rt)
	rt.Seen.SetWriter(noSeenWrites{})
	userID, eventID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	for _, c := range []struct {
		finished time.Duration
		open     bool
	}{{time.Minute, true}, {authModel.EventSessionAfterFinish - time.Minute, true}, {authModel.EventSessionAfterFinish + time.Minute, false}} {
		state := liveState()
		state.FinishAt = ago(c.finished)
		repo.EXPECT().GetUserAccess(gomock.Any(), userID).Return(postgres.GetUserAccessRow{Role: "user", Status: "active"}, nil)
		repo.EXPECT().GetEventSessionState(gomock.Any(), gomock.Any()).Return(state, nil).Times(2)
		if _, err := uc.LoadCaller(context.Background(), eventPass(userID, eventID)); (err == nil) != c.open {
			t.Errorf("finished %v ago: open session allowed %v, want %v (%v)", c.finished, err == nil, c.open, err)
		}
		repo.EXPECT().GetUserByID(gomock.Any(), userID).Return(postgres.User{ID: userID, Role: "user", Status: "active"}, nil)
		if _, err := uc.CreateEventSession(context.Background(), userID, eventID, authModel.SessionMetadata{}); !errors.Is(err, authModel.ErrAuthEventSessionEventOver.Err()) {
			t.Errorf("finished %v ago: a new session must be refused, got %v", c.finished, err)
		}
	}
}

func TestValidateSessionCookie_RefusesAnEventSession(t *testing.T) {
	rt := testSessions(t)
	uc, repo := sessionUC(t, rt)
	rt.Seen.SetWriter(noSeenWrites{})
	userID, eventID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	repo.EXPECT().GetUserAccess(gomock.Any(), userID).Return(postgres.GetUserAccessRow{Role: "user", Status: "active"}, nil)
	repo.EXPECT().GetEventSessionState(gomock.Any(), gomock.Any()).Return(liveState(), nil)
	cookie := sealTicket(t, rt, eventPass(userID, eventID).Ticket)
	if _, err := uc.ValidateSessionCookie(context.Background(), cookie); !errors.Is(err, authModel.ErrAuthEventSessionElsewhere.Err()) {
		t.Fatalf("want ErrAuthEventSessionElsewhere, got %v", err)
	}
}

// An unfinished account gets in; until it gave its name and accepted the documents the claims say so.
func TestLoadCaller_UnfinishedAccount(t *testing.T) {
	rt := testSessions(t)
	uc, repo := sessionUC(t, rt)
	rt.Seen.SetWriter(noSeenWrites{})
	userID, eventID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	for _, c := range []struct {
		first   string
		pending bool
	}{{"", true}, {"Ann", false}} { // no documents are configured here, so the name is the step
		repo.EXPECT().GetUserAccess(gomock.Any(), userID).Return(postgres.GetUserAccessRow{Role: "user", Status: "incomplete"}, nil)
		repo.EXPECT().GetEventSessionState(gomock.Any(), gomock.Any()).Return(liveState(), nil)
		repo.EXPECT().GetUserByID(gomock.Any(), userID).Return(postgres.User{ID: userID, Role: "user", Status: "incomplete",
			FirstName: c.first, LastName: "Lee"}, nil)
		claims, err := uc.LoadCaller(context.Background(), eventPass(userID, eventID))
		if err != nil || !claims.ProfileUnfinished || claims.EventStepPending != c.pending {
			t.Fatalf("name %q: claims %+v err %v", c.first, claims, err)
		}
	}
}

// The mock has no expectation for a revocation or a new session, so a refusal that reaches them fails the test.
func TestCreateEventSession_Refusals(t *testing.T) {
	for name, c := range eventSessionRefusals {
		t.Run(name, func(t *testing.T) {
			uc, repo := sessionUC(t, testSessions(t))
			userID, eventID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
			state := liveState()
			if c.state != nil {
				c.state(&state)
			}
			repo.EXPECT().GetUserByID(gomock.Any(), userID).Return(postgres.User{ID: userID, Role: orDefault(c.role, "user"), Status: orDefault(c.status, "active")}, nil)
			repo.EXPECT().GetEventSessionState(gomock.Any(), gomock.Any()).Return(state, nil)
			cookie, err := uc.CreateEventSession(context.Background(), userID, eventID, authModel.SessionMetadata{})
			if cookie != "" || !errors.Is(err, c.want) {
				t.Fatalf("want %v, got %q %v", c.want, cookie, err)
			}
		})
	}
}

// A new event session ends the earlier ones of the person at the event, carries the event in the cookie and leaves
// the normal sessions alone: nothing lists or evicts them.
func TestCreateEventSession(t *testing.T) {
	rt := testSessions(t)
	uc, repo := sessionUC(t, rt)
	userID, eventID, sessionID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	repo.EXPECT().GetUserByID(gomock.Any(), userID).Return(postgres.User{ID: userID, Role: "user", Status: "active"}, nil)
	repo.EXPECT().GetEventSessionState(gomock.Any(), gomock.Any()).Return(liveState(), nil)
	repo.EXPECT().RevokeUserEventSessions(gomock.Any(), gomock.Any()).
		DoAndReturn(func(_ context.Context, arg postgres.RevokeUserEventSessionsParams) ([]postgres.RevokeUserEventSessionsRow, error) {
			if arg.OwnerID != userID || arg.EventID != eventID {
				t.Errorf("revoked for %+v", arg)
			}
			return nil, nil
		})
	repo.EXPECT().CreateSession(gomock.Any(), gomock.Any()).
		DoAndReturn(func(_ context.Context, arg postgres.CreateSessionParams) (postgres.Session, error) {
			if arg.EventID != (uuid.NullUUID{UUID: eventID, Valid: true}) {
				t.Errorf("session event %v", arg.EventID)
			}
			return postgres.Session{ID: sessionID, UserID: userID, EventID: arg.EventID}, nil
		})
	cookie, err := uc.CreateEventSession(context.Background(), userID, eventID, authModel.SessionMetadata{})
	if err != nil {
		t.Fatal(err)
	}
	pass, err := uc.OpenSession(cookie)
	if err != nil || pass.Ticket.EventID != eventID || pass.Ticket.SessionID != sessionID {
		t.Fatalf("ticket %+v err %v", pass.Ticket, err)
	}
	// A re-issued cookie keeps the limit.
	if again := pass.Ticket.Reissue(time.Now(), testLifetimes); again.EventID != eventID {
		t.Fatal("reissue lost the event")
	}
}
