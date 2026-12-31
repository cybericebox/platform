package exerciseModel

import "github.com/gofrs/uuid"

// TestAnswer is the last answer the owner of a test run put in for one task and whether it was right: a typed Value, the
// chosen Options or the pairs of Matches.
type TestAnswer struct {
	TaskID  uuid.UUID         `json:"-"`
	Value   string            `json:"value,omitempty"`
	Options []uuid.UUID       `json:"options,omitempty"`
	Matches []TestAnswerMatch `json:"matches,omitempty"`
	Correct bool              `json:"correct"`
}

// TestAnswerMatch is one chosen pair of a matching table.
type TestAnswerMatch struct {
	Left  uuid.UUID `json:"left"`
	Right uuid.UUID `json:"right"`
}
