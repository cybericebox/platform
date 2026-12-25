package event

import (
	"encoding/json"
	"sort"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventResultRepo"
	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
)

// cutResultsForScreen leaves in a results snapshot only what the blocks of a
// screen draw: the places they show, the solves they list or draw, ready
// numbers for the facts. A team named only by a solve line comes without
// points and place.
func cutResultsForScreen(view ResultsSnapshotView, needs eventContentModel.LiveDataNeeds) ResultsSnapshotView {
	full, timeline := view.Scoreboard, view.Timeline
	rank := make(map[uuid.UUID]int, len(full))
	for index, team := range full {
		rank[team.TeamID] = index
	}

	scoreboard := make([]ScoreboardEntryView, 0)
	if needs.Scoreboard {
		scoreboard = append(scoreboard, full...)
		if !needs.BigTasks {
			for index := range scoreboard {
				scoreboard[index].TaskDone = nil
			}
		}
		if needs.ScoreboardRows > 0 && len(scoreboard) > needs.ScoreboardRows {
			scoreboard = scoreboard[:needs.ScoreboardRows]
		}
	}

	kept := make([]bool, len(timeline))
	if needs.TimelineTeams > 0 {
		for index, item := range timeline {
			if place, ok := rank[item.EventTeamID]; ok && place < needs.TimelineTeams {
				kept[index] = true
			}
		}
	}
	// The solve lists and facts count solves only; partial credit and a hint penalty are points, not solves.
	order := make([]int, 0, len(timeline))
	for index, item := range timeline {
		if item.IsSolve() {
			order = append(order, index)
		}
	}
	sort.SliceStable(order, func(a, b int) bool { return timeline[order[a]].SolvedAt.After(timeline[order[b]].SolvedAt) })
	if needs.SolvesLast > 0 {
		for _, index := range order[:min(needs.SolvesLast, len(order))] {
			kept[index] = true
		}
	}
	if needs.SolvesFirst > 0 {
		firsts := map[uuid.UUID]int{}
		for index, item := range timeline {
			if !item.IsSolve() {
				continue
			}
			if at, ok := firsts[item.EventChallengeID]; !ok || item.SolvedAt.Before(timeline[at].SolvedAt) {
				firsts[item.EventChallengeID] = index
			}
		}
		isFirst := make(map[int]bool, len(firsts))
		for _, index := range firsts {
			isFirst[index] = true
		}
		taken := 0
		for _, index := range order {
			if isFirst[index] && taken < needs.SolvesFirst {
				kept[index] = true
				taken++
			}
		}
	}
	cut := make([]EventScoreTimelineEntryView, 0)
	for index, item := range timeline {
		if kept[index] {
			cut = append(cut, item)
		}
	}
	view.Timeline = cut

	if needs.FactSolves || needs.FactSolvedTasks || needs.FactFirstSolve {
		facts := &ResultsFactsView{}
		if needs.FactSolves {
			facts.Solves = len(order)
		}
		if needs.FactSolvedTasks {
			solved := map[uuid.UUID]bool{}
			for _, index := range order {
				solved[timeline[index].EventChallengeID] = true
			}
			facts.SolvedTasks = len(solved)
		}
		if needs.FactFirstSolve && len(order) > 0 {
			// order is latest first, so the first solve is its last element.
			first := timeline[order[len(order)-1]]
			facts.FirstSolve = &first
		}
		view.Facts = facts
	}

	// Names for the teams a solve line shows, without place or points.
	shown := make(map[uuid.UUID]bool, len(scoreboard))
	for _, team := range scoreboard {
		shown[team.TeamID] = true
	}
	listed := make(map[uuid.UUID]bool, len(shown))
	for id := range shown {
		listed[id] = true
	}
	named := append(append([]EventScoreTimelineEntryView{}, cut...), factSolve(view.Facts)...)
	for _, item := range named {
		if place, ok := rank[item.EventTeamID]; ok && !shown[item.EventTeamID] {
			shown[item.EventTeamID] = true
			team := full[place]
			scoreboard = append(scoreboard, ScoreboardEntryView{TeamID: team.TeamID, TeamName: team.TeamName, NameIsReal: team.NameIsReal, NameHidden: team.NameHidden})
		}
	}
	view.Scoreboard = scoreboard
	view.BigTasks = cutBigTasks(view.BigTasks, needs.BigTasks, listed)

	// The overall rating only for a table that asks for it, to the rows the screen shows.
	if !needs.Rating {
		view.Rating = nil
	} else if view.Rating != nil && needs.ScoreboardRows > 0 && len(view.Rating.Entries) > needs.ScoreboardRows {
		cutRating := *view.Rating
		cutRating.Entries = cutRating.Entries[:needs.ScoreboardRows]
		view.Rating = &cutRating
	}
	if !needs.TotalTeams {
		view.TotalTeams = 0
	}
	if !needs.Tasks {
		view.Tasks, view.MaxPoints = nil, nil
	}
	return view
}

