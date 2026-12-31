package event

import (
	"context"
	"errors"
	"io"
	"slices"
	"time"

	"github.com/gofrs/uuid"

	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
	eventManagerModel "github.com/cybericebox/platform/backend/internal/model/eventManager"
	mediaModel "github.com/cybericebox/platform/backend/internal/model/media"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	"github.com/cybericebox/platform/backend/pkg/labaccess"
)

// The routes of the hidden team of the organisers under manage/ follow the rule of every participant: they are the
// participant paths, taken by a holder of both rights of that team. Showing, start, parts, end and limits hold.

// asOrganiser marks the request as made for the hidden team; a person who may not play for it is refused. Who takes part
// in the event that is open to its participants is only a participant there, whatever they may do; an application that
// was not approved, or a part in an event closed to its participants, takes nothing from an organiser.
func (u *EventUseCase) asOrganiser(ctx context.Context, eventID, userID uuid.UUID) (context.Context, error) {
	playing, err := u.playsInOpenEvent(ctx, eventID, userID)
	if err != nil {
		return ctx, err
	}
	if playing {
		return ctx, eventManagerModel.ErrEventManagementForbidden.Err()
	}
	marked, err := u.markOrganiser(ctx, eventID, userID)
	if err != nil {
		return ctx, err
	}
	if _, ok := participantModel.HiddenTeamOf(marked, eventID, userID); !ok {
		return ctx, eventManagerModel.ErrEventManagementForbidden.Err()
	}
	return marked, nil
}

// playsInOpenEvent says that the person is an approved participant of the event while it is open to its participants.
func (u *EventUseCase) playsInOpenEvent(ctx context.Context, eventID, userID uuid.UUID) (bool, error) {
	participant, err := u.participants.Get(ctx, eventID, userID)
	if repositoryTools.IsObjectNotFoundError(err) {
		return false, nil
	}
	if err != nil {
		return false, model.ErrPlatform.WithError(err).WithMessage("Failed to get event participant").Err()
	}
	if participant.Status != participantModel.StatusApproved {
		return false, nil
	}
	e, err := u.events.GetByID(ctx, eventID)
	if repositoryTools.IsObjectNotFoundError(err) {
		return false, eventModel.ErrEventNotFound.Err()
	}
	if err != nil {
		return false, model.ErrPlatform.WithError(err).WithMessage("Failed to get event").Err()
	}
	return e.Lifecycle.Status(time.Now()).OpenToParticipants(), nil
}

// asCaller is asOrganiser for the signed-in caller.
func (u *EventUseCase) asCaller(ctx context.Context, eventID uuid.UUID) (context.Context, uuid.UUID, error) {
	claims, ok := rbac.CurrentUserSessionFromContext(ctx)
	if !ok {
		return ctx, uuid.Nil, eventManagerModel.ErrEventManagementForbidden.Err()
	}
	marked, err := u.asOrganiser(ctx, eventID, claims.UserID)
	return marked, claims.UserID, err
}

// GetModeratorsVPNConfig is the caller's own credential in the group of the hidden team, as a participant downloads it.
func (u *EventUseCase) GetModeratorsVPNConfig(ctx context.Context, eventID, userID uuid.UUID) (string, error) {
	ctx, err := u.asOrganiser(ctx, eventID, userID)
	if err != nil {
		return "", err
	}
	return u.GetOwnLabVPNConfig(ctx, eventID, userID)
}

// ListModeratorsBoard is the board of the hidden team as a participant has it: before anything is open there is nothing
// on it.
func (u *EventUseCase) ListModeratorsBoard(ctx context.Context, eventID uuid.UUID) ([]OwnChallengeView, error) {
	ctx, userID, err := u.asCaller(ctx, eventID)
	if err != nil {
		return nil, err
	}
	views, err := u.ListOwnChallenges(ctx, eventID, userID)
	if errors.Is(err, eventModel.ErrEventRuntimeNotOpen.Err()) {
		return []OwnChallengeView{}, nil
	}
	for i := range views {
		views[i].BoardPublished = true
	}
	return views, err
}

