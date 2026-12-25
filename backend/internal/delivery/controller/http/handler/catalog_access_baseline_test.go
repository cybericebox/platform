package handler

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/config"
	exerciseHandler "github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/exercise"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/protection"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/exerciseRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/rightsRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	mediaModel "github.com/cybericebox/platform/backend/internal/model/media"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
	authUseCase "github.com/cybericebox/platform/backend/internal/useCase/auth"
	exerciseUseCase "github.com/cybericebox/platform/backend/internal/useCase/exercise"
)

var updateCatalogAccess = flag.Bool("update-catalog-access", false, "rewrite testdata/catalog-access.golden")

const catalogAccessPath = "testdata/catalog-access.golden"

// The record of who may do what in the catalog, taken from the running code: the real router, gates and checks over a
// real database. It is the baseline of the move of the check into the use cases: a change of a line is a change of
// somebody's access and has to be meant.
//
// Part 1 asks every exercise route for every caller and module and stops at the first use case call that is not a
// check, so nothing is changed. Part 2 reads what each caller is told (lists, permissions, summary). Part 3 runs the
// writes that check inside the use case.
func TestCatalogAccessBaseline(t *testing.T) {
	gin.SetMode(gin.TestMode)
	db := testhelpers.SetupTestDB(t)
	w := newCatalogWorld(t, db)

	var out strings.Builder
	out.WriteString("# Written by TestCatalogAccessBaseline (-update-catalog-access). Callers who are let in, per route and module.\n")
	w.routes(t, &out)
	w.reads(t, &out)
	w.writes(t, &out)

	if *updateCatalogAccess {
		if err := os.WriteFile(catalogAccessPath, []byte(out.String()), 0o644); err != nil {
			t.Fatal(err)
		}
		return
	}
	want, err := os.ReadFile(catalogAccessPath)
	if err != nil {
		t.Fatal(err)
	}
	got := strings.Split(out.String(), "\n")
	wanted := strings.Split(string(want), "\n")
	for i := 0; i < len(got) || i < len(wanted); i++ {
		var a, b string
		if i < len(got) {
			a = got[i]
		}
		if i < len(wanted) {
			b = wanted[i]
		}
		if a != b {
			t.Fatalf("%s differs at line %d\n got: %s\nwant: %s", catalogAccessPath, i+1, a, b)
		}
	}
}

type catalogCaller struct {
	name     string
	id       uuid.UUID
	noFactor bool
}

type catalogModule struct {
	name    string
	id      uuid.UUID
	version uuid.UUID
}

type catalogWorld struct {
	db      *testhelpers.TestDB
	callers []catalogCaller
	modules []catalogModule
	events  map[string]uuid.UUID
	uc      *exerciseUseCase.ExerciseUseCase
	router  *gin.Engine
	file    uuid.UUID
	hosts   config.HostsConfig
}

// factorsOfWorld: everybody has a second factor but the callers marked without one.
type factorsOfWorld struct{ without map[uuid.UUID]bool }

func (f factorsOfWorld) HasSecondFactor(_ context.Context, id uuid.UUID) (bool, error) {
	return !f.without[id], nil
}

// sessionOfCookie signs in whoever the cookie names.
type sessionOfCookie struct{ signedIn }

func (sessionOfCookie) OpenSession(value string) (authUseCase.SessionPass, error) {
	pass := authUseCase.SessionPass{}
	pass.Ticket.UserID = uuid.FromStringOrNil(value)
	return pass, nil
}

func (sessionOfCookie) LoadCaller(_ context.Context, pass authUseCase.SessionPass) (authModel.AuthClaims, error) {
	return authModel.AuthClaims{UserID: pass.Ticket.UserID, SessionID: pass.Ticket.UserID, Role: "user"}, nil
}

// onlyChecks runs the real checks of the exercise use case and nothing else: the first other call of a handler panics,
// which the router answers as 418, "let in".
type onlyChecks struct {
	exerciseHandler.IUseCase
	uc   *exerciseUseCase.ExerciseUseCase
	file mediaModel.File
}

