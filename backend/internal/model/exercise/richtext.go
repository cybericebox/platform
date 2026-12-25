package exerciseModel

import (
	"bytes"
	"encoding/json"
	"fmt"
	"iter"
	"strings"

	appErr "github.com/cybericebox/platform/backend/pkg/err"
)

// A rich text (a description, a story, the text of a theory block, a hint) is a document of the editor:
// {"root":{"type":"root","children":[...]}}. Anything else is stored as it is and then shows as an empty place, so what
// comes in (the import and the editor's save) is checked. Stored content is never checked on reading.

// isRichText reports an absent value (nothing or null) or a document of the editor.
func isRichText(raw json.RawMessage) bool {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) {
		return true
	}
	var document, root map[string]json.RawMessage
	var kind string
	var children []json.RawMessage
	return json.Unmarshal(trimmed, &document) == nil && json.Unmarshal(document["root"], &root) == nil &&
		json.Unmarshal(root["type"], &kind) == nil && kind == "root" &&
		json.Unmarshal(root["children"], &children) == nil && children != nil
}

// isHintText: a hint is plain text or a document written as a JSON string. Only an object with a "root" key is meant
// as a document; any other text is shown as it is.
func isHintText(text string) bool {
	trimmed := strings.TrimSpace(text)
	var object map[string]json.RawMessage
	if !strings.HasPrefix(trimmed, "{") || json.Unmarshal([]byte(trimmed), &object) != nil {
		return true
	}
	if _, document := object["root"]; !document {
		return true
	}
	return isRichText(json.RawMessage(trimmed))
}

func richTextInvalid(field string) appErr.ErrorCreator {
	return ErrRichTextInvalid.WithPublicContext("field", field)
}

// ValidateRichText checks the texts of the tasks of a variant that comes in; field is the path under the task.
func (v Variant) ValidateRichText() error {
	return firstFailure(v.richTextFailures)
}

// RichTextFailures is every failure of ValidateRichText, one per task.
func (v Variant) RichTextFailures() iter.Seq[error] { return every(v.richTextFailures) }

func (v Variant) richTextFailures(f *failures) {
	for _, task := range v.Tasks {
		field := ""
		if !isRichText(task.Description) {
			field = "description"
		}
		for i, hint := range task.Hints {
			if field == "" && !isHintText(hint.Text) {
				field = fmt.Sprintf("hints[%d].text", i+1)
			}
		}
		for i, block := range task.Content {
			if field == "" && !isRichText(block.Doc) {
				field = fmt.Sprintf("content[%d].doc", i+1)
			}
		}
		if field != "" {
			f.add(forTask(richTextInvalid(field), task).Err())
		}
	}
}

// ValidateRichText checks the story of a narrative that comes in.
func (n Narrative) ValidateRichText() error {
	if isRichText(n.Story) {
		return nil
	}
	return richTextInvalid("story").Err()
}
