package adminAudit

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
)

type IRepository interface {
	CreateAdminAuditLog(context.Context, postgres.CreateAdminAuditLogParams) error
	ListAdminAuditLog(context.Context, postgres.ListAdminAuditLogParams) ([]postgres.AdminAuditLog, error)
	CountAdminAuditLog(context.Context, postgres.CountAdminAuditLogParams) (int64, error)
	CountAdminAuditLogFacet(
		context.Context,
		postgres.CountAdminAuditLogFacetParams,
	) ([]postgres.CountAdminAuditLogFacetRow, error)
	ResolveAuditTargets(context.Context, postgres.ResolveAuditTargetsParams) ([]postgres.ResolveAuditTargetsRow, error)
}

type Entry struct {
	ActorID        uuid.UUID
	Permission     string
	Method         string
	Route          string
	ResponseStatus int
	// Target names the object the action addressed (route ids); empty when the
	// route template already says everything.
	Target string
	// Known are the names read before the action (SnapshotTargets), used for objects it removed.
	Known []StoredTarget
	// Changes are the fields the action changed (before and after); secrets lose their values here, at the
	// point of writing, whatever the caller passed.
	Changes []Change
	// IP is the client's public address (clientip.Public), or "". Only the platform admin reads it.
	IP string
}

type UseCase struct{ repo IRepository }

func New(repo IRepository) *UseCase { return &UseCase{repo: repo} }

// RecordAdminAction deliberately stores route templates and response metadata only:
// request bodies can contain passwords, tokens, challenge answers, and VPN material.
func (u *UseCase) RecordAdminAction(ctx context.Context, entry Entry) error {
	changes, err := json.Marshal(sanitize(entry.Changes))
	if err != nil {
		return err
	}
	names, err := json.Marshal(u.storedNames(ctx, entry))
	if err != nil {
		return err
	}
	return u.repo.CreateAdminAuditLog(ctx, postgres.CreateAdminAuditLogParams{
		ID:             uuid.Must(uuid.NewV7()),
		ActorID:        entry.ActorID,
		Permission:     entry.Permission,
		Method:         entry.Method,
		Route:          entry.Route,
		ResponseStatus: int32(entry.ResponseStatus), //nolint:gosec // an HTTP status
		CreatedAt:      time.Now(),
		Target:         entry.Target,
		Changes:        changes,
		Ip:             text(entry.IP),
		TargetNames:    names,
		TargetKinds:    TargetKindsOf(entry.Route, entry.Target),
	})
}

// MaxPageSize is the largest page of the journal.
const MaxPageSize = 200

// DefaultPageSize applies when the caller names no limit.
const DefaultPageSize = 50

// ErrInvalidCursor: the cursor is not one this journal handed out.
var ErrInvalidCursor = errors.New("adminAudit: invalid cursor")

// Filter narrows the journal. Every field is optional (the zero value matches everything); a field with several
// values matches any of them.
type Filter struct {
	ActorIDs []uuid.UUID
	// Permissions are exact matches on the right the route asked.
	Permissions []string
	// Routes are exact route templates.
	Routes []string
	// Methods are exact (upper-case) HTTP methods.
	Methods []string
	// Statuses are exact final response statuses, StatusClasses their hundreds (4 = 4xx); either matches.
	Statuses, StatusClasses []int32
	From, To                *time.Time
	// TargetKinds are kinds of Target ("event", "user", "agent"...), TargetIDs "contains" matches on an id inside the
	// target.
	TargetKinds, TargetIDs []string
	// TargetName is a case-insensitive "contains" match on the name of an object of the entry.
	TargetName string
	// Cursor continues after the last row of the previous page.
	Cursor string
	// Limit is the page size, 1..MaxPageSize (0 = DefaultPageSize).
	Limit int32
}

// Page is one page of the journal; NextCursor is empty on the last page.
type Page struct {
	Items      []postgres.AdminAuditLog
	NextCursor string
}

// ListAdminActions returns one page of the journal, newest first.
func (u *UseCase) ListAdminActions(ctx context.Context, f Filter) (Page, error) {
	limit := f.Limit
	if limit <= 0 {
		limit = DefaultPageSize
	}
	if limit > MaxPageSize {
		limit = MaxPageSize
	}
	params, err := listParams(f)
	if err != nil {
		return Page{}, err
	}
	params.LimitVal = limit + 1 // one more than the page: whether there is a next one
	rows, err := u.repo.ListAdminAuditLog(ctx, params)
	if err != nil {
		return Page{}, err
	}
	page := Page{Items: rows}
	if len(rows) > int(limit) {
		page.Items = rows[:limit]
		last := page.Items[limit-1]
		page.NextCursor = encodeCursor(last.CreatedAt, last.ID)
	}
	return page, nil
}

// CountAdminActions is how many journal rows the filter matches, ignoring its cursor and limit.
func (u *UseCase) CountAdminActions(ctx context.Context, f Filter) (int64, error) {
	f.Cursor = ""
	p, err := listParams(f)
	if err != nil {
		return 0, err
	}
	return u.repo.CountAdminAuditLog(ctx, postgres.CountAdminAuditLogParams{
		ActorIds: p.ActorIds, Permissions: p.Permissions, Routes: p.Routes, Methods: p.Methods,
		Statuses: p.Statuses, StatusClasses: p.StatusClasses, FromAt: p.FromAt, ToAt: p.ToAt,
		TargetKinds: p.TargetKinds, TargetIds: p.TargetIds, TargetName: p.TargetName,
	})
}

