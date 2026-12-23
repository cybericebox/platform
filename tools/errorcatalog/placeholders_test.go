package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// The refusal to delete the owner of events names them in both languages: the apps fill {events} from the context.
func TestHeadOfEventsTextNamesTheEvents(t *testing.T) {
	for _, name := range []string{"errors.en.json", "errors.uk.json"} {
		raw, err := os.ReadFile(filepath.Join("..", "..", "error-catalog", name))
		if err != nil {
			t.Fatal(err)
		}
		var catalog map[string]string
		if err = json.Unmarshal(raw, &catalog); err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(catalog["74116"], "{events}") {
			t.Errorf("%s: 74116 does not name the events: %q", name, catalog["74116"])
		}
	}
}
