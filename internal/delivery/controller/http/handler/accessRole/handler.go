// Package accessRole serves the roles of the access model: the catalogue of rights, what the caller holds, the roles as
// data and the grants that give them. The rules are the use case's; the routes name the keys of their side.
package accessRole

import (
	"context"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/backend/internal/authz"
	"github.com/cybericebox/backend/internal/authz/rights"
	"github.com/cybericebox/backend/internal/delivery/controller/http/middleware"
	"github.com/cybericebox/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/backend/internal/delivery/controller/http/routerights"
	"github.com/cybericebox/backend/internal/model"
	"github.com/cybericebox/backend/internal/model/rbac"
	secondFactorModel "github.com/cybericebox/backend/internal/model/secondFactor"
	accessUseCase "github.com/cybericebox/backend/internal/useCase/access"
	eventStaffUseCase "github.com/cybericebox/backend/internal/useCase/eventStaff"
)

type IUseCase interface {
	MyRights(ctx context.Context) (accessUseCase.Mine, error)
	LeaveAccessGrant(ctx context.Context, id uuid.UUID) error
	ListModuleRoles(ctx context.Context, moduleID uuid.UUID) ([]accessUseCase.Role, error)
	PersonAccessGrants(ctx context.Context, userID uuid.UUID) ([]accessUseCase.PersonGrant, error)
	AccessJournal(ctx context.Context, f accessUseCase.JournalFilter) (accessUseCase.Journal, error)
	GrantStaff(ctx context.Context, eventID uuid.UUID, in eventStaffUseCase.GrantInput) (eventStaffUseCase.GrantResult, error)
	ListAccessRoles(ctx context.Context, eventID uuid.UUID) ([]accessUseCase.Role, error)
	CreateAccessRole(ctx context.Context, eventID uuid.UUID, in accessUseCase.RoleInput) (accessUseCase.Role, error)
	UpdateAccessRole(ctx context.Context, eventID uuid.UUID, key string, in accessUseCase.RoleInput) (accessUseCase.Role, error)
	DeleteAccessRole(ctx context.Context, eventID uuid.UUID, key string) error
	ListAccessGrants(ctx context.Context, o accessUseCase.Object) ([]accessUseCase.Grant, error)
	GrantAccessRole(ctx context.Context, o accessUseCase.Object, in accessUseCase.GrantInput) (uuid.UUID, error)
	RevokeAccessGrant(ctx context.Context, o accessUseCase.Object, id uuid.UUID) error
	UpdateModuleGrant(ctx context.Context, moduleID, grantID uuid.UUID, in accessUseCase.GrantPatch) (uuid.UUID, error)
	GrantOnModules(ctx context.Context, moduleIDs []uuid.UUID, in accessUseCase.GrantInput) ([]accessUseCase.ModuleGrantResult, error)
	SetModuleAuthor(ctx context.Context, moduleID uuid.UUID, email string) error
	RequireEventWritable(ctx context.Context, eventID uuid.UUID) error
	RequireAccessRight(ctx context.Context, o accessUseCase.Object, right rights.Right) error
}

type IProtection interface {
	RequirePermission(rbac.Permission) gin.HandlerFunc
	Route(decl authz.Decl, legacy gin.HandlerFunc) gin.HandlerFunc
	RequireStepUp(maxAge time.Duration, requireFactor bool) gin.HandlerFunc
}

// grantsPerMinute is how many roles one person gives in a minute on the platform or on modules.
const grantsPerMinute = 20

type Handler struct {
	useCase IUseCase
	prot    IProtection
	// fullStepUp is the confirmation asked for giving full access: with a second factor.
	fullStepUp gin.HandlerFunc
}

func New(useCase IUseCase, prot IProtection) *Handler { return &Handler{useCase: useCase, prot: prot} }

