package exercise

import (
	"context"
	"strconv"
	"strings"

	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	"github.com/cybericebox/platform/backend/internal/model"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	resourcesModel "github.com/cybericebox/platform/backend/internal/model/resources"
)

// ResourceTotals is what a topology or a task version needs: its container devices and their CPU and memory.
type ResourceTotals struct {
	Devices int
	// Blocks is the sum of the devices' blocks, the platform's unit of a device size.
	Blocks        int
	CPUMillicores int64
	MemoryBytes   int64
}

// ResourceRange is the least and the most a task needs over its variants (equal for a single variant). Event
// planning reserves the Max.
type ResourceRange struct {
	Min, Max ResourceTotals
}

// VariantResources is the total of one variant.
type VariantResources struct {
	VariantID uuid.UUID
	ResourceTotals
}

// DeviceOutside is a device that passes the platform frame. Covered: an approved elevation holds it (it is
// then allowed to publish). AboveCeiling: no approval can cover it.
type DeviceOutside struct {
	VariantID     uuid.UUID
	DeviceID      uuid.UUID
	Name          string
	Blocks        int
	CPUMillicores int64
	MemoryBytes   int64
	Covered       bool
	AboveCeiling  bool
}

// VersionResources is the resources view of one version: totals (over variants and per variant), the
// devices outside the frame, and whether the task is resource-heavy.
type VersionResources struct {
	ResourceRange
	Variants []VariantResources
	// SpreadPercent is how far the variants differ: the largest of (max-min)/max over CPU and memory, in
	// percent. The editor warns above 25.
	SpreadPercent int
	// Outside lists the devices that pass the frame (a draft always saves; publishing needs every one of them
	// Covered).
	Outside []DeviceOutside
	// Heavy: some device passes the frame and an approved elevation holds it.
	Heavy bool
}

// versionView is the version for the editor: secrets masked, the secret groups and file hashes, its resources (totals, devices outside the
// frame) and the exercise's elevation request.
func (u *ExerciseUseCase) versionView(ctx context.Context, v exerciseModel.ExerciseVersion) VersionView {
	view := toVersionView(v)
	// Best effort: a version is read without its cover rather than not at all.
	if e, err := u.exercises.GetByID(ctx, v.ExerciseID); err == nil {
		view.Cover = cover(e, v.Name, v.Tags, v.Description)
	}
	view.Resources = u.versionResources(ctx, v.ExerciseID, v.Variants)
	view.Elevation = u.elevationView(ctx, v.ExerciseID, "")
	names := u.authorNames(ctx, v.CreatedBy, v.UpdatedBy)
	view.AuthorName, view.UpdatedByName = names[v.CreatedBy.UUID], names[v.UpdatedBy.UUID]
	view.SecretGroups = u.secretValueGroups(v.Variants)
	view.FileHashes = u.attachmentHashes(ctx, exerciseModel.WithNarrativeFiles(v.Variants, v.Narrative))
	view.FileSizes = u.contentFileSizes(ctx, v.Variants)
	return view
}

// moduleAuthors says who the author of each module is: who owns a catalog module now, and who created a module of an
// event. A module left without an author is not in the map. Best effort, as the names are.
func (u *ExerciseUseCase) moduleAuthors(ctx context.Context, modules ...exerciseModel.Exercise) map[uuid.UUID]uuid.NullUUID {
	out := make(map[uuid.UUID]uuid.NullUUID, len(modules))
	var catalog []uuid.UUID
	for _, m := range modules {
		if m.IsEventScoped() {
			out[m.ID] = m.CreatedBy
			continue
		}
		catalog = append(catalog, m.ID)
	}
	if len(catalog) == 0 {
		return out
	}
	owners, err := u.exercises.AuthorsOf(ctx, catalog)
	if err != nil {
		log.Warn().Err(err).Msg("module authors unavailable")
		return out
	}
	for id, owner := range owners {
		out[id] = uuid.NullUUID{UUID: owner, Valid: true}
	}
	return out
}

// moduleAuthorName is the first and last name of the author of the module; "" without one.
func (u *ExerciseUseCase) moduleAuthorName(ctx context.Context, e exerciseModel.Exercise) string {
	author := u.moduleAuthors(ctx, e)[e.ID]
	return u.authorNames(ctx, author)[author.UUID]
}

// authorNames resolves the first and last names of the given authors (never an email). Best effort: a failed
// lookup leaves the names empty rather than failing the read they decorate.
func (u *ExerciseUseCase) authorNames(ctx context.Context, authors ...uuid.NullUUID) map[uuid.UUID]string {
	ids := make([]uuid.UUID, 0, len(authors))
	for _, author := range authors {
		if author.Valid {
			ids = append(ids, author.UUID)
		}
	}
	if len(ids) == 0 {
		return nil
	}
	names, err := u.exercises.UserNames(ctx, ids)
	if err != nil {
		log.Warn().Err(err).Msg("exercise author names unavailable")
		return nil
	}
	return names
}

