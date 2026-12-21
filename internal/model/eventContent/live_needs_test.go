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
		{"table", []LiveWidget{needsWidget("a", "table", nil)}, LiveDataNeeds{Scoreboard: true}},
		{"podium alone reads three rows", []LiveWidget{needsWidget("a", "podium", nil)}, LiveDataNeeds{Scoreboard: true, ScoreboardRows: 3}},
		{"podium and table read all rows", []LiveWidget{needsWidget("a", "podium", nil), needsWidget("b", "table", nil)}, LiveDataNeeds{Scoreboard: true}},
		{"table and podium in the other order", []LiveWidget{needsWidget("b", "table", nil), needsWidget("a", "podium", nil)}, LiveDataNeeds{Scoreboard: true}},
		{"chart reads the solves too", []LiveWidget{needsWidget("a", "chart", nil)}, LiveDataNeeds{Scoreboard: true, Timeline: true}},
		{"solves feed", []LiveWidget{needsWidget("a", "solves", nil)}, LiveDataNeeds{Scoreboard: true, Timeline: true}},
		{"facts of the event only", []LiveWidget{facts(`["teams","start","finish"]`)}, LiveDataNeeds{}},
		{"facts with the task count", []LiveWidget{facts(`["tasks"]`)}, LiveDataNeeds{Tasks: true}},
		{"facts with solves", []LiveWidget{facts(`["firstBlood"]`)}, LiveDataNeeds{Timeline: true}},
		{"facts with no list read everything they can", []LiveWidget{needsWidget("f", "facts", nil)}, LiveDataNeeds{Timeline: true, Tasks: true}},
		{"a broken fact list reads nothing", []LiveWidget{facts(`"x"`)}, LiveDataNeeds{}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := (LiveLayout{Widgets: tc.widgets}).DataNeeds(); got != tc.want {
				t.Fatalf("needs = %+v, want %+v", got, tc.want)
			}
		})
	}
}

func TestLiveDataNeedsCoverEveryScene(t *testing.T) {
	layout := LiveLayout{
		Widgets: []LiveWidget{needsWidget("a", "title", nil)},
		Scenes:  map[string]LiveScene{"frozen": {Widgets: []LiveWidget{needsWidget("b", "table", nil)}}, "finished": {Widgets: []LiveWidget{needsWidget("c", "chart", nil)}}},
	}
	if got := layout.DataNeeds(); !got.Scoreboard || !got.Timeline || got.Tasks || got.ScoreboardRows != 0 {
		t.Fatalf("needs = %+v", got)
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
		got := (LiveLayout{Widgets: []LiveWidget{needsWidget("w", kind, nil)}}).DataNeeds().Any()
		if silent[kind] && got {
			t.Errorf("widget type %q reads data but is classified as silent", kind)
		}
		if reads[kind] && !got {
			t.Errorf("widget type %q is classified as reading data but its needs are empty", kind)
		}
	}
	if got := (LiveLayout{Widgets: []LiveWidget{needsWidget("w", "brand-new", nil)}}).DataNeeds(); got != (LiveDataNeeds{}) {
		t.Errorf("an unknown widget type must get no data, got %+v", got)
	}
}