func (u *EventUseCase) SubmitModeratorsChallenge(ctx context.Context, eventID, userID, challengeID uuid.UUID, in SubmitChallengeInput) (SubmitChallengeResult, error) {
	ctx, err := u.asOrganiser(ctx, eventID, userID)
	if err != nil {
		return SubmitChallengeResult{}, err
	}
	return u.SubmitChallenge(ctx, eventID, userID, challengeID, in)
}

func (u *EventUseCase) ListModeratorsChallengeSolves(ctx context.Context, eventID, challengeID uuid.UUID, cursor uuid.UUID, pageSize int) (ChallengeSolvesPage, error) {
	ctx, userID, err := u.asCaller(ctx, eventID)
	if err != nil {
		return ChallengeSolvesPage{}, err
	}
	return u.ListChallengeSolves(ctx, eventID, userID, challengeID, cursor, pageSize)
}

// StreamModeratorsChallengeAttachment opens a file of a task the hidden team has on its board.
func (u *EventUseCase) StreamModeratorsChallengeAttachment(ctx context.Context, eventID, challengeID, fileID uuid.UUID) (io.ReadCloser, mediaModel.File, error) {
	ctx, userID, err := u.asCaller(ctx, eventID)
	if err != nil {
		return nil, mediaModel.File{}, err
	}
	_, views, err := u.ownBoard(ctx, eventID, userID, false)
	if err != nil {
		return nil, mediaModel.File{}, err
	}
	// The pictures and films of a theory task are shown inside the page; the board lists none for a locked task.
	if view, found := boardChallenge(views, challengeID); found && slices.Contains(view.Media, fileID) {
		content, file, openErr := u.StreamOwnChallengeMedia(ctx, eventID, userID, challengeID, fileID)
		if openErr != nil {
			return nil, mediaModel.File{}, openErr
		}
		return mediaModel.Shown{ReadSeekCloser: content}, file, nil
	}
	return u.StreamOwnChallengeAttachment(ctx, eventID, userID, challengeID, fileID)
}

// requireOpenOnBoard refuses a task the hidden team does not have open on its board.
func (u *EventUseCase) requireOpenOnBoard(ctx context.Context, eventID, challengeID uuid.UUID) (context.Context, error) {
	ctx, userID, err := u.asCaller(ctx, eventID)
	if err != nil {
		return ctx, err
	}
	_, views, err := u.ownBoard(ctx, eventID, userID, false)
	if err != nil {
		return ctx, err
	}
	if view, found := boardChallenge(views, challengeID); !found || view.Locked {
		return ctx, eventChallengeModel.ErrEventChallengeNotFound.Err()
	}
	return ctx, nil
}

// OpenModeratorsLabLink is the access grant of a device of a task of the hidden team, as a participant gets it.
func (u *EventUseCase) OpenModeratorsLabLink(ctx context.Context, eventID, userID, challengeID uuid.UUID, device string, port int32) (labaccess.Link, error) {
	ctx, err := u.asOrganiser(ctx, eventID, userID)
	if err != nil {
		return labaccess.Link{}, err
	}
	return u.OpenOwnLabLink(ctx, eventID, userID, challengeID, device, port)
}

// OpenModeratorsScreenLink is the same for the screen of one vm device.
func (u *EventUseCase) OpenModeratorsScreenLink(ctx context.Context, eventID, userID, challengeID uuid.UUID, device string) (labaccess.Link, error) {
	ctx, err := u.asOrganiser(ctx, eventID, userID)
	if err != nil {
		return labaccess.Link{}, err
	}
	return u.OpenOwnScreenLink(ctx, eventID, userID, challengeID, device)
}

func (u *EventUseCase) GetModeratorsVPNProbeStatus(ctx context.Context, eventID, userID uuid.UUID) (VPNProbeStatusView, error) {
	ctx, err := u.asOrganiser(ctx, eventID, userID)
	if err != nil {
		return VPNProbeStatusView{}, err
	}
	return u.GetOwnVPNProbeStatus(ctx, eventID, userID)
}
