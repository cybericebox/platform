package event

import (
	"context"

	"github.com/gofrs/uuid"
)

// BoardTaskMedia is what the whole board shows inside the page for one task: the answer the narrow check must equal.
func BoardTaskMedia(ctx context.Context, u *EventUseCase, eventID, userID, challengeID uuid.UUID) ([]uuid.UUID, error) {
	_, views, err := u.ownBoard(ctx, eventID, userID, false)
	if err != nil {
		return nil, err
	}
	view, _ := boardChallenge(views, challengeID)
	return view.Media, nil
}

// NarrowTaskMedia is the check the media route makes.
func NarrowTaskMedia(ctx context.Context, u *EventUseCase, eventID, userID, challengeID uuid.UUID) ([]uuid.UUID, error) {
	return u.ownTaskMedia(ctx, eventID, userID, challengeID)
}
