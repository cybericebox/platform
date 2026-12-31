package exerciseModel

import (
	"encoding/json"
	"errors"
	"fmt"
	"iter"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/cybericebox/platform/backend/internal/model/flagpattern"
	appErr "github.com/cybericebox/platform/backend/pkg/err"
	"github.com/gofrs/uuid"
)

type VersionStatus string

const (
	VersionStatusDraft       VersionStatus = "draft"
	VersionStatusPublished   VersionStatus = "published"
	VersionStatusUnpublished VersionStatus = "unpublished"
	VersionStatusCheckpoint  VersionStatus = "checkpoint"
)

func (s VersionStatus) Valid() bool {
	return s.IsDraft() || s.IsPublished() || s.IsUnpublished() || s.IsCheckpoint()
}
func (s VersionStatus) IsDraft() bool       { return s == VersionStatusDraft }
func (s VersionStatus) IsPublished() bool   { return s == VersionStatusPublished }
func (s VersionStatus) IsUnpublished() bool { return s == VersionStatusUnpublished }
func (s VersionStatus) IsCheckpoint() bool  { return s == VersionStatusCheckpoint }

type Difficulty string

const (
	DifficultyElementary Difficulty = "elementary"
	DifficultyEasy       Difficulty = "easy"
	DifficultyMedium     Difficulty = "medium"
	DifficultyHard       Difficulty = "hard"
	DifficultyExpert     Difficulty = "expert"
)

func (d Difficulty) Valid() bool {
	switch d {
	case DifficultyElementary, DifficultyEasy, DifficultyMedium, DifficultyHard, DifficultyExpert:
		return true
	}
	return false
}

type AttachmentRef struct {
	FileID uuid.UUID `json:"file_id"`
	Name   string    `json:"name"`
}

// Task is one subtask of a variant. Description is a block document (JSON)
// rendered by the frontend with placeholders substituted at deploy time.
type Task struct {
	ID          uuid.UUID       `json:"id"`
	Name        string          `json:"name"`
	Description json.RawMessage `json:"description,omitempty"`
	Difficulty  Difficulty      `json:"difficulty"`
	// Kind is practice (also when absent) or theory; a theory task has Content and no difficulty, check, description,
	// hints or placeholders.
	Kind    TaskKind       `json:"kind,omitempty"`
	Content []ContentBlock `json:"content,omitempty"`

	// Key names the task inside its variant: {{task.<key>}} places its pinned value and Requires names tasks by it.
	// An import and a save give a task without one a stable key (see NormalizeTaskKeys).
	Key string `json:"key,omitempty"`
	// Requires are the keys of tasks of the same variant that must be done before this one opens.
	// The gating itself is applied where a task is solved (follow-up); this is only the data.
	Requires []string `json:"requires,omitempty"`
	// WithPrevious puts the item on the same step of the module as the one above it: a step is a task without it and the
	// ones that follow with it. Questions of a step are answered in any order; events ignore it.
	WithPrevious bool `json:"with_previous,omitempty"`
	// Check is what makes the task done: exactly one of a typed answer or a state of the lab.
	Check Check `json:"check"`

	Attachments  []AttachmentRef `json:"attachments,omitempty"`
	Placeholders []Placeholder   `json:"placeholders,omitempty"`
	// Hints a team may unlock. IDs and levels match position-wise across
	// variants (like task IDs); the text may differ per variant.
	Hints []Hint `json:"hints,omitempty"`
}

// The hint text is a serialized rich-text document (the editor's JSON, like
// a task description); plain text saved before formatting still reads.
const (
	hintsMaxCount  = 10
	hintTextMaxLen = 20000
)

// HintLevel is how much a hint helps solve the task. The catalog carries no
// price: an event sets the cost of each hint on its board.
type HintLevel string

