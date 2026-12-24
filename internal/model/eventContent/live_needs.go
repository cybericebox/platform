package eventContentModel

import (
	"encoding/json"
	"math"
)

// LiveDataNeeds is the part of the event results the blocks of a screen read.
// A screen link or a results block gets exactly this and nothing else: the
// server cuts the results it answers with to what the layout shows. A widget
// type the rules below do not know reads nothing.
type LiveDataNeeds struct {
	// Scoreboard: the ranked teams. ScoreboardRows limits it to the first
	// places (0 = all the rows).
	Scoreboard     bool
	ScoreboardRows int
	// Rating: the overall rating of the event, to the same rows (a table widget with the prop "rating").
	Rating bool
	// TimelineTeams: the solves of the first N places (a chart draws them).
	TimelineTeams int
	// SolvesLast and SolvesFirst: the latest N solves, and the latest N first
	// solves of a task (the solves feed); the feed names teams, it needs no
	// table of places.
	SolvesLast  int
	SolvesFirst int
	// Tasks: the number of published tasks and their points (task counters,
	// bars and rings).
	Tasks bool
	// TaskCountShown: a widget draws the number of tasks itself (a fact, the flags of a table, the flag ring of a
	// podium). Before the start only such a screen is told the number.
	TaskCountShown bool
	// TotalTeams: the count of all the teams (a fact).
	TotalTeams bool
	// BigTasks: how many questions of every big task each shown team has solved
	// (the progress columns of a table).
	BigTasks bool
	// Facts about the solves, as ready numbers: how many, how many tasks are
	// solved, the first solve.
	FactSolves, FactSolvedTasks, FactFirstSolve bool
}

// Any tells whether the screen reads results at all.
func (n LiveDataNeeds) Any() bool {
	return n != (LiveDataNeeds{})
}

// Timeline tells whether any solve is read.
func (n LiveDataNeeds) Timeline() bool {
	return n.TimelineTeams > 0 || n.SolvesLast > 0 || n.SolvesFirst > 0
}

// LiveFactDefault is what a facts block shows without a list; the screen
// client keeps the same list (liveFactDefault in liveFacts.ts).
var LiveFactDefault = []string{"teams", "tasks", "start"}

// Limits the client applies to a chart and to the solves feed.
const (
	liveChartLinesDefault = 5
	liveChartLinesMax     = 20
	liveSolvesRowsDefault = 5
	liveSolvesRowsMax     = 50
)

// Scene names: the event states a layout may have its own screen for. The
// running screen is the layout itself.
const (
	LiveSceneRunning  = "running"
	LiveSceneBefore   = "before"
	LiveSceneFrozen   = "frozen"
	LiveSceneFinished = "finished"
)

// SceneWidgets are the widgets of the screen shown in an event state: the
// scene of that state when the layout has one, else the running screen.
func (l LiveLayout) SceneWidgets(scene string) []LiveWidget {
	if scene != LiveSceneRunning {
		if own, ok := l.Scenes[scene]; ok {
			return own.Widgets
		}
	}
	return l.Widgets
}

// DataNeeds is what the screen of one event state reads. The server knows the
// state by its own clock and a change of it makes the open stream ask for a
// new snapshot.
func (l LiveLayout) DataNeeds(scene string) LiveDataNeeds {
	var needs LiveDataNeeds
	rows := 0 // 0 = nothing yet, -1 = all the rows, else the first N places
	want := func(n int) {
		switch {
		case rows == -1:
		case n < 0:
			rows = -1
		case n > rows:
			rows = n
		}
	}
	add := func(widgets []LiveWidget) {
		for _, widget := range widgets {
			switch widget.Type {
			case "table":
				needs.Scoreboard, needs.Tasks = true, true
				needs.BigTasks = needs.BigTasks || widget.boolProp("showTasks")
				if widget.boolProp("rating") {
					needs.Rating = true
				} else if widget.boolProp("showFlags") {
					needs.TaskCountShown = true
				}
				offset, limit := 0, widget.intProp("limit", 0)
				if widget.intProp("offset", 0) == 3 {
					offset = 3
				}
				if limit <= 0 {
					want(-1)
				} else {
					want(offset + limit)
				}
			case "ad_table":
				needs.Scoreboard = true
				want(-1)
			case "chart":
				needs.Scoreboard = true
				lines := clampInt(widget.intProp("lines", liveChartLinesDefault), 1, liveChartLinesMax)
				want(lines)
				needs.TimelineTeams = max(needs.TimelineTeams, lines)
			case "podium":
				needs.Scoreboard, needs.Tasks = true, true
				needs.TaskCountShown = needs.TaskCountShown || widget.boolProp("showFlagsRing")
				want(3)
			case "solves":
				count := clampInt(widget.intProp("rows", liveSolvesRowsDefault), 1, liveSolvesRowsMax)
				if raw, ok := widget.Props["mode"]; ok && string(raw) == `"first"` {
					needs.SolvesFirst = max(needs.SolvesFirst, count)
				} else {
					needs.SolvesLast = max(needs.SolvesLast, count)
				}
			case "facts":
				widget.addFactNeeds(&needs)
			}
		}
	}
	add(l.SceneWidgets(scene))
	if rows > 0 {
		needs.ScoreboardRows = rows
	}
	return needs
}

func clampInt(value, low, high int) int {
	return min(max(value, low), high)
}

// intProp reads a whole-number prop; a missing or malformed one is fallback.
func (w LiveWidget) intProp(name string, fallback int) int {
	raw, ok := w.Props[name]
	if !ok {
		return fallback
	}
	var value float64
	if json.Unmarshal(raw, &value) != nil || math.IsNaN(value) || math.IsInf(value, 0) {
		return fallback
	}
	return int(value)
}

// boolProp reads a switch prop; a missing or malformed one is off.
func (w LiveWidget) boolProp(name string) bool {
	var value bool
	raw, ok := w.Props[name]
	return ok && json.Unmarshal(raw, &value) == nil && value
}

// addFactNeeds: the facts a block shows decide what it reads; no list means
// the default set.
func (w LiveWidget) addFactNeeds(needs *LiveDataNeeds) {
	keys := LiveFactDefault
	if raw, ok := w.Props["items"]; ok {
		var listed []string
		if json.Unmarshal(raw, &listed) != nil {
			listed = nil
		}
		// As the client reads it: unknown keys are dropped, six at most, and an
		// empty list is the default.
		keys = nil
		seen := map[string]bool{}
		for _, key := range listed {
			if liveFactKeys[key] && !seen[key] && len(keys) < 6 {
				seen[key] = true
				keys = append(keys, key)
			}
		}
		if len(keys) == 0 {
			keys = LiveFactDefault
		}
	}
	for _, key := range keys {
		switch key {
		case "teams":
			needs.TotalTeams = true
		case "tasks":
			needs.Tasks, needs.TaskCountShown = true, true
		case "solves":
			needs.FactSolves = true
		case "solvedTasks":
			needs.FactSolvedTasks = true
		case "firstBlood":
			needs.FactFirstSolve = true
		}
	}
}
