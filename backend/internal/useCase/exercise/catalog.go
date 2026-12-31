package exercise

import (
	"context"
	"strings"
	"time"

	"github.com/cybericebox/platform/backend/pkg/safeconv"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/model/rbac"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/exerciseRepo"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	coverModel "github.com/cybericebox/platform/backend/internal/model/cover"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	mediaModel "github.com/cybericebox/platform/backend/internal/model/media"
	"github.com/cybericebox/platform/backend/pkg/pagination"
)

const defaultTagLimit = 50

// Keyset sentinels — see auth.ListUsers.
var maxUUID = uuid.Must(uuid.FromString("ffffffff-ffff-ffff-ffff-ffffffffffff"))
var cursorSentinelTime = time.Date(9999, 12, 31, 23, 59, 59, 0, time.UTC)

// CreateExercise persists a new catalog entry, or an event exercise when
// OwnerEventID is set. Authorization: CreateExerciseFor.
func (u *ExerciseUseCase) CreateExercise(ctx context.Context, in CreateExerciseInput) (ExerciseView, error) {
	var (
		e   exerciseModel.Exercise
		err error
	)
	if in.OwnerEventID != nil {
		e, err = exerciseModel.NewEventExercise(in.Name, in.Description, in.Tags, *in.OwnerEventID, in.CreatedBy, time.Now())
	} else {
		e, err = exerciseModel.NewExercise(in.Name, in.Description, in.Tags, in.CreatedBy, time.Now())
	}
	if err != nil {
		return ExerciseView{}, err
	}
	created, err := u.exercises.Create(ctx, e)
	if err != nil {
		return ExerciseView{}, classifyExerciseWriteError(err, "create")
	}
	return u.exerciseView(ctx, created)
}

// CreateExerciseFor checks where the caller may create (catalog: admins;
// event: its managers) and creates.
func (u *ExerciseUseCase) CreateExerciseFor(ctx context.Context, actor Actor, in CreateExerciseInput) (ExerciseView, error) {
	if err := u.requireCreateScope(ctx, actor, in.OwnerEventID); err != nil {
		return ExerciseView{}, err
	}
	in.CreatedBy = actor.UserID
	view, err := u.CreateExercise(ctx, in)
	if err != nil {
		return ExerciseView{}, err
	}
	return u.decorateView(ctx, actor, view)
}

// GetExerciseFor returns the card with the W4 ownership block and the
// caller's permissions (authorization happened in the route).
func (u *ExerciseUseCase) GetExerciseFor(ctx context.Context, actor Actor, id uuid.UUID) (ExerciseView, error) {
	view, err := u.GetExercise(ctx, id)
	if err != nil {
		return ExerciseView{}, err
	}
	view, err = u.decorateView(ctx, actor, view)
	if err != nil {
		return ExerciseView{}, err
	}
	// The identity columns are the public projection. Only a full working-copy
	// reader receives the draft metadata, just like that reader's version content.
	if view.Permissions.CanRead && view.DraftVersionID != nil {
		draft, readErr := u.exercises.GetDraft(ctx, id)
		if readErr == nil && draft.Name != "" {
			view.Name, view.Description, view.Tags = draft.Name, draft.Description, draft.Tags
			e, entityErr := u.exercises.GetByID(ctx, id)
			if entityErr != nil {
				return ExerciseView{}, model.ErrPlatform.WithError(entityErr).WithMessage("Failed to get exercise").Err()
			}
			view.Cover = cover(e, view.Name, view.Tags, view.Description)
		} else if readErr != nil && !repositoryTools.IsObjectNotFoundError(readErr) {
			return ExerciseView{}, model.ErrPlatform.WithError(readErr).WithMessage("Failed to read working metadata").Err()
		}
	}
	return view, nil
}