const (
	HintLevelNudge        HintLevel = "nudge"         // points where to look
	HintLevelDirection    HintLevel = "direction"     // names the approach or tool
	HintLevelSteps        HintLevel = "steps"         // gives the steps
	HintLevelNearSolution HintLevel = "near_solution" // only execution remains
)

func (l HintLevel) Valid() bool {
	switch l {
	case HintLevelNudge, HintLevelDirection, HintLevelSteps, HintLevelNearSolution:
		return true
	default:
		return false
	}
}

// Hint is one unlockable hint of a task. Version JSON saved before levels
// carried a "cost" field; it is ignored on decode and a missing level reads
// as nudge.
type Hint struct {
	ID    uuid.UUID `json:"id"`
	Text  string    `json:"text"`
	Level HintLevel `json:"level"`
}

// UnmarshalJSON defaults a missing level to nudge (hints saved before levels).
func (h *Hint) UnmarshalJSON(data []byte) error {
	type plain Hint
	var value plain
	if err := json.Unmarshal(data, &value); err != nil {
		return err
	}
	if value.Level == "" {
		value.Level = HintLevelNudge
	}
	*h = Hint(value)
	return nil
}

// hasHintTextContent: a hint that exists must say something. A rich-text
// document counts only with non-blank text (or a placeholder); plain text
// from older drafts only when not blank.
func hasHintTextContent(text string) bool {
	trimmed := strings.TrimSpace(text)
	if trimmed == "" {
		return false
	}
	var document struct {
		Root json.RawMessage `json:"root"`
	}
	if strings.HasPrefix(trimmed, "{") && json.Unmarshal([]byte(trimmed), &document) == nil && len(document.Root) > 0 {
		return hasTaskDescriptionContent(document.Root)
	}
	return true
}

// validateHints checks one task's hint list against the canonical (variant 0)
// task: same count, IDs and levels at the same positions.
func validateHints(task, canonical Task) error {
	if len(task.Hints) > hintsMaxCount || len(task.Hints) != len(canonical.Hints) {
		return forTask(ErrHintsInvalid, task).Err()
	}
	seen := make(map[uuid.UUID]struct{}, len(task.Hints))
	for i, hint := range task.Hints {
		if !hint.Level.Valid() || len(hint.Text) > hintTextMaxLen ||
			hint.ID != canonical.Hints[i].ID || hint.Level != canonical.Hints[i].Level {
			return forTask(ErrHintsInvalid, task).Err()
		}
		if _, duplicate := seen[hint.ID]; duplicate && hint.ID != uuid.Nil {
			return forTask(ErrHintsInvalid, task).Err()
		}
		seen[hint.ID] = struct{}{}
	}
	return nil
}

type Variant struct {
	ID    uuid.UUID `json:"id"`
	Index int32     `json:"index"` // decorative admin-facing number; not an identity
	Note  string    `json:"note"`  // per-variant internal note (never shown to participants)
	// LinkedTo is the base variant (same version) this one inherits its content from;
	// only the answer values and Attachments of each task, Note, Index, Weight and ImageOverrides stay its own. Zero = independent.
	LinkedTo uuid.NullUUID `json:"linked_to,omitzero"`
	// Weight is how often the variant is given out relative to the others (2 = twice as often as 1); a stored 0 (data older than the rule) is read as 1; new input refuses 0.
	Weight int `json:"weight,omitempty"`
	// ImageOverrides (a linked variant only): its own image for some container devices of the base, by device id.
	// The device keeps the base's name and everything else, so the descriptions' placeholders stay valid.
	// SyncLinkedVariants writes them into the rebuilt topology and drops the ones of devices the base no longer has.
	ImageOverrides []ImageOverride `json:"image_overrides,omitempty"`
	Tasks          []Task          `json:"tasks"`
	Topology       Topology        `json:"topology"`
	// Opponents are the automated attackers and defenders the Academy may run against this variant's lab: author
	// content, never shown to participants and ignored by events (see opponent.go). A linked variant takes its base's.
	Opponents []Opponent `json:"opponents,omitempty"`
	// Defender is what the defender of the lab is told: its seat, whether it sees the topology, the devices it
	// must not touch and the operator credentials (see defender.go). Author content: never in a participant-facing view,
	// ignored by events for now. A linked variant takes its base's.
	Defender *Defender `json:"defender,omitempty"`
}

