package event

import (
	"context"
	"math/rand/v2"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/model"
)

// finishWait is how long an answer pauses before it looks again whether the finish by hand is written.
const finishWait = 25 * time.Millisecond

// answerUnit opens the transaction of an answer or a hint and takes the lock a finish by hand waits for, before anything is
// read. While the event is being finished no connection is held: the transaction ends and is opened again after a pause, so
// everybody who answers at that moment does not fill the pool. Everything after this is read through the transaction.
func (u *EventUseCase) answerUnit(ctx context.Context, eventID uuid.UUID) (context.Context, IRepository, postgres.UoW, error) {
	for {
		txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
		if err != nil {
			return nil, nil, nil, err
		}
		locked, err := eventRepo.New(txRepo).TryLockAnswersShared(txCtx, eventID)
		if err != nil {
			_ = unit.Restore()
			return nil, nil, nil, model.ErrPlatform.WithError(err).WithMessage("Failed to lock the finish of the event").Err()
		}
		if locked {
			return txCtx, txRepo, unit, nil
		}
		_ = unit.Restore()
		select {
		case <-ctx.Done():
			return nil, nil, nil, ctx.Err()
		case <-time.After(finishWait + rand.N(finishWait)):
		}
	}
}
