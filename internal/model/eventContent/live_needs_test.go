package eventContentModel

import (
	"encoding/json"
	"testing"
)

func needsWidget(id, kind string, props map[string]json.RawMessage) LiveWidget {
	return LiveWidget{ID: id, Type: kind, X: 1, Y: 1, W: 4, H: 3, Props: props}
}

func TestLiveDataNeeds(t *testing.T) {
	facts := func(items string) LiveWidget {
		return needsWidget("f", "facts", map[string]json.RawMessage{"items": json.RawMessage(items)})
	}
	for _, tc := range []struct {
		name    string
		widgets []LiveWidget
		want    LiveDataNeeds
	}{
		{"no results blocks", []LiveWidget{needsWidget("a", "title", nil), needsWidget("b", "timer", nil), needsWidget("c", "logos", nil), needsWidget("d", "qr", nil), needsWidget("e", "stages", nil)}, LiveDataNeeds{}},
		{"table", []LiveWidget{needsWidget("a", "table", nil)}, LiveDataNeeds{Scoreboard: true, Tasks: true}},
		{"table limited to ten places", []LiveWidget{needsWidget("a", "table", map[string]json.RawMessage{"limit": json.RawMessage(`10`)})}, LiveDataNeeds{Scoreboard: true, ScoreboardRows: 10, Tasks: true}},
		{"table from place four, five places", []LiveWidget{needsWidget("a", "table", map[string]json.RawMessage{"limit": json.RawMessage("5"), "offset": json.RawMessage("3")})}, LiveDataNeeds{Scoreboard: true, ScoreboardRows: 8, Tasks: true}},
		{"table with the progress columns", []LiveWidget{needsWidget("a", "table", map[string]json.RawMessage{"showTasks": json.RawMessage("true")})}, LiveDataNeeds{Scoreboard: true, Tasks: true, BigTasks: true}},
		{"table with the progress columns off", []LiveWidget{needsWidget("a", "table", map[string]json.RawMessage{"showTasks": json.RawMessage("false")})}, LiveDataNeeds{Scoreboard: true, Tasks: true}},
		{"the progress of a second table counts", []LiveWidget{needsWidget("a", "table", nil), needsWidget("b", "table", map[string]json.RawMessage{"showTasks": json.RawMessage("true")})}, LiveDataNeeds{Scoreboard: true, Tasks: true, BigTasks: true}},
		{"table with the rating", []LiveWidget{needsWidget("a", "table", map[string]json.RawMessage{"rating": json.RawMessage("true")})}, LiveDataNeeds{Scoreboard: true, Tasks: true, Rating: true}},
		{"table with the rating off", []LiveWidget{needsWidget("a", "table", map[string]json.RawMessage{"rating": json.RawMessage("false")})}, LiveDataNeeds{Scoreboard: true, Tasks: true}},
		{"the rating of a second table counts", []LiveWidget{needsWidget("a", "table", nil), needsWidget("b", "table", map[string]json.RawMessage{"rating": json.RawMessage("true")})}, LiveDataNeeds{Scoreboard: true, Tasks: true, Rating: true}},
		{"podium alone reads three rows", []LiveWidget{needsWidget("a", "podium", nil)}, LiveDataNeeds{Scoreboard: true, ScoreboardRows: 3, Tasks: true}},
		{"podium and a full table read all rows", []LiveWidget{needsWidget("a", "podium", nil), needsWidget("b", "table", nil)}, LiveDataNeeds{Scoreboard: true, Tasks: true}},
		{"a full table and a podium in the other order", []LiveWidget{needsWidget("b", "table", nil), needsWidget("a", "podium", nil)}, LiveDataNeeds{Scoreboard: true, Tasks: true}},
		{"the chart reads its lines and their solves", []LiveWidget{needsWidget("a", "chart", map[string]json.RawMessage{"lines": json.RawMessage(`8`)})}, LiveDataNeeds{Scoreboard: true, ScoreboardRows: 8, TimelineTeams: 8}},
		{"the chart reads five lines by default", []LiveWidget{needsWidget("a", "chart", nil)}, LiveDataNeeds{Scoreboard: true, ScoreboardRows: 5, TimelineTeams: 5}},
		{"the solves feed reads its rows and no places", []LiveWidget{needsWidget("a", "solves", map[string]json.RawMessage{"rows": json.RawMessage(`7`)})}, LiveDataNeeds{SolvesLast: 7}},
		{"the first solves feed", []LiveWidget{needsWidget("a", "solves", map[string]json.RawMessage{"mode": json.RawMessage(`"first"`)})}, LiveDataNeeds{SolvesFirst: 5}},
		{"facts without a list are the default set", []LiveWidget{needsWidget("f", "facts", nil)}, LiveDataNeeds{TotalTeams: true, Tasks: true, TaskCountShown: true}},
		{"facts of the event only", []LiveWidget{facts(`["start","finish"]`)}, LiveDataNeeds{}},
		{"facts with the task count", []LiveWidget{facts(`["tasks"]`)}, LiveDataNeeds{Tasks: true, TaskCountShown: true}},
		{"facts with solves are ready numbers", []LiveWidget{facts(`["solves","solvedTasks","firstBlood"]`)}, LiveDataNeeds{FactSolves: true, FactSolvedTasks: true, FactFirstSolve: true}},
		{"a broken fact list is the default set", []LiveWidget{facts(`"x"`)}, LiveDataNeeds{TotalTeams: true, Tasks: true, TaskCountShown: true}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := (LiveLayout{Widgets: tc.widgets}).DataNeeds(LiveSceneRunning); got != tc.want {
				t.Fatalf("needs = %+v, want %+v", got, tc.want)
			}
		})
	}
}

