package event_test

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	postgresMocks "github.com/cybericebox/platform/backend/internal/delivery/repository/postgres/mocks"
	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	mediaModel "github.com/cybericebox/platform/backend/internal/model/media"
	preview "github.com/cybericebox/platform/backend/internal/model/participantPreview"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	event "github.com/cybericebox/platform/backend/internal/useCase/event"
	"github.com/cybericebox/platform/backend/pkg/labaccess"
	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"go.uber.org/mock/gomock"
)

type previewLabsFake struct {
	starts, ends int
	allocated    bool
	expiry       time.Time
	startErr     error
	deploy       uuid.UUID
	destroyErr   error
	vpnConfig    string
	// endedOnce: the next listing shows the lab's lease as already over (the lab is gone), then back to expiry.
	endedOnce bool
}

func (f *previewLabsFake) DeployEventPreviewVariantTest(context.Context, uuid.UUID, uuid.UUID, uuid.UUID, uuid.UUID, time.Duration) (exerciseModel.DeployHandle, error) {
	f.starts++
	return exerciseModel.DeployHandle{Group: f.deploy.String()}, f.startErr
}
func (f *previewLabsFake) PreviewDeployStatus(context.Context, uuid.UUID, uuid.UUID) (exerciseModel.LabDeployStatus, error) {
	return exerciseModel.LabDeployStatus{Phase: "Ready", Ready: true, VPNConfig: f.vpnConfig}, nil
}
func (f *previewLabsFake) CheckTestFlag(context.Context, uuid.UUID, uuid.UUID, uuid.UUID, string) (bool, error) {
	return true, nil
}
func (f *previewLabsFake) OpenTestDeployLink(context.Context, uuid.UUID, uuid.UUID, string, int32) (labaccess.Link, error) {
	return labaccess.Link{}, nil
}
func (f *previewLabsFake) OpenTestDeployScreenLink(context.Context, uuid.UUID, uuid.UUID, string) (labaccess.Link, error) {
	return labaccess.Link{}, nil
}
func (f *previewLabsFake) DestroyDeployTest(context.Context, uuid.UUID, uuid.UUID) error {
	f.ends++
	return f.destroyErr
}

type previewFixture struct {
	q                                                                    *postgresMocks.MockQuerier
	uc                                                                   *event.EventUseCase
	labs                                                                 *previewLabsFake
	event, user, version, exercise, variant, selection, task, hint, file uuid.UUID
	selections                                                           []byte
	infrastructureAllowed                                                bool
	variants                                                             []byte
	narrative                                                            []byte
	row                                                                  *postgres.EventPreviewRun
	defaults                                                             []byte
}

func newPreviewFixture(t *testing.T, dynamic bool) *previewFixture {
	t.Helper()
	return newPreviewFixtureWith(t, dynamic, exerciseModel.FlagCheck("ICE{secret}"))
}

