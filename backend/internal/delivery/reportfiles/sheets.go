package reportfiles

import (
	"encoding/json"
	"strconv"
	"strings"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventAnalyticsRepo"
	"github.com/cybericebox/platform/backend/internal/model/usertext"
	eventAnalyticsUseCase "github.com/cybericebox/platform/backend/internal/useCase/eventAnalytics"
)

// moment is a time in a table: with the day, in the zone of the files.
func moment(t time.Time) string {
	if t.IsZero() {
		return ""
	}
	return t.In(zone()).Format("02.01.2006 15:04:05")
}

func momentPtr(t *time.Time) string {
	if t == nil {
		return ""
	}
	return moment(*t)
}

// Sheets lays out the tables of the archive. A column or a table the reader has no right to is absent, not empty.
func Sheets(story eventAnalyticsUseCase.StoryView, archive eventAnalyticsUseCase.EventArchiveView, may eventAnalyticsUseCase.FileRights) []Sheet {
	d := Document{Story: story}
	side := d.sideColumn()
	var out []Sheet

	rating := Sheet{Name: usertext.SheetRating, File: "rating", Header: []string{usertext.ReportColPlace, side, usertext.ReportColSolved, usertext.ReportColLast, usertext.ReportColPoints}}
	teams := Sheet{Name: usertext.SheetTeams, File: "teams", Header: []string{side, usertext.ReportColMembers, usertext.ReportColSolved, usertext.ColWrongAttempts, usertext.ReportColPoints}}
	for _, t := range story.Teams {
		rating.Rows = append(rating.Rows, []string{count(t.Rank), t.Name, count(t.Solved), momentPtr(t.LastSolveAt), count(t.Points)})
		teams.Rows = append(teams.Rows, []string{t.Name, count(t.Members), count(t.Solved), count(t.Wrong), count(t.Points)})
	}
	out = append(out, rating)
	if !story.Individual {
		out = append(out, teams)
	}

	if may.People {
		solved, points := map[uuid.UUID]int64{}, map[uuid.UUID]int64{}
		for _, s := range story.Solves {
			solved[s.SolverID]++
			points[s.SolverID] += s.Points
		}
		header := []string{usertext.ReportColParticipant}
		if may.Emails {
			header = append(header, usertext.ColEmail)
		}
		sheet := Sheet{Name: usertext.SheetParticipants, File: "participants", Header: append(header, usertext.ReportColTeam, usertext.ReportColSolved, usertext.ReportColPoints)}
		for _, p := range archive.Participants {
			row := []string{p.Name}
			if may.Emails {
				row = append(row, p.Email)
			}
			sheet.Rows = append(sheet.Rows, append(row, p.TeamName, count(solved[p.UserID]), count(points[p.UserID])))
		}
		out = append(out, sheet)
	}

	tasks := Sheet{Name: usertext.SheetTasks, File: "tasks", Header: []string{usertext.ReportColTask, usertext.ReportColModule, usertext.ReportColLevel, usertext.ReportColPoints,
		usertext.SheetColSolvedBy, usertext.SheetColTriedBy, usertext.SheetColMedian, usertext.ReportColFirst, usertext.SheetColFirstSolve}}
	for _, t := range story.Tasks {
		median := ""
		if t.MedianSeconds != nil {
			median = count(*t.MedianSeconds)
		}
		tasks.Rows = append(tasks.Rows, []string{t.Name, t.ModuleName, usertext.ReportLevels[t.Difficulty], count(t.Points), count(t.Solved), count(t.Tried), median, t.FirstTeam, momentPtr(t.FirstAt)})
	}
	out = append(out, tasks)

	// named adds the participant's column only for a reader who may see people.
	named := func(before []string, name string, after ...string) []string {
		if may.People {
			before = append(before, name)
		}
		return append(before, after...)
	}
	solves := Sheet{Name: usertext.SheetSolves, File: "solves", Header: named([]string{usertext.SheetColTime, side}, usertext.ReportColParticipant, usertext.ReportColTask, usertext.ReportColModule, usertext.ReportColPoints)}
	for _, s := range story.Solves {
		solves.Rows = append(solves.Rows, named([]string{moment(s.At), s.TeamName}, s.SolverName, s.TaskName, s.ModuleName, count(s.Points)))
	}
	out = append(out, solves)

	if may.Answers {
		header := named([]string{usertext.SheetColTime, side}, usertext.ReportColParticipant, usertext.ReportColTask, usertext.ColAnswer, usertext.ColCredited)
		attempts := Sheet{Name: usertext.SheetAttempts, File: "attempts", Header: header}
		decisions := Sheet{Name: usertext.SheetDecisions, File: "decisions", Header: []string{usertext.SheetColTime, side, usertext.ReportColTask, usertext.ColDecision, usertext.ColDecisionReason}}
		for _, a := range archive.Attempts {
			attempts.Rows = append(attempts.Rows, named([]string{moment(a.At), a.TeamName}, a.Name, a.TaskName, a.Answer, yes(a.Correct)))
			if a.Decision != 0 {
				decision := usertext.SheetAccepted
				if a.Decision == 2 {
					decision = usertext.SheetRejected
				}
				decisions.Rows = append(decisions.Rows, []string{moment(a.DecidedAt), a.TeamName, a.TaskName, decision, a.Reason})
			}
		}
		out = append(out, attempts, decisions)
	}

	if may.Attempts {
		hints := Sheet{Name: usertext.SheetHints, File: "hints", Header: named([]string{usertext.SheetColTime, side}, usertext.ReportColParticipant, usertext.ReportColTask, usertext.SheetColCost)}
		for _, h := range archive.Hints {
			hints.Rows = append(hints.Rows, named([]string{moment(h.At), h.TeamName}, h.Name, h.TaskName, count(h.Cost)))
		}
		out = append(out, hints)
	}

	if may.Fairplay {
		cases := Sheet{Name: usertext.SheetViolations, File: "violations", Header: []string{usertext.SheetColOpened, usertext.SheetColRule, usertext.ColLevel, usertext.SheetColState, usertext.ColDecision, usertext.SheetColDecided, usertext.ReportColTeam}}
		for _, item := range archive.Cases {
			outcome := ""
			if item.Outcome != nil {
				outcome = usertext.CaseOutcomes[*item.Outcome]
			}
			cases.Rows = append(cases.Rows, []string{moment(item.OpenedAt), word(usertext.CaseRules, item.Rule), word(usertext.CaseLevels, item.Level), word(usertext.CaseStates, item.Status),
				outcome, momentPtr(item.DecidedAt), strings.Join(item.Teams, ", ")})
		}
		out = append(out, cases)
	}

	if may.Forms && len(archive.Questions) > 0 {
		out = append(out, formSheet(archive))
	}
	return out
}

