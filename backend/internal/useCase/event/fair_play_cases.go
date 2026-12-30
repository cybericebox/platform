package event

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/rs/zerolog/log"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/challengeAttemptRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventTeamRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/flagFilterRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/participantRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	challengeAttemptModel "github.com/cybericebox/platform/backend/internal/model/challengeAttempt"
	eventJournalModel "github.com/cybericebox/platform/backend/internal/model/eventJournal"
	fairPlayCaseModel "github.com/cybericebox/platform/backend/internal/model/fairPlayCase"
	signalModel "github.com/cybericebox/platform/backend/internal/model/signal"
	"github.com/cybericebox/platform/backend/internal/model/usertext"
)

const (
	// fairPlayScanEventLimit bounds the events one pass works on.
	fairPlayScanEventLimit = 50
	// fairPlayScanGrace: a finished event is scanned once more after its end, and not any more after this long.
	fairPlayScanGrace = 3 * 24 * time.Hour
	// fairPlayEventTimeout bounds the database work of one event in one pass; the next pass starts again from the data.
	fairPlayEventTimeout = 45 * time.Second
	// MaxFairPlayCasePage is the most cases one read returns.
	MaxFairPlayCasePage = 200
)

// ScanFairPlayCases is the periodic job body (every 10 minutes while an event runs, once more after its end): one pass over the
// events whose attempts changed. Two rules: another team's flag, and a task solved without working on it. An event that fails is logged and skipped; the
// next pass starts again from the data. The engine opens cases; it tells nobody and decides nothing.
func (u *EventUseCase) ScanFairPlayCases(ctx context.Context) error {
	now := time.Now().UTC()
	events, err := u.repo.ListFairPlayCaseEventsToScan(ctx, postgres.ListFairPlayCaseEventsToScanParams{
		Now: now, NotBefore: now.Add(-fairPlayScanGrace), RowLimit: fairPlayScanEventLimit,
	})
	if err != nil {
		return fmt.Errorf("list the events to scan: %w", err)
	}
	var failed error
	for _, e := range events {
		evCtx, cancel := context.WithTimeout(ctx, fairPlayEventTimeout)
		scanErr := u.scanFairPlayEvent(evCtx, e.ID, e.Finished, now)
		cancel()
		if scanErr != nil {
			failed = errors.Join(failed, fmt.Errorf("event %s: %w", e.ID, scanErr))
		}
	}
	if failed != nil {
		log.Warn().Err(failed).Msg("fair play cases: some events were not scanned")
	}
	return nil
}

func (u *EventUseCase) scanFairPlayEvent(ctx context.Context, eventID uuid.UUID, finished bool, now time.Time) error {
	found, keep, err := u.fairPlayCasesOf(ctx, eventID, now)
	if err != nil {
		return err
	}
	return u.inUnit(ctx, func(txCtx context.Context, tx *EventUseCase) error {
		for _, c := range found {
			if err := tx.storeFairPlayCase(txCtx, eventID, c, now); err != nil {
				return err
			}
			keep[c.Rule] = append(keep[c.Rule], c.Key)
		}
		// An open case whose facts are gone is closed by the pass: no decision, no message.
		for _, rule := range []fairPlayCaseModel.Rule{fairPlayCaseModel.RuleForeignFlag, fairPlayCaseModel.RuleNoWork} {
			if rule == fairPlayCaseModel.RuleNoWork && u.noWork == nil {
				continue
			}
			if _, err := tx.repo.WithdrawFairPlayCases(txCtx, postgres.WithdrawFairPlayCasesParams{EventID: eventID, Now: now,
				Rules: []string{string(rule)}, Keys: append([]string{}, keep[rule]...)}); err != nil {
				return err
			}
		}
		return tx.repo.MarkFairPlayCaseScanned(txCtx, postgres.MarkFairPlayCaseScannedParams{EventID: eventID, ScannedAt: now, FinishedScanned: finished})
	})
}

