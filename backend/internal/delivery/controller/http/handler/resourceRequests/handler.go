// Package resourceRequests is the one list of the requests for resources; the decisions stay on the routes of each kind.
package resourceRequests

import (
	"context"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	exerciseUseCase "github.com/cybericebox/platform/backend/internal/useCase/exercise"
	calendarUseCase "github.com/cybericebox/platform/backend/internal/useCase/resourceCalendar"
	requestsUseCase "github.com/cybericebox/platform/backend/internal/useCase/resourceRequests"
)

type (
	IUseCase interface {
		ResourceRequests(ctx context.Context, f requestsUseCase.Filter) (requestsUseCase.Page, error)
		ResourceRequest(ctx context.Context, kind string, id uuid.UUID) (requestsUseCase.Card, error)
	}

	IProtection interface {
		RequirePermission(required rbac.Permission) gin.HandlerFunc
		Route(decl authz.Decl, legacy gin.HandlerFunc) gin.HandlerFunc
	}

	Handler struct {
		useCase IUseCase
		prot    IProtection
	}

	// itemResponse: Asked* are null when the change asks no new size; From and To are null for machines; Fits is null
	// for a decided request and when the room cannot be measured.
	itemResponse struct {
		ID                 uuid.UUID  `json:"ID"`
		Kind               string     `json:"Kind" enums:"reservation_change,machines"`
		Status             string     `json:"Status" enums:"pending,approved,rejected"`
		SubjectType        string     `json:"SubjectType" enums:"event,module"`
		SubjectID          uuid.UUID  `json:"SubjectID"`
		SubjectName        string     `json:"SubjectName"`
		RequestedByName    string     `json:"RequestedByName"`
		RequestedAt        time.Time  `json:"RequestedAt"`
		AskedCPUMillicores *int64     `json:"AskedCPUMillicores"`
		AskedMemoryBytes   *int64     `json:"AskedMemoryBytes"`
		From               *time.Time `json:"From"`
		To                 *time.Time `json:"To"`
		// DatesAsked: the change asks a new start or end; false for machines.
		DatesAsked bool  `json:"DatesAsked"`
		Fits       *bool `json:"Fits"`
	}

	pageResponse struct {
		Items []itemResponse `json:"Items"`
		Total int            `json:"Total"`
	}

	amountResponse struct {
		CPUMillicores int64 `json:"CPUMillicores"`
		MemoryBytes   int64 `json:"MemoryBytes"`
	}

	changeResponse struct {
		Size        *amountResponse `json:"Size"`
		Dynamic     *amountResponse `json:"Dynamic"`
		WindowStart *time.Time      `json:"WindowStart"`
		WindowEnd   *time.Time      `json:"WindowEnd"`
		CurrentSize amountResponse  `json:"CurrentSize"`
		CurrentFrom time.Time       `json:"CurrentFrom"`
		CurrentTo   time.Time       `json:"CurrentTo"`
	}

	deviceResponse struct {
		DeviceID      uuid.UUID `json:"DeviceID"`
		Name          string    `json:"Name"`
		Blocks        int       `json:"Blocks"`
		CPUMillicores int64     `json:"CPUMillicores"`
		MemoryBytes   int64     `json:"MemoryBytes"`
	}

	machinesResponse struct {
		Requested []deviceResponse `json:"Requested"`
		Approved  []deviceResponse `json:"Approved"`
	}

	overlapResponse struct {
		EventID       *uuid.UUID `json:"EventID"`
		EventName     string     `json:"EventName"`
		From          time.Time  `json:"From"`
		To            time.Time  `json:"To"`
		CPUMillicores int64      `json:"CPUMillicores"`
		MemoryBytes   int64      `json:"MemoryBytes"`
	}

	roomResponse struct {
		Fits                 bool              `json:"Fits"`
		UnplacedTeams        int               `json:"UnplacedTeams"`
		MissingCPUMillicores int64             `json:"MissingCPUMillicores"`
		MissingMemoryBytes   int64             `json:"MissingMemoryBytes"`
		From                 *time.Time        `json:"From"`
		To                   *time.Time        `json:"To"`
		Overlaps             []overlapResponse `json:"Overlaps"`
	}

	cardResponse struct {
		itemResponse
		Reason        string            `json:"Reason"`
		DecisionNote  string            `json:"DecisionNote"`
		DecidedByName string            `json:"DecidedByName"`
		DecidedAt     *time.Time        `json:"DecidedAt"`
		Change        *changeResponse   `json:"Change"`
		Machines      *machinesResponse `json:"Machines"`
		Resources     *roomResponse     `json:"Resources"`
	}
)

