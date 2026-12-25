package handler

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/config"
	exerciseHandler "github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/exercise"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/protection"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/exerciseRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/rightsRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
	adminAuditUseCase "github.com/cybericebox/platform/backend/internal/useCase/adminAudit"
	authUseCase "github.com/cybericebox/platform/backend/internal/useCase/auth"
	exerciseUseCase "github.com/cybericebox/platform/backend/internal/useCase/exercise"
	imageUseCase "github.com/cybericebox/platform/backend/internal/useCase/imageRegistry"
	infrastructureUseCase "github.com/cybericebox/platform/backend/internal/useCase/infrastructure"
	mediaUseCase "github.com/cybericebox/platform/backend/internal/useCase/media"
	calendarUseCase "github.com/cybericebox/platform/backend/internal/useCase/resourceCalendar"
)

// catalogUseCase is what the routes of the catalog are served by, as the application composes it.
type catalogUseCase struct {
	*exerciseUseCase.ExerciseUseCase
	*mediaUseCase.MediaUseCase
	*imageUseCase.ImageRegistryUseCase
	*infrastructureUseCase.TestLabsUseCase
	*calendarUseCase.ResourceCalendarUseCase
}

// personSession is a live session of one person with no role on anything.
type personSession struct {
	signedIn
	id uuid.UUID
}

func (p personSession) OpenSession(string) (authUseCase.SessionPass, error) {
	pass := authUseCase.SessionPass{}
	pass.Ticket.UserID = p.id
	return pass, nil
}

func (p personSession) LoadCaller(context.Context, authUseCase.SessionPass) (authModel.AuthClaims, error) {
	return authModel.AuthClaims{UserID: p.id, SessionID: p.id, Role: "user"}, nil
}

type catalogEntry struct {
	t              *testing.T
	db             *testhelpers.TestDB
	mine, foreign  uuid.UUID
	author, theirs uuid.UUID
	version        uuid.UUID
	// confirming: the platform asks fresh confirmations, and the session has none.
	confirming bool
	// noFactor: the person has added no second factor.
	noFactor bool
}

func newCatalogEntry(t *testing.T) *catalogEntry {
	t.Helper()
	gin.SetMode(gin.TestMode)
	db := testhelpers.SetupTestDB(t)
	f := &catalogEntry{t: t, db: db}
	f.author, f.theirs = f.person("author@entry.test", "Mine"), f.person("other@entry.test", "Theirs")
	f.mine, f.version = f.module("Held module", "held", f.author)
	f.foreign, _ = f.module("Foreign module", "foreign", f.theirs)
	return f
}

func (f *catalogEntry) exec(sql string, args ...any) {
	f.t.Helper()
	_, err := f.db.Pool.Exec(context.Background(), sql, args...)
	require.NoError(f.t, err)
}

func (f *catalogEntry) person(email, name string) uuid.UUID {
	f.t.Helper()
	user, err := userRepo.New(f.db.Queries).Create(context.Background(), userModel.NewIncompleteUser(uuid.Must(uuid.NewV7()), email, time.Now()))
	require.NoError(f.t, err)
	f.exec(`UPDATE users SET status = 'active', first_name = $2 WHERE id = $1`, user.ID, name)
	return user.ID
}

func (f *catalogEntry) module(name, tag string, author uuid.UUID) (uuid.UUID, uuid.UUID) {
	f.t.Helper()
	ctx := context.Background()
	repo := exerciseRepo.New(f.db.Queries)
	value, err := exerciseModel.NewExercise(name, "", []string{tag}, author, time.Now())
	require.NoError(f.t, err)
	value, err = repo.Create(ctx, value)
	require.NoError(f.t, err)
	variant := exerciseModel.Variant{ID: uuid.Must(uuid.NewV7()), Tasks: []exerciseModel.Task{{ID: uuid.Must(uuid.NewV7()), Name: "Task",
		Description: []byte(`{"blocks":[]}`), Difficulty: exerciseModel.DifficultyEasy, Key: "task", Check: exerciseModel.FlagCheck("ICE{top-secret}")}}}
	_, err = repo.ForceUpsertDraft(ctx, value.ID, uuid.Must(uuid.NewV7()), exerciseModel.ExerciseVersion{Variants: []exerciseModel.Variant{variant}}, time.Now(), uuid.NullUUID{})
	require.NoError(f.t, err)
	published, err := repo.Publish(ctx, value.ID, time.Now())
	require.NoError(f.t, err)
	return value.ID, published.ID
}