// fairPlayCasesOf runs the two rules over one event. keep holds the keys that must not be withdrawn although the pass found
// nothing for them: stand solves that cannot be judged now.
func (u *EventUseCase) fairPlayCasesOf(ctx context.Context, eventID uuid.UUID, now time.Time) ([]fairPlayCaseModel.Case, map[fairPlayCaseModel.Rule][]string, error) {
	rows, err := u.repo.ListFairPlayForeignFlagHits(ctx, eventID)
	if err != nil {
		return nil, nil, fmt.Errorf("foreign flag hits: %w", err)
	}
	hits := make([]fairPlayCaseModel.ForeignFlagHit, 0, len(rows))
	if len(rows) > 0 {
		spaces, spaceErr := u.flagSpaces(ctx, rows)
		if spaceErr != nil {
			return nil, nil, spaceErr
		}
		for _, r := range rows {
			space, known := spaces[flagSpaceKey{r.OwnerVersionID, int(r.OwnerVariantIndex), r.OwnerTaskID}]
			if !known {
				continue // not knowing what the flag is drawn from, the rule does not speak
			}
			hits = append(hits, fairPlayCaseModel.ForeignFlagHit{AttemptID: r.AttemptID, TeamID: r.TeamID, ChallengeID: r.ChallengeID, At: r.At,
				OwnerTeamID: r.OwnerTeamID, OwnerChallengeID: r.OwnerChallengeID, FlagSpace: space})
		}
	}
	found := fairPlayCaseModel.ForeignFlagCases(hits)
	keep := map[fairPlayCaseModel.Rule][]string{}
	if u.noWork == nil {
		return found, keep, nil
	}
	solves, unjudged, err := u.noWork.SolvesWithoutWork(ctx, eventID, now)
	if err != nil {
		return nil, nil, fmt.Errorf("solves without work: %w", err)
	}
	noWork := make([]fairPlayCaseModel.NoWork, 0, len(solves))
	for _, s := range solves {
		noWork = append(noWork, fairPlayCaseModel.NoWork(s))
	}
	for _, s := range unjudged {
		keep[fairPlayCaseModel.RuleNoWork] = append(keep[fairPlayCaseModel.RuleNoWork], fairPlayCaseModel.TeamTaskKey(s.TeamID, s.ChallengeID))
	}
	return append(found, fairPlayCaseModel.NoWorkCases(noWork)...), keep, nil
}

type flagSpaceKey struct {
	version uuid.UUID
	variant int
	task    uuid.UUID
}

// flagSpaces is the number of values the flag of each task is drawn from; nil is a random flag. A task whose check is not
// known is absent.
func (u *EventUseCase) flagSpaces(ctx context.Context, rows []postgres.ListFairPlayForeignFlagHitsRow) (map[flagSpaceKey]*big.Int, error) {
	seen := map[uuid.UUID]bool{}
	var versions []uuid.UUID
	for _, r := range rows {
		if !seen[r.OwnerVersionID] {
			seen[r.OwnerVersionID] = true
			versions = append(versions, r.OwnerVersionID)
		}
	}
	flags, err := flagFilterRepo.New(u.repo).VersionTaskFlags(ctx, versions)
	if err != nil {
		return nil, fmt.Errorf("task flags: %w", err)
	}
	out := map[flagSpaceKey]*big.Int{}
	for _, r := range rows {
		key := flagSpaceKey{r.OwnerVersionID, int(r.OwnerVariantIndex), r.OwnerTaskID}
		if _, done := out[key]; done {
			continue
		}
		variants := flags[r.OwnerVersionID]
		if key.variant < 0 || key.variant >= len(variants) {
			continue
		}
		check, ok := variants[key.variant][r.OwnerTaskID]
		if !ok {
			continue
		}
		if len(check.Values) == 0 {
			out[key] = nil
			continue
		}
		set, setErr := check.Set()
		if setErr != nil {
			continue
		}
		out[key] = set.Size()
	}
	return out, nil
}

// storeFairPlayCase opens the case or refreshes an open or withdrawn one (its teams and facts are rewritten whole). A key is
// opened once: a decided case is never reopened or touched.
func (u *EventUseCase) storeFairPlayCase(ctx context.Context, eventID uuid.UUID, c fairPlayCaseModel.Case, now time.Time) error {
	existing, err := u.repo.GetFairPlayCaseByKey(ctx, postgres.GetFairPlayCaseByKeyParams{EventID: eventID, Rule: string(c.Rule), CaseKey: c.Key})
	exists := true
	if err != nil {
		if !repositoryTools.IsObjectNotFoundError(err) && !errors.Is(err, pgx.ErrNoRows) {
			return fmt.Errorf("find the case: %w", err)
		}
		exists = false
	}
	caseID := existing.ID
	switch {
	case exists && existing.Status == string(fairPlayCaseModel.StatusDecided):
		return nil
	case exists:
		if err = u.repo.RefreshFairPlayCase(ctx, postgres.RefreshFairPlayCaseParams{ID: caseID, Level: string(c.Level), Now: now}); err != nil {
			return fmt.Errorf("refresh the case: %w", err)
		}
		if err = u.repo.DeleteFairPlayCaseFacts(ctx, caseID); err != nil {
			return err
		}
	default:
		if caseID, err = uuid.NewV7(); err != nil {
			return err
		}
		if err = u.repo.CreateFairPlayCase(ctx, postgres.CreateFairPlayCaseParams{ID: caseID, EventID: eventID, Rule: string(c.Rule), Level: string(c.Level), CaseKey: c.Key, Now: now}); err != nil {
			return fmt.Errorf("open a case: %w", err)
		}
	}
	for _, t := range c.Teams {
		if err = u.repo.AddFairPlayCaseTeam(ctx, postgres.AddFairPlayCaseTeamParams{CaseID: caseID, TeamID: t.TeamID, Role: string(t.Role)}); err != nil {
			return err
		}
	}
	for _, f := range c.Facts {
		payload, marshalErr := json.Marshal(f.Payload)
		if marshalErr != nil {
			return marshalErr
		}
		factID, idErr := uuid.NewV7()
		if idErr != nil {
			return idErr
		}
		if err = u.repo.CreateFairPlayCaseFact(ctx, postgres.CreateFairPlayCaseFactParams{ID: factID, CaseID: caseID, Kind: f.Kind, FactKey: f.Key,
			ChallengeID: uuid.NullUUID{UUID: f.ChallengeID, Valid: f.ChallengeID != uuid.Nil}, At: f.At, Payload: payload}); err != nil {
			return err
		}
	}
	return nil
}