// withOwnRow makes sure the viewer's own team stands in the cut rows with its full entry (place and points as the
// reader may see them), after the rows the screen shows; a team named only by a solve line is completed.
func withOwnRow(cut, full []ScoreboardEntryView, own uuid.UUID, shownRows int) []ScoreboardEntryView {
	place := -1
	for index, team := range full {
		if team.TeamID == own {
			place = index
			break
		}
	}
	if place < 0 || (shownRows == 0 || place < shownRows) && len(cut) > place && cut[place].TeamID == own {
		return cut
	}
	rows := make([]ScoreboardEntryView, 0, len(cut)+1)
	for _, team := range cut {
		if team.TeamID != own {
			rows = append(rows, team)
		}
	}
	return append(rows, full[place])
}

// cutBigTasks keeps the big tasks only for a screen that shows them; the team that finished a task first is named
// only when its row is among the rows shown.
func cutBigTasks(tasks []BigTaskResultView, needed bool, rows map[uuid.UUID]bool) []BigTaskResultView {
	if !needed || len(tasks) == 0 {
		return nil
	}
	out := make([]BigTaskResultView, len(tasks))
	copy(out, tasks)
	for index := range out {
		if out[index].FirstTeamID != nil && !rows[*out[index].FirstTeamID] {
			out[index].FirstTeamID = nil
		}
	}
	return out
}

// keepOwnFirstFinish names the viewer's own team as the first finisher of a big task when it is one: its row stands
// among the rows shown (see withOwnRow), though the rows of the cut did not hold it.
func keepOwnFirstFinish(cut, full []BigTaskResultView, own uuid.UUID) []BigTaskResultView {
	if len(cut) != len(full) {
		return cut
	}
	var out []BigTaskResultView
	for index := range cut {
		if cut[index].FirstTeamID == nil && full[index].FirstTeamID != nil && *full[index].FirstTeamID == own {
			if out == nil {
				out = append([]BigTaskResultView{}, cut...)
			}
			out[index].FirstTeamID = full[index].FirstTeamID
		}
	}
	if out == nil {
		return cut
	}
	return out
}

func factSolve(facts *ResultsFactsView) []EventScoreTimelineEntryView {
	if facts == nil || facts.FirstSolve == nil {
		return nil
	}
	return []EventScoreTimelineEntryView{*facts.FirstSolve}
}

// screenKeepsChanges: a screen that shows no scoreboard and no solves has no use
// for the changes of the results, which name teams and tasks.
func screenKeepsChanges(needs eventContentModel.LiveDataNeeds) bool {
	return needs.Scoreboard || needs.Timeline()
}

// cutChangesForScreen: a change names a team and a task, so a cut reader gets
// none of them, only a note that the board was recalculated; the client then
// reloads its snapshot, which holds just what its blocks show.
func cutChangesForScreen(changes []LiveResultChangeView, needs eventContentModel.LiveDataNeeds) []LiveResultChangeView {
	if !screenKeepsChanges(needs) || len(changes) == 0 {
		return make([]LiveResultChangeView, 0)
	}
	last := changes[len(changes)-1]
	return []LiveResultChangeView{{
		Revision: last.Revision, Kind: string(eventResultRepo.ChangeScoreboardRecalculated), Payload: json.RawMessage(`{}`), CreatedAt: last.CreatedAt,
	}}
}
