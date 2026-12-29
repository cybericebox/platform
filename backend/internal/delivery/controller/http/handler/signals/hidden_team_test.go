package signals

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"

	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
)

type organisers struct {
	IUseCase
	team *uuid.UUID
}

func (o organisers) AsOrganisersTeam(ctx context.Context, eventID, userID uuid.UUID) (context.Context, error) {
	if *o.team == uuid.Nil {
		return ctx, nil
	}
	return participantModel.AsHiddenTeam(ctx, eventID, userID, *o.team), nil
}

// The stream of an organiser does not trust the mark set when it opened: the right is asked again, and it ends when the
// person no longer plays for the same team.
func TestStreamOfTheHiddenTeamEndsWithTheRight(t *testing.T) {
	eventID, userID, team := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	current := team
	h := &Handler{useCase: organisers{team: &current}}
	marked := participantModel.AsHiddenTeam(context.Background(), eventID, userID, team)
	stillPlays := h.stillPlays(context.Background(), marked, &eventID, userID)

	if !stillPlays() {
		t.Fatal("a member of the team is cut off")
	}
	current = uuid.Must(uuid.NewV7())
	if stillPlays() {
		t.Fatal("another team keeps the stream")
	}
	current = uuid.Nil
	if stillPlays() {
		t.Fatal("a person without the right keeps the stream")
	}
	if !h.stillPlays(context.Background(), context.Background(), &eventID, userID)() {
		t.Fatal("a stream without the mark is not the business of this check")
	}
}
