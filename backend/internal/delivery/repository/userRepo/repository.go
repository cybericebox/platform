// Package userRepo is the repository for the User aggregate: it accepts and
// returns whole domain entities (userModel.User) and keeps all pgtype/sqlc
// mapping out of the business layer.
//
// Narrow queries deliberately NOT wrapped here:
//   - UpdateUserLastSeen — async hot path (protection.touchAsync); it is also
//     excluded from the UpdateUser column set so a full-row write cannot race
//     it (lost update); MarkUserInvitationSent likewise writes only
//     invitation_sent_at, the retention clock of unconfirmed accounts;
//   - reads for lists/stats (ListUsersCursor, Count*, RegistrationsByDay...) —
//     query-side shapes, not aggregate loads;
//   - DeleteUserSessions / DeleteUserProviders — set operations on other tables.
package userRepo

import (
	"context"
	"slices"
	"strings"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
)

// Queries is the narrow slice of the sqlc Querier this repository needs. It is
// satisfied by both the pool-backed Querier and the transaction-scoped
// repository handed out by the unit of work, so flows can run Update inside a
// UoW: userRepo.New(txRepo).
type Queries interface {
	CreateUser(ctx context.Context, arg postgres.CreateUserParams) (postgres.User, error)
	GetUserByID(ctx context.Context, id uuid.UUID) (postgres.User, error)
	GetUserByEmail(ctx context.Context, email string) (postgres.User, error)
	UpdateUser(ctx context.Context, arg postgres.UpdateUserParams) (int64, error)
	// provider links are part of the User aggregate's identity
	GetUserByProvider(ctx context.Context, arg postgres.GetUserByProviderParams) (postgres.User, error)
	CreateUserProvider(ctx context.Context, arg postgres.CreateUserProviderParams) (postgres.UserProvider, error)
	GetUserProviders(ctx context.Context, userID uuid.UUID) ([]postgres.UserProvider, error)
	CountUsersFacet(
		ctx context.Context,
		arg postgres.CountUsersFacetParams,
	) ([]postgres.CountUsersFacetRow, error)
	ListUserParticipations(
		ctx context.Context,
		userID uuid.UUID,
	) ([]postgres.ListUserParticipationsRow, error)
	ListUserProvidersForUsers(
		ctx context.Context,
		userIds []uuid.UUID,
	) ([]postgres.ListUserProvidersForUsersRow, error)
	DeleteUserProvider(ctx context.Context, arg postgres.DeleteUserProviderParams) (int64, error)
	CountUserLoginMethods(ctx context.Context, userID uuid.UUID) (int64, error)
	DeleteUserProviders(ctx context.Context, userID uuid.UUID) (int64, error)
	// list / stat query shapes + async last-seen touch
	ListUsersCursor(ctx context.Context, arg postgres.ListUsersCursorParams) ([]postgres.User, error)
	ListUsersPage(ctx context.Context, arg postgres.ListUsersPageParams) ([]postgres.User, error)
	CountUsers(ctx context.Context, arg postgres.CountUsersParams) (int64, error)
	LookupPeople(ctx context.Context, arg postgres.LookupPeopleParams) ([]postgres.LookupPeopleRow, error)
	ListBroadcastAudienceNames(ctx context.Context, arg postgres.ListBroadcastAudienceNamesParams) ([]postgres.ListBroadcastAudienceNamesRow, error)
	SetUserPlatformRole(ctx context.Context, arg postgres.SetUserPlatformRoleParams) error
	AccountRoleExists(ctx context.Context, key string) (bool, error)
	ListUserDirectRoles(ctx context.Context, userID uuid.UUID) ([]string, error)
	ListUserRolesOf(ctx context.Context, ids []uuid.UUID) ([]postgres.ListUserRolesOfRow, error)
	CountUsersByRole(ctx context.Context, role string) (int64, error)
	CountUsersByRoleAll(ctx context.Context) ([]postgres.CountUsersByRoleAllRow, error)
	CountUsersByStatus(ctx context.Context, status string) (int64, error)
	CountUsersCreatedSince(ctx context.Context, createdAt time.Time) (int64, error)
	CountUsersActiveSince(ctx context.Context, lastSeen time.Time) (int64, error)
	AvgDailyActiveSince(ctx context.Context, createdAt time.Time) (float64, error)
	RegistrationsByDaySince(ctx context.Context, createdAt time.Time) ([]postgres.RegistrationsByDaySinceRow, error)
	UpdateUserLastSeen(ctx context.Context, arg postgres.UpdateUserLastSeenParams) (int64, error)
	GetUserAccess(ctx context.Context, id uuid.UUID) (postgres.GetUserAccessRow, error)
	MarkUserInvitationSent(ctx context.Context, arg postgres.MarkUserInvitationSentParams) (int64, error)
}