// decorateView fills names, infrastructure, the access list, a pending
// proposal and the caller's permissions.
func (u *ExerciseUseCase) decorateView(ctx context.Context, actor Actor, view ExerciseView) (ExerciseView, error) {
	e, err := u.exercises.GetByID(ctx, view.ID)
	if err != nil {
		return ExerciseView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get exercise").Err()
	}
	viewer, err := u.viewerFilter(ctx, actor)
	if err != nil {
		return ExerciseView{}, err
	}
	extras, err := u.exercises.CardExtras(ctx, []uuid.UUID{view.ID}, viewer)
	if err != nil {
		return ExerciseView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to decorate exercise").Err()
	}
	applyExtras(&view.ExerciseScopeView, extras[view.ID])
	if view.Permissions, err = u.permissionsFor(ctx, actor, e); err != nil {
		return ExerciseView{}, err
	}
	if err = u.accessCard(ctx, actor, e, &view.Permissions); err != nil {
		return ExerciseView{}, err
	}
	if err = u.applyAccessEvents(ctx, actor, []*ExerciseScopeView{&view.ExerciseScopeView}, []uuid.UUID{e.ID}); err != nil {
		return ExerciseView{}, err
	}
	if err = u.applyResources(ctx, actor, []*ExerciseScopeView{&view.ExerciseScopeView}, []uuid.UUID{e.ID}); err != nil {
		return ExerciseView{}, err
	}
	applyByPermission([]*ExerciseScopeView{&view.ExerciseScopeView}, []uuid.UUID{e.ID}, extras)
	if extras[view.ID].WideOnly {
		if err = u.showAcceptedVersion(ctx, actor, e, &view); err != nil {
			return ExerciseView{}, err
		}
	}
	return view, nil
}

// showAcceptedVersion puts the card of a module reached only through "all events" on the accepted version: the columns
// of the module follow the latest publication, which this reader does not have.
func (u *ExerciseUseCase) showAcceptedVersion(ctx context.Context, actor Actor, e exerciseModel.Exercise, view *ExerciseView) error {
	versionID, _, err := u.exercises.ViewerVersion(ctx, e.ID, actor.UserID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to check exercise access").Err()
	}
	version, err := u.exercises.GetVersion(ctx, versionID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return exerciseModel.ErrExerciseNotFound.Err()
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get the accepted version").Err()
	}
	view.Name, view.Description, view.Tags = version.Name, version.Description, version.Tags
	view.PublishedVersionID, view.DraftVersionID, view.HasChanges = &version.ID, nil, false
	view.DraftRevision, view.DraftUpdatedAt, view.DraftUpdatedBy, view.DraftUpdatedByName = "", nil, nil, ""
	view.UpdatedBy, view.UpdatedByName, view.PendingProposalID = nil, "", nil
	if version.PublishedAt != nil {
		view.UpdatedAt = *version.PublishedAt
	}
	view.Cover = cover(e, view.Name, view.Tags, view.Description)
	view.Permissions.CanUse = true
	return nil
}

// applyByPermission says which modules keep sources, to whoever may edit them, and takes the mark of a never published
// module (it is read from the draft and names a task of it) from whoever does not see the draft. The permissions of the
// views are set.
func applyByPermission(views []*ExerciseScopeView, ids []uuid.UUID, extras map[uuid.UUID]exerciseRepo.CardExtras) {
	for i, v := range views {
		if extras[ids[i]].OfDraft && v.Scope != "event" && !v.Permissions.CanViewDraft {
			v.Fit, v.StateTask = "", ""
		}
		if s := extras[ids[i]].Sources; s != nil && v.Permissions.CanEdit {
			v.Sources = &SourcesView{Files: s.Files, Size: s.Size}
		}
	}
}

// applyResources fills totals, infrastructure and the resource-heavy mark from
// the same actor-visible snapshots as the catalog metadata (one query for the page).
func (u *ExerciseUseCase) applyResources(ctx context.Context, actor Actor, views []*ExerciseScopeView, ids []uuid.UUID) error {
	visible, err := u.visibleResources(ctx, actor, ids)
	if err != nil {
		return err
	}
	for i, v := range views {
		if r, ok := visible[ids[i]]; ok {
			v.Resources, v.ResourceHeavy, v.Infrastructure, v.UsesConsole, v.HasMissingSecrets = r.Range, r.Heavy, r.Infrastructure, r.Console, r.MissingSecrets
		}
	}
	return nil
}

