package handler

import (
	"bytes"
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"slices"
	"strings"
	"testing"
	"time"

	accessHandler "github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/accessRole"
	assistantHandler "github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/assistant"
	calendarHandler "github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/resourceCalendar"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/assistantRunRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/brainConnectionRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/resourceCalendarRepo"
	accessUseCase "github.com/cybericebox/platform/backend/internal/useCase/access"
	assistantUseCase "github.com/cybericebox/platform/backend/internal/useCase/assistant"
	calendarUseCase "github.com/cybericebox/platform/backend/internal/useCase/resourceCalendar"
	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/cybericebox/platform/backend/internal/authz/guard"
	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/config"
	exerciseHandler "github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/exercise"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/protection"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/exerciseRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/mediaRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/rightsRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/testDeployRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	jobsModel "github.com/cybericebox/platform/backend/internal/model/jobs"
	mediaModel "github.com/cybericebox/platform/backend/internal/model/media"
	resourcesModel "github.com/cybericebox/platform/backend/internal/model/resources"
	secondFactorModel "github.com/cybericebox/platform/backend/internal/model/secondFactor"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/session"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
	adminAuditUseCase "github.com/cybericebox/platform/backend/internal/useCase/adminAudit"
	authUseCase "github.com/cybericebox/platform/backend/internal/useCase/auth"
	exerciseUseCase "github.com/cybericebox/platform/backend/internal/useCase/exercise"
	imageRegistryUseCase "github.com/cybericebox/platform/backend/internal/useCase/imageRegistry"
	mediaUseCase "github.com/cybericebox/platform/backend/internal/useCase/media"
	"github.com/cybericebox/platform/backend/pkg/secret"
)

var updateCatalogAccess = flag.Bool("update-catalog-access", false, "rewrite testdata/catalog-access.golden")

const catalogAccessPath = "testdata/catalog-access.golden"

// The record of who may do what in the catalog, taken from the running code: the real router, sessions, gates and use
// cases over a real database. Every request runs in a transaction that is rolled back. It is the baseline of the move
// of the check into the use cases: a change of a line is a change of somebody's access and has to be meant.
//
// A line says, per answer, who got it: "ok" (2xx), "not-found", "401" with its code, another 4xx or 5xx; a caller who
// is not named was refused with 403. "+w": the request wrote to the database. {…}: what of the seeded data the answer
// showed. A 5xx past the check is usual here: the infrastructure, the registry and the job queue are not there.
func TestCatalogAccessBaseline(t *testing.T) {
	gin.SetMode(gin.TestMode)
	db := testhelpers.SetupTestDB(t)
	w := newCatalogWorld(t, db)

	var out strings.Builder
	out.WriteString("# Written by TestCatalogAccessBaseline (-update-catalog-access).\n")
	w.routes(t, &out)
	w.reads(t, &out)
	w.direct(t, &out)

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

// rollback is the connections of the world: while a request runs, everything it asks goes into one transaction that is
// thrown away, and its own units of work are savepoints of it.
type rollback struct {
	pool postgres.Conns
	tx   pgx.Tx
}

func (r *rollback) on() postgres.DBTX {
	if r.tx != nil {
		return r.tx
	}
	return r.pool
}

func (r *rollback) Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error) {
	return r.on().Exec(ctx, sql, args...)
}

func (r *rollback) Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error) {
	return r.on().Query(ctx, sql, args...)
}

func (r *rollback) QueryRow(ctx context.Context, sql string, args ...any) pgx.Row {
	return r.on().QueryRow(ctx, sql, args...)
}

func (r *rollback) BeginTx(ctx context.Context, opts pgx.TxOptions) (pgx.Tx, error) {
	if r.tx != nil {
		return r.tx.Begin(ctx)
	}
	return r.pool.BeginTx(ctx, opts)
}

type catalogCaller struct {
	name     string
	id       uuid.UUID
	noFactor bool
	// event: the session is that of the sign-in code of this event.
	event uuid.UUID
}

type catalogModule struct {
	name                 string
	id, version, variant uuid.UUID
	file                 uuid.UUID
}

type catalogWorld struct {
	t       *testing.T
	conns   *rollback
	q       *postgres.Queries
	callers []catalogCaller
	modules []catalogModule
	events  map[string]uuid.UUID
	uc      *exerciseUseCase.ExerciseUseCase
	router  *gin.Engine
	// confirming is the same site with the fresh confirmation asked.
	confirming *gin.Engine
	runtime    *session.Runtime
	hosts      config.HostsConfig
	// deploys, jobs, exports and uploads by their owner; other is the owner of what is nobody's of the callers.
	deploys, imports, exports, uploads map[uuid.UUID]uuid.UUID
	// archives are complete uploads of the example archive, ready to be imported.
	archives map[uuid.UUID]uuid.UUID
	example  []byte
	// stored are the same archive kept as a file of its owner.
	stored map[uuid.UUID]uuid.UUID
	other  uuid.UUID
	// guard is what the gate and the use cases ask.
	guard               *guard.Guard
	proposal, elevation uuid.UUID
	// grant is a role given on the catalog module, for the routes that change one.
	grant   uuid.UUID
	markers map[string]string
}