// FairPlayCaseTeamView is a team of a case; the name is the public name of the team.
type FairPlayCaseTeamView struct {
	ID   uuid.UUID `json:"id"`
	Role string    `json:"role"`
	Name string    `json:"name"`
}

// FairPlayCaseView is a case in a list.
type FairPlayCaseView struct {
	ID     uuid.UUID
	Rule   string
	Level  string
	Status string
	// Sequence counts the cases of one key: a new fact after a decision opens the next one, PreviousID points at the one before.
	Sequence   int
	PreviousID *uuid.UUID
	OpenedAt   time.Time
	UpdatedAt  time.Time
	Outcome    *int
	DecidedAt  *time.Time
	Teams      []FairPlayCaseTeamView
	FactCount  int
	// The row of a table says these from the first fact of the case (the page read fills them): the task, when it happened,
	// what of the work is missing (no_work), the kind of the report and the person who opened the case by hand.
	ChallengeID   *uuid.UUID
	ChallengeName string
	HappenedAt    time.Time
	NoAccess      bool
	NoLab         bool
	ReportKind    string
	AuthorName    string
}

// FairPlayCaseEventView is a moment around the facts: a team of the case solved a task they name ("solved"), or the subject
// first opened it ("first_open").
type FairPlayCaseEventView struct {
	Kind        string
	TeamID      uuid.UUID
	ChallengeID uuid.UUID
	At          time.Time
}

// FairPlayCaseFactView is a fact of a case: a derived statement, never an address.
type FairPlayCaseFactView struct {
	Kind        string          `json:"kind"`
	ChallengeID *uuid.UUID      `json:"challenge_id"`
	At          time.Time       `json:"at"`
	Payload     json.RawMessage `json:"payload"`
	// Person is who sent the flag of another team, or who opened the case by hand.
	Person string `json:"-"`
}

// FairPlayCaseDetailView is the page of a case.
type FairPlayCaseDetailView struct {
	FairPlayCaseView
	Reason      string
	DecidedBy   *uuid.UUID
	TeamMessage string
	// TextsErased: the retention job erased the reason, the messages and the facts.
	TextsErased    bool
	TeamNotifiedAt *time.Time
	Facts          []FairPlayCaseFactView
	Events         []FairPlayCaseEventView
	// Decisions is the history: the first decision and every revision, oldest first.
	Decisions []FairPlayDecisionView
}

// FairPlayDecisionView is one decision of a case.
type FairPlayDecisionView struct {
	Kind      string     `json:"kind"`
	Outcome   int        `json:"outcome"`
	Reason    string     `json:"reason"`
	DecidedBy *uuid.UUID `json:"decided_by"`
	DecidedAt time.Time  `json:"decided_at"`
}

func nullableUUID(id uuid.NullUUID) *uuid.UUID {
	if !id.Valid {
		return nil
	}
	v := id.UUID
	return &v
}

// FairPlayCaseFilter narrows a list; a zero value means no filter.
type FairPlayCaseFilter struct {
	Status string
	Rule   string
	TeamID uuid.UUID
}

func timePtr(t pgtype.Timestamptz) *time.Time {
	if !t.Valid {
		return nil
	}
	v := t.Time
	return &v
}

func intPtr(v pgtype.Int2) *int {
	if !v.Valid {
		return nil
	}
	n := int(v.Int16)
	return &n
}

// ListFairPlayCases lists the cases of an event, the open and the stronger first.
// FairPlayTaskView is a task or a team of the event as the page of the jury names it: the id a case carries and the name.
type FairPlayTaskView struct {
	ID   uuid.UUID
	Name string
}

// FairPlayCaseTaskView is a task with the module it stands in, so a new record can be narrowed by module.
type FairPlayCaseTaskView struct {
	ID         uuid.UUID
	Name       string
	ModuleID   uuid.UUID
	ModuleName string
}

// FairPlayTasks names the tasks of the event, so the page of the jury needs no other part of the panel to show a case.
func (u *EventUseCase) FairPlayTasks(ctx context.Context, eventID uuid.UUID) ([]FairPlayCaseTaskView, error) {
	rows, err := u.repo.ListFairPlayTasks(ctx, eventID)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list the tasks for the fair play page").Err()
	}
	out := make([]FairPlayCaseTaskView, len(rows))
	for i, r := range rows {
		out[i] = FairPlayCaseTaskView{ID: r.ID, Name: r.Name, ModuleID: r.ModuleID, ModuleName: r.ModuleName}
	}
	return out, nil
}

