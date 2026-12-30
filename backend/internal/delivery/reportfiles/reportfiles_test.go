package reportfiles

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/csv"
	"fmt"
	"io"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/pdfcpu/pdfcpu/pkg/api"
	"github.com/pdfcpu/pdfcpu/pkg/pdfcpu/model"
	"github.com/stretchr/testify/require"
	"github.com/xuri/excelize/v2"
	yeka "github.com/yeka/zip"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventAnalyticsRepo"
	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	"github.com/cybericebox/platform/backend/internal/model/notification/branding"
	eventAnalyticsUseCase "github.com/cybericebox/platform/backend/internal/useCase/eventAnalytics"
)

// sample is a made-up event of teams × modules of five tasks.
func sample(teams, modules int) Document {
	start := time.Date(2026, 12, 27, 8, 0, 0, 0, time.UTC)
	finish := start.Add(8 * time.Hour)
	story := eventAnalyticsUseCase.StoryView{EventName: "Кіберарена «Осінь» 🦊", Final: true, StartAt: start, FinishAt: &finish, RefreshedAt: finish, BucketMinutes: 60, LeaderChanges: 17}
	id := func() uuid.UUID { return uuid.Must(uuid.NewV7()) }
	levelNames := []string{"elementary", "easy", "medium", "hard", "expert"}
	for m := range modules {
		module := id()
		for n, level := range levelNames {
			median := int64(600 + 300*n)
			at := start.Add(time.Duration(n) * time.Hour)
			story.Tasks = append(story.Tasks, eventAnalyticsUseCase.StoryTaskView{ChallengeID: id(), ModuleID: module, ModuleName: fmt.Sprintf("Модуль %d", m+1),
				Name: fmt.Sprintf("Завдання з дуже довгою назвою %d-%d, що не вміщається в один рядок", m+1, n+1), Difficulty: level, Points: int64((n + 1) * 100),
				Solved: int64(max(0, teams-n*teams/4)), Tried: int64(teams), MedianSeconds: &median, FirstTeam: "Нічна зміна", FirstAt: &at})
		}
	}
	for i := range teams {
		last := finish.Add(-time.Duration(i) * time.Minute)
		team := eventAnalyticsUseCase.StoryTeamView{TeamID: id(), Name: fmt.Sprintf("Команда %d", i+1), Rank: int64(i + 1), Points: int64(5600 - i*10), Solved: 10, Members: 4, LastSolveAt: &last}
		story.Teams = append(story.Teams, team)
		for n, task := range story.Tasks {
			if (n+i)%3 != 0 {
				story.Cells = append(story.Cells, eventAnalyticsUseCase.StoryCellView{TeamID: team.TeamID, ChallengeID: task.ChallengeID, Solved: (n+i)%3 == 1})
			}
		}
	}
	for h := range 8 {
		story.Buckets = append(story.Buckets, eventAnalyticsUseCase.StoryBucketView{At: start.Add(time.Duration(h) * time.Hour), Solves: int64(10 + h*7%40)})
	}
	for _, kind := range []string{"first_solve", "first_hard", "leader", "first_expert", "leader", "last_solve"} {
		story.Moments = append(story.Moments, eventAnalyticsUseCase.StoryMomentView{At: start.Add(time.Hour), Kind: kind, TeamName: "Нічна зміна", TaskName: "Знайди місто", Points: 100})
	}
	first := start.Add(29 * time.Minute)
	story.Totals = eventAnalyticsUseCase.StoryTotalsView{Teams: int64(teams), Registered: 92, InTeams: 90, Entered: 86, Scored: 84, Tasks: int64(len(story.Tasks)), SolvedTasks: 25, Solves: 314, Answers: 900, Wrong: 522, FirstSolveAt: &first}
	story.Participants = []eventAnalyticsUseCase.StoryParticipantView{{Name: "night404", TeamName: "Кіберсови", Points: 2800}, {Name: "Олена", TeamName: "Нічна зміна", Points: 2100}}
	story.Hints = &eventAnalyticsUseCase.StoryHintsView{Opened: 45, SolvedAfter: 29}
	story.Stands = &eventAnalyticsUseCase.StoryStandsView{Deployed: 62, Failures: 3}
	return Document{Story: story, People: true, Logo: branding.LogoPNG(), Partners: []Picture{{Name: "Партнер", Data: branding.LogoPNG()}, {Name: "Зламаний логотип", Data: []byte("not a picture")}}}
}

func pages(t *testing.T, data []byte, password string) int {
	t.Helper()
	conf := model.NewStatelessConfiguration()
	conf.UserPW = password
	n, err := api.PageCount(context.Background(), bytes.NewReader(data), conf)
	require.NoError(t, err)
	return n
}

// keep writes a sample next to the test run for a person to look at: REPORT_SAMPLES=<dir>.
func keep(t *testing.T, name string, data []byte) {
	if dir := os.Getenv("REPORT_SAMPLES"); dir != "" {
		require.NoError(t, os.WriteFile(dir+"/"+name, data, 0o600))
	}
}

