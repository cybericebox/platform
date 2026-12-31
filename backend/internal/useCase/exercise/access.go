package exercise

import (
	"context"
	"errors"
	"slices"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/exerciseRepo"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	mediaModel "github.com/cybericebox/platform/backend/internal/model/media"
	secondFactorModel "github.com/cybericebox/platform/backend/internal/model/secondFactor"
)

// Actor is the person on whose behalf an exercise operation runs: the caller of a request, or the person a job was
// queued by. What they may do is the rights of their roles, asked at the module.
type Actor struct {
	UserID uuid.UUID
}

// Action is what a route does to one exercise.
type Action int

const (
	// ActionReadPublished: the card and the published version (what a
	// manager may see of an available catalog exercise before forking it).
	ActionReadPublished Action = iota
	// ActionRead: everything — working copy, history, checkpoints, usage.
	ActionRead
	ActionWrite
	ActionPublish
	ActionDelete
	// ActionUsage, ActionArchive and ActionCopy have rights of their own: reading a module does not tell where it is
	// used or copy it, and editing it does not archive it.
	ActionUsage
	ActionArchive
	ActionCopy
)

// right is what an action needs on the module.
func (a Action) right() rights.Right {
	switch a {
	case ActionWrite:
		return rights.ModuleEdit
	case ActionPublish:
		return rights.ModulePublish
	case ActionDelete:
		return rights.ModuleDelete
	case ActionReadPublished:
		return rights.ModuleOpenParticipant
	case ActionUsage:
		return rights.ModuleUsage
	case ActionArchive:
		return rights.ModuleArchive
	case ActionCopy:
		return rights.ModuleCopy
	}
	return rights.ModuleOpenFull
}

// Access is the outcome of AuthorizeExercise: Full is false when the caller
// may only see the published version. Flags is false when the hidden flags must
// be taken out of every version the caller reads; the internal notes go with them.
type Access struct {
	Full  bool
	Flags bool
	// Stand: the caller may change the module, so sees in its pages and files what its devices are told to run (see
	// WithoutStand). Who was given the right to export or copy gets the whole module with that, as the right says.
	Stand bool
}

// checker is the checker of the request; a job has none and asks the one of the use case.
func (u *ExerciseUseCase) checker(ctx context.Context) (context.Context, *rights.Checker) {
	if c, ok := rights.From(ctx); ok {
		return ctx, c
	}
	if u.rights == nil {
		return ctx, nil
	}
	return rights.WithChecker(ctx, u.rights), u.rights
}

// can reports whether the actor holds the right on the object and may use it now.
func (u *ExerciseUseCase) can(ctx context.Context, actor Actor, right rights.Right, on rights.Object) (bool, error) {
	ctx, _ = u.checker(ctx)
	held, err := rights.Can(ctx, actor.UserID, right, on)
	if err != nil {
		return false, model.ErrPlatform.WithError(err).WithMessage("Failed to check exercise access").Err()
	}
	return held, nil
}

// allow refuses an actor without the right; a right that sleeps for the lack of a second factor says so.
func (u *ExerciseUseCase) allow(ctx context.Context, actor Actor, right rights.Right, on rights.Object) error {
	ctx, c := u.checker(ctx)
	if c == nil {
		return exerciseModel.ErrExerciseForbidden.Err()
	}
	held, err := c.Check(ctx, actor.UserID, right, on)
	switch {
	case errors.Is(err, secondFactorModel.ErrSecondFactorNeeded.Err()):
		return err
	case err != nil:
		return model.ErrPlatform.WithError(err).WithMessage("Failed to check exercise access").Err()
	case !held:
		return exerciseModel.ErrExerciseForbidden.Err()
	}
	return nil
}

// holdsSomewhere reports whether the actor holds the right on everything, on some event or on some module.
func (u *ExerciseUseCase) holdsSomewhere(ctx context.Context, actor Actor, right rights.Right) (rights.Scopes, bool, error) {
	ctx, c := u.checker(ctx)
	if c == nil {
		return rights.Scopes{}, false, nil
	}
	s, err := c.Scopes(ctx, actor.UserID, right)
	switch {
	case errors.Is(err, secondFactorModel.ErrSecondFactorNeeded.Err()):
		return rights.Scopes{}, false, nil
	case err != nil:
		return rights.Scopes{}, false, model.ErrPlatform.WithError(err).WithMessage("Failed to check exercise access").Err()
	}
	return s, s.All || len(s.Events) > 0 || len(s.Modules) > 0, nil
}