// factorsOfWorld: everybody has a second factor but the callers marked without one.
type factorsOfWorld struct{ without map[uuid.UUID]bool }

func (f factorsOfWorld) HasSecondFactor(_ context.Context, id uuid.UUID) (bool, error) {
	return !f.without[id], nil
}

// catalogUseCases is what the handler of the catalog is wired to. There is no image registry and no resource calendar
// here: their calls end in a 5xx.
type catalogUseCases struct {
	*exerciseUseCase.ExerciseUseCase
	*mediaUseCase.MediaUseCase
	*imageRegistryUseCase.ImageRegistryUseCase
	absent
}

// absent fills what nothing above provides, one level deeper so that it never hides a real method.
type absent struct{ exerciseHandler.IUseCase }

// keeping is a storage that forgets nothing: a request is rolled back in the database, so what it removed from the
// storage has to be there for the next one.
type keeping struct{ *testhelpers.MemoryStorage }

func (keeping) Remove(context.Context, string) error { return nil }

// accessUseCases is what the handler of roles and grants is wired to; the staff of an event is not of the catalog.
type accessUseCases struct {
	*accessUseCase.Roles
	absentAccess
}

type absentAccess struct{ accessHandler.IUseCase }

// signIn is the real sign-in of requests without the journal of actions, and with no session ever confirmed afresh.
type signIn struct{ *authUseCase.AuthUseCase }

func (signIn) RecordAdminAction(context.Context, adminAuditUseCase.Entry) error { return nil }
func (signIn) SnapshotTargets(context.Context, string, string) []adminAuditUseCase.StoredTarget {
	return nil
}
func (signIn) StepUpState(context.Context, uuid.UUID) (secondFactorModel.StepUp, error) {
	return secondFactorModel.StepUp{}, nil
}

type noRevocations struct{}

func (noRevocations) DatabaseTime(context.Context) (time.Time, error) { return time.Now(), nil }
func (noRevocations) ActiveRevocations(context.Context) ([]session.Revocation, error) {
	return nil, nil
}
func (noRevocations) RevocationsSince(context.Context, time.Time) ([]session.Revocation, error) {
	return nil, nil
}
func (noRevocations) DeleteExpiredRevocations(context.Context) (int64, error) { return 0, nil }

type noSeen struct{}

func (noSeen) WriteSeen(context.Context, uuid.UUID, uuid.UUID, time.Time) error { return nil }

var catalogT0 = time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)

const catalogSessionKey = "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f"

func (w *catalogWorld) must(err error) {
	w.t.Helper()
	if err != nil {
		w.t.Fatal(err)
	}
}

func (w *catalogWorld) exec(sql string, args ...any) {
	w.t.Helper()
	_, err := w.conns.Exec(context.Background(), sql, args...)
	w.must(err)
}

func (w *catalogWorld) file(owner uuid.UUID, name string) uuid.UUID {
	w.t.Helper()
	id := uuid.Must(uuid.NewV7())
	hash := fmt.Sprintf("%064x", id.Bytes())[:64]
	w.exec(`INSERT INTO file_blobs (content_hash, size_bytes, ref_count, created_at, touched_at) VALUES ($1, 1, 1, $2, $2)`, hash, catalogT0)
	w.exec(`INSERT INTO files (id, name, content_type, size_bytes, content_hash, created_at, created_by) VALUES ($1, $2, 'text/plain', 1, $3, $4, $5)`,
		id, name, hash, catalogT0, owner)
	return id
}

