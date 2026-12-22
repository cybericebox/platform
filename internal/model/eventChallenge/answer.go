package eventChallengeModel

import (
	"bytes"
	"cmp"
	"crypto/sha256"
	"encoding/json"
	"slices"
	"strings"

	"github.com/gofrs/uuid"

	challengeAttempt "github.com/cybericebox/backend/internal/model/challengeAttempt"
	exerciseModel "github.com/cybericebox/backend/internal/model/exercise"
)

// TaskType is how a task on an event board is answered. The values are stored (event_challenges.task_type).
type TaskType int16

const (
	TaskTypeFlag TaskType = iota
	TaskTypeText
	TaskTypeReviewed
	TaskTypeOne
	TaskTypeMany
	TaskTypeMatch
	// TaskTypeTheory is only read: no answer, no points.
	TaskTypeTheory
)

// TaskTypeOf is the type of a task of the catalog. A task checked by a lab state does not reach an event.
func TaskTypeOf(task exerciseModel.Task) TaskType {
	switch {
	case task.IsTheory():
		return TaskTypeTheory
	case task.Check.Reviewed != nil:
		return TaskTypeReviewed
	case task.Check.Answer == nil:
		return TaskTypeFlag
	}
	switch task.Check.Answer.Type {
	case exerciseModel.AnswerTypeText:
		return TaskTypeText
	case exerciseModel.AnswerTypeOne:
		return TaskTypeOne
	case exerciseModel.AnswerTypeMany:
		return TaskTypeMany
	case exerciseModel.AnswerTypeMatch:
		return TaskTypeMatch
	}
	return TaskTypeFlag
}

// FullCredit is the credit of an answer that is wholly right, in thousandths.
const FullCredit int16 = 1000

// AnswerKey is what makes the answer of a team right when no single value is pinned for it: the accepted spellings and
// the pattern of a text, the right options, the pairing of a matching table. It is pinned with the team's copy and is
// never sent to a participant.
type AnswerKey struct {
	Type       exerciseModel.AnswerType `json:"type"`
	Accept     []string                 `json:"accept,omitempty"`
	Pattern    string                   `json:"pattern,omitempty"`
	IgnoreCase bool                     `json:"ignore_case,omitempty"`
	NoTrim     bool                     `json:"no_trim,omitempty"`
	Correct    []uuid.UUID              `json:"correct,omitempty"`
	// Pairs maps the id of a left item to the id of its right item.
	Pairs map[uuid.UUID]uuid.UUID `json:"pairs,omitempty"`
}

// AnswerKeyFor is the key to pin with a team's copy of the task, as stored; nil for a task judged by the team's own
// expected value, reviewed by a person or only read.
func AnswerKeyFor(task exerciseModel.Task) (json.RawMessage, error) {
	answer := task.Check.Answer
	if task.IsTheory() || answer == nil || answer.Pinned() {
		return nil, nil
	}
	key := AnswerKey{Type: answer.Type, Accept: answer.Accept, Pattern: answer.Pattern, IgnoreCase: answer.IgnoreCase, NoTrim: !answer.TrimEffective()}
	for _, option := range answer.Options {
		if option.Correct {
			key.Correct = append(key.Correct, option.ID)
		}
	}
	if len(answer.Pairs) > 0 {
		key.Pairs = make(map[uuid.UUID]uuid.UUID, len(answer.Pairs))
		for _, pair := range answer.Pairs {
			key.Pairs[pair.LeftID] = pair.RightID
		}
	}
	return json.Marshal(key)
}

// Match is one chosen pair of a matching table.
type Match struct {
	Left  uuid.UUID `json:"left"`
	Right uuid.UUID `json:"right"`
}

// Choice is the answer to a choice or a matching task: the ids of the chosen items.
type Choice struct {
	Options []uuid.UUID `json:"options,omitempty"`
	Matches []Match     `json:"matches,omitempty"`
}

// IsChoice reports whether a task of this type is answered by choosing items, not by typing.
func IsChoice(t exerciseModel.AnswerType) bool {
	return t == exerciseModel.AnswerTypeOne || t == exerciseModel.AnswerTypeMany || t == exerciseModel.AnswerTypeMatch
}