// applyAccessEvents fills the "selected events" of the views (one query for
// all of them). Only platform readers learn which events those are.
func (u *ExerciseUseCase) applyAccessEvents(ctx context.Context, actor Actor, views []*ExerciseScopeView, ids []uuid.UUID) error {
	viewer, err := u.viewerFilter(ctx, actor)
	if err != nil || viewer.Valid {
		return err
	}
	selected := make([]uuid.UUID, 0, len(ids))
	for i, v := range views {
		if v.Scope == "catalog" && v.AccessLevel == "selected" {
			selected = append(selected, ids[i])
		}
	}
	if len(selected) == 0 {
		return nil
	}
	access, err := u.exercises.AccessEventsOf(ctx, selected)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to list exercise access").Err()
	}
	for i, v := range views {
		for _, ref := range access[ids[i]] {
			v.AccessEventIDs = append(v.AccessEventIDs, ref.ID)
			v.AccessEvents = append(v.AccessEvents, EventRef{ID: ref.ID, Name: ref.Name})
		}
	}
	return nil
}

func applyExtras(v *ExerciseScopeView, extras exerciseRepo.CardExtras) {
	v.OwnerEventName = extras.OwnerEventName
	if v.OwnerEventID != nil {
		v.OwnerEvent = &EventRef{ID: *v.OwnerEventID, Name: extras.OwnerEventName}
	}
	v.Infrastructure = extras.Infrastructure
	v.Fit, v.StateTask = extras.Fit, extras.StateTask
	v.PendingProposalID = uuidPtr(extras.PendingProposalID)
	v.OpenToAllEvents = extras.OpenToAll && !extras.WideOnly
	v.OpenTo = openTo(extras.OpenToAll)
	if v.ForkedFrom != nil {
		v.ForkedFrom.ExerciseName = extras.ForkedFromName
	}
}

// openTo names the wide recipients a module is open to now; a waiting offer is not one of them.
func openTo(allEvents bool) []string {
	if allEvents {
		return []string{OpenToEvents}
	}
	return []string{}
}

// ListExercisesFor lists what the caller may read (admins: everything) with
// the ownership block and per-item permissions.
func (u *ExerciseUseCase) ListExercisesFor(ctx context.Context, actor Actor, f ExercisesFilter) (ExercisesListResult, error) {
	viewer, err := u.viewerFilter(ctx, actor)
	if err != nil {
		return ExercisesListResult{}, err
	}
	result, err := u.listExercises(ctx, f, visibilityFor(!viewer.Valid, actor.UserID, f))
	if err != nil {
		return ExercisesListResult{}, err
	}
	ids := make([]uuid.UUID, 0, len(result.Exercises))
	for _, item := range result.Exercises {
		ids = append(ids, item.ID)
	}
	extras, err := u.exercises.CardExtras(ctx, ids, viewer)
	if err != nil {
		return ExercisesListResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to decorate exercises").Err()
	}
	views := make([]*ExerciseScopeView, 0, len(result.Exercises))
	for i := range result.Exercises {
		item := &result.Exercises[i]
		applyExtras(&item.ExerciseScopeView, extras[item.ID])
		x := extras[item.ID]
		if !x.WideOnly {
			item.OpenToAllEvents = x.OpenToAll
		}
		// The list says it of every row it shows, so that it agrees with its own filter and order.
		item.OpenTo = openTo(x.OpenToAll)
		entity := listItemEntity(*item)
		if item.Permissions, err = u.permissionsFor(ctx, actor, entity); err != nil {
			return ExercisesListResult{}, err
		}
		if !item.Permissions.CanRead {
			// A published-only reader never learns about the working copy
			// (Status already ignores it in SQL).
			item.HasDraft = false
		}
		if extras[item.ID].WideOnly {
			// Reached only through "all events": the row shows the accepted version and nothing newer.
			item.UpdatedAt, item.PendingProposalID, item.HasPublished = item.CreatedAt, nil, true
			item.Permissions.CanUse = true
		}
		views = append(views, &item.ExerciseScopeView)
	}
	if err = u.applyAccessEvents(ctx, actor, views, ids); err != nil {
		return ExercisesListResult{}, err
	}
	if err = u.applyResources(ctx, actor, views, ids); err != nil {
		return ExercisesListResult{}, err
	}
	applyByPermission(views, ids, extras)
	return result, nil
}