func newPreviewFixtureWith(t *testing.T, dynamic bool, check exerciseModel.Check) *previewFixture {
	t.Helper()
	q := postgresMocks.NewMockQuerier(gomock.NewController(t))
	allowJournal(q)
	f := &previewFixture{q: q, labs: &previewLabsFake{deploy: uuid.Must(uuid.NewV7()), allocated: true}}
	ids := []*uuid.UUID{&f.event, &f.user, &f.version, &f.exercise, &f.variant, &f.task, &f.hint, &f.file}
	for _, id := range ids {
		*id = uuid.Must(uuid.NewV7())
	}
	f.selection = uuid.NewV5(uuid.NamespaceURL, "cybericebox:participant-preview:"+f.version.String()+":"+f.variant.String())
	topo := exerciseModel.Topology{}
	if dynamic {
		topo.Devices = []exerciseModel.Device{{Name: "target"}}
	}
	f.variants, _ = json.Marshal(
		[]exerciseModel.Variant{
			{
				ID: f.variant,
				Tasks: []exerciseModel.Task{
					{
						ID:          f.task,
						Name:        "Task",
						Description: json.RawMessage(`{"root":{"children":[]}}`),
						Check:       check,
						Hints: []exerciseModel.Hint{
							{ID: f.hint, Text: "hidden-hint", Level: exerciseModel.HintLevelSteps},
						},
						Attachments: []exerciseModel.AttachmentRef{
							{FileID: f.file, Name: "readme"},
						},
					},
				},
				Topology: topo,
			},
		},
	)
	now := time.Now()
	f.selections, _ = json.Marshal([]preview.Selection{{ID: f.selection, ExerciseVersionID: f.version, VariantID: f.variant}})
	f.infrastructureAllowed = true
	f.defaults = []byte(`{"GroupName":"Preview","Selections":[]}`)
	q.EXPECT().GetPlatformSettingByKey(gomock.Any(), preview.SettingKey).DoAndReturn(func(context.Context, string) (postgres.AppSetting, error) {
		return postgres.AppSetting{Value: f.defaults}, nil
	}).AnyTimes()
	q.EXPECT().GetEventManager(gomock.Any(), postgres.GetEventManagerParams{EventID: f.event, UserID: f.user}).Return(postgres.GetEventManagerRow{EventID: f.event, UserID: f.user, Role: 0}, nil).AnyTimes()
	q.EXPECT().GetEventPreviewSettings(gomock.Any(), f.event).DoAndReturn(func(context.Context, uuid.UUID) ([]byte, error) {
		return f.selections, nil
	}).AnyTimes()
	q.EXPECT().GetExerciseVersionByID(gomock.Any(), f.version).DoAndReturn(func(context.Context, uuid.UUID) (postgres.ExerciseVersion, error) {
		return postgres.ExerciseVersion{ID: f.version, ExerciseID: f.exercise, Status: "published", PublishedAt: pgtype.Timestamptz{Time: now, Valid: true}, Variants: f.variants, Narrative: f.narrative}, nil
	}).AnyTimes()
	q.EXPECT().GetExerciseByID(gomock.Any(), f.exercise).Return(postgres.Exercise{ID: f.exercise, Name: "Catalog"}, nil).AnyTimes()
	q.EXPECT().EventPinsExerciseVersion(gomock.Any(), gomock.Any()).Return(false, nil).AnyTimes()
	q.EXPECT().IsExerciseUsableBy(gomock.Any(), gomock.Any()).Return(true, nil).AnyTimes()
	q.EXPECT().GetEventByID(gomock.Any(), f.event).DoAndReturn(func(context.Context, uuid.UUID) (postgres.Event, error) {
		return postgres.Event{ID: f.event, InfrastructureAllowed: f.infrastructureAllowed}, nil
	}).AnyTimes()
	q.EXPECT().ListFileSizes(gomock.Any(), gomock.Any()).DoAndReturn(func(_ context.Context, ids []uuid.UUID) ([]postgres.ListFileSizesRow, error) {
		rows := make([]postgres.ListFileSizesRow, len(ids))
		for i, id := range ids {
			rows[i] = postgres.ListFileSizesRow{ID: id, SizeBytes: 7}
		}
		return rows, nil
	}).AnyTimes()
	q.EXPECT().LockEventPreviewOwner(gomock.Any(), f.event.String()+":"+f.user.String()).Return(nil).AnyTimes()
	q.EXPECT().GetEventPreviewRun(gomock.Any(), postgres.GetEventPreviewRunParams{EventID: f.event, UserID: f.user, SelectionID: f.selection}).DoAndReturn(func(context.Context, postgres.GetEventPreviewRunParams) (postgres.EventPreviewRun, error) {
		if f.row == nil {
			return postgres.EventPreviewRun{}, pgx.ErrNoRows
		}
		return *f.row, nil
	}).AnyTimes()
	q.EXPECT().UpsertEventPreviewRun(gomock.Any(), gomock.Any()).DoAndReturn(func(_ context.Context, p postgres.UpsertEventPreviewRunParams) error {
		f.row = &postgres.EventPreviewRun{ID: p.ID, EventID: p.EventID, UserID: p.UserID, SelectionID: p.SelectionID, DeployID: p.DeployID, State: p.State, CreatedAt: p.CreatedAt, ExpiresAt: p.ExpiresAt}
		return nil
	}).AnyTimes()
	f.uc = event.NewEventUseCase(event.Dependencies{Repo: q, UoW: testUnitOfWorker{repo: q, unit: &testUoW{}}, PreviewLabs: f.labs})
	return f
}
func TestPreviewStaticNeverDeploysAndOwnProgress(t *testing.T) {
	f := newPreviewFixture(t, false)
	ctx := f.ctx()
	result, err := f.uc.SubmitPreviewFlag(ctx, f.event, f.user, f.selection, f.task, "wrong", eventChallengeModel.Choice{})
	if err != nil || result.Correct {
		t.Fatalf("wrong: %+v %v", result, err)
	}
	result, err = f.uc.SubmitPreviewFlag(ctx, f.event, f.user, f.selection, f.task, "ICE{secret}", eventChallengeModel.Choice{})
	if err != nil || !result.Correct || !result.FirstSolve {
		t.Fatalf("correct: %+v %v", result, err)
	}
	result, err = f.uc.SubmitPreviewFlag(ctx, f.event, f.user, f.selection, f.task, "ICE{secret}", eventChallengeModel.Choice{})
	if err != nil || result.FirstSolve {
		t.Fatal("duplicate solve")
	}
	board, err := f.uc.PreviewBoard(ctx, f.event, f.user)
	if err != nil {
		t.Fatal(err)
	}
	b := board.Challenges[0]
	if b.PreviewAttempts != 3 || b.PreviewCorrectAttempts != 2 || b.SolvedAt == nil {
		t.Fatalf("progress %+v", b)
	}
	if f.labs.starts != 0 {
		t.Fatal("static consumed lab")
	}
	data, _ := json.Marshal(board)
	if strings.Contains(string(data), "ICE{secret}") || strings.Contains(string(data), "hidden-hint") {
		t.Fatal("secret projection")
	}
	hint, err := f.uc.UnlockPreviewHint(ctx, f.event, f.user, f.selection, f.task, f.hint)
	if err != nil || hint.Content == nil || *hint.Content != "hidden-hint" {
		t.Fatalf("hint %+v %v", hint, err)
	}
	solves, err := f.uc.PreviewSolves(ctx, f.event, f.user, f.selection, f.task)
	if err != nil || solves.Total != 1 || !solves.Items[0].Own {
		t.Fatalf("solves %+v %v", solves, err)
	}
}
func TestPreviewDynamicStartIsIdempotentAndQuotaErrorsPropagate(t *testing.T) {
	for _, refuse := range []bool{false, true} {
		t.Run(map[bool]string{false: "idempotent", true: "quota"}[refuse], func(t *testing.T) {
			f := newPreviewFixture(t, true)
			ctx := f.ctx()
			quota := errors.New("quota refused")
			if refuse {
				f.labs.startErr = quota
				f.allowClaimRelease()
			}
			first, err := f.uc.StartPreviewRun(ctx, f.event, f.user, f.selection, 0)
			if refuse {
				if !errors.Is(err, quota) || f.row != nil {
					t.Fatalf("quota %v", err)
				}
				return
			}
			second, err := f.uc.StartPreviewRun(ctx, f.event, f.user, f.selection, 0)
			if err != nil || first.ID != second.ID || f.labs.starts != 1 {
				t.Fatalf("duplicate %+v %+v %v", first, second, err)
			}
		})
	}
}
func TestPreviewDynamicSubmitRequiresExplicitStart(t *testing.T) {
	f := newPreviewFixture(t, true)
	_, err := f.uc.SubmitPreviewFlag(f.ctx(), f.event, f.user, f.selection, f.task, "ICE{secret}", eventChallengeModel.Choice{})
	if err == nil || f.labs.starts != 0 {
		t.Fatal("implicit dynamic deployment")
	}
}
func TestPreviewRejectsUnselectedTaskHintAndFile(t *testing.T) {
	f := newPreviewFixture(t, false)
	ctx := f.ctx()
	other := uuid.Must(uuid.NewV7())
	if _, err := f.uc.StartPreviewRun(ctx, f.event, f.user, other, 0); err == nil {
		t.Fatal("unknown selection accepted")
	}
	if _, err := f.uc.SubmitPreviewFlag(ctx, f.event, f.user, f.selection, other, "ICE{secret}", eventChallengeModel.Choice{}); err == nil {
		t.Fatal("foreign task accepted")
	}
	if _, err := f.uc.UnlockPreviewHint(ctx, f.event, f.user, f.selection, f.task, other); err == nil {
		t.Fatal("foreign hint accepted")
	}
	if _, _, err := f.uc.StreamPreviewFile(ctx, f.event, f.user, f.selection, f.task, other); err == nil {
		t.Fatal("foreign file accepted")
	}
}

