package event

import (
	"context"
	"encoding/json"
	"math"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/utils"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
)

// journalUseCase is the read of the event journal.
type journalUseCase interface {
	ListEventJournal(ctx context.Context, eventID uuid.UUID, f eventUseCase.JournalFilter, cursor uuid.UUID, pageSize int) (eventUseCase.JournalPage, error)
}

// The bounds of the filters of the journal: how many values one takes and how long the search is.
const (
	journalMaxValues = 100
	journalMaxSearch = 100
	// journalMaxPageSize is the most rows one page of the journal gives.
	journalMaxPageSize = 200
)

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
		// Total is how many entries the filters match; set on every numbered page, else on the first page (no cursor).
		Total *int64 `json:"Total"`
		// Actors are the people who have acted in the event, by name, whatever the filters: what the filter by person
		// offers. Given with Total.
		Actors []journalActorResponse `json:"Actors,omitempty"`
		// NextCursor is the cursor of the next page; absent on the last page.
		NextCursor *uuid.UUID `json:"NextCursor,omitempty"`
		// Labels name the ids the page shows: teams, tasks, pages, stages, forms and, for who may see participants, people. The log
		// keeps ids only; a deleted object has no label.
		Labels map[string]string `json:"Labels"`
		// Page and PageSize are set for a numbered page (the request carried page).
		Page     int `json:"Page,omitempty"`
		PageSize int `json:"PageSize,omitempty"`
	}

	journalActorResponse struct {
		ID   uuid.UUID `json:"ID"`
		Name string    `json:"Name"`
	}
)

// listJournal godoc
// @Summary The log of the organizers' actions of an event
// @Description Who changed what, when, from what to what, and why; newest first, in numbered pages (page) or by cursor. Written in the transaction of the change. No personal data: people and teams are named by id, the facts are short states. Owner, write moderators and platform admins (key event.journal.read); an archived event is still readable.
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Param from query string false "from this moment (RFC 3339), inclusive"
// @Param to query string false "up to this moment (RFC 3339), exclusive"
// @Param action query []string false "actions (team.hidden_changed) or groups (team); repeat for several" collectionFormat(multi)
// @Param objectType query string false "event, stage, team, participant, task, challenge, attempt, page, form, stand or staff"
// @Param objectId query string false "one object"
// @Param actorId query []string false "people who acted; repeat for several" collectionFormat(multi)
// @Param q query string false "the actor's name, the object, the reason or a fact contains this text"
// @Param sortDir query string false "desc (default, newest first) or asc"
// @Param cursor query string false "the NextCursor of the previous page; not used with page"
// @Param page query int false "numbered pages, from 1: the answer then carries Page, PageSize and Total instead of NextCursor"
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
	f.ObjectType = ctx.Query("objectType")
	if f.ObjectType != "" && !journalFilterPattern.MatchString(f.ObjectType) {
		response.AbortWithBadRequest(ctx)
		return
	}
	if f.Actions, ok = journalValues(ctx, "action"); !ok {
		return
	}
	for _, v := range f.Actions {
		if !journalFilterPattern.MatchString(v) {
			response.AbortWithBadRequest(ctx)
			return
		}
	}
	actors, ok := journalValues(ctx, "actorId")
	if !ok {
		return
	}
	for _, raw := range actors {
		id, parseErr := uuid.FromString(raw)
		if parseErr != nil {
			response.AbortWithBadRequest(ctx, parseErr)
			return
		}
		f.ActorIDs = append(f.ActorIDs, id)
	}
	if f.Search = strings.TrimSpace(ctx.Query("q")); utf8.RuneCountInString(f.Search) > journalMaxSearch {
		response.AbortWithBadRequest(ctx)
		return
	}
	switch ctx.Query("sortDir") {
	case "", "desc":
	case "asc":
		f.OldestFirst = true
	default:
		response.AbortWithBadRequest(ctx)
		return
	}
	var cursor uuid.UUID
	for name, target := range map[string]*uuid.UUID{"objectId": &f.ObjectID, "cursor": &cursor} {
		if raw := ctx.Query(name); raw != "" {
			if *target, err = uuid.FromString(raw); err != nil {
				response.AbortWithBadRequest(ctx, err)
				return
			}
		}
	}
	pageSize := 0
	if raw := ctx.Query("pageSize"); raw != "" {
		if pageSize, err = strconv.Atoi(raw); err != nil || pageSize < 1 || pageSize > journalMaxPageSize {
			response.AbortWithBadRequest(ctx)
			return
		}
	}
	if ctx.Query("page") != "" {
		page, parseErr := http_utils.GetOffsetPaginationParams(ctx)
		if parseErr != nil || page.PageSize > journalMaxPageSize || page.Page > math.MaxInt32/journalMaxPageSize {
			response.AbortWithBadRequest(ctx)
			return
		}
		f.Page, pageSize, cursor = page.Page, page.PageSize, uuid.Nil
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
	out := journalResponse{Items: make([]journalEntryResponse, 0, len(page.Items)), Total: page.Total}
	for _, v := range page.Items {
		out.Items = append(out.Items, journalEntryResponse{ID: v.ID, At: v.At, ActorID: nullableID(v.ActorID), ActorName: v.ActorName,
			Action: v.Action, ObjectType: v.ObjectType, ObjectID: nullableID(v.ObjectID), ObjectLabel: v.ObjectLabel,
			Before: objectOrEmpty(v.Before), After: objectOrEmpty(v.After), Reason: v.Reason})
	}
	for _, actor := range page.Actors {
		out.Actors = append(out.Actors, journalActorResponse(actor))
	}
	out.Labels = make(map[string]string, len(page.Labels))
	for id, label := range page.Labels {
		out.Labels[id.String()] = label
	}
	if page.NextCursor != uuid.Nil {
		next := page.NextCursor
		out.NextCursor = &next
	}
	if f.Page > 0 {
		out.Page, out.PageSize = f.Page, pageSize
	}
	response.AbortWithData(ctx, out)
}

// journalValues are the non-empty values of a repeated query parameter, at most journalMaxValues.
func journalValues(ctx *gin.Context, name string) ([]string, bool) {
	values := slices.DeleteFunc(ctx.QueryArray(name), func(v string) bool { return v == "" })
	if len(values) > journalMaxValues {
		response.AbortWithBadRequest(ctx)
		return nil, false
	}
	return values, true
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

// mayNamePeople says whether the reader may see the people of the event: only then the log names them.
func (h *Handler) mayNamePeople(ctx *gin.Context, eventID uuid.UUID) (bool, error) {
	return h.holds(ctx.Request.Context(), eventID, rights.EventParticipantsView)
}
