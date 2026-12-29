package event

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"slices"
	"strings"
	"time"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	challengeAttempt "github.com/cybericebox/platform/backend/internal/model/challengeAttempt"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventExerciseRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/exerciseRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/participantPreviewRepo"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	coverModel "github.com/cybericebox/platform/backend/internal/model/cover"
	eventActivityModel "github.com/cybericebox/platform/backend/internal/model/eventActivity"
	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	mediaModel "github.com/cybericebox/platform/backend/internal/model/media"
	preview "github.com/cybericebox/platform/backend/internal/model/participantPreview"
	teamChallengeModel "github.com/cybericebox/platform/backend/internal/model/teamChallenge"
	"github.com/cybericebox/platform/backend/pkg/labaccess"
	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"
)

// PreviewTestLabs grants only the existing owned test-lab operations. The public
// author endpoints retain their independent author-write authorization.
type PreviewTestLabs interface {
	DeployEventPreviewVariantTest(context.Context, uuid.UUID, uuid.UUID, uuid.UUID, uuid.UUID, time.Duration) (exerciseModel.DeployHandle, error)
	CanStartEventPreview(context.Context, uuid.UUID, uuid.UUID, uuid.UUID) (bool, error)
	PreviewDeployStatus(context.Context, uuid.UUID, uuid.UUID) (exerciseModel.LabDeployStatus, error)
	CheckTestFlag(context.Context, uuid.UUID, uuid.UUID, uuid.UUID, string) (bool, error)
	OpenTestDeployLink(context.Context, uuid.UUID, uuid.UUID, string, int32) (labaccess.Link, error)
	OpenTestDeployScreenLink(context.Context, uuid.UUID, uuid.UUID, string) (labaccess.Link, error)
	DestroyDeployTest(context.Context, uuid.UUID, uuid.UUID) error
}
type PreviewSelection struct {
	ID                uuid.UUID `json:"ID"`
	ExerciseVersionID uuid.UUID `json:"ExerciseVersionID"`
	VariantID         uuid.UUID `json:"VariantID"`
	Name              string    `json:"Name"`
	VariantIndex      int32     `json:"VariantIndex"`
	VariantPosition   int       `json:"VariantPosition"`
	// Reason is set when the task stays listed but cannot run in this event: a dynamic task on an event
	// without infrastructure (no_infrastructure). Capacity never hides a task: it is taken at launch.
	Reason string `json:"Reason,omitempty"`
	// The rest is what the list of the demonstration shows; a choice sent back does not need it.
	ExerciseID     uuid.UUID               `json:"ExerciseID"`
	Infrastructure bool                    `json:"Infrastructure"`
	Own            bool                    `json:"Own"`
	InEvent        bool                    `json:"InEvent"`
	Variants       []PreviewCatalogVariant `json:"Variants"`
	Tasks          []PreviewSelectionTask  `json:"Tasks"`
}

// PreviewSelectionTask is one task of a chosen module, as its list names it: no text, answer or check.
type PreviewSelectionTask struct {
	Name       string `json:"Name"`
	Difficulty string `json:"Difficulty"`
	HintCount  int    `json:"HintCount"`
}
type PreviewSettings struct {
	DynamicAllocated bool               `json:"DynamicAllocated"`
	Selections       []PreviewSelection `json:"Selections"`
}
type PreviewSettingsInput struct {
	Selections []PreviewSelection `json:"Selections"`
}
type PreviewCatalogVariant struct {
	Infrastructure bool      `json:"Infrastructure"`
	Position       int       `json:"Position"`
	ID             uuid.UUID `json:"ID"`
	Index          int32     `json:"Index"`
}
type PreviewCatalogItem struct {
	ID                uuid.UUID               `json:"ID"`
	ExerciseVersionID uuid.UUID               `json:"ExerciseVersionID"`
	Name              string                  `json:"Name"`
	Variants          []PreviewCatalogVariant `json:"Variants"`
	Infrastructure    bool                    `json:"Infrastructure"`
	Eligible          bool                    `json:"Eligible"`
	Reason            string                  `json:"Reason"`
}
type PreviewChallenge struct {
	OwnChallengeView
	PreviewSelectionID     uuid.UUID  `json:"PreviewSelectionID"`
	PreviewRunID           *uuid.UUID `json:"PreviewRunID"`
	PreviewDynamic         bool       `json:"PreviewDynamic"`
	PreviewExpiresAt       *time.Time `json:"PreviewExpiresAt"`
	PreviewAttempts        int        `json:"PreviewAttempts"`
	PreviewCorrectAttempts int        `json:"PreviewCorrectAttempts"`
	PreviewCanStart        bool       `json:"PreviewCanStart"`
	// PreviewFirstBlood: the solve would be the first of the task among the teams of the results (the icebreaker).
	PreviewFirstBlood bool `json:"PreviewFirstBlood"`
}

// PreviewBigTask is the big task of a selection as the participants read it: its name, story and cover (a download path
// of the preview, nothing before the preview shows the task).
type PreviewBigTask struct {
	// ID is the selection, the same id the questions of the preview carry as EventExerciseID.
	ID    uuid.UUID       `json:"ID"`
	Name  string          `json:"Name"`
	Story json.RawMessage `json:"Story" swaggertype:"object"`
	// StoryPlaceholders are the values of the lab the story names.
	StoryPlaceholders []exerciseModel.Placeholder `json:"StoryPlaceholders,omitempty"`
	CoverURL          *string                     `json:"CoverURL"`
	// Cover is the generated cover of the module, as the board gives it.
	Cover *coverModel.Cover `json:"Cover,omitempty"`
	// Tags are the tags of the module, only when the event shows them.
	Tags []string `json:"Tags,omitempty"`
	// Files are the files of the whole module.
	Files []ChallengeFileView `json:"Files"`
}

type PreviewBoard struct {
	BigTasks     []PreviewBigTask      `json:"BigTasks"`
	Challenges   []PreviewChallenge    `json:"Challenges"`
	Availability ChallengeAvailability `json:"Availability"`
	Stages       []BoardStageView      `json:"Stages"`
	CurrentStage *CurrentStageView     `json:"CurrentStage"`
	ServerNow    time.Time             `json:"ServerNow"`
}
type PreviewRunView struct {
	ID          uuid.UUID           `json:"ID"`
	SelectionID uuid.UUID           `json:"SelectionID"`
	ExpiresAt   time.Time           `json:"ExpiresAt"`
	Dynamic     bool                `json:"Dynamic"`
	Lab         *ParticipantLabView `json:"Lab"`
}

func previewUnavailable() error { return preview.ErrUnavailable.Err() }
func previewInvalid() error     { return preview.ErrInvalid.Err() }
func previewFailure(err error) error {
	return model.ErrPlatform.WithError(err).WithMessage("Failed to persist participant preview").Err()
}

// previewVersion applies publication and global/event catalog boundaries on every operation, and refuses a
// dynamic variant on an event without infrastructure.
func (u *EventUseCase) previewVersion(ctx context.Context, event, versionID, variantID uuid.UUID) (exerciseModel.ExerciseVersion, exerciseModel.Exercise, exerciseModel.Variant, error) {
	version, entry, variant, err := u.previewCatalogVersion(ctx, event, versionID, variantID)
	if err != nil {
		return version, entry, variant, err
	}
	if reason, e := u.previewInfrastructureReason(ctx, event, variant); e != nil || reason != "" {
		if e == nil {
			e = previewUnavailable()
		}
		return version, entry, variant, e
	}
	return version, entry, variant, nil
}