// The preview shows the pictures and films of a theory task inside the page, as the participant's board does.
func TestPreviewShowsTheoryMedia(t *testing.T) {
	f := newPreviewFixture(t, false)
	ctx := f.ctx()
	image, film, poster, subtitles, file := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	f.variants, _ = json.Marshal([]exerciseModel.Variant{{ID: f.variant, Tasks: []exerciseModel.Task{{ID: f.task, Name: "Theory", Kind: exerciseModel.TaskKindTheory, Content: []exerciseModel.ContentBlock{
		{Type: exerciseModel.ContentImage, FileID: image},
		{Type: exerciseModel.ContentVideo, FileID: film, Poster: &exerciseModel.AttachmentRef{FileID: poster, Name: "p.png"}, Subtitles: &exerciseModel.AttachmentRef{FileID: subtitles, Name: "s.vtt"}},
		{Type: exerciseModel.ContentFile, FileID: file, Name: "a.pcap"},
	}}}}})
	uc := event.NewEventUseCase(event.Dependencies{Repo: f.q, UoW: testUnitOfWorker{repo: f.q, unit: &testUoW{}}, PreviewLabs: f.labs, BrandMedia: seekMedia{}})
	open := func(fileID uuid.UUID) bool {
		t.Helper()
		content, _, err := uc.StreamPreviewFile(ctx, f.event, f.user, f.selection, f.task, fileID)
		if err != nil {
			t.Fatalf("%v: %v", fileID, err)
		}
		_, shown := content.(mediaModel.Shown)
		return shown
	}
	for _, id := range []uuid.UUID{image, film, poster, subtitles} {
		if !open(id) {
			t.Fatal("theory media not shown inside the page")
		}
	}
	if open(file) {
		t.Fatal("a file block is a download")
	}
	if _, _, err := uc.StreamPreviewFile(ctx, f.event, f.user, f.selection, f.task, uuid.Must(uuid.NewV7())); err == nil {
		t.Fatal("foreign file accepted")
	}
}

// The preview lists the sizes of the files a task offers, as the participant's board does.
func TestPreviewBoardListsFileSizes(t *testing.T) {
	f := newPreviewFixture(t, false)
	attached, block := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	f.variants, _ = json.Marshal([]exerciseModel.Variant{{ID: f.variant, Tasks: []exerciseModel.Task{{ID: f.task, Name: "Theory", Kind: exerciseModel.TaskKindTheory,
		Attachments: []exerciseModel.AttachmentRef{{FileID: attached, Name: "readme"}},
		Content:     []exerciseModel.ContentBlock{{Type: exerciseModel.ContentFile, FileID: block, Name: "a.pcap"}},
	}}}})
	board, err := f.uc.PreviewBoard(f.ctx(), f.event, f.user)
	if err != nil {
		t.Fatal(err)
	}
	got := board.Challenges[0]
	want := []event.ChallengeFileView{{FileID: block, Name: "a.pcap", Size: 7}}
	if !slices.Equal(got.ContentFiles, want) || len(got.Files) != 1 || got.Files[0].Size != 7 {
		t.Fatalf("files %+v content %+v", got.Files, got.ContentFiles)
	}
}
func TestPreviewForbidsViewerAndOtherEvent(t *testing.T) {
	q := postgresMocks.NewMockQuerier(gomock.NewController(t))
	allowJournal(q)
	uc := event.NewEventUseCase(event.Dependencies{Repo: q})
	eventID, user := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	if _, err := uc.PreviewBoard(context.Background(), eventID, user); err == nil {
		t.Fatal("viewer accepted")
	}
	other := uuid.Must(uuid.NewV7())
	if _, err := uc.StartPreviewRun(context.Background(), other, user, uuid.Must(uuid.NewV7()), 0); err == nil {
		t.Fatal("other event accepted")
	}
}
func TestPreviewExpiredDynamicRunRejectedOnStatus(t *testing.T) {
	f := newPreviewFixture(t, true)
	_, err := f.uc.StartPreviewRun(f.ctx(), f.event, f.user, f.selection, 0)
	if err != nil {
		t.Fatal(err)
	}
	f.row.ExpiresAt = time.Now().Add(-time.Second)
	if _, err = f.uc.PreviewLabStatus(f.ctx(), f.event, f.user, f.selection); err == nil {
		t.Fatal("expired status accepted")
	}
}
func TestPreviewGlobalRejectsEventAndUnpublishedVersions(t *testing.T) {
	for _, tc := range []struct {
		name, status  string
		scope, access int16
	}{{"event", "published", 1, 0}, {"draft", "draft", 0, 3}} {
		t.Run(tc.name, func(t *testing.T) {
			q := postgresMocks.NewMockQuerier(gomock.NewController(t))
			allowJournal(q)
			uc := event.NewEventUseCase(event.Dependencies{Repo: q})
			version, exercise, variant := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
			data, _ := json.Marshal([]exerciseModel.Variant{{ID: variant}})
			q.EXPECT().GetExerciseVersionByID(gomock.Any(), version).Return(postgres.ExerciseVersion{ID: version, ExerciseID: exercise, Status: tc.status, PublishedAt: pgtype.Timestamptz{Time: time.Now(), Valid: true}, Variants: data}, nil)
			q.EXPECT().GetExerciseByID(gomock.Any(), exercise).Return(postgres.Exercise{ID: exercise, Scope: tc.scope, AccessLevel: tc.access}, nil)
			if _, err := uc.PutPreviewDefaults(context.Background(), event.PreviewSettingsInput{Selections: []event.PreviewSelection{{ExerciseVersionID: version, VariantID: variant}}}); err == nil {
				t.Fatal("unsafe default accepted")
			}
		})
	}
}
func TestPreviewInheritanceAndExplicitEmptyDiffer(t *testing.T) {
	q := postgresMocks.NewMockQuerier(gomock.NewController(t))
	allowJournal(q)
	uc := event.NewEventUseCase(event.Dependencies{Repo: q})
	eventID, user := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	ctx := withAnyStaff(context.Background(), eventID)
	q.EXPECT().GetEventManager(gomock.Any(), gomock.Any()).Return(postgres.GetEventManagerRow{Role: 0}, nil).AnyTimes()
	q.EXPECT().GetEventPreviewSettings(gomock.Any(), eventID).Return(nil, pgx.ErrNoRows)
	q.EXPECT().GetPlatformSettingByKey(gomock.Any(), preview.SettingKey).Return(postgres.AppSetting{}, pgx.ErrNoRows).AnyTimes()
	inherited, err := uc.GetPreviewSettings(ctx, eventID, user)
	if err != nil || !inherited.Inherit {
		t.Fatalf("inherit %+v %v", inherited, err)
	}
	q.EXPECT().GetEventPreviewSettings(gomock.Any(), eventID).Return([]byte(`[]`), nil)
	empty, err := uc.GetPreviewSettings(ctx, eventID, user)
	if err != nil || empty.Inherit || len(empty.EffectiveSelections) != 0 {
		t.Fatalf("empty %+v %v", empty, err)
	}
}