// CanonicalChoice checks a choice against the items the team sees and returns its stored form: the same choice is the
// same text whatever order it was sent in. One option for a one-option task, at least one for several, and one right
// item for every left item of a matching table, none used twice.
func (a SnapshotAnswer) CanonicalChoice(choice Choice) (string, error) {
	invalid := challengeAttempt.ErrAnswerInvalid.Err()
	known := func(items []exerciseModel.AnswerItem) map[uuid.UUID]bool {
		out := make(map[uuid.UUID]bool, len(items))
		for _, item := range items {
			out[item.ID] = true
		}
		return out
	}
	// take marks an id used; an id that is unknown or already used fails.
	take := func(free map[uuid.UUID]bool, id uuid.UUID) bool {
		if !free[id] {
			return false
		}
		delete(free, id)
		return true
	}
	out := Choice{}
	switch a.Type {
	case exerciseModel.AnswerTypeOne, exerciseModel.AnswerTypeMany:
		if len(choice.Matches) > 0 || len(choice.Options) == 0 || a.Type == exerciseModel.AnswerTypeOne && len(choice.Options) != 1 {
			return "", invalid
		}
		free := known(a.Options)
		for _, id := range choice.Options {
			if !take(free, id) {
				return "", invalid
			}
		}
		out.Options = slices.SortedFunc(slices.Values(choice.Options), compareIDs)
	case exerciseModel.AnswerTypeMatch:
		if len(choice.Options) > 0 || len(choice.Matches) != len(a.Left) {
			return "", invalid
		}
		left, right := known(a.Left), known(a.Right)
		for _, match := range choice.Matches {
			if !take(left, match.Left) || !take(right, match.Right) {
				return "", invalid
			}
		}
		out.Matches = slices.Clone(choice.Matches)
		slices.SortFunc(out.Matches, func(x, y Match) int { return compareIDs(x.Left, y.Left) })
	default:
		return "", invalid
	}
	raw, err := json.Marshal(out)
	return string(raw), err
}

// MaxChoiceItems bounds what a choice may list before it is looked at; no question offers more.
const MaxChoiceItems = exerciseModel.MaxMatchRightItems

func (c Choice) Empty() bool { return len(c.Options) == 0 && len(c.Matches) == 0 }

// TooLong reports a choice that lists more than any question offers.
func (c Choice) TooLong() bool {
	return len(c.Options) > MaxChoiceItems || len(c.Matches) > MaxChoiceItems
}

// Identity is the same text for the same choice whatever order it was sent in, "" for no choice. It identifies a
// request and is not checked against a question.
func (c Choice) Identity() string {
	if c.Empty() {
		return ""
	}
	sorted := Choice{Options: slices.SortedFunc(slices.Values(c.Options), compareIDs), Matches: slices.Clone(c.Matches)}
	slices.SortFunc(sorted.Matches, func(x, y Match) int {
		return cmp.Or(compareIDs(x.Left, y.Left), compareIDs(x.Right, y.Right))
	})
	raw, err := json.Marshal(sorted)
	if err != nil {
		return ""
	}
	return "\x00" + string(raw)
}

// Judge tells whether an answer is right and what share of the task's value it earns. keyRaw is the team's key when
// the task has one, else expected is the value pinned for the team; trimmed is the typed value (or the stored form of
// a choice) without edge spaces, raw as sent.
func (a SnapshotAnswer) Judge(keyRaw json.RawMessage, expected, trimmed, raw string) (bool, int16, error) {
	if len(keyRaw) == 0 || a.Reviewed {
		if a.Matches(expected, trimmed, raw) {
			return true, FullCredit, nil
		}
		return false, 0, nil
	}
	var key AnswerKey
	if err := json.Unmarshal(keyRaw, &key); err != nil {
		return false, 0, err
	}
	typed := trimmed
	if key.NoTrim {
		typed = raw
	}
	credit := key.Credit(typed, len(a.Options))
	return credit == FullCredit, credit, nil
}

// IsTheorySnapshot reports whether the task of a pinned snapshot is only read.
func IsTheorySnapshot(snapshot json.RawMessage) bool {
	var value struct {
		Kind exerciseModel.TaskKind `json:"kind"`
	}
	return json.Unmarshal(snapshot, &value) == nil && value.Kind == exerciseModel.TaskKindTheory
}

// Describe writes a stored choice in the words of the question, for the people who run the event. An answer that is
// not a choice of this question is returned as it is.
func (a SnapshotAnswer) Describe(stored string) string {
	var choice Choice
	if !IsChoice(a.Type) || json.Unmarshal([]byte(stored), &choice) != nil || choice.Empty() {
		return stored
	}
	text := func(items []exerciseModel.AnswerItem, id uuid.UUID) string {
		for _, item := range items {
			if item.ID == id {
				return item.Text
			}
		}
		return "?"
	}
	var parts []string
	for _, id := range choice.Options {
		parts = append(parts, text(a.Options, id))
	}
	for _, match := range choice.Matches {
		parts = append(parts, text(a.Left, match.Left)+" → "+text(a.Right, match.Right))
	}
	return strings.Join(parts, "; ")
}