func New(useCase IUseCase, prot IProtection) *Handler { return &Handler{useCase: useCase, prot: prot} }

// Init hangs the routes on the shared API router group. The table of rights opens them to whoever holds the right of
// either kind; the use case gives only the kinds the person has the right of.
func (h *Handler) Init(router *gin.RouterGroup) {
	g := router.Group("resource-requests")
	read := h.prot.Route(authz.AnyOf(authz.SourcePlatform, authz.InfrastructureRead), h.prot.RequirePermission(rbac.PermSelf))
	g.GET("", read, h.list)
	g.GET(":kind/:requestID", read, h.get)
}

// list godoc
// @Summary  The requests for resources of the kinds the caller may decide
// @Tags     resource-requests
// @Produce  json
// @Param    kind      query     string  false  "reservation_change or machines; absent: both"
// @Param    status    query     string  false  "pending, approved or rejected; absent: all"
// @Param    sortBy    query     string  false  "requestedAt (default), subject, requester, kind, status, asked or fits"
// @Param    sortDir   query     string  false  "asc or desc (default)"
// @Param    page      query     int     false  "1-based"
// @Param    pageSize  query     int     false  "default 50, max 200"
// @Success  200       {object}  response.Response{data=pageResponse}
// @Failure  400       {object}  response.Response
// @Router   /resource-requests [get]
func (h *Handler) list(ctx *gin.Context) {
	f := requestsUseCase.Filter{Kind: ctx.Query("kind"), Status: ctx.Query("status")}
	switch f.Kind {
	case "", requestsUseCase.KindReservationChange, requestsUseCase.KindMachines:
	default:
		response.AbortWithBadRequest(ctx)
		return
	}
	switch f.Status {
	case "", requestsUseCase.StatusPending, requestsUseCase.StatusApproved, requestsUseCase.StatusRejected:
	default:
		response.AbortWithBadRequest(ctx)
		return
	}
	f.SortBy = ctx.Query("sortBy")
	switch f.SortBy {
	case "", requestsUseCase.SortRequestedAt, requestsUseCase.SortSubject, requestsUseCase.SortRequester,
		requestsUseCase.SortKind, requestsUseCase.SortStatus, requestsUseCase.SortAsked, requestsUseCase.SortFits:
	default:
		response.AbortWithBadRequest(ctx)
		return
	}
	switch ctx.Query("sortDir") {
	case "", "desc":
	case "asc":
		f.Ascending = true
	default:
		response.AbortWithBadRequest(ctx)
		return
	}
	for name, into := range map[string]*int{"page": &f.Page, "pageSize": &f.PageSize} {
		if raw := ctx.Query(name); raw != "" {
			n, err := strconv.Atoi(raw)
			if err != nil || n < 1 {
				response.AbortWithBadRequest(ctx)
				return
			}
			*into = n
		}
	}
	page, err := h.useCase.ResourceRequests(ctx.Request.Context(), f)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	out := pageResponse{Items: make([]itemResponse, 0, len(page.Items)), Total: page.Total}
	for _, item := range page.Items {
		out.Items = append(out.Items, toItem(item))
	}
	response.AbortWithData(ctx, out)
}