// PeopleNames are the first and last names of the people; a person without them or unknown is left out.
func (u *ExerciseUseCase) PeopleNames(ctx context.Context, ids []uuid.UUID) map[uuid.UUID]string {
	people := make([]uuid.NullUUID, len(ids))
	for i, id := range ids {
		people[i] = uuid.NullUUID{UUID: id, Valid: id != uuid.Nil}
	}
	return u.authorNames(ctx, people...)
}

// SpreadWarnPercent is the variant difference above which the editor warns.
const SpreadWarnPercent = 25

func totalsOf(t resourcesModel.Totals) ResourceTotals {
	return ResourceTotals{Devices: t.Devices, Blocks: t.Blocks, CPUMillicores: t.CPUMillicores, MemoryBytes: t.MemoryBytes}
}

func rangeOf(r resourcesModel.Range) ResourceRange {
	return ResourceRange{Min: totalsOf(r.Min), Max: totalsOf(r.Max)}
}

// Policy is the platform's device resources settings (the owner's defaults when none were given).
func (u *ExerciseUseCase) Policy() resourcesModel.Policy {
	if len(u.resources.Presets) == 0 {
		return resourcesModel.DefaultPolicy()
	}
	return u.resources
}

// spreadPercent is the largest relative difference between the least and the most a variant needs.
func spreadPercent(r resourcesModel.Range) int {
	spread := func(lo, hi int64) int {
		if hi <= 0 {
			return 0
		}
		return int((hi - lo) * 100 / hi)
	}
	return max(spread(r.Min.CPUMillicores, r.Max.CPUMillicores), spread(r.Min.MemoryBytes, r.Max.MemoryBytes))
}

// approvals are the approved values of every elevation of the exercise. Without a store there are none.
func (u *ExerciseUseCase) approvals(ctx context.Context, exerciseID uuid.UUID) ([]resourcesModel.Approval, error) {
	if u.elevations == nil || exerciseID == uuid.Nil {
		return nil, nil
	}
	byExercise, err := u.elevations.ApprovedFor(ctx, []uuid.UUID{exerciseID})
	if err != nil {
		return nil, err
	}
	return byExercise[exerciseID], nil
}

// versionResources reads the resources of the variants of one exercise version. A failed read of the
// approvals only loses the "covered" marks: it never fails the read it decorates.
func (u *ExerciseUseCase) versionResources(ctx context.Context, exerciseID uuid.UUID, variants []exerciseModel.Variant) VersionResources {
	policy := u.Policy()
	r := policy.VariantRange(variants)
	out := VersionResources{ResourceRange: rangeOf(r), Variants: make([]VariantResources, 0, len(variants)), SpreadPercent: spreadPercent(r)}
	for _, v := range variants {
		out.Variants = append(out.Variants, VariantResources{VariantID: v.ID, ResourceTotals: totalsOf(policy.Total(v.Topology))})
	}
	outside := policy.OutsideFrame(variants)
	if len(outside) == 0 {
		out.Outside = []DeviceOutside{}
		return out
	}
	approved, err := u.approvals(ctx, exerciseID)
	if err != nil {
		log.Warn().Err(err).Str("exercise_id", exerciseID.String()).Msg("Exercise resource elevations unavailable")
	}
	out.Outside = make([]DeviceOutside, 0, len(outside))
	for _, o := range outside {
		covered := !o.AboveCeiling && resourcesModel.Covered(o, approved)
		out.Heavy = out.Heavy || covered
		out.Outside = append(out.Outside, DeviceOutside{
			VariantID: o.VariantID, DeviceID: o.DeviceID, Name: o.Name, Blocks: o.Blocks, CPUMillicores: o.CPUMillicores, MemoryBytes: o.MemoryBytes,
			Covered: covered, AboveCeiling: o.AboveCeiling,
		})
	}
	return out
}