// fairPlayRowLimit is the size of one page of fair play rows: what is asked for, up to the largest page.
func fairPlayRowLimit(limit int) int32 {
	if limit <= 0 || limit > MaxFairPlayCasePage {
		return MaxFairPlayCasePage
	}
	return int32(limit)
}

func (u *EventUseCase) ListFairPlayCases(ctx context.Context, eventID uuid.UUID, f FairPlayCaseFilter, limit int) ([]FairPlayCaseView, error) {
	rows, err := u.repo.ListFairPlayCases(ctx, postgres.ListFairPlayCasesParams{EventID: eventID, Status: f.Status, Rule: f.Rule, TeamID: f.TeamID, RowLimit: fairPlayRowLimit(limit)})
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list fair play cases").Err()
	}
	out := make([]FairPlayCaseView, 0, len(rows))
	for _, r := range rows {
		teams, tErr := decodeCaseTeams(r.Teams)
		if tErr != nil {
			return nil, model.ErrPlatform.WithError(tErr).WithMessage("Failed to read the teams of a case").Err()
		}
		out = append(out, FairPlayCaseView{ID: r.ID, Rule: r.Rule, Level: r.Level, Status: r.Status, Sequence: int(r.Sequence), PreviousID: nullableUUID(r.PreviousCaseID), OpenedAt: r.OpenedAt, UpdatedAt: r.UpdatedAt,
			Outcome: intPtr(r.Outcome), DecidedAt: timePtr(r.DecidedAt), Teams: teams, FactCount: int(r.FactCount)})
	}
	return out, nil
}

func decodeCaseTeams(raw []byte) ([]FairPlayCaseTeamView, error) {
	var teams []FairPlayCaseTeamView
	if err := json.Unmarshal(raw, &teams); err != nil {
		return nil, err
	}
	return teams, nil
}

// fairPlayCaseContext reads the moments around the facts and writes into the facts the names they need.
func (u *EventUseCase) fairPlayCaseContext(ctx context.Context, eventID, caseID uuid.UUID, facts []FairPlayCaseFactView) ([]FairPlayCaseEventView, error) {
	rows, err := u.repo.ListFairPlayCaseEvents(ctx, postgres.ListFairPlayCaseEventsParams{EventID: eventID, CaseID: caseID})
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to read what happened around a case").Err()
	}
	events := make([]FairPlayCaseEventView, 0, len(rows))
	for _, r := range rows {
		events = append(events, FairPlayCaseEventView{Kind: r.Kind, TeamID: r.TeamID, ChallengeID: r.ChallengeID, At: r.At})
	}
	people, err := u.repo.ListFairPlayCasePeople(ctx, postgres.ListFairPlayCasePeopleParams{EventID: eventID, CaseID: caseID})
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to read the people of a case").Err()
	}
	names := map[string]string{}
	for _, p := range people {
		names[p.Ref] = p.Name
	}
	for i := range facts {
		var about struct {
			AttemptID string `json:"attempt_id"`
			AuthorID  string `json:"author_id"`
		}
		if len(facts[i].Payload) > 0 {
			if err = json.Unmarshal(facts[i].Payload, &about); err != nil {
				return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to read a fact of a case").Err()
			}
		}
		if facts[i].Person = names[about.AttemptID]; about.AuthorID != "" {
			facts[i].Person = names[about.AuthorID]
		}
	}
	return events, nil
}

// FairPlayTeams are the teams a case can be written about.
func (u *EventUseCase) FairPlayTeams(ctx context.Context, eventID uuid.UUID) ([]FairPlayTaskView, error) {
	rows, err := u.repo.ListFairPlayTeams(ctx, eventID)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list the teams").Err()
	}
	out := make([]FairPlayTaskView, len(rows))
	for i, r := range rows {
		out[i] = FairPlayTaskView{ID: r.ID, Name: r.Name}
	}
	return out, nil
}

// OpenFairPlayCaseInput is a case a person writes down: a team of the event, the task it is about (optional) and what happened.
type OpenFairPlayCaseInput struct {
	TeamID      uuid.UUID
	ChallengeID uuid.UUID
	Note        string
}