// previewInfrastructureReason says why a dynamic variant cannot run in the event at all: no_infrastructure. Capacity
// is never asked here: a preview lab takes the starting staff member's test lease at launch. Static variants always can.
func (u *EventUseCase) previewInfrastructureReason(ctx context.Context, event uuid.UUID, variant exerciseModel.Variant) (string, error) {
	if !variant.Topology.HasLab() {
		return "", nil
	}
	ev, err := u.events.GetByID(ctx, event)
	if err != nil {
		return "", err
	}
	if !ev.InfrastructureAllowed {
		return PreviewReasonNoInfrastructure, nil
	}
	return "", nil
}

// previewCatalogVersion applies publication and global/event catalog boundaries only.
func (u *EventUseCase) previewCatalogVersion(ctx context.Context, event, versionID, variantID uuid.UUID) (exerciseModel.ExerciseVersion, exerciseModel.Exercise, exerciseModel.Variant, error) {
	version, err := u.exercises.GetVersion(ctx, versionID)
	if err != nil {
		return version, exerciseModel.Exercise{}, exerciseModel.Variant{}, err
	}
	entry, err := u.exercises.GetByID(ctx, version.ExerciseID)
	if err != nil {
		return version, entry, exerciseModel.Variant{}, err
	}
	if version.Status != exerciseModel.VersionStatusPublished || version.PublishedAt == nil || entry.ArchivedAt != nil {
		return version, entry, exerciseModel.Variant{}, previewUnavailable()
	}
	// The event shows exactly what it pins and what its list already holds; anything else is for who may use the
	// module. A module of another event is not there.
	available, e := u.pinnedOrUsable(ctx, event, entry, version.ID)
	if e == nil && !available && entry.Scope == exerciseModel.ScopeCatalog {
		available, e = u.savedForPreview(ctx, event, version.ID, variantID)
	}
	if e != nil {
		return version, entry, exerciseModel.Variant{}, e
	}
	if !available {
		return version, entry, exerciseModel.Variant{}, previewUnavailable()
	}
	for _, variant := range version.Variants {
		// The selected variant determines infrastructure; a dynamic sibling never blocks a static task.
		if variant.ID == variantID && variantID != uuid.Nil {
			return version, entry, variant, nil
		}
	}
	return version, entry, exerciseModel.Variant{}, previewInvalid()
}

func selectionIdentity(version, variant uuid.UUID) uuid.UUID {
	return uuid.NewV5(uuid.NamespaceURL, "cybericebox:participant-preview:"+version.String()+":"+variant.String())
}

// validatePreviewSelections checks a list to save. A dynamic task that cannot run now is refused when it is
// newly chosen; one already in the event's list (kept) may stay, so saving other changes never fails on it.
func (u *EventUseCase) validatePreviewSelections(ctx context.Context, event uuid.UUID, in []PreviewSelection, kept map[uuid.UUID]bool) ([]preview.Selection, []PreviewSelection, error) {
	stored := make([]preview.Selection, 0, len(in))
	views := make([]PreviewSelection, 0, len(in))
	seen := map[uuid.UUID]bool{}
	for _, item := range in {
		version, entry, variant, err := u.previewCatalogVersion(ctx, event, item.ExerciseVersionID, item.VariantID)
		if err != nil {
			return nil, nil, err
		}
		id := selectionIdentity(item.ExerciseVersionID, item.VariantID)
		reason, err := u.previewInfrastructureReason(ctx, event, variant)
		if err != nil {
			return nil, nil, err
		}
		if reason != "" && !kept[id] {
			return nil, nil, previewUnavailable()
		}
		if seen[id] {
			return nil, nil, previewInvalid()
		}
		seen[id] = true
		stored = append(stored, preview.Selection{ID: id, ExerciseVersionID: item.ExerciseVersionID, VariantID: item.VariantID})
		views = append(views, PreviewSelection{ID: id, ExerciseVersionID: item.ExerciseVersionID, VariantID: item.VariantID, Name: entry.Name, VariantIndex: variant.Index, VariantPosition: previewVariantPosition(version, variant.ID), Reason: reason})
	}
	return stored, views, nil
}

// savedForPreview reports whether the preview of the event holds exactly this task already: who could use the module
// chose it, and it stays shown when that access is taken away. Another version or variant of the module is another
// choice and needs the access.
func (u *EventUseCase) savedForPreview(ctx context.Context, event, versionID, variantID uuid.UUID) (bool, error) {
	saved, err := participantPreviewRepo.New(u.repo).Settings(ctx, event)
	if repositoryTools.IsObjectNotFoundError(err) {
		return false, nil
	}
	if err != nil {
		return false, previewFailure(err)
	}
	return slices.ContainsFunc(saved, func(s preview.Selection) bool {
		return s.ExerciseVersionID == versionID && s.VariantID == variantID
	}), nil
}

func (u *EventUseCase) previewSelections(ctx context.Context, event uuid.UUID) ([]preview.Selection, error) {
	items, err := participantPreviewRepo.New(u.repo).Settings(ctx, event)
	if repositoryTools.IsObjectNotFoundError(err) {
		return []preview.Selection{}, nil
	}
	return items, err
}

// previewSelectionViews lists the chosen tasks. One that left the catalog is dropped; a dynamic one that cannot
// run now stays with its Reason, so the page can say why (the participant board never offers it).
func (u *EventUseCase) previewSelectionViews(ctx context.Context, event uuid.UUID, in []preview.Selection) []PreviewSelection {
	out := make([]PreviewSelection, 0, len(in))
	for _, item := range in {
		version, entry, variant, err := u.previewCatalogVersion(ctx, event, item.ExerciseVersionID, item.VariantID)
		if err != nil {
			continue
		}
		reason, err := u.previewInfrastructureReason(ctx, event, variant)
		if err != nil {
			continue
		}
		// A module the event also has as its task: showing it shows that task before the start.
		inEvent, err := u.eventExercises.HasActiveFamily(ctx, event, entry.ID)
		if err != nil {
			log.Warn().Err(err).Stringer("event_id", event).Msg("preview settings: could not tell whether the module is a task of the event")
		}
		view := PreviewSelection{ID: selectionIdentity(item.ExerciseVersionID, item.VariantID), ExerciseVersionID: item.ExerciseVersionID, VariantID: item.VariantID, Name: entry.Name, VariantIndex: variant.Index, VariantPosition: previewVariantPosition(version, variant.ID), Reason: reason,
			ExerciseID: entry.ID, Infrastructure: variant.Topology.HasLab(), Own: entry.IsEventScoped(), InEvent: inEvent,
			Variants: make([]PreviewCatalogVariant, 0, len(version.Variants)), Tasks: make([]PreviewSelectionTask, 0, len(variant.Tasks))}
		for position, other := range version.Variants {
			// A variant the event cannot run is not offered.
			if other.ID != variant.ID {
				if why, err := u.previewInfrastructureReason(ctx, event, other); err != nil || why != "" {
					continue
				}
			}
			view.Variants = append(view.Variants, PreviewCatalogVariant{ID: other.ID, Index: other.Index, Position: position, Infrastructure: other.Topology.HasLab()})
		}
		for _, task := range variant.Tasks {
			view.Tasks = append(view.Tasks, PreviewSelectionTask{Name: task.Name, Difficulty: string(task.Difficulty), HintCount: len(task.Hints)})
		}
		out = append(out, view)
	}
	return out
}
func (u *EventUseCase) GetPreviewSettings(ctx context.Context, event, user uuid.UUID) (PreviewSettings, error) {
	if err := u.RequireEventRight(ctx, event, user, rights.EventPreview); err != nil {
		return PreviewSettings{}, err
	}
	items, err := u.previewSelections(ctx, event)
	if err != nil {
		return PreviewSettings{}, previewFailure(err)
	}
	selected := u.previewSelectionViews(ctx, event, items)
	// A dynamic preview takes the starting staff member's test lease, so only the event's infrastructure switch matters.
	allocated := false
	if u.previewLabs != nil {
		ev, e := u.events.GetByID(ctx, event)
		if e != nil {
			return PreviewSettings{}, e
		}
		allocated = ev.InfrastructureAllowed
	}
	return PreviewSettings{Selections: selected, DynamicAllocated: allocated}, nil
}
func (u *EventUseCase) PutPreviewSettings(ctx context.Context, event, user uuid.UUID, in PreviewSettingsInput) (PreviewSettings, error) {
	// The list is a setting of the event: walking through the preview does not let anybody change it.
	for _, right := range []rights.Right{rights.EventPreview, rights.EventSettingsEdit} {
		if err := u.RequireEventRight(ctx, event, user, right); err != nil {
			return PreviewSettings{}, err
		}
	}
	if err := u.RequireEventWritable(ctx, event); err != nil {
		return PreviewSettings{}, err
	}
	current, err := u.previewSelections(ctx, event)
	if err != nil {
		return PreviewSettings{}, previewFailure(err)
	}
	kept := make(map[uuid.UUID]bool, len(current))
	for _, item := range current {
		kept[selectionIdentity(item.ExerciseVersionID, item.VariantID)] = true
	}
	items, _, err := u.validatePreviewSelections(ctx, event, in.Selections, kept)
	if err != nil {
		return PreviewSettings{}, err
	}
	if err = participantPreviewRepo.New(u.repo).SaveSettings(ctx, event, items, time.Now()); err != nil {
		return PreviewSettings{}, previewFailure(err)
	}
	return u.GetPreviewSettings(ctx, event, user)
}