func TestPDFsOpenWithCyrillicAndRepeatPages(t *testing.T) {
	report, err := ReportPDF(sample(24, 6))
	require.NoError(t, err)
	keep(t, "report.pdf", report)
	require.GreaterOrEqual(t, pages(t, report, ""), 6)

	small, err := ReportPDF(sample(3, 6))
	require.NoError(t, err)
	keep(t, "report-3.pdf", small)

	results, err := ResultsPDF(sample(24, 6))
	require.NoError(t, err)
	keep(t, "results.pdf", results)
	require.Equal(t, 1, pages(t, results, ""))

	long, err := ResultsPDF(sample(120, 6))
	require.NoError(t, err)
	require.Greater(t, pages(t, long, ""), 1)

	// Nothing to show still makes a file: the cover and the main page, no page of an empty table.
	empty, err := ReportPDF(Document{Story: eventAnalyticsUseCase.StoryView{EventName: "Порожній", StartAt: time.Now(), RefreshedAt: time.Now()}})
	require.NoError(t, err)
	require.Equal(t, 2, pages(t, empty, ""))
	_, err = ResultsPDF(Document{Story: eventAnalyticsUseCase.StoryView{EventName: "Порожній", StartAt: time.Now(), RefreshedAt: time.Now()}})
	require.NoError(t, err)
}

func TestTextIsNeverCutAndSignsWithoutAPictureAreDropped(t *testing.T) {
	require.Equal(t, "Кіберарена «Осінь»", clean("Кіберарена «Осінь» 🦊"))
	require.Equal(t, "Команда один", clean("Команда 🚀 один"))
	require.Equal(t, "—", clean("🚀"))

	c, err := newCanvas("t", "f", 0)
	require.NoError(t, err)
	c.newPage()
	for _, long := range []string{"Дуже довга назва завдання, що не вміщається в один рядок", strings.Repeat("щ", 80)} {
		lines := c.wrap(long, 12, regular, 100)
		require.Greater(t, len(lines), 1)
		require.Equal(t, strings.ReplaceAll(long, " ", ""), strings.ReplaceAll(strings.Join(lines, ""), " ", ""))
		for _, line := range lines {
			require.LessOrEqual(t, c.width(12, regular, line), 100.0)
		}
	}
	require.NoError(t, c.err)
}

// A tie names no winner: neither the strongest module nor the hottest hour.
func TestTitlesNameNoWinnerOnATie(t *testing.T) {
	web := module{name: "Веб", solved: 3, total: 10}
	require.Equal(t, "Найсильніший напрям — Веб", modulesTitle([]module{web, {name: "Крипто", solved: 2, total: 10}}))
	require.Equal(t, "Найсильніший напрям — Веб", modulesTitle([]module{web}))
	require.Equal(t, "Напрями", modulesTitle([]module{web, {name: "Крипто", solved: 6, total: 20}}))

	d := sample(3, 1)
	at := d.Story.StartAt
	d.Story.BucketMinutes = 60
	d.Story.Buckets = []eventAnalyticsUseCase.StoryBucketView{{At: at, Solves: 2}, {At: at.Add(time.Hour), Solves: 5}}
	require.Contains(t, d.bucketsTitle(), "Найгарячіше")
	d.Story.Buckets = append(d.Story.Buckets, eventAnalyticsUseCase.StoryBucketView{At: at.Add(2 * time.Hour), Solves: 5})
	require.Equal(t, "Розвʼязання за годинами", d.bucketsTitle())
}

func TestOnlyAnEmptyPasswordMeansNone(t *testing.T) {
	require.True(t, ValidPassword(""))
	require.True(t, ValidPassword("a b"))
	require.False(t, ValidPassword("   "))
	require.False(t, ValidPassword("\t"))
	require.False(t, ValidPassword(strings.Repeat("a", MaxPasswordBytes+1)))
}

func TestProtectedPDFOpensOnlyWithThePassword(t *testing.T) {
	ctx := context.Background()
	plain, err := ResultsPDF(sample(3, 1))
	require.NoError(t, err)
	same, err := Protect(ctx, plain, "")
	require.NoError(t, err)
	require.Equal(t, plain, same)
	locked, err := Protect(ctx, plain, "пароль-123")
	require.NoError(t, err)
	require.Contains(t, string(locked), "/Encrypt")
	require.Contains(t, string(locked), "AESV3")
	require.Equal(t, 1, pages(t, locked, "пароль-123"))
	conf := model.NewStatelessConfiguration()
	conf.UserPW = "wrong"
	_, err = api.PageCount(ctx, bytes.NewReader(locked), conf)
	require.Error(t, err)
}

