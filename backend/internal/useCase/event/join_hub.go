package event

import (
	"context"

	"github.com/gofrs/uuid"
)

// The signal of one who is not a participant yet (an application under review): their own row of the event, read for
// everybody who waits at once. It runs on the hub of the participants' signals, keyed by the user.

// JoinStampsOf reads where each of the users stands in the event; one with no row has an empty stamp.
func (u *EventUseCase) JoinStampsOf(ctx context.Context, eventID uuid.UUID, userIDs []uuid.UUID) (map[uuid.UUID]ViewerStamps, error) {
	rows, err := u.signals.Join(ctx, eventID, userIDs)
	if err != nil {
		return nil, err
	}
	out := make(map[uuid.UUID]ViewerStamps, len(userIDs))
	for _, id := range userIDs {
		out[id] = ViewerStamps{Team: opaque(rows[id])}
	}
	return out, nil
}

// WatchJoin joins the signal of the user's own application to the event: the current stamp (in Team), then the newer
// ones on the channel.
func (u *EventUseCase) WatchJoin(ctx context.Context, eventID, userID uuid.UUID) (ViewerStamps, <-chan ViewerStamps, func(), error) {
	u.runHub.joinOnce.Do(func() { u.runHub.join = newViewerHub(u.JoinStampsOf) })
	return u.runHub.join.subscribe(ctx, eventID, userID)
}