// Reasons a catalog task cannot be chosen for a preview.
const (
	PreviewReasonNotPublished           = "not_published"
	PreviewReasonRestrictedAccess       = "restricted_access"
	PreviewReasonArchived               = "archived"
	PreviewReasonNoPreviewVariant       = "no_preview_variant"
	PreviewReasonNoCapacity             = "no_capacity"
	PreviewReasonNoInfrastructure       = "no_infrastructure"
	previewCatalogPageSize        int32 = 100
)

type previewCandidate struct {
	exerciseID uuid.UUID
	name       string
	versionID  uuid.UUID
	reason     string
}

// seesCatalog: the person may list every task of the catalog, not only those given to them.
func (u *EventUseCase) seesCatalog(ctx context.Context, user uuid.UUID) bool {
	ok, err := rights.Can(ctx, user, rights.ModuleList, rights.All())
	return err == nil && ok
}

// listPreviewCatalogRows pages the catalog-scope tasks matching search; archived is "exclude" or "only".
// Users without exercises.read only see tasks they may already read.
func (u *EventUseCase) listPreviewCatalogRows(ctx context.Context, user uuid.UUID, search, archived string) ([]exerciseRepo.Listed, error) {
	visibility := exerciseRepo.Visibility{Scope: "catalog"}
	if !u.seesCatalog(ctx, user) {
		visibility.ViewerID = uuid.NullUUID{UUID: user, Valid: true}
	}
	var out []exerciseRepo.Listed
	// Keyset pages hold rows strictly before the cursor: start after everything.
	cursor, cursorID := cursorSentinelTime, maxUUID
	for {
		rows, err := u.exercises.ListCursor(ctx, exerciseRepo.ListParams{Search: search, Archived: archived, Visibility: visibility, CursorCreatedAt: cursor, CursorID: cursorID, Limit: previewCatalogPageSize})
		if err != nil {
			return nil, err
		}
		out = append(out, rows...)
		if len(rows) < int(previewCatalogPageSize) {
			return out, nil
		}
		last := rows[len(rows)-1]
		cursor, cursorID = last.CreatedAt, last.ID
	}
}

// ListPreviewCatalog returns every task matching the search: the ones that can be previewed first, then the others
// with the reason they cannot be chosen.
func (u *EventUseCase) ListPreviewCatalog(ctx context.Context, event, user uuid.UUID, search string) ([]PreviewCatalogItem, error) {
	search = strings.TrimSpace(search)
	if err := u.RequireEventRight(ctx, event, user, rights.EventPreview); err != nil {
		return nil, err
	}
	var eligible, blocked []previewCandidate
	seen := map[uuid.UUID]bool{}
	rows, err := u.eventExercises.Catalog(ctx, event, eventExerciseRepo.CatalogFilter{Search: search, ViewerID: user})
	if err != nil {
		return nil, previewFailure(err)
	}
	for _, row := range rows {
		seen[row.ID] = true
		eligible = append(eligible, previewCandidate{exerciseID: row.ID, name: row.Name, versionID: row.PublishedVersionID})
	}
	passes := []string{"exclude"}
	if u.seesCatalog(ctx, user) {
		// Archived tasks are listed for platform staff only.
		passes = append(passes, "only")
	}
	for _, archived := range passes {
		rows, err := u.listPreviewCatalogRows(ctx, user, search, archived)
		if err != nil {
			return nil, previewFailure(err)
		}
		for _, row := range rows {
			if seen[row.ID] {
				continue
			}
			c := previewCandidate{exerciseID: row.ID, name: row.Name}
			switch {
			case archived == "only":
				c.reason = PreviewReasonArchived
			case !row.PublishedVersionID.Valid:
				c.reason = PreviewReasonNotPublished
			default:
				// Published catalog tasks the event catalog did not offer are not available to the event.
				c.reason = PreviewReasonRestrictedAccess
			}
			blocked = append(blocked, c)
		}
	}
	out := []PreviewCatalogItem{}
	var rejected []PreviewCatalogItem
	for _, c := range eligible {
		item, reason, err := u.previewCatalogItem(ctx, event, c)
		if err != nil {
			return nil, err
		}
		if reason != "" {
			rejected = append(rejected, PreviewCatalogItem{ID: c.exerciseID, ExerciseVersionID: c.versionID, Name: c.name, Variants: []PreviewCatalogVariant{}, Reason: reason})
			continue
		}
		out = append(out, item)
	}
	for _, c := range blocked {
		rejected = append(rejected, PreviewCatalogItem{ID: c.exerciseID, ExerciseVersionID: c.versionID, Name: c.name, Variants: []PreviewCatalogVariant{}, Reason: c.reason})
	}
	return append(out, rejected...), nil
}