// OpenFairPlayCase opens a case by hand. The team and the task must be of this event; nobody is told.
func (u *EventUseCase) OpenFairPlayCase(ctx context.Context, eventID uuid.UUID, in OpenFairPlayCaseInput, by uuid.UUID) (FairPlayCaseDetailView, error) {
	note := strings.TrimSpace(in.Note)
	if note == "" || utf8.RuneCountInString(note) > fairPlayCaseModel.MaxReasonLength {
		return FairPlayCaseDetailView{}, fairPlayCaseModel.ErrFairPlayReasonInvalid.Err()
	}
	if u.uow == nil {
		return FairPlayCaseDetailView{}, model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	now := time.Now().UTC()
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return FairPlayCaseDetailView{}, err
	}
	defer unit.Restore()
	tx := u.withTx(txRepo)
	if _, err = eventTeamRepo.New(txRepo).GetByID(txCtx, eventID, in.TeamID); err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return FairPlayCaseDetailView{}, fairPlayCaseModel.ErrFairPlayTargetInvalid.Err()
		}
		return FairPlayCaseDetailView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get team").Err()
	}
	if in.ChallengeID != uuid.Nil {
		if _, err = txRepo.GetEventChallengeForEvent(txCtx, postgres.GetEventChallengeForEventParams{ID: in.ChallengeID, EventID: eventID}); err != nil {
			if repositoryTools.IsObjectNotFoundError(err) || errors.Is(err, pgx.ErrNoRows) {
				return FairPlayCaseDetailView{}, fairPlayCaseModel.ErrFairPlayTargetInvalid.Err()
			}
			return FairPlayCaseDetailView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get the task").Err()
		}
	}
	key, err := uuid.NewV7()
	if err != nil {
		return FairPlayCaseDetailView{}, err
	}
	// The one fact of a case a person wrote down has the kind of a filed report; the rule of the case tells the two apart.
	c := fairPlayCaseModel.Case{Rule: fairPlayCaseModel.RuleManual, Level: fairPlayCaseModel.LevelCheck, Key: "manual:" + key.String(),
		Teams: []fairPlayCaseModel.CaseTeam{{TeamID: in.TeamID, Role: fairPlayCaseModel.RoleSubject}},
		Facts: []fairPlayCaseModel.Fact{{Key: "manual:" + key.String(), Kind: fairPlayCaseModel.FactReportFiled, ChallengeID: in.ChallengeID, At: now,
			Payload: map[string]any{"author_id": by.String(), "note": note}}}}
	if err = tx.storeFairPlayCase(txCtx, eventID, c, now); err != nil {
		return FairPlayCaseDetailView{}, err
	}
	opened, err := txRepo.GetFairPlayCaseByKey(txCtx, postgres.GetFairPlayCaseByKeyParams{EventID: eventID, Rule: string(c.Rule), CaseKey: c.Key})
	if err != nil {
		return FairPlayCaseDetailView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read the case").Err()
	}
	if err = tx.journalEntry(txCtx, eventJournalModel.Entry{EventID: eventID, ActorID: by, Action: eventJournalModel.ActionCaseOpened, ObjectType: eventJournalModel.ObjectCase, ObjectID: opened.ID,
		After: eventJournalModel.Facts{"rule": string(c.Rule), "team_id": in.TeamID.String()}}); err != nil {
		return FairPlayCaseDetailView{}, err
	}
	if err = unit.Save(); err != nil {
		return FairPlayCaseDetailView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to open the case").Err()
	}
	return u.GetFairPlayCase(ctx, eventID, opened.ID)
}

func (u *EventUseCase) GetFairPlayCase(ctx context.Context, eventID, caseID uuid.UUID) (FairPlayCaseDetailView, error) {
	r, err := u.repo.GetFairPlayCase(ctx, postgres.GetFairPlayCaseParams{ID: caseID, EventID: eventID})
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return FairPlayCaseDetailView{}, fairPlayCaseModel.ErrFairPlayCaseNotFound.Err()
		}
		return FairPlayCaseDetailView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get the fair play case").Err()
	}
	teams, err := decodeCaseTeams(r.Teams)
	if err != nil {
		return FairPlayCaseDetailView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read the teams of a case").Err()
	}
	var facts []FairPlayCaseFactView
	if err = json.Unmarshal(r.Facts, &facts); err != nil {
		return FairPlayCaseDetailView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read the facts of a case").Err()
	}
	events, err := u.fairPlayCaseContext(ctx, eventID, caseID, facts)
	if err != nil {
		return FairPlayCaseDetailView{}, err
	}
	var decisions []FairPlayDecisionView
	if err = json.Unmarshal(r.Decisions, &decisions); err != nil {
		return FairPlayCaseDetailView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read the decisions of a case").Err()
	}
	view := FairPlayCaseDetailView{
		FairPlayCaseView: FairPlayCaseView{ID: r.ID, Rule: r.Rule, Level: r.Level, Status: r.Status, Sequence: int(r.Sequence), PreviousID: nullableUUID(r.PreviousCaseID), OpenedAt: r.OpenedAt, UpdatedAt: r.UpdatedAt,
			Outcome: intPtr(r.Outcome), DecidedAt: timePtr(r.DecidedAt), Teams: teams, FactCount: len(facts)},
		Reason: r.OutcomeReason, TeamMessage: r.TeamMessage, TextsErased: r.TextsErasedAt.Valid, TeamNotifiedAt: timePtr(r.TeamNotifiedAt), Facts: facts, Events: events, Decisions: decisions,
	}
	if r.DecidedBy.Valid {
		by := r.DecidedBy.UUID
		view.DecidedBy = &by
	}
	return view, nil
}

// DecideFairPlayCaseInput is the decision of the jury. TeamID and ChallengeID name the solve an annulment removes.
type DecideFairPlayCaseInput struct {
	Outcome     fairPlayCaseModel.Outcome
	Reason      string
	TeamID      uuid.UUID
	ChallengeID uuid.UUID
	// UserID is the person an exclusion concerns (outcome 5); TeamID is their team.
	UserID uuid.UUID
}

