package event

import (
	"time"

	eventContentModel "github.com/cybericebox/backend/internal/model/eventContent"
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

// blockDue says no "show when" rule of the block on a clock value fails now. Rules on other values are left to the
// site, which follows them as they change.
func blockDue(block eventContentModel.Block, values map[string]any) bool {
	for _, rule := range block.Visibility {
		if clockVariables[rule.Variable] && !conditionHolds(values[rule.Variable], rule.Operator, rule.Value) {
			return false
		}
	}
	return true
}

// dueBlocks is the document without the blocks whose time has not come: what the public is sent. dropped says
// whether any was left out.
func dueBlocks(document eventContentModel.Document, values map[string]any) (due eventContentModel.Document, dropped bool) {
	due.Blocks = make([]eventContentModel.Block, 0, len(document.Blocks))
	for _, block := range document.Blocks {
		if blockDue(block, values) {
			due.Blocks = append(due.Blocks, block)
		} else {
			dropped = true
		}
	}
	return due, dropped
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