// moduleOf is the object of a module: a module of an event is also reached by what is held at that event.
func moduleOf(e exerciseModel.Exercise) rights.Object {
	var owner uuid.UUID
	if e.IsEventScoped() && e.OwnerEventID.Valid {
		owner = e.OwnerEventID.UUID
	}
	return rights.Module(e.ID, owner)
}

func (u *ExerciseUseCase) loadModule(ctx context.Context, id uuid.UUID) (exerciseModel.Exercise, error) {
	e, err := u.exercises.GetByID(ctx, id)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return e, exerciseModel.ErrExerciseNotFound.Err()
		}
		return e, model.ErrPlatform.WithError(err).WithMessage("Failed to get exercise").Err()
	}
	return e, nil
}

// AuthorizeExercise is the single data-dependent policy of the exercise routes: the right of the action on the module.
// A published catalog module that is available to the actor is readable too (published version only). Denials are
// 403 without saying why (category B).
func (u *ExerciseUseCase) AuthorizeExercise(ctx context.Context, actor Actor, id uuid.UUID, action Action) (Access, error) {
	e, err := u.loadModule(ctx, id)
	if err != nil {
		return Access{}, err
	}
	on := moduleOf(e)
	full, err := u.can(ctx, actor, rights.ModuleOpenFull, on)
	if err != nil {
		return Access{}, err
	}
	flags, err := u.can(ctx, actor, rights.ModuleFlagsView, on)
	if err != nil {
		return Access{}, err
	}
	stand, err := u.can(ctx, actor, rights.ModuleEdit, on)
	if err != nil {
		return Access{}, err
	}
	if action != ActionReadPublished {
		if err = u.allow(ctx, actor, action.right(), on); err != nil {
			return Access{}, err
		}
		return Access{Full: true, Flags: flags, Stand: stand}, nil
	}
	if full {
		return Access{Full: true, Flags: flags, Stand: stand}, nil
	}
	opens, err := u.can(ctx, actor, rights.ModuleOpenParticipant, on)
	if err != nil {
		return Access{}, err
	}
	if opens {
		return Access{}, nil
	}
	if e.IsEventScoped() {
		return Access{}, exerciseModel.ErrExerciseForbidden.Err()
	}
	readable, err := u.exercises.ReadableBy(ctx, id, actor.UserID)
	if err != nil {
		return Access{}, model.ErrPlatform.WithError(err).WithMessage("Failed to check exercise access").Err()
	}
	if !readable {
		return Access{}, exerciseModel.ErrExerciseForbidden.Err()
	}
	return Access{}, nil
}

// PublishedFor is the published version the person may read (uuid.Nil: none): the latest one, or the accepted one for
// who reaches the module only through "all events".
func (u *ExerciseUseCase) PublishedFor(ctx context.Context, actor Actor, id uuid.UUID) (uuid.UUID, error) {
	versionID, _, err := u.exercises.ViewerVersion(ctx, id, actor.UserID)
	if err != nil {
		return uuid.Nil, model.ErrPlatform.WithError(err).WithMessage("Failed to check exercise access").Err()
	}
	return versionID, nil
}

// WithoutFlags is the version with every solution taken out (the answer values and the state conditions of each
// task), for a reader who sees the content but never the flags (an event viewer). The view's own variants
// are never mutated.
func WithoutFlags(v VersionView) VersionView {
	variants := make([]exerciseModel.Variant, len(v.Variants))
	copy(variants, v.Variants)
	for i := range variants {
		tasks := make([]exerciseModel.Task, len(variants[i].Tasks))
		for ti := range tasks {
			tasks[ti] = variants[i].Tasks[ti].WithoutSolution()
		}
		variants[i].Tasks = tasks
	}
	v.Variants = variants
	return v
}

// WithoutNotes is the version with the internal notes blanked (AdminNote, every Variants[].Note) and the opponents and the
// defender block of every variant taken out (author content for the Academy): they are for full access only, i.e. admins and the owner
// event's owners/managers (Access.Flags). The view's own variants are never mutated.
func WithoutNotes(v VersionView) VersionView {
	variants := make([]exerciseModel.Variant, len(v.Variants))
	copy(variants, v.Variants)
	for i := range variants {
		variants[i].Note = ""
		variants[i].Opponents = nil
		variants[i].Defender = nil
		variants[i].Topology = withoutSignInSecrets(variants[i].Topology)
	}
	v.AdminNote, v.Variants = "", variants
	return v
}

