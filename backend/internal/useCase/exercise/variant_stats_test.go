package exercise_test

import (
	"context"
	"encoding/json"
	"errors"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	"go.uber.org/mock/gomock"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	postgresMocks "github.com/cybericebox/platform/backend/internal/delivery/repository/postgres/mocks"
	"github.com/cybericebox/platform/backend/internal/model"
	exercise "github.com/cybericebox/platform/backend/internal/useCase/exercise"
	appErr "github.com/cybericebox/platform/backend/pkg/err"
)

var (
	statsExercise = uuid.FromStringOrNil("0199f100-0000-7000-8000-000000000001")
	statsOld      = uuid.FromStringOrNil("0199f100-0000-7000-8000-000000000002")
	statsNew      = uuid.FromStringOrNil("0199f100-0000-7000-8000-000000000003")
	statsUnused   = uuid.FromStringOrNil("0199f100-0000-7000-8000-000000000004")
	statsVar0     = uuid.FromStringOrNil("0199f100-0000-7000-8000-0000000000a0")
	statsVar1     = uuid.FromStringOrNil("0199f100-0000-7000-8000-0000000000a1")
	statsTask1    = uuid.FromStringOrNil("0199f100-0000-7000-8000-0000000000b1")
	statsTask2    = uuid.FromStringOrNil("0199f100-0000-7000-8000-0000000000b2")
	statsCreated  = time.Date(2026, 9, 1, 10, 0, 0, 0, time.UTC)
)

// statsVersionRow is a version row with two variants of two subtasks each.
func statsVersionRow(t *testing.T, id uuid.UUID, status string, createdAt time.Time, publishedAt *time.Time) postgres.ExerciseVersion {
	t.Helper()
	task := func(id uuid.UUID, name string) map[string]any {
		return map[string]any{"id": id, "name": name, "difficulty": "easy"}
	}
	variants, err := json.Marshal([]map[string]any{
		{"id": statsVar0, "index": 0, "tasks": []any{task(statsTask1, "Recon"), task(statsTask2, "Exploit")}},
		{"id": statsVar1, "index": 1, "tasks": []any{task(statsTask1, "Recon"), task(statsTask2, "Exploit")}},
	})
	if err != nil {
		t.Fatal(err)
	}
	row := postgres.ExerciseVersion{ID: id, ExerciseID: statsExercise, Status: status, Variants: variants, CreatedAt: createdAt}
	if publishedAt != nil {
		row.PublishedAt = pgtype.Timestamptz{Time: *publishedAt, Valid: true}
	}
	return row
}

// marks are what n teams did with a variant: each got it and solved the first solved[i] of the tasks.
func marks(version, variant uuid.UUID, visible bool, solved ...int) []postgres.ListExerciseVariantMarksRow {
	var out []postgres.ListExerciseVariantMarksRow
	for _, n := range solved {
		team := uuid.Must(uuid.NewV4())
		for _, task := range []uuid.UUID{uuid.Nil, statsTask1, statsTask2}[:n+1] {
			out = append(out, postgres.ListExerciseVariantMarksRow{ExerciseVersionID: version, VariantID: variant,
				EventTeamID: team, TaskID: task, Visible: visible})
		}
	}
	return out
}