func (f *previewLabsFake) CanStartEventPreview(context.Context, uuid.UUID, uuid.UUID, uuid.UUID) (bool, error) {
	return f.startErr == nil, nil
}

type previewFailSave struct{}

func (previewFailSave) Save() error    { return errors.New("commit failed") }
func (previewFailSave) Restore() error { return nil }

// previewFailWorker fails the commit of one unit of work: failAt counts from one.
type previewFailWorker struct {
	repo           event.IRepository
	opened, failAt *int
}

func (w previewFailWorker) UnitOfWork(ctx context.Context) (context.Context, event.IRepository, postgres.UoW, error) {
	*w.opened++
	if *w.opened == *w.failAt {
		return ctx, w.repo, previewFailSave{}, nil
	}
	return ctx, w.repo, &testUoW{}, nil
}

// allowClaimRelease lets a failed start drop the row that held its place.
func (f *previewFixture) allowClaimRelease() {
	f.q.EXPECT().DeleteEventPreviewRun(gomock.Any(), postgres.DeleteEventPreviewRunParams{EventID: f.event, UserID: f.user, SelectionID: f.selection}).DoAndReturn(func(context.Context, postgres.DeleteEventPreviewRunParams) error {
		f.row = nil
		return nil
	})
}

// The second unit of work writes the deployed laboratory down: when that fails, the laboratory is removed again.
func TestPreviewRollbackCleansCreatedLaboratory(t *testing.T) {
	f := newPreviewFixture(t, true)
	f.allowClaimRelease()
	opened, failAt := 0, 2
	f.uc = event.NewEventUseCase(event.Dependencies{Repo: f.q, UoW: previewFailWorker{repo: f.q, opened: &opened, failAt: &failAt}, PreviewLabs: f.labs})
	if _, err := f.uc.StartPreviewRun(f.ctx(), f.event, f.user, f.selection, 0); err == nil {
		t.Fatal("commit failure hidden")
	}
	if f.labs.starts != 1 || f.labs.ends != 1 {
		t.Fatalf("untracked deploy: starts=%d ends=%d", f.labs.starts, f.labs.ends)
	}
}
func TestPreviewResetCleansRemovedSelectionsAndOnlyOwnedRows(t *testing.T) {
	f := newPreviewFixture(t, true)
	ctx := f.ctx()
	if _, err := f.uc.StartPreviewRun(ctx, f.event, f.user, f.selection, 0); err != nil {
		t.Fatal(err)
	}
	removed := uuid.Must(uuid.NewV7())
	f.row.SelectionID = removed
	f.q.EXPECT().GetEventPreviewRun(gomock.Any(), postgres.GetEventPreviewRunParams{EventID: f.event, UserID: f.user, SelectionID: removed}).DoAndReturn(func(context.Context, postgres.GetEventPreviewRunParams) (postgres.EventPreviewRun, error) {
		return *f.row, nil
	}).AnyTimes()
	f.q.EXPECT().ListEventPreviewRuns(gomock.Any(), postgres.ListEventPreviewRunsParams{EventID: f.event, UserID: f.user}).Return([]postgres.EventPreviewRun{*f.row}, nil)
	f.q.EXPECT().DeleteEventPreviewRun(gomock.Any(), postgres.DeleteEventPreviewRunParams{EventID: f.event, UserID: f.user, SelectionID: removed}).Return(nil)
	if err := f.uc.EndPreviewRuns(ctx, f.event, f.user); err != nil {
		t.Fatal(err)
	}
	if f.labs.ends != 1 {
		t.Fatal("removed selection laboratory not cleaned")
	}
}
func TestPreviewStaticVariantSurvivesDynamicSiblingAndDisabledEventInfrastructure(t *testing.T) {
	f := newPreviewFixture(t, false)
	var variants []exerciseModel.Variant
	_ = json.Unmarshal(f.variants, &variants)
	variants = append([]exerciseModel.Variant{{ID: uuid.Must(uuid.NewV7()), Topology: exerciseModel.Topology{Devices: []exerciseModel.Device{{Name: "dynamic"}}}}}, variants...)
	f.variants, _ = json.Marshal(variants)
	f.infrastructureAllowed = false
	result, err := f.uc.SubmitPreviewFlag(f.ctx(), f.event, f.user, f.selection, f.task, "ICE{secret}", eventChallengeModel.Choice{})
	if err != nil || !result.Correct || f.labs.starts != 0 {
		t.Fatalf("static blocked %+v %v", result, err)
	}
}

func (f *previewLabsFake) EventPreviewAllocated(context.Context, uuid.UUID) (bool, error) {
	return f.allocated, nil
}

