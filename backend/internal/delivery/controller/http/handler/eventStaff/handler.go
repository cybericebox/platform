// Package eventStaff serves the staff page of an event: who holds a role at the event, until when, through whom, and the
// invitations of addresses that are not here yet (access-control spec §6.4). The rules are the use case's; the route only
// names the keys the caller must hold at the event.
package eventStaff

import (
	"context"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/audit"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/middleware"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	utils "github.com/cybericebox/platform/backend/internal/delivery/controller/http/utils"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	eventStaffUseCase "github.com/cybericebox/platform/backend/internal/useCase/eventStaff"
)

type IUseCase interface {
	ListStaff(ctx context.Context, eventID uuid.UUID) (eventStaffUseCase.List, error)
	GrantStaff(ctx context.Context, eventID uuid.UUID, in eventStaffUseCase.GrantInput) (eventStaffUseCase.GrantResult, error)
	ChangeUntil(ctx context.Context, eventID, id uuid.UUID, until *time.Time) error
	RemoveStaff(ctx context.Context, eventID, id uuid.UUID) error
	SetHead(ctx context.Context, eventID uuid.UUID, in eventStaffUseCase.HeadInput) (eventStaffUseCase.HeadResult, error)
	// RequireStaff answers whether the caller holds the keys of the level at the event.
	RequireStaff(ctx context.Context, eventID uuid.UUID, level eventStaffUseCase.Level) error
}

type IProtection interface {
	RequirePermission(rbac.Permission) gin.HandlerFunc
	Route(decl authz.Decl, legacy gin.HandlerFunc) gin.HandlerFunc
}

type Handler struct {
	useCase IUseCase
	prot    IProtection
}

func New(useCase IUseCase, prot IProtection) *Handler { return &Handler{useCase, prot} }

// Init mounts the routes under /events/:id/manage/staff. The route declares the keys; the use case checks them at the
// event of the path, the delegation rule against the body and the row, and the rules of the owner and of the person. A
// change needs a confirmation (routerights) and an event that is not archived (taking a role away stays open on an archived event).
func (h *Handler) Init(r *gin.RouterGroup) {
	scope := authz.SourceEventParam("id")
	read := h.prot.Route(authz.AnyOf(scope, authz.EventStaffRead, authz.EventsRead), nil)
	update := h.prot.Route(authz.AnyOf(scope, authz.EventStaffUpdate, authz.EventsStaffUpdate), nil)
	remove := h.prot.Route(authz.AnyOf(scope, authz.EventStaffDelete, authz.EventsStaffDelete), nil)

	transfer := h.prot.Route(authz.AnyOf(scope, authz.EventOwnerTransfer, authz.EventsOwnerTransfer), nil)
	head := r.Group("events/:id/manage/head", h.prot.RequirePermission(rbac.PermSelf))
	head.PUT("", transfer, h.requireHeadTransfer, h.writable, h.setHead)

	staff := r.Group("events/:id/manage/staff", h.prot.RequirePermission(rbac.PermSelf))
	staff.GET("", read, h.requireStaffRead, h.list)
	staff.POST("", update, h.requireStaffUpdate, h.writable, h.grant)
	staff.PATCH(":staffID", update, h.requireStaffUpdate, h.writable, h.changeUntil)
	staff.DELETE(":staffID", remove, h.requireStaffDelete, h.writable, h.remove)
}

// requireStaffRead, requireStaffUpdate and requireStaffDelete are the layer of the route that holds the keys of the
// declaration at the event of the path, in every AUTHZ_MODE: the staff page is decided by the grants of the database
// (the owner's grant is mirrored from event_managers), not by today's platform permission.
func (h *Handler) requireStaffRead(c *gin.Context) { h.requireStaff(c, eventStaffUseCase.LevelRead) }
func (h *Handler) requireStaffUpdate(c *gin.Context) {
	h.requireStaff(c, eventStaffUseCase.LevelUpdate)
}
func (h *Handler) requireStaffDelete(c *gin.Context) {
	h.requireStaff(c, eventStaffUseCase.LevelDelete)
}

func (h *Handler) requireHeadTransfer(c *gin.Context) {
	h.requireStaff(c, eventStaffUseCase.LevelTransfer)
}

func (h *Handler) requireStaff(c *gin.Context, level eventStaffUseCase.Level) {
	id, ok := param(c, "id")
	if !ok {
		return
	}
	if err := h.useCase.RequireStaff(c.Request.Context(), id, level); err != nil {
		response.AbortWithError(c, err)
	}
}

// writable refuses a change of the staff of an archived event; taking a role away is exempt (middleware revocations).
func (h *Handler) writable(c *gin.Context) {
	id, ok := param(c, "id")
	if !ok {
		return
	}
	middleware.RequireEventWritable(c, h.useCase, id)
}