// Init mounts the routes. Every change needs a confirmation (a step-up) and, at an event, an event that is not archived
// (taking a role away stays open).
func (h *Handler) Init(r *gin.RouterGroup) {
	self := h.prot.Route(authz.OwnData(), nil)
	signedIn := h.prot.RequirePermission(rbac.PermSelf)
	stepUp := h.prot.RequireStepUp(secondFactorModel.StepUpWindow, false)
	h.fullStepUp = h.prot.RequireStepUp(secondFactorModel.StepUpWindow, true)

	me := r.Group("access", signedIn)
	me.GET("rights", self, h.catalogue)
	me.GET("me", self, h.mine)
	me.DELETE("me/grants/:grantID", self, stepUp, h.leave)

	platform := func(keys ...authz.Key) gin.HandlerFunc {
		return h.prot.Route(authz.AnyOf(authz.SourcePlatform, keys...), nil)
	}
	roles := r.Group("access/roles", signedIn)
	roles.GET("", platform(authz.AccessGrantsRead), h.requireRead, h.listRoles)
	roles.POST("", platform(authz.RolesManage), h.requireManage, stepUp, h.createRole)
	roles.PATCH(":key", platform(authz.RolesManage), h.requireManage, stepUp, h.updateRole)
	roles.DELETE(":key", platform(authz.RolesManage), h.requireManage, stepUp, h.deleteRole)

	byAddress := middleware.RateLimitPerUser(grantsPerMinute, time.Minute)
	grants := r.Group("access/grants", signedIn)
	grants.GET("", platform(authz.AccessGrantsRead), h.requireRead, h.listGrants)
	grants.POST("", platform(authz.AccessGrantsCreate), h.requireManage, byAddress, stepUp, h.grant)
	grants.DELETE(":grantID", platform(authz.AccessGrantsDelete), h.requireManage, stepUp, h.revoke)

	journal := r.Group("access/journal", signedIn)
	journal.GET("", platform(authz.AccessAuditRead), h.requireRead, h.journal)
	person := r.Group("users/:userID/grants", signedIn)
	person.GET("", platform(authz.AccessGrantsRead), h.requireRead, h.personGrants)

	scope := authz.SourceEventParam("id")
	read := h.prot.Route(authz.AnyOf(scope, authz.EventStaffRead, authz.EventsRead), nil)
	update := h.prot.Route(authz.AnyOf(scope, authz.EventStaffUpdate, authz.EventsStaffUpdate), nil)
	remove := h.prot.Route(authz.AnyOf(scope, authz.EventStaffDelete, authz.EventsStaffDelete), nil)
	event := r.Group("events/:id/manage", signedIn)
	event.GET("roles", read, h.requireRead, h.listRoles)
	event.POST("roles", update, h.requireManage, h.writable, stepUp, h.createRole)
	event.PATCH("roles/:key", update, h.requireManage, h.writable, stepUp, h.updateRole)
	event.DELETE("roles/:key", remove, h.requireManage, h.writable, stepUp, h.deleteRole)
	event.GET("grants", read, h.requireRead, h.listGrants)
	event.POST("grants", update, h.requireManage, h.writable, stepUp, h.grant)
	event.DELETE("grants/:grantID", remove, h.requireManage, h.writable, stepUp, h.revoke)

	module := h.prot.Route(authz.AnyOf(authz.SourceObject("exercise"), authz.ExercisesAudiencesUpdate), nil)
	moduleRoles := r.Group("exercises/:id/roles", signedIn)
	moduleRoles.GET("", module, h.requireRead, h.moduleRoles)
	modules := r.Group("exercises/:id/grants", signedIn)
	modules.GET("", module, h.requireRead, h.listGrants)
	modules.POST("", module, h.requireManage, byAddress, stepUp, h.grant)
	modules.PATCH(":grantID", module, h.requireManage, stepUp, h.updateModuleGrant)
	modules.DELETE(":grantID", module, h.requireManage, stepUp, h.revoke)
	// No single module in the path: the right is held somewhere, and every module is checked by the rule of its own grant.
	r.POST("exercises/bulk/grants", signedIn, module, byAddress, stepUp, h.grantOnModules)
	r.PUT("exercises/:id/owner", signedIn, module, h.requireManage, stepUp, h.setModuleAuthor)
}

// requireRead and requireManage are the layer of a route that asks the right of its line in the table of rights, on
// the object of the path, in every AUTHZ_MODE: these routes are new and decided by the roles themselves. The use case
// checks again, together with the rules that depend on the body and the row.
func (h *Handler) requireRead(c *gin.Context)   { h.require(c) }
func (h *Handler) requireManage(c *gin.Context) { h.require(c) }