// listItemEntity rebuilds the fields permissionsFor reads from a list item.
func listItemEntity(item ExerciseListItem) exerciseModel.Exercise {
	e := exerciseModel.Exercise{ID: item.ID, ArchivedAt: item.ArchivedAt, PublishedVersionID: uuid.NullUUID{Valid: item.HasPublished}}
	if item.Scope == "event" {
		e.Scope = exerciseModel.ScopeEvent
	}
	if item.OwnerEventID != nil {
		e.OwnerEventID = uuid.NullUUID{UUID: *item.OwnerEventID, Valid: true}
	}
	return e
}

// GetExercise returns the identity card. Route gate: exercises.read.
func (u *ExerciseUseCase) GetExercise(ctx context.Context, id uuid.UUID) (ExerciseView, error) {
	e, err := u.exercises.GetByID(ctx, id)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return ExerciseView{}, exerciseModel.ErrExerciseNotFound.Err()
		}
		return ExerciseView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get exercise").Err()
	}
	return u.exerciseView(ctx, e)
}

// ListExercises returns a keyset or offset page filtered by search, tags and
// archive state (default: active only). Route gate: exercises.read.
func (u *ExerciseUseCase) ListExercises(ctx context.Context, f ExercisesFilter) (ExercisesListResult, error) {
	return u.listExercises(ctx, f, visibilityFor(true, uuid.Nil, f))
}