// call sends one request of the person through the real routes and gates.
func (f *catalogEntry) call(person uuid.UUID, method, path string) (int, string) {
	f.t.Helper()
	return f.send(person, method, path, "{}")
}

func (f *catalogEntry) send(person uuid.UUID, method, path, payload string) (int, string) {
	f.t.Helper()
	hosts := config.HostsConfig{Root: "example.test", API: "api.example.test", ID: "id.example.test", Admin: "admin.example.test", Exercises: "exercises.example.test", EventDomain: "example.test"}
	auth := config.AuthConfig{SessionEncryptionKey: "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f", Hosts: hosts,
		Authz: config.AuthzConfig{StepUpRequired: f.confirming}}
	store := rightsRepo.New(f.db.Queries)
	var factors rights.Factors = rights.FactorsOff
	if f.noFactor {
		factors = noFactors{}
	}
	prot := protection.New(protection.Dependencies{UseCase: personSession{id: person}, Config: auth, Rights: store, Factors: factors})
	router := gin.New()
	router.Use(gin.CustomRecoveryWithWriter(io.Discard, func(c *gin.Context, _ any) { c.AbortWithStatus(http.StatusTeapot) }), response.WithErrorHandler)
	media := mediaUseCase.NewMediaUseCase(mediaUseCase.Dependencies{Repo: f.db.Queries, Storage: testhelpers.NewMemoryStorage(), FilesSealer: testhelpers.FilesSealer(),
		Config: config.MediaConfig{MaxUploadBytes: 1 << 20, UploadChunkBytes: 1 << 20}})
	uc := exerciseUseCase.NewExerciseUseCase(exerciseUseCase.Dependencies{Rights: rights.NewChecker(store, factors, nil), Repo: f.db.Queries, Media: media})
	exerciseHandler.NewExerciseAPIHandler(catalogUseCase{ExerciseUseCase: uc, MediaUseCase: media}, prot).Init(router.Group("api"))
	req := httptest.NewRequest(method, path, strings.NewReader(payload))
	req.Host = hosts.API
	req.AddCookie(&http.Cookie{Name: authModel.SessionCookie, Value: "session"})
	w := httptest.NewRecorder()
	router.ServeHTTP(w, req)
	return w.Code, w.Body.String()
}

func (f *catalogEntry) data(person uuid.UUID, path string, into any) {
	f.t.Helper()
	code, body := f.call(person, http.MethodGet, path)
	require.Equal(f.t, http.StatusOK, code, "%s: %s", path, body)
	var envelope struct{ Data json.RawMessage }
	require.NoError(f.t, json.Unmarshal([]byte(body), &envelope))
	require.NoError(f.t, json.Unmarshal(envelope.Data, into), "%s: %s", path, body)
}

