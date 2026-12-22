package event

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/rs/zerolog/log"

	"github.com/cybericebox/backend/internal/delivery/repository/eventTeamRepo"
	"github.com/cybericebox/backend/internal/delivery/repository/flagFilterRepo"
	"github.com/cybericebox/backend/internal/delivery/repository/postgres"
	repositoryTools "github.com/cybericebox/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/backend/internal/model"
	eventJournalModel "github.com/cybericebox/backend/internal/model/eventJournal"
	fairPlayCaseModel "github.com/cybericebox/backend/internal/model/fairPlayCase"
	"github.com/cybericebox/backend/internal/model/usertext"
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
// events whose attempts changed. The two rules read only matches: the per-team flag hits and the wrong values two or three teams
// sent, so the memory of a pass is those rows, not the attempts of the event. An event that fails is logged and skipped; the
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
	found, err := u.fairPlayCasesOf(ctx, eventID)
	if err != nil {
		return err
	}
	return u.inUnit(ctx, func(txCtx context.Context, tx *EventUseCase) error {
		for _, c := range found {
			if err := tx.storeFairPlayCase(txCtx, eventID, c, now); err != nil {
				return err
			}
		}
		return tx.repo.MarkFairPlayCaseScanned(txCtx, postgres.MarkFairPlayCaseScannedParams{EventID: eventID, ScannedAt: now, FinishedScanned: finished})
	})
}

