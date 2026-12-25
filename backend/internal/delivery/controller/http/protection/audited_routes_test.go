package protection

import (
	"flag"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/model/rbac"
	adminAuditUseCase "github.com/cybericebox/platform/backend/internal/useCase/adminAudit"
)

var update = flag.Bool("update", false, "rewrite the list of audited routes")

const auditedRoutes = "../handler/adminAudit/routes.txt"

// recordedByHandlers are the entries written past the middleware's rule.
var recordedByHandlers = []string{
	"GET /api/admin/fairplay/findings/:findingID/evidence",
	"POST /api/assistant/sessions/:id/save",
}

// handlerKinds are the kinds handlers put into a target themselves, beyond what a route's ids give.
var handlerKinds = []string{
	"agent", "alarm", "banner", "block-preset", "broadcast", "challenge", "change-request", "device", "dispatch",
	"email-template", "event", "exercise", "fairplay-finding", "grant", "group", "inapp-template", "mail-provider",
	"passkey", "reservation", "role", "saved-template", "second-factor", "team", "test-lab", "totp", "user",
}

// The routes the journal offers as a filter are the ones it records, and every kind their entries can name is a value
// of the kind filter. Rewrite the list with -update.
func TestAuditedRoutesAndKindsAreTheOnesTheJournalOffers(t *testing.T) {
	golden, err := os.ReadFile("../handler/testdata/routes.golden")
	if err != nil {
		t.Fatal(err)
	}
	gin.SetMode(gin.TestMode)
	routes := slices.Clone(recordedByHandlers)
	kinds := slices.Clone(handlerKinds)
	id := uuid.Must(uuid.NewV7()).String()
	for _, line := range strings.Split(string(golden), "\n") {
		method, rest, _ := strings.Cut(line, " ")
		columns := strings.Split(rest, "|")
		if method == "#" || len(columns) < 2 {
			continue
		}
		path, gate := strings.TrimSpace(columns[0]), strings.TrimPrefix(strings.TrimSpace(columns[1]), "gate: ")
		if gate == "-" {
			continue // no gate, nothing is recorded
		}
		segments := strings.Split(path, "/")
		for i, s := range segments {
			if strings.HasPrefix(s, ":") {
				segments[i] = id
			}
		}
		r := gin.New()
		r.Handle(method, path, func(c *gin.Context) {
			if !isAuditedAction(rbac.Permission(gate), c) {
				return
			}
			routes = append(routes, method+" "+path)
			kinds = append(kinds, adminAuditUseCase.TargetKindsOf(path, routeTarget(c))...)
		})
		r.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(method, strings.Join(segments, "/"), nil))
	}
	slices.Sort(routes)
	routes = slices.Compact(routes)
	want := strings.Join(routes, "\n") + "\n"
	if *update {
		if err = os.WriteFile(auditedRoutes, []byte(want), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	got, err := os.ReadFile(auditedRoutes)
	if err != nil || string(got) != want {
		t.Errorf("%s is stale (%v): run this test with -update and review the diff", auditedRoutes, err)
	}
	slices.Sort(kinds)
	if kinds = slices.Compact(kinds); !slices.Equal(kinds, adminAuditUseCase.TargetKinds) {
		t.Errorf("TargetKinds differ from what entries can name:\n\"%s\"", strings.Join(kinds, "\", \""))
	}
}