func (u *ExerciseUseCase) listExercises(ctx context.Context, f ExercisesFilter, visibility exerciseRepo.Visibility) (ExercisesListResult, error) {
	limit := f.PageSize
	if limit <= 0 || limit > pagination.MaxPageSize {
		limit = pagination.DefaultPageSize
	}
	tags := f.Tags
	if tags == nil {
		tags = []string{}
	}
	archived := "exclude"
	if f.Archived == "only" || f.Status == string(exerciseModel.StatusArchived) {
		archived = "only"
	}
	if f.Page > 0 {
		sortBy := f.SortBy
		switch sortBy {
		case "name", "tags", "status", "updated", "author", "difficulty", "subtasks", "variants", "openTo":
		default:
			sortBy = "updated"
		}
		sortDir := f.SortDir
		if sortDir != "asc" {
			sortDir = "desc"
		}
		statuses, pageArchived := statusFilter(f)
		offset := (int64(f.Page) - 1) * int64(limit)
		if offset < 0 || offset > 2147483647 {
			return ExercisesListResult{}, model.ErrPlatform.WithMessage("Exercise page is out of range").Err()
		}
		params := exerciseRepo.PageParams{
			Search: f.Search, Tags: tags, TagsAll: normalizeTagFilter(f.TagsAll), TagsNone: normalizeTagFilter(f.TagsNone),
			AuthorIDs: f.AuthorIDs, Statuses: statuses, Archived: pageArchived,
			DifficultyMin: difficultyBound(f.DifficultyMin), DifficultyMax: difficultyBound(f.DifficultyMax),
			Difficulties: difficultyLevels(f.Difficulties), OpenTo: f.OpenTo,
			SortBy: sortBy, SortDir: sortDir, Limit: int32(limit), Offset: int32(offset), Visibility: visibility,
		}
		exercises, err := u.exercises.ListPage(ctx, params)
		if err != nil {
			return ExercisesListResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to list exercises").Err()
		}
		items := make([]ExerciseListItem, 0, len(exercises))
		for _, e := range exercises {
			item := toExerciseListItem(e.Exercise, e.Status)
			item.Cover = cover(e.Exercise, item.Name, item.Tags, item.Description)
			item.AuthorID = uuidPtr(e.AuthorID)
			item.AuthorName, item.AvgDifficulty, item.TaskCount, item.TaskNames, item.VariantCount = e.AuthorName, e.AvgDifficulty, e.TaskCount, e.TaskNames, e.VariantCount
			items = append(items, item)
		}
		total, err := u.exercises.CountPage(ctx, params)
		if err != nil {
			return ExercisesListResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to count exercises").Err()
		}
		return ExercisesListResult{Exercises: items, Total: total}, nil
	}
	curTs, curID := cursorSentinelTime, maxUUID
	if f.Cursor != uuid.Nil {
		if e, err := u.exercises.GetByID(ctx, f.Cursor); err == nil {
			curTs, curID = e.CreatedAt, e.ID
		}
	}
	exercises, err := u.exercises.ListCursor(ctx, exerciseRepo.ListParams{
		Search:          f.Search,
		Tags:            tags,
		Archived:        archived,
		Visibility:      visibility,
		CursorCreatedAt: curTs,
		CursorID:        curID,
		Limit:           int32(limit + 1),
	})
	if err != nil {
		return ExercisesListResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to list exercises").Err()
	}
	hasMore := false
	if len(exercises) > limit {
		hasMore = true
		exercises = exercises[:limit]
	}
	listed := make([]exerciseModel.Exercise, len(exercises))
	for i, e := range exercises {
		listed[i] = e.Exercise
	}
	authors := u.moduleAuthors(ctx, listed...)
	items := make([]ExerciseListItem, 0, len(exercises))
	for _, e := range exercises {
		item := toExerciseListItem(e.Exercise, e.Status)
		item.Cover = cover(e.Exercise, item.Name, item.Tags, item.Description)
		item.AuthorID = uuidPtr(authors[e.ID])
		items = append(items, item)
	}
	next := uuid.Nil
	if hasMore && len(exercises) > 0 {
		next = exercises[len(exercises)-1].ID
	}
	total, err := u.exercises.Count(ctx, f.Search, tags, archived, visibility)
	if err != nil {
		return ExercisesListResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to count exercises").Err()
	}
	return ExercisesListResult{Exercises: items, NextCursor: next, HasMore: hasMore, Total: total}, nil
}

// statusFilter turns the status filter (Status plus Statuses, unknown values dropped) into the statuses to keep
// and the archive filter of a page list: archived alone lists only archived tasks, archived with other statuses
// lists both, no archived keeps archived tasks out (unless Archived is "only").
func statusFilter(f ExercisesFilter) ([]string, string) {
	seen := map[string]bool{}
	statuses := make([]string, 0, len(f.Statuses)+1)
	archived := false
	for _, status := range append([]string{f.Status}, f.Statuses...) {
		if !exerciseModel.CatalogStatus(status).Valid() || seen[status] {
			continue
		}
		seen[status] = true
		statuses = append(statuses, status)
		archived = archived || status == string(exerciseModel.StatusArchived)
	}
	switch {
	case f.Archived == "only" || (archived && len(statuses) == 1):
		return statuses, "only"
	case archived:
		return statuses, "any"
	default:
		return statuses, "exclude"
	}
}

// normalizeTagFilter lower-cases and trims the tags of a filter (tags are stored lower-case), dropping empty ones.
func normalizeTagFilter(tags []string) []string {
	out := make([]string, 0, len(tags))
	for _, tag := range tags {
		if tag = strings.ToLower(strings.TrimSpace(tag)); tag != "" {
			out = append(out, tag)
		}
	}
	return out
}