// ImageOverride is a linked variant's own image for one device of its base.
type ImageOverride struct {
	DeviceID uuid.UUID `json:"device_id"`
	Image    string    `json:"image"`
}

// MaxVariantWeight bounds a variant's weight.
const MaxVariantWeight = 100

// EffectiveWeight is the variant's weight within 1..MaxVariantWeight (an unset or stored 0 weight is 1: tolerant of data saved
// before 0 was refused).
func (v Variant) EffectiveWeight() int {
	return min(max(v.Weight, 1), MaxVariantWeight)
}

// ValidateTopologyForDeploy enforces runnable graph rules and resolvable substitutions without requiring
// publication-only task descriptions or answer content in a saved draft.
func (v Variant) ValidateTopologyForDeploy() error {
	if err := v.Topology.validateStructure(); err != nil {
		return err
	}
	if err := v.Topology.validateGraph(); err != nil {
		return err
	}
	if err := validateVariables(v.Topology.Variables); err != nil {
		return err
	}
	return v.ValidateSubstitutions()
}

// ExerciseVersion is a full content snapshot: the variant set persisted as one
// JSONB blob. Status transitions are owned by the lifecycle CTE queries.
type ExerciseVersion struct {
	ID         uuid.UUID
	ExerciseID uuid.UUID
	Status     VersionStatus
	// Authored metadata publishes together with the variants. Identity-level
	// copies are only the published/bootstrap projection, never the working copy.
	Name        string
	Description string
	Tags        []string
	AdminNote   string
	// Label names an explicit snapshot (checkpoint note); '' for every other
	// version. Not content: excluded from HasChanges, never restored into the
	// working copy. Part of the portable archive format.
	Label string
	// Narrative is the cover, the story and the solution text of the version (see Narrative).
	Narrative Narrative
	// ExpectedMinutes is the author's estimate of how long the module takes (0: none); see RunLimit.
	ExpectedMinutes int
	// Sources is the source code the module was built from (nil: none). Secret-level: see Sources.
	Sources *Sources

	Variants []Variant

	CreatedAt   time.Time
	CreatedBy   uuid.NullUUID
	PublishedAt *time.Time
	// UpdatedAt and UpdatedBy are when and by whom the row was last written (the database assigns UpdatedAt on every
	// change). UpdatedAt is the revision of a working copy: see Revision.
	UpdatedAt time.Time
	UpdatedBy uuid.NullUUID
}

// revisionLayout is the one text form of a revision: UTC, always six fractional digits (the microseconds the database
// keeps), so that echoing it back compares equal. Clients must treat it as an opaque string.
const revisionLayout = "2006-01-02T15:04:05.000000Z"

// Revision is the opaque revision of the version as a client sees it.
func (v ExerciseVersion) Revision() string { return FormatRevision(v.UpdatedAt) }

// FormatRevision renders a revision; the zero time (no draft) is the empty string.
func FormatRevision(t time.Time) string {
	if t.IsZero() {
		return ""
	}
	return t.UTC().Truncate(time.Microsecond).Format(revisionLayout)
}

// ParseRevision reads a revision the platform issued; the empty string means "no draft" and returns the zero time.
func ParseRevision(s string) (time.Time, error) {
	if s == "" {
		return time.Time{}, nil
	}
	t, parseErr := time.Parse(revisionLayout, s)
	if parseErr != nil || FormatRevision(t) != s {
		return time.Time{}, ErrDraftRevisionInvalid.Err()
	}
	return t, nil
}