// DescribeKey writes what is right in the words of the question, for the people who run the event; "" without a key.
func (a SnapshotAnswer) DescribeKey(keyRaw json.RawMessage) string {
	var key AnswerKey
	if len(keyRaw) == 0 || json.Unmarshal(keyRaw, &key) != nil {
		return ""
	}
	if key.Type == exerciseModel.AnswerTypeText {
		parts := slices.Clone(key.Accept)
		if key.Pattern != "" {
			parts = append(parts, "/"+key.Pattern+"/")
		}
		return strings.Join(parts, "; ")
	}
	choice := Choice{Options: key.Correct}
	// The pairs are listed in the order of the left column.
	for _, item := range a.Left {
		if right, ok := key.Pairs[item.ID]; ok {
			choice.Matches = append(choice.Matches, Match{Left: item.ID, Right: right})
		}
	}
	raw, err := json.Marshal(choice)
	if err != nil {
		return ""
	}
	return a.Describe(string(raw))
}

func compareIDs(a, b uuid.UUID) int { return bytes.Compare(a[:], b[:]) }

// Credit judges an answer against a team's key, in thousandths. typed is the answer as typed (a text) or the stored form
// of a choice; offered is how many options the question has. Several options earn the share of the right ones chosen
// less the share of the wrong ones chosen (so wrong marks take points away and marking everything gives nothing), a
// matching table the share of right pairs.
func (k AnswerKey) Credit(typed string, offered int) int16 {
	if k.Type == exerciseModel.AnswerTypeText {
		trim := !k.NoTrim
		if (exerciseModel.AnswerCheck{Accept: k.Accept, Pattern: k.Pattern, IgnoreCase: k.IgnoreCase, Trim: &trim}).MatchesListed(typed) {
			return FullCredit
		}
		return 0
	}
	var choice Choice
	if json.Unmarshal([]byte(typed), &choice) != nil {
		return 0
	}
	right, wrong, total := 0, 0, 0
	switch k.Type {
	case exerciseModel.AnswerTypeOne, exerciseModel.AnswerTypeMany:
		total = len(k.Correct)
		for _, id := range choice.Options {
			if slices.Contains(k.Correct, id) {
				right++
			} else {
				wrong++
			}
		}
		if k.Type == exerciseModel.AnswerTypeOne && (right != 1 || wrong > 0) {
			return 0
		}
		// right/total - wrong/others, over one denominator; a question with no wrong option has nothing to take away.
		if others := offered - total; others > 0 && total > 0 {
			return int16(max(0, right*others-wrong*total) * int(FullCredit) / (total * others))
		}
	case exerciseModel.AnswerTypeMatch:
		total = len(k.Pairs)
		for _, match := range choice.Matches {
			if want, ok := k.Pairs[match.Left]; ok && want == match.Right {
				right++
			}
		}
	}
	if total == 0 {
		return 0
	}
	return int16(min(right, total) * int(FullCredit) / total)
}

// OrderedFor is the snapshot with the items of a choice or a matching table in the order of one team's copy: the same on
// every read, different between teams, and nothing to store. Any other snapshot is returned as it is.
func OrderedFor(snapshot json.RawMessage, teamChallengeID uuid.UUID) json.RawMessage {
	answer := AnswerOfSnapshot(snapshot)
	if !IsChoice(answer.Type) {
		return snapshot
	}
	var fields map[string]json.RawMessage
	if json.Unmarshal(snapshot, &fields) != nil {
		return snapshot
	}
	for _, items := range [][]exerciseModel.AnswerItem{answer.Options, answer.Left, answer.Right} {
		digest := func(id uuid.UUID) []byte {
			sum := sha256.Sum256(append(teamChallengeID.Bytes(), id.Bytes()...))
			return sum[:]
		}
		slices.SortStableFunc(items, func(a, b exerciseModel.AnswerItem) int { return bytes.Compare(digest(a.ID), digest(b.ID)) })
	}
	raw, err := json.Marshal(answer)
	if err != nil {
		return snapshot
	}
	fields["answer"] = raw
	ordered, err := json.Marshal(fields)
	if err != nil {
		return snapshot
	}
	return ordered
}
