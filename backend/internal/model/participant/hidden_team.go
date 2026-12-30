package participantModel

import (
	"context"
	"time"

	"github.com/gofrs/uuid"
)

// An organiser may look at the event as a participant: they then act for the hidden team of the organisers through the
// ordinary participant paths. The mark lives in the context of the request; the person gets no participant row.

type hiddenTeamKey struct{}

type hiddenTeamMark struct{ eventID, userID, teamID uuid.UUID }

// AsHiddenTeam marks the requests of userID on the event as made by a member of the hidden team teamID. The caller has
// checked the right to it.
func AsHiddenTeam(ctx context.Context, eventID, userID, teamID uuid.UUID) context.Context {
	return context.WithValue(ctx, hiddenTeamKey{}, hiddenTeamMark{eventID: eventID, userID: userID, teamID: teamID})
}

// HiddenTeamOf is the hidden team the person plays for in this request, if the context carries the mark for exactly this
// event and person.
func HiddenTeamOf(ctx context.Context, eventID, userID uuid.UUID) (uuid.UUID, bool) {
	mark, ok := ctx.Value(hiddenTeamKey{}).(hiddenTeamMark)
	if !ok || mark.eventID != eventID || mark.userID != userID {
		return uuid.Nil, false
	}
	return mark.teamID, true
}

// PlaysFor reports that the request is made for exactly this hidden team of the event, so the team reads of the
// participant paths may see it: they do not show hidden teams of organisers to anybody else.
func PlaysFor(ctx context.Context, eventID, teamID uuid.UUID) bool {
	mark, ok := ctx.Value(hiddenTeamKey{}).(hiddenTeamMark)
	return ok && mark.eventID == eventID && mark.teamID == teamID
}

// HiddenTeamMember is the participant such a person stands for: an approved member, never the captain.
func HiddenTeamMember(eventID, userID, teamID uuid.UUID, now time.Time) Participant {
	role := TeamRoleMember
	return Participant{EventID: eventID, UserID: userID, Status: StatusApproved, TeamID: &teamID, TeamRole: &role, CreatedAt: now, ConfirmedAt: &now}
}