// PeopleFilter narrows people by access group, event and last sign-in. Every
// field that is set narrows; the values of one field add up. Zero means any.
type PeopleFilter struct {
	// GroupIDs: a member of any of these groups that is not archived.
	GroupIDs []uuid.UUID
	// EventIDs: of any of these events, as EventPart says: participants
	// (approved), staff or everyone.
	EventIDs  []uuid.UUID
	EventPart string
	// ActiveDays: signed in within that many days.
	ActiveDays int32
}

// ListParams is the keyset-page + role-filter query for the admin user list.
type ListParams struct {
	PeopleFilter
	Search          string
	Roles           []string
	Statuses        []string
	CursorCreatedAt time.Time
	CursorID        uuid.UUID
	Limit           int32
}

type PageParams struct {
	PeopleFilter
	Search string
	Roles  []string
	// Statuses and SignIns: any of them; empty does not filter.
	Statuses []string
	SortBy   string
	SortDir  string
	Limit    int32
	Offset   int32
	// EmailConfirmed is "", "true" or "false"; SignIns are "password", "google" or "passkey" (passkey
	// matches nobody until passkeys are stored); InactiveDays 0 means any.
	EmailConfirmed string
	SignIns        []string
	InactiveDays   int32
}

// RoleCount / DayCount are domain-typed stat rows for the admin dashboard.
type (
	RoleCount struct {
		Role  rbac.Role
		Count int64
	}
	DayCount struct {
		Day   time.Time
		Count int64
	}
)

type Repository struct {
	q Queries
}

func New(q Queries) *Repository {
	return &Repository{q: q}
}

// ── list / stats (admin dashboard) ──

// ListCursor returns a keyset page of users as domain entities.
func (r *Repository) ListCursor(ctx context.Context, p ListParams) ([]userModel.User, error) {
	rows, err := r.q.ListUsersCursor(ctx, postgres.ListUsersCursorParams{
		GroupIds: p.GroupIDs, EventIds: p.EventIDs, EventPart: p.EventPart, ActiveDays: p.ActiveDays,
		Search: p.Search, Roles: p.Roles, Statuses: p.Statuses, CursorCreatedAt: p.CursorCreatedAt, CursorID: p.CursorID, LimitVal: p.Limit,
	})
	if err != nil {
		return nil, err
	}
	out := make([]userModel.User, 0, len(rows))
	for _, row := range rows {
		out = append(out, ToDomain(row))
	}
	return out, nil
}

func (r *Repository) ListPage(ctx context.Context, p PageParams) ([]userModel.User, error) {
	rows, err := r.q.ListUsersPage(ctx, postgres.ListUsersPageParams{
		Search: p.Search, Roles: p.Roles, Statuses: p.Statuses, SortBy: p.SortBy,
		SortDir: p.SortDir, LimitVal: p.Limit, OffsetVal: p.Offset,
		EmailConfirmed: p.EmailConfirmed, SignIns: p.SignIns, InactiveDays: p.InactiveDays,
		GroupIds: p.GroupIDs, EventIds: p.EventIDs, EventPart: p.EventPart, ActiveDays: p.ActiveDays,
	})
	if err != nil {
		return nil, err
	}
	out := make([]userModel.User, 0, len(rows))
	for _, row := range rows {
		out = append(out, ToDomain(row))
	}
	return out, nil
}

// Person is what the search of people shows of an account.
type Person struct {
	ID                                  uuid.UUID
	FirstName, LastName, Email, Picture string
}