// DecideFairPlayCase records the first decision of the jury, applies it (an annulment removes the solve) and writes it to the
// event journal, all in one transaction. A decided case is not decided again (ReviseFairPlayCase changes it); "nothing" leaves
// the team in silence, the other outcomes store the neutral text the team gets. Suspending and excluding are refused until the
// platform applies them.
func (u *EventUseCase) DecideFairPlayCase(ctx context.Context, eventID, caseID uuid.UUID, in DecideFairPlayCaseInput, by uuid.UUID) (FairPlayCaseDetailView, error) {
	return u.decideFairPlayCase(ctx, eventID, caseID, in, by, false)
}

// ReviseFairPlayCase puts a new decision over the old one of a decided case: the old one stays in the history, an annulled answer
// the old decision took away comes back, and the team gets a neutral message that the decision changed. The same key as
// deciding: the jury alone.
func (u *EventUseCase) ReviseFairPlayCase(ctx context.Context, eventID, caseID uuid.UUID, in DecideFairPlayCaseInput, by uuid.UUID) (FairPlayCaseDetailView, error) {
	return u.decideFairPlayCase(ctx, eventID, caseID, in, by, true)
}

// annulTargets are the tasks a decision may annul: the tasks the facts of the case are about (and the task whose flag was sent
// for a foreign flag); a case opened by a person may annul any task of its teams.
func annulTargets(current FairPlayCaseDetailView) (all bool, tasks map[uuid.UUID]bool) {
	if current.Rule == string(fairPlayCaseModel.RuleManual) || current.Rule == string(fairPlayCaseModel.RuleReport) {
		return true, nil
	}
	tasks = map[uuid.UUID]bool{}
	for _, f := range current.Facts {
		if f.ChallengeID != nil {
			tasks[*f.ChallengeID] = true
		}
		var payload struct {
			OwnerChallengeID uuid.UUID `json:"owner_challenge_id"`
		}
		if json.Unmarshal(f.Payload, &payload) == nil && payload.OwnerChallengeID != uuid.Nil {
			tasks[payload.OwnerChallengeID] = true
		}
	}
	return false, tasks
}