// previewCatalogItem builds the eligible item of a published task, or returns the reason it has no usable variant.
func (u *EventUseCase) previewCatalogItem(ctx context.Context, event uuid.UUID, c previewCandidate) (PreviewCatalogItem, string, error) {
	version, err := u.exercises.GetVersion(ctx, c.versionID)
	if err != nil {
		return PreviewCatalogItem{}, "", previewFailure(err)
	}
	item := PreviewCatalogItem{Eligible: true, ExerciseVersionID: c.versionID, Variants: []PreviewCatalogVariant{}}
	noCapacity := false
	for position, variant := range version.Variants {
		_, entry, _, e := u.previewVersion(ctx, event, c.versionID, variant.ID)
		if e != nil {
			continue
		}
		if variant.Topology.HasLab() {
			if u.previewLabs == nil {
				noCapacity = true
				continue
			}
			canStart, e := u.previewLabs.CanStartEventPreview(ctx, event, c.versionID, variant.ID)
			if e != nil {
				return PreviewCatalogItem{}, "", e
			}
			if !canStart {
				noCapacity = true
				continue
			}
		}
		item.ID, item.Name = entry.ID, entry.Name
		item.Variants = append(item.Variants, PreviewCatalogVariant{ID: variant.ID, Index: variant.Index, Position: position, Infrastructure: variant.Topology.HasLab()})
		item.Infrastructure = item.Infrastructure || variant.Topology.HasLab()
	}
	if len(item.Variants) > 0 {
		return item, "", nil
	}
	if noCapacity {
		return PreviewCatalogItem{}, PreviewReasonNoCapacity, nil
	}
	return PreviewCatalogItem{}, PreviewReasonNoPreviewVariant, nil
}
func (u *EventUseCase) selectedPreview(ctx context.Context, event, user, selection uuid.UUID) (PreviewSelection, exerciseModel.Variant, error) {
	if err := u.RequireEventRight(ctx, event, user, rights.EventPreview); err != nil {
		return PreviewSelection{}, exerciseModel.Variant{}, err
	}
	items, err := u.previewSelections(ctx, event)
	if err != nil {
		return PreviewSelection{}, exerciseModel.Variant{}, previewFailure(err)
	}
	for _, item := range items {
		if selectionIdentity(item.ExerciseVersionID, item.VariantID) == selection {
			version, entry, variant, e := u.previewVersion(ctx, event, item.ExerciseVersionID, item.VariantID)
			return PreviewSelection{ID: selection, ExerciseVersionID: item.ExerciseVersionID, VariantID: item.VariantID, Name: entry.Name, VariantIndex: variant.Index, VariantPosition: previewVariantPosition(version, variant.ID)}, variant, e
		}
	}
	return PreviewSelection{}, exerciseModel.Variant{}, previewUnavailable()
}
func previewTask(variant exerciseModel.Variant, id uuid.UUID) (exerciseModel.Task, error) {
	for _, task := range variant.Tasks {
		if task.ID == id {
			return task, nil
		}
	}
	return exerciseModel.Task{}, previewUnavailable()
}

// previewLeaseEnd is when a run's lab really ends: the test lease counts only while the lab runs, so the engine may
// have moved it later than the run row says. A run without a lab, or a lab the engine no longer lists, keeps its row.
func (u *EventUseCase) previewLeaseEnd(ctx context.Context, user uuid.UUID, run preview.Run) time.Time {
	if !run.DeployID.Valid || u.previewLabs == nil {
		return run.ExpiresAt
	}
	leases, ok := u.previewLabs.(interface {
		ListTestDeploys(context.Context, uuid.UUID, uuid.UUID) ([]exerciseModel.TestDeploy, error)
	})
	if !ok {
		return run.ExpiresAt
	}
	rows, err := leases.ListTestDeploys(ctx, user, uuid.Nil)
	if err != nil {
		return run.ExpiresAt
	}
	for _, deploy := range rows {
		if deploy.ID == run.DeployID.UUID && deploy.ExpiresAt.After(run.ExpiresAt) {
			return deploy.ExpiresAt
		}
	}
	return run.ExpiresAt
}

// A laboratory is deployed and removed outside every transaction: it takes long and needs connections of its own, so
// one held over it could leave the pool with none. A deploy is claimed in the run row first (preview.Run.Starting),
// done with nothing held, and written down by a second short transaction that looks whether the claim is still there.
const (
	// previewDeployTimeout ends a deploy before its claim runs out.
	previewDeployTimeout = 90 * time.Second
	// previewClaimLease frees the place of a start that never came back.
	previewClaimLease = 2 * time.Minute
)

// inPreviewTx runs fn in a short transaction under the lock of one person's runs in one event, which serializes their
// changes across daemon replicas. fn reads and writes with the use case and the store bound to the transaction and
// calls nothing outside the database.
func (u *EventUseCase) inPreviewTx(ctx context.Context, event, user uuid.UUID, fn func(context.Context, *EventUseCase, *participantPreviewRepo.Repository) error) error {
	txCtx, repo, tx, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return err
	}
	defer tx.Restore()
	store := participantPreviewRepo.New(repo)
	if err = store.Lock(txCtx, event, user); err != nil {
		return previewFailure(err)
	}
	if err = fn(txCtx, u.withTx(repo), store); err != nil {
		return err
	}
	if err = tx.Save(); err != nil {
		return previewFailure(err)
	}
	return nil
}

// ownRun reads a run; found is false when there is none.
func ownRun(ctx context.Context, store *participantPreviewRepo.Repository, event, user, selection uuid.UUID) (run preview.Run, found bool, err error) {
	run, err = store.Get(ctx, event, user, selection)
	if repositoryTools.IsObjectNotFoundError(err) {
		return preview.Run{}, false, nil
	}
	if err != nil {
		return preview.Run{}, false, previewFailure(err)
	}
	return run, true, nil
}

// withPreviewRun finds or makes the run of a selection and lets fn change it.
func (u *EventUseCase) withPreviewRun(ctx context.Context, event, user, selection uuid.UUID, create bool, length time.Duration, fn func(context.Context, *preview.Run, exerciseModel.Variant) error) (PreviewRunView, error) {
	item, variant, err := u.selectedPreview(ctx, event, user, selection)
	if err != nil {
		return PreviewRunView{}, err
	}
	if err = u.RequireEventWritable(ctx, event); err != nil {
		return PreviewRunView{}, err
	}
	dynamic := variant.Topology.HasLab()

	// What the laboratory is asked about the run there is now comes first.
	seen, found, err := ownRun(ctx, participantPreviewRepo.New(u.repo), event, user, selection)
	if err != nil {
		return PreviewRunView{}, err
	}
	var leaseEnd time.Time
	if found {
		leaseEnd = u.previewLeaseEnd(ctx, user, seen)
		// Cleanup the old lease before reserving a replacement; cleanup remains owned.
		if !leaseEnd.After(time.Now()) && seen.DeployID.Valid && u.previewLabs != nil {
			if err = u.destroyOwnedPreviewLab(ctx, user, seen.DeployID.UUID); err != nil {
				return PreviewRunView{}, err
			}
		}
	}

	var run preview.Run
	claimed := false
	err = u.inPreviewTx(ctx, event, user, func(ctx context.Context, tx *EventUseCase, store *participantPreviewRepo.Repository) error {
		// A selection may have been removed while this request waited for the owner lock.
		if _, _, e := tx.selectedPreview(ctx, event, user, selection); e != nil {
			return e
		}
		current, exists, e := ownRun(ctx, store, event, user, selection)
		if e != nil {
			return e
		}
		now := time.Now()
		if exists && current.DeployID.Valid && current.DeployID == seen.DeployID {
			current.ExpiresAt = leaseEnd
		}
		if exists && current.ExpiresAt.After(now) {
			if current.Starting {
				return preview.ErrStarting.Err()
			}
			run = current
		} else {
			// An ended run of a laboratory nobody has asked to remove yet came in between: the next press takes it.
			if exists && current.DeployID.Valid && current.DeployID != seen.DeployID {
				return previewUnavailable()
			}
			if dynamic && !create {
				return preview.ErrStartRequired.Err()
			}
			run = preview.NewRun(event, user, selection, now)
			for _, task := range variant.Tasks {
				// A lab pins the value of every answer task itself (the test lab checks them); a state task has none.
				// An answer judged by what the task lists has no value either.
				if task.Check.Answer == nil || !task.Check.Answer.Pinned() || dynamic {
					continue
				}
				flag, e := task.Check.Answer.Resolve(tx.flagRandomBytes, rand.Reader)
				if e != nil {
					return previewFailure(e)
				}
				run.Flags[task.ID.String()] = flag
			}
			if dynamic {
				if tx.previewLabs == nil {
					return infraUnavailable()
				}
				claim := run
				claim.Starting, claim.ExpiresAt = true, now.Add(previewClaimLease)
				claimed = true
				if e = store.Save(ctx, claim); e != nil {
					return previewFailure(e)
				}
				return nil
			}
		}
		if fn != nil {
			if e = fn(ctx, &run, variant); e != nil {
				return e
			}
		}
		if e = store.Save(ctx, run); e != nil {
			return previewFailure(e)
		}
		return nil
	})
	if err != nil {
		return PreviewRunView{}, err
	}
	if claimed {
		if run, err = u.deployClaimedRun(ctx, run, item, length); err != nil {
			return PreviewRunView{}, err
		}
	}
	return PreviewRunView{ID: run.ID, SelectionID: selection, ExpiresAt: run.ExpiresAt, Dynamic: dynamic}, nil
}

