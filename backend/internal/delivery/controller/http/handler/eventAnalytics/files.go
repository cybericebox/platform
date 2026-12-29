package eventAnalytics

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/download"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/internal/delivery/reportfiles"
	eventAnalyticsModel "github.com/cybericebox/platform/backend/internal/model/eventAnalytics"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	eventAnalyticsUseCase "github.com/cybericebox/platform/backend/internal/useCase/eventAnalytics"
)

// FilesUseCase is the part of IUseCase behind the files of the event.
type FilesUseCase interface {
	RequireEventAnalyticsFiles(ctx context.Context, eventID uuid.UUID) error
	EventAnalyticsFileRights(ctx context.Context, eventID uuid.UUID, viewer rbac.Claims) (eventAnalyticsUseCase.FileRights, error)
	GetEventAnalyticsBrand(ctx context.Context, eventID uuid.UUID) eventAnalyticsUseCase.EventBrandView
	GetEventAnalyticsArchive(ctx context.Context, eventID uuid.UUID, may eventAnalyticsUseCase.FileRights) (eventAnalyticsUseCase.EventArchiveView, error)
	JournalEventAnalyticsFile(ctx context.Context, eventID, actorID uuid.UUID, kind string, protected bool) error
}

var errBadFileRequest = errors.New("the file request is invalid")

// fileTimeout bounds the making of one file.
const fileTimeout = 2 * time.Minute

const (
	fileReport  = "report"
	fileResults = "results"
	fileArchive = "archive"
)

// reportFileRequest asks for a file of the event. The password travels only here: it is not stored, not logged and
// not written to any journal.
type reportFileRequest struct {
	Kind     string `json:"Kind" binding:"required" enums:"report,results,archive"`
	Password string `json:"Password"`
}

// reportFile godoc
// @Summary A file of the event: the report or the results as PDF, or the archive of its tables
// @Description Only after the finish. With a password the PDF is encrypted with AES-256 and the archive with ZipCrypto. What a file names of people, their e-mails, answers and forms depends on the caller's rights.
// @Tags event-analytics
// @Accept json
// @Produce application/pdf,application/zip
// @Param id path string true "event ID"
// @Param body body reportFileRequest true "kind and optional password"
// @Success 200 {file} file "PDF or ZIP"
// @Router /events/{id}/manage/analytics/report/files [post]
func (h *Handler) reportFile(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithUnauthenticated(ctx)
		return
	}
	var req reportFileRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		// The error of the parser is not passed on: it may quote the body.
		response.AbortWithBadRequest(ctx, errBadFileRequest)
		return
	}
	switch req.Kind {
	case fileReport, fileResults, fileArchive:
	default:
		response.AbortWithBadRequest(ctx, errBadFileRequest)
		return
	}
	if !reportfiles.ValidPassword(req.Password) {
		response.AbortWithError(ctx, eventAnalyticsModel.ErrEventAnalyticsFilePassword.Err())
		return
	}
	if err := h.useCase.RequireEventAnalyticsFiles(ctx, eventID); err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	download.ExtendDeadline(ctx)
	work, cancel := context.WithTimeout(ctx.Request.Context(), fileTimeout)
	defer cancel()
	data, contentType, extension, err := h.makeFile(work, eventID, claims, req)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	if err = h.useCase.JournalEventAnalyticsFile(ctx, eventID, claims.UserID, req.Kind, req.Password != ""); err != nil {
		log.Warn().Err(err).Stringer("event_id", eventID).Msg("event journal: the download of a report was not written")
	}
	ctx.Header("Content-Disposition", fmt.Sprintf(`attachment; filename="%s-%s.%s"`, req.Kind, time.Now().UTC().Format("20060102-1504"), extension))
	ctx.Header("Cache-Control", "private, no-store")
	ctx.Data(http.StatusOK, contentType, data)
}

func (h *Handler) makeFile(ctx context.Context, eventID uuid.UUID, claims rbac.Claims, req reportFileRequest) (data []byte, contentType, extension string, err error) {
	may, err := h.useCase.EventAnalyticsFileRights(ctx, eventID, claims)
	if err != nil {
		return nil, "", "", err
	}
	story, err := h.useCase.GetEventAnalyticsStory(ctx, eventID)
	if err != nil {
		return nil, "", "", err
	}
	if req.Kind == fileArchive {
		tables, err := h.useCase.GetEventAnalyticsArchive(ctx, eventID, may)
		if err != nil {
			return nil, "", "", err
		}
		var buf bytes.Buffer
		if err = reportfiles.WriteArchive(ctx, &buf, reportfiles.Sheets(story, tables, may), req.Password); err != nil {
			return nil, "", "", err
		}
		return buf.Bytes(), "application/zip", "zip", nil
	}
	brand := h.useCase.GetEventAnalyticsBrand(ctx, eventID)
	document := reportfiles.Document{Story: story, People: may.People, Logo: brand.Logo}
	for _, partner := range brand.Partners {
		document.Partners = append(document.Partners, reportfiles.Picture{Name: partner.Name, Data: partner.Logo})
	}
	draw := reportfiles.ReportPDF
	if req.Kind == fileResults {
		draw = reportfiles.ResultsPDF
	}
	if data, err = draw(document); err != nil {
		return nil, "", "", err
	}
	if data, err = reportfiles.Protect(ctx, data, req.Password); err != nil {
		return nil, "", "", err
	}
	return data, "application/pdf", "pdf", nil
}