// The screen of each event state reads its own data: the scene of the state, else the running screen.
func TestLiveDataNeedsFollowTheSceneOfTheState(t *testing.T) {
	layout := LiveLayout{
		Widgets: []LiveWidget{needsWidget("a", "title", nil)},
		Scenes:  map[string]LiveScene{"frozen": {Widgets: []LiveWidget{needsWidget("b", "table", nil)}}, "finished": {Widgets: []LiveWidget{needsWidget("c", "chart", nil)}}},
	}
	if got := layout.DataNeeds(LiveSceneRunning); got.Any() {
		t.Fatalf("running reads nothing: %+v", got)
	}
	if got := layout.DataNeeds(LiveSceneBefore); got.Any() {
		t.Fatalf("a state without a scene shows the running screen: %+v", got)
	}
	if got := layout.DataNeeds(LiveSceneFrozen); !got.Scoreboard || got.Timeline() || !got.Tasks {
		t.Fatalf("frozen needs = %+v", got)
	}
	if got := layout.DataNeeds(LiveSceneFinished); !got.Scoreboard || !got.Timeline() {
		t.Fatalf("finished needs = %+v", got)
	}
	if (LiveDataNeeds{}).Any() || !(LiveDataNeeds{Tasks: true}).Any() {
		t.Fatal("Any must report whether anything is read")
	}
}

// A widget type the needs filter does not know gets no data. Every type the
// layout accepts must be classified here, so a new type fails this test until
// someone decides what results it reads.
func TestEveryWidgetTypeHasADataRule(t *testing.T) {
	reads := map[string]bool{"table": true, "chart": true, "ad_table": true, "solves": true, "podium": true, "facts": true}
	silent := map[string]bool{"title": true, "timer": true, "logos": true, "announcement": true, "qr": true, "stages": true, "clock": true}
	for kind := range liveMinimums {
		if !reads[kind] && !silent[kind] {
			t.Errorf("widget type %q has no data rule: add it to DataNeeds and to this test", kind)
			continue
		}
		got := (LiveLayout{Widgets: []LiveWidget{needsWidget("w", kind, nil)}}).DataNeeds(LiveSceneRunning).Any()
		if silent[kind] && got {
			t.Errorf("widget type %q reads data but is classified as silent", kind)
		}
		if reads[kind] && !got {
			t.Errorf("widget type %q is classified as reading data but its needs are empty", kind)
		}
	}
	if got := (LiveLayout{Widgets: []LiveWidget{needsWidget("w", "brand-new", nil)}}).DataNeeds(LiveSceneRunning); got != (LiveDataNeeds{}) {
		t.Errorf("an unknown widget type must get no data, got %+v", got)
	}
}

// A screen whose table shows the rating is accepted when a manager saves it, read back as stored, and asks for the rating.
func TestLiveLayoutWithTheRatingIsAcceptedSavedAndAsksForIt(t *testing.T) {
	layout := DefaultLiveLayout()
	layout.Widgets = []LiveWidget{needsWidget("table", "table", map[string]json.RawMessage{"rating": json.RawMessage("true"), "showTasks": json.RawMessage("true")})}
	if err := layout.Validate(); err != nil {
		t.Fatalf("a manager cannot save the rating: %v", err)
	}
	stored, err := json.Marshal(layout)
	if err != nil {
		t.Fatal(err)
	}
	var read LiveLayout
	if err = json.Unmarshal(stored, &read); err != nil {
		t.Fatal(err)
	}
	if err = read.ValidateStored(); err != nil {
		t.Fatalf("the stored screen is refused when it is read: %v", err)
	}
	if needs := read.DataNeeds(LiveSceneRunning); !needs.Rating || !needs.Scoreboard {
		t.Fatalf("the saved screen does not ask for the rating: %+v", needs)
	}
	// only a switch is a rating
	layout.Widgets[0].Props["rating"] = json.RawMessage(`"yes"`)
	if err = layout.Validate(); err == nil {
		t.Fatal("a rating that is not a boolean must be refused")
	}
}