// A dynamic preview takes the starting staff member's test lease: the event's own reservation is never needed.
func TestPreviewWithoutEventReservationKeepsDynamicAndStatic(t *testing.T) {
	for _, dynamic := range []bool{false, true} {
		t.Run(map[bool]string{true: "dynamic", false: "static"}[dynamic], func(t *testing.T) {
			f := newPreviewFixture(t, dynamic)
			f.labs.allocated = false
			board, err := f.uc.PreviewBoard(f.ctx(), f.event, f.user)
			if err != nil {
				t.Fatal(err)
			}
			if len(board.Challenges) != 1 {
				t.Fatalf("challenges %d want 1", len(board.Challenges))
			}
			if !dynamic && !board.Challenges[0].PreviewCanStart {
				t.Fatal("static blocked by missing allocation")
			}
		})
	}
}

func (f *previewLabsFake) ListTestDeploys(context.Context, uuid.UUID, uuid.UUID) ([]exerciseModel.TestDeploy, error) {
	if f.endedOnce {
		f.endedOnce = false
		return nil, nil
	}
	expires := f.expiry
	if expires.IsZero() {
		expires = time.Now().Add(time.Hour)
	}
	return []exerciseModel.TestDeploy{{ID: f.deploy, ExpiresAt: expires}}, nil
}
func TestPreviewRunExpiryMatchesEarlierLaboratoryReservationEnd(t *testing.T) {
	f := newPreviewFixture(t, true)
	f.labs.expiry = time.Now().Add(20 * time.Minute)
	run, err := f.uc.StartPreviewRun(f.ctx(), f.event, f.user, f.selection, 0)
	if err != nil || !run.ExpiresAt.Equal(f.labs.expiry) {
		t.Fatalf("lease %+v %v", run, err)
	}
}
func TestPreviewRemovingSelectionBlocksOperationsButAllowsCleanup(t *testing.T) {
	f := newPreviewFixture(t, true)
	ctx := f.ctx()
	if _, err := f.uc.StartPreviewRun(ctx, f.event, f.user, f.selection, 0); err != nil {
		t.Fatal(err)
	}
	f.selections = []byte(`[]`)
	if _, err := f.uc.PreviewLabStatus(ctx, f.event, f.user, f.selection); err == nil {
		t.Fatal("removed lab accessible")
	}
	if _, err := f.uc.SubmitPreviewFlag(ctx, f.event, f.user, f.selection, f.task, "ICE{secret}", eventChallengeModel.Choice{}); err == nil {
		t.Fatal("removed flag accepted")
	}
	if _, err := f.uc.UnlockPreviewHint(ctx, f.event, f.user, f.selection, f.task, f.hint); err == nil {
		t.Fatal("removed hint accepted")
	}
	if _, _, err := f.uc.StreamPreviewFile(ctx, f.event, f.user, f.selection, f.task, f.file); err == nil {
		t.Fatal("removed file accessible")
	}
	if _, err := f.uc.PreviewProxyLink(ctx, f.event, f.user, f.selection, "target", 80); err == nil {
		t.Fatal("removed proxy accessible")
	}
	f.q.EXPECT().DeleteEventPreviewRun(gomock.Any(), postgres.DeleteEventPreviewRunParams{EventID: f.event, UserID: f.user, SelectionID: f.selection}).Return(nil)
	if err := f.uc.EndPreviewRun(ctx, f.event, f.user, f.selection); err != nil || f.labs.ends != 1 {
		t.Fatalf("removed cleanup %v", err)
	}
}
func TestPreviewOtherManagerCannotAccessOwnersRun(t *testing.T) {
	f := newPreviewFixture(t, true)
	ctx := f.ctx()
	if _, err := f.uc.StartPreviewRun(ctx, f.event, f.user, f.selection, 0); err != nil {
		t.Fatal(err)
	}
	other := uuid.Must(uuid.NewV7())
	f.q.EXPECT().GetEventPreviewRun(gomock.Any(), postgres.GetEventPreviewRunParams{EventID: f.event, UserID: other, SelectionID: f.selection}).Return(postgres.EventPreviewRun{}, pgx.ErrNoRows)
	if _, err := f.uc.PreviewLabStatus(ctx, f.event, other, f.selection); err == nil {
		t.Fatal("other manager borrowed run")
	}
}
func TestPreviewDisabledInfrastructureRefusesDynamicStartBeforeDeployment(t *testing.T) {
	f := newPreviewFixture(t, true)
	f.infrastructureAllowed = false
	if _, err := f.uc.StartPreviewRun(f.ctx(), f.event, f.user, f.selection, 0); err == nil || f.labs.starts != 0 {
		t.Fatalf("disabled dynamic start %v", err)
	}
}
func TestPreviewLegacyDefaultsArrayStillInherits(t *testing.T) {
	q := postgresMocks.NewMockQuerier(gomock.NewController(t))
	allowJournal(q)
	uc := event.NewEventUseCase(event.Dependencies{Repo: q})
	q.EXPECT().GetPlatformSettingByKey(gomock.Any(), preview.SettingKey).Return(postgres.AppSetting{Value: []byte(`[]`)}, nil)
	result, err := uc.GetPreviewDefaults(context.Background())
	if err != nil || len(result.EffectiveSelections) != 0 {
		t.Fatalf("legacy %+v %v", result, err)
	}
}

func TestPreviewExpiredEngineLeaseDoesNotBlockRestartOrReset(t *testing.T) {
	for _, reset := range []bool{false, true} {
		t.Run(map[bool]string{true: "reset", false: "restart"}[reset], func(t *testing.T) {
			f := newPreviewFixture(t, true)
			ctx := f.ctx()
			first, err := f.uc.StartPreviewRun(ctx, f.event, f.user, f.selection, 0)
			if err != nil {
				t.Fatal(err)
			}
			f.row.ExpiresAt = time.Now().Add(-time.Second)
			f.labs.destroyErr = exerciseModel.ErrTestDeployNotFound.Err()
			f.labs.endedOnce = true
			if reset {
				f.q.EXPECT().ListEventPreviewRuns(gomock.Any(), postgres.ListEventPreviewRunsParams{EventID: f.event, UserID: f.user}).Return([]postgres.EventPreviewRun{*f.row}, nil)
				f.q.EXPECT().DeleteEventPreviewRun(gomock.Any(), postgres.DeleteEventPreviewRunParams{EventID: f.event, UserID: f.user, SelectionID: f.selection}).Return(nil)
				if err = f.uc.EndPreviewRuns(ctx, f.event, f.user); err != nil {
					t.Fatalf("expired reset %v", err)
				}
			} else {
				second, err := f.uc.StartPreviewRun(ctx, f.event, f.user, f.selection, 0)
				if err != nil || second.ID == first.ID || f.labs.starts != 2 {
					t.Fatalf("expired restart %+v %v", second, err)
				}
			}
		})
	}
}