// difficultyBound keeps a difficulty level bound within 1..5; anything else is no bound (0).
// difficultyLevels keeps the levels that exist.
func difficultyLevels(levels []int) []int32 {
	var out []int32
	for _, level := range levels {
		if l := difficultyBound(level); l > 0 {
			out = append(out, l)
		}
	}
	return out
}

func difficultyBound(level int) int32 {
	if level < 1 || level > 5 {
		return 0
	}
	return int32(level)
}

// ListExerciseAuthors suggests the authors of the tasks the caller may read, by use; search matches the name, ids
// (non-empty) asks for those authors only. limit <= 0 means the default (50). Names only, never emails.
func (u *ExerciseUseCase) ListExerciseAuthors(ctx context.Context, actor Actor, search string, ids []uuid.UUID, limit int) ([]ExerciseAuthorSuggestion, error) {
	if limit <= 0 {
		limit = defaultTagLimit
	}
	limit = min(limit, pagination.MaxPageSize)
	viewer, err := u.viewerFilter(ctx, actor)
	if err != nil {
		return nil, err
	}
	items, err := u.exercises.ListAuthors(ctx, strings.TrimSpace(search), ids, viewer, safeconv.Int32(limit))
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list exercise authors").Err()
	}
	out := make([]ExerciseAuthorSuggestion, 0, len(items))
	for _, item := range items {
		out = append(out, ExerciseAuthorSuggestion{ID: item.ID, Name: item.Name, Count: item.Count})
	}
	return out, nil
}

// ListExerciseTags suggests existing tags by use: those starting with prefix,
// or the most used when it is empty. limit <= 0 means the default (50).
// Non-admins count only the exercises they may read.
func (u *ExerciseUseCase) ListExerciseTags(ctx context.Context, actor Actor, prefix string, limit int) ([]ExerciseTagSuggestion, error) {
	prefix = strings.ToLower(strings.TrimSpace(prefix))
	if limit <= 0 {
		limit = defaultTagLimit
	}
	limit = min(limit, pagination.MaxPageSize)
	viewer, err := u.viewerFilter(ctx, actor)
	if err != nil {
		return nil, err
	}
	items, err := u.exercises.ListTags(ctx, prefix, viewer, safeconv.Int32(limit))
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list exercise tags").Err()
	}
	out := make([]ExerciseTagSuggestion, 0, len(items))
	listed := make(map[string]bool, len(items))
	for _, item := range items {
		listed[strings.ToLower(item.Tag)] = true
		out = append(out, ExerciseTagSuggestion{Tag: item.Tag, Count: item.Count})
	}
	// An empty query lists what is in use (the filter of the catalog); the known tags answer a typed one.
	if prefix == "" {
		return out, nil
	}
	edits, err := u.editsModules(ctx, actor)
	if err != nil || !edits {
		return out, err
	}
	// Then the known technology tags the query means, with how often each is used already.
	used, err := u.exercises.ListTags(ctx, "", viewer, safeconv.Int32(pagination.MaxPageSize))
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list exercise tags").Err()
	}
	counts := make(map[string]int64, len(used))
	for _, item := range used {
		counts[strings.ToLower(item.Tag)] += item.Count
	}
	for _, tag := range coverModel.KnownTags(prefix) {
		if len(out) >= limit {
			break
		}
		if !listed[tag] {
			out = append(out, ExerciseTagSuggestion{Tag: tag, Count: counts[tag]})
		}
	}
	return out, nil
}

// editsModules reports whether the actor may edit some module, or make one.
func (u *ExerciseUseCase) editsModules(ctx context.Context, actor Actor) (bool, error) {
	ctx, checker := u.checker(ctx)
	if checker == nil || actor.UserID == uuid.Nil {
		return false, nil
	}
	for _, right := range []rights.Right{rights.ModuleEdit, rights.ModuleCreate} {
		scopes, err := checker.Scopes(ctx, actor.UserID, right)
		if err != nil {
			return false, model.ErrPlatform.WithError(err).WithMessage("Failed to check exercise access").Err()
		}
		if scopes.All || len(scopes.Events) > 0 || len(scopes.Modules) > 0 {
			return true, nil
		}
	}
	return false, nil
}