func (c onlyChecks) AuthorizeExercise(ctx context.Context, a exerciseUseCase.Actor, id uuid.UUID, action exerciseUseCase.Action) (exerciseUseCase.Access, error) {
	return c.uc.AuthorizeExercise(ctx, a, id, action)
}

func (c onlyChecks) RequireAuthor(ctx context.Context, a exerciseUseCase.Actor) error {
	return c.uc.RequireAuthor(ctx, a)
}

func (c onlyChecks) AuthorizeFileUpload(ctx context.Context, a exerciseUseCase.Actor) error {
	return c.uc.AuthorizeFileUpload(ctx, a)
}

func (c onlyChecks) AuthorizeImport(ctx context.Context, a exerciseUseCase.Actor, event *uuid.UUID) error {
	return c.uc.AuthorizeImport(ctx, a, event)
}

func (c onlyChecks) AuthorizeExport(ctx context.Context, a exerciseUseCase.Actor, ids []uuid.UUID) error {
	return c.uc.AuthorizeExport(ctx, a, ids)
}

func (c onlyChecks) AuthorizeExportSecrets(ctx context.Context, a exerciseUseCase.Actor, ids []uuid.UUID) error {
	return c.uc.AuthorizeExportSecrets(ctx, a, ids)
}

func (c onlyChecks) AuthorizeTestDeploy(ctx context.Context, a exerciseUseCase.Actor, exercise, version, variant uuid.UUID) error {
	return c.uc.AuthorizeTestDeploy(ctx, a, exercise, version, variant)
}

func (c onlyChecks) GetFile(context.Context, uuid.UUID) (mediaModel.File, error) { return c.file, nil }

func (c onlyChecks) AuthorizeFileDownload(ctx context.Context, a exerciseUseCase.Actor, f mediaModel.File) error {
	return c.uc.AuthorizeFileDownload(ctx, a, f)
}

func (c onlyChecks) ArchiveLimits(ctx context.Context) exerciseModel.ArchiveLimits {
	return c.uc.ArchiveLimits(ctx)
}

// noMedia keeps no file references: the writes of the record are about who may make them.
type noMedia struct{ exerciseUseCase.IMedia }

func (noMedia) ReplaceReferences(context.Context, string, uuid.UUID, []uuid.UUID) error { return nil }

var catalogT0 = time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)

