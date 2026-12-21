package event

import (
	"context"

	"github.com/gofrs/uuid"

	eventContentModel "github.com/cybericebox/backend/internal/model/eventContent"
)

// screenNeeds is what the screen behind a screen link reads of the results: the
// needs of its published layout. A link never gets more than its blocks show.
func (u *EventUseCase) screenNeeds(ctx context.Context, eventID uuid.UUID, token string) (eventContentModel.LiveDataNeeds, error) {
	display, err := u.linkedLiveDisplay(ctx, eventID, token)
	if err != nil {
		return eventContentModel.LiveDataNeeds{}, err
	}
	return display.Layout.DataNeeds(), nil
}

// cutResultsForScreen leaves in a results snapshot only what a screen reads.
func cutResultsForScreen(view ResultsSnapshotView, needs eventContentModel.LiveDataNeeds) ResultsSnapshotView {
	switch {
	case !needs.Scoreboard:
		view.Scoreboard = make([]ScoreboardEntryView, 0)
	case needs.ScoreboardRows > 0 && len(view.Scoreboard) > needs.ScoreboardRows:
		view.Scoreboard = append(make([]ScoreboardEntryView, 0, needs.ScoreboardRows), view.Scoreboard[:needs.ScoreboardRows]...)
	}
	if !needs.Timeline {
		view.Timeline = make([]EventScoreTimelineEntryView, 0)
	}
	if !needs.Tasks {
		view.Tasks, view.MaxPoints = nil, nil
	}
	return view
}

// screenKeepsChanges: a screen that shows no scoreboard and no solves has no use
// for the changes of the results, which name teams and tasks.
func screenKeepsChanges(needs eventContentModel.LiveDataNeeds) bool {
	return needs.Scoreboard || needs.Timeline
}

// cutChangesForScreen drops the changes a screen cannot show.
func cutChangesForScreen(changes []LiveResultChangeView, needs eventContentModel.LiveDataNeeds) []LiveResultChangeView {
	if screenKeepsChanges(needs) {
		return changes
	}
	return make([]LiveResultChangeView, 0)
}
