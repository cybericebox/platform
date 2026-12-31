package routerights

import (
	"net/http"
	"strings"
	"testing"
)

// The connection to Cyber Brain and its model servers hold addresses and keys: every route that changes or uses them is
// confirmed and named in the journal. Only the check of the stored connection asks nothing: it sends what is already kept.
func TestEveryChangeOfTheBrainSettingsIsConfirmed(t *testing.T) {
	const storedCheck = "POST /brain/connection/check"

	confirmations := Confirmations()
	changes := 0
	for route := range Table() {
		method, path, _ := strings.Cut(route, " ")
		if method == http.MethodGet || !strings.HasPrefix(path, "/brain/") || route == storedCheck {
			continue
		}
		changes++
		if confirmations[route] != ConfirmAlways {
			t.Errorf("%s: no confirmation of the identity", route)
		}
		if ActionOf(method, path) == "" {
			t.Errorf("%s: no action for the journal", route)
		}
	}
	if changes < 8 {
		t.Fatalf("only %d changing routes of the brain seen: the filter is wrong", changes)
	}
}