// validFlag reports whether a task's flag candidates are well-formed: an
// empty/nil slice is valid (flag generated randomly at deploy time), any
// supplied value must use the ICE{...} format without whitespace or controls.
func validFlag(flag []string) bool {
	seen := make(map[string]struct{}, len(flag))
	for _, v := range flag {
		if _, err := flagpattern.Parse(v); err != nil {
			return false
		}
		if _, duplicate := seen[v]; duplicate {
			return false
		}
		seen[v] = struct{}{}
	}
	return true
}

// ValidateStructure enforces per-item shape. It runs as part of
// ValidateForPublish (publish and import of a published version); working-copy
// saves skip it — an incomplete draft is legal until publication.
func (v *ExerciseVersion) ValidateStructure() error {
	return firstFailure(v.structureFailures)
}

func (v *ExerciseVersion) structureFailures(f *failures) {
	if len(v.Variants) == 0 {
		f.add(ErrVersionNoVariants.Err())
		return
	}
	f.add(v.Narrative.Validate())
	deviceNameFailures(f, v.Variants)
	canonicalTasks := v.Variants[0].Tasks
	for variantIndex, variant := range v.Variants {
		variantStructureFailures(f.inVariant(variantIndex+1), variantIndex, variant, canonicalTasks)
	}
	checksAcrossFailures(f, v.Variants)
	linkedFlagFailures(f, v.Variants)
}

// variantStructureFailures is the per-item shape check of one variant against the first one (its tasks line up with the
// first variant's). The caller names the variant (inVariant).
func variantStructureFailures(f *failures, variantIndex int, variant Variant, canonicalTasks []Task) {
	mismatch := len(variant.Tasks) != len(canonicalTasks)
	if mismatch {
		f.add(ErrTaskCountMismatch.Err())
	}
	for taskIndex, task := range variant.Tasks {
		// What is wrong with the task by itself; with other numbers of tasks nothing lines up, so that is all there is.
		alone := validateTaskShape(variantIndex, task, task)
		if !mismatch {
			lined := validateTaskShape(variantIndex, task, canonicalTasks[taskIndex])
			f.add(lined)
			if sameFailure(lined, alone) {
				continue
			}
		}
		f.add(alone)
	}
	variant.Topology.structureFailures(f)
	imageOverrideFailures(f, variantIndex, variant)
	variant.documentFailures(f)
}

// validateTaskShape is the per-item shape check of one task against the task at its position in the first variant.
func validateTaskShape(variantIndex int, task, canonical Task) error {
	// Legacy persisted snapshots may predate task IDs. New saves receive
	// canonical non-nil IDs in normalizeContentIDs before arriving here;
	// for old all-nil snapshots position remains the only available key.
	if (canonical.ID != uuid.Nil && task.ID != canonical.ID) ||
		(canonical.ID == uuid.Nil && task.ID != uuid.Nil) {
		return forTask(ErrTaskIdentityMismatch, task).Err()
	}
	if variantIndex > 0 && task.IsTheory() != canonical.IsTheory() {
		return forTask(ErrTaskKindInvalid, task).WithPublicContext("field", "kind").Err()
	}
	if variantIndex > 0 && task.WithPrevious != canonical.WithPrevious {
		return forTask(ErrTaskStageInvalid, task).WithPublicContext("field", "with_previous").Err()
	}
	if variantIndex > 0 && task.Difficulty != canonical.Difficulty {
		return forTask(ErrTaskDifficultyMismatch, task).Err()
	}
	name := strings.TrimSpace(task.Name)
	if n := utf8.RuneCountInString(name); n < nameMinLen || n > nameMaxLen {
		return forTask(ErrTaskNameInvalid, task).WithPublicContext("field", "name").Err()
	}
	if !task.IsTheory() && !task.Difficulty.Valid() {
		return forTask(ErrTaskDifficultyInvalid, task).Err()
	}
	if err := validateHints(task, canonical); err != nil {
		return err
	}
	keys := make(map[string]struct{}, len(task.Placeholders))
	for _, placeholder := range task.Placeholders {
		if placeholder.Key == "" {
			continue
		} // legacy draft; normalized on save
		if _, duplicate := keys[placeholder.Key]; duplicate {
			return forTask(ErrPlaceholderInvalid, task).Err()
		}
		keys[placeholder.Key] = struct{}{}
	}
	return nil
}