// Somebody who holds one role on one module, and nothing else, enters the catalog, sees that module and only it, and
// gets on it what the role holds.
func TestCatalogOpensByAGrantOnOneModule(t *testing.T) {
	f := newCatalogEntry(t)
	type expect struct {
		role                           string
		group                          bool
		flags, edit, manage, authoring bool
		content, usage                 bool
	}
	for _, c := range []expect{
		{role: rights.RoleModuleOwner, flags: true, edit: true, manage: true, authoring: true, content: true, usage: true},
		{role: rights.RoleModuleEditor, flags: true, edit: true, authoring: true, content: true},
		{role: rights.RoleModuleReads, content: true},
		{role: rights.RoleModuleUses},
		{role: rights.RoleModuleUses, group: true},
	} {
		name := c.role
		if c.group {
			name += " through a group"
		}
		t.Run(name, func(t *testing.T) {
			f.t = t
			person := f.person(uuid.Must(uuid.NewV7()).String()+"@entry.test", "Grantee")
			switch {
			case c.role == rights.RoleModuleOwner:
				f.exec(`UPDATE module_access_grants SET subject_id = $2 WHERE exercise_id = $1 AND role_key = 'module_owner'`, f.mine, person)
				defer f.exec(`UPDATE module_access_grants SET subject_id = $2 WHERE exercise_id = $1 AND role_key = 'module_owner'`, f.mine, f.author)
			case c.group:
				var group uuid.UUID
				require.NoError(t, f.db.Pool.QueryRow(context.Background(), `INSERT INTO access_groups (name) VALUES ($1) RETURNING id`, person.String()).Scan(&group))
				f.exec(`INSERT INTO access_group_members (group_id, user_id) VALUES ($1, $2)`, group, person)
				f.exec(`INSERT INTO module_access_grants (exercise_id, subject_type, subject_id, role_key) VALUES ($1, 'group', $2, $3)`, f.mine, group, c.role)
			default:
				f.exec(`INSERT INTO module_access_grants (exercise_id, subject_id, role_key) VALUES ($1, $2, $3)`, f.mine, person, c.role)
			}

			var summary struct{ HasModuleGrants, CanCreateCatalog, IsAdmin, CanImport bool }
			f.data(person, "/api/exercises/access", &summary)
			require.True(t, summary.HasModuleGrants)
			require.False(t, summary.CanCreateCatalog || summary.IsAdmin || summary.CanImport)

			type card struct {
				ID          uuid.UUID
				Permissions struct {
					CanRead, CanViewDraft, CanEdit, CanViewFlags, CanManageAccess, CanUse, CanCopy, CanViewUsage, CanTest bool
				}
			}
			for _, path := range []string{"/api/exercises", "/api/exercises?page=1"} {
				var list struct{ Items []card }
				f.data(person, path, &list)
				require.Len(t, list.Items, 1, path)
				require.Equal(t, f.mine, list.Items[0].ID, path)
				require.Equal(t, c.edit, list.Items[0].Permissions.CanEdit, path)
			}
			var tags []struct{ Tag string }
			f.data(person, "/api/exercises/tags", &tags)
			require.Equal(t, []struct{ Tag string }{{"held"}}, tags)
			var authors []struct{ Name string }
			f.data(person, "/api/exercises/authors", &authors)
			require.Len(t, authors, 1)
			require.NotEqual(t, "Theirs", authors[0].Name)

			var one card
			f.data(person, "/api/exercises/"+f.mine.String(), &one)
			p := one.Permissions
			require.Equal(t, c.content, p.CanViewDraft)
			require.Equal(t, []bool{c.content, c.edit, c.flags, c.manage, true, false, c.usage, c.authoring},
				[]bool{p.CanRead, p.CanEdit, p.CanViewFlags, p.CanManageAccess, p.CanUse, p.CanCopy, p.CanViewUsage, p.CanTest})

			status := func(path string, open bool) {
				t.Helper()
				code, body := f.call(person, http.MethodGet, path)
				if open {
					require.Equal(t, http.StatusOK, code, "%s: %s", path, body)
				} else {
					require.Equal(t, http.StatusForbidden, code, "%s: %s", path, body)
				}
			}
			base := "/api/exercises/" + f.mine.String()
			status("/api/exercises/flag-policy", c.authoring)
			status("/api/exercises/preferences/catalog-columns", true)
			status("/api/exercises/capabilities", c.authoring)
			status(base+"/versions", c.content)
			status(base+"/draft", c.content)
			status(base+"/elevation", c.content)
			status(base+"/usage", c.usage)
			status(base+"/variant-stats", c.usage)
			if !c.authoring {
				status("/api/exercises/test-runs/lengths", false)
			}
			// Answers are shown to who holds the flags, and to nobody else.
			code, body := f.call(person, http.MethodGet, base+"/versions/"+f.version.String())
			require.Equal(t, http.StatusOK, code, body)
			require.Equal(t, c.flags, strings.Contains(body, "ICE{top-secret}"), body)

			// Nothing of another module, and nothing that belongs to the platform.
			for _, path := range []string{"/api/exercises/" + f.foreign.String(), "/api/exercises/" + f.foreign.String() + "/versions", "/api/exercises/proposals"} {
				status(path, false)
			}
			for _, path := range []string{"/api/exercises", "/api/exercises/import"} {
				code, body := f.call(person, http.MethodPost, path)
				require.Contains(t, []int{http.StatusForbidden, http.StatusBadRequest}, code, "%s: %s", path, body)
			}
		})
	}
}