// fairPlayCasesOf runs the two rules over one event.
func (u *EventUseCase) fairPlayCasesOf(ctx context.Context, eventID uuid.UUID) ([]fairPlayCaseModel.Case, error) {
	rows, err := u.repo.ListFairPlayForeignFlagHits(ctx, eventID)
	if err != nil {
		return nil, fmt.Errorf("foreign flag hits: %w", err)
	}
	hits := make([]fairPlayCaseModel.ForeignFlagHit, 0, len(rows))
	if len(rows) > 0 {
		spaces, spaceErr := u.flagSpaces(ctx, rows)
		if spaceErr != nil {
			return nil, spaceErr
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
	wrongRows, err := u.repo.ListFairPlaySharedWrongAnswers(ctx, eventID)
	if err != nil {
		return nil, fmt.Errorf("shared wrong answers: %w", err)
	}
	wrong := make([]fairPlayCaseModel.SharedWrong, 0, len(wrongRows))
	for _, r := range wrongRows {
		wrong = append(wrong, fairPlayCaseModel.SharedWrong{TeamID: r.TeamID, ChallengeID: r.ChallengeID, Value: r.Value, FirstAt: r.FirstAt})
	}
	return append(fairPlayCaseModel.ForeignFlagCases(hits), fairPlayCaseModel.RareWrongCases(wrong)...), nil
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

// storeFairPlayCase opens the case or refreshes an open one (its teams and facts are rewritten whole); a decided case is not
// touched.
func (u *EventUseCase) storeFairPlayCase(ctx context.Context, eventID uuid.UUID, c fairPlayCaseModel.Case, now time.Time) error {
	id, err := uuid.NewV7()
	if err != nil {
		return err
	}
	row, err := u.repo.UpsertFairPlayCase(ctx, postgres.UpsertFairPlayCaseParams{ID: id, EventID: eventID, Rule: string(c.Rule), Level: string(c.Level), CaseKey: c.Key, Now: now})
	if err != nil {
		return fmt.Errorf("open a case: %w", err)
	}
	if row.Status != string(fairPlayCaseModel.StatusOpen) {
		return nil
	}
	if err = u.repo.DeleteFairPlayCaseFacts(ctx, row.ID); err != nil {
		return err
	}
	for _, t := range c.Teams {
		if err = u.repo.AddFairPlayCaseTeam(ctx, postgres.AddFairPlayCaseTeamParams{CaseID: row.ID, TeamID: t.TeamID, Role: string(t.Role)}); err != nil {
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
		if err = u.repo.CreateFairPlayCaseFact(ctx, postgres.CreateFairPlayCaseFactParams{ID: factID, CaseID: row.ID, Kind: f.Kind,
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
	ID        uuid.UUID
	Rule      string
	Level     string
	Status    string
	OpenedAt  time.Time
	UpdatedAt time.Time
	Outcome   *int
	DecidedAt *time.Time
	Teams     []FairPlayCaseTeamView
	FactCount int
}

// FairPlayCaseFactView is a fact of a case: a derived statement, never an address.
type FairPlayCaseFactView struct {
	Kind        string          `json:"kind"`
	ChallengeID *uuid.UUID      `json:"challenge_id"`
	At          time.Time       `json:"at"`
	Payload     json.RawMessage `json:"payload"`
}

// FairPlayCaseDetailView is the page of a case.
type FairPlayCaseDetailView struct {
	FairPlayCaseView
	Reason         string
	DecidedBy      *uuid.UUID
	TeamMessage    string
	TeamNotifiedAt *time.Time
	Facts          []FairPlayCaseFactView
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
func (u *EventUseCase) ListFairPlayCases(ctx context.Context, eventID uuid.UUID, f FairPlayCaseFilter, limit int) ([]FairPlayCaseView, error) {
	if limit <= 0 || limit > MaxFairPlayCasePage {
		limit = MaxFairPlayCasePage
	}
	rows, err := u.repo.ListFairPlayCases(ctx, postgres.ListFairPlayCasesParams{EventID: eventID, Status: f.Status, Rule: f.Rule, TeamID: f.TeamID, RowLimit: int32(limit)})
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list fair play cases").Err()
	}
	out := make([]FairPlayCaseView, 0, len(rows))
	for _, r := range rows {
		teams, tErr := decodeCaseTeams(r.Teams)
		if tErr != nil {
			return nil, model.ErrPlatform.WithError(tErr).WithMessage("Failed to read the teams of a case").Err()
		}
		out = append(out, FairPlayCaseView{ID: r.ID, Rule: r.Rule, Level: r.Level, Status: r.Status, OpenedAt: r.OpenedAt, UpdatedAt: r.UpdatedAt,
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

// GetFairPlayCase is the page of a case.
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
	view := FairPlayCaseDetailView{
		FairPlayCaseView: FairPlayCaseView{ID: r.ID, Rule: r.Rule, Level: r.Level, Status: r.Status, OpenedAt: r.OpenedAt, UpdatedAt: r.UpdatedAt,
			Outcome: intPtr(r.Outcome), DecidedAt: timePtr(r.DecidedAt), Teams: teams, FactCount: len(facts)},
		Reason: r.OutcomeReason, TeamMessage: r.TeamMessage, TeamNotifiedAt: timePtr(r.TeamNotifiedAt), Facts: facts,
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
}

// DecideFairPlayCase records the decision of the jury, applies it (an annulment removes the solve) and writes it to the event
// journal, all in one transaction. A decided case is not decided again; "nothing" leaves the team in silence, the other outcomes
// store the neutral text the team gets. Suspending and excluding are refused until the platform applies them.
func (u *EventUseCase) DecideFairPlayCase(ctx context.Context, eventID, caseID uuid.UUID, in DecideFairPlayCaseInput, by uuid.UUID) (FairPlayCaseDetailView, error) {
	if !in.Outcome.Valid() || !in.Outcome.Available() {
		return FairPlayCaseDetailView{}, fairPlayCaseModel.ErrFairPlayOutcomeUnavailable.Err()
	}
	reason := strings.TrimSpace(in.Reason)
	if utf8.RuneCountInString(reason) > fairPlayCaseModel.MaxReasonLength || (in.Outcome != fairPlayCaseModel.OutcomeNothing && reason == "") {
		return FairPlayCaseDetailView{}, fairPlayCaseModel.ErrFairPlayReasonInvalid.Err()
	}
	current, err := u.GetFairPlayCase(ctx, eventID, caseID)
	if err != nil {
		return FairPlayCaseDetailView{}, err
	}
	if current.Status != string(fairPlayCaseModel.StatusOpen) {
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
		if in.TeamID == uuid.Nil || in.ChallengeID == uuid.Nil || !inCase {
			return FairPlayCaseDetailView{}, fairPlayCaseModel.ErrFairPlayTargetInvalid.Err()
		}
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
	if in.Outcome == fairPlayCaseModel.OutcomeAnswerAnnulled {
		if _, err = tx.annulSolveIn(txCtx, txRepo, eventID, in.TeamID, in.ChallengeID, reason, by, now); err != nil {
			return FairPlayCaseDetailView{}, err
		}
	}
	if _, err = txRepo.DecideFairPlayCase(txCtx, postgres.DecideFairPlayCaseParams{
		ID: caseID, EventID: eventID, Outcome: pgtype.Int2{Int16: int16(in.Outcome), Valid: true}, Reason: reason,
		DecidedBy: uuid.NullUUID{UUID: by, Valid: by != uuid.Nil}, Now: pgtype.Timestamptz{Time: now, Valid: true}, TeamMessage: message,
	}); err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return FairPlayCaseDetailView{}, fairPlayCaseModel.ErrFairPlayCaseDecided.Err()
		}
		return FairPlayCaseDetailView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to record the decision").Err()
	}
	if err = tx.journalEntry(txCtx, eventJournalModel.Entry{EventID: eventID, ActorID: by, Action: eventJournalModel.ActionCaseDecided,
		ObjectType: eventJournalModel.ObjectCase, ObjectID: caseID, Reason: reason,
		Before: eventJournalModel.Facts{"status": string(fairPlayCaseModel.StatusOpen)},
		After:  eventJournalModel.Facts{"status": string(fairPlayCaseModel.StatusDecided), "outcome": int(in.Outcome), "rule": current.Rule}}); err != nil {
		return FairPlayCaseDetailView{}, err
	}
	if err = unit.Save(); err != nil {
		return FairPlayCaseDetailView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to save the decision").Err()
	}
	return u.GetFairPlayCase(ctx, eventID, caseID)
}

// FairPlayTimelineRow is one task of the two teams side by side: when each solved it and how many wrong answers it sent.
type FairPlayTimelineRow struct {
	ChallengeID   uuid.UUID  `json:"challenge_id"`
	ChallengeName string     `json:"challenge_name"`
	SolvedA       *time.Time `json:"solved_a"`
	SolvedB       *time.Time `json:"solved_b"`
	WrongA        int        `json:"wrong_a"`
	WrongB        int        `json:"wrong_b"`
	// DifferenceSeconds is B minus A when both solved the task, else null.
	DifferenceSeconds *int64 `json:"difference_seconds"`
}

// FairPlayTimeline puts two teams of the event side by side, task by task. Computed when the page opens, nothing is kept: it
// is for the page of a case and for any two teams a person chose.
func (u *EventUseCase) FairPlayTimeline(ctx context.Context, eventID, teamA, teamB uuid.UUID) ([]FairPlayTimelineRow, error) {
	for _, id := range []uuid.UUID{teamA, teamB} {
		if _, err := eventTeamRepo.New(u.repo).GetByID(ctx, eventID, id); err != nil {
			if repositoryTools.IsObjectNotFoundError(err) {
				return nil, fairPlayCaseModel.ErrFairPlayCaseNotFound.Err()
			}
			return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to get team").Err()
		}
	}
	rows, err := u.repo.ListFairPlayTimeline(ctx, postgres.ListFairPlayTimelineParams{EventID: eventID, TeamIds: []uuid.UUID{teamA, teamB}})
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to read the timeline").Err()
	}
	byChallenge := map[uuid.UUID]*FairPlayTimelineRow{}
	var order []uuid.UUID
	for _, r := range rows {
		row, ok := byChallenge[r.ChallengeID]
		if !ok {
			row = &FairPlayTimelineRow{ChallengeID: r.ChallengeID, ChallengeName: r.ChallengeName}
			byChallenge[r.ChallengeID] = row
			order = append(order, r.ChallengeID)
		}
		at := r.SolvedAt
		if r.TeamID == teamA {
			row.SolvedA, row.WrongA = &at, int(r.WrongAttempts)
		} else {
			row.SolvedB, row.WrongB = &at, int(r.WrongAttempts)
		}
	}
	out := make([]FairPlayTimelineRow, 0, len(order))
	for _, id := range order {
		row := byChallenge[id]
		if row.SolvedA != nil && row.SolvedB != nil {
			d := int64(row.SolvedB.Sub(*row.SolvedA) / time.Second)
			row.DifferenceSeconds = &d
		}
		out = append(out, *row)
	}
	return out, nil
}
