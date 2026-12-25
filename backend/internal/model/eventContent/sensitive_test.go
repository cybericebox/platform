package eventContentModel

import "testing"

func TestSensitiveKeysAndRedaction(t *testing.T) {
	d := Document{Blocks: []Block{
		{ID: "a", Type: BlockField, Key: "city", Input: "text", Label: "City"},
		{ID: "b", Type: BlockField, Key: "passport", Input: "text", Label: "Passport", Sensitive: true},
		{ID: "c", Type: BlockField, Key: "parent_consent", Input: "file", Label: "Consent", Sensitive: true},
	}}
	keys := d.SensitiveKeys()
	if len(keys) != 2 || !keys["passport"] || !keys["parent_consent"] || keys["city"] {
		t.Fatalf("keys: %v", keys)
	}
	if !d.HasSensitive() || (Document{}).HasSensitive() {
		t.Fatal("HasSensitive")
	}
	answers := map[string]any{"city": "Kyiv", "passport": "AB1", "parent_consent": "file-id"}
	got := WithoutSensitiveAnswers(answers, keys)
	if len(got) != 1 || got["city"] != "Kyiv" {
		t.Fatalf("redacted: %v", got)
	}
	if len(answers) != 3 {
		t.Fatal("the answers of the caller are not modified")
	}
	if same := WithoutSensitiveAnswers(answers, nil); len(same) != 3 {
		t.Fatal("no sensitive key: everything stays")
	}
	if WithoutSensitiveAnswers(nil, keys) != nil {
		t.Fatal("no answers stay none")
	}
}
