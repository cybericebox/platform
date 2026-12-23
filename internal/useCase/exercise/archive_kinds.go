package exercise

import (
	"encoding/json"
	"fmt"

	"github.com/gofrs/uuid"

	exerciseModel "github.com/cybericebox/backend/internal/model/exercise"
)

// archiveSchemaTheory is the document version with theory tasks and the answer kinds that list what is right. A document
// of cib-exercise/1.0 is read as before; the platform writes 2.0 only for a task that needs it, so that what reads 1.0
// keeps reading everything it could.
const archiveSchemaTheory = "cib-exercise/2.0"

type (
	// archiveContentV2 is one block of a theory task; file names a file of the task folder.
	archiveContentV2 struct {
		Type    exerciseModel.ContentType `json:"type"`
		Doc     json.RawMessage           `json:"doc,omitempty"`
		File    string                    `json:"file,omitempty"`
		Name    string                    `json:"name,omitempty"`
		Alt     string                    `json:"alt,omitempty"`
		Title   string                    `json:"title,omitempty"`
		Caption string                    `json:"caption,omitempty"`
		// Poster and Subtitles name files of the task folder, like File.
		Poster    string                      `json:"poster,omitempty"`
		Subtitles string                      `json:"subtitles,omitempty"`
		Provider  exerciseModel.EmbedProvider `json:"provider,omitempty"`
		VideoID   string                      `json:"video_id,omitempty"`
	}

	archiveOptionV2 struct {
		ID      string `json:"id,omitempty"`
		Text    string `json:"text"`
		Correct bool   `json:"correct,omitempty"`
	}
	archivePairV2 struct {
		LeftID  string `json:"left_id,omitempty"`
		Left    string `json:"left"`
		RightID string `json:"right_id,omitempty"`
		Right   string `json:"right"`
	}
	archiveItemV2 struct {
		ID   string `json:"id,omitempty"`
		Text string `json:"text"`
	}
)

// needsTheorySchema reports a task or an answer that cib-exercise/1.0 cannot say.
func (t archiveTaskV2) needsTheorySchema() bool {
	if t.Kind != "" || len(t.Content) > 0 {
		return true
	}
	if t.Check == nil || t.Check.Answer == nil {
		return false
	}
	a := t.Check.Answer
	switch a.Type {
	case exerciseModel.AnswerTypeOne, exerciseModel.AnswerTypeMany, exerciseModel.AnswerTypeMatch:
		return true
	}
	return len(a.Accept) > 0 || a.Pattern != "" || len(a.Options) > 0 || len(a.Pairs) > 0 || len(a.Distractors) > 0
}

func (d archiveDocV2) needsTheorySchema() bool {
	for _, version := range d.Versions {
		// The files of the whole module are part of 2.0 only.
		if version.Narrative != nil && len(version.Narrative.Files) > 0 {
			return true
		}
		for _, variant := range version.Variants {
			for _, task := range variant.Tasks {
				if task.needsTheorySchema() {
					return true
				}
			}
		}
	}
	return false
}

// choicesToDomain reads the lists of an answer; ids are optional (an item without one gets one on save).
func (a *archiveAnswerV2) choicesToDomain(path string, out *exerciseModel.AnswerCheck) error {
	var failure error
	id := func(where, value string) uuid.UUID {
		parsed, err := optionalUUID(where, value)
		if err != nil && failure == nil {
			failure = err
		}
		return parsed
	}
	out.Accept, out.Pattern = a.Accept, a.Pattern
	for i, o := range a.Options {
		at := fmt.Sprintf("%s.options[%d].id", path, i+1)
		out.Options = append(out.Options, exerciseModel.AnswerOption{ID: id(at, o.ID), Text: o.Text, Correct: o.Correct})
	}
	for i, p := range a.Pairs {
		at := fmt.Sprintf("%s.pairs[%d]", path, i+1)
		out.Pairs = append(out.Pairs, exerciseModel.AnswerPair{LeftID: id(at+".left_id", p.LeftID), Left: p.Left, RightID: id(at+".right_id", p.RightID), Right: p.Right})
	}
	for i, d := range a.Distractors {
		at := fmt.Sprintf("%s.distractors[%d].id", path, i+1)
		out.Distractors = append(out.Distractors, exerciseModel.AnswerItem{ID: id(at, d.ID), Text: d.Text})
	}
	return failure
}

func exportChoices(a exerciseModel.AnswerCheck, out *archiveAnswerV2) {
	out.Accept, out.Pattern = a.Accept, a.Pattern
	for _, o := range a.Options {
		out.Options = append(out.Options, archiveOptionV2{ID: optionalID(o.ID), Text: o.Text, Correct: o.Correct})
	}
	for _, p := range a.Pairs {
		out.Pairs = append(out.Pairs, archivePairV2{LeftID: optionalID(p.LeftID), Left: p.Left, RightID: optionalID(p.RightID), Right: p.Right})
	}
	for _, d := range a.Distractors {
		out.Distractors = append(out.Distractors, archiveItemV2{ID: optionalID(d.ID), Text: d.Text})
	}
}

// linkedAnswer is the part of an answer a linked variant writes: its own values and lists. Inherited lists are the
// base's and are not repeated.
func linkedAnswer(a exerciseModel.AnswerCheck) *archiveAnswerV2 {
	out := &archiveAnswerV2{Values: a.Values}
	if !a.Inherited {
		exportChoices(a, out)
	}
	return out
}