// Lookup finds up to ten active people by a part of their name, or by their exact address.
func (r *Repository) Lookup(ctx context.Context, text string) ([]Person, error) {
	escaped := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(text)
	rows, err := r.q.LookupPeople(ctx, postgres.LookupPeopleParams{Pattern: "%" + escaped + "%", Prefix: escaped + "%", Address: text})
	if err != nil {
		return nil, err
	}
	out := make([]Person, len(rows))
	for i, row := range rows {
		out[i] = Person{ID: row.ID, FirstName: row.FirstName, LastName: row.LastName, Email: row.Email, Picture: row.Picture}
	}
	return out, nil
}

// Choosable counts which of the events and groups a filter names exist; an
// archived group does not count.
func (r *Repository) Choosable(ctx context.Context, eventIDs, groupIDs []uuid.UUID) (events, groups int, err error) {
	rows, err := r.q.ListBroadcastAudienceNames(ctx, postgres.ListBroadcastAudienceNamesParams{
		EventIds: append([]uuid.UUID{}, eventIDs...), GroupIds: append([]uuid.UUID{}, groupIDs...), Roles: []string{},
	})
	if err != nil {
		return 0, 0, err
	}
	for _, row := range rows {
		switch {
		case row.Kind == "event":
			events++
		case row.Kind == "group" && row.Live:
			groups++
		}
	}
	return events, groups, nil
}

// Count returns the number of users matching the search/roles filter.
func (r *Repository) Count(ctx context.Context, search string, roles, statuses []string) (int64, error) {
	return r.q.CountUsers(ctx, postgres.CountUsersParams{Search: search, Roles: roles, Statuses: statuses})
}

// CountFiltered counts the users of an offset-mode list with all its filters.
func (r *Repository) CountFiltered(ctx context.Context, p PageParams) (int64, error) {
	return r.q.CountUsers(ctx, postgres.CountUsersParams{
		Search: p.Search, Roles: p.Roles, Statuses: p.Statuses,
		EmailConfirmed: p.EmailConfirmed, SignIns: p.SignIns, InactiveDays: p.InactiveDays,
		GroupIds: p.GroupIDs, EventIds: p.EventIDs, EventPart: p.EventPart, ActiveDays: p.ActiveDays,
	})
}

// PrimaryRole is the one role shown where there is room for one, out of those held on everything: full access, the
// administrator, the observer; an account with none of them is a user.
func PrimaryRole(roles []string) rbac.Role {
	for _, role := range []rbac.Role{rbac.RoleSuperAdmin, rbac.RoleAdmin, rbac.RoleAdminViewer} {
		if slices.Contains(roles, string(role)) {
			return role
		}
	}
	return rbac.RoleUser
}

// RoleOf is PrimaryRole of one account.
func (r *Repository) RoleOf(ctx context.Context, userID uuid.UUID) (rbac.Role, error) {
	roles, err := r.RolesOf(ctx, []uuid.UUID{userID})
	if err != nil {
		return "", err
	}
	return PrimaryRole(roles[userID]), nil
}

// DirectRoles are the roles given to the person themself on everything.
func (r *Repository) DirectRoles(ctx context.Context, userID uuid.UUID) ([]string, error) {
	return r.q.ListUserDirectRoles(ctx, userID)
}

// SetPlatformRole gives the account one role on everything in place of the one it was given; the plain user role gives
// none. It is the only write of the role of an existing account.
func (r *Repository) SetPlatformRole(ctx context.Context, userID uuid.UUID, role rbac.Role) error {
	return r.q.SetUserPlatformRole(ctx, postgres.SetUserPlatformRoleParams{UserID: userID, Role: string(role)})
}

// AccountRoleExists reports whether an account can be given the role.
func (r *Repository) AccountRoleExists(ctx context.Context, key string) (bool, error) {
	return r.q.AccountRoleExists(ctx, key)
}

// RolesOf returns, for each of the accounts, the roles held on everything (their own and through groups).
func (r *Repository) RolesOf(ctx context.Context, ids []uuid.UUID) (map[uuid.UUID][]string, error) {
	rows, err := r.q.ListUserRolesOf(ctx, ids)
	if err != nil {
		return nil, err
	}
	out := make(map[uuid.UUID][]string, len(rows))
	for _, row := range rows {
		out[row.ID] = row.Roles
	}
	return out, nil
}