// get godoc
// @Summary  One request for resources with whether there is room for it; it is decided on the routes of its kind
// @Tags     resource-requests
// @Produce  json
// @Param    kind       path      string  true  "reservation_change or machines"
// @Param    requestID  path      string  true  "request ID"
// @Success  200        {object}  response.Response{data=cardResponse}
// @Router   /resource-requests/{kind}/{requestID} [get]
func (h *Handler) get(ctx *gin.Context) {
	kind := ctx.Param("kind")
	id, err := uuid.FromString(ctx.Param("requestID"))
	if err != nil || (kind != requestsUseCase.KindReservationChange && kind != requestsUseCase.KindMachines) {
		response.AbortWithBadRequest(ctx)
		return
	}
	card, err := h.useCase.ResourceRequest(ctx.Request.Context(), kind, id)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, toCard(card))
}

func toItem(v requestsUseCase.Item) itemResponse {
	out := itemResponse{
		ID: v.ID, Kind: v.Kind, Status: v.Status, SubjectType: v.SubjectType, SubjectID: v.SubjectID, SubjectName: v.SubjectName,
		RequestedByName: v.RequestedByName, RequestedAt: v.RequestedAt, From: v.From, To: v.To, DatesAsked: v.DatesAsked, Fits: v.Fits,
	}
	if v.Asked != nil {
		cpu, memory := v.Asked.CPUMillicores, v.Asked.MemoryBytes
		out.AskedCPUMillicores, out.AskedMemoryBytes = &cpu, &memory
	}
	return out
}

func toAmount(a calendarUseCase.Amount) amountResponse {
	return amountResponse{CPUMillicores: a.CPUMillicores, MemoryBytes: a.MemoryBytes}
}

func toAmountPtr(a *calendarUseCase.Amount) *amountResponse {
	if a == nil {
		return nil
	}
	out := toAmount(*a)
	return &out
}

func toDevices(in []exerciseUseCase.ElevationDevice) []deviceResponse {
	out := make([]deviceResponse, 0, len(in))
	for _, d := range in {
		out = append(out, deviceResponse{DeviceID: d.DeviceID, Name: d.Name, Blocks: d.Blocks, CPUMillicores: d.CPUMillicores, MemoryBytes: d.MemoryBytes})
	}
	return out
}

func toCard(v requestsUseCase.Card) cardResponse {
	out := cardResponse{itemResponse: toItem(v.Item), Reason: v.Reason, DecisionNote: v.DecisionNote, DecidedByName: v.DecidedByName, DecidedAt: v.DecidedAt}
	if c := v.Change; c != nil {
		out.Change = &changeResponse{
			Size: toAmountPtr(c.Size), Dynamic: toAmountPtr(c.Dynamic), WindowStart: c.WindowStart, WindowEnd: c.WindowEnd,
			CurrentSize: toAmount(c.CurrentSize), CurrentFrom: c.CurrentFrom, CurrentTo: c.CurrentTo,
		}
	}
	if m := v.Machines; m != nil {
		out.Machines = &machinesResponse{Requested: toDevices(m.Requested), Approved: toDevices(m.Approved)}
	}
	if r := v.Room; r != nil {
		room := &roomResponse{
			Fits: r.Fits, UnplacedTeams: r.UnplacedTeams, MissingCPUMillicores: r.Missing.CPUMillicores,
			MissingMemoryBytes: r.Missing.MemoryBytes, Overlaps: make([]overlapResponse, 0, len(r.Overlaps)),
		}
		if !r.From.IsZero() {
			room.From, room.To = &r.From, &r.To
		}
		for _, o := range r.Overlaps {
			room.Overlaps = append(room.Overlaps, overlapResponse{
				EventID: o.EventID, EventName: o.EventName, From: o.From, To: o.To, CPUMillicores: o.Size.CPUMillicores, MemoryBytes: o.Size.MemoryBytes,
			})
		}
		out.Resources = room
	}
	return out
}