func TestPreviewSettingsExposePlatformDefaultsSeparatelyFromCurrentSelection(t *testing.T) {
	f := newPreviewFixture(t, false)
	version, exercise, variant := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	now := time.Now()
	f.defaults, _ = json.Marshal(preview.Defaults{Selections: []preview.Selection{{ExerciseVersionID: version, VariantID: variant}}})
	data, _ := json.Marshal([]exerciseModel.Variant{{ID: variant, Index: 7}})
	f.q.EXPECT().GetExerciseVersionByID(gomock.Any(), version).Return(postgres.ExerciseVersion{ID: version, ExerciseID: exercise, Status: "published", PublishedAt: pgtype.Timestamptz{Time: now, Valid: true}, Variants: data}, nil).AnyTimes()
	f.q.EXPECT().GetExerciseByID(gomock.Any(), exercise).Return(postgres.Exercise{ID: exercise, Name: "Default exercise"}, nil).AnyTimes()
	f.q.EXPECT().IsExerciseUsableBy(gomock.Any(), gomock.Any()).Return(false, nil).AnyTimes() // closed to the event, yet in the platform sample
	view, err := f.uc.GetPreviewSettings(f.ctx(), f.event, f.user)
	if err != nil || view.Inherit || len(view.EffectiveSelections) != 1 || view.EffectiveSelections[0].ExerciseVersionID != f.version || len(view.DefaultSelections) != 1 || view.DefaultSelections[0].ExerciseVersionID != version || view.DefaultSelections[0].VariantPosition != 0 || view.DefaultSelections[0].VariantIndex != 7 {
		t.Fatalf("restore preview %+v %v", view, err)
	}
}

// The keyset query returns rows strictly before the cursor, so the first page
// must start from the "after everything" sentinel, not the zero value.
func TestPreviewGlobalCatalogStartsFromSentinelCursor(t *testing.T) {
	q := postgresMocks.NewMockQuerier(gomock.NewController(t))
	allowJournal(q)
	uc := event.NewEventUseCase(event.Dependencies{Repo: q})
	version, exercise, variant := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	data, _ := json.Marshal([]exerciseModel.Variant{{ID: variant}})
	published := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	q.EXPECT().ListExercisesCursor(gomock.Any(), gomock.Any()).DoAndReturn(func(_ context.Context, p postgres.ListExercisesCursorParams) ([]postgres.ListExercisesCursorRow, error) {
		if p.Archived == "only" || !p.CursorCreatedAt.After(time.Date(9000, 1, 1, 0, 0, 0, 0, time.UTC)) || p.CursorID.String() != "ffffffff-ffff-ffff-ffff-ffffffffffff" {
			return nil, nil
		}
		return []postgres.ListExercisesCursorRow{{Exercise: postgres.Exercise{ID: exercise, Name: "Catalog", PublishedVersionID: uuid.NullUUID{UUID: version, Valid: true}}}}, nil
	}).AnyTimes()
	q.EXPECT().GetExerciseVersionByID(gomock.Any(), version).Return(postgres.ExerciseVersion{ID: version, ExerciseID: exercise, Status: "published", PublishedAt: pgtype.Timestamptz{Time: published, Valid: true}, Variants: data}, nil).AnyTimes()
	q.EXPECT().GetExerciseByID(gomock.Any(), exercise).Return(postgres.Exercise{ID: exercise, Name: "Catalog"}, nil).AnyTimes()
	items, err := uc.ListPreviewCatalog(context.Background(), uuid.Nil, uuid.Must(uuid.NewV7()), "")
	if err != nil || len(items) != 1 {
		t.Fatalf("catalog = %v, err = %v", items, err)
	}
}

