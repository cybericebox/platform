package event

import (
	"slices"
	"time"

	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
)

// blockConditionsHold: the "show when" rules of a block, read on the server
// with the event's own values, as the site reads them (contentBlockVisible).
// A value the event does not have makes a rule fail.
func blockConditionsHold(block eventContentModel.Block, values map[string]any) bool {
	for _, rule := range block.Visibility {
		if !conditionHolds(values[rule.Variable], rule.Operator, rule.Value) {
			return false
		}
	}
	return true
}

// clockVariables are the values that change because time passes.
var clockVariables = map[string]bool{
	"event.phase": true, "event.isPublished": true, "event.isStarted": true, "event.isFinished": true, "event.isWithdrawn": true,
	"event.runtimeOpen": true, "event.registrationOpen": true, "event.rosterOpen": true,
}

// moves says the value of the variable may change as time or the event goes on, so a rule on it is the server's to
// keep: the states of the clock and every date of the event (a date is set or moved when the event starts or ends).
// A rule on anything else (a counter) is left to the site, which follows the value as it changes.
func moves(variable string) bool {
	return clockVariables[variable] || eventContentModel.EventContentVariables[variable] == eventContentModel.VariableFormatDateTime
}

// showFrom is the moment a countdown block is set to appear at, as the site reads it; false when it has none.
func showFrom(block eventContentModel.Block, values map[string]any) (time.Time, bool) {
	if block.Type != eventContentModel.BlockCountdown {
		return time.Time{}, false
	}
	switch block.ShowFromSource {
	case "custom":
		return asMoment(block.ShowFromDate)
	case "event":
		return asMoment(values[block.ShowFromVariable])
	}
	return time.Time{}, false
}

// blockDue says the block's time has come at now: no "show when" rule on a moving value fails and the moment it is
// set to appear at has been reached.
func blockDue(block eventContentModel.Block, values map[string]any, now time.Time) bool {
	if at, ok := showFrom(block, values); ok && now.Before(at) {
		return false
	}
	for _, rule := range block.Visibility {
		if moves(rule.Variable) && !conditionHolds(values[rule.Variable], rule.Operator, rule.Value) {
			return false
		}
	}
	return true
}

// timedDocument is a document as the public is sent it at one moment.
type timedDocument struct {
	Document eventContentModel.Document
	// Held: a block of the document is not in Document as it is saved.
	Held bool
	// NextChangeAt is the next moment of the event clock at which another set of blocks is due; nil when none is known.
	NextChangeAt *time.Time
}

// clockBoundaries are the known moments ahead at which the event changes its state by the clock, soonest first. The
// start of an event that waits for its button is not known.
func clockBoundaries(l eventModel.Lifecycle, now time.Time) []time.Time {
	var out []time.Time
	add := func(at *time.Time) {
		if at != nil && at.After(now) {
			out = append(out, *at)
		}
	}
	if l.StartMode == eventModel.StartBySchedule || l.Pressed() {
		add(&l.StartAt)
	}
	add(l.EffectiveFinishAt())
	slices.SortFunc(out, time.Time.Compare)
	return out
}

// withShowFrom adds the moments ahead at which blocks of the document are set to appear.
func withShowFrom(boundaries []time.Time, document eventContentModel.Document, values map[string]any, now time.Time) []time.Time {
	out := slices.Clone(boundaries)
	for _, block := range document.Blocks {
		if at, ok := showFrom(block, values); ok && at.After(now) {
			out = append(out, at)
		}
	}
	slices.SortFunc(out, time.Time.Compare)
	return slices.CompactFunc(out, time.Time.Equal)
}

// dueDocument keeps the blocks whose time has come. A block that comes later leaves a placeholder with its place and
// its moment and nothing of itself; one whose moment is not known leaves nothing.
func dueDocument(document eventContentModel.Document, boundaries []time.Time, now time.Time, valuesAt func(time.Time) map[string]any) timedDocument {
	current := valuesAt(now)
	boundaries = withShowFrom(boundaries, document, current, now)
	ahead := make([]map[string]any, len(boundaries))
	for i, at := range boundaries {
		ahead[i] = valuesAt(at)
	}
	out := timedDocument{Document: eventContentModel.Document{Blocks: make([]eventContentModel.Block, 0, len(document.Blocks))}}
	next := len(boundaries)
	for _, block := range document.Blocks {
		due := blockDue(block, current, now)
		for i := range boundaries {
			if blockDue(block, ahead[i], boundaries[i]) != due {
				next = min(next, i)
				break
			}
		}
		if due {
			// The server has decided: the site is not asked to count the moment again by its own clock.
			block.ShowFromSource, block.ShowFromVariable, block.ShowFromDate = "", "", ""
			out.Document.Blocks = append(out.Document.Blocks, block)
			continue
		}
		out.Held = true
		for i := range boundaries {
			if blockDue(block, ahead[i], boundaries[i]) {
				out.Document.Blocks = append(out.Document.Blocks, eventContentModel.Block{
					ID: block.ID, Type: eventContentModel.BlockPending, ShowAt: boundaries[i].UTC().Format(time.RFC3339Nano),
				})
				break
			}
		}
	}
	if next < len(boundaries) {
		out.NextChangeAt = &boundaries[next]
	}
	return out
}

func conditionHolds(actual any, operator string, expected any) bool {
	if at, ok := asMoment(actual); ok {
		want, wantOK := asMoment(expected)
		switch operator {
		case "before":
			return wantOK && at.Before(want)
		case "after":
			return wantOK && at.After(want)
		case "equals":
			return wantOK && at.Equal(want)
		case "not_equals":
			return !wantOK || !at.Equal(want)
		}
		return false
	}
	if actual == nil {
		return false
	}
	if a, ok := asNumber(actual); ok {
		e, eok := asNumber(expected)
		switch operator {
		case "equals":
			return eok && a == e
		case "not_equals":
			return !eok || a != e
		case "greater_than":
			return eok && a > e
		case "greater_or_equal":
			return eok && a >= e
		case "less_than":
			return eok && a < e
		case "less_or_equal":
			return eok && a <= e
		}
		return false
	}
	switch operator {
	case "equals":
		return actual == expected
	case "not_equals":
		return actual != expected
	}
	return false
}

func asMoment(value any) (time.Time, bool) {
	switch v := value.(type) {
	case time.Time:
		return v, true
	case *time.Time:
		if v != nil {
			return *v, true
		}
	case string:
		if parsed, err := time.Parse(time.RFC3339, v); err == nil {
			return parsed, true
		}
	}
	return time.Time{}, false
}

func asNumber(value any) (float64, bool) {
	switch v := value.(type) {
	case int:
		return float64(v), true
	case int32:
		return float64(v), true
	case int64:
		return float64(v), true
	case *int64:
		if v != nil {
			return float64(*v), true
		}
	case float64:
		return v, true
	}
	return 0, false
}