type itemResponse struct {
	ID          uuid.UUID  `json:"ID"`
	Kind        string     `json:"Kind"`
	UserID      *uuid.UUID `json:"UserID"`
	Email       string     `json:"Email"`
	FirstName   string     `json:"FirstName"`
	LastName    string     `json:"LastName"`
	GroupID     *uuid.UUID `json:"GroupID"`
	GroupName   string     `json:"GroupName"`
	Role        string     `json:"Role"`
	Until       *time.Time `json:"Until"`
	GrantedBy   *uuid.UUID `json:"GrantedBy"`
	GrantedAt   time.Time  `json:"GrantedAt"`
	Expired     bool       `json:"Expired"`
	Pending     bool       `json:"Pending"`
	Mailed      bool       `json:"Mailed"`
	ValidUntil  *time.Time `json:"ValidUntil"`
	Effect      string     `json:"Effect"`
	Removable   bool       `json:"Removable"`
	ChangeUntil bool       `json:"ChangeUntil"`
	Self        bool       `json:"Self"`
}

type roleResponse struct {
	Role      string `json:"Role"`
	Grantable bool   `json:"Grantable"`
	Effect    string `json:"Effect"`
}

type listResponse struct {
	// Mode is the AUTHZ_MODE of the platform: gate, compare or keys.
	Mode string `json:"Mode"`
	// JuryDecides: the event has a live jury, so only its holders decide the cases of fair play.
	JuryDecides bool `json:"JuryDecides"`
	// CanChange: the caller may give roles at this event.
	CanChange bool `json:"CanChange"`
	// CanTransferHead: the caller may pass the role of the head on.
	CanTransferHead bool `json:"CanTransferHead"`
	// NeedsSecondFactor: the caller holds the right to give roles, and it waits for a second factor.
	NeedsSecondFactor bool           `json:"NeedsSecondFactor"`
	Roles             []roleResponse `json:"Roles"`
	Items             []itemResponse `json:"Items"`
}

type grantRequest struct {
	// Email or UserID (the account chosen from the search), exactly one. With UserID the answer carries no address.
	Email  string     `json:"Email"`
	UserID uuid.UUID  `json:"UserID"`
	Role   string     `json:"Role" binding:"required"`
	Until  *time.Time `json:"Until"`
}

type grantResponse struct {
	Email string     `json:"Email"`
	Role  string     `json:"Role"`
	Until *time.Time `json:"Until"`
}

type untilRequest struct {
	Until *time.Time `json:"Until"`
}

func param(c *gin.Context, name string) (uuid.UUID, bool) {
	id, err := uuid.FromString(c.Param(name))
	if err != nil {
		response.AbortWithBadRequest(c, err)
		return uuid.Nil, false
	}
	return id, true
}

type headRequest struct {
	// Email or UserID (the account chosen from the search), exactly one. With UserID the answer carries no address.
	Email  string    `json:"Email"`
	UserID uuid.UUID `json:"UserID"`
	// Reason is required when somebody else than the head changes it.
	Reason string `json:"Reason"`
}

type headResponse struct {
	Email string `json:"Email"`
	// Pending: an invitation waits, the current head stays until the address signs in.
	Pending bool `json:"Pending"`
}

// setHead godoc
// @Summary  Make the person with an e-mail address the one owner of the event
// @Description An account that can hold access becomes the owner at once; any other address gets an invitation (valid 14 days) and the current owner stays until it signs in. The former owner leaves the team.
// @Tags     events
// @Accept   json
// @Produce  json
// @Param    id    path  string       true  "event"
// @Param    body  body  headRequest  true  "the new owner"
// @Success  200  {object}  response.Response{data=headResponse}
// @Failure  403  {object}  response.Response
// @Failure  409  {object}  response.Response
// @Router   /events/{id}/manage/head [put]
func (h *Handler) setHead(c *gin.Context) {
	eventID, ok := param(c, "id")
	if !ok {
		return
	}
	var req headRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(c, err)
		return
	}
	if err := utils.OnePerson(req.Email, req.UserID); err != nil {
		response.AbortWithBadRequest(c, err)
		return
	}
	res, err := h.useCase.SetHead(c.Request.Context(), eventID, eventStaffUseCase.HeadInput{Email: req.Email, UserID: req.UserID, Reason: req.Reason})
	if err != nil {
		response.AbortWithError(c, err)
		return
	}
	// A chosen account is named by its id; its address is not the caller's to learn.
	if !req.UserID.IsNil() {
		audit.AddCreated(c, "user", req.UserID.String())
		res.Email = ""
	}
	response.AbortWithData(c, headResponse{Email: res.Email, Pending: res.Pending})
}

