package exerciseModel

import (
	"bytes"
	"crypto/sha256"
	"slices"
	"strconv"

	"github.com/gofrs/uuid"
)

// Key is what makes an answer right, without the ids of the items: two answers with the same key are judged alike.
func (a AnswerCheck) Key() []string {
	key := slices.Clone(a.Values)
	add := func(kind string, parts ...string) {
		entry := kind
		for _, part := range parts {
			entry += " " + strconv.Quote(part)
		}
		key = append(key, entry)
	}
	for _, spelling := range a.Accept {
		add("accept", spelling)
	}
	if a.Pattern != "" {
		add("pattern", a.Pattern)
	}
	for _, option := range a.Options {
		add("option", option.Text, strconv.FormatBool(option.Correct))
	}
	for _, pair := range a.Pairs {
		add("pair", pair.Left, pair.Right)
	}
	for _, item := range a.Distractors {
		add("distractor", item.Text)
	}
	return key
}

// AnswerKey is the key of the check's answer, nil without one.
func (c Check) AnswerKey() []string {
	if c.Answer == nil {
		return nil
	}
	return c.Answer.Key()
}

// takeKey turns a copy of the base's answer into the answer of a linked variant. The kind of the answer and its
// settings stay the base's. What is right is own's; a variant that lists nothing of its own takes the base's spellings,
// pattern, options or matching table (with the same item ids) and is marked Inherited. Values are never inherited: a
// linked variant is meant to differ by them. Lists already inherited by an earlier sync do not count as own, so a change
// of the base reaches them.
func (a *AnswerCheck) takeKey(own AnswerCheck) {
	if own.Inherited {
		own = AnswerCheck{Values: own.Values}
	}
	base := *a
	a.Values, a.Accept, a.Pattern = own.Values, own.Accept, own.Pattern
	a.Options, a.Pairs, a.Distractors = own.Options, own.Pairs, own.Distractors
	a.Inherited = false
	switch base.Type {
	case AnswerTypeText:
		if len(own.Values) == 0 && len(own.Accept) == 0 && own.Pattern == "" && !base.Pinned() {
			a.Accept, a.Pattern, a.Inherited = base.Accept, base.Pattern, true
		}
	case AnswerTypeOne, AnswerTypeMany:
		if len(own.Options) == 0 && len(base.Options) > 0 {
			a.Options, a.Inherited = base.Options, true
		}
	case AnswerTypeMatch:
		if len(own.Pairs) == 0 && len(own.Distractors) == 0 && len(base.Pairs) > 0 {
			a.Pairs, a.Distractors, a.Inherited = base.Pairs, base.Distractors, true
		}
	}
}

// hasLists reports whether the answer lists what is right (spellings, a pattern, options or a matching table).
func (a AnswerCheck) hasLists() bool {
	return len(a.Accept) > 0 || a.Pattern != "" || len(a.Options) > 0 || len(a.Pairs) > 0 || len(a.Distractors) > 0
}

// shuffled orders items by a digest of their ids: an order that says nothing about how the author listed them or which
// belong together, and the same on every read.
func shuffled(items []AnswerItem) []AnswerItem {
	digest := func(id uuid.UUID) []byte { sum := sha256.Sum256(id.Bytes()); return sum[:] }
	slices.SortStableFunc(items, func(a, b AnswerItem) int { return bytes.Compare(digest(a.ID), digest(b.ID)) })
	return items
}

// Items are the options of a choice and the two columns of a matching table as a reader who may not see the solution
// gets them: ids and texts only, in an order that says nothing about what is right.
func (a AnswerCheck) Items() (options, left, right []AnswerItem) {
	out := a.redacted()
	for _, option := range out.Options {
		options = append(options, AnswerItem{ID: option.ID, Text: option.Text})
	}
	if len(out.Left) > 0 {
		left, right = out.Left, out.Right
	}
	return options, left, right
}

// redacted is the answer as a reader who may not see the solution gets it: no value, spelling, pattern, mark or pairing;
// the options and the two columns of a matching table in an order of their own.
func (a AnswerCheck) redacted() AnswerCheck {
	options := make([]AnswerItem, 0, len(a.Options))
	for _, option := range a.Options {
		options = append(options, AnswerItem{ID: option.ID, Text: option.Text})
	}
	var left, right []AnswerItem
	for _, pair := range a.Pairs {
		left = append(left, AnswerItem{ID: pair.LeftID, Text: pair.Left})
		right = append(right, AnswerItem{ID: pair.RightID, Text: pair.Right})
	}
	right = append(right, a.Distractors...)
	out := AnswerCheck{Type: a.Type, InputHint: a.InputHint, IgnoreCase: a.IgnoreCase, Trim: a.Trim}
	for _, item := range shuffled(options) {
		out.Options = append(out.Options, AnswerOption{ID: item.ID, Text: item.Text})
	}
	out.Left, out.Right = shuffled(left), shuffled(right)
	return out
}
