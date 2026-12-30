package event_test

import (
	"context"
	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5"
	"sync"
	"time"

	"go.uber.org/mock/gomock"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	postgresMocks "github.com/cybericebox/platform/backend/internal/delivery/repository/postgres/mocks"
)

// userClockMarks records, per mock, the accounts whose 30-day unconfirmed
// clock was (re)started, so tests can assert it.
var userClockMarks sync.Map

// userClockNoop lists users the clock write matches no row for (active accounts).
var userClockNoop sync.Map

func userClockMarksOf(q *postgresMocks.MockQuerier) []uuid.UUID {
	v, _ := userClockMarks.Load(q)
	ids, _ := v.([]uuid.UUID)
	return ids
}

// newFormGateMock preserves unrelated use-case fixtures: those tests do not
// describe a pending form, so their default is the non-blocking case. Gate
// behavior itself is asserted by the focused internal-package tests.
// pendingLabClientDrops is what the mock answers to the list of lab clients to drop; a test that needs some sets it and clears it.
var pendingLabClientDrops []postgres.EventLabClientDrop

func newFormGateMock(ctrl *gomock.Controller) *postgresMocks.MockQuerier {
	q := newFormGateMockWithoutJournal(ctrl)
	allowJournal(q)
	return q
}

// newQuerierMock is the mock of the queries where no answer was erased after its retention period: every read of the
// answers of people asks for that.
func newQuerierMock(ctrl *gomock.Controller) *postgresMocks.MockQuerier {
	q := postgresMocks.NewMockQuerier(ctrl)
	q.EXPECT().ListEventRegistrationErasedKeys(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
	q.EXPECT().ListEventTeamErasedKeys(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
	// No module is hidden by its setting.
	q.EXPECT().ListEventHidingModules(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
	return q
}

// newFormGateMockWithoutJournal is newFormGateMock for a test that asserts the journal entry itself.
func newFormGateMockWithoutJournal(ctrl *gomock.Controller) *postgresMocks.MockQuerier {
	q := newQuerierMock(ctrl)
	// Coming in with nothing to agree with is recorded.
	q.EXPECT().MarkEventParticipantConfirmed(gomock.Any(), gomock.Any()).Return(int64(1), nil).AnyTimes()
	// An attach or a version switch gives the tasks their value from the event's table.
	q.EXPECT().ApplyEventPointsTable(gomock.Any(), gomock.Any()).Return(int64(0), nil).AnyTimes()
	q.EXPECT().ListEventPreviewResourceHolds(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
	// The results view says whether the notice was sent and counts who gets it.
	q.EXPECT().GetResultsNotice(gomock.Any(), gomock.Any()).Return(postgres.GetResultsNoticeRow{}, pgx.ErrNoRows).AnyTimes()
	q.EXPECT().ListEffectiveEnabledSignalNotificationSubscriptions(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
	q.EXPECT().TryLockEventAnswersShared(gomock.Any(), gomock.Any()).Return(true, nil).AnyTimes()
	// No lab client waits to be dropped, unless a test says so.
	q.EXPECT().InsertLabClientDrop(gomock.Any(), gomock.Any()).Return(nil).AnyTimes()
	q.EXPECT().ApplyExpiredHiddenTeamAccess(gomock.Any()).Return(nil).AnyTimes()
	q.EXPECT().ListConfirmedEventPageGates(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
	q.EXPECT().ListLabClientDrops(gomock.Any(), gomock.Any()).DoAndReturn(func(_ context.Context, after int64) ([]postgres.EventLabClientDrop, error) {
		var page []postgres.EventLabClientDrop
		for _, drop := range pendingLabClientDrops {
			if drop.ID > after {
				page = append(page, drop)
			}
		}
		return page, nil
	}).AnyTimes()
	q.EXPECT().DeleteLabClientDrop(gomock.Any(), gomock.Any()).Return(nil).AnyTimes()
	q.EXPECT().DeleteUserVPNConfig(gomock.Any(), gomock.Any()).Return(int64(0), nil).AnyTimes()
	// Nobody was told of a role a moment ago, unless a test says so.
	q.EXPECT().HasRecentStaffNotice(gomock.Any(), gomock.Any()).Return(false, nil).AnyTimes()
	// The board reads the clock of the database (the start by the button counts by it).
	q.EXPECT().GetEventClock(gomock.Any()).DoAndReturn(func(context.Context) (time.Time, error) { return time.Now(), nil }).AnyTimes()
	// No question is withdrawn and no answer was accepted afterwards, unless a test says so.
	q.EXPECT().LockEventChallengeShared(gomock.Any(), gomock.Any()).Return(uuid.Nil, nil).AnyTimes()
	q.EXPECT().GetStandingWithdrawal(gomock.Any(), gomock.Any()).Return(postgres.GetStandingWithdrawalRow{}, pgx.ErrNoRows).AnyTimes()
	q.EXPECT().ListStandingAnswerCorrections(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
	q.EXPECT().ListWithdrawnQuestions(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
	// Existing unrelated source-change fixtures have no canonical Lab rows;
	// actual lock/terminal behavior is tested against PostgreSQL.
	q.EXPECT().LockEventForLabSourceChange(gomock.Any(), gomock.Any()).Return(uuid.Nil, nil).AnyTimes()
	q.EXPECT().LockEventTeamsForLabSourceChange(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
	q.EXPECT().LockEventTeamLabsForSourceChange(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
	q.EXPECT().LockEventTeamForLabAdmission(gomock.Any(), gomock.Any()).Return(uuid.Nil, nil).AnyTimes()
	q.EXPECT().GetEventTeamLabForChallenge(gomock.Any(), gomock.Any()).Return(postgres.EventTeamLab{}, pgx.ErrNoRows).AnyTimes()
	q.EXPECT().GetLatestEventFormVersion(gomock.Any(), gomock.Any()).
		Return(postgres.EventFormVersion{}, pgx.ErrNoRows).AnyTimes()
	q.EXPECT().GetEventParticipantFieldsMissing(gomock.Any(), gomock.Any()).Return(int32(0), nil).AnyTimes()
	q.EXPECT().GetEventTeamFieldsMissing(gomock.Any(), gomock.Any()).Return(int32(0), nil).AnyTimes()
	q.EXPECT().GetEventTeamStanding(gomock.Any(), gomock.Any()).Return(postgres.GetEventTeamStandingRow{}, nil).AnyTimes()
	q.EXPECT().GetLatestDecidedFairPlayCaseOfTeam(gomock.Any(), gomock.Any()).Return(postgres.GetLatestDecidedFairPlayCaseOfTeamRow{}, pgx.ErrNoRows).AnyTimes()
	q.EXPECT().GetEventTeamStandingForShare(gomock.Any(), gomock.Any()).Return(postgres.GetEventTeamStandingForShareRow{}, nil).AnyTimes()
	q.EXPECT().HasIncompleteRequiredEventFormDelivery(gomock.Any(), gomock.Any()).
		DoAndReturn(func(context.Context, postgres.HasIncompleteRequiredEventFormDeliveryParams) (bool, error) {
			return false, nil
		}).
		AnyTimes()
	// Nothing waits for a confirmation (the gates of the one rule of task access): no required form, no gated page.
	q.EXPECT().ListIncompleteRequiredEventFormGates(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
	q.EXPECT().ListUnconfirmedEventPageGates(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
	// No big tasks on the board unless a test describes them.
	q.EXPECT().ListTeamBigTasks(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
	q.EXPECT().ListTeamBigTaskAfter(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
	// No sensitive question unless a test describes one.
	q.EXPECT().ListEventRegistrationSensitiveKeys(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
	q.EXPECT().ListEventTeamSensitiveKeys(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
	q.EXPECT().ListEventFormSensitiveKeys(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
	// Every roster change starts with the event's team lock.
	q.EXPECT().LockEventForTeamChange(gomock.Any(), gomock.Any()).Return(uuid.Nil, nil).AnyTimes()
	stubParticipationModelReads(q)
	return q
}

// stubParticipationModelReads answers the W2 narrow reads (admission, names,
// invitation delivery) with neutral values for tests about other behavior.
func stubParticipationModelReads(q *postgresMocks.MockQuerier) {
	q.EXPECT().GetEventTeamAdmitted(gomock.Any(), gomock.Any()).Return(true, nil).AnyTimes()
	q.EXPECT().GetEventTeamFormed(gomock.Any(), gomock.Any()).Return(true, nil).AnyTimes()
	q.EXPECT().GetEventMinTeamSize(gomock.Any(), gomock.Any()).Return(int32(1), nil).AnyTimes()
	q.EXPECT().MarkEventParticipantInvitationSent(gomock.Any(), gomock.Any()).Return(int64(1), nil).AnyTimes()
	q.EXPECT().MarkUserInvitationSent(gomock.Any(), gomock.Any()).DoAndReturn(func(_ context.Context, p postgres.MarkUserInvitationSentParams) (int64, error) {
		if _, noop := userClockNoop.Load(p.ID); noop {
			return 0, nil
		}
		userClockMarks.Store(q, append(userClockMarksOf(q), p.ID))
		return 1, nil
	}).AnyTimes()
	q.EXPECT().CountPendingTeamInvitations(gomock.Any(), gomock.Any()).Return(int64(0), nil).AnyTimes()
	q.EXPECT().GetEventParticipantProfile(gomock.Any(), gomock.Any()).Return(postgres.GetEventParticipantProfileRow{FirstName: "Olena", LastName: "Koval", DisplayName: "Olena Koval"}, nil).AnyTimes()
	q.EXPECT().ListEventTeamMembers(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
	q.EXPECT().ListPendingTeamInvitations(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
}