func newCatalogWorld(t *testing.T, db *testhelpers.TestDB) *catalogWorld {
	t.Helper()
	ctx := context.Background()
	conns := &rollback{pool: db.Pool}
	q := postgres.New(conns)
	w := &catalogWorld{t: t, conns: conns, q: q, events: map[string]uuid.UUID{}, markers: map[string]string{},
		deploys: map[uuid.UUID]uuid.UUID{}, imports: map[uuid.UUID]uuid.UUID{}, exports: map[uuid.UUID]uuid.UUID{}, uploads: map[uuid.UUID]uuid.UUID{}, archives: map[uuid.UUID]uuid.UUID{}, stored: map[uuid.UUID]uuid.UUID{}}
	number := 0
	person := func(name string, status userModel.UserStatus) uuid.UUID {
		t.Helper()
		number++
		id := uuid.FromStringOrNil(fmt.Sprintf("0190a1b2-0000-7000-8000-%012d", number))
		user := userModel.NewIncompleteUser(id, name+"@test.test", catalogT0)
		_, err := userRepo.New(q).Create(ctx, user)
		w.must(err)
		w.exec(`UPDATE users SET status = $2 WHERE id = $1`, id, string(status))
		return id
	}
	caller := func(name string) uuid.UUID {
		id := person(name, userModel.UserStatusActive)
		w.callers = append(w.callers, catalogCaller{name: name, id: id})
		return id
	}

	// The author of the catalog modules; the trigger of the module makes them its owner.
	author := caller("author")

	now := time.Now()
	for _, name := range []string{"own", "other"} {
		event, err := eventModel.NewEvent(name, name, now.Add(-time.Hour), now.Add(240*time.Hour), author, now)
		w.must(err)
		event, err = eventRepo.New(q).Create(ctx, event)
		w.must(err)
		w.events[name] = event.ID
		w.exec(`UPDATE events SET infrastructure_allowed = true WHERE id = $1`, event.ID)
	}

	repo := exerciseRepo.New(q)
	module := func(name string, e exerciseModel.Exercise, err error) {
		t.Helper()
		w.must(err)
		e, err = repo.Create(ctx, e)
		w.must(err)
		m := catalogModule{name: name, id: e.ID, variant: uuid.Must(uuid.NewV7()), file: w.file(author, "mark-file-"+name)}
		content := exerciseModel.ExerciseVersion{AdminNote: "mark-note-" + name, Variants: []exerciseModel.Variant{{ID: m.variant, Index: 1, Weight: 1,
			Tasks: []exerciseModel.Task{{ID: uuid.Must(uuid.NewV7()), Name: "mark-task-" + name, Difficulty: exerciseModel.DifficultyEasy, Check: exerciseModel.FlagCheck("ICE{mark-flag-" + name + "}")}}}}}
		_, err = repo.ForceUpsertDraft(ctx, e.ID, uuid.Must(uuid.NewV7()), content, catalogT0, uuid.NullUUID{})
		w.must(err)
		_, err = repo.Publish(ctx, e.ID, catalogT0)
		w.must(err)
		w.must(conns.QueryRow(ctx, `SELECT published_version_id FROM exercises WHERE id = $1`, e.ID).Scan(&m.version))
		// A draft on top, so that publishing, discarding and rolling back have something to do.
		content.AdminNote = "mark-draft-" + name
		_, err = repo.ForceUpsertDraft(ctx, e.ID, uuid.Must(uuid.NewV7()), content, catalogT0.Add(time.Hour), uuid.NullUUID{})
		w.must(err)
		w.exec(`INSERT INTO file_references (ref_type, ref_id, file_id) VALUES ('exercise_version', $1, $2)`, m.version, m.file)
		w.modules = append(w.modules, m)
		w.markers["mod-"+name] = name
		for _, kind := range []string{"note", "draft", "task", "flag", "file", "tag"} {
			w.markers["mark-"+kind+"-"+name] = kind + ":" + name
		}
	}
	e, err := exerciseModel.NewExercise("mod-catalog", "", []string{"mark-tag-catalog"}, author, catalogT0)
	module("catalog", e, err)
	e, err = exerciseModel.NewExercise("mod-archived", "", []string{"mark-tag-archived"}, author, catalogT0)
	module("archived", e, err)
	e, err = exerciseModel.NewEventExercise("mod-own-event", "", []string{"mark-tag-own-event"}, w.events["own"], author, catalogT0)
	module("own-event", e, err)
	e, err = exerciseModel.NewEventExercise("mod-other-event", "", []string{"mark-tag-other-event"}, w.events["other"], author, catalogT0)
	module("other-event", e, err)
	w.exec(`UPDATE exercises SET archived_at = $2 WHERE id = $1`, w.modules[1].id, catalogT0)

	for _, r := range rights.ReadyRoles() {
		switch {
		case r.Kind == rights.KindPlatform:
			id := caller(r.Key)
			w.exec(`INSERT INTO access_grants (subject_id, role_key, reason) VALUES ($1, $2, 'fixture')`, id, r.Key)
		case r.Kind == rights.KindEvent:
			w.exec(`INSERT INTO event_access_grants (event_id, subject_id, role_key) VALUES ($1, $2, $3)`, w.events["own"], caller(r.Key), r.Key)
		case r.Key != rights.RoleModuleOwner:
			w.exec(`INSERT INTO module_access_grants (exercise_id, subject_id, role_key) VALUES ($1, $2, $3)`, w.modules[0].id, caller(r.Key), r.Key)
		}
	}
	member := caller("group-editor")
	group := uuid.Must(uuid.NewV7())
	w.exec(`INSERT INTO access_groups (id, name) VALUES ($1, 'editors')`, group)
	w.exec(`INSERT INTO access_group_members (group_id, user_id) VALUES ($1, $2)`, group, member)
	w.exec(`INSERT INTO module_access_grants (exercise_id, subject_type, subject_id, role_key) VALUES ($1, 'group', $2, 'catalog_editor')`, w.modules[0].id, group)
	w.exec(`INSERT INTO module_access_grants (exercise_id, subject_id, role_key, expires_at) VALUES ($1, $2, 'catalog_editor', $3)`,
		w.modules[0].id, caller("expired-editor"), catalogT0)
	blocked := caller("blocked-admin")
	w.exec(`INSERT INTO access_grants (subject_id, role_key, reason) VALUES ($1, $2, 'fixture')`, blocked, rights.RoleAdministrator)
	w.exec(`UPDATE users SET status = $2 WHERE id = $1`, blocked, string(userModel.UserStatusBlocked))
	noFactor := caller("admin-without-factor")
	w.exec(`INSERT INTO access_grants (subject_id, role_key, reason) VALUES ($1, $2, 'fixture')`, noFactor, rights.RoleAdministrator)
	w.callers[len(w.callers)-1].noFactor = true
	// A role of the platform's own making: edits the catalog module and creates nothing.
	w.exec(`INSERT INTO access_roles (key, name, kind) VALUES ('custom_editor', 'Custom editor', 'module')`)
	for _, right := range []rights.Right{rights.ModuleList, rights.ModuleOpenFull, rights.ModuleFlagsView, rights.ModuleEdit} {
		w.exec(`INSERT INTO access_role_rights (role_key, right_key) VALUES ('custom_editor', $1)`, string(right))
	}
	w.exec(`INSERT INTO module_access_grants (exercise_id, subject_id, role_key) VALUES ($1, $2, 'custom_editor')`, w.modules[0].id, caller("custom-editor"))
	caller("nobody")
	// A participant of the own event: the only kind of person the sign-in code of an event lets in.
	participant := caller("participant")
	w.exec(`INSERT INTO event_participants (event_id, user_id, status, created_at) VALUES ($1, $2, 2, $3)`, w.events["own"], participant, now)
	w.exec(`INSERT INTO event_configs (event_id, participation, registration, scoreboard_visibility, participants_visibility, created_at, updated_at, sign_in_code_enabled, venue) VALUES ($1, 0, 0, 0, 0, $2, $2, true, 'onsite') ON CONFLICT (event_id) DO UPDATE SET sign_in_code_enabled = true, venue = 'onsite'`, w.events["own"], now)
	w.other = person("somebody-else", userModel.UserStatusActive)
	w.must(conns.QueryRow(ctx, `SELECT id FROM module_access_grants WHERE exercise_id = $1 AND role_key = $2 AND subject_type = 'user'`, w.modules[0].id, rights.RoleModuleReads).Scan(&w.grant))
	// The sessions of the sign-in code of the own event.
	for _, c := range slices.Clone(w.callers) {
		if c.name == "author" || c.name == "participant" {
			c.name, c.event = "code:"+c.name, w.events["own"]
			w.callers = append(w.callers, c)
		}
	}

	// What people own: a test run, an import, an export and an upload each.
	media := mediaRepo.New(q)
	owners := []uuid.UUID{w.other}
	for _, c := range w.callers {
		if c.event == uuid.Nil {
			owners = append(owners, c.id)
		}
	}
	for _, owner := range owners {
		who := "own"
		if owner == w.other {
			who = "foreign"
		}
		deploy := exerciseModel.NewStaticTestDeploy(uuid.Must(uuid.NewV7()), w.modules[0].version, w.modules[0].variant, owner,
			[]exerciseModel.DeployFlag{}, now, 240*time.Hour)
		_, err = testDeployRepo.New(q).Create(ctx, deploy)
		w.must(err)
		w.deploys[owner] = deploy.ID
		job := exerciseModel.NewImportJob(uuid.Must(uuid.NewV7()), owner, uuid.Must(uuid.NewV7()), exerciseModel.ImportSource("upload"), uuid.NullUUID{}, now)
		job, err = repo.StartImportJob(ctx, job)
		w.must(err)
		// It has finished, having made every seeded module: what of it the owner is told depends on what they read now.
		job.State, job.Progress.Stage = exerciseModel.ImportJobDone, exerciseModel.ImportStageDone
		for _, m := range w.modules {
			job.ExerciseIDs = append(job.ExerciseIDs, m.id)
			job.Results = append(job.Results, exerciseModel.ImportResult{ExerciseID: m.id, ItemKey: m.name, Mode: "new"})
		}
		_, err = repo.SaveImportJob(ctx, job)
		w.must(err)
		w.imports[owner] = job.ID
		export := exerciseModel.NewExportJob(uuid.Must(uuid.NewV7()), owner, []uuid.UUID{w.modules[0].id}, "mark-export-"+who+".zip", now)
		w.must(repo.CreateExportJob(ctx, export))
		w.exports[owner] = export.ID
		upload := mediaModel.NewUpload(uuid.Must(uuid.NewV7()), owner, "mark-upload-"+who, "text/plain", 1, 1<<20, 240*time.Hour, now, mediaModel.UploadPurpose("file"))
		_, err = media.CreateUpload(ctx, upload)
		w.must(err)
		w.uploads[owner] = upload.ID
	}
	// The author is named by id where the authors of modules are listed.
	w.markers[author.String()] = "id:author"
	// The ids tell whose row an answer showed.
	names := map[uuid.UUID]string{w.other: "somebody-else"}
	for _, c := range w.callers {
		if c.event == uuid.Nil {
			names[c.id] = c.name
		}
	}
	for owner, name := range names {
		w.markers[w.deploys[owner].String()] = "deploy-of:" + name
		w.markers[w.uploads[owner].String()] = "upload-of:" + name
	}
	for _, m := range w.modules {
		w.markers[m.id.String()] = "id:" + m.name
	}
	for _, who := range []string{"own", "foreign"} {
		w.markers["mark-export-"+who], w.markers["mark-upload-"+who] = "export:"+who, "upload:"+who
	}
	proposal, err := repo.CreateProposal(ctx, exerciseRepo.Proposal{ID: uuid.Must(uuid.NewV7()), ExerciseID: w.modules[2].id,
		Recipient: "all_events", Note: "mark-proposal", ProposedBy: uuid.NullUUID{UUID: author, Valid: true}, ProposedAt: now})
	w.must(err)
	w.proposal, w.markers["mark-proposal"] = proposal.ID, "proposal"
	w.elevation = uuid.Must(uuid.NewV7())
	w.must(repo.CreateElevation(ctx, resourcesModel.Elevation{ID: w.elevation, ExerciseID: w.modules[0].id, Status: resourcesModel.ElevationPending,
		Reason: "mark-elevation", RequestedBy: uuid.NullUUID{UUID: author, Valid: true}, RequestedAt: now}))
	w.markers["mark-elevation"] = "elevation"

	without := map[uuid.UUID]bool{noFactor: true}
	factors := factorsOfWorld{without: without}
	store := rightsRepo.New(q)
	w.guard = guard.New(store, factors)
	key, err := secret.New("1:" + catalogSessionKey)
	w.must(err)
	mediaUC := mediaUseCase.NewMediaUseCase(mediaUseCase.Dependencies{Repo: q, Storage: keeping{testhelpers.NewMemoryStorage()}, FilesSealer: testhelpers.FilesSealer(),
		Config: config.MediaConfig{MaxUploadBytes: 1 << 24, UploadChunkBytes: 1 << 24, UploadTTL: 240 * time.Hour}})
	uows := postgres.NewUoWFactory(conns)
	w.uc = exerciseUseCase.NewExerciseUseCase(exerciseUseCase.Dependencies{Repo: q, Cipher: key, Media: mediaUC,
		Rights: rights.NewChecker(store, factors, nil), Access: w.guard,
		CatalogUoW: postgres.NewUnitOfWorker[exerciseUseCase.CatalogRepository](uows),
		DeployUoW:  postgres.NewUnitOfWorker[testDeployRepo.Queries](uows),
		Elevations: repo})
	w.uc.SetFileReader(mediaUC)
	w.uc.SetArchiveImport(exerciseUseCase.ArchiveImportDependencies{Sources: mediaUC, Sealer: key,
		Queue: func(context.Context, jobsModel.ExerciseImportArgs) error { return nil }})
	w.uc.SetArchiveExport(exerciseUseCase.ArchiveExportDependencies{Files: mediaUC, Sealer: key,
		Queue: func(context.Context, jobsModel.ExerciseExportArgs) error { return nil }})

	w.example, err = exerciseUseCase.ExampleArchive("uk")
	w.must(err)
	for _, owner := range owners {
		upload, err := mediaUC.StartUpload(ctx, "tasks.zip", "application/zip", int64(len(w.example)), owner, mediaModel.UploadPurposeExerciseArchive)
		w.must(err)
		_, err = mediaUC.PutChunk(ctx, upload.ID, owner, 0, bytes.NewReader(w.example))
		w.must(err)
		w.archives[owner] = upload.ID
		stored, err := mediaUC.UploadFile(ctx, "tasks.zip", "application/zip", bytes.NewReader(w.example), owner)
		w.must(err)
		w.stored[owner] = stored.ID
	}

	// The other handlers of the catalog: who has access, the resources of test laboratories and the runs of the brain,
	// which is not connected here.
	accessUC := accessUseCase.New(q, postgres.NewUnitOfWorker[accessUseCase.Repository](uows), factors, nil)
	calendarUC := calendarUseCase.New(calendarUseCase.Dependencies{Store: resourceCalendarRepo.New(q)})
	assistantUC := assistantUseCase.New(assistantUseCase.Dependencies{Store: brainConnectionRepo.New(q), Cipher: key,
		Runs:  assistantRunRepo.New(q).WithUnitOfWork(postgres.NewUnitOfWorker[assistantRunRepo.Queries](uows)),
		Users: userRepo.New(q), Labs: w.uc, Tasks: w.uc, Checks: assistantRunRepo.New(q), Solve: w.uc})

	w.hosts = config.HostsConfig{Root: "example.test", API: "api.example.test", ID: "id.example.test", Admin: "admin.example.test", Exercises: "exercises.example.test", EventDomain: "example.test"}
	auth := config.AuthConfig{SessionEncryptionKey: catalogSessionKey, Hosts: w.hosts, SessionIdleTTL: 240 * time.Hour}
	w.runtime = session.NewRuntime(session.RuntimeConfig{Sealer: key, Source: noRevocations{}, StaleAfter: time.Hour})
	w.must(w.runtime.Revocations.Load(ctx))
	signer := signIn{authUseCase.NewAuthUseCase(authUseCase.Dependencies{Repo: q, Config: auth, Sessions: w.runtime})}
	w.runtime.Seen.SetWriter(noSeen{})

	engine := func(cfg config.AuthConfig) *gin.Engine {
		prot := protection.New(protection.Dependencies{UseCase: signer, Config: cfg, Rights: store, Factors: factors, Access: w.guard})
		router := gin.New()
		// As the real router: a handler passes its own context on, and the use case reads the request through it.
		router.ContextWithFallback = true
		router.Use(gin.CustomRecoveryWithWriter(io.Discard, func(c *gin.Context, _ any) { c.AbortWithStatus(http.StatusInternalServerError) }), response.WithErrorHandler)
		exerciseHandler.NewExerciseAPIHandler(catalogUseCases{ExerciseUseCase: w.uc, MediaUseCase: mediaUC}, prot).Init(router.Group("api"))
		accessHandler.New(accessUseCases{Roles: accessUC}, prot).Init(router.Group("api"))
		calendarHandler.NewResourceCalendarAPIHandler(calendarUC, prot).Init(router.Group("api"))
		assistantHandler.NewCheck(assistantUC, prot).Init(router.Group("api"))
		assistantHandler.NewOpponent(assistantUC, prot).Init(router.Group("api"))
		return router
	}
	w.router = engine(auth)
	confirming := auth
	confirming.Authz.StepUpRequired = true
	w.confirming = engine(confirming)
	return w
}