// The list shows the working copy and the real status of a module to whoever reads all of it by a grant, as its card
// does (owner, editor, reader); a user of the module keeps seeing what is published.
func TestCatalogListShowsTheWorkingCopyToWhoReadsItByAGrant(t *testing.T) {
	f := newCatalogEntry(t)
	ctx := context.Background()
	repo := exerciseRepo.New(f.db.Queries)
	// mine: published, then changed. fresh: never published.
	edit := func(id uuid.UUID, name string) {
		value, err := repo.GetByID(ctx, id)
		require.NoError(t, err)
		_, err = repo.ForceUpsertDraft(ctx, id, uuid.Must(uuid.NewV7()), exerciseModel.ExerciseVersion{Name: name,
			Variants: []exerciseModel.Variant{{ID: uuid.Must(uuid.NewV7())}}}, time.Now(), value.DraftVersionID)
		require.NoError(t, err)
		f.exec(`UPDATE exercise_versions SET name = $2 WHERE id = (SELECT draft_version_id FROM exercises WHERE id = $1)`, id, name)
	}
	edit(f.mine, "Held module, reworked")
	draft, err := exerciseModel.NewExercise("Fresh module", "", []string{"fresh"}, f.author, time.Now())
	require.NoError(t, err)
	draft, err = repo.Create(ctx, draft)
	require.NoError(t, err)
	edit(draft.ID, "Fresh module")

	type item struct {
		ID           uuid.UUID
		Name, Status string
		HasDraft     bool
	}
	working := map[uuid.UUID]item{
		f.mine:   {f.mine, "Held module, reworked", "changed", true},
		draft.ID: {draft.ID, "Fresh module", "draft_only", true},
	}
	// What was never published stays "a draft" for everybody; a user of the module does not learn of a working copy.
	published := map[uuid.UUID]item{
		f.mine:   {f.mine, "Held module", "published", false},
		draft.ID: {draft.ID, "Fresh module", "draft_only", false},
	}
	for _, c := range []struct {
		role  string
		group bool
		sees  map[uuid.UUID]item
	}{
		{role: rights.RoleModuleOwner, sees: working},
		{role: rights.RoleModuleEditor, sees: working},
		{role: rights.RoleModuleEditor, group: true, sees: working},
		{role: rights.RoleModuleReads, sees: working},
		{role: rights.RoleModuleUses, sees: published},
	} {
		name := c.role
		if c.group {
			name += " through a group"
		}
		t.Run(name, func(t *testing.T) {
			f.t = t
			person := f.person(uuid.Must(uuid.NewV7()).String()+"@list.test", "Grantee")
			var group uuid.UUID
			if c.group {
				require.NoError(t, f.db.Pool.QueryRow(ctx, `INSERT INTO access_groups (name) VALUES ($1) RETURNING id`, person.String()).Scan(&group))
				f.exec(`INSERT INTO access_group_members (group_id, user_id) VALUES ($1, $2)`, group, person)
			}
			for id := range c.sees {
				switch {
				case c.group:
					f.exec(`INSERT INTO module_access_grants (exercise_id, subject_type, subject_id, role_key) VALUES ($1, 'group', $2, $3)`, id, group, c.role)
				case c.role == rights.RoleModuleOwner:
					// A module has one owner: it passes to this person.
					f.exec(`DELETE FROM module_access_grants WHERE exercise_id = $1 AND role_key = 'module_owner'`, id)
					f.exec(`INSERT INTO module_access_grants (exercise_id, subject_id, role_key) VALUES ($1, $2, $3)`, id, person, c.role)
				default:
					f.exec(`INSERT INTO module_access_grants (exercise_id, subject_id, role_key) VALUES ($1, $2, $3)`, id, person, c.role)
				}
			}
			for _, path := range []string{"/api/exercises", "/api/exercises?page=1", "/api/exercises?page=1&sort=name"} {
				var list struct{ Items []item }
				f.data(person, path, &list)
				got := map[uuid.UUID]item{}
				for _, i := range list.Items {
					got[i.ID] = i
				}
				require.Equal(t, c.sees, got, path)
			}
			// The status filter and the search follow what is shown.
			var changed struct{ Items []item }
			f.data(person, "/api/exercises?page=1&status=changed", &changed)
			var reworked struct{ Items []item }
			f.data(person, "/api/exercises?page=1&search=reworked", &reworked)
			if c.sees[f.mine].Status == "changed" {
				require.Len(t, changed.Items, 1)
				require.Len(t, reworked.Items, 1)
			} else {
				require.Empty(t, changed.Items)
				require.Empty(t, reworked.Items)
			}
		})
	}
}