// CountByRole returns the number of users with a role.
func (r *Repository) CountByRole(ctx context.Context, role string) (int64, error) {
	return r.q.CountUsersByRole(ctx, role)
}

// CountByRoleAll returns per-role user counts.
func (r *Repository) CountByRoleAll(ctx context.Context) ([]RoleCount, error) {
	rows, err := r.q.CountUsersByRoleAll(ctx)
	if err != nil {
		return nil, err
	}
	out := make([]RoleCount, 0, len(rows))
	for _, row := range rows {
		out = append(out, RoleCount{Role: rbac.Role(row.Role), Count: row.Count})
	}
	return out, nil
}

// CountByStatus returns the number of users with a status.
func (r *Repository) CountByStatus(ctx context.Context, status string) (int64, error) {
	return r.q.CountUsersByStatus(ctx, status)
}

// CountCreatedSince returns the number of users created since t.
func (r *Repository) CountCreatedSince(ctx context.Context, t time.Time) (int64, error) {
	return r.q.CountUsersCreatedSince(ctx, t)
}

// CountActiveSince returns the number of users last-seen since t.
func (r *Repository) CountActiveSince(ctx context.Context, t time.Time) (int64, error) {
	return r.q.CountUsersActiveSince(ctx, t)
}

// AvgDailyActiveSince returns the average daily active users since t.
func (r *Repository) AvgDailyActiveSince(ctx context.Context, t time.Time) (float64, error) {
	return r.q.AvgDailyActiveSince(ctx, t)
}

// RegistrationsByDaySince returns per-day registration counts since t.
func (r *Repository) RegistrationsByDaySince(ctx context.Context, t time.Time) ([]DayCount, error) {
	rows, err := r.q.RegistrationsByDaySince(ctx, t)
	if err != nil {
		return nil, err
	}
	out := make([]DayCount, 0, len(rows))
	for _, row := range rows {
		out = append(out, DayCount{Day: row.Day, Count: row.Count})
	}
	return out, nil
}

// MarkInvitationSent records when an invitation email was queued for a still
// unconfirmed account (event or platform invitation); the 30-day retention
// clock of unconfirmed accounts restarts from it.
func (r *Repository) MarkInvitationSent(ctx context.Context, id uuid.UUID, at time.Time) (int64, error) {
	return r.q.MarkUserInvitationSent(ctx, postgres.MarkUserInvitationSentParams{ID: id, SentAt: at})
}

// TouchLastSeen moves the user's last_seen forward (the batched write; never backward). Excluded from the
// whole-row UpdateUser column set so a full write cannot race it.
func (r *Repository) TouchLastSeen(ctx context.Context, id uuid.UUID, at time.Time) (int64, error) {
	return r.q.UpdateUserLastSeen(ctx, postgres.UpdateUserLastSeenParams{ID: id, SeenAt: at})
}

// Access is what a request needs to know of its caller: the global role and the status.
type Access struct {
	Status userModel.UserStatus
	// Version is users.access_version: it changes with every change of the user's grants.
	Version int64
}

// GetAccess is the one query of a signed-in request (not found for a deleted account).
func (r *Repository) GetAccess(ctx context.Context, id uuid.UUID) (Access, error) {
	row, err := r.q.GetUserAccess(ctx, id)
	if err != nil {
		return Access{}, err
	}
	return Access{Status: userModel.UserStatus(row.Status), Version: row.AccessVersion}, nil
}

// ── provider links (part of the User aggregate identity) ──

// GetByProvider loads the user owning a provider identity.
func (r *Repository) GetByProvider(ctx context.Context, provider, providerUserID string) (userModel.User, error) {
	row, err := r.q.GetUserByProvider(ctx, postgres.GetUserByProviderParams{Provider: provider, ProviderUserID: providerUserID})
	if err != nil {
		return userModel.User{}, err
	}
	return ToDomain(row), nil
}

// LinkProvider adds a provider identity to a user. Returns the raw error so the
// caller can classify a unique-violation (identity already linked).
func (r *Repository) LinkProvider(ctx context.Context, id, userID uuid.UUID, provider, providerUserID string) error {
	_, err := r.q.CreateUserProvider(ctx, postgres.CreateUserProviderParams{
		ID: id, UserID: userID, Provider: provider, ProviderUserID: providerUserID,
	})
	return err
}

