package eventContentModel

// SensitiveRetentionDays is how long after the end of the event the answers to sensitive questions are kept. The form tells
// the person this number next to the question.
const SensitiveRetentionDays = 30

// SensitiveKeys is the set of keys of the sensitive questions of the document.
func (d Document) SensitiveKeys() map[string]bool {
	var keys map[string]bool
	for _, block := range d.Blocks {
		if block.Type == BlockField && block.Sensitive && block.Key != "" {
			if keys == nil {
				keys = map[string]bool{}
			}
			keys[block.Key] = true
		}
	}
	return keys
}

// HasSensitive says the document asks something sensitive.
func (d Document) HasSensitive() bool { return len(d.SensitiveKeys()) > 0 }

// WithoutSensitiveAnswers is a copy of the answers without the sensitive ones; the receiver's answers are not modified.
func WithoutSensitiveAnswers(answers map[string]any, sensitive map[string]bool) map[string]any {
	if len(sensitive) == 0 || answers == nil {
		return answers
	}
	out := make(map[string]any, len(answers))
	for key, value := range answers {
		if !sensitive[key] {
			out[key] = value
		}
	}
	return out
}
