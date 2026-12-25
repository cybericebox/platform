package assistant

import (
	"bytes"
	"encoding/json"
	"io"
	"strings"

	assistantModel "github.com/cybericebox/backend/internal/model/assistant"
	"github.com/cybericebox/backend/pkg/exerciseformat"
)

// formatGuide is the description of the module format the brain writes by: the same text the catalog guide gives.
type formatGuide struct {
	Version  string `json:"version"`
	Language string `json:"language"`
	Text     string `json:"text"`
}

// platformSeed are the members of the body of a new session that only the platform sets. Add the next one here (the
// schema of the document): a member of this name that came from the page is dropped, then the platform's is written.
func platformSeed() map[string]any {
	return map[string]any{
		// The assistant reads English; the text of the other language is for the people who read the guide.
		"format_guide": formatGuide{
			Version:  exerciseformat.Version(exerciseformat.LangEN),
			Language: exerciseformat.LangEN,
			Text:     exerciseformat.Guide(exerciseformat.LangEN),
		},
	}
}

// seedSession is the body of the opening of a session as the brain gets it: what the page sent (a new module: nothing;
// an edit: the module and the version) with the platform's own members. A body that is not a JSON object is refused.
func seedSession(call Call) (Call, error) {
	raw := []byte("{}")
	if call.Body != nil {
		var err error
		if raw, err = io.ReadAll(call.Body); err != nil {
			return Call{}, assistantModel.ErrAssistantRejected.WithError(err).Err()
		}
	}
	var body map[string]json.RawMessage
	if err := json.Unmarshal(raw, &body); err != nil || body == nil {
		return Call{}, assistantModel.ErrAssistantRejected.Err()
	}
	for name, value := range platformSeed() {
		// Whatever the page wrote under this name, in any letter case, never reaches the brain.
		for key := range body {
			if strings.EqualFold(key, name) {
				delete(body, key)
			}
		}
		encoded, err := json.Marshal(value)
		if err != nil {
			return Call{}, assistantModel.ErrAssistantRejected.WithError(err).Err()
		}
		body[name] = encoded
	}
	out, err := json.Marshal(body)
	if err != nil {
		return Call{}, assistantModel.ErrAssistantRejected.WithError(err).Err()
	}
	call.Body, call.ContentLength = bytes.NewReader(out), int64(len(out))
	return call, nil
}