func newCatalogWorld(t *testing.T, db *testhelpers.TestDB) *catalogWorld {
	t.Helper()
	ctx := context.Background()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	exec := func(sql string, args ...any) {
		t.Helper()
		_, err := db.Pool.Exec(ctx, sql, args...)
		must(err)
	}
	w := &catalogWorld{db: db, events: map[string]uuid.UUID{}}
	number := 0
	person := func(name string, status userModel.UserStatus) uuid.UUID {
		t.Helper()
		number++
		id := uuid.FromStringOrNil(fmt.Sprintf("0190a1b2-0000-7000-8000-%012d", number))
		user := userModel.NewIncompleteUser(id, name+"@test.test", catalogT0)
		_, err := userRepo.New(db.Queries).Create(ctx, user)
		must(err)
		exec(`UPDATE users SET status = $2 WHERE id = $1`, id, string(status))
		return id
	}
	caller := func(name string) uuid.UUID {
		id := person(name, userModel.UserStatusActive)
		w.callers = append(w.callers, catalogCaller{name: name, id: id})
		return id
	}

	// The author of the catalog modules; the trigger of the module makes them its owner.
	author := caller("author")

	for _, name := range []string{"own", "other"} {
		event, err := eventModel.NewEvent(name, name, catalogT0, catalogT0.Add(24*time.Hour), author, catalogT0)
		must(err)
		event, err = eventRepo.New(db.Queries).Create(ctx, event)
		must(err)
		w.events[name] = event.ID
		exec(`UPDATE events SET infrastructure_allowed = true WHERE id = $1`, event.ID)
	}

	repo := exerciseRepo.New(db.Queries)
	module := func(name string, e exerciseModel.Exercise, err error) {
		t.Helper()
		must(err)
		e, err = repo.Create(ctx, e)
		must(err)
		_, err = repo.ForceUpsertDraft(ctx, e.ID, uuid.Must(uuid.NewV7()), exerciseModel.ExerciseVersion{Variants: []exerciseModel.Variant{{}}}, catalogT0, uuid.NullUUID{})
		must(err)
		_, err = repo.Publish(ctx, e.ID, catalogT0)
		must(err)
		var version uuid.UUID
		must(db.Pool.QueryRow(ctx, `SELECT published_version_id FROM exercises WHERE id = $1`, e.ID).Scan(&version))
		w.modules = append(w.modules, catalogModule{name: name, id: e.ID, version: version})
	}
	e, err := exerciseModel.NewExercise("catalog", "", nil, author, catalogT0)
	module("catalog", e, err)
	e, err = exerciseModel.NewExercise("archived", "", nil, author, catalogT0)
	module("archived", e, err)
	e, err = exerciseModel.NewEventExercise("of own event", "", nil, w.events["own"], author, catalogT0)
	module("own-event", e, err)
	e, err = exerciseModel.NewEventExercise("of other event", "", nil, w.events["other"], author, catalogT0)
	module("other-event", e, err)
	exec(`UPDATE exercises SET archived_at = $2 WHERE id = $1`, w.modules[1].id, catalogT0)

	for _, r := range rights.ReadyRoles() {
		switch {
		case r.Kind == rights.KindPlatform:
			testhelpers.GiveRole(t, db, caller(r.Key), r.Key)
		case r.Kind == rights.KindEvent:
			exec(`INSERT INTO event_access_grants (event_id, subject_id, role_key) VALUES ($1, $2, $3)`, w.events["own"], caller(r.Key), r.Key)
		case r.Key != rights.RoleModuleOwner:
			exec(`INSERT INTO module_access_grants (exercise_id, subject_id, role_key) VALUES ($1, $2, $3)`, w.modules[0].id, caller(r.Key), r.Key)
		}
	}
	member := caller("group-editor")
	group := uuid.Must(uuid.NewV7())
	exec(`INSERT INTO access_groups (id, name) VALUES ($1, 'editors')`, group)
	exec(`INSERT INTO access_group_members (group_id, user_id) VALUES ($1, $2)`, group, member)
	exec(`INSERT INTO module_access_grants (exercise_id, subject_type, subject_id, role_key) VALUES ($1, 'group', $2, 'catalog_editor')`, w.modules[0].id, group)
	exec(`INSERT INTO module_access_grants (exercise_id, subject_id, role_key, expires_at) VALUES ($1, $2, 'catalog_editor', $3)`,
		w.modules[0].id, caller("expired-editor"), catalogT0)
	blocked := caller("blocked-admin")
	testhelpers.GiveRole(t, db, blocked, rights.RoleAdministrator)
	exec(`UPDATE users SET status = $2 WHERE id = $1`, blocked, string(userModel.UserStatusBlocked))
	noFactor := caller("admin-without-factor")
	testhelpers.GiveRole(t, db, noFactor, rights.RoleAdministrator)
	w.callers[len(w.callers)-1].noFactor = true
	caller("nobody")

	w.file = uuid.Must(uuid.NewV7())
	hash := strings.Repeat("0", 64)
	exec(`INSERT INTO file_blobs (content_hash, size_bytes, ref_count, created_at, touched_at) VALUES ($1, 1, 1, $2, $2)`, hash, catalogT0)
	exec(`INSERT INTO files (id, name, content_type, size_bytes, content_hash, created_at, created_by) VALUES ($1, 'f', 'text/plain', 1, $2, $3, $4)`,
		w.file, hash, catalogT0, author)
	exec(`INSERT INTO file_references (ref_type, ref_id, file_id) VALUES ('exercise_version', $1, $2)`, w.modules[0].version, w.file)

	store := rightsRepo.New(db.Queries)
	factors := factorsOfWorld{without: map[uuid.UUID]bool{noFactor: true}}
	w.uc = exerciseUseCase.NewExerciseUseCase(exerciseUseCase.Dependencies{Repo: db.Queries, Rights: rights.NewChecker(store, factors, nil), Media: noMedia{},
		CatalogUoW: postgres.NewUnitOfWorker[exerciseUseCase.CatalogRepository](postgres.NewUoWFactory(db.Pool))})

	w.hosts = config.HostsConfig{Root: "example.test", API: "api.example.test", ID: "id.example.test", Admin: "admin.example.test", Exercises: "exercises.example.test", EventDomain: "example.test"}
	auth := config.AuthConfig{SessionEncryptionKey: "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f", Hosts: w.hosts}
	prot := protection.New(protection.Dependencies{UseCase: sessionOfCookie{}, Config: auth, Rights: store, Factors: factors})
	w.router = gin.New()
	w.router.Use(gin.CustomRecoveryWithWriter(io.Discard, func(c *gin.Context, _ any) { c.AbortWithStatus(http.StatusTeapot) }), response.WithErrorHandler)
	stub := onlyChecks{uc: w.uc, file: mediaModel.File{ID: w.file, CreatedBy: uuid.NullUUID{UUID: author, Valid: true}}}
	exerciseHandler.NewExerciseAPIHandler(stub, prot).Init(w.router.Group("api"))
	return w
}

