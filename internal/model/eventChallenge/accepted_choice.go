package eventChallengeModel

import "encoding/json"

// AcceptedChoice is one more right set of options (or pairs) a correction accepts beside the key. It belongs to one
// variant of the task: linked variants show the same items and have keys of their own.
type AcceptedChoice struct {
	Variant int32 `json:"variant"`
	Choice
}

// Value is the stored form, the same for the same set whatever order it was sent in (the choice is canonical already).
func (c AcceptedChoice) Value() (string, error) {
	raw, err := json.Marshal(c)
	return string(raw), err
}

// ParseAcceptedChoice reads a stored value; false for one that is not a set of items.
func ParseAcceptedChoice(value string) (AcceptedChoice, bool) {
	var c AcceptedChoice
	if json.Unmarshal([]byte(value), &c) != nil || c.Empty() {
		return AcceptedChoice{}, false
	}
	return c, true
}

// Accepts reports whether a stored answer of a team with this variant is the accepted set.
func (c AcceptedChoice) Accepts(variant int32, answer string) bool {
	if c.Variant != variant {
		return false
	}
	raw, err := json.Marshal(c.Choice)
	return err == nil && string(raw) == answer
}