// The fields of the journal that have a facet.
const (
	FacetPermission = "permission"
	FacetRoute      = "route"
	FacetMethod     = "method"
	FacetStatus     = "status"
	FacetTargetKind = "targetKind"
)

// MaxFacetRows bounds what a facet counts: the newest matching entries, as many as one export carries.
const MaxFacetRows = MaxExportRows

// FacetAdminActions counts the entries per value of one field under the other filters (the field's own filter is
// ignored, so the list shows what choosing each value would give). A status counts under its code and its class.
func (u *UseCase) FacetAdminActions(ctx context.Context, field string, f Filter) (map[string]int64, error) {
	switch field {
	case FacetPermission:
		f.Permissions = nil
	case FacetRoute:
		f.Routes = nil
	case FacetMethod:
		f.Methods = nil
	case FacetStatus:
		f.Statuses, f.StatusClasses = nil, nil
	case FacetTargetKind:
		f.TargetKinds = nil
	default:
		return nil, fmt.Errorf("adminAudit: no facet for %q", field)
	}
	f.Cursor = ""
	p, err := listParams(f)
	if err != nil {
		return nil, err
	}
	rows, err := u.repo.CountAdminAuditLogFacet(ctx, postgres.CountAdminAuditLogFacetParams{
		Field: field, ScanLimit: MaxFacetRows,
		ActorIds: p.ActorIds, Permissions: p.Permissions, Routes: p.Routes, Methods: p.Methods,
		Statuses: p.Statuses, StatusClasses: p.StatusClasses, FromAt: p.FromAt, ToAt: p.ToAt,
		TargetKinds: p.TargetKinds, TargetIds: p.TargetIds, TargetName: p.TargetName,
	})
	if err != nil {
		return nil, err
	}
	out := make(map[string]int64, len(rows))
	for _, row := range rows {
		out[row.Value] = row.Total
	}
	return out, nil
}

// MaxExportRows bounds one CSV export of the journal.
const MaxExportRows = 100000

// ExportAdminActions hands every journal row matching the filter (newest first, at most MaxExportRows) with its
// objects to emit.
// The cursor and limit of the filter are ignored. truncated is true when more rows matched than were emitted.
func (u *UseCase) ExportAdminActions(
	ctx context.Context,
	f Filter,
	emit func(postgres.AdminAuditLog, []Target) error,
) (bool, error) {
	f.Cursor, f.Limit = "", MaxPageSize
	emitted := 0
	for {
		page, listErr := u.ListAdminActions(ctx, f)
		if listErr != nil {
			return false, listErr
		}
		targets, targetsErr := u.TargetsOf(ctx, page.Items)
		if targetsErr != nil {
			return false, targetsErr
		}
		for i, row := range page.Items {
			if emitted == MaxExportRows {
				return true, nil
			}
			if err := emit(row, targets[i]); err != nil {
				return false, err
			}
			emitted++
		}
		if page.NextCursor == "" {
			return false, nil
		}
		f.Cursor = page.NextCursor
	}
}

// listParams turns the filter into query parameters (everything except the limit).
func listParams(f Filter) (postgres.ListAdminAuditLogParams, error) {
	params := postgres.ListAdminAuditLogParams{
		ActorIds:      f.ActorIDs,
		Permissions:   f.Permissions,
		Routes:        f.Routes,
		Methods:       f.Methods,
		Statuses:      f.Statuses,
		StatusClasses: f.StatusClasses,
		TargetKinds:   f.TargetKinds,
		TargetIds:     f.TargetIDs,
		TargetName:    text(f.TargetName),
	}
	if f.From != nil {
		params.FromAt = pgtype.Timestamptz{Time: *f.From, Valid: true}
	}
	if f.To != nil {
		params.ToAt = pgtype.Timestamptz{Time: *f.To, Valid: true}
	}
	if f.Cursor != "" {
		at, id, err := decodeCursor(f.Cursor)
		if err != nil {
			return params, err
		}
		params.CursorCreatedAt = pgtype.Timestamptz{Time: at, Valid: true}
		params.CursorID = uuid.NullUUID{UUID: id, Valid: true}
	}
	return params, nil
}

func text(v string) pgtype.Text { return pgtype.Text{String: v, Valid: v != ""} }

// The cursor is the (created_at, id) of the last row, opaque to the client.
func encodeCursor(at time.Time, id uuid.UUID) string {
	return base64.RawURLEncoding.EncodeToString([]byte(at.UTC().Format(time.RFC3339Nano) + "|" + id.String()))
}

func decodeCursor(cursor string) (time.Time, uuid.UUID, error) {
	raw, err := base64.RawURLEncoding.DecodeString(cursor)
	if err != nil {
		return time.Time{}, uuid.Nil, ErrInvalidCursor
	}
	stamp, idText, ok := strings.Cut(string(raw), "|")
	if !ok {
		return time.Time{}, uuid.Nil, ErrInvalidCursor
	}
	at, err := time.Parse(time.RFC3339Nano, stamp)
	if err != nil {
		return time.Time{}, uuid.Nil, ErrInvalidCursor
	}
	id, err := uuid.FromString(idText)
	if err != nil {
		return time.Time{}, uuid.Nil, ErrInvalidCursor
	}
	return at, id, nil
}
