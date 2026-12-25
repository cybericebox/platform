// Package rightsRepo reads the roles of the access model and the grants of a person (migrations 0258, 0271, 0307).
package rightsRepo

import (
	"context"
	"errors"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/cybericebox/platform/backend/internal/authz/guard"
	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	mediaModel "github.com/cybericebox/platform/backend/internal/model/media"
)

type Queries interface {
	GetAccessState(ctx context.Context, userID uuid.UUID) (postgres.GetAccessStateRow, error)
	ListUserRoleGrants(ctx context.Context, userID uuid.UUID) ([]postgres.ListUserRoleGrantsRow, error)
	ListUserRoleGrantRecords(ctx context.Context, userID uuid.UUID) ([]postgres.ListUserRoleGrantRecordsRow, error)
	ListReadyRoleRights(ctx context.Context) ([]postgres.ListReadyRoleRightsRow, error)
	RightsModuleOwner(ctx context.Context, moduleID uuid.UUID) (uuid.NullUUID, error)
	ListFileExerciseIDs(ctx context.Context, arg postgres.ListFileExerciseIDsParams) ([]uuid.UUID, error)
}

// Repository implements rights.Store on the database, without a cache. Inside a unit of work it reads through its
// transaction, whatever it was built on.
type Repository struct{ pool Queries }

func New(q Queries) *Repository { return &Repository{pool: q} }

func (r *Repository) queries(ctx context.Context) Queries {
	if q, ok := postgres.QueriesOfTransaction(ctx); ok {
		return q
	}
	return r.pool
}

var (
	_ rights.Store   = (*Repository)(nil)
	_ rights.Records = (*Repository)(nil)
	_ guard.Source   = (*Repository)(nil)
)

func asRights(names []string) []rights.Right {
	out := make([]rights.Right, len(names))
	for i, n := range names {
		out[i] = rights.Right(n)
	}
	return out
}

// State implements guard.Source: whether what was loaded for the person is still theirs. An account that is not there
// is not in use.
func (r *Repository) State(ctx context.Context, userID uuid.UUID) (guard.State, error) {
	row, err := r.queries(ctx).GetAccessState(ctx, userID)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return guard.State{}, nil
	case err != nil:
		return guard.State{}, err
	}
	return guard.State{Version: row.AccessVersion, Admitted: row.Admitted, Active: row.Active}, nil
}

// InTransaction implements guard.Source.
func (r *Repository) InTransaction(ctx context.Context) bool {
	_, open := postgres.QueriesOfTransaction(ctx)
	return open
}

// Grants implements rights.Store.
func (r *Repository) Grants(ctx context.Context, userID uuid.UUID) (rights.Grants, error) {
	rows, err := r.queries(ctx).ListUserRoleGrants(ctx, userID)
	if err != nil {
		return rights.Grants{}, err
	}
	return grantsOf(rows), nil
}

// RecordGrants implements rights.Records.
func (r *Repository) RecordGrants(ctx context.Context, userID uuid.UUID) (rights.Grants, error) {
	records, err := r.queries(ctx).ListUserRoleGrantRecords(ctx, userID)
	if err != nil {
		return rights.Grants{}, err
	}
	rows := make([]postgres.ListUserRoleGrantsRow, len(records))
	for i, record := range records {
		rows[i] = postgres.ListUserRoleGrantsRow(record)
	}
	return grantsOf(rows), nil
}

// RoleSet implements rights.Records: the rights of a role that is not composed for one event.
func (r *Repository) RoleSet(ctx context.Context, key string) (rights.Set, bool, error) {
	roles, err := r.Roles(ctx)
	if err != nil {
		return nil, false, err
	}
	for _, role := range roles {
		if role.Key == key {
			names := make([]string, len(role.Rights))
			for i, right := range role.Rights {
				names[i] = string(right)
			}
			return rights.RoleSet(role.Builtin, names), true, nil
		}
	}
	return nil, false, nil
}

func grantsOf(rows []postgres.ListUserRoleGrantsRow) rights.Grants {
	var out rights.Grants
	for _, row := range rows {
		g := rights.Grant{Role: row.RoleKey, Full: row.Builtin, Rights: asRights(row.Rights)}
		if row.ExpiresAt.Valid {
			g.ExpiresAt = row.ExpiresAt.Time
		}
		if row.ModuleID.Valid {
			if out.Modules == nil {
				out.Modules = map[uuid.UUID][]rights.Grant{}
			}
			out.Modules[row.ModuleID.UUID] = append(out.Modules[row.ModuleID.UUID], g)
			continue
		}
		if !row.EventID.Valid {
			out.All = append(out.All, g)
			continue
		}
		if out.Events == nil {
			out.Events = map[uuid.UUID][]rights.Grant{}
		}
		out.Events[row.EventID.UUID] = append(out.Events[row.EventID.UUID], g)
	}
	return out
}

// Roles returns the roles that are not composed for one event, as the database has them now.
func (r *Repository) Roles(ctx context.Context) ([]rights.Role, error) {
	rows, err := r.queries(ctx).ListReadyRoleRights(ctx)
	if err != nil {
		return nil, err
	}
	out := make([]rights.Role, len(rows))
	for i, row := range rows {
		out[i] = rights.Role{Key: row.Key, Name: row.Name, Description: row.Description, Kind: rights.Kind(row.Kind),
			Builtin: row.Builtin, System: row.System, Rights: rights.NewSet(asRights(row.Rights)...).List()}
	}
	return out, nil
}

// ModuleOwner returns the event that owns the module; uuid.Nil for a catalog module and for one that is not there.
func (r *Repository) ModuleOwner(ctx context.Context, moduleID uuid.UUID) (uuid.UUID, error) {
	owner, err := r.queries(ctx).RightsModuleOwner(ctx, moduleID)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return uuid.Nil, nil
	case err != nil:
		return uuid.Nil, err
	}
	return owner.UUID, nil
}

// FileModules returns the modules whose versions hold the file.
func (r *Repository) FileModules(ctx context.Context, fileID uuid.UUID) ([]uuid.UUID, error) {
	return r.queries(ctx).ListFileExerciseIDs(ctx, postgres.ListFileExerciseIDsParams{FileID: fileID, RefType: mediaModel.RefTypeExerciseVersion})
}
