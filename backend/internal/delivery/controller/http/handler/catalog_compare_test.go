package handler

import (
	"context"
	"net/http"
	"os"
	"slices"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/guard"
	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
	exerciseUseCase "github.com/cybericebox/platform/backend/internal/useCase/exercise"
)

const catalogComparePath = "testdata/catalog-compare.golden"

// comparedRoutes pairs each catalog operation with the route whose answer it has to match.
var comparedRoutes = []struct{ operation, route string }{
	{"GetExercise", "GET /exercises/:id"},
	{"GetVersion", "GET /exercises/:id/versions/:versionID"},
	{"ListVersions", "GET /exercises/:id/versions"},
	{"GetWorkingCopy", "GET /exercises/:id/draft"},
	{"GetExerciseUsage", "GET /exercises/:id/usage"},
	{"GetVariantStats", "GET /exercises/:id/variant-stats"},
	{"LatestElevation", "GET /exercises/:id/elevation"},
	{"UpdateExerciseIdentity", "PATCH /exercises/:id"},
	{"SaveDraft", "PUT /exercises/:id/draft"},
	{"DiscardDraft", "DELETE /exercises/:id/draft"},
	{"LookupExerciseFile", "POST /exercises/:id/files/lookup"},
	{"PublishDraft", "POST /exercises/:id/publish"},
	{"CreateCheckpoint", "POST /exercises/:id/checkpoints"},
	{"RestoreToVersion", "POST /exercises/:id/versions/:versionID/restore"},
	{"RollbackToVersion", "POST /exercises/:id/versions/:versionID/rollback"},
	{"ArchiveExercise", "POST /exercises/:id/archive"},
	{"UnarchiveExercise", "POST /exercises/:id/unarchive"},
	{"DeleteExercise", "DELETE /exercises/:id"},
	{"DuplicateExercise", "POST /exercises/:id/duplicate"},
	{"RequestElevation", "POST /exercises/:id/elevation"},
	{"ProposeExercise", "POST /exercises/:id/proposals"},
	{"ExportExerciseArchive", "POST /exercises/export"},
	{"DeployVariantTest", "POST /exercises/:id/versions/:versionID/variants/:variantID/deploy"},
	{"ListElevations", "GET /exercises/elevations"},
	{"DecideElevation", "POST /exercises/elevations/:elevationID/approve"},
	{"ListProposals", "GET /exercises/proposals"},
	{"ApproveProposal", "POST /exercises/proposals/:proposalID/approve"},
}

// let is whether an answer of the record means that the gates let the caller in.
func letIn(verdict string) bool {
	return verdict != "" && verdict != "+w" && !strings.HasPrefix(verdict, "401") && !strings.HasPrefix(verdict, "not-found")
}

// Where the one check would answer otherwise than the gates and the use cases do today. "refused" is a caller the table
// of needs would not admit although the request goes through; "observed" is a refusal the comparison of a running server
// would report in such a request. Both have to be understood before the gates go. "added" is the other way and must
// never happen: it would be access nobody has today.
func TestCatalogCheckAgainstTheGates(t *testing.T) {
	gin.SetMode(gin.TestMode)
	db := testhelpers.SetupTestDB(t)
	w := newCatalogWorld(t, db)
	var reported []string
	w.guard.CompareTo(func(d guard.Disagreement) { reported = append(reported, d.Operation) })

	// Every request of the record, once: what was answered, and what the comparison reported meanwhile.
	answered := map[string]map[string]string{}
	observed := map[string][]string{}
	routes := w.router.Routes()
	slices.SortFunc(routes, func(a, b gin.RouteInfo) int { return strings.Compare(a.Path+" "+a.Method, b.Path+" "+b.Method) })
	for _, r := range routes {
		if !strings.HasPrefix(r.Path, "/api/exercises") || r.Method == http.MethodOptions {
			continue
		}
		for _, build := range w.variants(r.Method, r.Path) {
			key := r.Method + " " + strings.TrimPrefix(r.Path, "/api") + build(w.callers[0]).label
			answered[key] = map[string]string{}
			for _, c := range w.callers {
				reported = nil
				v := build(c)
				verdict := w.answer(w.router, c, r.Method, v.path, v.body, v.contentType)
				answered[key][c.name] = verdict
				slices.Sort(reported)
				for _, operation := range slices.Compact(reported) {
					if letIn(verdict) {
						line := operation + " in " + key
						observed[line] = append(observed[line], c.name)
					}
				}
			}
		}
	}

	var out strings.Builder
	out.WriteString("# Written by TestCatalogCheckAgainstTheGates (-update-catalog-access). Empty means they agree.\n")
	owners := map[string]uuid.UUID{"own-event": w.events["own"], "other-event": w.events["other"]}
	for _, pair := range comparedRoutes {
		perModule := strings.Contains(pair.route, ":id") || pair.route == "POST /exercises/export"
		modules := w.modules
		if !perModule {
			modules = []catalogModule{{}}
		}
		for _, m := range modules {
			key, on := pair.route, rights.All()
			if perModule {
				key += " [" + m.name + "]"
				on = rights.Module(m.id, owners[m.name])
			}
			need := exerciseUseCase.Needs(pair.operation, owners[m.name] != uuid.Nil)
			// A copy also creates a module where the original lives.
			destination := rights.All()
			if owners[m.name] != uuid.Nil {
				destination = rights.Event(owners[m.name])
			}
			if len(need) == 0 {
				t.Fatalf("%s is not in the table of needs", pair.operation)
			}
			was, ok := answered[key]
			if !ok {
				t.Fatalf("no request %q", key)
			}
			var refused, added []string
			for _, c := range w.callers {
				caller := w.guard.Person(c.id, guard.ViaSite, nil)
				if c.event != uuid.Nil {
					caller = w.guard.EventSession(c.id, c.event, nil)
				}
				ctx := guard.With(context.Background(), caller)
				is := false
				for _, r := range need {
					// A sleeping right is no access: the gates refuse it too.
					if held, _ := guard.Holds(ctx, r, on); held {
						is = true
						break
					}
				}
				if is && pair.operation == "DuplicateExercise" {
					held, _ := guard.Holds(ctx, rights.ModuleCreate, destination)
					is = held
				}
				switch before := letIn(was[c.name]); {
				case before && !is:
					refused = append(refused, c.name)
				// A blocked account is refused at the door, before anything is asked.
				case is && !before && c.name != "blocked-admin":
					added = append(added, c.name)
				}
			}
			if len(added) > 0 {
				t.Errorf("%s %s: the check adds access for %v", pair.operation, key, added)
			}
			if len(refused) > 0 {
				out.WriteString("refused " + pair.operation + " in " + key + " | " + strings.Join(refused, " ") + "\n")
			}
		}
	}
	lines := make([]string, 0, len(observed))
	for line, callers := range observed {
		lines = append(lines, "observed "+line+" | "+strings.Join(callers, " "))
	}
	slices.Sort(lines)
	for _, line := range lines {
		out.WriteString(line + "\n")
	}

	if *updateCatalogAccess {
		if err := os.WriteFile(catalogComparePath, []byte(out.String()), 0o644); err != nil {
			t.Fatal(err)
		}
		return
	}
	want, err := os.ReadFile(catalogComparePath)
	if err != nil {
		t.Fatal(err)
	}
	if string(want) != out.String() {
		t.Errorf("%s differs:\n%s", catalogComparePath, out.String())
	}
}