func word(words map[string]string, key string) string {
	if w, ok := words[key]; ok {
		return w
	}
	return key
}

func yes(v bool) string {
	if v {
		return usertext.Yes
	}
	return usertext.No
}

// formSheet has a row per participant and a column per question of the registration form.
func formSheet(archive eventAnalyticsUseCase.EventArchiveView) Sheet {
	sheet := Sheet{Name: usertext.SheetForm, File: "form", Header: []string{usertext.ReportColParticipant, usertext.ReportColTeam}}
	for _, q := range archive.Questions {
		sheet.Header = append(sheet.Header, q.Label)
	}
	byUser := make(map[uuid.UUID]eventAnalyticsRepo.FileFormAnswer, len(archive.FormAnswers))
	for _, a := range archive.FormAnswers {
		byUser[a.UserID] = a
	}
	// Only the participants of the competing teams: those the other tables name.
	for _, p := range archive.Participants {
		answers, ok := byUser[p.UserID]
		if !ok {
			continue
		}
		row := []string{p.Name, p.TeamName}
		for _, q := range archive.Questions {
			row = append(row, answerText(answers.Answers[q.Key]))
		}
		sheet.Rows = append(sheet.Rows, row)
	}
	return sheet
}

func answerText(value any) string {
	switch v := value.(type) {
	case nil:
		return ""
	case string:
		return v
	case bool:
		return yes(v)
	case float64:
		return strconv.FormatFloat(v, 'f', -1, 64)
	case []any:
		parts := make([]string, 0, len(v))
		for _, item := range v {
			parts = append(parts, answerText(item))
		}
		return strings.Join(parts, ", ")
	default:
		raw, err := json.Marshal(v)
		if err != nil {
			return ""
		}
		return string(raw)
	}
}
