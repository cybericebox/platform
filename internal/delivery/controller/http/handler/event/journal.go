package event

import (
	"context"
	"encoding/json"
	"regexp"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"errors"
	"github.com/cybericebox/backend/internal/authz"
	"github.com/cybericebox/backend/internal/delivery/controller/http/response"
	eventManagerModel "github.com/cybericebox/backend/internal/model/eventManager"
	"github.com/cybericebox/backend/internal/model/rbac"
	eventUseCase "github.com/cybericebox/backend/internal/useCase/event"
)

// journalUseCase is the read of the event journal.
type journalUseCase interface {
	ListEventJournal(ctx context.Context, eventID uuid.UUID, f eventUseCase.JournalFilter, cursor uuid.UUID, pageSize int) (eventUseCase.JournalPage, error)
}

var journalFilterPattern = regexp.MustCompile(`^[a-z][a-z_]*(\.[a-z][a-z_]*)*$`)

type (
	journalEntryResponse struct {
		ID          uuid.UUID       `json:"ID"`
		At          time.Time       `json:"At"`
		ActorID     *uuid.UUID      `json:"ActorID"`
		ActorName   string          `json:"ActorName"`
		Action      string          `json:"Action"`
		ObjectType  string          `json:"ObjectType"`
		ObjectID    *uuid.UUID      `json:"ObjectID"`
		ObjectLabel string          `json:"ObjectLabel"`
		Before      json.RawMessage `json:"Before" swaggertype:"object"`
		After       json.RawMessage `json:"After" swaggertype:"object"`
		Reason      string          `json:"Reason"`
	}

	journalResponse struct {
		Items []journalEntryResponse `json:"Items"`
		// NextCursor is the cursor of the next page; absent on the last page.
		NextCursor *uuid.UUID `json:"NextCursor,omitempty"`
		// Labels name the ids the page shows: teams, tasks, pages, stages, forms and, for who may see participants, people. The log
		// keeps ids only; a deleted object has no label.
		Labels map[string]string `json:"Labels"`
	}
)

// listJournal godoc
// @Summary The log of the organizers' actions of an event
// @Description Who changed what, when, from what to what, and why; newest first, in pages. Written in the transaction of the change. No personal data: people and teams are named by id, the facts are short states. Owner, write moderators and platform admins (key event.journal.read); an archived event is still readable.
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Param from query string false "from this moment (RFC 3339), inclusive"
// @Param to query string false "up to this moment (RFC 3339), exclusive"
// @Param action query string false "an action (team.hidden_changed) or its group (team)"
// @Param objectType query string false "event, stage, team, participant, task, challenge, attempt, page, form, stand or staff"
// @Param objectId query string false "one object"
// @Param actorId query string false "one person who acted"
// @Param cursor query string false "the NextCursor of the previous page"
// @Param pageSize query int false "1-200, default 50"
// @Success 200 {object} response.Response{data=journalResponse}
// @Failure 400 {object} response.Response
// @Router /events/{id}/manage/journal [get]
func (h *Handler) listJournal(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	var f eventUseCase.JournalFilter
	var err error
	if f.From, ok = journalTime(ctx, "from"); !ok {
		return
	}
	if f.To, ok = journalTime(ctx, "to"); !ok {
		return
	}
	f.Action, f.ObjectType = ctx.Query("action"), ctx.Query("objectType")
	for _, v := range []string{f.Action, f.ObjectType} {
		if v != "" && !journalFilterPattern.MatchString(v) {
			response.AbortWithBadRequest(ctx)
			return
		}
	}
	var cursor uuid.UUID
	for name, target := range map[string]*uuid.UUID{"objectId": &f.ObjectID, "actorId": &f.ActorID, "cursor": &cursor} {
		if raw := ctx.Query(name); raw != "" {
			if *target, err = uuid.FromString(raw); err != nil {
				response.AbortWithBadRequest(ctx, err)
				return
			}
		}
	}
	pageSize := 0
	if raw := ctx.Query("pageSize"); raw != "" {
		if pageSize, err = strconv.Atoi(raw); err != nil || pageSize < 1 || pageSize > 200 {
			response.AbortWithBadRequest(ctx)
			return
		}
	}
	if f.WithPeople, err = h.mayNamePeople(ctx, eventID); err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	page, err := h.useCase.ListEventJournal(ctx, eventID, f, cursor, pageSize)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	out := journalResponse{Items: make([]journalEntryResponse, 0, len(page.Items))}
	for _, v := range page.Items {
		out.Items = append(out.Items, journalEntryResponse{ID: v.ID, At: v.At, ActorID: nullableID(v.ActorID), ActorName: v.ActorName,
			Action: v.Action, ObjectType: v.ObjectType, ObjectID: nullableID(v.ObjectID), ObjectLabel: v.ObjectLabel,
			Before: objectOrEmpty(v.Before), After: objectOrEmpty(v.After), Reason: v.Reason})
	}
	out.Labels = make(map[string]string, len(page.Labels))
	for id, label := range page.Labels {
		out.Labels[id.String()] = label
	}
	if page.NextCursor != uuid.Nil {
		next := page.NextCursor
		out.NextCursor = &next
	}
	response.AbortWithData(ctx, out)
}

func journalTime(ctx *gin.Context, name string) (*time.Time, bool) {
	raw := ctx.Query(name)
	if raw == "" {
		return nil, true
	}
	at, err := time.Parse(time.RFC3339, raw)
	if err != nil {
		response.AbortWithBadRequest(ctx, err)
		return nil, false
	}
	return &at, true
}

func nullableID(id uuid.UUID) *uuid.UUID {
	if id == uuid.Nil {
		return nil
	}
	return &id
}

func objectOrEmpty(raw []byte) json.RawMessage {
	if len(raw) == 0 {
		return json.RawMessage("{}")
	}
	return json.RawMessage(raw)
}

// requireJournalRead admits who may read the log: the owner, write moderators and platform admins, like an export, and an
// archived event stays readable. The key event.journal.read decides under AUTHZ_MODE keys.
func (h *Handler) requireJournalRead(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithUnauthenticated(ctx)
		return
	}
	allowed, err := authz.Decide(ctx.Request.Context(), "event.journal.read", func() (bool, error) {
		if claims.Role.HasPermission(rbac.PermEventsWrite) {
			return true, nil
		}
		manageErr := h.useCase.RequireManageEvent(ctx, eventID, claims.UserID)
		if manageErr != nil && !errors.Is(manageErr, eventManagerModel.ErrEventManagementForbidden.Err()) {
			return false, manageErr
		}
		return manageErr == nil, nil
	}, func(k authz.Holds) (bool, error) { return k.Event(authz.EventJournalRead, eventID) })
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	if !allowed {
		response.AbortWithError(ctx, eventManagerModel.ErrEventManagementForbidden.Err())
	}
}

// mayNamePeople says whether the reader may see the people of the event (event.participants.read): only then the log names them.
func (h *Handler) mayNamePeople(ctx *gin.Context, eventID uuid.UUID) (bool, error) {
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		return false, nil
	}
	return authz.Decide(ctx.Request.Context(), "event.participants.read", func() (bool, error) {
		if claims.Role.HasPermission(rbac.PermEventsRead) {
			return true, nil
		}
		err := h.useCase.RequireReadEvent(ctx, eventID, claims.UserID)
		if err != nil && !errors.Is(err, eventManagerModel.ErrEventManagementForbidden.Err()) {
			return false, err
		}
		return err == nil, nil
	}, func(k authz.Holds) (bool, error) { return k.Event(authz.EventParticipantsRead, eventID) })
}