// An administrator and the owner of the catalog copy no module they were not given; its author and full access do.
func TestCopyingAModuleNeedsTheRightOnThatModule(t *testing.T) {
	f := newCatalogEntry(t)
	person := func(email string, roles ...string) uuid.UUID {
		id := f.person(email, "Copier")
		for _, role := range roles {
			testhelpers.GiveRole(t, f.db, id, role)
		}
		return id
	}
	duplicate := func(id, module uuid.UUID) (int, string) {
		return f.call(id, http.MethodPost, "/api/exercises/"+module.String()+"/duplicate")
	}
	admin, manager := person("admin@copy.test", "admin"), person("catalog@copy.test", "catalog_manager")
	for _, id := range []uuid.UUID{admin, manager} {
		for _, module := range []uuid.UUID{f.mine, f.foreign} {
			code, body := duplicate(id, module)
			require.Equal(t, http.StatusForbidden, code, body)
		}
		var card struct {
			Permissions struct{ CanCopy, CanRead bool }
		}
		f.data(id, "/api/exercises/"+f.mine.String(), &card)
		require.True(t, card.Permissions.CanRead)
		require.False(t, card.Permissions.CanCopy)
	}
	// Given the module, an administrator copies it, and that one only.
	// A module has one owner: it passes to the administrator.
	f.exec(`DELETE FROM module_access_grants WHERE exercise_id = $1 AND role_key = 'module_owner'`, f.foreign)
	f.exec(`INSERT INTO module_access_grants (exercise_id, subject_id, role_key) VALUES ($1, $2, 'module_owner')`, f.foreign, admin)
	code, body := duplicate(admin, f.mine)
	require.Equal(t, http.StatusForbidden, code, body)
	// The author needs the right to create in the catalog too, as an administrator has it.
	testhelpers.GiveRole(t, f.db, f.author, "admin")
	for _, c := range []struct{ person, module uuid.UUID }{{admin, f.foreign}, {f.author, f.mine}, {person("root@copy.test", "super_admin"), f.mine}} {
		code, body := duplicate(c.person, c.module)
		require.Equal(t, http.StatusOK, code, body)
	}
}

// An administrator and the owner of the catalog export no module they were not given, one by one or among others; its
// author, whoever was given its export and full access do.
func TestExportingAModuleNeedsTheRightOnThatModule(t *testing.T) {
	f := newCatalogEntry(t)
	person := func(email string, roles ...string) uuid.UUID {
		id := f.person(email, "Exporter")
		for _, role := range roles {
			testhelpers.GiveRole(t, f.db, id, role)
		}
		return id
	}
	export := func(id uuid.UUID, modules ...uuid.UUID) (int, string) {
		body, err := json.Marshal(map[string]any{"IDs": modules})
		require.NoError(t, err)
		return f.send(id, http.MethodPost, "/api/exercises/export", string(body))
	}
	admin, manager := person("admin@export.test", "admin"), person("catalog@export.test", "catalog_manager")
	for _, id := range []uuid.UUID{admin, manager} {
		for _, module := range []uuid.UUID{f.mine, f.foreign} {
			code, body := export(id, module)
			require.Equal(t, http.StatusForbidden, code, body)
		}
		var card struct {
			Permissions struct{ CanExport, CanViewFlags bool }
		}
		f.data(id, "/api/exercises/"+f.mine.String(), &card)
		require.False(t, card.Permissions.CanExport)
		var summary struct{ CanExport bool }
		f.data(id, "/api/exercises/access", &summary)
		require.False(t, summary.CanExport)
	}
	f.exec(`INSERT INTO module_access_grants (exercise_id, subject_id, role_key) VALUES ($1, $2, 'module_export')`, f.foreign, admin)
	var summary struct{ CanExport bool }
	f.data(admin, "/api/exercises/access", &summary)
	require.True(t, summary.CanExport)
	code, body := export(admin, f.foreign)
	require.Equal(t, http.StatusOK, code, body)
	// A selection is exported only when every module of it may be.
	code, body = export(admin, f.foreign, f.mine)
	require.Equal(t, http.StatusForbidden, code, body)
	for _, id := range []uuid.UUID{f.author, person("root@export.test", "super_admin")} {
		code, body = export(id, f.mine)
		require.Equal(t, http.StatusOK, code, body)
	}
}