// UpdateExerciseIdentity preserves the PATCH DTO while editing the full draft
// snapshot. The public identity projection changes only in Publish's SQL CTE.
func (u *ExerciseUseCase) UpdateExerciseIdentity(ctx context.Context, in UpdateExerciseInput) (ExerciseView, error) {
	expectedDraft, err := exerciseModel.ParseRevision(in.Revision)
	if err != nil {
		return ExerciseView{}, err
	}
	e, err := u.loadEditable(ctx, in.ID)
	if err != nil {
		return ExerciseView{}, err
	}
	expected := e.UpdatedAt
	if err = e.UpdateIdentity(in.Name, in.Description, in.Tags, in.UpdatedBy, time.Now()); err != nil {
		return ExerciseView{}, err
	}
	draft, err := u.exercises.SaveDraftIdentity(ctx, e, expected, freshID(), expectedDraft)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			if _, readErr := u.exercises.GetByID(ctx, in.ID); repositoryTools.IsObjectNotFoundError(readErr) {
				return ExerciseView{}, exerciseModel.ErrExerciseNotFound.Err()
			} else if readErr != nil {
				return ExerciseView{}, model.ErrPlatform.WithError(readErr).Err()
			}
			if current, readErr := u.exercises.GetDraftRevision(ctx, in.ID); (readErr == nil && !current.UpdatedAt.Equal(expectedDraft)) ||
				(repositoryTools.IsObjectNotFoundError(readErr) && !expectedDraft.IsZero()) || (readErr == nil && expectedDraft.IsZero()) {
				return ExerciseView{}, u.draftModified(ctx, in.ID)
			}
			return ExerciseView{}, exerciseModel.ErrExerciseModified.Err()
		}
		return ExerciseView{}, classifyExerciseWriteError(err, "save draft metadata")
	}
	e.DraftVersionID = uuid.NullUUID{UUID: draft.ID, Valid: true}
	return u.exerciseView(ctx, e)
}

// ArchiveExercise hides the exercise from the catalog and freezes it; event
// attachments keep working. Idempotent. Route gate: exercises.write.
func (u *ExerciseUseCase) ArchiveExercise(ctx context.Context, id, by uuid.UUID) (ExerciseView, error) {
	e, err := u.mutateExercise(ctx, id, func(e *exerciseModel.Exercise) error {
		e.Archive(by, time.Now())
		return nil
	})
	if err != nil {
		return ExerciseView{}, err
	}
	return u.exerciseView(ctx, e)
}

// UnarchiveExercise returns the exercise to the catalog. Idempotent. Route
// gate: exercises.write.
func (u *ExerciseUseCase) UnarchiveExercise(ctx context.Context, id, by uuid.UUID) (ExerciseView, error) {
	e, err := u.mutateExercise(ctx, id, func(e *exerciseModel.Exercise) error {
		e.Unarchive(by, time.Now())
		return nil
	})
	if err != nil {
		return ExerciseView{}, err
	}
	return u.exerciseView(ctx, e)
}

// GetExerciseUsage lists the events using the exercise. Route gate:
// exercises.read.
func (u *ExerciseUseCase) GetExerciseUsage(ctx context.Context, id uuid.UUID) (ExerciseUsage, error) {
	if _, err := u.exercises.GetByID(ctx, id); err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return ExerciseUsage{}, exerciseModel.ErrExerciseNotFound.Err()
		}
		return ExerciseUsage{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get exercise").Err()
	}
	events, err := u.exercises.ListUsage(ctx, id, time.Now())
	if err != nil {
		return ExerciseUsage{}, model.ErrPlatform.WithError(err).WithMessage("Failed to list exercise usage").Err()
	}
	// An event the person may not see is only counted.
	var userID uuid.UUID
	if claims, ok := rbac.CurrentUserSessionFromContext(ctx); ok {
		userID = claims.UserID
	}
	seen, err := u.eventScopes(ctx, userID, rights.EventSee)
	if err != nil {
		return ExerciseUsage{}, err
	}
	out := ExerciseUsage{Events: make([]ExerciseUsageEvent, 0, len(events))}
	for _, e := range events {
		if !seesEvent(seen, e.ID) {
			out.OtherEvents++
			continue
		}
		out.Events = append(out.Events, ExerciseUsageEvent{ID: e.ID, Name: e.Name, Archived: e.Archived})
	}
	return out, nil
}