func (h *Handler) require(c *gin.Context) {
	need, listed := routerights.Of(c.Request.Method, c.FullPath())
	o, ok := object(c)
	if !ok {
		return
	}
	if !listed || len(need.Any) != 1 {
		response.AbortWithError(c, model.ErrPlatform.WithMessage("The route names no right").Err())
		return
	}
	if err := h.useCase.RequireAccessRight(c.Request.Context(), o, need.Any[0]); err != nil {
		response.AbortWithError(c, err)
	}
}

func (h *Handler) writable(c *gin.Context) {
	id, ok := param(c, "id")
	if !ok {
		return
	}
	middleware.RequireEventWritable(c, h.useCase, id)
}

func param(c *gin.Context, name string) (uuid.UUID, bool) {
	id, err := uuid.FromString(c.Param(name))
	if err != nil {
		response.AbortWithBadRequest(c, err)
		return uuid.Nil, false
	}
	return id, true
}

// isModulePath tells the routes of a module from those of an event: both name their object :id.
func isModulePath(c *gin.Context) bool { return strings.Contains(c.FullPath(), "/exercises/") }

// object is what the path of the request names: a module, an event, or everything.
func object(c *gin.Context) (accessUseCase.Object, bool) {
	if c.Param("id") == "" {
		return accessUseCase.Object{}, true
	}
	id, ok := param(c, "id")
	if !ok {
		return accessUseCase.Object{}, false
	}
	if isModulePath(c) {
		return accessUseCase.Object{ModuleID: id}, true
	}
	return accessUseCase.Object{EventID: id}, true
}

type rightResponse struct {
	Right  string `json:"Right"`
	Object string `json:"Object"`
	// Section is the part of the screen of roles the right belongs to.
	Section      string   `json:"Section"`
	AllOnly      bool     `json:"AllOnly"`
	Requires     []string `json:"Requires"`
	SecondFactor bool     `json:"SecondFactor"`
	Dangerous    bool     `json:"Dangerous"`
}

func names(rs []rights.Right) []string {
	out := make([]string, len(rs))
	for i, r := range rs {
		out[i] = string(r)
	}
	return out
}

var classNames = map[rights.Class]string{rights.ClassPlatform: "platform", rights.ClassEvent: "event", rights.ClassModule: "module"}

// catalogue godoc
// @Summary  Every right of the platform, with what it requires
// @Tags     access
// @Produce  json
// @Success  200  {object}  response.Response{data=[]rightResponse}
// @Router   /access/rights [get]
func (h *Handler) catalogue(c *gin.Context) {
	specs := rights.Catalogue()
	out := make([]rightResponse, len(specs))
	for i, s := range specs {
		out[i] = rightResponse{Right: string(s.Right), Object: classNames[s.Class], Section: rights.Section(s.Right), AllOnly: s.AllOnly, Requires: names(s.Requires),
			SecondFactor: s.RequiresSecondFactor, Dangerous: s.Dangerous()}
	}
	response.AbortWithData(c, out)
}

type heldResponse struct {
	// Name of the event or the module.
	Name     string   `json:"Name,omitempty"`
	Active   []string `json:"Active"`
	Inactive []string `json:"Inactive"`
}

type ownGrantResponse struct {
	ID       uuid.UUID  `json:"ID"`
	Role     string     `json:"Role"`
	EventID  *uuid.UUID `json:"EventID"`
	ModuleID *uuid.UUID `json:"ModuleID"`
}

type mineResponse struct {
	All     heldResponse               `json:"All"`
	Events  map[uuid.UUID]heldResponse `json:"Events"`
	Modules map[uuid.UUID]heldResponse `json:"Modules"`
	Own     []ownGrantResponse         `json:"Own"`
}

func heldOf(h accessUseCase.Held) heldResponse {
	return heldResponse{Name: h.Name, Active: names(h.Active), Inactive: names(h.Inactive)}
}

// mine godoc
// @Summary  What the caller holds: rights that act, rights that wait for a second factor, and the roles given to them
// @Tags     access
// @Produce  json
// @Success  200  {object}  response.Response{data=mineResponse}
// @Router   /access/me [get]
func (h *Handler) mine(c *gin.Context) {
	m, err := h.useCase.MyRights(c.Request.Context())
	if err != nil {
		response.AbortWithError(c, err)
		return
	}
	out := mineResponse{All: heldOf(m.All), Events: map[uuid.UUID]heldResponse{}, Modules: map[uuid.UUID]heldResponse{}, Own: []ownGrantResponse{}}
	for id, v := range m.Events {
		out.Events[id] = heldOf(v)
	}
	for id, v := range m.Modules {
		out.Modules[id] = heldOf(v)
	}
	for _, g := range m.Own {
		out.Own = append(out.Own, ownGrantResponse{ID: g.ID, Role: g.Role, EventID: g.EventID, ModuleID: g.ModuleID})
	}
	c.Header("Cache-Control", "private, no-store")
	response.AbortWithData(c, out)
}