func (u *EventUseCase) decideFairPlayCase(ctx context.Context, eventID, caseID uuid.UUID, in DecideFairPlayCaseInput, by uuid.UUID, revise bool) (FairPlayCaseDetailView, error) {
	if !in.Outcome.Valid() || !in.Outcome.Available() {
		return FairPlayCaseDetailView{}, fairPlayCaseModel.ErrFairPlayOutcomeUnavailable.Err()
	}
	reason := strings.TrimSpace(in.Reason)
	if utf8.RuneCountInString(reason) > fairPlayCaseModel.MaxReasonLength || (in.Outcome != fairPlayCaseModel.OutcomeNothing && reason == "") || (revise && reason == "") {
		return FairPlayCaseDetailView{}, fairPlayCaseModel.ErrFairPlayReasonInvalid.Err()
	}
	current, err := u.GetFairPlayCase(ctx, eventID, caseID)
	if err != nil {
		return FairPlayCaseDetailView{}, err
	}
	if revise != (current.Status == string(fairPlayCaseModel.StatusDecided)) || (!revise && current.Status != string(fairPlayCaseModel.StatusOpen)) {
		return FairPlayCaseDetailView{}, fairPlayCaseModel.ErrFairPlayCaseDecided.Err()
	}
	message := ""
	switch in.Outcome {
	case fairPlayCaseModel.OutcomeWarning:
		message = usertext.FairPlayWarning
	case fairPlayCaseModel.OutcomeAnswerAnnulled:
		message = usertext.FairPlayAnswerAnnulled
		inCase := false
		for _, t := range current.Teams {
			inCase = inCase || t.ID == in.TeamID
		}
		anyTask, tasks := annulTargets(current)
		if in.TeamID == uuid.Nil || in.ChallengeID == uuid.Nil || !inCase || (!anyTask && !tasks[in.ChallengeID]) {
			return FairPlayCaseDetailView{}, fairPlayCaseModel.ErrFairPlayTargetInvalid.Err()
		}
	}
	switch in.Outcome {
	case fairPlayCaseModel.OutcomeTeamSuspended, fairPlayCaseModel.OutcomeTeamExcluded, fairPlayCaseModel.OutcomePersonExcluded:
		inCase := false
		for _, t := range current.Teams {
			inCase = inCase || t.ID == in.TeamID
		}
		if !inCase || (in.Outcome == fairPlayCaseModel.OutcomePersonExcluded && in.UserID == uuid.Nil) {
			return FairPlayCaseDetailView{}, fairPlayCaseModel.ErrFairPlayTargetInvalid.Err()
		}
		message = standingMessage(in.Outcome)
	}
	if revise {
		message = usertext.FairPlayRevised
	}
	if u.uow == nil {
		return FairPlayCaseDetailView{}, model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	now := time.Now().UTC()
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return FairPlayCaseDetailView{}, err
	}
	defer unit.Restore()
	tx := u.withTx(txRepo)
	caseTeams := make([]uuid.UUID, 0, len(current.Teams))
	for _, t := range current.Teams {
		caseTeams = append(caseTeams, t.ID)
	}
	// The teams of the case are locked, in one order, before anything counts the decisions in force: two decisions about one team
	// (a new one and a revision of another) go one after the other and each sees the other's result.
	sort.Slice(caseTeams, func(a, b int) bool { return caseTeams[a].String() < caseTeams[b].String() })
	for _, teamID := range caseTeams {
		if _, lockErr := txRepo.LockEventTeamForReport(txCtx, postgres.LockEventTeamForReportParams{TeamID: teamID, EventID: eventID}); lockErr != nil && !repositoryTools.IsObjectNotFoundError(lockErr) && !errors.Is(lockErr, pgx.ErrNoRows) {
			return FairPlayCaseDetailView{}, model.ErrPlatform.WithError(lockErr).WithMessage("Failed to lock the team of the case").Err()
		}
	}
	var previous *postgres.GetFairPlayDecisionTargetsRow
	restored := 0
	if revise {
		last, lastErr := txRepo.GetFairPlayDecisionTargets(txCtx, caseID)
		if lastErr != nil && !repositoryTools.IsObjectNotFoundError(lastErr) && !errors.Is(lastErr, pgx.ErrNoRows) {
			return FairPlayCaseDetailView{}, model.ErrPlatform.WithError(lastErr).WithMessage("Failed to read the earlier decision").Err()
		}
		if lastErr == nil {
			previous = &last
			if restored, err = tx.undoOutcome(txCtx, txRepo, eventID, caseID, last, reason, by, now); err != nil {
				return FairPlayCaseDetailView{}, err
			}
		}
	}
	decision := postgres.CreateFairPlayDecisionParams{CaseID: caseID, Kind: "decision", Outcome: int16(in.Outcome), Reason: reason,
		DecidedBy: uuid.NullUUID{UUID: by, Valid: by != uuid.Nil}, DecidedAt: now, TeamMessage: message, AnnulledAttempts: []uuid.UUID{},
		Restore: []byte("{}"), NotifyTeamIds: []uuid.UUID{}}
	if revise {
		decision.Kind = "revision"
	}
	if decision.ID, err = uuid.NewV7(); err != nil {
		return FairPlayCaseDetailView{}, err
	}
	if err = tx.applyOutcome(txCtx, txRepo, eventID, current, in, reason, by, now, &decision); err != nil {
		return FairPlayCaseDetailView{}, err
	}
	if previous != nil {
		decision.NotifyTeamIds = mergeIDs(decision.NotifyTeamIds, previous.NotifyTeamIds)
	}
	if revise {
		_, err = txRepo.ReviseFairPlayCase(txCtx, postgres.ReviseFairPlayCaseParams{ID: caseID, EventID: eventID, Outcome: pgtype.Int2{Int16: int16(in.Outcome), Valid: true},
			Reason: reason, DecidedBy: decision.DecidedBy, Now: pgtype.Timestamptz{Time: now, Valid: true}, TeamMessage: message})
	} else {
		_, err = txRepo.DecideFairPlayCase(txCtx, postgres.DecideFairPlayCaseParams{
			ID: caseID, EventID: eventID, Outcome: pgtype.Int2{Int16: int16(in.Outcome), Valid: true}, Reason: reason,
			DecidedBy: decision.DecidedBy, Now: pgtype.Timestamptz{Time: now, Valid: true}, TeamMessage: message})
	}
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) || errors.Is(err, pgx.ErrNoRows) {
			return FairPlayCaseDetailView{}, fairPlayCaseModel.ErrFairPlayCaseDecided.Err()
		}
		return FairPlayCaseDetailView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to record the decision").Err()
	}
	if err = txRepo.CreateFairPlayDecision(txCtx, decision); err != nil {
		return FairPlayCaseDetailView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to keep the decision").Err()
	}
	// The team is told once, in the transaction of the decision: the mark and the queueing go together. "Nothing" has no message.
	if message != "" && len(decision.NotifyTeamIds) > 0 && tx.signalPublishers != nil {
		var extra []uuid.UUID
		if decision.TargetUserID.Valid {
			extra = append(extra, decision.TargetUserID.UUID)
		}
		mark := func() (int64, error) {
			return txRepo.MarkFairPlayCaseNotified(txCtx, postgres.MarkFairPlayCaseNotifiedParams{ID: caseID, Now: pgtype.Timestamptz{Time: now, Valid: true}})
		}
		if err = tx.queueFairPlayNotice(txCtx, txRepo, eventID, signalModel.TypeParticipantFairPlayDecision, decision.NotifyTeamIds, extra, message, by, mark); err != nil {
			return FairPlayCaseDetailView{}, err
		}
	}
	entry := eventJournalModel.Entry{EventID: eventID, ActorID: by, Action: eventJournalModel.ActionCaseDecided, ObjectType: eventJournalModel.ObjectCase, ObjectID: caseID,
		Reason: reason, Before: eventJournalModel.Facts{"status": current.Status},
		After: eventJournalModel.Facts{"status": string(fairPlayCaseModel.StatusDecided), "outcome": int(in.Outcome), "rule": current.Rule}}
	if revise {
		entry.Action = eventJournalModel.ActionCaseRevised
		if current.Outcome != nil {
			entry.Before = eventJournalModel.Facts{"status": current.Status, "outcome": *current.Outcome}
		}
		entry.After["answers_restored"] = restored
	}
	if err = tx.journalEntry(txCtx, entry); err != nil {
		return FairPlayCaseDetailView{}, err
	}
	if err = unit.Save(); err != nil {
		return FairPlayCaseDetailView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to save the decision").Err()
	}
	return u.GetFairPlayCase(ctx, eventID, caseID)
}

