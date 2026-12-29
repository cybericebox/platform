package eventAnalytics

import (
	"archive/zip"
	"context"
	"encoding/csv"
	"fmt"
	"net/http"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/download"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	eventAnalyticsModel "github.com/cybericebox/platform/backend/internal/model/eventAnalytics"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	"github.com/cybericebox/platform/backend/internal/model/usertext"
	eventAnalyticsUseCase "github.com/cybericebox/platform/backend/internal/useCase/eventAnalytics"
)

// ReportUseCase is the Event report part of IUseCase.
type ReportUseCase interface {
	GetEventAnalyticsReport(ctx context.Context, eventID uuid.UUID) (eventAnalyticsUseCase.ReportView, error)
	GetEventAnalyticsStory(ctx context.Context, eventID uuid.UUID) (eventAnalyticsUseCase.StoryView, error)
}

// initReport registers the report routes. The report has no answer texts, so
// every analytics viewer may read and download it (§7). There is no PDF
// route: the backend has no PDF renderer, so the frontend serves a
// print-optimised page and the browser saves it as PDF.
func (h *Handler) initReport(router *gin.RouterGroup) {
	analytics := router.Group("events/:id/manage/analytics", h.prot.RequirePermission(rbac.PermSelf))
	analytics.GET("report", h.prot.Route(authz.AnyOf(authz.SourceEventParam("id"), authz.EventStatsRead), nil), h.report)
	analytics.GET("report/export.zip", h.prot.Route(authz.AnyOf(authz.SourceEventParam("id"), authz.EventExport).WithData(authz.EventStatsPeopleRead), nil), h.exportReport)
	analytics.POST("report/files", h.prot.Route(authz.AnyOf(authz.SourceEventParam("id"), authz.EventExport).WithData(authz.EventStatsPeopleRead), nil), h.reportFile)
}

// report godoc
// @Summary The story of the event, while it runs too
// @Description §6.8: totals, solves over time, the moments, tasks, teams × tasks, best participants, hints and stands. The participants' names are left out for a viewer who may not see people. No answer texts.
// @Tags event-analytics
// @Produce json
// @Param id path string true "event ID"
// @Success 200 {object} response.Response{data=storyResponse}
// @Router /events/{id}/manage/analytics/report [get]
func (h *Handler) report(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	access, ok := h.viewerAccess(ctx)
	if !ok {
		return
	}
	v, err := h.useCase.GetEventAnalyticsStory(ctx, eventID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, toStoryResponse(v, access.People))
}