func TestSheetsLeaveOutWhatTheReaderHasNoRightTo(t *testing.T) {
	id := uuid.Must(uuid.NewV7())
	story := sample(2, 1).Story
	story.Solves = []eventAnalyticsUseCase.StorySolveView{{At: story.StartAt, TeamName: "Команда 1", TaskName: "Web", SolverID: id, SolverName: "Олена Особа", Points: 100}}
	archive := eventAnalyticsUseCase.EventArchiveView{
		Participants: []eventAnalyticsRepo.FileParticipant{{UserID: id, Name: "Олена Особа", Email: "olena@example.test", TeamName: "Команда 1"}},
		Attempts:     []eventAnalyticsRepo.FileAttempt{{At: story.StartAt, TeamName: "Команда 1", Name: "Олена Особа", TaskName: "Web", Answer: "ICE{secret}", Decision: 2, Reason: "чужа"}},
		Hints:        []eventAnalyticsRepo.FileHint{{At: story.StartAt, TeamName: "Команда 1", Name: "Олена Особа", TaskName: "Web"}},
		Cases:        []eventAnalyticsRepo.FileCase{{Rule: "manual", Level: "check", Status: "open", OpenedAt: story.StartAt}},
		Questions:    []eventContentModel.Block{{Key: "school", Label: "Заклад"}},
		FormAnswers:  []eventAnalyticsRepo.FileFormAnswer{{UserID: id, Answers: map[string]any{"school": "Ліцей"}}},
	}
	text := func(may eventAnalyticsUseCase.FileRights) (string, []string) {
		var all strings.Builder
		var files []string
		for _, sheet := range Sheets(story, archive, may) {
			files = append(files, sheet.File)
			all.WriteString(strings.Join(sheet.Header, "|"))
			for _, row := range sheet.Rows {
				require.Len(t, row, len(sheet.Header), sheet.File)
				all.WriteString("\n" + strings.Join(row, "|"))
			}
		}
		return all.String(), files
	}

	nothing, files := text(eventAnalyticsUseCase.FileRights{})
	require.Equal(t, []string{"rating", "teams", "tasks", "solves"}, files)
	for _, private := range []string{"Олена", "olena@", "ICE{secret}", "Ліцей"} {
		require.NotContains(t, nothing, private)
	}

	// The log of answers without the right to read them: the opened hints only, no answer and no reason of a decision,
	// even when they were handed in.
	log, files := text(eventAnalyticsUseCase.FileRights{Attempts: true})
	require.Contains(t, files, "hints")
	require.NotContains(t, files, "attempts")
	require.NotContains(t, files, "decisions")
	require.NotContains(t, log, "ICE{secret}")
	require.NotContains(t, log, "чужа")
	require.NotContains(t, log, "Олена")

	everything, files := text(eventAnalyticsUseCase.FileRights{People: true, Emails: true, Forms: true, Attempts: true, Answers: true, Fairplay: true})
	require.Equal(t, []string{"rating", "teams", "participants", "tasks", "solves", "attempts", "decisions", "hints", "violations", "form"}, files)
	for _, private := range []string{"Олена", "olena@", "ICE{secret}", "Ліцей"} {
		require.Contains(t, everything, private)
	}
	book, err := Workbook(context.Background(), Sheets(story, archive, eventAnalyticsUseCase.FileRights{People: true, Forms: true, Attempts: true, Fairplay: true}))
	require.NoError(t, err)
	require.NotEmpty(t, book)
}

func TestArchiveHoldsTheWorkbookAndTheSameTables(t *testing.T) {
	ctx := context.Background()
	sheets := []Sheet{{Name: "Рейтинг", File: "rating", Header: []string{"Команда", "Бали"}, Rows: [][]string{{"=HYPERLINK(1)", "100"}, {"Нічна зміна", "90"}}}}
	for _, password := range []string{"", "secret-pass"} {
		var buf bytes.Buffer
		require.NoError(t, WriteArchive(ctx, &buf, sheets, password))
		keep(t, "archive"+password+".zip", buf.Bytes())
		files := map[string][]byte{}
		if password == "" {
			zr, err := zip.NewReader(bytes.NewReader(buf.Bytes()), int64(buf.Len()))
			require.NoError(t, err)
			for _, f := range zr.File {
				r, err := f.Open()
				require.NoError(t, err)
				files[f.Name], err = io.ReadAll(r)
				require.NoError(t, err)
			}
		} else {
			zr, err := yeka.NewReader(bytes.NewReader(buf.Bytes()), int64(buf.Len()))
			require.NoError(t, err)
			for _, f := range zr.File {
				require.True(t, f.IsEncrypted(), f.Name)
				f.SetPassword(password)
				r, err := f.Open()
				require.NoError(t, err)
				files[f.Name], err = io.ReadAll(r)
				require.NoError(t, err)
			}
		}
		require.Len(t, files, 2)
		records, err := csv.NewReader(strings.NewReader(strings.TrimPrefix(string(files["rating.csv"]), "\ufeff"))).ReadAll()
		require.NoError(t, err)
		require.Equal(t, "'=HYPERLINK(1)", records[1][0])
		require.Equal(t, "Нічна зміна", records[2][0])
		book, err := excelize.OpenReader(bytes.NewReader(files["event-data.xlsx"]))
		require.NoError(t, err)
		rows, err := book.GetRows("Рейтинг")
		require.NoError(t, err)
		require.Equal(t, "'=HYPERLINK(1)", rows[1][0])
		require.NoError(t, book.Close())
	}
}