// withoutSignInSecrets keeps what a sign-in entry is called and where it listens, and takes the account, the
// command (it may spell the account) and the author's note: they are hidden author data, like the answers. The
// given topology is not mutated.
func withoutSignInSecrets(t exerciseModel.Topology) exerciseModel.Topology {
	t.Devices = slices.Clone(t.Devices)
	for d := range t.Devices {
		list := slices.Clone(t.Devices[d].SignIn)
		for i := range list {
			list[i].User, list[i].Password, list[i].Command, list[i].Note = "", "", "", ""
		}
		t.Devices[d].SignIn = list
	}
	return t
}

// AccessEvent is one event the caller works with in the exercises app.
type AccessEvent struct {
	ID                    uuid.UUID
	Name                  string
	Tag                   string
	CanWrite              bool
	InfrastructureAllowed bool
}

// AccessSummary tells the exercises app what the caller may do.
type AccessSummary struct {
	IsAdmin          bool
	CanCreateCatalog bool
	CanPublish       bool
	CanDelete        bool
	CanExport        bool
	// CanImport: the caller may import somewhere (the catalog, or an event); CanExport is also true for who exports
	// the tasks of an event only (per task: Permissions.CanExport).
	CanImport bool
	Events    []AccessEvent
	// HasModuleGrants: the caller holds a grant on some catalog module, their own or through a group, that has not run
	// out. It opens the catalog for somebody who holds nothing else.
	HasModuleGrants bool
}

