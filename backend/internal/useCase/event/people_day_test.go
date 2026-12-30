package event_test

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/stretchr/testify/require"
	"go.uber.org/mock/gomock"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	postgresMocks "github.com/cybericebox/platform/backend/internal/delivery/repository/postgres/mocks"
	eventManagerModel "github.com/cybericebox/platform/backend/internal/model/eventManager"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
	event "github.com/cybericebox/platform/backend/internal/useCase/event"
)

// recordingSetupTokens stands for the setup-link store: it records what it was asked for.
type recordingSetupTokens struct {
	issued  []time.Duration
	forUser []uuid.UUID
	revoked []uuid.UUID
}

func (r *recordingSetupTokens) GenerateSetupToken(_ context.Context, userID uuid.UUID, ttl time.Duration) (string, error) {
	r.issued = append(r.issued, ttl)
	r.forUser = append(r.forUser, userID)
	return "one-time-secret", nil
}

func (r *recordingSetupTokens) Revoke(_ context.Context, userID uuid.UUID) error {
	r.revoked = append(r.revoked, userID)
	return nil
}

// journalRecorder keeps what the use case writes to the event journal.
type journalRecorder struct {
	entries []postgres.CreateEventJournalEntryParams
}

// ---- replacing a person in a team ----

type replaceFixture struct {
	newID   uuid.UUID
	q       *postgresMocks.MockQuerier
	uc      *event.EventUseCase
	unit    *testUoW
	infra   *recordingLabClientInfra
	tokens  *recordingSetupTokens
	log     *journalRecorder
	eventID uuid.UUID
	teamID  uuid.UUID
	oldID   uuid.UUID
	byID    uuid.UUID
}

func newReplaceFixture(t *testing.T, formed bool, captainIsOld bool) *replaceFixture {
	t.Helper()
	q := newFormGateMockWithoutJournal(gomock.NewController(t))
	f := &replaceFixture{
		q: q, unit: &testUoW{}, infra: &recordingLabClientInfra{}, tokens: &recordingSetupTokens{}, log: &journalRecorder{},
		eventID: uuid.Must(uuid.NewV7()), teamID: uuid.Must(uuid.NewV7()), oldID: uuid.Must(uuid.NewV7()), byID: uuid.Must(uuid.NewV7()),
	}
	f.uc = event.NewEventUseCase(event.Dependencies{
		Repo: q, UoW: testUnitOfWorker{repo: q, unit: f.unit}, Infra: f.infra, EventDomain: "example.test", IDHost: "id.example.test", SetupTokens: f.tokens,
	})
	q.EXPECT().CreateEventJournalEntry(gomock.Any(), gomock.Any()).DoAndReturn(func(_ context.Context, p postgres.CreateEventJournalEntryParams) error {
		f.log.entries = append(f.log.entries, p)
		return nil
	}).AnyTimes()
	now := time.Now().UTC()
	captain := uuid.Must(uuid.NewV7())
	role := participantModel.TeamRoleMember
	if captainIsOld {
		captain, role = f.oldID, participantModel.TeamRoleCaptain
	}
	team := postgres.EventTeam{ID: f.teamID, EventID: f.eventID, Name: "Blue Team", CaptainID: captain, MemberCount: 3, CreatedAt: now, UpdatedAt: now}
	if formed {
		team.FormedAt = pgtype.Timestamptz{Time: now, Valid: true}
	}
	q.EXPECT().GetEventTeamByID(gomock.Any(), postgres.GetEventTeamByIDParams{ID: f.teamID, EventID: f.eventID}).Return(team, nil).AnyTimes()
	q.EXPECT().GetEventParticipant(gomock.Any(), postgres.GetEventParticipantParams{EventID: f.eventID, UserID: f.oldID}).Return(postgres.EventParticipant{
		EventID: f.eventID, UserID: f.oldID, Status: int16(participantModel.StatusApproved), CreatedAt: now,
		TeamID: uuid.NullUUID{UUID: f.teamID, Valid: true}, TeamRole: pgtype.Int2{Int16: int16(role), Valid: true},
	}, nil)
	q.EXPECT().GetEventByID(gomock.Any(), f.eventID).Return(rosterOpenEventRow(f.eventID, now), nil).AnyTimes()
	q.EXPECT().GetEventConfig(gomock.Any(), f.eventID).Return(postgres.EventConfig{EventID: f.eventID, MaxTeamSize: 4, Participation: pgtype.Int2{Int16: 1, Valid: true}}, nil).AnyTimes()
	q.EXPECT().CountPendingTeamInvitations(gomock.Any(), gomock.Any()).Return(int64(0), nil).AnyTimes()
	q.EXPECT().TryRemoveEventTeamMember(gomock.Any(), gomock.Any()).Return(int64(1), nil)
	q.EXPECT().ClearEventParticipantTeam(gomock.Any(), postgres.ClearEventParticipantTeamParams{
		EventID: f.eventID, UserID: f.oldID, TeamID: uuid.NullUUID{UUID: f.teamID, Valid: true},
	}).Return(int64(1), nil)
	q.EXPECT().LockEventUserAccess(gomock.Any(), gomock.Any()).Return(nil).AnyTimes()
	q.EXPECT().HasLiveEventAccessGrant(gomock.Any(), gomock.Any()).Return(false, nil).AnyTimes()
	q.EXPECT().GetEventManager(gomock.Any(), gomock.Any()).Return(postgres.GetEventManagerRow{}, pgx.ErrNoRows).AnyTimes()
	// The new person is approved and seated at once.
	q.EXPECT().UpdateEventParticipant(gomock.Any(), gomock.Any()).Return(int64(1), nil).AnyTimes()
	q.EXPECT().TryAddEventTeamMember(gomock.Any(), gomock.Any()).Return(int64(1), nil).AnyTimes()
	q.EXPECT().AssignEventParticipantTeam(gomock.Any(), gomock.Any()).Return(int64(1), nil).AnyTimes()
	return f
}