// leave godoc
// @Summary  Give up a role given to the caller
// @Tags     access
// @Param    grantID  path  string  true  "grant"
// @Success  200  {object}  response.Response
// @Failure  409  {object}  response.Response
// @Router   /access/me/grants/{grantID} [delete]
func (h *Handler) leave(c *gin.Context) {
	id, ok := param(c, "grantID")
	if !ok {
		return
	}
	if err := h.useCase.LeaveAccessGrant(c.Request.Context(), id); err != nil {
		response.AbortWithError(c, err)
		return
	}
	response.AbortWithSuccess(c)
}

type roleResponse struct {
	Key         string     `json:"Key"`
	Name        string     `json:"Name"`
	Description string     `json:"Description"`
	Kind        string     `json:"Kind"`
	EventID     *uuid.UUID `json:"EventID"`
	Builtin     bool       `json:"Builtin"`
	System      bool       `json:"System"`
	Rights      []string   `json:"Rights"`
	// HoldersPeople and HoldersGroups are who holds the role now: anywhere for the list of the platform, on the event or
	// the module for their lists.
	HoldersPeople int64 `json:"HoldersPeople"`
	HoldersGroups int64 `json:"HoldersGroups"`
}

func roleOf(r accessUseCase.Role) roleResponse {
	return roleResponse{Key: r.Key, Name: r.Name, Description: r.Description, Kind: string(r.Kind), EventID: r.EventID,
		Builtin: r.Builtin, System: r.System, Rights: names(r.Rights), HoldersPeople: r.HoldersPeople, HoldersGroups: r.HoldersGroups}
}

type roleRequest struct {
	Name        string   `json:"Name" binding:"required"`
	Description string   `json:"Description"`
	Kind        string   `json:"Kind"`
	Rights      []string `json:"Rights" binding:"required"`
}

// eventOf is the event of the path, uuid.Nil on the platform routes.
func eventOf(c *gin.Context) (uuid.UUID, bool) {
	if c.Param("id") == "" {
		return uuid.Nil, true
	}
	return param(c, "id")
}

// listRoles godoc
// @Summary  The roles of the platform, or those an event can give
// @Tags     access
// @Produce  json
// @Success  200  {object}  response.Response{data=[]roleResponse}
// @Failure  403  {object}  response.Response
// @Router   /access/roles [get]
// @Router   /events/{id}/manage/roles [get]
func (h *Handler) listRoles(c *gin.Context) {
	eventID, ok := eventOf(c)
	if !ok {
		return
	}
	list, err := h.useCase.ListAccessRoles(c.Request.Context(), eventID)
	if err != nil {
		response.AbortWithError(c, err)
		return
	}
	out := make([]roleResponse, len(list))
	for i, r := range list {
		out[i] = roleOf(r)
	}
	response.AbortWithData(c, out)
}

func roleInput(c *gin.Context) (accessUseCase.RoleInput, bool) {
	var req roleRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(c, err)
		return accessUseCase.RoleInput{}, false
	}
	in := accessUseCase.RoleInput{Name: req.Name, Description: req.Description, Kind: rights.Kind(req.Kind)}
	for _, r := range req.Rights {
		in.Rights = append(in.Rights, rights.Right(r))
	}
	return in, true
}

// moduleRoles godoc
// @Summary  The roles that can be given on a module
// @Tags     access
// @Produce  json
// @Param    id  path  string  true  "module"
// @Success  200  {object}  response.Response{data=[]roleResponse}
// @Failure  403  {object}  response.Response
// @Router   /exercises/{id}/roles [get]
func (h *Handler) moduleRoles(c *gin.Context) {
	id, ok := param(c, "id")
	if !ok {
		return
	}
	list, err := h.useCase.ListModuleRoles(c.Request.Context(), id)
	if err != nil {
		response.AbortWithError(c, err)
		return
	}
	out := make([]roleResponse, len(list))
	for i, r := range list {
		out[i] = roleOf(r)
	}
	response.AbortWithData(c, out)
}