// Every matching task is listed: eligible first, the rest with the reason they cannot be chosen.
func TestPreviewGlobalCatalogListsIneligibleWithReasons(t *testing.T) {
	q := postgresMocks.NewMockQuerier(gomock.NewController(t))
	allowJournal(q)
	uc := event.NewEventUseCase(event.Dependencies{Repo: q})
	id := func() uuid.UUID { return uuid.Must(uuid.NewV7()) }
	okEx, draftEx, restrictedEx, archivedEx, emptyEx := id(), id(), id(), id(), id()
	okVer, restrictedVer, emptyVer := id(), id(), id()
	variant := id()
	published := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	valid := func(v uuid.UUID) uuid.NullUUID { return uuid.NullUUID{UUID: v, Valid: true} }
	q.EXPECT().ListExercisesCursor(gomock.Any(), gomock.Any()).DoAndReturn(func(_ context.Context, p postgres.ListExercisesCursorParams) ([]postgres.ListExercisesCursorRow, error) {
		if p.ViewerID.Valid {
			t.Errorf("an exercises.read caller must not be scoped to a viewer")
		}
		if p.Archived == "only" {
			return []postgres.ListExercisesCursorRow{{Exercise: postgres.Exercise{ID: archivedEx, Name: "Archived", PublishedVersionID: valid(id())}}}, nil
		}
		return []postgres.ListExercisesCursorRow{
			{Exercise: postgres.Exercise{ID: draftEx, Name: "Draft"}},
			{Exercise: postgres.Exercise{ID: restrictedEx, Name: "Restricted", AccessLevel: 1, PublishedVersionID: valid(restrictedVer)}},
			{Exercise: postgres.Exercise{ID: emptyEx, Name: "Empty", PublishedVersionID: valid(emptyVer)}},
			{Exercise: postgres.Exercise{ID: okEx, Name: "Ok", PublishedVersionID: valid(okVer)}},
		}, nil
	}).AnyTimes()
	data, _ := json.Marshal([]exerciseModel.Variant{{ID: variant}})
	q.EXPECT().GetExerciseVersionByID(gomock.Any(), okVer).Return(postgres.ExerciseVersion{ID: okVer, ExerciseID: okEx, Status: "published", PublishedAt: pgtype.Timestamptz{Time: published, Valid: true}, Variants: data}, nil).AnyTimes()
	q.EXPECT().GetExerciseVersionByID(gomock.Any(), emptyVer).Return(postgres.ExerciseVersion{ID: emptyVer, ExerciseID: emptyEx, Status: "published", PublishedAt: pgtype.Timestamptz{Time: published, Valid: true}, Variants: []byte("[]")}, nil).AnyTimes()
	q.EXPECT().GetExerciseByID(gomock.Any(), okEx).Return(postgres.Exercise{ID: okEx, Name: "Ok"}, nil).AnyTimes()
	q.EXPECT().GetExerciseVersionByID(gomock.Any(), restrictedVer).Return(postgres.ExerciseVersion{ID: restrictedVer, ExerciseID: restrictedEx, Status: "published", PublishedAt: pgtype.Timestamptz{Time: published, Valid: true}, Variants: data}, nil).AnyTimes()
	q.EXPECT().GetExerciseByID(gomock.Any(), restrictedEx).Return(postgres.Exercise{ID: restrictedEx, Name: "Restricted", AccessLevel: 3}, nil).AnyTimes()
	admin := id()
	ctx := rights.WithChecker(context.Background(), rights.NewChecker(everything{}, rights.FactorsOff, nil))
	items, err := uc.ListPreviewCatalog(ctx, uuid.Nil, admin, "")
	if err != nil || len(items) != 5 {
		t.Fatalf("catalog = %v, err = %v", items, err)
	}
	want := []struct {
		name, reason string
		eligible     bool
	}{{"Ok", "", true}, {"Restricted", "", true}, {"Draft", event.PreviewReasonNotPublished, false}, {"Empty", event.PreviewReasonNoPreviewVariant, false}, {"Archived", event.PreviewReasonArchived, false}}
	got := map[string]event.PreviewCatalogItem{}
	for _, it := range items {
		got[it.Name] = it
	}
	for i, w := range want {
		it := got[w.name]
		if it.Eligible != w.eligible || it.Reason != w.reason || (i < 2 && len(it.Variants) != 1) {
			t.Fatalf("%s = %+v, want eligible=%v reason=%q", w.name, it, w.eligible, w.reason)
		}
	}
	if !items[1].Eligible || items[2].Eligible {
		t.Fatalf("eligible items must come first: %+v", items)
	}
}

// Event scope: a task whose infrastructure cannot start now stays listed with the no_capacity reason.
func TestPreviewEventCatalogMarksNoCapacity(t *testing.T) {
	f := newPreviewFixture(t, true)
	f.labs.startErr = errors.New("no capacity")
	f.q.EXPECT().ListEventCatalog(gomock.Any(), gomock.Any()).Return([]postgres.ListEventCatalogRow{{ID: f.exercise, Name: "Catalog", PublishedVersionID: f.version}}, nil)
	f.q.EXPECT().ListExercisesCursor(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
	items, err := f.uc.ListPreviewCatalog(f.ctx(), f.event, f.user, "")
	if err != nil || len(items) != 1 || items[0].Eligible || items[0].Reason != event.PreviewReasonNoCapacity {
		t.Fatalf("items = %+v, err = %v", items, err)
	}
	f.labs.startErr = nil
	f.q.EXPECT().ListEventCatalog(gomock.Any(), gomock.Any()).Return([]postgres.ListEventCatalogRow{{ID: f.exercise, Name: "Catalog", PublishedVersionID: f.version}}, nil)
	items, err = f.uc.ListPreviewCatalog(f.ctx(), f.event, f.user, "")
	if err != nil || len(items) != 1 || !items[0].Eligible || items[0].Reason != "" {
		t.Fatalf("items = %+v, err = %v", items, err)
	}
}

// An organizer without exercises.read only lists what they may read and never sees archived tasks.
func TestPreviewCatalogMutedListIsScopedToCaller(t *testing.T) {
	q := postgresMocks.NewMockQuerier(gomock.NewController(t))
	allowJournal(q)
	uc := event.NewEventUseCase(event.Dependencies{Repo: q})
	organizer := uuid.Must(uuid.NewV7())
	ctx := rbac.ContextWithCurrentUserSession(context.Background(), rbac.Claims{UserID: organizer, Role: rbac.RoleUser})
	calls := 0
	q.EXPECT().ListExercisesCursor(gomock.Any(), gomock.Any()).DoAndReturn(func(_ context.Context, p postgres.ListExercisesCursorParams) ([]postgres.ListExercisesCursorRow, error) {
		calls++
		if p.Archived == "only" {
			t.Errorf("archived tasks must not be listed for a caller without exercises.read")
		}
		if !p.ViewerID.Valid || p.ViewerID.UUID != organizer {
			t.Errorf("listing must be scoped to the caller, got %+v", p.ViewerID)
		}
		return nil, nil
	}).AnyTimes()
	items, err := uc.ListPreviewCatalog(ctx, uuid.Nil, organizer, "")
	if err != nil || len(items) != 0 || calls == 0 {
		t.Fatalf("items=%v err=%v calls=%d", items, err, calls)
	}
}

// A dynamic task stays on the settings page whatever the capacity; only an event without infrastructure
// greys it out (with the reason), and then the board never offers it.
func TestPreviewSettingsListUnavailableDynamicTaskWithReason(t *testing.T) {
	cases := []struct {
		name           string
		dynamic        bool
		infrastructure bool
		allocated      bool
		reason         string
		onBoard        bool
	}{
		{"dynamic without infrastructure", true, false, true, event.PreviewReasonNoInfrastructure, false},
		{"dynamic without an event reservation", true, true, false, "", true},
		{"dynamic with an event reservation", true, true, true, "", true},
		{"static without infrastructure or reservation", false, false, false, "", true},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			f := newPreviewFixture(t, c.dynamic)
			f.infrastructureAllowed, f.labs.allocated = c.infrastructure, c.allocated
			settings, err := f.uc.GetPreviewSettings(f.ctx(), f.event, f.user)
			if err != nil {
				t.Fatal(err)
			}
			if len(settings.EffectiveSelections) != 1 || settings.EffectiveSelections[0].Reason != c.reason || settings.EffectiveSelections[0].Name != "Catalog" {
				t.Fatalf("effective selections %+v, want one with reason %q", settings.EffectiveSelections, c.reason)
			}
			board, err := f.uc.PreviewBoard(f.ctx(), f.event, f.user)
			if err != nil {
				t.Fatal(err)
			}
			if (len(board.Challenges) > 0) != c.onBoard {
				t.Fatalf("on the board: %d challenges, want present=%v", len(board.Challenges), c.onBoard)
			}
		})
	}
}