// UnlinkProvider removes a provider identity from a user.
func (r *Repository) UnlinkProvider(ctx context.Context, userID uuid.UUID, provider string) (int64, error) {
	return r.q.DeleteUserProvider(ctx, postgres.DeleteUserProviderParams{UserID: userID, Provider: provider})
}

// ListProviders returns the provider names linked to a user.
// ProvidersOf lists the provider links of many users at once (one query).
func (r *Repository) ProvidersOf(
	ctx context.Context,
	ids []uuid.UUID,
) (map[uuid.UUID][]string, error) {
	out := make(map[uuid.UUID][]string, len(ids))
	if len(ids) == 0 {
		return out, nil
	}
	rows, err := r.q.ListUserProvidersForUsers(ctx, ids)
	if err != nil {
		return nil, err
	}
	for _, row := range rows {
		out[row.UserID] = append(out[row.UserID], row.Provider)
	}
	return out, nil
}

func (r *Repository) ListProviders(ctx context.Context, userID uuid.UUID) ([]string, error) {
	rows, err := r.q.GetUserProviders(ctx, userID)
	if err != nil {
		return nil, err
	}
	out := make([]string, 0, len(rows))
	for _, p := range rows {
		out = append(out, p.Provider)
	}
	return out, nil
}

// CountLoginMethods reports how many login methods (provider links) a user has.
func (r *Repository) CountLoginMethods(ctx context.Context, userID uuid.UUID) (int64, error) {
	return r.q.CountUserLoginMethods(ctx, userID)
}

// DeleteProviders removes every provider link of a user.
func (r *Repository) DeleteProviders(ctx context.Context, userID uuid.UUID) (int64, error) {
	return r.q.DeleteUserProviders(ctx, userID)
}

// Create persists a whole domain user; every column value including
// timestamps comes from the entity (domain-owned defaults).
func (r *Repository) Create(ctx context.Context, u userModel.User) (userModel.User, error) {
	row, err := r.q.CreateUser(ctx, postgres.CreateUserParams{
		ID:             u.ID,
		Email:          userModel.NormalizeEmail(u.Email),
		FirstName:      u.FirstName,
		LastName:       u.LastName,
		HashedPassword: textFromString(u.HashedPassword),
		Picture:        u.Picture,
		Status:         string(u.Status),
		EmailConfirmed: u.EmailConfirmed,
		LastSeen:       u.LastSeen,
		UpdatedAt:      timestamptzFromTime(u.UpdatedAt),
		CreatedAt:      u.CreatedAt,
	})
	if err != nil {
		return userModel.User{}, err
	}
	return ToDomain(row), nil
}

// GetByID loads one (non-deleted) user. Not found propagates the raw repo
// error for the caller to classify (repositoryTools.IsObjectNotFoundError).
func (r *Repository) GetByID(ctx context.Context, id uuid.UUID) (userModel.User, error) {
	row, err := r.q.GetUserByID(ctx, id)
	if err != nil {
		return userModel.User{}, err
	}
	return ToDomain(row), nil
}

// GetByEmail loads one (non-deleted) user by address.
func (r *Repository) GetByEmail(ctx context.Context, email string) (userModel.User, error) {
	row, err := r.q.GetUserByEmail(ctx, userModel.NormalizeEmail(email))
	if err != nil {
		return userModel.User{}, err
	}
	return ToDomain(row), nil
}

// Update writes the whole aggregate in one statement (last_seen and
// created_at excluded — see the package comment), guarded by an optimistic
// lock: expectedUpdatedAt is the UpdatedAt the caller LOADED (before the
// domain mutation touched it). Zero rows affected means the row vanished or
// was modified concurrently — the caller re-reads to tell which.
func (r *Repository) Update(ctx context.Context, u userModel.User, expectedUpdatedAt time.Time) (int64, error) {
	return r.q.UpdateUser(ctx, postgres.UpdateUserParams{
		ExpectedUpdatedAt: timestamptzFromTime(expectedUpdatedAt),
		ID:                u.ID,
		Email:             userModel.NormalizeEmail(u.Email),
		FirstName:         u.FirstName,
		LastName:          u.LastName,
		HashedPassword:    textFromString(u.HashedPassword),
		Picture:           u.Picture,
		Status:            string(u.Status),
		EmailConfirmed:    u.EmailConfirmed,
		TosAcceptedAt:     timestamptzFromPtr(u.TosAcceptedAt),
		LegalDocuments:    userModel.CanonicalDocuments(u.LegalDocuments),
		UpdatedAt:         timestamptzFromTime(u.UpdatedAt),
		UpdatedBy:         u.UpdatedBy,
		DeletedAt:         timestamptzFromPtr(u.DeletedAt),
	})
}