// verdict is one letter of an answer: empty is "let in"; the rest says how the caller was refused.
func verdict(status int) string {
	switch status {
	case http.StatusForbidden:
		return "forbidden"
	case http.StatusNotFound:
		return "not-found"
	case http.StatusUnauthorized:
		return "confirm"
	}
	return ""
}

// line writes who is let in; callers refused otherwise than by 403 are named with the answer.
func (w *catalogWorld) line(out *strings.Builder, what string, ask func(catalogCaller) string) {
	var in, other []string
	for _, c := range w.callers {
		switch v := ask(c); v {
		case "":
			in = append(in, c.name)
		case "forbidden":
		default:
			other = append(other, c.name+"="+v)
		}
	}
	fmt.Fprintf(out, "%s | %s", what, strings.Join(in, " "))
	if len(other) > 0 {
		fmt.Fprintf(out, " | %s", strings.Join(other, " "))
	}
	out.WriteString("\n")
}

func (w *catalogWorld) routes(t *testing.T, out *strings.Builder) {
	t.Helper()
	routes := w.router.Routes()
	slices.SortFunc(routes, func(a, b gin.RouteInfo) int { return strings.Compare(a.Path+" "+a.Method, b.Path+" "+b.Method) })
	ask := func(method, path, body string) func(catalogCaller) string {
		return func(c catalogCaller) string {
			req := httptest.NewRequest(method, path, strings.NewReader(body))
			req.Host = w.hosts.API
			req.Header.Set("Content-Type", "application/json")
			req.AddCookie(&http.Cookie{Name: authModel.SessionCookie, Value: c.id.String()})
			rec := httptest.NewRecorder()
			w.router.ServeHTTP(rec, req)
			return verdict(rec.Code)
		}
	}
	for _, r := range routes {
		segments := strings.Split(r.Path, "/")
		perModule := slices.Contains(segments, ":id") || slices.Contains(segments, ":fileID") || r.Path == "/api/exercises/export"
		modules := w.modules[:1]
		if perModule && !slices.Contains(segments, ":fileID") {
			modules = w.modules
		}
		for _, m := range modules {
			path := slices.Clone(segments)
			for i, s := range path {
				switch {
				case !strings.HasPrefix(s, ":"):
				case s == ":id":
					path[i] = m.id.String()
				case s == ":versionID":
					path[i] = m.version.String()
				case s == ":fileID":
					path[i] = w.file.String()
				case s == ":index", s == ":port":
					path[i] = "0"
				default:
					path[i] = uuid.Nil.String()
				}
			}
			name := "route " + r.Method + " " + strings.TrimPrefix(r.Path, "/api")
			if perModule {
				name += " [" + m.name + "]"
			}
			bodies := map[string]string{"": "{}"}
			if r.Path == "/api/exercises/export" {
				bodies = map[string]string{"": `{"IDs":["` + m.id.String() + `"]}`, " with secrets": `{"IDs":["` + m.id.String() + `"],"IncludeSecrets":true,"Password":"x"}`}
			}
			for _, suffix := range []string{"", " with secrets"} {
				if body, ok := bodies[suffix]; ok {
					w.line(out, name+suffix, ask(r.Method, strings.Join(path, "/"), body))
				}
			}
		}
	}
}