// deployClaimedRun deploys the laboratory of a claimed run and writes it down. When the claim is gone by then (the run
// was ended, or it ran out and another start took the place), or anything fails, the laboratory is removed again.
func (u *EventUseCase) deployClaimedRun(ctx context.Context, run preview.Run, item PreviewSelection, length time.Duration) (_ preview.Run, err error) {
	var deployed uuid.UUID
	defer func() {
		if err == nil {
			return
		}
		cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 20*time.Second)
		defer cancel()
		if deployed != uuid.Nil {
			_ = u.destroyOwnedPreviewLab(cleanup, run.UserID, deployed)
		}
		if released := u.inPreviewTx(cleanup, run.EventID, run.UserID, func(ctx context.Context, _ *EventUseCase, store *participantPreviewRepo.Repository) error {
			current, exists, e := ownRun(ctx, store, run.EventID, run.UserID, run.SelectionID)
			if e != nil || !exists || current.ID != run.ID {
				return e
			}
			return store.Delete(ctx, run.EventID, run.UserID, run.SelectionID)
		}); released != nil {
			log.Warn().Err(released).Stringer("event_id", run.EventID).Msg("preview: the claim of a failed start stays until it runs out")
		}
	}()

	deployCtx, cancel := context.WithTimeout(ctx, previewDeployTimeout)
	defer cancel()
	handle, err := u.previewLabs.DeployEventPreviewVariantTest(deployCtx, run.EventID, run.UserID, item.ExerciseVersionID, item.VariantID, length)
	if err != nil {
		return run, err
	}
	id, err := uuid.FromString(handle.Group)
	if err != nil {
		return run, previewFailure(err)
	}
	deployed = id
	run.DeployID = uuid.NullUUID{UUID: id, Valid: true}
	// Match the engine lease (the starting staff member's test run).
	if leases, ok := u.previewLabs.(interface {
		ListTestDeploys(context.Context, uuid.UUID, uuid.UUID) ([]exerciseModel.TestDeploy, error)
	}); ok {
		rows, e := leases.ListTestDeploys(deployCtx, run.UserID, uuid.Nil)
		if e != nil {
			return run, e
		}
		found := false
		for _, deploy := range rows {
			if deploy.ID == id {
				found = true
				if deploy.ExpiresAt.Before(run.ExpiresAt) {
					run.ExpiresAt = deploy.ExpiresAt
				}
			}
		}
		if !found || !run.ExpiresAt.After(time.Now()) {
			return run, previewUnavailable()
		}
	}
	// The laboratory is up: a caller who went away must not leave it unrecorded.
	err = u.inPreviewTx(context.WithoutCancel(ctx), run.EventID, run.UserID, func(ctx context.Context, _ *EventUseCase, store *participantPreviewRepo.Repository) error {
		current, exists, e := ownRun(ctx, store, run.EventID, run.UserID, run.SelectionID)
		if e != nil {
			return e
		}
		if !exists || current.ID != run.ID {
			return previewUnavailable()
		}
		if e = store.Save(ctx, run); e != nil {
			return previewFailure(e)
		}
		return nil
	})
	return run, err
}

// StartPreviewRun starts (or reuses) the organizer's preview run; length is the run length of its test laboratory
// (one of the offered ones; zero takes the lease in force).
func (u *EventUseCase) StartPreviewRun(ctx context.Context, event, user, selection uuid.UUID, length time.Duration) (PreviewRunView, error) {
	return u.withPreviewRun(ctx, event, user, selection, true, length, nil)
}
func (u *EventUseCase) SubmitPreviewFlag(ctx context.Context, event, user, selection, taskID uuid.UUID, flag string, choice eventChallengeModel.Choice) (PreviewSubmitResult, error) {
	if choice.TooLong() {
		return PreviewSubmitResult{}, challengeAttempt.ErrAnswerInvalid.Err()
	}
	var result PreviewSubmitResult
	item, _, err := u.selectedPreview(ctx, event, user, selection)
	if err != nil {
		return PreviewSubmitResult{}, err
	}
	_, entry, _, err := u.previewVersion(ctx, event, item.ExerciseVersionID, item.VariantID)
	if err != nil {
		return PreviewSubmitResult{}, err
	}
	rules, err := u.previewRulesOf(ctx, event, entry)
	if err != nil {
		return PreviewSubmitResult{}, err
	}
	solver := previewSolver(user)
	checked, labCorrect, err := u.checkPreviewFlagInLab(ctx, event, user, selection, taskID, flag)
	if err != nil {
		return PreviewSubmitResult{}, err
	}
	_, err = u.withPreviewRun(ctx, event, user, selection, false, 0, func(ctx context.Context, run *preview.Run, variant exerciseModel.Variant) error {
		task, e := previewTask(variant, taskID)
		if e != nil {
			return e
		}
		answer := eventChallengeModel.SnapshotAnswerFor(task)
		if task.IsTheory() || !choice.Empty() && !eventChallengeModel.IsChoice(answer.Type) {
			return challengeAttempt.ErrAnswerInvalid.Err()
		}
		now, given := time.Now(), strings.TrimSpace(flag)
		if eventChallengeModel.IsChoice(answer.Type) {
			if given, e = answer.CanonicalChoice(choice); e != nil {
				return e
			}
		} else if e = challengeAttempt.CheckAnswerLength(given, answer.Type == exerciseModel.AnswerTypeText); e != nil {
			return e
		}
		// The same refusals as for a team, in the same order: the limit of wrong answers, then the pause.
		if _, solved := run.Solved[taskID.String()]; !solved {
			if e = challengeAttempt.CheckAttemptsLeft(rules.attemptLimit(task), run.Wrong(taskID)); e != nil {
				return e
			}
		}
		if e = run.Allow(taskID, now); e != nil {
			return e
		}
		key, e := eventChallengeModel.AnswerKeyFor(task)
		if e != nil {
			return previewFailure(e)
		}
		if key != nil {
			// Judged by what the task lists, with or without a test lab: the lab knows only pinned values.
			typed, raw := strings.TrimSpace(flag), flag
			if eventChallengeModel.IsChoice(answer.Type) {
				if typed, e = answer.CanonicalChoice(choice); e != nil {
					return e
				}
				raw = typed
			}
			correct, judgeErr := answer.Judge(key, "", typed, raw)
			if judgeErr != nil {
				return previewFailure(judgeErr)
			}
			if result.Correct = correct && run.ExpiresAt.After(time.Now()); result.Correct {
				result.FirstSolve = run.MarkSolved(taskID, time.Now())
			}
		} else if run.DeployID.Valid {
			// The answer of the laboratory holds for the run it was asked about only.
			if run.DeployID != checked {
				return previewUnavailable()
			}
			if result.Correct = labCorrect; result.Correct {
				result.FirstSolve = run.MarkSolved(taskID, time.Now())
			}
		} else {
			result.Correct, result.FirstSolve = run.CheckWith(taskID, time.Now(), func(expected string) bool {
				return answer.Matches(expected, strings.TrimSpace(flag), flag)
			})
		}
		run.Remember(taskID, given, result.Correct, now)
		visible := rules.visibility()
		result.FirstSolve = result.FirstSolve && visible.solves.ShowsNames()
		if visible.team.ShowsLastAnswer() {
			result.LastAnswer = &LastAnswerView{Answer: given, Correct: result.Correct, At: now, ByName: solver.Name}
		}
		return nil
	})
	return result, err
}