// asked names an event the caller came from: it is listed when they may create modules there, also when they hold no
// role in it (a platform administrator), so a module made from that event can belong to it.
func (u *ExerciseUseCase) GetAccessSummary(ctx context.Context, actor Actor, asked ...uuid.UUID) (AccessSummary, error) {
	out := AccessSummary{Events: []AccessEvent{}}
	for _, item := range []struct {
		right rights.Right
		dst   *bool
	}{
		{rights.ModuleOpenFull, &out.IsAdmin},
		{rights.ModuleCreate, &out.CanCreateCatalog},
		{rights.ModulePublish, &out.CanPublish},
		{rights.ModuleDelete, &out.CanDelete},
		{rights.ModuleExport, &out.CanExport},
		{rights.ModuleImport, &out.CanImport},
	} {
		held, err := u.can(ctx, actor, item.right, rights.All())
		if err != nil {
			return AccessSummary{}, err
		}
		*item.dst = held
	}
	listed, _, err := u.holdsSomewhere(ctx, actor, rights.ModuleList)
	if err != nil {
		return AccessSummary{}, err
	}
	if len(listed.Modules) > 0 {
		if out.HasModuleGrants, err = u.exercises.AnyCatalog(ctx, listed.Modules); err != nil {
			return AccessSummary{}, model.ErrPlatform.WithError(err).WithMessage("Failed to check exercise access").Err()
		}
	}
	// Whoever was given the export of a module exports it, with no role on anything.
	exported, _, err := u.holdsSomewhere(ctx, actor, rights.ModuleExport)
	if err != nil {
		return AccessSummary{}, err
	}
	out.CanExport = out.CanExport || len(exported.Modules) > 0
	ids := listed.Events
	for _, id := range asked {
		if slices.Contains(ids, id) {
			continue
		}
		may, err := u.can(ctx, actor, rights.ModuleCreate, rights.Event(id))
		if err != nil {
			return AccessSummary{}, err
		}
		if may {
			ids = append(slices.Clone(ids), id)
		}
	}
	events, err := u.exercises.EventsByIDs(ctx, ids)
	if err != nil {
		return AccessSummary{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get events").Err()
	}
	for _, e := range events {
		at := rights.Event(e.ID)
		var write, export, imports bool
		if write, err = u.can(ctx, actor, rights.ModuleCreate, at); err != nil {
			return AccessSummary{}, err
		}
		if export, err = u.can(ctx, actor, rights.ModuleExport, at); err != nil {
			return AccessSummary{}, err
		}
		if imports, err = u.can(ctx, actor, rights.ModuleImport, at); err != nil {
			return AccessSummary{}, err
		}
		out.Events = append(out.Events, AccessEvent{ID: e.ID, Name: e.Name, Tag: e.Tag, CanWrite: write, InfrastructureAllowed: e.InfrastructureAllowed})
		out.CanImport = out.CanImport || imports
		out.CanExport = out.CanExport || export
	}
	return out, nil
}

// permissionsFor is what the actor may do with one module. A right that is held and sleeps for the lack of a second
// factor is named in Inactive instead of being switched on, so it is told apart from one that is not held.
func (u *ExerciseUseCase) permissionsFor(ctx context.Context, actor Actor, e exerciseModel.Exercise) (ExercisePermissions, error) {
	out := ExercisePermissions{Inactive: []string{}}
	ctx, checker := u.checker(ctx)
	if checker == nil || actor.UserID == uuid.Nil {
		return out, nil
	}
	held, err := checker.Access(ctx, actor.UserID, moduleOf(e))
	if err != nil {
		return ExercisePermissions{}, model.ErrPlatform.WithError(err).WithMessage("Failed to check exercise access").Err()
	}
	// A copy is a new module: it also needs the right to create one where the original lives.
	at := rights.All()
	if e.IsEventScoped() && e.OwnerEventID.Valid {
		at = rights.Event(e.OwnerEventID.UUID)
	}
	where, err := checker.Access(ctx, actor.UserID, at)
	if err != nil {
		return ExercisePermissions{}, model.ErrPlatform.WithError(err).WithMessage("Failed to check exercise access").Err()
	}
	// Access to a catalog module is given by its author, and by who the author lets give it (see useCase/access).
	author, shares := false, false
	if !e.IsEventScoped() && (held.Active.Has(rights.ModuleAccessGrant) || held.Inactive.Has(rights.ModuleAccessGrant)) {
		if author, err = u.exercises.IsAuthor(ctx, e.ID, actor.UserID); err != nil {
			return ExercisePermissions{}, model.ErrPlatform.WithError(err).WithMessage("Failed to check exercise access").Err()
		}
		if !author {
			if shares, _, err = u.exercises.Shares(ctx, e.ID, actor.UserID); err != nil {
				return ExercisePermissions{}, model.ErrPlatform.WithError(err).WithMessage("Failed to check exercise access").Err()
			}
		}
	}
	// The list of who has access is read by who gives it and by who edits; an archived module is read only.
	out.CanViewAccess = !e.IsEventScoped() && (author || shares || held.Active.Has(rights.ModuleEdit))
	// The author offers a published module of the catalog to all events.
	proposable := false
	if !e.IsEventScoped() && e.PublishedVersionID.Valid && e.ArchivedAt == nil && (held.Active.Has(rights.ModulePropose) || held.Inactive.Has(rights.ModulePropose)) {
		if author {
			proposable = true
		} else if proposable, err = u.exercises.IsAuthor(ctx, e.ID, actor.UserID); err != nil {
			return ExercisePermissions{}, model.ErrPlatform.WithError(err).WithMessage("Failed to check exercise access").Err()
		}
	}
	for _, item := range []struct {
		name  string
		right rights.Right
		dst   *bool
		// applies: the action exists for this module and this person at all.
		applies bool
	}{
		{"CanRead", rights.ModuleOpenFull, &out.CanRead, true},
		{"CanViewDraft", rights.ModuleOpenFull, &out.CanViewDraft, true},
		{"CanEdit", rights.ModuleEdit, &out.CanEdit, true},
		{"CanPublish", rights.ModulePublish, &out.CanPublish, true},
		{"CanDelete", rights.ModuleDelete, &out.CanDelete, true},
		{"CanExport", rights.ModuleExport, &out.CanExport, true},
		{"CanManageAccess", rights.ModuleAccessGrant, &out.CanManageAccess, (author || shares) && e.ArchivedAt == nil},
		{"CanPropose", rights.ModulePropose, &out.CanPropose, proposable},
		{"CanViewFlags", rights.ModuleFlagsView, &out.CanViewFlags, true},
		{"CanCopy", rights.ModuleCopy, &out.CanCopy, held.Active.Has(rights.ModuleFlagsView) && where.Active.Has(rights.ModuleCreate)},
		{"CanArchive", rights.ModuleArchive, &out.CanArchive, true},
		{"CanTest", rights.ModuleChecks, &out.CanTest, true},
		{"CanViewUsage", rights.ModuleUsage, &out.CanViewUsage, true},
		{"CanUse", rights.ModuleUse, &out.CanUse, true},
		{"CanRequestResources", rights.ModuleElevationRequest, &out.CanRequestResources, true},
		{"CanDownloadFiles", rights.ModuleFiles, &out.CanDownloadFiles, true},
	} {
		if !item.applies {
			continue
		}
		*item.dst = held.Active.Has(item.right)
		if !*item.dst && held.Inactive.Has(item.right) {
			out.Inactive = append(out.Inactive, item.name)
		}
	}
	out.CanShareAccess = author && out.CanManageAccess
	out.CanHandOver = author && out.CanManageAccess && held.Active.Has(rights.ModuleOwnerReplace)
	return out, nil
}

// accessCard adds what only the page of one module tells about its access: the end of the caller's own right to give
// it, and whether they may name the author of a module left without one.
func (u *ExerciseUseCase) accessCard(ctx context.Context, actor Actor, e exerciseModel.Exercise, p *ExercisePermissions) error {
	if e.IsEventScoped() || e.ArchivedAt != nil {
		return nil
	}
	fail := func(err error) error { return model.ErrPlatform.WithError(err).WithMessage("Failed to check exercise access").Err() }
	if p.CanManageAccess && !p.CanShareAccess {
		_, until, err := u.exercises.Shares(ctx, e.ID, actor.UserID)
		if err != nil {
			return fail(err)
		}
		p.AccessUntil = until
	}
	ctx, checker := u.checker(ctx)
	if checker == nil || actor.UserID == uuid.Nil || p.CanShareAccess {
		return nil
	}
	held, err := checker.Access(ctx, actor.UserID, moduleOf(e))
	if err != nil {
		return fail(err)
	}
	if held.Active.Has(rights.ModuleOwnerReplace) {
		if p.CanNameAuthor, err = u.exercises.HasNoAuthor(ctx, e.ID); err != nil {
			return fail(err)
		}
	}
	return nil
}

// requireCreateScope checks who may create where: module.create on everything for the catalog, at the event for a
// module of an event.
func (u *ExerciseUseCase) requireCreateScope(ctx context.Context, actor Actor, ownerEventID *uuid.UUID) error {
	at := rights.All()
	if ownerEventID != nil {
		if _, err := u.eventInfrastructure(ctx, *ownerEventID); err != nil {
			return err
		}
		at = rights.Event(*ownerEventID)
	}
	return u.allow(ctx, actor, rights.ModuleCreate, at)
}

func (u *ExerciseUseCase) eventInfrastructure(ctx context.Context, eventID uuid.UUID) (bool, error) {
	allowed, err := u.exercises.EventInfrastructureAllowed(ctx, eventID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return false, exerciseModel.ErrExerciseForbidden.Err()
		}
		return false, model.ErrPlatform.WithError(err).WithMessage("Failed to get event").Err()
	}
	return allowed, nil
}