func (f *replaceFixture) expectNewAccount(t *testing.T, email string, existing *postgres.User) uuid.UUID {
	t.Helper()
	newID := uuid.Must(uuid.NewV7())
	if existing != nil {
		newID = existing.ID
		f.newID = existing.ID
		f.q.EXPECT().GetUserByEmail(gomock.Any(), email).Return(*existing, nil)
	} else {
		f.q.EXPECT().GetUserByEmail(gomock.Any(), email).Return(postgres.User{}, pgx.ErrNoRows)
		f.q.EXPECT().CreateUser(gomock.Any(), gomock.Any()).DoAndReturn(func(_ context.Context, p postgres.CreateUserParams) (postgres.User, error) {
			require.Equal(t, "incomplete", p.Status)
			f.newID = p.ID
			return postgres.User{ID: p.ID, Email: p.Email, Status: p.Status}, nil
		})
	}
	return newID
}

func (f *replaceFixture) expectInvite(t *testing.T, newID *uuid.UUID, ok bool) {
	t.Helper()
	f.q.EXPECT().InviteEventParticipant(gomock.Any(), gomock.Any()).DoAndReturn(func(_ context.Context, p postgres.InviteEventParticipantParams) (postgres.EventParticipant, error) {
		require.Equal(t, f.teamID, p.InvitedTeamID.UUID, "the invitation is to the same team")
		require.Equal(t, f.byID, p.InvitedBy.UUID)
		if !ok {
			return postgres.EventParticipant{}, pgx.ErrNoRows
		}
		return postgres.EventParticipant{EventID: f.eventID, UserID: p.UserID, Status: 1, Invited: true, InvitedTeamID: p.InvitedTeamID, InvitedToTeam: true}, nil
	})
}

func TestReplaceTeamMember_PutsANewPersonInTheSamePlaceAndCutsOffTheOldOne(t *testing.T) {
	f := newReplaceFixture(t, false, false)
	newID := f.expectNewAccount(t, "new@example.test", nil)
	f.expectInvite(t, &newID, true)

	result, err := f.uc.ReplaceTeamMember(context.Background(), f.eventID, f.teamID, f.oldID, f.byID, event.ReplaceMemberInput{Email: " New@Example.test ", FirstName: "Nina", NoEmail: true})
	require.NoError(t, err)
	require.True(t, f.unit.saved)
	require.NotEqual(t, uuid.Nil, result.UserID)
	require.False(t, result.Captain)
	require.Len(t, f.infra.deleted, 1, "the old person's lab client goes at once")
	require.Equal(t, []uuid.UUID{f.oldID}, f.tokens.revoked, "a link the old person still held is dead")
	require.Len(t, f.log.entries, 1)
	require.Equal(t, "participant.replaced", f.log.entries[0].Action)
	require.Equal(t, f.oldID, f.log.entries[0].ObjectID.UUID)
	require.Equal(t, f.byID, f.log.entries[0].ActorID.UUID)
	for _, fact := range [][]byte{f.log.entries[0].Before, f.log.entries[0].After} {
		var facts map[string]any
		require.NoError(t, json.Unmarshal(fact, &facts))
		for k := range facts {
			require.NotContains(t, []string{"email", "name", "first_name", "last_name"}, k, "the log holds ids, never an address or a name")
		}
	}
}