// PreviewSubmitResult is the answer to a submission in the demonstration, in the shape of the participant's.
type PreviewSubmitResult struct {
	SubmitChallengeResult
	LastAnswer *LastAnswerView `json:"LastAnswer"`
}

// checkPreviewFlagInLab asks the laboratory of the running preview about an answer that only it knows. checked names
// the laboratory that was asked; it is empty when the answer needs none, or there is no running one.
func (u *EventUseCase) checkPreviewFlagInLab(ctx context.Context, event, user, selection, taskID uuid.UUID, flag string) (checked uuid.NullUUID, correct bool, err error) {
	_, variant, err := u.selectedPreview(ctx, event, user, selection)
	if err != nil {
		return checked, false, err
	}
	task, err := previewTask(variant, taskID)
	if err != nil || task.IsTheory() {
		return checked, false, err
	}
	key, err := eventChallengeModel.AnswerKeyFor(task)
	if err != nil {
		return checked, false, previewFailure(err)
	}
	if key != nil || u.previewLabs == nil {
		return checked, false, nil
	}
	if err = u.RequireEventWritable(ctx, event); err != nil {
		return checked, false, err
	}
	run, found, err := ownRun(ctx, participantPreviewRepo.New(u.repo), event, user, selection)
	if err != nil || !found || !run.DeployID.Valid || !u.previewLeaseEnd(ctx, user, run).After(time.Now()) {
		return checked, false, err
	}
	correct, err = u.previewLabs.CheckTestFlag(ctx, user, run.DeployID.UUID, taskID, flag)
	return run.DeployID, correct, err
}

