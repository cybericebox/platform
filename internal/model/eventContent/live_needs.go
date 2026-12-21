package eventContentModel

import "encoding/json"

// LiveDataNeeds is the part of the event results the blocks of a screen read.
// A screen link gets exactly this and nothing else: the server cuts the results
// it answers a screen with to what the layout shows.
type LiveDataNeeds struct {
	// Scoreboard: the ranked teams. ScoreboardRows limits it to the first rows
	// (0 = all the rows).
	Scoreboard     bool
	ScoreboardRows int
	// Timeline: the solves (who solved what and when).
	Timeline bool
	// Tasks: the number of published tasks and their points.
	Tasks bool
}

// Any tells whether the screen reads results at all.
func (n LiveDataNeeds) Any() bool {
	return n.Scoreboard || n.Timeline || n.Tasks
}

// DataNeeds is the union of the data needs of every scene of the layout: the
// screen may switch from one state to another without asking again.
func (l LiveLayout) DataNeeds() LiveDataNeeds {
	var needs LiveDataNeeds
	// 0 = nothing read yet; a block that needs the whole table widens it.
	rows := 0
	add := func(widgets []LiveWidget) {
		for _, widget := range widgets {
			switch widget.Type {
			case "table", "chart", "ad_table", "solves":
				needs.Scoreboard, rows = true, -1
				if widget.Type == "chart" || widget.Type == "solves" {
					needs.Timeline = true
				}
			case "podium":
				needs.Scoreboard = true
				if rows != -1 {
					rows = 3
				}
			case "facts":
				widget.addFactNeeds(&needs)
			}
		}
	}
	add(l.Widgets)
	for _, scene := range l.Scenes {
		add(scene.Widgets)
	}
	if rows > 0 {
		needs.ScoreboardRows = rows
	}
	return needs
}

// addFactNeeds: the facts a block shows decide what it reads; no list means
// the default set (all of them).
func (w LiveWidget) addFactNeeds(needs *LiveDataNeeds) {
	keys := make([]string, 0, len(liveFactKeys))
	if raw, ok := w.Props["items"]; ok {
		if json.Unmarshal(raw, &keys) != nil {
			keys = keys[:0]
		}
	} else {
		for key := range liveFactKeys {
			keys = append(keys, key)
		}
	}
	for _, key := range keys {
		switch key {
		case "tasks":
			needs.Tasks = true
		case "solves", "solvedTasks", "firstBlood":
			needs.Timeline = true
		}
	}
}