// restoreSolveIn gives back the answers a decision annulled: the attempts return to their automatic verdict, the solve and its
// award are recalculated as when an organiser accepts an attempt. Inside a unit of work the caller owns.
func (u *EventUseCase) restoreSolveIn(txCtx context.Context, txRepo IRepository, eventID, teamID, challengeID uuid.UUID, attemptIDs []uuid.UUID, reason string, by uuid.UUID, now time.Time) error {
	if _, err := lockChallengeLabInTransaction(txCtx, txRepo, teamID, challengeID); err != nil {
		return err
	}
	attempts := challengeAttemptRepo.New(txRepo)
	teamChallengeID, err := attempts.LockTeamChallenge(txCtx, eventID, teamID, challengeID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to lock team challenge").Err()
	}
	for _, id := range attemptIDs {
		d, dErr := challengeAttemptModel.NewManualDecision(id, challengeAttemptModel.DecisionAutomatic, reason, by, now)
		if dErr != nil {
			return dErr
		}
		if err = attempts.RecordDecision(txCtx, d); err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to record challenge attempt decision").Err()
		}
	}
	effective, err := attempts.EffectiveSolvedAt(txCtx, teamChallengeID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to calculate challenge result").Err()
	}
	if _, _, err = attempts.RefreshSolvedProjectionValue(txCtx, teamChallengeID, effective); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to recalculate challenge result").Err()
	}
	if err = recordScoreboardRecalculation(txCtx, txRepo, eventID); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to record result change").Err()
	}
	if err = u.requestLabAccessSyncInTransaction(txCtx, txRepo, teamID, now); err != nil {
		return err
	}
	_, err = completeLabInTransaction(txCtx, txRepo, teamID, challengeID, now)
	return err
}

// standingMessage is the neutral text a team gets when the jury suspends or excludes it, or excludes one of its members.
func standingMessage(o fairPlayCaseModel.Outcome) string {
	switch o {
	case fairPlayCaseModel.OutcomeTeamSuspended:
		return usertext.FairPlayTeamSuspended
	case fairPlayCaseModel.OutcomeTeamExcluded:
		return usertext.FairPlayTeamExcluded
	case fairPlayCaseModel.OutcomePersonExcluded:
		return usertext.FairPlayPersonExcluded
	}
	return ""
}

// queueFairPlayNotice publishes one signal per person of the teams (and the people named in extra): each one gets one message, through
// the notifications of the event. It runs in the transaction of the change it announces. mark records that the team was told: it is
// called only when there is somebody to tell, and nothing is published when it changed nothing (the team was told before).
func (u *EventUseCase) queueFairPlayNotice(ctx context.Context, repo IRepository, eventID uuid.UUID, typ signalModel.Type, teamIDs, extra []uuid.UUID, message string, by uuid.UUID, mark func() (int64, error)) error {
	e, err := eventRepo.New(repo).GetByID(ctx, eventID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event for the message").Err()
	}
	recipients := map[uuid.UUID]uuid.UUID{} // user to team
	if len(teamIDs) > 0 {
		members, memberErr := participantRepo.New(repo).TeamMembers(ctx, eventID, teamIDs)
		if memberErr != nil {
			return model.ErrPlatform.WithError(memberErr).WithMessage("Failed to list the people to tell").Err()
		}
		for _, m := range members {
			recipients[m.UserID] = m.TeamID
		}
	}
	for _, id := range extra {
		if _, ok := recipients[id]; !ok {
			recipients[id] = uuid.Nil
		}
	}
	if len(recipients) == 0 {
		return nil
	}
	marked, err := mark()
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to mark the team as told").Err()
	}
	if marked == 0 {
		return nil
	}
	publisher := u.signalPublishers(repo)
	for userID, teamID := range recipients {
		payload := signalModel.FairPlayNoticePayload{ScopeEventID: eventID, ActorUserID: by, SubjectUserID: userID, TeamID: teamID, EventTag: e.Tag, EventName: e.Name, Message: message}
		if err = publisher.Publish(ctx, typ, &payload); err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to queue the message").Err()
		}
	}
	return nil
}