// forTask names a task on an error: the public context key "task" is the task KEY (short, stable, and what the editor
// addresses a task by; names repeat between tasks) and "task_name" is the name, for a message a person reads. The device is
// "device" (its name) and the place inside the task or device is "field".
func forTask(failure appErr.ErrorCreator, task Task) appErr.ErrorCreator {
	if task.Key != "" { // an unkeyed task of an old draft has none yet: the name alone names it
		failure = failure.WithPublicContext("task", task.Key)
	}
	return failure.WithPublicContext("task_name", task.Name)
}

// InVariantIfScoped is InVariant for the errors a deploy meets, which may be about the variant's content (an unsupported
// runtime key, a laboratory that lacks an option the variant needs, an unresolved variable or device, a state check) or
// about the platform (no agent, no room): only the first kind gets the variant.
func InVariantIfScoped(failure error, number int) error {
	for _, scoped := range []interface {
		Err(skip ...int) appErr.Error
	}{
		ErrRuntimeNotSupported, ErrLabOptionUnavailable, ErrServiceCommandUnknown, ErrServiceUserUnknown, ErrRuntimeDeviceUnresolved,
		ErrDeviceRuntimeInvalid, ErrVariableInvalid, ErrStateInvalid, ErrBootstrapTooLarge, ErrSubstitutionUnresolved,
		ErrConsoleUnavailable, ErrConsoleCableLimit, ErrConsoleSpecRefused, ErrKernelLogUnavailable,
	} {
		if errors.Is(failure, scoped.Err()) {
			return InVariant(failure, number)
		}
	}
	return failure
}

// InVariant names the variant on an error that is about something inside it (a task, a device, a connection, a variable):
// the public context key "variant" is the 1-based position of the variant in the version, as the draft lists them
// (Variants[]), the same number a request body, an archive and the import issues use. The Index of a variant is
// decorative and its ID is absent before the first save, so neither addresses a variant in a request. An error that
// already names a variant, and an error about the whole exercise (number < 1), are returned as they are.
func InVariant(failure error, number int) error {
	if failure == nil || number < 1 {
		return failure
	}
	return appErr.AddPublicContext(failure, "variant", number)
}

// MissingSecret is a secret variable of a version that has no value: where it is (variant 1-based, device name, variable name).
// A task made automatically declares its secrets with empty values (the maker never sets one); the author enters them in the
// editor, which is what clears the mark. The state is computed from the stored content, so it is always the truth.
type MissingSecret struct {
	Variant int    `json:"Variant"`
	Device  string `json:"Device"`
	Key     string `json:"Key"`
}

// MissingSecrets lists the secret variables with no value, in the order of the content.
func MissingSecrets(variants []Variant) []MissingSecret {
	var out []MissingSecret
	for variantIndex, variant := range variants {
		for _, device := range variant.Topology.Devices {
			for _, env := range device.Bootstrap.Env {
				if env.Secret && env.Value == "" {
					out = append(out, MissingSecret{Variant: variantIndex + 1, Device: device.Name, Key: env.Name})
				}
			}
		}
		// A secret operator credential of the defender block without a value: its key is the field of the credential.
		if variant.Defender != nil {
			for ci, c := range variant.Defender.Credentials {
				if c.Secret && c.Value == "" {
					out = append(out, MissingSecret{Variant: variantIndex + 1, Device: c.Device, Key: fmt.Sprintf("defender.credentials[%d]", ci+1)})
				}
			}
		}
	}
	return out
}