// ToDomain maps a sqlc row to the domain entity. Exported so flows that still
// read rows via narrow queries can lift them into the domain.
func ToDomain(row postgres.User) userModel.User {
	return userModel.User{
		ID:             row.ID,
		Email:          row.Email,
		FirstName:      row.FirstName,
		LastName:       row.LastName,
		HashedPassword: row.HashedPassword.String,
		Picture:        row.Picture,
		Status:         userModel.UserStatus(row.Status),
		EmailConfirmed: row.EmailConfirmed,
		TosAcceptedAt:  ptrFromTimestamptz(row.TosAcceptedAt),
		LegalDocuments: row.LegalDocuments,
		LastSeen:       row.LastSeen,
		UpdatedAt:      row.UpdatedAt.Time,
		UpdatedBy:      row.UpdatedBy,
		DeletedAt:      ptrFromTimestamptz(row.DeletedAt),
		CreatedAt:      row.CreatedAt,
	}
}

// ── pgtype mapping helpers (the only place they exist for users) ────────────

func textFromString(s string) pgtype.Text {
	if s == "" {
		return pgtype.Text{}
	}
	return pgtype.Text{String: s, Valid: true}
}

func timestamptzFromTime(t time.Time) pgtype.Timestamptz {
	if t.IsZero() {
		return pgtype.Timestamptz{}
	}
	return pgtype.Timestamptz{Time: t, Valid: true}
}

func timestamptzFromPtr(t *time.Time) pgtype.Timestamptz {
	if t == nil {
		return pgtype.Timestamptz{}
	}
	return pgtype.Timestamptz{Time: *t, Valid: true}
}

func ptrFromTimestamptz(ts pgtype.Timestamptz) *time.Time {
	if !ts.Valid {
		return nil
	}
	return new(ts.Time)
}

func int4FromInt32(v int32) pgtype.Int4 {
	if v == 0 {
		return pgtype.Int4{}
	}
	return pgtype.Int4{Int32: v, Valid: true}
}

// Participation is one event the user takes part in or works for.
type Participation struct {
	EventID   uuid.UUID
	EventName string
	EventTag  string
	TeamID    *uuid.UUID
	TeamName  string
	// Role: participant (no team yet), captain, member, or owner / manager / viewer of the event.
	Role   string
	Status int16
}

// Participations lists the events of the user.
func (r *Repository) Participations(
	ctx context.Context,
	userID uuid.UUID,
) ([]Participation, error) {
	rows, err := r.q.ListUserParticipations(ctx, userID)
	if err != nil {
		return nil, err
	}
	out := make([]Participation, 0, len(rows))
	for _, row := range rows {
		item := Participation{
			EventID:   row.EventID,
			EventName: row.EventName,
			EventTag:  row.EventTag,
			TeamName:  row.TeamName,
			Role:      row.Role,
			Status:    row.Status,
		}
		if row.TeamID.Valid {
			id := row.TeamID.UUID
			item.TeamID = &id
		}
		out = append(out, item)
	}
	return out, nil
}

// Facet counts the users per value of a field (role, status, emailConfirmed, signIn) under the filters of the table;
// the caller has already left the field's own filter empty.
func (r *Repository) Facet(
	ctx context.Context,
	field string,
	p PageParams,
) (map[string]int64, error) {
	rows, err := r.q.CountUsersFacet(ctx, postgres.CountUsersFacetParams{
		Field: field, Search: p.Search, Roles: p.Roles, Statuses: p.Statuses,
		EmailConfirmed: p.EmailConfirmed, SignIns: p.SignIns, InactiveDays: p.InactiveDays,
		GroupIds: p.GroupIDs, EventIds: p.EventIDs, EventPart: p.EventPart, ActiveDays: p.ActiveDays,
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