// requireInfrastructureAllowed keeps lab topologies out of event exercises
// whose owner event does not allow infrastructure (saving and publishing).
func (u *ExerciseUseCase) requireInfrastructureAllowed(ctx context.Context, e exerciseModel.Exercise, variants []exerciseModel.Variant) error {
	if !e.IsEventScoped() || !exerciseModel.HasInfrastructure(variants) {
		return nil
	}
	if !e.OwnerEventID.Valid {
		return exerciseModel.ErrExerciseInfrastructureNotAllowed.Err()
	}
	allowed, err := u.eventInfrastructure(ctx, e.OwnerEventID.UUID)
	if err != nil {
		return err
	}
	if !allowed {
		return exerciseModel.ErrExerciseInfrastructureNotAllowed.Err()
	}
	return nil
}

// AuthorizeFileUpload: whoever may create modules somewhere.
func (u *ExerciseUseCase) AuthorizeFileUpload(ctx context.Context, actor Actor) error {
	return u.RequireAuthor(ctx, actor)
}

// RequireAuthor lets through who may create modules somewhere. It guards what is not about one target: the upload of a
// file or an archive, the example archive.
func (u *ExerciseUseCase) RequireAuthor(ctx context.Context, actor Actor) error {
	_, held, err := u.holdsSomewhere(ctx, actor, rights.ModuleCreate)
	if err != nil {
		return err
	}
	if !held {
		return exerciseModel.ErrExerciseForbidden.Err()
	}
	return nil
}

// AuthorizeImport checks where the caller may import tasks: the same rule as creating one (requireCreateScope).
func (u *ExerciseUseCase) AuthorizeImport(ctx context.Context, actor Actor, ownerEventID *uuid.UUID) error {
	return u.requireCreateScope(ctx, actor, ownerEventID)
}