// exportReport godoc
// @Summary The event report as a ZIP of CSV tables (UTF-8 with BOM)
// @Description summary.csv, ranking.csv, tasks.csv, funnel.csv and activity.csv. Only after the finish.
// @Tags event-analytics
// @Produce application/zip
// @Param id path string true "event ID"
// @Success 200 {file} file "ZIP"
// @Router /events/{id}/manage/analytics/report/export.zip [get]
func (h *Handler) exportReport(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	v, err := h.useCase.GetEventAnalyticsReport(ctx, eventID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	if !v.Available {
		response.AbortWithError(ctx, eventAnalyticsModel.ErrEventAnalyticsReportNotReady.Err())
		return
	}
	download.ExtendDeadline(ctx)
	ctx.Header("Content-Type", "application/zip")
	ctx.Header("Content-Disposition", fmt.Sprintf(`attachment; filename="analytics-report-%s.zip"`, time.Now().UTC().Format("20060102-1504")))
	ctx.Header("Cache-Control", "private, no-store")
	ctx.Status(http.StatusOK)
	zw := zip.NewWriter(ctx.Writer)
	if err := writeReportTables(zw, v); err != nil {
		// The download has started: nothing sensible is left but to abort it.
		_ = ctx.Error(err)
		ctx.Abort()
		return
	}
	_ = zw.Close()
}

// writeReportTables writes the report's CSV tables, each with the UTF-8 BOM
// spreadsheets need for Cyrillic.
func writeReportTables(zw *zip.Writer, v eventAnalyticsUseCase.ReportView) error {
	n := func(v int64) string { return strconv.FormatInt(v, 10) }
	table := func(name string, header []string, rows [][]string) error {
		f, err := zw.Create(name)
		if err != nil {
			return err
		}
		if _, err = f.Write([]byte{0xEF, 0xBB, 0xBF}); err != nil {
			return err
		}
		w := csv.NewWriter(f)
		_ = w.Write(header)
		_ = w.WriteAll(rows)
		w.Flush()
		return w.Error()
	}

	summary := [][]string{
		{usertext.ColEvent, csvCellText(v.EventName)},
		{usertext.ColStartUTC, csvTimePtr(&v.StartAt)},
		{usertext.ColFinishUTC, csvTimePtr(v.FinishAt)},
		{usertext.ColParticipantsRegistered, n(v.Participants.Registered)},
		{usertext.ColParticipantsApproved, n(v.Participants.Approved)},
		{usertext.ColTeams, n(v.Teams.Total)},
		{usertext.ColTeamsAdmitted, n(v.Teams.Admitted)},
		{usertext.ColTasks, n(v.Tasks)},
		{usertext.ColAttemptCount, n(v.Attempts)},
		{usertext.ColCorrectAttemptCount, n(v.Correct)},
		{usertext.ColSolveCount, n(v.Solves)},
		{usertext.ColHintsOpened, n(v.HintsOpened)},
		{usertext.ColHintPointsSpent, n(v.HintPoints)},
	}
	if v.Stands != nil {
		summary = append(summary,
			[]string{usertext.ColStandsReady, n(v.Stands.Ready)},
			[]string{usertext.ColStandsFailed, n(v.Stands.Failed)},
			[]string{usertext.ColStandAndLabFailures, n(v.Stands.Failures)},
			[]string{usertext.ColStandDeployAvgSeconds, csvSeconds(v.Stands.DeployAvg)})
	}
	if err := table("summary.csv", []string{usertext.ColIndicator, usertext.ColValue}, summary); err != nil {
		return err
	}

	ranking := make([][]string, 0, len(v.Ranking))
	for _, r := range v.Ranking {
		ranking = append(ranking, []string{strconv.Itoa(r.Rank), csvCellText(r.Name), n(r.Members), n(r.Points), n(r.Solved), n(r.Attempts), csvTimePtr(r.LastSolveAt)})
	}
	if err := table("ranking.csv", []string{usertext.ColPlace, usertext.ColTeam, usertext.ColParticipants, usertext.ColPoints, usertext.ColSolved, usertext.ColAttemptCount, usertext.ColLastSolveUTC}, ranking); err != nil {
		return err
	}

	tasks := make([][]string, 0, len(v.TaskRows))
	for _, t := range v.TaskRows {
		tasks = append(tasks, []string{csvCellText(t.Name), n(t.Points), n(t.TeamsOpened), n(t.TeamsAttempted), n(t.Attempts), n(t.CorrectAttempts),
			n(t.Solves), csvRate(t.SolveRate), n(t.HintsUnlocked), csvCellText(t.FirstSolveTeam), csvTimePtr(t.FirstSolveAt)})
	}
	if err := table("tasks.csv", []string{usertext.ColTask, usertext.ColPoints, usertext.ColTeamsOpened, usertext.ColTeamsTried, usertext.ColAttemptCount, usertext.ColCorrectAttemptCount, usertext.ColSolveCount,
		usertext.ColSolveShare, usertext.ColHints, usertext.ColFirstBlood, usertext.ColFirstBloodTimeUTC}, tasks); err != nil {
		return err
	}

	funnel := make([][]string, 0, len(v.ParticipantFunnel)+len(v.TeamFunnel))
	for _, s := range v.ParticipantFunnel {
		funnel = append(funnel, []string{"participants", s.Key, n(s.Count)})
	}
	for _, s := range v.TeamFunnel {
		funnel = append(funnel, []string{"teams", s.Key, n(s.Count)})
	}
	if err := table("funnel.csv", []string{usertext.ColGroup, usertext.ColStep, usertext.ColCount}, funnel); err != nil {
		return err
	}

	activity := make([][]string, 0, len(v.Series))
	for _, p := range v.Series {
		if p.Attempts == 0 && p.Solves == 0 && p.Opens == 0 {
			continue
		}
		at := p.At
		activity = append(activity, []string{csvTimePtr(&at), n(p.Attempts), n(p.Correct), n(p.Solves), n(p.Opens)})
	}
	return table("activity.csv", []string{usertext.ColInterval5MinUTC, usertext.ColAttemptCount, usertext.ColCorrectAttemptCount, usertext.ColSolveCount, usertext.ColTaskOpenings}, activity)
}