// An export that carries secret values asks a fresh confirmation; an export without them does not.
func TestExportingSecretsIsConfirmed(t *testing.T) {
	f := newCatalogEntry(t)
	root := f.person("root@secrets.test", "Root")
	testhelpers.GiveRole(t, f.db, root, "super_admin")
	f.confirming = true
	body := func(secrets bool) string {
		out, err := json.Marshal(map[string]any{"IDs": []uuid.UUID{f.mine}, "IncludeSecrets": secrets, "Password": "a-long-password-here"})
		require.NoError(t, err)
		return string(out)
	}
	code, answer := f.send(root, http.MethodPost, "/api/exercises/export", body(false))
	require.Equal(t, http.StatusOK, code, answer)
	code, answer = f.send(root, http.MethodPost, "/api/exercises/export", body(true))
	require.Equal(t, http.StatusUnauthorized, code, answer)
}

type noFactors struct{}

func (noFactors) HasSecondFactor(context.Context, uuid.UUID) (bool, error) { return false, nil }

// A right that waits for a second factor is told apart from one that is not held.
func TestModulePermissionsSayWhatWaitsForASecondFactor(t *testing.T) {
	f := newCatalogEntry(t)
	reader := f.person("reader@factor.test", "Reader")
	f.exec(`INSERT INTO module_access_grants (exercise_id, subject_id, role_key) VALUES ($1, $2, 'catalog_reader')`, f.mine, reader)
	f.noFactor = true
	type card struct {
		Permissions struct {
			CanEdit, CanDelete, CanManageAccess bool
			Inactive                            []string
		}
	}
	var author card
	f.data(f.author, "/api/exercises/"+f.mine.String(), &author)
	require.True(t, author.Permissions.CanEdit)
	require.False(t, author.Permissions.CanDelete || author.Permissions.CanManageAccess)
	require.ElementsMatch(t, []string{"CanDelete", "CanManageAccess"}, author.Permissions.Inactive)
	var other card
	f.data(reader, "/api/exercises/"+f.mine.String(), &other)
	require.Empty(t, other.Permissions.Inactive, "nothing is held that could wait")
}

// Without a grant that is in force there is no catalog.
func TestCatalogStaysClosedWithoutAGrant(t *testing.T) {
	f := newCatalogEntry(t)
	stranger := f.person("stranger@entry.test", "Stranger")
	expired := f.person("expired@entry.test", "Expired")
	f.exec(`INSERT INTO module_access_grants (exercise_id, subject_id, role_key, expires_at) VALUES ($1, $2, 'catalog_editor', now() - interval '1 day')`, f.mine, expired)
	for _, person := range []uuid.UUID{stranger, expired} {
		var summary struct{ HasModuleGrants bool }
		f.data(person, "/api/exercises/access", &summary)
		require.False(t, summary.HasModuleGrants)
		// The lists answer and hold nothing.
		var list struct{ Items []struct{ ID uuid.UUID } }
		f.data(person, "/api/exercises?page=1", &list)
		require.Empty(t, list.Items)
		for _, path := range []string{"/api/exercises/tags", "/api/exercises/authors"} {
			var items []struct{}
			f.data(person, path, &items)
			require.Empty(t, items, path)
		}
		for _, path := range []string{"/api/exercises/flag-policy", "/api/exercises/capabilities", "/api/exercises/" + f.mine.String(),
			"/api/exercises/" + f.mine.String() + "/usage"} {
			code, body := f.call(person, http.MethodGet, path)
			require.Equal(t, http.StatusForbidden, code, "%s: %s", path, body)
		}
	}
}

func (personSession) SnapshotTargets(context.Context, string, string) []adminAuditUseCase.StoredTarget {
	return nil
}