// list godoc
// @Summary  The staff of an event: who holds which role, until when, personally or through a group, and the invitations that wait
// @Description Effect of a row is "now" when the role already acts and "later" when it is stored and acts when AUTHZ_MODE is keys; JuryDecides says that the event has a jury, so only its holders decide the cases of fair play.
// @Tags     events
// @Produce  json
// @Param    id  path  string  true  "event"
// @Success  200  {object}  response.Response{data=listResponse}
// @Failure  403  {object}  response.Response
// @Router   /events/{id}/manage/staff [get]
func (h *Handler) list(c *gin.Context) {
	eventID, ok := param(c, "id")
	if !ok {
		return
	}
	l, err := h.useCase.ListStaff(c.Request.Context(), eventID)
	if err != nil {
		response.AbortWithError(c, err)
		return
	}
	out := listResponse{Mode: l.Mode, JuryDecides: l.JuryDecides, CanChange: l.CanChange, CanTransferHead: l.CanTransferHead,
		NeedsSecondFactor: l.NeedsSecondFactor,
		Roles:             make([]roleResponse, 0, len(l.Roles)), Items: make([]itemResponse, 0, len(l.Items))}
	for _, r := range l.Roles {
		out.Roles = append(out.Roles, roleResponse{Role: string(r.Role), Grantable: r.Grantable, Effect: r.Effect})
	}
	for _, i := range l.Items {
		out.Items = append(out.Items, itemResponse{ID: i.ID, Kind: i.Kind, UserID: i.UserID, Email: i.Email, FirstName: i.FirstName,
			LastName: i.LastName, GroupID: i.GroupID, GroupName: i.GroupName, Role: string(i.Role), Until: i.Until, GrantedBy: i.GrantedBy,
			GrantedAt: i.GrantedAt, Expired: i.Expired, Pending: i.Pending, Mailed: i.Mailed, ValidUntil: i.ValidUntil, Effect: i.Effect,
			Removable: i.Removable, ChangeUntil: i.ChangeUntil, Self: i.Self})
	}
	response.AbortWithData(c, out)
}

// grant godoc
// @Summary  Give a role of the event to the person with an e-mail address
// @Description The role is given at once when the address belongs to an account that can hold access, otherwise as an invitation that becomes the grant when this address signs in (valid 14 days). The answer is the same in both cases.
// @Tags     events
// @Accept   json
// @Produce  json
// @Param    id    path  string        true  "event"
// @Param    body  body  grantRequest  true  "the address, the role, the end"
// @Success  200  {object}  response.Response{data=grantResponse}
// @Failure  403  {object}  response.Response
// @Failure  409  {object}  response.Response
// @Router   /events/{id}/manage/staff [post]
func (h *Handler) grant(c *gin.Context) {
	eventID, ok := param(c, "id")
	if !ok {
		return
	}
	var req grantRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(c, err)
		return
	}
	if err := utils.OnePerson(req.Email, req.UserID); err != nil {
		response.AbortWithBadRequest(c, err)
		return
	}
	res, err := h.useCase.GrantStaff(c.Request.Context(), eventID, eventStaffUseCase.GrantInput{Email: req.Email, UserID: req.UserID, Role: req.Role, Until: req.Until})
	if err != nil {
		response.AbortWithError(c, err)
		return
	}
	// Given by address: the person is not named, only the role.
	audit.AddCreated(c, "role", string(res.Role))
	// A chosen account is named by its id; its address is not the caller's to learn.
	if !req.UserID.IsNil() {
		audit.AddCreated(c, "user", req.UserID.String())
		res.Email = ""
	}
	response.AbortWithData(c, grantResponse{Email: res.Email, Role: string(res.Role), Until: res.Until})
}

// changeUntil godoc
// @Summary  Change the end of a grant or of an invitation (null: no end)
// @Tags     events
// @Accept   json
// @Produce  json
// @Param    id       path  string        true  "event"
// @Param    staffID  path  string        true  "grant or invitation"
// @Param    body     body  untilRequest  true  "the end"
// @Success  200  {object}  response.Response
// @Failure  403  {object}  response.Response
// @Failure  404  {object}  response.Response
// @Router   /events/{id}/manage/staff/{staffID} [patch]
func (h *Handler) changeUntil(c *gin.Context) {
	eventID, ok := param(c, "id")
	if !ok {
		return
	}
	id, ok := param(c, "staffID")
	if !ok {
		return
	}
	var req untilRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(c, err)
		return
	}
	if err := h.useCase.ChangeUntil(c.Request.Context(), eventID, id, req.Until); err != nil {
		response.AbortWithError(c, err)
		return
	}
	response.AbortWithSuccess(c)
}

// remove godoc
// @Summary  Take a role away from a person, or withdraw an invitation
// @Tags     events
// @Param    id       path  string  true  "event"
// @Param    staffID  path  string  true  "grant or invitation"
// @Success  200  {object}  response.Response
// @Failure  403  {object}  response.Response
// @Failure  404  {object}  response.Response
// @Router   /events/{id}/manage/staff/{staffID} [delete]
func (h *Handler) remove(c *gin.Context) {
	eventID, ok := param(c, "id")
	if !ok {
		return
	}
	id, ok := param(c, "staffID")
	if !ok {
		return
	}
	if err := h.useCase.RemoveStaff(c.Request.Context(), eventID, id); err != nil {
		response.AbortWithError(c, err)
		return
	}
	response.AbortWithSuccess(c)
}
