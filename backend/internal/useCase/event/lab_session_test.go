package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"go.uber.org/mock/gomock"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	postgresMocks "github.com/cybericebox/platform/backend/internal/delivery/repository/postgres/mocks"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
	"github.com/cybericebox/platform/backend/pkg/labaccess"
)

type recordingSessions struct{ sessions []labaccess.Session }

func (r *recordingSessions) Issue(_ context.Context, s labaccess.Session, _ time.Time) (labaccess.Link, error) {
	r.sessions = append(r.sessions, s)
	return labaccess.Link{URL: s.AccessURL + "/_auth", Grant: "jws"}, nil
}

func TestOpenOwnLabLink_IsUnavailableWithoutAnIssuer(t *testing.T) {
	ctrl := gomock.NewController(t)
	q := newFormGateMock(ctrl)
	uc := event.NewEventUseCase(event.Dependencies{Repo: q})
	if _, err := uc.OpenOwnLabLink(context.Background(), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), "web", 80); err == nil {
		t.Fatal("no issuer configured must be an explicit error, not a token")
	}
}

func TestOpenOwnLabLink_RefusesAChallengeThatIsNotPublishedForTheTeam(t *testing.T) {
	q, uc, sessions, eventID, userID, _, challengeID := openLinkFixture(t)
	q.EXPECT().GetTeamTaskAccessFacts(gomock.Any(), gomock.Any()).Return(postgres.GetTeamTaskAccessFactsRow{EventID: eventID, Readiness: 0, Published: true, StagePhase: 1, PrerequisitesSolved: true, AfterDone: true}, nil)
	if _, err := uc.OpenOwnLabLink(context.Background(), eventID, userID, challengeID, "web", 80); err == nil || len(sessions.sessions) != 0 {
		t.Fatalf("err=%v sessions=%v: a preparing task must not get a web session", err, sessions.sessions)
	}
}

func TestOpenOwnLabLink_RefusesAnUnapprovedParticipant(t *testing.T) {
	ctrl := gomock.NewController(t)
	q := newFormGateMock(ctrl)
	sessions := &recordingSessions{}
	uc := event.NewEventUseCase(event.Dependencies{Repo: q, LabSessions: sessions})
	eventID, userID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	q.EXPECT().GetEventParticipant(gomock.Any(), postgres.GetEventParticipantParams{EventID: eventID, UserID: userID}).Return(postgres.EventParticipant{EventID: eventID, UserID: userID, Status: 1, CreatedAt: time.Now()}, nil)
	if _, err := uc.OpenOwnLabLink(context.Background(), eventID, userID, uuid.Must(uuid.NewV7()), "web", 80); err == nil || len(sessions.sessions) != 0 {
		t.Fatalf("err=%v sessions=%v", err, sessions.sessions)
	}
}

func TestOpenModeratorsLabLink_IsUnavailableWithoutAnIssuer(t *testing.T) {
	ctrl := gomock.NewController(t)
	q := newFormGateMock(ctrl)
	uc := event.NewEventUseCase(event.Dependencies{Repo: q})
	if _, err := uc.OpenModeratorsLabLink(context.Background(), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), "web", 80); err == nil {
		t.Fatal("no issuer configured must be an explicit error, not a token")
	}
}

// M7: the lab link, lab status and ACL honour the same locks as the board,
// submit and files: a published team task is not enough.
func openLinkFixture(t *testing.T) (*postgresMocks.MockQuerier, *event.EventUseCase, *recordingSessions, uuid.UUID, uuid.UUID, uuid.UUID, uuid.UUID) {
	t.Helper()
	ctrl := gomock.NewController(t)
	q := newFormGateMock(ctrl)
	sessions := &recordingSessions{}
	uc := event.NewEventUseCase(event.Dependencies{Repo: q, LabSessions: sessions})
	eventID, userID, teamID, challengeID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	now := time.Now()
	q.EXPECT().GetEventParticipant(gomock.Any(), postgres.GetEventParticipantParams{EventID: eventID, UserID: userID}).Return(postgres.EventParticipant{EventID: eventID, UserID: userID, Status: 2, TeamID: uuid.NullUUID{UUID: teamID, Valid: true}, CreatedAt: now}, nil)
	q.EXPECT().GetEventByID(gomock.Any(), eventID).Return(startedEvent(eventID, now), nil)
	return q, uc, sessions, eventID, userID, teamID, challengeID
}

func TestOpenOwnLabLink_RefusesAnUnpublishedBoardChallenge(t *testing.T) {
	q, uc, sessions, eventID, userID, _, challengeID := openLinkFixture(t)
	q.EXPECT().GetTeamTaskAccessFacts(gomock.Any(), gomock.Any()).Return(postgres.GetTeamTaskAccessFactsRow{EventID: eventID, Readiness: 2, Published: false, StagePhase: 1, PrerequisitesSolved: true, AfterDone: true}, nil)
	if _, err := uc.OpenOwnLabLink(context.Background(), eventID, userID, challengeID, "web", 80); err == nil || len(sessions.sessions) != 0 {
		t.Fatalf("err=%v sessions=%v: an unpublished task must not get a lab link", err, sessions.sessions)
	}
}

func TestOpenOwnLabLink_RefusesATaskOfADetachedSet(t *testing.T) {
	q, uc, sessions, eventID, userID, _, challengeID := openLinkFixture(t)
	q.EXPECT().GetTeamTaskAccessFacts(gomock.Any(), gomock.Any()).Return(postgres.GetTeamTaskAccessFactsRow{EventID: eventID, Readiness: 2, Published: true, Detached: true, StagePhase: 1, PrerequisitesSolved: true, AfterDone: true}, nil)
	if _, err := uc.OpenOwnLabLink(context.Background(), eventID, userID, challengeID, "web", 80); err == nil || len(sessions.sessions) != 0 {
		t.Fatalf("err=%v sessions=%v: a detached set has no lab link", err, sessions.sessions)
	}
}

func TestOpenOwnLabLink_RefusesALockedPrerequisiteChallenge(t *testing.T) {
	q, uc, sessions, eventID, userID, _, challengeID := openLinkFixture(t)
	q.EXPECT().GetTeamTaskAccessFacts(gomock.Any(), gomock.Any()).Return(postgres.GetTeamTaskAccessFactsRow{EventID: eventID, Readiness: 2, Published: true, StagePhase: 1, PrerequisitesSolved: false, AfterDone: true}, nil)
	if _, err := uc.OpenOwnLabLink(context.Background(), eventID, userID, challengeID, "web", 80); err == nil || len(sessions.sessions) != 0 {
		t.Fatalf("err=%v sessions=%v: a task locked by an unsolved prerequisite has no lab link", err, sessions.sessions)
	}
}