// Saving keeps a listed task the event cannot run (no infrastructure), but a newly chosen one is refused.
func TestPreviewSaveKeepsListedUnavailableDynamicTaskButRefusesNewOne(t *testing.T) {
	f := newPreviewFixture(t, true)
	f.infrastructureAllowed = false
	f.q.EXPECT().UpsertEventPreviewSettings(gomock.Any(), gomock.Any()).DoAndReturn(func(_ context.Context, p postgres.UpsertEventPreviewSettingsParams) error {
		f.selections = p.Selections
		return nil
	}).AnyTimes()
	input := event.PreviewSettingsInput{Selections: []event.PreviewSelection{{ExerciseVersionID: f.version, VariantID: f.variant}}}
	view, err := f.uc.PutPreviewSettings(f.ctx(), f.event, f.user, input)
	if err != nil || len(view.EffectiveSelections) != 1 || view.EffectiveSelections[0].Reason != event.PreviewReasonNoInfrastructure {
		t.Fatalf("saving the listed task: %+v %v", view, err)
	}
	f.selections = []byte(`[]`)
	if _, err = f.uc.PutPreviewSettings(f.ctx(), f.event, f.user, input); !errors.Is(err, preview.ErrUnavailable.Err()) {
		t.Fatalf("a newly chosen task without capacity: %v", err)
	}
}

// The test lease counts only while the lab runs: when the engine moves its end later, the preview run follows
// and its lab is not taken down at the earlier end.
func TestPreviewRunFollowsTheTestLeaseMovedLater(t *testing.T) {
	f := newPreviewFixture(t, true)
	f.labs.expiry = time.Now().Add(10 * time.Minute)
	if _, err := f.uc.StartPreviewRun(f.ctx(), f.event, f.user, f.selection, 0); err != nil {
		t.Fatal(err)
	}
	f.row.ExpiresAt = time.Now().Add(-time.Second)
	f.labs.expiry = time.Now().Add(30 * time.Minute)
	board, err := f.uc.PreviewBoard(f.ctx(), f.event, f.user)
	if err != nil || len(board.Challenges) != 1 || board.Challenges[0].PreviewExpiresAt == nil || !board.Challenges[0].PreviewExpiresAt.Equal(f.labs.expiry) {
		t.Fatalf("board %+v %v", board, err)
	}
	if _, err = f.uc.SubmitPreviewFlag(f.ctx(), f.event, f.user, f.selection, f.task, "ICE{secret}", eventChallengeModel.Choice{}); err != nil || f.labs.ends != 0 {
		t.Fatalf("a running lab must not end at the row's earlier end: %v, ends %d", err, f.labs.ends)
	}
}

// From the cap error the user stops one of their own labs on purpose: the lab ends and the preview runs of this
// event that used it are dropped.
func TestStopOwnTestLabEndsItAndDropsItsPreviewRuns(t *testing.T) {
	f := newPreviewFixture(t, true)
	ctx := f.ctx()
	if _, err := f.uc.StartPreviewRun(ctx, f.event, f.user, f.selection, 0); err != nil {
		t.Fatal(err)
	}
	f.q.EXPECT().ListEventPreviewRuns(gomock.Any(), postgres.ListEventPreviewRunsParams{EventID: f.event, UserID: f.user}).Return([]postgres.EventPreviewRun{*f.row}, nil)
	f.q.EXPECT().DeleteEventPreviewRun(gomock.Any(), postgres.DeleteEventPreviewRunParams{EventID: f.event, UserID: f.user, SelectionID: f.selection}).Return(nil)
	if err := f.uc.StopOwnTestLab(ctx, f.event, f.user, f.labs.deploy); err != nil || f.labs.ends != 1 {
		t.Fatalf("stop %v, ends %d", err, f.labs.ends)
	}
}

func TestPreviewBoardCarriesTheStoryAndTheCoverOfTheBigTask(t *testing.T) {
	f := newPreviewFixture(t, false)
	cover := uuid.Must(uuid.NewV7())
	f.narrative = []byte(`{"cover":"` + cover.String() + `","story":{"root":{"children":[]}}}`)
	board, err := f.uc.PreviewBoard(f.ctx(), f.event, f.user)
	if err != nil || len(board.BigTasks) != 1 {
		t.Fatalf("board = %+v, %v", board.BigTasks, err)
	}
	big := board.BigTasks[0]
	want := "/api/events/" + f.event.String() + "/manage/participant-preview/selections/" + f.selection.String() + "/cover"
	if big.ID != f.selection || big.Name != "Catalog" || string(big.Story) != `{"root":{"children":[]}}` || big.CoverURL == nil || *big.CoverURL != want {
		t.Fatalf("big task = %+v, want the name, the story and the cover path %s", big, want)
	}
	f.narrative = nil
	board, err = f.uc.PreviewBoard(f.ctx(), f.event, f.user)
	if err != nil || len(board.BigTasks) != 1 || board.BigTasks[0].CoverURL != nil || len(board.BigTasks[0].Story) != 0 {
		t.Fatalf("a task without a narrative = %+v, %v", board.BigTasks, err)
	}
}

// ctx is a request of a person who holds the event of the fixture.
func (f *previewFixture) ctx() context.Context { return withAnyStaff(context.Background(), f.event) }
