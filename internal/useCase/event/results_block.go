package event

import (
	"context"
	"errors"
	"time"

	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	repositoryTools "github.com/cybericebox/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/backend/internal/model"
	eventContentModel "github.com/cybericebox/backend/internal/model/eventContent"
)

// ResultsBlockRef names a results block of a published page. A reader who is
// not staff reads results only through such a block: the page decides who
// sees it, and the block's screen decides what is read.
type ResultsBlockRef struct {
	Slug    string
	BlockID string
}

// validateResultsBlocks: a results block shows a screen of this very event.
func (u *EventUseCase) validateResultsBlocks(ctx context.Context, eventID uuid.UUID, document eventContentModel.Document) error {
	for _, screenID := range document.ResultScreenIDs() {
		if _, err := u.liveScreens.GetDisplay(ctx, eventID, screenID); err != nil {
			if repositoryTools.IsObjectNotFoundError(err) {
				return eventContentModel.ErrPageInvalid.WithError(errors.New("a results block shows a screen the event does not have")).Err()
			}
			return model.ErrPlatform.WithError(err).WithMessage("Failed to check the screen of a results block").Err()
		}
	}
	return nil
}

// blockDisplay is the screen of a results block the reader may see: the
// block is on the published page of this event, the page is readable by the
// reader. Anything else is the same "not found", so a reader learns nothing
// about pages or screens they may not see.
func (u *EventUseCase) blockDisplay(ctx context.Context, eventID uuid.UUID, ref ResultsBlockRef, policy resultsPolicy) (eventContentModel.LiveDisplay, error) {
	notFound := eventContentModel.ErrPageNotFound.Err()
	page, err := u.getPublishedPage(ctx, eventID, ref.Slug)
	if err != nil {
		return eventContentModel.LiveDisplay{}, err
	}
	if !canReadContentPage(eventContentModel.Page{Visibility: page.Visibility}, ContentAccess{}, policy.approved()) {
		return eventContentModel.LiveDisplay{}, notFound
	}
	for _, block := range page.Document.Blocks {
		if block.ID != ref.BlockID || block.Type != eventContentModel.BlockResults {
			continue
		}
		// The "show when" rules of the block are the server's to check: the page
		// document is sent whole and the site only hides the block.
		if len(block.Visibility) > 0 {
			content, contentErr := u.GetEventContent(ctx, eventID)
			if contentErr != nil {
				return eventContentModel.LiveDisplay{}, contentErr
			}
			if !blockConditionsHold(block, content.Variables) {
				return eventContentModel.LiveDisplay{}, notFound
			}
		}
		screenID, parseErr := uuid.FromString(block.ScreenID)
		if parseErr != nil {
			return eventContentModel.LiveDisplay{}, notFound
		}
		display, getErr := u.liveScreens.GetDisplay(ctx, eventID, screenID)
		if getErr != nil {
			if repositoryTools.IsObjectNotFoundError(getErr) {
				return eventContentModel.LiveDisplay{}, notFound
			}
			return eventContentModel.LiveDisplay{}, model.ErrPlatform.WithError(getErr).WithMessage("Failed to get the screen of a results block").Err()
		}
		return display, nil
	}
	return eventContentModel.LiveDisplay{}, notFound
}

// resultsScope decides what a results read may contain. A screen link reads
// what its own screen shows. Staff read everything. Any other reader reads
// only through a results block, and then only what that block's screen shows.
func (u *EventUseCase) resultsScope(ctx context.Context, eventID uuid.UUID, access ResultsAccess, policy resultsPolicy) (needs eventContentModel.LiveDataNeeds, cut bool, err error) {
	switch {
	case access.Screen:
		needs, err = u.screenNeeds(ctx, eventID, access.ScreenToken)
		return needs, true, err
	case policy.manager:
		return eventContentModel.LiveDataNeeds{}, false, nil
	case access.Block == nil:
		return eventContentModel.LiveDataNeeds{}, true, eventContentModel.ErrPageNotFound.Err()
	}
	display, err := u.blockDisplay(ctx, eventID, *access.Block, policy)
	if err != nil {
		return eventContentModel.LiveDataNeeds{}, true, err
	}
	return display.Layout.DataNeeds(), true, nil
}

// ResultsBlockScreen is what a results block draws: the event identity and
// the published layout of its screen. The screen link is never part of it.
func (u *EventUseCase) ResultsBlockScreen(ctx context.Context, eventID uuid.UUID, ref ResultsBlockRef, access ResultsAccess) (LiveScreenView, error) {
	shared, err := u.sharedResults(ctx, eventID)
	if err != nil {
		return LiveScreenView{}, err
	}
	policy := shared.policy(u.loadResultsViewer(ctx, eventID, access))
	if err = policy.readErr(time.Now(), false); err != nil {
		return LiveScreenView{}, err
	}
	display, err := u.blockDisplay(ctx, eventID, ref, policy)
	if err != nil {
		return LiveScreenView{}, err
	}
	info, err := u.GetEventInfo(ctx, eventID)
	if err != nil {
		return LiveScreenView{}, err
	}
	stages, err := u.stages.List(ctx, eventID)
	if err != nil {
		return LiveScreenView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to list event stages").Err()
	}
	return LiveScreenView{Event: info, ScreenID: display.ID, ScreenName: display.Name, Layout: display.Layout, Stages: toLiveScreenStages(stages)}, nil
}

// attachTaskFacts adds the task count and points to a snapshot for a screen
// whose facts show them; a failed count only drops those facts.
func (u *EventUseCase) attachTaskFacts(ctx context.Context, eventID uuid.UUID, view *ResultsSnapshotView) {
	statistics, err := u.eventChallenges.ContentStatistics(ctx, eventID, nil)
	if err != nil {
		log.Warn().Err(err).Stringer("event_id", eventID).Msg("results block: task count failed")
		return
	}
	view.Tasks = &statistics.PublishedChallengeCount
	view.MaxPoints = &statistics.PublishedMaxPoints
}