func statsOf(t *testing.T, rows []postgres.ListExerciseVariantMarksRow, versions ...postgres.ExerciseVersion) []exercise.VersionVariantStats {
	t.Helper()
	q := postgresMocks.NewMockQuerier(gomock.NewController(t))
	q.EXPECT().ListModuleAuthors(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
	uc := exercise.NewExerciseUseCase(exercise.Dependencies{Rights: everyRight(), Repo: q, Media: newFakeMedia()})
	q.EXPECT().ListExerciseVersions(gomock.Any(), statsExercise).Return(versions, nil)
	q.EXPECT().ListExerciseVariantMarks(gomock.Any(), gomock.Any()).Return(rows, nil)
	got, err := uc.GetVariantStats(context.Background(), statsExercise)
	if err != nil {
		t.Fatal(err)
	}
	return got
}

func TestGetVariantStats_ShapesPerVersion(t *testing.T) {
	oldPublished := statsCreated.Add(time.Hour)
	newPublished := statsCreated.Add(48 * time.Hour)
	rows := append(marks(statsNew, statsVar0, true, 2, 1, 1, 0, 0), marks(statsOld, statsVar1, true, 2, 2, 2, 2)...)
	got := statsOf(t, rows,
		statsVersionRow(t, statsOld, "unpublished", statsCreated, &oldPublished),
		statsVersionRow(t, statsUnused, "draft", statsCreated.Add(72*time.Hour), nil),
		statsVersionRow(t, statsNew, "published", statsCreated.Add(24*time.Hour), &newPublished))

	empty := func(variant uuid.UUID, number int) exercise.VariantStats {
		return exercise.VariantStats{VariantID: variant, Number: number,
			Tasks: []exercise.TaskSolves{{TaskID: statsTask1, Name: "Recon"}, {TaskID: statsTask2, Name: "Exploit"}}}
	}
	five := exercise.VariantStats{VariantID: statsVar0, Number: 1, Shown: true, Issued: 5, Solved: 1,
		Tasks: []exercise.TaskSolves{{TaskID: statsTask1, Name: "Recon", Solved: 3}, {TaskID: statsTask2, Name: "Exploit", Solved: 1}}}
	want := []exercise.VersionVariantStats{
		{VersionID: statsNew, Status: "published", CreatedAt: statsCreated.Add(24 * time.Hour), PublishedAt: &newPublished,
			Variants: []exercise.VariantStats{five, empty(statsVar1, 2)}},
		// four teams: the version is listed, its figures are not told
		{VersionID: statsOld, Status: "unpublished", CreatedAt: statsCreated, PublishedAt: &oldPublished,
			Variants: []exercise.VariantStats{empty(statsVar0, 1), empty(statsVar1, 2)}},
	}
	assertJSONEqual(t, got, want)
}

// Fewer than five foreign teams are not added to one's own: taking one's own away would show them.
func TestGetVariantStats_ForeignTeamsCannotBeSubtracted(t *testing.T) {
	version := statsVersionRow(t, statsNew, "published", statsCreated, &statsCreated)
	own := marks(statsNew, statsVar0, true, 2, 2, 2, 2, 2)
	four := append(append([]postgres.ListExerciseVariantMarksRow{}, own...), marks(statsNew, statsVar0, false, 2, 2, 2, 2)...)
	if got := statsOf(t, four, version)[0].Variants[0]; got.Issued != 5 || got.Solved != 5 {
		t.Errorf("four foreign teams are added: %+v", got)
	}
	all := append(four, marks(statsNew, statsVar0, false, 0)...)
	if got := statsOf(t, all, version)[0].Variants[0]; got.Issued != 10 || got.Solved != 9 {
		t.Errorf("five foreign teams count: %+v", got)
	}
}

func TestGetVariantStats_DropsUnknownVariant(t *testing.T) {
	unknown := uuid.FromStringOrNil("0199f100-0000-7000-8000-0000000000ff")
	got := statsOf(t, marks(statsNew, unknown, true, 2, 2, 2, 2, 2), statsVersionRow(t, statsNew, "published", statsCreated, &statsCreated))
	if len(got) != 0 {
		t.Fatalf("an unknown variant must be dropped: %+v", got)
	}
}

func TestGetVariantStats_EmptyWhenNeverIssued(t *testing.T) {
	ctrl := gomock.NewController(t)
	q := postgresMocks.NewMockQuerier(ctrl)
	q.EXPECT().ListModuleAuthors(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
	uc := exercise.NewExerciseUseCase(exercise.Dependencies{Rights: everyRight(), Repo: q, Media: newFakeMedia()})

	q.EXPECT().ListExerciseVersions(gomock.Any(), statsExercise).Return([]postgres.ExerciseVersion{
		statsVersionRow(t, statsNew, "published", statsCreated, &statsCreated),
	}, nil)
	q.EXPECT().ListExerciseVariantMarks(gomock.Any(), gomock.Any()).Return(nil, nil)

	got, err := uc.GetVariantStats(context.Background(), statsExercise)
	if err != nil {
		t.Fatal(err)
	}
	if got == nil || len(got) != 0 {
		t.Fatalf("want an empty, non-nil slice, got %#v", got)
	}
}

func TestGetVariantStats_RepositoryFailureIsPlatformError(t *testing.T) {
	ctrl := gomock.NewController(t)
	q := postgresMocks.NewMockQuerier(ctrl)
	q.EXPECT().ListModuleAuthors(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
	uc := exercise.NewExerciseUseCase(exercise.Dependencies{Rights: everyRight(), Repo: q, Media: newFakeMedia()})

	q.EXPECT().ListExerciseVersions(gomock.Any(), statsExercise).Return(nil, nil).AnyTimes()
	q.EXPECT().ListExerciseVariantMarks(gomock.Any(), gomock.Any()).Return(nil, errors.New("boom"))

	_, err := uc.GetVariantStats(context.Background(), statsExercise)
	var ae appErr.Error
	if !errors.As(err, &ae) || !ae.StatusCode().IsInternal() || !ae.StatusCode().Is(model.ErrPlatform.Err().StatusCode()) {
		t.Fatalf("want a platform error, got %v", err)
	}
}

func assertJSONEqual(t *testing.T, got, want any) {
	t.Helper()
	g, err := json.Marshal(got)
	if err != nil {
		t.Fatal(err)
	}
	w, err := json.Marshal(want)
	if err != nil {
		t.Fatal(err)
	}
	if string(g) != string(w) {
		t.Fatalf("got  %s\nwant %s", g, w)
	}
}
