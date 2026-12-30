package mailUseCase_test

import (
	"context"
	"errors"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/require"
	"go.uber.org/mock/gomock"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	postgresMocks "github.com/cybericebox/platform/backend/internal/delivery/repository/postgres/mocks"
	eventJournalModel "github.com/cybericebox/platform/backend/internal/model/eventJournal"
	notificationModel "github.com/cybericebox/platform/backend/internal/model/notification"
	mailUseCase "github.com/cybericebox/platform/backend/internal/useCase/mail"
)

type resender struct{ sent []uuid.UUID }

func (r *resender) ResendDispatch(_ context.Context, id uuid.UUID) error {
	r.sent = append(r.sent, id)
	return nil
}

func TestResendEventMail_OnlyFailedMessagesOfThisEventWithoutSecrets(t *testing.T) {
	ctx := context.Background()
	eventID, other, actor := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	repo := postgresMocks.NewMockQuerier(gomock.NewController(t))
	rows := map[uuid.UUID]postgres.GetDispatchRow{}
	targets := map[uuid.UUID]string{}
	add := func(scope *uuid.UUID, typ, status, target string) uuid.UUID {
		id := uuid.Must(uuid.NewV7())
		row := postgres.GetDispatchRow{ID: id, NotificationType: typ, Status: status}
		if scope != nil {
			row.ScopeEventID = uuid.NullUUID{UUID: *scope, Valid: true}
		}
		rows[id], targets[id] = row, target
		return id
	}
	failed := add(&eventID, "participant.event.finished", "done", "error")
	foreign := add(&other, "participant.event.finished", "done", "error")
	platform := add(nil, "password_reset", "done", "error")
	invitation := add(&eventID, "participant.invitation.sent", "done", "error")
	skipped := add(&eventID, "participant.event.finished", "done", "skipped")
	queued := add(&eventID, "participant.event.finished", "pending", "error")
	missing := uuid.Must(uuid.NewV7())
	repo.EXPECT().GetDispatch(gomock.Any(), gomock.Any()).DoAndReturn(func(_ context.Context, id uuid.UUID) (postgres.GetDispatchRow, error) {
		row, ok := rows[id]
		if !ok {
			return row, pgx.ErrNoRows
		}
		return row, nil
	}).AnyTimes()
	repo.EXPECT().ListDispatchTargets(gomock.Any(), gomock.Any()).DoAndReturn(func(_ context.Context, id uuid.UUID) ([]postgres.NotificationDispatchTarget, error) {
		return []postgres.NotificationDispatchTarget{{DispatchID: id, Channel: "email", Status: targets[id]}}, nil
	}).AnyTimes()
	var written []postgres.CreateEventJournalEntryParams
	repo.EXPECT().CreateEventJournalEntry(gomock.Any(), gomock.Any()).DoAndReturn(func(_ context.Context, p postgres.CreateEventJournalEntryParams) error {
		written = append(written, p)
		return nil
	}).AnyTimes()

	uc := mailUseCase.NewMailUseCase(mailUseCase.Dependencies{Repo: repo})
	send := &resender{}
	uc.SetResender(send)
	results := uc.ResendEventMail(ctx, eventID, actor, []uuid.UUID{failed, foreign, platform, invitation, skipped, queued, missing, failed})
	require.Len(t, results, 7, "one per distinct id")
	require.NoError(t, results[0].Err)
	for i, want := range []error{
		notificationModel.ErrDispatchNotFound.Err(), notificationModel.ErrDispatchNotFound.Err(), notificationModel.ErrDispatchNotResendable.Err(),
		notificationModel.ErrDispatchNotFailed.Err(), notificationModel.ErrDispatchNotFailed.Err(), notificationModel.ErrDispatchNotFound.Err(),
	} {
		require.True(t, errors.Is(results[i+1].Err, want), "result %d: %v", i+1, results[i+1].Err)
	}
	require.Equal(t, []uuid.UUID{failed}, send.sent)
	require.Len(t, written, 1)
	require.Equal(t, eventJournalModel.ActionMailResent, written[0].Action)
	require.Equal(t, eventID, written[0].EventID)
}