func TestReplaceTeamMember_TheCaptainsPlaceGoesToTheNewPerson(t *testing.T) {
	f := newReplaceFixture(t, false, true)
	newID := f.expectNewAccount(t, "new@example.test", nil)
	f.expectInvite(t, &newID, true)
	f.q.EXPECT().UpdateEventTeam(gomock.Any(), gomock.Any()).DoAndReturn(func(_ context.Context, a postgres.UpdateEventTeamParams) (int64, error) {
		require.Equal(t, f.newID, a.CaptainID, "the new person is the captain on accepting")
		require.NotEqual(t, f.oldID, a.CaptainID)
		return 1, nil
	})

	result, err := f.uc.ReplaceTeamMember(context.Background(), f.eventID, f.teamID, f.oldID, f.byID, event.ReplaceMemberInput{Email: "new@example.test", NoEmail: true})
	require.NoError(t, err)
	require.True(t, result.Captain)
	require.Equal(t, f.newID, result.UserID)
}

func TestReplaceTeamMember_AMemberOfAFormedTeamLeavesTheEvent(t *testing.T) {
	f := newReplaceFixture(t, true, false)
	newID := f.expectNewAccount(t, "new@example.test", nil)
	f.expectInvite(t, &newID, true)
	f.q.EXPECT().RemoveEventParticipantFromEvent(gomock.Any(), gomock.Any()).DoAndReturn(func(_ context.Context, a postgres.RemoveEventParticipantFromEventParams) (int64, error) {
		require.Equal(t, f.oldID, a.UserID)
		return 1, nil
	})
	_, err := f.uc.ReplaceTeamMember(context.Background(), f.eventID, f.teamID, f.oldID, f.byID, event.ReplaceMemberInput{Email: "new@example.test", NoEmail: true})
	require.NoError(t, err)
	require.True(t, f.unit.saved)
}

// An existing account is not touched: the invitation goes to it, nothing of it is written (any other call fails the mock).
func TestReplaceTeamMember_AnExistingAccountIsInvitedAndNotChanged(t *testing.T) {
	f := newReplaceFixture(t, false, false)
	existing := &postgres.User{ID: uuid.Must(uuid.NewV7()), Email: "old-friend@example.test", Status: "active", FirstName: "Real", LastName: "Name"}
	f.expectNewAccount(t, "old-friend@example.test", existing)
	f.expectInvite(t, nil, true)
	// The names sent with the request do not overwrite the account's: no UpdateUser is expected.
	result, err := f.uc.ReplaceTeamMember(context.Background(), f.eventID, f.teamID, f.oldID, f.byID, event.ReplaceMemberInput{
		Email: "old-friend@example.test", FirstName: "Other", LastName: "Person", NoEmail: true,
	})
	require.NoError(t, err)
	require.Equal(t, existing.ID, result.UserID)
}

// Whether the address has an account is not in the answer: the same fields, the same shape.
func TestReplaceTeamMember_TheAnswerDoesNotTellIfTheAddressHadAnAccount(t *testing.T) {
	fresh, known := newReplaceFixture(t, false, false), newReplaceFixture(t, false, false)
	freshID := fresh.expectNewAccount(t, "a@example.test", nil)
	fresh.expectInvite(t, &freshID, true)
	known.expectNewAccount(t, "a@example.test", &postgres.User{ID: uuid.Must(uuid.NewV7()), Email: "a@example.test", Status: "active"})
	known.expectInvite(t, nil, true)
	in := event.ReplaceMemberInput{Email: "a@example.test", NoEmail: true}

	a, errA := fresh.uc.ReplaceTeamMember(context.Background(), fresh.eventID, fresh.teamID, fresh.oldID, fresh.byID, in)
	b, errB := known.uc.ReplaceTeamMember(context.Background(), known.eventID, known.teamID, known.oldID, known.byID, in)
	require.NoError(t, errA)
	require.NoError(t, errB)
	require.Equal(t, a.Captain, b.Captain)
	require.Equal(t, a.Accepted, b.Accepted)
	require.NotEqual(t, uuid.Nil, a.UserID)
	require.NotEqual(t, uuid.Nil, b.UserID)
}

