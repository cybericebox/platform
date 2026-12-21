package exerciseModel

import (
	"bytes"
	"encoding/json"

	"github.com/gofrs/uuid"
)

// MaxNarrativeBytes bounds the story and the solution text, each as its rich-text document.
const MaxNarrativeBytes = 64 << 10

// Narrative is what a big task tells beside its questions: a cover image, a story that opens the task and a solution
// text the organizer may open after the event. It belongs to the version, so it travels with every copy of one. Every
// part is optional; the stored form is one JSON object with the keys cover, story and solution, a missing key being
// "none". The story and the solution are rich-text documents of the same shape as the description of a task, without
// substitutions.
type Narrative struct {
	// CoverFileID is a stored picture (a raster type); it is referenced from the version like an attachment.
	CoverFileID *uuid.UUID      `json:"cover,omitempty"`
	Story       json.RawMessage `json:"story,omitempty"`
	Solution    json.RawMessage `json:"solution,omitempty"`
}

// IsZero reports a narrative with no part.
func (n Narrative) IsZero() bool {
	return n.CoverFileID == nil && len(n.Story) == 0 && len(n.Solution) == 0
}

// Normalize drops the parts that say nothing (a null or an empty document) and compacts the rest, so two equal
// narratives are equal as stored.
func (n Narrative) Normalize() Narrative {
	n.Story = compactDocument(n.Story)
	n.Solution = compactDocument(n.Solution)
	if n.CoverFileID != nil && *n.CoverFileID == uuid.Nil {
		n.CoverFileID = nil
	}
	return n
}

func compactDocument(raw json.RawMessage) json.RawMessage {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) {
		return nil
	}
	var out bytes.Buffer
	if err := json.Compact(&out, trimmed); err != nil {
		return trimmed // the shape check names it
	}
	return out.Bytes()
}

// Validate checks the shape of the parts: a document is a JSON object of at most MaxNarrativeBytes and holds no
// substitution (nothing is substituted in a text the participant reads).
func (n Narrative) Validate() error {
	for _, part := range []struct {
		field string
		doc   json.RawMessage
	}{{"story", n.Story}, {"solution", n.Solution}} {
		if len(part.doc) == 0 {
			continue
		}
		var object map[string]json.RawMessage
		if len(part.doc) > MaxNarrativeBytes || json.Unmarshal(part.doc, &object) != nil || object == nil {
			return ErrNarrativeInvalid.WithPublicContext("field", part.field).Err()
		}
		if hasSubstitutionInJSON(part.doc) {
			return ErrNarrativeInvalid.WithPublicContext("field", part.field).Err()
		}
	}
	return nil
}

// MarshalNarrative is the stored form: an object, {} when there is nothing.
func MarshalNarrative(n Narrative) ([]byte, error) {
	return json.Marshal(n.Normalize())
}

// UnmarshalNarrative reads the stored form; an empty value is no narrative.
func UnmarshalNarrative(raw []byte) (Narrative, error) {
	if len(bytes.TrimSpace(raw)) == 0 {
		return Narrative{}, nil
	}
	var n Narrative
	if err := json.Unmarshal(raw, &n); err != nil {
		return Narrative{}, err
	}
	return n.Normalize(), nil
}

// FileIDs are the version's stored files: the ones its tasks attach and the cover.
func (v ExerciseVersion) FileIDs() []uuid.UUID {
	ids := CollectFileIDs(v.Variants)
	if v.Narrative.CoverFileID != nil {
		ids = append(ids, *v.Narrative.CoverFileID)
	}
	return ids
}
