package exercise

import (
	"context"
	"slices"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/guard"
	"github.com/cybericebox/platform/backend/internal/authz/rights"
)

// catalogNeeds says which right each catalog operation needs, one of them being enough. While the route gates decide,
// the operations only report where the check would differ (guard.Observe); the test of the baseline holds this table
// against what the gates let in today.
// The table follows what decides today, not the route table, where they differ: a route with the relation "(author)"
// is decided by the handler's action (checkpoints, restore and elevation requests need only edit; discarding the draft
// needs publish), and the published card of a catalog module opens with module.list alone.
var catalogNeeds = map[string][]rights.Right{
	"GetExercise":              {rights.ModuleOpenFull, rights.ModuleOpenParticipant},
	"GetVersion":               {rights.ModuleOpenFull, rights.ModuleOpenParticipant},
	"ListVersions":             {rights.ModuleOpenFull},
	"GetWorkingCopy":           {rights.ModuleOpenFull},
	"GetExerciseUsage":         {rights.ModuleUsage},
	"GetVariantStats":          {rights.ModuleUsage},
	"LatestElevation":          {rights.ModuleOpenFull},
	"UpdateExerciseIdentity":   {rights.ModuleEdit},
	"SaveDraft":                {rights.ModuleEdit},
	"DiscardDraft":             {rights.ModulePublish},
	"LookupExerciseFile":       {rights.ModuleEdit},
	"PublishDraft":             {rights.ModulePublish},
	"CreateCheckpoint":         {rights.ModuleEdit},
	"RestoreToVersion":         {rights.ModuleEdit},
	"RollbackToVersion":        {rights.ModulePublish},
	"ArchiveExercise":          {rights.ModuleArchive},
	"UnarchiveExercise":        {rights.ModuleArchive},
	"DeleteExercise":           {rights.ModuleDelete},
	"DuplicateDestination":     {rights.ModuleCreate},
	"DuplicateExercise":        {rights.ModuleCopy},
	"RequestElevation":         {rights.ModuleEdit},
	"ProposeExercise":          {rights.ModulePropose},
	"ExportExerciseArchive":    {rights.ModuleExport},
	"StartArchiveExport":       {rights.ModuleExport},
	"RunArchiveExport":         {rights.ModuleExport},
	"DeployVariantTest":        {rights.ModuleChecks},
	"DeployVariantWalkthrough": {rights.ModuleChecks},
	"ListExercisesFor":         {rights.ModuleList},
	"CreateExerciseFor":        {rights.ModuleCreate},
	"QueueArchiveImport":       {rights.ModuleImport},
	"ListElevations":           {rights.ModuleElevationDecide},
	"GetElevation":             {rights.ModuleElevationDecide},
	"CountPendingElevations":   {rights.ModuleElevationDecide},
	"DecideElevation":          {rights.ModuleElevationDecide},
	"ListProposals":            {rights.ModuleProposalsDecide},
	"ApproveProposal":          {rights.ModuleProposalsDecide},
	"RejectProposal":           {rights.ModuleProposalsDecide},
}

// publishedView are the operations that show the published card: a catalog module's is open to who may list it.
var publishedView = map[string]bool{"GetExercise": true, "GetVersion": true}

// Needs returns the rights of a catalog operation on a catalog module or, with ofEvent, on a module an event owns
// (nil: the operation is not in the table).
func Needs(operation string, ofEvent bool) []rights.Right {
	need := catalogNeeds[operation]
	if !ofEvent && publishedView[operation] {
		need = append(slices.Clone(need), rights.ModuleList)
	}
	return need
}

// observeModule compares an operation on one module.
func (u *ExerciseUseCase) observeModule(ctx context.Context, operation string, id uuid.UUID) {
	if !guard.Comparing(ctx) {
		return
	}
	e, err := u.loadModule(ctx, id)
	if err != nil {
		// The module is not there or cannot be read: the use case says so itself.
		return
	}
	guard.Observe(ctx, operation, Needs(operation, e.IsEventScoped()), func(context.Context) (rights.Object, string, error) {
		return moduleOf(e), "module " + id.String(), nil
	})
}

// observeVersion compares an operation that names a version only.
func (u *ExerciseUseCase) observeVersion(ctx context.Context, operation string, versionID uuid.UUID) {
	if !guard.Comparing(ctx) {
		return
	}
	v, err := u.exercises.GetVersion(ctx, versionID)
	if err != nil {
		return
	}
	u.observeModule(ctx, operation, v.ExerciseID)
}

// observeAt compares an operation on an event (nil: on the catalog and everything).
func (u *ExerciseUseCase) observeAt(ctx context.Context, operation string, eventID *uuid.UUID) {
	guard.Observe(ctx, operation, catalogNeeds[operation], func(context.Context) (rights.Object, string, error) {
		if eventID != nil {
			return rights.Event(*eventID), "event " + eventID.String(), nil
		}
		return rights.All(), "platform", nil
	})
}