// A person who is already in the event is moved, not replaced in; a blocked account answers like any other failure.
func TestReplaceTeamMember_RefusesWhatItCannotDo(t *testing.T) {
	t.Run("already in the event", func(t *testing.T) {
		f := newReplaceFixture(t, false, false)
		f.expectNewAccount(t, "in@example.test", &postgres.User{ID: uuid.Must(uuid.NewV7()), Email: "in@example.test", Status: "active"})
		f.expectInvite(t, nil, false)
		// Not somebody who was removed: nothing to bring back.
		f.q.EXPECT().ReaddEventParticipant(gomock.Any(), gomock.Any()).Return(postgres.EventParticipant{}, pgx.ErrNoRows)
		_, err := f.uc.ReplaceTeamMember(context.Background(), f.eventID, f.teamID, f.oldID, f.byID, event.ReplaceMemberInput{Email: "in@example.test", NoEmail: true})
		require.ErrorIs(t, err, participantModel.ErrAlreadyParticipant.Err())
		require.False(t, f.unit.saved, "nothing of it is kept: the old person is still in the team")
	})
	t.Run("blocked account", func(t *testing.T) {
		f := newReplaceFixture(t, false, false)
		f.expectNewAccount(t, "blocked@example.test", &postgres.User{ID: uuid.Must(uuid.NewV7()), Email: "blocked@example.test", Status: "blocked"})
		_, err := f.uc.ReplaceTeamMember(context.Background(), f.eventID, f.teamID, f.oldID, f.byID, event.ReplaceMemberInput{Email: "blocked@example.test", NoEmail: true})
		require.ErrorIs(t, err, participantModel.ErrInvitationRequired.Err())
		require.NotContains(t, err.Error(), "cannot be invited", "no word about the account")
		require.False(t, f.unit.saved)
	})
	t.Run("event staff", func(t *testing.T) {
		q := newFormGateMock(gomock.NewController(t))
		unit := &testUoW{}
		uc := event.NewEventUseCase(event.Dependencies{Repo: q, UoW: testUnitOfWorker{repo: q, unit: unit}})
		eventID, teamID, oldID, by, helper := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
		now := time.Now().UTC()
		q.EXPECT().GetEventTeamByID(gomock.Any(), gomock.Any()).Return(postgres.EventTeam{ID: teamID, EventID: eventID, CaptainID: uuid.Must(uuid.NewV7()), MemberCount: 3, CreatedAt: now, UpdatedAt: now}, nil).AnyTimes()
		q.EXPECT().GetEventParticipant(gomock.Any(), gomock.Any()).Return(postgres.EventParticipant{EventID: eventID, UserID: oldID, Status: int16(participantModel.StatusApproved), TeamID: uuid.NullUUID{UUID: teamID, Valid: true}, TeamRole: pgtype.Int2{Int16: 2, Valid: true}}, nil)
		q.EXPECT().GetEventByID(gomock.Any(), eventID).Return(rosterOpenEventRow(eventID, now), nil).AnyTimes()
		q.EXPECT().GetEventConfig(gomock.Any(), eventID).Return(postgres.EventConfig{EventID: eventID, MaxTeamSize: 4}, nil).AnyTimes()
		q.EXPECT().CountPendingTeamInvitations(gomock.Any(), gomock.Any()).Return(int64(0), nil).AnyTimes()
		q.EXPECT().TryRemoveEventTeamMember(gomock.Any(), gomock.Any()).Return(int64(1), nil)
		q.EXPECT().ClearEventParticipantTeam(gomock.Any(), gomock.Any()).Return(int64(1), nil)
		q.EXPECT().GetUserByEmail(gomock.Any(), "helper@example.test").Return(postgres.User{ID: helper, Email: "helper@example.test", Status: "active"}, nil)
		q.EXPECT().LockEventUserAccess(gomock.Any(), gomock.Any()).Return(nil)
		q.EXPECT().HasLiveEventAccessGrant(gomock.Any(), gomock.Any()).Return(false, nil).AnyTimes()
		q.EXPECT().GetEventManager(gomock.Any(), postgres.GetEventManagerParams{EventID: eventID, UserID: helper}).Return(postgres.GetEventManagerRow{EventID: eventID, UserID: helper, Role: int16(eventManagerModel.RoleManager)}, nil)
		_, err := uc.ReplaceTeamMember(context.Background(), eventID, teamID, oldID, by, event.ReplaceMemberInput{Email: "helper@example.test", NoEmail: true})
		require.ErrorIs(t, err, participantModel.ErrStaffCannotParticipate.Err())
		require.False(t, unit.saved)
	})
	t.Run("invalid address", func(t *testing.T) {
		q := newFormGateMock(gomock.NewController(t))
		uc := event.NewEventUseCase(event.Dependencies{Repo: q, UoW: testUnitOfWorker{repo: q, unit: &testUoW{}}})
		_, err := uc.ReplaceTeamMember(context.Background(), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), event.ReplaceMemberInput{Email: "not an address", NoEmail: true})
		require.ErrorIs(t, err, participantModel.ErrInvitationEmailInvalid.Err())
	})
}