// requireResourcesAllowed is the publish gate of the resources model: every device names a preset the
// platform offers, none is above the elevation ceiling, and each one passing the frame is covered by an
// approved elevation. It needs no agent.
func (u *ExerciseUseCase) requireResourcesAllowed(ctx context.Context, exerciseID uuid.UUID, variants []exerciseModel.Variant) error {
	policy := u.Policy()
	for position, v := range variants {
		for _, d := range v.Topology.Devices {
			if d.IsNode() && policy.InvalidPreset(d) {
				return exerciseModel.ErrDeviceResourcePresetInvalid.WithPublicContext("variant", position+1).
					WithPublicContext("device", d.Name).WithPublicContext("preset", d.ResourcePreset).Err()
			}
		}
	}
	outside := policy.OutsideFrame(variants)
	if len(outside) == 0 {
		return nil
	}
	// The limits named are those of the kind of the first device that passes them.
	limitsVM := false
	var above []DeviceOutside
	for _, o := range outside {
		if o.AboveCeiling {
			if len(above) == 0 {
				limitsVM = o.VM
			}
			above = append(above, DeviceOutside{VariantID: o.VariantID, DeviceID: o.DeviceID, Name: o.Name, Blocks: o.Blocks, CPUMillicores: o.CPUMillicores, MemoryBytes: o.MemoryBytes, AboveCeiling: true})
		}
	}
	if len(above) > 0 {
		_, ceiling := policy.LimitsFor(limitsVM)
		return exerciseModel.ErrDeviceResourcesAboveCeiling.WithPublicContext("devices", describeOutside(above)).
			WithPublicContext("ceilingCpuMillicores", ceiling.CPUMillicores).WithPublicContext("ceilingMemoryBytes", ceiling.MemoryBytes).Err()
	}
	approved, err := u.approvals(ctx, exerciseID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to read the resource elevations").Err()
	}
	var uncovered []DeviceOutside
	for _, o := range outside {
		if !resourcesModel.Covered(o, approved) {
			if len(uncovered) == 0 {
				limitsVM = o.VM
			}
			uncovered = append(uncovered, DeviceOutside{VariantID: o.VariantID, DeviceID: o.DeviceID, Name: o.Name, Blocks: o.Blocks, CPUMillicores: o.CPUMillicores, MemoryBytes: o.MemoryBytes})
		}
	}
	if len(uncovered) > 0 {
		frame, _ := policy.LimitsFor(limitsVM)
		return exerciseModel.ErrDevicesNeedElevation.WithPublicContext("devices", describeOutside(uncovered)).
			WithPublicContext("frameCpuMillicores", frame.CPUMillicores).WithPublicContext("frameMemoryBytes", frame.MemoryBytes).Err()
	}
	return nil
}

// describeOutside lists devices as "name: blocks (cpu m / memory bytes)" for an error context.
func describeOutside(devices []DeviceOutside) string {
	parts := make([]string, 0, len(devices))
	for _, d := range devices {
		parts = append(parts, d.Name+": "+strconv.Itoa(d.Blocks)+" blocks ("+strconv.FormatInt(d.CPUMillicores, 10)+"m / "+strconv.FormatInt(d.MemoryBytes, 10)+")")
	}
	return strings.Join(parts, ", ")
}

// visibleResource is the resources of one exercise's selected snapshot: the range over the variants, and
// whether an approved elevation holds a device above the frame (resource-heavy).
type visibleResource struct {
	Range          ResourceRange
	Heavy          bool
	Infrastructure bool
	Console        bool
	MissingSecrets bool
}

// visibleResources reads the same working/public snapshot as the catalog metadata and statistics.
func (u *ExerciseUseCase) visibleResources(ctx context.Context, actor Actor, ids []uuid.UUID) (map[uuid.UUID]visibleResource, error) {
	viewer, err := u.viewerFilter(ctx, actor)
	if err != nil {
		return nil, err
	}
	variants, err := u.exercises.VisibleVariants(ctx, ids, viewer)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to read the exercise resources").Err()
	}
	policy := u.Policy()
	out := make(map[uuid.UUID]visibleResource, len(variants))
	var needApprovals []uuid.UUID
	for id, vs := range variants {
		out[id] = visibleResource{Range: rangeOf(policy.VariantRange(vs)), Infrastructure: exerciseModel.HasInfrastructure(vs), Console: exerciseModel.UsesConsole(vs), MissingSecrets: len(exerciseModel.MissingSecrets(vs)) > 0}
		if len(policy.OutsideFrame(vs)) > 0 {
			needApprovals = append(needApprovals, id)
		}
	}
	if len(needApprovals) == 0 || u.elevations == nil {
		return out, nil
	}
	approved, err := u.elevations.ApprovedFor(ctx, needApprovals)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to read the resource elevations").Err()
	}
	for _, id := range needApprovals {
		for _, o := range policy.OutsideFrame(variants[id]) {
			if !o.AboveCeiling && resourcesModel.Covered(o, approved[id]) {
				entry := out[id]
				entry.Heavy = true
				out[id] = entry
				break
			}
		}
	}
	return out, nil
}
