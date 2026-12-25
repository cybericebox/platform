package assistant

import (
	"context"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/model"
	assistantModel "github.com/cybericebox/platform/backend/internal/model/assistant"
)

// SaveNone is the state of a session with no save to speak of: never asked, or asked by a request that died.
const SaveNone assistantModel.SaveState = "none"

// SaveStatus is where the save of a session stands: the failure's code when it failed, the module when it is done.
type SaveStatus struct {
	State      assistantModel.SaveState
	Code       int
	ExerciseID uuid.UUID
}

// SaveStatus reads the stored save of the author's own session, so a page opened again shows what still runs. It asks the
// brain nothing and changes nothing. A session of another author is not found, as for every route of a session.
func (u *UseCase) SaveStatus(ctx context.Context, author uuid.UUID, sessionID string) (SaveStatus, error) {
	none := SaveStatus{State: SaveNone}
	if u.saves == nil {
		return SaveStatus{}, assistantModel.ErrAssistantUnavailable.Err()
	}
	if u.sessions != nil {
		_, found, err := u.sessions.Endpoint(ctx, author, sessionID)
		if err != nil {
			return SaveStatus{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read where the assistant session is served").Err()
		}
		if !found {
			return SaveStatus{}, assistantModel.ErrAssistantNotFound.Err()
		}
	}
	rec, found, err := u.saves.Get(ctx, sessionID, author)
	if err != nil {
		return SaveStatus{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read the assistant save").Err()
	}
	if !found {
		return none, nil
	}
	switch rec.State {
	case assistantModel.SaveDone:
		return SaveStatus{State: rec.State, ExerciseID: rec.ExerciseID}, nil
	case assistantModel.SaveFailed:
		return SaveStatus{State: rec.State, Code: rec.FailureCode}, nil
	}
	// A claim without a job whose lease ended belongs to a request that died: the next save starts again.
	if rec.JobID == uuid.Nil && !u.now().Before(rec.ClaimedAt.Add(claimLease)) {
		return none, nil
	}
	return SaveStatus{State: assistantModel.SavePending}, nil
}