// AuthorizeExport checks that the caller may export every one of the tasks: an archive carries every version and variant
// with the flags.
func (u *ExerciseUseCase) AuthorizeExport(ctx context.Context, actor Actor, ids []uuid.UUID) error {
	return u.allowEach(ctx, actor, rights.ModuleExport, ids)
}

// AuthorizeExportSecrets decides whether an export may carry secret values. AuthorizeExport has already passed.
func (u *ExerciseUseCase) AuthorizeExportSecrets(ctx context.Context, actor Actor, ids []uuid.UUID) error {
	if err := u.allowEach(ctx, actor, rights.ModuleExportSecrets, ids); err != nil {
		return err
	}
	// Secret values leave the platform only after a fresh confirmation.
	return secondFactorModel.RequireConfirmation(ctx)
}

func (u *ExerciseUseCase) allowEach(ctx context.Context, actor Actor, right rights.Right, ids []uuid.UUID) error {
	for _, id := range ids {
		e, err := u.loadModule(ctx, id)
		if err != nil {
			return err
		}
		if err = u.allow(ctx, actor, right, moduleOf(e)); err != nil {
			return err
		}
	}
	return nil
}

// AuthorizeFileDownload: the uploader, and readers of an exercise whose
// versions reference the file (a reader of the published version only: that version). The media table is shared by every kind of file
// (answer files, avatars, event images), so no right is a licence for any media
// id: a file no exercise version references is not an exercise file, whoever asks.
func (u *ExerciseUseCase) AuthorizeFileDownload(ctx context.Context, actor Actor, file mediaModel.File) error {
	if file.CreatedBy.Valid && file.CreatedBy.UUID == actor.UserID {
		return nil
	}
	ids, err := u.exercises.FileExerciseIDs(ctx, file.ID, mediaModel.RefTypeExerciseVersion)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get file references").Err()
	}
	for _, id := range ids {
		access, authErr := u.AuthorizeExercise(ctx, actor, id, ActionReadPublished)
		if authErr != nil {
			continue
		}
		if !access.Stand {
			hidden, standErr := u.isStandFile(ctx, id, file.ID)
			if standErr != nil {
				return standErr
			}
			if hidden {
				continue
			}
		}
		if access.Full {
			return nil
		}
		// Who sees the published version only downloads what it names; a file of a draft or another copy is as absent.
		// Through "all events" the published version is the accepted one.
		versionID, _, err := u.exercises.ViewerVersion(ctx, id, actor.UserID)
		if err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to check exercise access").Err()
		}
		if versionID == uuid.Nil {
			continue
		}
		published, err := u.exercises.FileInVersion(ctx, id, versionID, file.ID, mediaModel.RefTypeExerciseVersion)
		if err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to get file references").Err()
		}
		if published {
			return nil
		}
	}
	return mediaModel.ErrFileNotFound.Err()
}

// visibilityFor turns list filters into repository visibility: seesAll lists every module, anyone else only what is
// readable by them (exercise_readable_by).
func visibilityFor(seesAll bool, viewer uuid.UUID, f ExercisesFilter) exerciseRepo.Visibility {
	v := exerciseRepo.Visibility{Scope: f.Scope, Infrastructure: f.Infrastructure}
	if v.Scope != "catalog" && v.Scope != "event" {
		v.Scope = ""
	}
	if v.Infrastructure != "yes" && v.Infrastructure != "no" {
		v.Infrastructure = ""
	}
	for _, fit := range f.Fits {
		if exerciseModel.Fit(fit).Valid() {
			v.Fits = append(v.Fits, fit)
		}
	}
	v.EventIDs = f.EventIDs
	if !seesAll {
		v.ViewerID = uuid.NullUUID{UUID: viewer, Valid: true}
	}
	return v
}

// viewerFilter is the viewer the list queries filter by: none for who sees every module.
func (u *ExerciseUseCase) viewerFilter(ctx context.Context, actor Actor) (uuid.NullUUID, error) {
	all, err := u.can(ctx, actor, rights.ModuleList, rights.All())
	if err != nil {
		return uuid.NullUUID{}, err
	}
	if all {
		return uuid.NullUUID{}, nil
	}
	return uuid.NullUUID{UUID: actor.UserID, Valid: true}, nil
}