// MissingSecrets lists the secret variables of the version that have no value.
func (v *ExerciseVersion) MissingSecrets() []MissingSecret { return MissingSecrets(v.Variants) }

// ValidateForPublish runs the full validation set: structure plus per-variant
// topology graph rules and placeholder resolution. It is the only business
// validation a working copy ever meets.
func (v *ExerciseVersion) ValidateForPublish() error {
	return firstFailure(v.publishFailures)
}

// PublishFailures is every failure ValidateForPublish can find, in the order it looks; its first is the one
// ValidateForPublish returns.
func (v *ExerciseVersion) PublishFailures() iter.Seq[error] { return every(v.publishFailures) }

func (v *ExerciseVersion) publishFailures(f *failures) {
	v.structureFailures(f)
	for variantIndex, variant := range v.Variants {
		named := f.inVariant(variantIndex + 1)
		variantPublishFailures(named, variant)
		variant.Topology.placeholderFailures(named, v.Narrative.Placeholders)
	}
	linkedContentFailures(f, v.Variants)
	// Last: everything else is the structure of what is there, this is what is still to be entered.
	if missing := v.MissingSecrets(); len(missing) > 0 {
		f.add(ErrSecretValueMissing.WithPublicContext("secrets", missing).WithPublicContext("count", len(missing)).Err())
	}
}

// imageFailures: a node runs an image, so one without any cannot be published (a draft keeps it). Switches, hubs and
// gateways have none. A linked variant is checked as rebuilt from its base, with its own images written in.
func (v Variant) imageFailures(f *failures) {
	for _, d := range v.Topology.Devices {
		if d.Type.IsNode() && strings.TrimSpace(d.Image) == "" {
			f.add(ErrDeviceRuntimeInvalid.WithPublicContext("device", d.Name).
				WithPublicContext("field", "image").
				WithPublicContext("reason", ReasonImageMissing).
				Err())
		}
	}
}

// variantPublishFailures is the publish check of one variant: its graph, its checks and the content of its tasks.
func variantPublishFailures(f *failures, variant Variant) {
	variant.Topology.graphFailures(f)
	// Before the delivery rule: a Windows device that cannot take a value says why.
	variant.vmFailures(f)
	variant.imageFailures(f)
	variant.requireCheckFailures(f)
	variant.signInFailures(f)
	delivered := variant.DeliveredTaskKeys()
	// A substitution that cannot be read hides what it delivers: the delivery rule would then blame a sound task.
	readable := variant.ValidateSubstitutions() == nil
	for _, task := range variant.Tasks {
		if task.IsTheory() {
			if !hasTheoryContent(task.Content) {
				f.add(forTask(ErrTheoryContentInvalid, task).WithPublicContext("field", "content").Err())
			}
			continue
		}
		if !hasTaskDescriptionContent(task.Description) {
			f.add(forTask(ErrTaskDescriptionRequired, task).WithPublicContext("field", "description").Err())
		}
		for hintIndex, hint := range task.Hints {
			if !hasHintTextContent(hint.Text) {
				f.add(forTask(ErrHintTextRequired, task).
					WithPublicContext("field", fmt.Sprintf("hints[%d].text", hintIndex+1)).Err())
			}
		}
		if readable {
			f.add(requireSingleValueWithoutDelivery(task, delivered))
		}
		variant.Topology.placeholderFailures(f, task.Placeholders)
		f.add(validateInlinePlaceholderRefs(task.Description, task.Placeholders))
	}
}