func (u *EventUseCase) UnlockPreviewHint(ctx context.Context, event, user, selection, taskID, hintID uuid.UUID, seenCost *int32) (OwnHintView, error) {
	var result OwnHintView
	item, _, err := u.selectedPreview(ctx, event, user, selection)
	if err != nil {
		return result, err
	}
	_, entry, _, err := u.previewVersion(ctx, event, item.ExerciseVersionID, item.VariantID)
	if err != nil {
		return result, err
	}
	rules, err := u.previewRulesOf(ctx, event, entry)
	if err != nil {
		return result, err
	}
	finished := u.previewFinished(ctx, event)
	_, err = u.withPreviewRun(ctx, event, user, selection, false, 0, func(ctx context.Context, run *preview.Run, variant exerciseModel.Variant) error {
		task, e := previewTask(variant, taskID)
		if e != nil {
			return e
		}
		found := false
		for _, hint := range task.Hints {
			if hint.ID == hintID {
				found = true
			}
		}
		if !found {
			return previewUnavailable()
		}
		if !rules.hintsEnabled(task) {
			return eventChallengeModel.ErrEventChallengeHintsDisabled.Err()
		}
		cost := rules.hintCost(task, hintID)
		if _, solved := run.Solved[taskID.String()]; solved || finished {
			cost = 0
		}
		// The price the person saw changed: it is told again and nothing is opened.
		if _, open := run.Hints[taskID.String()][hintID.String()]; !open && seenCost != nil && *seenCost != cost {
			for _, hint := range rules.hints(task, run) {
				if hint.ID == hintID {
					result = hint
					result.Cost = cost
				}
			}
			return nil
		}
		run.PayHint(taskID, hintID, cost)
		run.UnlockHint(taskID, hintID, time.Now())
		for _, hint := range rules.hints(task, run) {
			if hint.ID == hintID {
				result = hint
			}
		}
		return nil
	})
	if result.Unlocked {
		result.UnlockedByName = previewSolver(user).Name
	}
	return result, err
}
func (u *EventUseCase) PreviewBoard(ctx context.Context, event, user uuid.UUID) (PreviewBoard, error) {
	if err := u.RequireEventRight(ctx, event, user, rights.EventPreview); err != nil {
		return PreviewBoard{}, err
	}
	settings, err := u.GetPreviewSettings(ctx, event, user)
	if err != nil {
		return PreviewBoard{}, err
	}
	items := settings.Selections
	out := PreviewBoard{BigTasks: []PreviewBigTask{}, Challenges: []PreviewChallenge{}, Stages: []BoardStageView{}, ServerNow: time.Now()}
	// Without its settings an event shows no tags.
	config, err := u.configs.Get(ctx, event)
	if err != nil && !repositoryTools.IsObjectNotFoundError(err) {
		return PreviewBoard{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event config").Err()
	}
	store := participantPreviewRepo.New(u.repo)
	solver := previewSolver(user)
	for _, item := range items {
		// A task that cannot run now is listed on the settings page only, never on the board.
		if item.Reason != "" {
			continue
		}
		version, entry, variant, e := u.previewVersion(ctx, event, item.ExerciseVersionID, item.VariantID)
		if e != nil {
			continue
		}
		if variant.Topology.HasLab() && u.previewLabs == nil {
			continue
		}
		selection := selectionIdentity(item.ExerciseVersionID, item.VariantID)
		// The name of the connected version, as the participants' board gives it; the entry's where a version has none.
		name := version.Name
		if name == "" {
			name = entry.Name
		}
		bigTask := PreviewBigTask{ID: selection, Name: name, Story: version.Narrative.Story, StoryPlaceholders: version.Narrative.Placeholders, Files: narrativeFiles(version.Narrative)}
		bigTask.Cover = coverModel.Make(coverModel.Module(entry.ID, entry.IsEventScoped(), entry.ForkedFromExerciseID), name, version.Tags, version.Description)
		if config.ShowTags {
			bigTask.Tags = version.Tags
		}
		if e = u.fillModuleFileSizes(ctx, bigTask.Files); e != nil {
			return PreviewBoard{}, e
		}
		if version.Narrative.CoverFileID != nil {
			cover := fmt.Sprintf("/api/events/%s/manage/participant-preview/selections/%s/cover", event, selection)
			bigTask.CoverURL = &cover
		}
		out.BigTasks = append(out.BigTasks, bigTask)
		run, e := store.Get(ctx, event, user, selection)
		var active *preview.Run
		if e == nil {
			run.ExpiresAt = u.previewLeaseEnd(ctx, user, run)
		}
		if e == nil && !run.Starting && run.ExpiresAt.After(out.ServerNow) {
			active = &run
		} else if e != nil && !repositoryTools.IsObjectNotFoundError(e) {
			return PreviewBoard{}, previewFailure(e)
		}
		rules, e := u.previewRulesOf(ctx, event, entry)
		if e != nil {
			return PreviewBoard{}, e
		}
		for _, task := range variant.Tasks {
			// Explicit projection: never serialize the catalog Task, variant topology, flags or hint texts.
			var answerShape *eventChallengeModel.SnapshotAnswer
			if task.Check.Answer != nil {
				// How the question is answered (never a value): a text box with its hint, or the items to choose from.
				shape := eventChallengeModel.SnapshotAnswerFor(task)
				answerShape = &shape
			}
			snapshot, e := json.Marshal(struct {
				Name         string                              `json:"name"`
				Description  json.RawMessage                     `json:"description"`
				Difficulty   exerciseModel.Difficulty            `json:"difficulty"`
				Placeholders []exerciseModel.Placeholder         `json:"placeholders,omitempty"`
				Answer       *eventChallengeModel.SnapshotAnswer `json:"answer,omitempty"`
				Kind         exerciseModel.TaskKind              `json:"kind,omitempty"`
				Content      []exerciseModel.ContentBlock        `json:"content,omitempty"`
			}{task.Name, task.Description, task.Difficulty, task.Placeholders, answerShape, task.Kind, task.Content})
			if e != nil {
				return PreviewBoard{}, previewFailure(e)
			}
			snapshot = eventChallengeModel.OrderedFor(snapshot, selectionIdentity(selection, task.ID))
			canStart := !variant.Topology.HasLab()
			if !canStart && u.previewLabs != nil {
				canStart, _ = u.previewLabs.CanStartEventPreview(ctx, event, item.ExerciseVersionID, item.VariantID)
			}
			challenge := PreviewChallenge{OwnChallengeView: OwnChallengeView{ID: task.ID, EventChallengeID: task.ID, EventExerciseID: selection, ModuleName: entry.Name, Snapshot: snapshot, Readiness: teamChallengeModel.ReadinessPublished, Order: int32(len(out.Challenges)), Infrastructure: variant.Topology.HasLab(), Files: []ChallengeFileView{}, Prerequisites: []ChallengePrerequisiteView{}, BoardPublished: true}, PreviewSelectionID: selection, PreviewDynamic: variant.Topology.HasLab(), PreviewCanStart: canStart}
			for _, file := range task.Attachments {
				challenge.Files = append(challenge.Files, ChallengeFileView{FileID: file.FileID, Name: file.Name})
			}
			if task.IsTheory() {
				for _, block := range task.Content {
					if block.Type == exerciseModel.ContentFile && !block.FileID.IsNil() {
						challenge.ContentFiles = append(challenge.ContentFiles, ChallengeFileView{FileID: block.FileID, Name: block.Name})
					}
				}
			}
			if active != nil {
				challenge.PreviewAttempts = active.Attempts[task.ID.String()]
				challenge.PreviewCorrectAttempts = active.CorrectAttempts[task.ID.String()]
				challenge.PreviewRunID = &active.ID
				challenge.PreviewExpiresAt = &active.ExpiresAt
				if at, ok := active.Solved[task.ID.String()]; ok {
					challenge.SolvedAt = &at
				}
			}
			rules.dress(&challenge.OwnChallengeView, task, active, solver)
			if challenge.AwardedPoints != nil {
				awarded, bonus, first, e := u.previewAward(ctx, event, rules, task, active.Solved[task.ID.String()], *challenge.HintPenalty)
				if e != nil {
					return PreviewBoard{}, e
				}
				challenge.AwardedPoints, challenge.FirstSolveBonus, challenge.PreviewFirstBlood = &awarded, bonus, first
			}
			out.Challenges = append(out.Challenges, challenge)
			out.Availability.Total++
			out.Availability.Ready++
			out.Availability.Available++
		}
	}
	var files [][]ChallengeFileView
	for _, challenge := range out.Challenges {
		files = append(files, challenge.Files, challenge.ContentFiles)
	}
	if err = u.fillModuleFileSizes(ctx, files...); err != nil {
		return PreviewBoard{}, err
	}
	return out, nil
}
func (u *EventUseCase) ownedPreviewRun(ctx context.Context, event, user, selection uuid.UUID) (preview.Run, error) {
	if _, _, err := u.selectedPreview(ctx, event, user, selection); err != nil {
		return preview.Run{}, err
	}
	run, err := participantPreviewRepo.New(u.repo).Get(ctx, event, user, selection)
	if repositoryTools.IsObjectNotFoundError(err) || err == nil && (run.Starting || !run.ExpiresAt.After(time.Now())) {
		return preview.Run{}, previewUnavailable()
	}
	if err != nil {
		return preview.Run{}, previewFailure(err)
	}
	return run, nil
}
func (u *EventUseCase) PreviewLabStatus(ctx context.Context, event, user, selection uuid.UUID) (exerciseModel.LabDeployStatus, error) {
	run, err := u.ownedPreviewRun(ctx, event, user, selection)
	if err != nil {
		return exerciseModel.LabDeployStatus{}, err
	}
	if !run.DeployID.Valid || u.previewLabs == nil {
		return exerciseModel.LabDeployStatus{}, previewUnavailable()
	}
	return u.previewLabs.PreviewDeployStatus(ctx, user, run.DeployID.UUID)
}

// PreviewVPNConfig hands out the owned preview lab's VPN config and logs the
// download. The status route never carries the config.
func (u *EventUseCase) PreviewVPNConfig(ctx context.Context, event, user, selection uuid.UUID) (string, error) {
	status, err := u.PreviewLabStatus(ctx, event, user, selection)
	if err != nil {
		return "", err
	}
	if status.VPNConfig != "" {
		u.recordVPNConfigDownload(ctx, event, user, eventActivityModel.VPNConfigPreview)
	}
	return status.VPNConfig, nil
}
func (u *EventUseCase) PreviewProxyLink(ctx context.Context, event, user, selection uuid.UUID, device string, port int32) (labaccess.Link, error) {
	run, err := u.ownedPreviewRun(ctx, event, user, selection)
	if err != nil {
		return labaccess.Link{}, err
	}
	if !run.DeployID.Valid || u.previewLabs == nil {
		return labaccess.Link{}, previewUnavailable()
	}
	return u.previewLabs.OpenTestDeployLink(ctx, user, run.DeployID.UUID, device, port)
}

// PreviewScreenLink is the same for the screen of one vm device.
func (u *EventUseCase) PreviewScreenLink(ctx context.Context, event, user, selection uuid.UUID, device string) (labaccess.Link, error) {
	run, err := u.ownedPreviewRun(ctx, event, user, selection)
	if err != nil {
		return labaccess.Link{}, err
	}
	if !run.DeployID.Valid || u.previewLabs == nil {
		return labaccess.Link{}, previewUnavailable()
	}
	return u.previewLabs.OpenTestDeployScreenLink(ctx, user, run.DeployID.UUID, device)
}

// EndPreviewRun removes the laboratory of a run and then the run.
func (u *EventUseCase) EndPreviewRun(ctx context.Context, event, user, selection uuid.UUID) error {
	// Selection authorization intentionally omitted: removing a selection must not prevent owned cleanup.
	if err := u.RequireEventRight(ctx, event, user, rights.EventPreview); err != nil {
		return err
	}
	return u.endPreviewRun(ctx, event, user, selection, false)
}

// endPreviewRun ends one run. A run whose laboratory changed while the old one was being removed is taken again.
// needLabs refuses to drop the run of a laboratory that cannot be removed here.
func (u *EventUseCase) endPreviewRun(ctx context.Context, event, user, selection uuid.UUID, needLabs bool) error {
	for range 3 {
		run, found, err := ownRun(ctx, participantPreviewRepo.New(u.repo), event, user, selection)
		if err != nil || !found {
			return err
		}
		if run.DeployID.Valid {
			if u.previewLabs == nil && needLabs {
				return infraUnavailable()
			}
			if u.previewLabs != nil {
				if err = u.destroyOwnedPreviewLab(ctx, user, run.DeployID.UUID); err != nil {
					return err
				}
			}
		}
		ended := false
		err = u.inPreviewTx(ctx, event, user, func(ctx context.Context, _ *EventUseCase, store *participantPreviewRepo.Repository) error {
			current, exists, e := ownRun(ctx, store, event, user, selection)
			if e != nil || !exists {
				ended = e == nil
				return e
			}
			if current.DeployID != run.DeployID {
				return nil
			}
			if e = store.Delete(ctx, event, user, selection); e != nil {
				return previewFailure(e)
			}
			ended = true
			return nil
		})
		if err != nil || ended {
			return err
		}
	}
	return preview.ErrStarting.Err()
}

func (u *EventUseCase) PreviewSolves(ctx context.Context, event, user, selection, taskID uuid.UUID) (ChallengeSolvesPage, error) {
	_, variant, err := u.selectedPreview(ctx, event, user, selection)
	if err != nil {
		return ChallengeSolvesPage{}, err
	}
	solvedTask, err := previewTask(variant, taskID)
	if err != nil {
		return ChallengeSolvesPage{}, err
	}
	out := ChallengeSolvesPage{Items: []ChallengeSolveView{}}
	run, err := participantPreviewRepo.New(u.repo).Get(ctx, event, user, selection)
	if repositoryTools.IsObjectNotFoundError(err) {
		return out, nil
	}
	if err != nil {
		return out, previewFailure(err)
	}
	item, _, err := u.selectedPreview(ctx, event, user, selection)
	if err != nil {
		return out, err
	}
	_, entry, _, err := u.previewVersion(ctx, event, item.ExerciseVersionID, item.VariantID)
	if err != nil {
		return out, err
	}
	rules, err := u.previewRulesOf(ctx, event, entry)
	if err != nil {
		return out, err
	}
	visible := rules.visibility().solves
	out.Visibility = visible.OrDefault()
	if at, ok := run.Solved[taskID.String()]; ok && run.ExpiresAt.After(time.Now()) && visible.ShowsCount() {
		out.Total = 1
		if visible.ShowsNames() {
			_, _, first, awardErr := u.previewAward(ctx, event, rules, solvedTask, at, 0)
			if awardErr != nil {
				return out, awardErr
			}
			out.Items = append(out.Items, ChallengeSolveView{TeamName: previewSolver(user).Name, SolvedAt: at, Own: true, FirstBlood: first})
		}
	}
	return out, nil
}
func (u *EventUseCase) StreamPreviewFile(ctx context.Context, event, user, selection, taskID, fileID uuid.UUID) (io.ReadCloser, mediaModel.File, error) {
	_, variant, err := u.selectedPreview(ctx, event, user, selection)
	if err != nil {
		return nil, mediaModel.File{}, err
	}
	task, err := previewTask(variant, taskID)
	if err != nil {
		return nil, mediaModel.File{}, err
	}
	// The pictures and films of a theory task are shown inside the page, by the board's own reading of the content.
	content, err := json.Marshal(struct {
		Kind    exerciseModel.TaskKind       `json:"kind,omitempty"`
		Content []exerciseModel.ContentBlock `json:"content,omitempty"`
	}{task.Kind, task.Content})
	if err != nil {
		return nil, mediaModel.File{}, previewFailure(err)
	}
	media, err := teamChallengeModel.SnapshotMedia(content)
	if err != nil {
		return nil, mediaModel.File{}, previewFailure(err)
	}
	if slices.Contains(media, fileID) {
		return u.openShown(ctx, fileID)
	}
	found := false
	for _, file := range task.Attachments {
		if file.FileID == fileID {
			found = true
		}
	}
	for _, block := range task.Content {
		if task.IsTheory() && block.Type == exerciseModel.ContentFile && block.FileID == fileID {
			found = true
		}
	}
	if !found || u.brandMedia == nil {
		return nil, mediaModel.File{}, previewUnavailable()
	}
	return u.brandMedia.StreamFile(ctx, fileID)
}

// StreamPreviewModuleFile opens a file of the whole module of a selection of the preview.
func (u *EventUseCase) StreamPreviewModuleFile(ctx context.Context, event, user, selection, fileID uuid.UUID) (io.ReadCloser, mediaModel.File, error) {
	if err := u.RequireEventRight(ctx, event, user, rights.EventPreview); err != nil {
		return nil, mediaModel.File{}, err
	}
	items, err := u.previewSelections(ctx, event)
	if err != nil {
		return nil, mediaModel.File{}, previewFailure(err)
	}
	for _, item := range items {
		if selectionIdentity(item.ExerciseVersionID, item.VariantID) != selection {
			continue
		}
		version, _, _, versionErr := u.previewVersion(ctx, event, item.ExerciseVersionID, item.VariantID)
		if versionErr != nil {
			return nil, mediaModel.File{}, versionErr
		}
		if u.brandMedia == nil || !slices.ContainsFunc(version.Narrative.Files, func(file exerciseModel.AttachmentRef) bool { return file.FileID == fileID }) {
			return nil, mediaModel.File{}, previewUnavailable()
		}
		return u.brandMedia.StreamFile(ctx, fileID)
	}
	return nil, mediaModel.File{}, previewUnavailable()
}

// StreamPreviewCover opens the cover of the big task of a selection of the preview, for a person who may preview.
func (u *EventUseCase) StreamPreviewCover(ctx context.Context, event, user, selection uuid.UUID) (io.ReadCloser, mediaModel.File, error) {
	if err := u.RequireEventRight(ctx, event, user, rights.EventPreview); err != nil {
		return nil, mediaModel.File{}, err
	}
	items, err := u.previewSelections(ctx, event)
	if err != nil {
		return nil, mediaModel.File{}, previewFailure(err)
	}
	for _, item := range items {
		if selectionIdentity(item.ExerciseVersionID, item.VariantID) != selection {
			continue
		}
		version, _, _, versionErr := u.previewVersion(ctx, event, item.ExerciseVersionID, item.VariantID)
		if versionErr != nil {
			return nil, mediaModel.File{}, versionErr
		}
		if version.Narrative.CoverFileID == nil || u.brandMedia == nil {
			return nil, mediaModel.File{}, previewUnavailable()
		}
		return u.brandMedia.StreamFile(ctx, *version.Narrative.CoverFileID)
	}
	return nil, mediaModel.File{}, previewUnavailable()
}

// EndPreviewRuns also cleans removed selections; the owner lock prevents racing starts.
func (u *EventUseCase) EndPreviewRuns(ctx context.Context, event, user uuid.UUID) error {
	if err := u.RequireEventRight(ctx, event, user, rights.EventPreview); err != nil {
		return err
	}
	runs, err := participantPreviewRepo.New(u.repo).List(ctx, event, user)
	if err != nil {
		return previewFailure(err)
	}
	for _, run := range runs {
		if err = u.endPreviewRun(ctx, event, user, run.SelectionID, true); err != nil {
			return err
		}
	}
	return nil
}

// StopOwnTestLab ends one of the caller's own test labs (a studio test lab or a preview lab) from the event site, so
// a user at the test-lab cap can free a place deliberately; the preview runs of this event that used it are dropped.
func (u *EventUseCase) StopOwnTestLab(ctx context.Context, event, user, deployID uuid.UUID) error {
	if err := u.RequireEventRight(ctx, event, user, rights.EventPreview); err != nil {
		return err
	}
	if u.previewLabs == nil {
		return infraUnavailable()
	}
	if err := u.previewLabs.DestroyDeployTest(ctx, user, deployID); err != nil {
		return err
	}
	return u.inPreviewTx(ctx, event, user, func(ctx context.Context, _ *EventUseCase, store *participantPreviewRepo.Repository) error {
		runs, err := store.List(ctx, event, user)
		if err != nil {
			return previewFailure(err)
		}
		for _, run := range runs {
			if run.DeployID.Valid && run.DeployID.UUID == deployID {
				if err = store.Delete(ctx, event, user, run.SelectionID); err != nil {
					return previewFailure(err)
				}
			}
		}
		return nil
	})
}

func previewVariantPosition(version exerciseModel.ExerciseVersion, id uuid.UUID) int {
	for i, variant := range version.Variants {
		if variant.ID == id {
			return i
		}
	}
	return 0
}

// The engine's asynchronous expiry may already have removed this owned lease.
func (u *EventUseCase) destroyOwnedPreviewLab(ctx context.Context, user, id uuid.UUID) error {
	if u.previewLabs == nil {
		return infraUnavailable()
	}
	err := u.previewLabs.DestroyDeployTest(ctx, user, id)
	if errors.Is(err, exerciseModel.ErrTestDeployNotFound.Err()) {
		return nil
	}
	return err
}