// createRole godoc
// @Summary  Compose a role
// @Tags     access
// @Accept   json
// @Produce  json
// @Param    body  body  roleRequest  true  "the role"
// @Success  200  {object}  response.Response{data=roleResponse}
// @Failure  403  {object}  response.Response
// @Failure  409  {object}  response.Response
// @Router   /access/roles [post]
// @Router   /events/{id}/manage/roles [post]
func (h *Handler) createRole(c *gin.Context) {
	eventID, ok := eventOf(c)
	if !ok {
		return
	}
	in, ok := roleInput(c)
	if !ok {
		return
	}
	role, err := h.useCase.CreateAccessRole(c.Request.Context(), eventID, in)
	if err != nil {
		response.AbortWithError(c, err)
		return
	}
	response.AbortWithData(c, roleOf(role))
}

// updateRole godoc
// @Summary  Change the name and the rights of a role; it reaches every holder at once
// @Tags     access
// @Accept   json
// @Produce  json
// @Param    key   path  string       true  "role"
// @Param    body  body  roleRequest  true  "the role"
// @Success  200  {object}  response.Response{data=roleResponse}
// @Failure  403  {object}  response.Response
// @Router   /access/roles/{key} [patch]
// @Router   /events/{id}/manage/roles/{key} [patch]
func (h *Handler) updateRole(c *gin.Context) {
	eventID, ok := eventOf(c)
	if !ok {
		return
	}
	in, ok := roleInput(c)
	if !ok {
		return
	}
	role, err := h.useCase.UpdateAccessRole(c.Request.Context(), eventID, c.Param("key"), in)
	if err != nil {
		response.AbortWithError(c, err)
		return
	}
	response.AbortWithData(c, roleOf(role))
}

// deleteRole godoc
// @Summary  Delete a role nobody holds
// @Tags     access
// @Param    key  path  string  true  "role"
// @Success  200  {object}  response.Response
// @Failure  409  {object}  response.Response
// @Router   /access/roles/{key} [delete]
// @Router   /events/{id}/manage/roles/{key} [delete]
func (h *Handler) deleteRole(c *gin.Context) {
	eventID, ok := eventOf(c)
	if !ok {
		return
	}
	if err := h.useCase.DeleteAccessRole(c.Request.Context(), eventID, c.Param("key")); err != nil {
		response.AbortWithError(c, err)
		return
	}
	response.AbortWithSuccess(c)
}

type grantResponse struct {
	ID           uuid.UUID  `json:"ID"`
	SubjectType  string     `json:"SubjectType"`
	SubjectID    uuid.UUID  `json:"SubjectID"`
	SubjectName  string     `json:"SubjectName"`
	SubjectEmail string     `json:"SubjectEmail"`
	Role         string     `json:"Role"`
	GrantedBy    *uuid.UUID `json:"GrantedBy"`
	GrantedAt    time.Time  `json:"GrantedAt"`
	ExpiresAt    *time.Time `json:"ExpiresAt"`
	Reason       string     `json:"Reason"`
	// AttachedEvents, on a module: in how many events the module is connected by this person or a member of this group.
	AttachedEvents int `json:"AttachedEvents"`
}

type grantRequest struct {
	SubjectType string    `json:"SubjectType" binding:"required,oneof=user group"`
	SubjectID   uuid.UUID `json:"SubjectID" binding:"required_without=Email"`
	// Email names a person by their exact address instead of SubjectID. At an event an address without an account gets
	// an invitation (the answer is the same); elsewhere it is refused.
	Email     string     `json:"Email"`
	Role      string     `json:"Role" binding:"required"`
	ExpiresAt *time.Time `json:"ExpiresAt"`
	Reason    string     `json:"Reason"`
}

type createdResponse struct {
	ID uuid.UUID `json:"ID"`
}