// answer runs one request of the caller and throws away what it did.
func (w *catalogWorld) answer(router *gin.Engine, c catalogCaller, method, path, body, contentType string) string {
	w.t.Helper()
	ctx := context.Background()
	ticket := session.NewTicket(uuid.Must(uuid.NewV7()), c.id, time.Now(), session.Lifetimes{Idle: time.Hour})
	ticket.EventID = c.event
	cookie, err := w.runtime.Codec.Seal(ticket)
	w.must(err)
	tx, err := w.conns.pool.BeginTx(ctx, pgx.TxOptions{})
	w.must(err)
	w.conns.tx = tx
	defer func() {
		w.conns.tx = nil
		_ = tx.Rollback(ctx)
	}()

	before, err := changedRows(ctx, tx)
	w.must(err)
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Host = w.hosts.API
	req.Header.Set("Content-Type", cmp.Or(contentType, "application/json"))
	req.AddCookie(&http.Cookie{Name: authModel.SessionCookie, Value: url.QueryEscape(cookie)})
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)

	// A request that broke the transaction got as far as writing.
	after, err := changedRows(ctx, tx)
	wrote := err != nil || after > before
	text := rec.Body.String()
	var verdict string
	switch status := rec.Code; {
	case status < 300:
		var shown []string
		for marker, label := range w.markers {
			if strings.Contains(text, marker) {
				shown = append(shown, label)
			}
		}
		slices.Sort(shown)
		verdict = "ok"
		if len(shown) > 0 {
			verdict += "{" + strings.Join(shown, ",") + "}"
		}
	case status == http.StatusForbidden:
		verdict = ""
	case status == http.StatusNotFound:
		verdict = "not-found"
	default:
		// The code of the error says which refusal or which failure it is.
		var body struct{ Status struct{ Code int } }
		_ = json.Unmarshal(rec.Body.Bytes(), &body)
		verdict = fmt.Sprintf("%d/%d", status, body.Status.Code)
	}
	if wrote {
		verdict += "+w"
	}
	return verdict
}

