package adminAudit

import (
	"context"
	_ "embed"
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	"github.com/cybericebox/platform/backend/internal/authz"
	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/download"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	adminAuditUseCase "github.com/cybericebox/platform/backend/internal/useCase/adminAudit"
	"github.com/cybericebox/platform/backend/pkg/tools"
)

type IUseCase interface {
	ListAdminActions(context.Context, adminAuditUseCase.Filter) (adminAuditUseCase.Page, error)
	CountAdminActions(context.Context, adminAuditUseCase.Filter) (int64, error)
	ExportAdminActions(
		context.Context,
		adminAuditUseCase.Filter,
		func(postgres.AdminAuditLog, []adminAuditUseCase.Target) error,
	) (bool, error)
	FacetAdminActions(context.Context, string, adminAuditUseCase.Filter) (map[string]int64, error)
	TargetsOf(context.Context, []postgres.AdminAuditLog) ([][]adminAuditUseCase.Target, error)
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

func (h *Handler) Init(r *gin.RouterGroup) {
	// Appendix A.3.3 #52, #53 of the access spec.
	read := h.prot.Route(authz.AnyOf(authz.SourcePlatform, authz.PlatformAuditRead).WithData(authz.PlatformAddressesRead), h.prot.RequirePermission(rbac.PermPlatformAuditRead))
	r.GET("admin/audit-log", read, h.list)
	r.GET("admin/audit-log/export", read, h.export)
	r.GET("admin/audit-log/facets", h.prot.Route(authz.AnyOf(authz.SourcePlatform, authz.PlatformAuditRead), h.prot.RequirePermission(rbac.PermPlatformAuditRead)), h.facets)
}

type auditItem struct {
	ID             uuid.UUID `json:"ID"`
	ActorID        uuid.UUID `json:"ActorID"`
	Permission     string    `json:"Permission"`
	Method         string    `json:"Method"`
	Route          string    `json:"Route"`
	ResponseStatus int32     `json:"ResponseStatus"`
	CreatedAt      time.Time `json:"CreatedAt"`
	Target         string    `json:"Target"`
	// Targets are the objects named by Target, with their names; link only to those that exist.
	Targets []adminAuditUseCase.Target `json:"Targets"`
	// Changes are the fields the action changed, before and after; secrets carry Redacted and no value.
	Changes []adminAuditUseCase.Change `json:"Changes"`
	// IP is the client's public address, erased after 90 days; empty when none was kept. Platform admins only.
	IP string `json:"IP"`
}

type auditPage struct {
	Items []auditItem `json:"Items"`
	// Total is how many entries the filters match; set on the first page (no cursor) only.
	Total *int64 `json:"Total"`
	// NextCursor continues the list after the last item; empty on the last page.
	NextCursor string `json:"NextCursor"`
}

// routesList is every "METHOD /path" the journal records, held against the route table by a test (protection).
//
//go:embed routes.txt
var routesList string

type auditRoute struct {
	Method string `json:"Method"`
	Route  string `json:"Route"`
}

// auditValues are the values the filters of the journal are chosen from; they come from the code, not the journal.
type auditValues struct {
	Permissions []string     `json:"Permissions"`
	Routes      []auditRoute `json:"Routes"`
	TargetKinds []string     `json:"TargetKinds"`
}

func filterValues() auditValues {
	out := auditValues{TargetKinds: adminAuditUseCase.TargetKinds}
	for _, spec := range rights.Catalogue() {
		out.Permissions = append(out.Permissions, string(spec.Right))
	}
	for _, line := range strings.Split(strings.TrimSpace(routesList), "\n") {
		method, route, _ := strings.Cut(line, " ")
		out.Routes = append(out.Routes, auditRoute{Method: method, Route: route})
	}
	return out
}

type auditFacetResponse struct {
	// Counts maps a value of the field to the number of entries with it under the other filters; values with no
	// entries are absent. status has each code and each class (2xx, 4xx, 5xx).
	Counts map[string]int64 `json:"Counts"`
}

var facetFields = []string{
	adminAuditUseCase.FacetPermission, adminAuditUseCase.FacetRoute, adminAuditUseCase.FacetMethod,
	adminAuditUseCase.FacetStatus, adminAuditUseCase.FacetTargetKind,
}

// facets godoc
// @Summary  Filter values and facet counts of the audit journal
// @Description Without field: the values the filters are chosen from (every right, every audited route, every target kind), read from the code, never from the journal. With field: how many entries have each value of field (permission, route, method, status or targetKind) under the same filters as GET /admin/audit-log except the field's own. status counts by exact code and by class. Only the newest 100000 matching entries are counted.
// @Tags     admin
// @Produce  json
// @Param    field       query  string    false  "permission | route | method | status | targetKind; absent: the values to choose from"
// @Param    actorID     query  []string  false  "as in GET /admin/audit-log"  collectionFormat(multi)
// @Param    mine        query  bool      false  "as in GET /admin/audit-log"
// @Param    permission  query  []string  false  "as in GET /admin/audit-log"  collectionFormat(multi)
// @Param    route       query  []string  false  "as in GET /admin/audit-log"  collectionFormat(multi)
// @Param    method      query  []string  false  "as in GET /admin/audit-log"  collectionFormat(multi)
// @Param    status      query  []string  false  "as in GET /admin/audit-log"  collectionFormat(multi)
// @Param    from        query  string    false  "as in GET /admin/audit-log"
// @Param    to          query  string    false  "as in GET /admin/audit-log"
// @Param    targetKind  query  []string  false  "as in GET /admin/audit-log"  collectionFormat(multi)
// @Param    targetID    query  []string  false  "as in GET /admin/audit-log"  collectionFormat(multi)
// @Param    targetName  query  string    false  "as in GET /admin/audit-log"
// @Success  200  {object}  response.Response{data=auditValues}  "without field"
// @Success  200  {object}  response.Response{data=auditFacetResponse}  "with field"
// @Failure  400  {object}  response.Response
// @Router   /admin/audit-log/facets [get]
func (h *Handler) facets(c *gin.Context) {
	field := c.Query("field")
	if field == "" {
		response.AbortWithData(c, filterValues())
		return
	}
	if !slices.Contains(facetFields, field) {
		response.AbortWithBadRequest(c, errors.New("field must be permission, route, method, status or targetKind"))
		return
	}
	filter, err := parseFilter(c)
	if err != nil {
		response.AbortWithBadRequest(c, err)
		return
	}
	counts, err := h.useCase.FacetAdminActions(c.Request.Context(), field, filter)
	if err != nil {
		response.AbortWithError(c, err)
		return
	}
	c.Header("Cache-Control", "private, no-store")
	response.AbortWithData(c, auditFacetResponse{Counts: counts})
}

var (
	statusExact = regexp.MustCompile(`^[1-5][0-9]{2}$`)
	statusClass = regexp.MustCompile(`^[1-5]xx$`)
	methodName  = regexp.MustCompile(`^[A-Za-z]{3,7}$`)
)

// list godoc
// @Summary  Admin audit journal (filtered, keyset-paged, newest first)
// @Tags     admin
// @Produce  json
// @Param    actorID     query  []string  false  "actor user IDs; repeat for several"  collectionFormat(multi)
// @Param    mine        query  bool    false  "true: only the caller's own actions (overrides actorID)"
// @Param    permission  query  []string  false  "rights the route asked (exact), e.g. mail.edit; repeat for several"  collectionFormat(multi)
// @Param    route       query  []string  false  "route templates (exact); repeat for several"  collectionFormat(multi)
// @Param    method      query  []string  false  "HTTP methods: POST PUT PATCH DELETE, GET for exports; repeat for several"  collectionFormat(multi)
// @Param    status      query  []string  false  "final response statuses: exact (409) or a class (2xx, 4xx, 5xx); repeat for several"  collectionFormat(multi)
// @Param    from        query  string  false  "not before (RFC3339)"
// @Param    to          query  string  false  "not after (RFC3339)"
// @Param    targetKind  query  []string  false  "kinds of Targets: event, team, user, agent, exercise...; repeat for several"  collectionFormat(multi)
// @Param    targetID    query  []string  false  "ids contained in the target; repeat for several"  collectionFormat(multi)
// @Param    targetName  query  string  false  "the name of an object of the entry contains this text"
// @Param    cursor      query  string  false  "NextCursor of the previous page"
// @Param    limit       query  int     false  "page size 1-200 (default 50)"
// @Success  200  {object}  response.Response{data=auditPage}
// @Failure  400  {object}  response.Response
// @Router   /admin/audit-log [get]
func (h *Handler) list(c *gin.Context) {
	filter, err := parseFilter(c)
	if err != nil {
		response.AbortWithBadRequest(c, err)
		return
	}
	page, err := h.useCase.ListAdminActions(c.Request.Context(), filter)
	if err != nil {
		if errors.Is(err, adminAuditUseCase.ErrInvalidCursor) {
			response.AbortWithBadRequest(c, err)
			return
		}
		response.AbortWithError(c, err)
		return
	}
	targets, err := h.useCase.TargetsOf(c.Request.Context(), page.Items)
	if err != nil {
		response.AbortWithError(c, err)
		return
	}
	addresses := seesAddresses(c.Request.Context())
	out := auditPage{Items: make([]auditItem, 0, len(page.Items)), NextCursor: page.NextCursor}
	for i, x := range page.Items {
		out.Items = append(out.Items, toItem(x, targets[i], addresses))
	}
	if filter.Cursor == "" {
		total, countErr := h.useCase.CountAdminActions(c.Request.Context(), filter)
		if countErr != nil {
			response.AbortWithError(c, countErr)
			return
		}
		out.Total = &total
	}
	response.AbortWithData(c, out)
}

// seesAddresses: whether the caller sees the recorded client addresses.
func seesAddresses(ctx context.Context) bool {
	claims, ok := rbac.CurrentUserSessionFromContext(ctx)
	if !ok {
		return false
	}
	held, err := rights.Can(ctx, claims.UserID, rights.AuditAddresses, rights.All())
	return err == nil && held
}

func toItem(x postgres.AdminAuditLog, targets []adminAuditUseCase.Target, addresses bool) auditItem {
	ip := ""
	if addresses {
		ip = x.Ip.String
	}
	changes := []adminAuditUseCase.Change{}
	if len(x.Changes) > 0 {
		_ = json.Unmarshal(x.Changes, &changes)
	}
	return auditItem{
		x.ID,
		x.ActorID,
		x.Permission,
		x.Method,
		x.Route,
		x.ResponseStatus,
		x.CreatedAt,
		x.Target,
		targets,
		changes,
		ip,
	}
}

// export godoc
// @Summary  Admin audit journal as CSV (same filters, no paging)
// @Description Newest first, at most 100000 rows. Each export is itself recorded in the journal.
// @Tags     admin
// @Produce  text/csv
// @Param    actorID     query  []string  false  "actor user IDs; repeat for several"  collectionFormat(multi)
// @Param    mine        query  bool    false  "true: only the caller's own actions (overrides actorID)"
// @Param    permission  query  []string  false  "rights the route asked (exact), e.g. mail.edit; repeat for several"  collectionFormat(multi)
// @Param    route       query  []string  false  "route templates (exact); repeat for several"  collectionFormat(multi)
// @Param    method      query  []string  false  "HTTP methods: POST PUT PATCH DELETE, GET for exports; repeat for several"  collectionFormat(multi)
// @Param    status      query  []string  false  "final response statuses: exact (409) or a class (2xx, 4xx, 5xx); repeat for several"  collectionFormat(multi)
// @Param    from        query  string  false  "not before (RFC3339)"
// @Param    to          query  string  false  "not after (RFC3339)"
// @Param    targetKind  query  []string  false  "kinds of Targets: event, team, user, agent, exercise...; repeat for several"  collectionFormat(multi)
// @Param    targetID    query  []string  false  "ids contained in the target; repeat for several"  collectionFormat(multi)
// @Param    targetName  query  string  false  "the name of an object of the entry contains this text"
// @Success  200  {file}  file
// @Failure  400  {object}  response.Response
// @Router   /admin/audit-log/export [get]
func (h *Handler) export(c *gin.Context) {
	filter, err := parseFilter(c)
	if err != nil {
		response.AbortWithBadRequest(c, err)
		return
	}
	addresses := seesAddresses(c.Request.Context())
	download.ExtendDeadline(c)
	c.Header("Content-Type", "text/csv; charset=utf-8")
	c.Header(
		"Content-Disposition",
		fmt.Sprintf(
			`attachment; filename="audit-%s.csv"`,
			time.Now().UTC().Format("20060102-1504"),
		),
	)
	c.Header("Cache-Control", "private, no-store")
	c.Status(http.StatusOK)
	_, _ = c.Writer.Write([]byte{0xEF, 0xBB, 0xBF})
	w := csv.NewWriter(c.Writer)
	_ = w.Write(
		[]string{"Time", "ActorID", "Permission", "Method", "Route", "Status", "Target", "Names", "Changes", "IP"},
	)
	truncated, err := h.useCase.ExportAdminActions(
		c.Request.Context(),
		filter,
		func(x postgres.AdminAuditLog, targets []adminAuditUseCase.Target) error {
			item := toItem(x, targets, addresses)
			return w.Write([]string{
				item.CreatedAt.UTC().
					Format(time.RFC3339),
				item.ActorID.String(),
				item.Permission,
				item.Method,
				tools.CSVText(
					item.Route,
				),
				strconv.Itoa(int(item.ResponseStatus)),
				tools.CSVText(item.Target),
				tools.CSVText(namesText(item.Targets)),
				tools.CSVText(changesText(item.Changes)),
				item.IP,
			})
		},
	)
	if truncated {
		_ = w.Write(
			[]string{
				"",
				"",
				"",
				"",
				"",
				"",
				"",
				"",
				fmt.Sprintf("truncated at %d rows", adminAuditUseCase.MaxExportRows),
				"",
			},
		)
	}
	w.Flush()
	if err != nil {
		log.Error().Err(err).Msg("audit export interrupted")
	}
}

// namesText renders the named objects of one entry as "kind: name; ...".
func namesText(targets []adminAuditUseCase.Target) string {
	parts := make([]string, 0, len(targets))
	for _, t := range targets {
		if t.Name != "" {
			parts = append(parts, t.Kind+": "+t.Name)
		}
	}
	return strings.Join(parts, "; ")
}

// changesText renders the changes of one entry as "Field: before -> after; ...", a redacted field without values.
func changesText(changes []adminAuditUseCase.Change) string {
	parts := make([]string, 0, len(changes))
	for _, ch := range changes {
		if ch.Redacted {
			parts = append(parts, ch.Field+": changed (hidden)")
			continue
		}
		parts = append(
			parts,
			fmt.Sprintf("%s: %v -> %v", ch.Field, show(ch.Before), show(ch.After)),
		)
	}
	return strings.Join(parts, "; ")
}

func show(v any) any {
	if v == nil {
		return "(none)"
	}
	return v
}

func parseFilter(c *gin.Context) (adminAuditUseCase.Filter, error) {
	f, err := parseFilterFields(c)
	if err != nil {
		return f, err
	}
	if c.Query("mine") == "true" {
		claims, ok := rbac.CurrentUserSessionFromContext(c.Request.Context())
		if !ok {
			return f, errors.New("mine needs a signed-in caller")
		}
		f.ActorIDs = []uuid.UUID{claims.UserID}
	}
	return f, nil
}

// maxValues bounds how many values one filter takes.
const maxValues = 100

var (
	permissionName = regexp.MustCompile(`^[a-z0-9_.*-]{1,100}$`)
	routeTemplate  = regexp.MustCompile(`^/[A-Za-z0-9_./:-]{0,200}$`)
)

// values are the non-empty values of a repeated query parameter, each of them accepted by valid.
func values(c *gin.Context, name string, valid func(string) bool) ([]string, error) {
	out := slices.DeleteFunc(c.QueryArray(name), func(v string) bool { return v == "" })
	if len(out) > maxValues {
		return nil, fmt.Errorf("%s takes at most %d values", name, maxValues)
	}
	for _, v := range out {
		if !valid(v) {
			return nil, fmt.Errorf("%s has a value it cannot take", name)
		}
	}
	return out, nil
}

func parseFilterFields(c *gin.Context) (adminAuditUseCase.Filter, error) {
	f := adminAuditUseCase.Filter{TargetName: c.Query("targetName"), Cursor: c.Query("cursor")}
	var actors, methods, statuses []string
	for _, p := range []struct {
		name  string
		valid func(string) bool
		into  *[]string
	}{
		{"actorID", func(v string) bool { _, err := uuid.FromString(v); return err == nil }, &actors},
		{"permission", permissionName.MatchString, &f.Permissions},
		{"route", routeTemplate.MatchString, &f.Routes},
		{"method", methodName.MatchString, &methods},
		{"status", func(v string) bool {
			v = strings.ToLower(v)
			return statusExact.MatchString(v) || statusClass.MatchString(v)
		}, &statuses},
		{"targetKind", func(v string) bool { return slices.Contains(adminAuditUseCase.TargetKinds, v) }, &f.TargetKinds},
		{"targetID", func(v string) bool { return len(v) <= 100 }, &f.TargetIDs},
	} {
		out, err := values(c, p.name, p.valid)
		if err != nil {
			return f, err
		}
		*p.into = out
	}
	for _, raw := range actors {
		f.ActorIDs = append(f.ActorIDs, uuid.FromStringOrNil(raw))
	}
	for _, raw := range methods {
		f.Methods = append(f.Methods, strings.ToUpper(raw))
	}
	for _, raw := range statuses {
		if raw = strings.ToLower(raw); statusClass.MatchString(raw) {
			f.StatusClasses = append(f.StatusClasses, int32(raw[0]-'0'))
		} else {
			n, _ := strconv.ParseInt(raw, 10, 32) // three digits, checked by statusExact
			f.Statuses = append(f.Statuses, int32(n))
		}
	}
	for name, dst := range map[string]**time.Time{"from": &f.From, "to": &f.To} {
		if raw := c.Query(name); raw != "" {
			at, err := time.Parse(time.RFC3339, raw)
			if err != nil {
				return f, fmt.Errorf("%s must be RFC3339", name)
			}
			*dst = &at
		}
	}
	if f.From != nil && f.To != nil && f.To.Before(*f.From) {
		return f, fmt.Errorf("to is before from")
	}
	if raw := c.Query("limit"); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil || n < 1 || n > adminAuditUseCase.MaxPageSize {
			return f, fmt.Errorf("limit must be between 1 and %d", adminAuditUseCase.MaxPageSize)
		}
		f.Limit = int32(n)
	}
	return f, nil
}