// requireSingleValueWithoutDelivery: a task whose value does not reach a lab (no bootstrap names its
// {{task.<key>}}) has exactly one fixed value, because the participant has no way to learn which one is theirs.
func requireSingleValueWithoutDelivery(task Task, delivered map[string]struct{}) error {
	answer := task.Check.Answer
	if answer == nil || !answer.Pinned() {
		return nil
	}
	if _, ok := delivered[task.Key]; ok {
		return nil
	}
	if len(answer.Values) == 0 {
		// Not a matter of the flag's form: an empty value means a random one, which nobody would learn.
		return forTask(ErrFlagSourceInvalid, task).WithPublicContext("field", "check.answer.values").
			WithPublicContext("reason", "random_not_delivered").Err()
	}
	if len(answer.Values) != 1 || strings.HasPrefix(answer.Values[0], flagpattern.TemplatePrefix) {
		return forTask(ErrFlagMultiNeedsDevice, task).WithPublicContext("field", "check.answer.values").Err()
	}
	return nil
}

// HasInfrastructure reports whether any variant has a lab topology (devices):
// such an exercise needs an event that allows infrastructure.
func HasInfrastructure(variants []Variant) bool {
	for _, variant := range variants {
		if variant.Topology.HasLab() {
			return true
		}
	}
	return false
}

// UsesConsole reports whether any device of any variant has a terminal access entry (a console in the participant's
// browser). A console is not meant for events: the event side shows it, no rule bans it yet. Where a ban would go: the
// same place as RequireNoStateTasks, called from loadAvailableVersion in useCase/event/event_exercise.go.
func UsesConsole(variants []Variant) bool {
	for _, variant := range variants {
		for _, device := range variant.Topology.Devices {
			if device.HasAccess(AccessTerminal) {
				return true
			}
		}
	}
	return false
}

// UsesConsole reports whether any variant of the version has a console.
func (v *ExerciseVersion) UsesConsole() bool { return UsesConsole(v.Variants) }

// FileRefs lists the files the task names: its attachments, then block by block the file, the poster and the subtitles.
func (t Task) FileRefs() []AttachmentRef {
	refs := slices.Clone(t.Attachments)
	for _, block := range t.Content {
		if block.FileID != uuid.Nil {
			refs = append(refs, AttachmentRef{FileID: block.FileID, Name: block.Name})
		}
		for _, ref := range []*AttachmentRef{block.Poster, block.Subtitles} {
			if ref != nil {
				refs = append(refs, *ref)
			}
		}
	}
	return refs
}

// CollectFileIDs returns every file id across a variant set (task attachments, theory content and the source files of device
// bootstraps) — consumed by the media reference sync on draft save.
func CollectFileIDs(variants []Variant) []uuid.UUID {
	var ids []uuid.UUID
	for i := range variants {
		variants[i].EachFileRef(func(ref *AttachmentRef) { ids = append(ids, ref.FileID) })
	}
	return ids
}

// EachFileRef calls fn for every stored file the variant names: the attachments of its tasks, the files of its theory
// blocks and the source files of its devices' bootstrap. fn may change the reference in place.
func (v *Variant) EachFileRef(fn func(*AttachmentRef)) {
	for ti := range v.Tasks {
		for ai := range v.Tasks[ti].Attachments {
			fn(&v.Tasks[ti].Attachments[ai])
		}
		for bi := range v.Tasks[ti].Content {
			block := &v.Tasks[ti].Content[bi]
			if block.FileID != uuid.Nil {
				ref := AttachmentRef{FileID: block.FileID, Name: block.Name}
				fn(&ref)
				block.FileID, block.Name = ref.FileID, ref.Name
			}
			// A poster and subtitles are the block's own references: a change goes to them, not to a copy of the task.
			if block.Poster != nil {
				poster := *block.Poster
				fn(&poster)
				block.Poster = &poster
			}
			if block.Subtitles != nil {
				subtitles := *block.Subtitles
				fn(&subtitles)
				block.Subtitles = &subtitles
			}
		}
	}
	for di := range v.Topology.Devices {
		for fi := range v.Topology.Devices[di].Bootstrap.Files {
			if source := v.Topology.Devices[di].Bootstrap.Files[fi].Source; source != nil {
				fn(source)
			}
		}
	}
}