// listGrants godoc
// @Summary  Who holds which role: on everything, on an event or on a module
// @Tags     access
// @Produce  json
// @Success  200  {object}  response.Response{data=[]grantResponse}
// @Failure  403  {object}  response.Response
// @Router   /access/grants [get]
// @Router   /events/{id}/manage/grants [get]
// @Router   /exercises/{id}/grants [get]
func (h *Handler) listGrants(c *gin.Context) {
	o, ok := object(c)
	if !ok {
		return
	}
	list, err := h.useCase.ListAccessGrants(c.Request.Context(), o)
	if err != nil {
		response.AbortWithError(c, err)
		return
	}
	out := make([]grantResponse, len(list))
	for i, g := range list {
		out[i] = grantResponse{ID: g.ID, SubjectType: g.SubjectType, SubjectID: g.SubjectID, SubjectName: g.SubjectName,
			SubjectEmail: g.SubjectEmail, Role: g.Role, GrantedBy: g.GrantedBy, GrantedAt: g.GrantedAt, ExpiresAt: g.ExpiresAt, Reason: g.Reason, AttachedEvents: g.AttachedEvents}
	}
	response.AbortWithData(c, out)
}

// grant godoc
// @Summary  Give a role to a person or a group
// @Tags     access
// @Accept   json
// @Produce  json
// @Param    body  body  grantRequest  true  "who, which role, until when"
// @Success  200  {object}  response.Response{data=createdResponse}
// @Failure  403  {object}  response.Response
// @Failure  409  {object}  response.Response
// @Router   /access/grants [post]
// @Router   /events/{id}/manage/grants [post]
// @Router   /exercises/{id}/grants [post]
func (h *Handler) grant(c *gin.Context) {
	o, ok := object(c)
	if !ok {
		return
	}
	var req grantRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(c, err)
		return
	}
	if req.Role == rights.RoleFullAccess {
		if h.fullStepUp(c); c.IsAborted() {
			return
		}
	}
	if req.Email != "" && o.EventID != uuid.Nil && req.SubjectType == "user" {
		if _, err := h.useCase.GrantStaff(c.Request.Context(), o.EventID, eventStaffUseCase.GrantInput{Email: req.Email, Role: req.Role, Until: req.ExpiresAt}); err != nil {
			response.AbortWithError(c, err)
			return
		}
		response.AbortWithSuccess(c)
		return
	}
	id, err := h.useCase.GrantAccessRole(c.Request.Context(), o, accessUseCase.GrantInput{SubjectType: req.SubjectType,
		SubjectID: req.SubjectID, Email: req.Email, Role: req.Role, ExpiresAt: req.ExpiresAt, Reason: req.Reason})
	if err != nil {
		response.AbortWithError(c, err)
		return
	}
	response.AbortWithData(c, createdResponse{ID: id})
}

// revoke godoc
// @Summary  Take a role back
// @Tags     access
// @Param    grantID  path  string  true  "grant"
// @Success  200  {object}  response.Response
// @Failure  403  {object}  response.Response
// @Router   /access/grants/{grantID} [delete]
// @Router   /events/{id}/manage/grants/{grantID} [delete]
// @Router   /exercises/{id}/grants/{grantID} [delete]
func (h *Handler) revoke(c *gin.Context) {
	o, ok := object(c)
	if !ok {
		return
	}
	id, ok := param(c, "grantID")
	if !ok {
		return
	}
	if err := h.useCase.RevokeAccessGrant(c.Request.Context(), o, id); err != nil {
		response.AbortWithError(c, err)
		return
	}
	response.AbortWithSuccess(c)
}

type personGrantResponse struct {
	ID         uuid.UUID  `json:"ID"`
	EventID    *uuid.UUID `json:"EventID"`
	ModuleID   *uuid.UUID `json:"ModuleID"`
	ObjectName string     `json:"ObjectName"`
	Role       string     `json:"Role"`
	RoleName   string     `json:"RoleName"`
	ExpiresAt  *time.Time `json:"ExpiresAt"`
	GrantedAt  time.Time  `json:"GrantedAt"`
	// GroupID and GroupName name the group the role comes through; empty for the person's own.
	GroupID   *uuid.UUID `json:"GroupID"`
	GroupName string     `json:"GroupName"`
}

