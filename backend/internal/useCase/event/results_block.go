package event

import (
	"context"
	"errors"
	"time"

	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
)

// ResultsBlockRef names a results block of a published page. A reader who is
// not staff reads results through such a block (the page decides who sees it,
// and the block's screen decides what is read), or, while no page of the event
// has one, through the built-in results page (results_page.go).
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

// resultsScope is what a results read may contain. A screen link reads what
// its own screen shows. Staff read everything. Any other reader reads only
// through a results block, and then only what that block's screen shows.
type resultsScope struct {
	// layout is the published layout of the screen; cut is false for staff.
	layout eventContentModel.LiveLayout
	cut    bool
}

func (u *EventUseCase) resultsScope(ctx context.Context, eventID uuid.UUID, access ResultsAccess, policy resultsPolicy) (resultsScope, error) {
	switch {
	case access.Screen:
		display, err := u.linkedLiveDisplay(ctx, eventID, access.ScreenToken)
		return resultsScope{layout: display.Layout, cut: true}, err
	case policy.manager:
		return resultsScope{}, nil
	}
	// A reader without a block is on the built-in results page.
	var display eventContentModel.LiveDisplay
	var err error
	if access.Block == nil {
		display, err = u.shownDisplay(ctx, eventID)
	} else {
		display, err = u.blockDisplay(ctx, eventID, *access.Block, policy)
	}
	if err != nil {
		return resultsScope{cut: true}, err
	}
	return resultsScope{layout: display.Layout, cut: true}, nil
}

// needsAt is what the screen of the event state at `now` reads, and the name
// of that state. The server's clock decides the state, as the screen does.
func (s resultsScope) needsAt(policy resultsPolicy, now time.Time, liveScreen bool) (eventContentModel.LiveDataNeeds, string) {
	if !s.cut {
		return eventContentModel.LiveDataNeeds{}, ""
	}
	scene := sceneState(policy, now, liveScreen)
	return s.layout.DataNeeds(scene), scene
}

// sceneState is the event state a screen shows: before the start, finished,
// frozen for this reader, or running (liveScenes.ts liveSceneState).
func sceneState(policy resultsPolicy, now time.Time, liveScreen bool) string {
	if now.Before(policy.event.Lifecycle.StartAt) {
		return eventContentModel.LiveSceneBefore
	}
	if finish := policy.event.Lifecycle.EffectiveFinishAt(); finish != nil && !now.Before(*finish) {
		return eventContentModel.LiveSceneFinished
	}
	if policy.freeze(now, liveScreen).Applied {
		return eventContentModel.LiveSceneFrozen
	}
	return eventContentModel.LiveSceneRunning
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
	return u.screenView(ctx, eventID, display, policy.manager)
}

func (u *EventUseCase) screenView(ctx context.Context, eventID uuid.UUID, display eventContentModel.LiveDisplay, staff bool) (LiveScreenView, error) {
	info, err := u.GetEventInfo(ctx, eventID)
	if err != nil {
		return LiveScreenView{}, err
	}
	now := time.Now()
	stages, next, err := u.screenParts(ctx, eventID, staff, now)
	if err != nil {
		return LiveScreenView{}, err
	}
	return LiveScreenView{Event: info, ScreenID: display.ID, ScreenName: display.Name, Layout: display.Layout, Stages: stages, ServerNow: now, NextChangeAt: next}, nil
}

// attachTaskFacts adds the task count and points to a snapshot for a screen
// whose facts show them; a failed count only drops those facts.
func (u *EventUseCase) attachTaskFacts(ctx context.Context, eventID uuid.UUID, view *ResultsSnapshotView) {
	without, err := u.hiddenTaskIDs(ctx, eventID)
	var statistics eventContentModel.Statistics
	if err == nil {
		statistics, err = u.eventChallenges.ContentStatistics(ctx, eventID, nil, without...)
	}
	if err != nil {
		log.Warn().Err(err).Stringer("event_id", eventID).Msg("results block: task count failed")
		return
	}
	view.Tasks = &statistics.PublishedFlagCount
	view.MaxPoints = &statistics.PublishedMaxPoints
}
