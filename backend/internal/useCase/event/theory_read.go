package event

import (
	"context"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/teamChallengeRepo"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
)

// MarkTheoryRead records that the participant has read a theory task; marking it again changes nothing. Only a task
// that is open for the caller now takes the mark, by the rule an answer to it would follow.
func (u *EventUseCase) MarkTheoryRead(ctx context.Context, eventID, userID, challengeID uuid.UUID) error {
	now := time.Now()
	access, err := u.loadTeamAccess(ctx, accessReposOn(u.repo), eventID, userID, now, participantModel.ErrParticipantAccessForbidden.Err())
	if err != nil {
		return err
	}
	decision, _, err := access.task(ctx, challengeID)
	if err != nil {
		return err
	}
	if err = refusal(decision, actionSubmit); err != nil {
		return err
	}
	tc, err := teamChallengeRepo.New(u.repo).Get(ctx, access.TeamID, challengeID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return eventChallengeModel.ErrEventChallengeNotFound.Err()
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get team challenge").Err()
	}
	if !eventChallengeModel.IsTheorySnapshot(tc.Snapshot) {
		return eventChallengeModel.ErrEventChallengeNotFound.Err()
	}
	if err = u.repo.MarkTheoryRead(ctx, postgres.MarkTheoryReadParams{EventID: eventID, UserID: userID, EventChallengeID: challengeID, ReadAt: now}); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to mark the theory task as read").Err()
	}
	return nil
}

// fillTheoryReads marks the theory tasks of a board the participant has read.
func (u *EventUseCase) fillTheoryReads(ctx context.Context, eventID, userID uuid.UUID, views []OwnChallengeView) error {
	theory := false
	for i := range views {
		theory = theory || eventChallengeModel.IsTheorySnapshot(views[i].Snapshot)
	}
	// A locked task shows neither its kind nor its content; a board without theory needs no read.
	if !theory {
		return nil
	}
	ids, err := u.repo.ListTheoryReads(ctx, postgres.ListTheoryReadsParams{EventID: eventID, UserID: userID})
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to list the read theory tasks").Err()
	}
	read := make(map[uuid.UUID]bool, len(ids))
	for _, id := range ids {
		read[id] = true
	}
	for i := range views {
		views[i].Read = read[views[i].EventChallengeID]
	}
	return nil
}
