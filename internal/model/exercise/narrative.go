package exerciseModel

import (
	"bytes"
	"encoding/json"
	"fmt"
	"slices"

	"github.com/gofrs/uuid"
)

// MaxNarrativeBytes bounds the story as its rich-text document.
const MaxNarrativeBytes = 64 << 10

// Narrative is what a big task tells beside its questions: a cover image and a story that opens the task. It belongs to
// the version, so it travels with every copy of one. Both parts are optional; the stored form is one JSON object with
// the keys cover and story, a missing key being "none". The story is a rich-text document of the same shape as the
// description of a task, without substitutions. The platform keeps no solution texts.
type Narrative struct {
	// CoverFileID is a stored picture (a raster type); it is referenced from the version like an attachment.
	CoverFileID *uuid.UUID      `json:"cover,omitempty"`
	Story       json.RawMessage `json:"story,omitempty"`
	// Files are the files of the whole module, listed where it opens; like the attachments of a task.
	Files []AttachmentRef `json:"files,omitempty"`
}

// IsZero reports a narrative with no part.
func (n Narrative) IsZero() bool {
	return n.CoverFileID == nil && len(n.Story) == 0 && len(n.Files) == 0
}

// Normalize drops the parts that say nothing (a null or an empty document) and compacts the rest, so two equal
// narratives are equal as stored.
func (n Narrative) Normalize() Narrative {
	n.Story = compactDocument(n.Story)
	if n.CoverFileID != nil && *n.CoverFileID == uuid.Nil {
		n.CoverFileID = nil
	}
	if len(n.Files) == 0 {
		n.Files = nil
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

// Validate checks the shape of the story (a JSON object of at most MaxNarrativeBytes that holds no substitution:
// nothing is substituted in a text the participant reads) and that every file names a stored one.
func (n Narrative) Validate() error {
	bad := ""
	var object map[string]json.RawMessage
	if len(n.Story) > 0 && (len(n.Story) > MaxNarrativeBytes || json.Unmarshal(n.Story, &object) != nil || object == nil || hasSubstitutionInJSON(n.Story)) {
		bad = "story"
	}
	for i, file := range n.Files {
		if bad == "" && file.FileID == uuid.Nil {
			bad = fmt.Sprintf("files[%d]", i+1)
		}
	}
	if bad != "" {
		return ErrNarrativeInvalid.WithPublicContext("field", bad).Err()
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
	for _, file := range v.Narrative.Files {
		ids = append(ids, file.FileID)
	}
	return ids
}

// WithNarrativeFiles is the variants and, as one more, the files of the narrative, so that what walks the files of the
// variants walks these too. A change of a reference through it changes the narrative.
func WithNarrativeFiles(variants []Variant, n Narrative) []Variant {
	if len(n.Files) == 0 {
		return variants
	}
	return append(slices.Clone(variants), Variant{Tasks: []Task{{Attachments: n.Files}}})
}