// changedRows counts the rows the connection has inserted, updated or deleted. The id of a transaction would not do: a
// sequence takes one now and then without a row changing.
func changedRows(ctx context.Context, tx pgx.Tx) (n int64, err error) {
	err = tx.QueryRow(ctx, `SELECT coalesce(sum(n_tup_ins + n_tup_upd + n_tup_del), 0)::bigint FROM pg_stat_xact_all_tables WHERE schemaname = 'public'`).Scan(&n)
	return n, err
}

// line writes who got which answer; who was refused with 403 and changed nothing is not named.
func (w *catalogWorld) line(out *strings.Builder, what string, ask func(catalogCaller) string) {
	var order []string
	who := map[string][]string{}
	for _, c := range w.callers {
		v := ask(c)
		if v == "" {
			continue
		}
		if _, seen := who[v]; !seen {
			order = append(order, v)
		}
		who[v] = append(who[v], c.name)
	}
	out.WriteString(what)
	for _, v := range order {
		fmt.Fprintf(out, " | %s: %s", v, strings.Join(who[v], " "))
	}
	out.WriteString("\n")
}

// variant is one request of a route.
type variant struct {
	label, path, body, contentType, query string
}

// variants are the requests of a route: per module for what is about a module or its file, own and foreign for what
// has an owner.
func (w *catalogWorld) variants(method, route string) []func(catalogCaller) variant {
	segments := strings.Split(route, "/")
	perModule := slices.Contains(segments, ":id") || slices.Contains(segments, ":fileID") || route == "/api/exercises/export" ||
		route == "/api/exercises" && method == http.MethodPost || strings.HasPrefix(route, "/api/exercises/import")
	owned := map[string]map[uuid.UUID]uuid.UUID{":deployID": w.deploys, ":uploadID": w.uploads}
	if slices.Contains(segments, ":jobID") {
		owned[":jobID"] = w.imports
		if strings.Contains(route, "/export/") {
			owned[":jobID"] = w.exports
		}
	}
	hasOwner := slices.ContainsFunc(segments, func(s string) bool { return owned[s] != nil }) ||
		strings.HasPrefix(route, "/api/exercises/import/") && method == http.MethodPost
	modules := w.modules[:1]
	if perModule {
		modules = w.modules
	}
	owners := []string{""}
	if hasOwner {
		owners = []string{"own", "foreign"}
	}
	var out []func(catalogCaller) variant
	for _, m := range modules {
		for _, owner := range owners {
			for _, body := range w.bodies(method, route, m) {
				label := ""
				if perModule {
					label += " [" + m.name + "]"
				}
				if owner != "" {
					label += " (" + owner + ")"
				}
				label += body.label
				out = append(out, func(c catalogCaller) variant {
					path := slices.Clone(segments)
					for i, s := range path {
						switch {
						case !strings.HasPrefix(s, ":"):
						case s == ":id":
							path[i] = m.id.String()
						case s == ":versionID":
							path[i] = m.version.String()
						case s == ":variantID":
							path[i] = m.variant.String()
						case s == ":fileID":
							path[i] = m.file.String()
						case s == ":proposalID":
							path[i] = w.proposal.String()
						case s == ":grantID" && m.name == "catalog":
							path[i] = w.grant.String()
						case s == ":elevationID":
							path[i] = w.elevation.String()
						case s == ":index" && strings.Contains(route, "/opponents/"):
							path[i] = "1" // opponents are counted from one
						case s == ":index", s == ":port":
							path[i] = "0"
						case owned[s] != nil:
							by := c.id
							if owner == "foreign" {
								by = w.other
							}
							path[i] = owned[s][by].String()
						default:
							path[i] = uuid.Nil.String()
						}
					}
					by := c.id
					if strings.Contains(label, "(foreign)") {
						by = w.other
					}
					return variant{label: label, path: strings.Join(path, "/") + body.query, body: strings.NewReplacer("{{archive}}", w.archives[by].String(), "{{stored}}", w.stored[by].String()).Replace(body.body), contentType: body.contentType}
				})
			}
		}
	}
	return out
}