// personGrants godoc
// @Summary  Every role a person holds, their own and through groups
// @Tags     access
// @Produce  json
// @Param    userID  path  string  true  "person"
// @Success  200  {object}  response.Response{data=[]personGrantResponse}
// @Failure  403  {object}  response.Response
// @Router   /users/{userID}/grants [get]
func (h *Handler) personGrants(c *gin.Context) {
	id, ok := param(c, "userID")
	if !ok {
		return
	}
	list, err := h.useCase.PersonAccessGrants(c.Request.Context(), id)
	if err != nil {
		response.AbortWithError(c, err)
		return
	}
	out := make([]personGrantResponse, len(list))
	for i, g := range list {
		out[i] = personGrantResponse{ID: g.ID, EventID: g.EventID, ModuleID: g.ModuleID, ObjectName: g.ObjectName, Role: g.Role,
			RoleName: g.RoleName, ExpiresAt: g.ExpiresAt, GrantedAt: g.GrantedAt, GroupID: g.GroupID, GroupName: g.GroupName}
	}
	response.AbortWithData(c, out)
}

type journalEntryResponse struct {
	ID          int64      `json:"ID"`
	At          time.Time  `json:"At"`
	ActorID     *uuid.UUID `json:"ActorID"`
	ActorName   string     `json:"ActorName"`
	Action      string     `json:"Action"`
	Scope       string     `json:"Scope"`
	EventID     *uuid.UUID `json:"EventID"`
	ModuleID    *uuid.UUID `json:"ModuleID"`
	ObjectName  string     `json:"ObjectName"`
	SubjectType string     `json:"SubjectType"`
	SubjectID   *uuid.UUID `json:"SubjectID"`
	SubjectName string     `json:"SubjectName"`
	// SubjectEmail is the address of an invitation; empty without the right to personal data.
	SubjectEmail  string     `json:"SubjectEmail"`
	ObjectDeleted bool       `json:"ObjectDeleted"`
	GroupID       *uuid.UUID `json:"GroupID"`
	GroupName     string     `json:"GroupName"`
	// AddedRights and RemovedRights are what a change of a role did to its rights.
	AddedRights   []string `json:"AddedRights"`
	RemovedRights []string `json:"RemovedRights"`
	Role          string   `json:"Role"`
	RoleName      string   `json:"RoleName"`
	Reason        string   `json:"Reason"`
}

type journalResponse struct {
	Entries []journalEntryResponse `json:"Entries"`
	// More reports that an older page follows: ask with before = the ID of the last entry.
	More bool `json:"More"`
}

// journal godoc
// @Summary  The journal of the roles given and taken back, newest first
// @Tags     access
// @Produce  json
// @Param    eventID   query  string  false  "one event"
// @Param    moduleID  query  string  false  "one module"
// @Param    personID  query  string  false  "one person"
// @Param    before    query  int     false  "the last entry of the page before"
// @Param    role      query  string  false  "one role"
// @Success  200  {object}  response.Response{data=journalResponse}
// @Failure  403  {object}  response.Response
// @Router   /access/journal [get]
func (h *Handler) journal(c *gin.Context) {
	f := accessUseCase.JournalFilter{Role: c.Query("role")}
	for name, to := range map[string]*uuid.UUID{"eventID": &f.EventID, "moduleID": &f.ModuleID, "personID": &f.PersonID} {
		if raw := c.Query(name); raw != "" {
			id, err := uuid.FromString(raw)
			if err != nil {
				response.AbortWithBadRequest(c, err)
				return
			}
			*to = id
		}
	}
	if raw := c.Query("before"); raw != "" {
		before, err := strconv.ParseInt(raw, 10, 64)
		if err != nil {
			response.AbortWithBadRequest(c, err)
			return
		}
		f.Before = before
	}
	page, err := h.useCase.AccessJournal(c.Request.Context(), f)
	if err != nil {
		response.AbortWithError(c, err)
		return
	}
	out := journalResponse{Entries: make([]journalEntryResponse, len(page.Entries)), More: page.More}
	for i, e := range page.Entries {
		out.Entries[i] = journalEntryResponse{ID: e.ID, At: e.At, ActorID: e.ActorID, ActorName: e.ActorName, Action: e.Action, Scope: e.Scope,
			EventID: e.EventID, ModuleID: e.ModuleID, ObjectName: e.ObjectName, SubjectType: e.SubjectType, SubjectID: e.SubjectID,
			SubjectName: e.SubjectName, SubjectEmail: e.SubjectEmail, ObjectDeleted: e.ObjectDeleted, GroupID: e.GroupID, GroupName: e.GroupName, AddedRights: e.AddedRights,
			RemovedRights: e.RemovedRights, Role: e.Role, RoleName: e.RoleName, Reason: e.Reason}
	}
	c.Header("Cache-Control", "private, no-store")
	response.AbortWithData(c, out)
}