// DeleteExercise removes the entry (versions cascade in SQL) unless an event
// uses it or a test run of it holds a laboratory; test runs without one go with
// it in the same transaction. Then it closes the admins' requests of its pending
// resource elevations and clears the versions' media references. Reference
// cleanup runs AFTER the delete: if it fails the files simply stay referenced
// until an operator retries — never the other way around (premature GC). Route
// gate: exercises.delete.
func (u *ExerciseUseCase) DeleteExercise(ctx context.Context, id uuid.UUID) error {
	if err := u.ensureUnused(ctx, id); err != nil {
		return err
	}
	versionIDs, err := u.exercises.ListVersionIDs(ctx, id)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to list exercise versions").Err()
	}
	// The elevation rows cascade with the exercise; their admin inbox requests are closed after the delete.
	pendingElevations := u.pendingElevations(ctx, id)
	if err = u.deleteExerciseRows(ctx, id); err != nil {
		if repositoryTools.IsForeignKeyViolation(err) {
			// A reference appeared between the checks and the DELETE: an event attached the
			// exercise (event_exercises), or a test run started (exercise_test_deployments).
			if usedErr := u.ensureUnused(ctx, id); usedErr != nil {
				return usedErr
			}
			return exerciseModel.ErrExerciseTestLabRunning.Err()
		}
		return err
	}
	u.elevationsWithdrawn(ctx, pendingElevations)
	return u.media.RemoveReferencesBatch(ctx, mediaModel.RefTypeExerciseVersion, versionIDs)
}

// deleteExerciseRows drops the labless test runs and the module in one transaction.
// A foreign key violation is returned as the repository gave it.
func (u *ExerciseUseCase) deleteExerciseRows(ctx context.Context, id uuid.UUID) error {
	txCtx, local, _, unit, err := u.beginCatalog(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = unit.Restore() }()
	if err = local.dropLablessTestRuns(txCtx, id, false); err != nil {
		return err
	}
	affected, err := local.exercises.Delete(txCtx, id)
	if err != nil {
		if repositoryTools.IsForeignKeyViolation(err) {
			return err
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to delete exercise").Err()
	}
	if affected == 0 {
		return exerciseModel.ErrExerciseNotFound.Err()
	}
	if err = unit.Save(); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to delete exercise").Err()
	}
	return nil
}

// dropLablessTestRuns removes the test runs without a laboratory that block a version's
// removal and refuses when one with a laboratory remains. Call it inside a transaction.
func (u *ExerciseUseCase) dropLablessTestRuns(ctx context.Context, exerciseID uuid.UUID, draftsOnly bool) error {
	if err := u.exercises.DeleteLablessTestRuns(ctx, exerciseID, draftsOnly); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to remove the test runs").Err()
	}
	labs, err := u.exercises.CountTestLabs(ctx, exerciseID, draftsOnly)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to check the test laboratories").Err()
	}
	if labs > 0 {
		return exerciseModel.ErrExerciseTestLabRunning.Err()
	}
	return nil
}

func (u *ExerciseUseCase) ensureUnused(ctx context.Context, id uuid.UUID) error {
	events, err := u.exercises.ListUsage(ctx, id, time.Now())
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to check exercise usage").Err()
	}
	names := make([]string, 0, len(events))
	for _, e := range events {
		names = append(names, e.Name)
	}
	return exerciseModel.EnsureNotInUse(names)
}