// bodies are what a route is sent: enough to get past the reading of the request.
func (w *catalogWorld) bodies(method, route string, m catalogModule) []variant {
	id := m.id.String()
	event := map[string]uuid.UUID{"own-event": w.events["own"], "other-event": w.events["other"]}[m.name]
	owner := ""
	if event != uuid.Nil {
		owner = `,"OwnerEventID":"` + event.String() + `"`
	}
	one := func(body string) []variant { return []variant{{body: body}} }
	switch method + " " + strings.TrimPrefix(route, "/api/exercises") {
	case "GET /deploys":
		return []variant{{body: "{}"}, {label: " of one module", body: "{}", query: "?exerciseID=" + id}}
	case "POST /:id/grants":
		return one(`{"SubjectType":"user","SubjectID":"` + w.other.String() + `","Role":"` + rights.RoleModuleReads + `"}`)
	case "PATCH /:id/grants/:grantID":
		return one(`{"Role":"` + rights.RoleModuleEditor + `"}`)
	case "PUT /:id/owner":
		return one(`{"UserID":"` + w.other.String() + `"}`)
	case "POST ":
		return one(`{"Name":"new module"` + owner + `}`)
	case "PATCH /:id":
		return one(`{"Name":"renamed","Description":""}`)
	case "POST /export":
		return []variant{{body: `{"IDs":["` + id + `"]}`}, {label: " with secrets", body: `{"IDs":["` + id + `"],"IncludeSecrets":true,"Password":"long-enough-password"}`},
			{label: " with images", body: `{"IDs":["` + id + `"],"IncludeImages":true}`}}
	case "POST /bulk/archive", "POST /bulk/unarchive":
		return []variant{{label: " of every module", body: `{"IDs":["` + w.modules[0].id.String() + `","` + w.modules[1].id.String() + `","` +
			w.modules[2].id.String() + `","` + w.modules[3].id.String() + `"]}`}}
	case "POST /import":
		var form bytes.Buffer
		parts := multipart.NewWriter(&form)
		w.must(parts.SetBoundary("catalog-access"))
		archive, err := parts.CreateFormFile("archive", "tasks.zip")
		w.must(err)
		_, err = archive.Write(w.example)
		w.must(err)
		if event != uuid.Nil {
			w.must(parts.WriteField("OwnerEventID", event.String()))
		}
		w.must(parts.Close())
		return []variant{{body: form.String(), contentType: parts.FormDataContentType()}}
	case "POST /import/uploaded":
		return one(`{"FileID":"{{stored}}"` + owner + `}`)
	case "POST /import/preview", "POST /import/upload":
		return one(`{"UploadID":"{{archive}}"` + owner + `}`)
	case "PUT /preferences/catalog-columns":
		return one(`{"Columns":[]}`)
	case "POST /uploads":
		return one(`{"Name":"f","ContentType":"text/plain","Size":1}`)
	case "POST /:id/duplicate":
		return one(`{"Name":"copy"}`)
	case "POST /:id/elevation":
		return one(`{"Reason":"needs more"}`)
	case "POST /:id/files/lookup":
		return one(`{"SHA256":"` + strings.Repeat("0", 64) + `"}`)
	case "PUT /:id/draft":
		return one(`{"Variants":[]}`)
	}
	return one("{}")
}