func refusal(err error) string {
	switch {
	case err == nil:
		return ""
	case errors.Is(err, exerciseModel.ErrExerciseForbidden.Err()):
		return "forbidden"
	case errors.Is(err, exerciseModel.ErrExerciseNotFound.Err()):
		return "not-found"
	}
	return "error(" + strings.ReplaceAll(err.Error(), " ", "-") + ")"
}

// request is the context of a request of the caller: the checker the gate would have put on it.
func (w *catalogWorld) request(c catalogCaller) (context.Context, exerciseUseCase.Actor) {
	without := map[uuid.UUID]bool{}
	for _, other := range w.callers {
		without[other.id] = other.noFactor
	}
	checker := rights.NewChecker(rightsRepo.New(w.db.Queries), factorsOfWorld{without: without}, nil)
	return rights.WithChecker(context.Background(), checker), exerciseUseCase.Actor{UserID: c.id}
}

// flagsOn names the true fields of a struct of switches.
func flagsOn(v any) string {
	var on []string
	text := fmt.Sprintf("%+v", v)
	for _, field := range strings.Fields(strings.Trim(text, "{}")) {
		if name, value, ok := strings.Cut(field, ":"); ok && value == "true" {
			on = append(on, name)
		}
	}
	return strings.Join(on, ",")
}

func (w *catalogWorld) reads(t *testing.T, out *strings.Builder) {
	t.Helper()
	names := map[uuid.UUID]string{}
	for _, m := range w.modules {
		names[m.id] = m.name
	}
	for _, c := range w.callers {
		ctx, actor := w.request(c)
		for _, archived := range []string{"", "only"} {
			list, err := w.uc.ListExercisesFor(ctx, actor, exerciseUseCase.ExercisesFilter{Page: 1, PageSize: 50, Archived: archived})
			var seen []string
			for _, item := range list.Exercises {
				seen = append(seen, names[item.ID])
			}
			slices.Sort(seen)
			fmt.Fprintf(out, "list%s %s | %s%s\n", archived, c.name, strings.Join(seen, " "), refusal(err))
		}
		summary, err := w.uc.GetAccessSummary(ctx, actor)
		events := make([]string, 0, len(summary.Events))
		for _, e := range summary.Events {
			events = append(events, fmt.Sprintf("%s(write=%v infrastructure=%v)", e.Name, e.CanWrite, e.InfrastructureAllowed))
		}
		summary.Events = nil
		fmt.Fprintf(out, "summary %s | %s %s%s\n", c.name, flagsOn(summary), strings.Join(events, " "), refusal(err))
		for _, m := range w.modules {
			view, err := w.uc.GetExerciseFor(ctx, actor, m.id)
			permissions := view.Permissions
			inactive := permissions.Inactive
			permissions.Inactive = nil
			fmt.Fprintf(out, "permissions %s [%s] | %s inactive=%s%s\n", c.name, m.name, flagsOn(permissions), strings.Join(inactive, ","), refusal(err))
		}
	}
}

func (w *catalogWorld) writes(t *testing.T, out *strings.Builder) {
	t.Helper()
	number := 0
	create := func(event string) func(catalogCaller) string {
		return func(c catalogCaller) string {
			ctx, actor := w.request(c)
			number++
			in := exerciseUseCase.CreateExerciseInput{Name: fmt.Sprintf("new %d", number)}
			if event != "" {
				id := w.events[event]
				in.OwnerEventID = &id
			}
			_, err := w.uc.CreateExerciseFor(ctx, actor, in)
			return refusal(err)
		}
	}
	w.line(out, "create [catalog]", create(""))
	w.line(out, "create [own-event]", create("own"))
	w.line(out, "create [other-event]", create("other"))
	for _, m := range w.modules {
		w.line(out, "duplicate ["+m.name+"]", func(c catalogCaller) string {
			ctx, actor := w.request(c)
			number++
			_, err := w.uc.DuplicateExercise(ctx, actor, m.id, fmt.Sprintf("copy %d", number))
			return refusal(err)
		})
	}
}