func (w *catalogWorld) routes(t *testing.T, out *strings.Builder) {
	t.Helper()
	routes := w.router.Routes()
	slices.SortFunc(routes, func(a, b gin.RouteInfo) int { return strings.Compare(a.Path+" "+a.Method, b.Path+" "+b.Method) })
	for _, r := range routes {
		if !strings.HasPrefix(r.Path, "/api/exercises") {
			continue // the other routes of the handlers mounted here
		}
		for _, build := range w.variants(r.Method, r.Path) {
			name := "route " + r.Method + " " + strings.TrimPrefix(r.Path, "/api") + build(w.callers[0]).label
			ask := func(router *gin.Engine) func(catalogCaller) string {
				return func(c catalogCaller) string {
					v := build(c)
					return w.answer(router, c, r.Method, v.path, v.body, v.contentType)
				}
			}
			plain := map[string]string{}
			w.line(out, name, func(c catalogCaller) string {
				plain[c.name] = ask(w.router)(c)
				return plain[c.name]
			})
			// The same request where a fresh confirmation is asked: written only where that changes an answer.
			var changed strings.Builder
			w.line(&changed, "unconfirmed "+name, func(c catalogCaller) string {
				if v := ask(w.confirming)(c); v != plain[c.name] {
					return "now " + v
				}
				return ""
			})
			if strings.Contains(changed.String(), "|") {
				out.WriteString(changed.String())
			}
		}
	}
}

// direct records the operations that no route of the catalog reaches: the assistant calls them for a person.
func (w *catalogWorld) direct(t *testing.T, out *strings.Builder) {
	t.Helper()
	for _, m := range w.modules {
		w.line(out, "assistant export-for-edit ["+m.name+"]", func(c catalogCaller) string {
			if c.event != uuid.Nil {
				return ""
			}
			ctx, actor := w.request(c)
			_, err := w.uc.ExportTaskVersionForEdit(ctx, actor, m.id, m.version)
			if err == nil {
				return "ok"
			}
			switch {
			case errors.Is(err, exerciseModel.ErrExerciseForbidden.Err()):
				return ""
			case errors.Is(err, exerciseModel.ErrExerciseNotFound.Err()):
				return "not-found"
			case errors.Is(err, exerciseModel.ErrExerciseArchived.Err()):
				return "archived"
			}
			return "error"
		})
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
		without[other.id] = without[other.id] || other.noFactor
	}
	checker := rights.NewChecker(rightsRepo.New(w.q), factorsOfWorld{without: without}, nil)
	return rights.WithChecker(context.Background(), checker), exerciseUseCase.Actor{UserID: c.id}
}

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
		if c.event != uuid.Nil {
			continue
		}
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
