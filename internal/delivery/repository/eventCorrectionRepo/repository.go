package eventCorrectionRepo

import (
	"context"
	"strconv"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/cybericebox/backend/internal/delivery/repository/postgres"
	repositoryTools "github.com/cybericebox/backend/internal/delivery/repository/tools"
	eventChallengeModel "github.com/cybericebox/backend/internal/model/eventChallenge"
)

type Queries interface {
	CreateQuestionCorrection(context.Context, postgres.CreateQuestionCorrectionParams) error
	GetQuestionCorrection(context.Context, postgres.GetQuestionCorrectionParams) (postgres.GetQuestionCorrectionRow, error)
	ListQuestionCorrections(context.Context, postgres.ListQuestionCorrectionsParams) ([]postgres.ListQuestionCorrectionsRow, error)
	ListStandingAnswerCorrections(context.Context, uuid.UUID) ([]postgres.ListStandingAnswerCorrectionsRow, error)
	GetStandingWithdrawal(context.Context, uuid.UUID) (postgres.GetStandingWithdrawalRow, error)
	ListWithdrawnQuestions(context.Context, uuid.UUID) ([]uuid.UUID, error)
	LockEventChallengeShared(context.Context, uuid.UUID) (uuid.UUID, error)
	GetEventChallengeForPreview(context.Context, postgres.GetEventChallengeForPreviewParams) (postgres.GetEventChallengeForPreviewRow, error)
	LockEventChallengeForCorrection(context.Context, postgres.LockEventChallengeForCorrectionParams) (postgres.LockEventChallengeForCorrectionRow, error)
	ListQuestionAttemptsToRejudge(context.Context, postgres.ListQuestionAttemptsToRejudgeParams) ([]postgres.ListQuestionAttemptsToRejudgeRow, error)
	GetQuestionExpectedValues(context.Context, uuid.UUID) (postgres.GetQuestionExpectedValuesRow, error)
	ListQuestionVariants(context.Context, uuid.UUID) ([]postgres.ListQuestionVariantsRow, error)
	SetCorrectionPreviewSnapshot(context.Context) error
	SetCorrectionPreviewTimeout(context.Context, string) error
	ListCorrectionStandingDecisions(context.Context, uuid.NullUUID) ([]postgres.ListCorrectionStandingDecisionsRow, error)
	CreateCorrectionHintRefund(context.Context, postgres.CreateCorrectionHintRefundParams) error
	ListHintUnlocksAfter(context.Context, postgres.ListHintUnlocksAfterParams) ([]postgres.ListHintUnlocksAfterRow, error)
	CreateCorrectionFrozenPoints(context.Context, postgres.CreateCorrectionFrozenPointsParams) error
	UpdateTeamChallengeSolveAward(context.Context, postgres.UpdateTeamChallengeSolveAwardParams) error
	ListQuestionOpeners(context.Context, uuid.UUID) ([]uuid.UUID, error)
	ListTeamsMemberUserIDs(context.Context, postgres.ListTeamsMemberUserIDsParams) ([]uuid.UUID, error)
}

type Repository struct{ q Queries }

func New(q Queries) *Repository { return &Repository{q: q} }

// Challenge is the question a correction is about, locked.
type Challenge struct {
	ID, EventExerciseID uuid.UUID
	Snapshot            []byte
}

// LockShared is what an answer or a hint takes first: it waits for a correction that is being made and does not wait for
// other answers. A question that does not exist is not an error here (the caller reports it where it reads it).
func (r *Repository) LockShared(ctx context.Context, eventChallengeID uuid.UUID) error {
	if _, err := r.q.LockEventChallengeShared(ctx, eventChallengeID); err != nil && !repositoryTools.IsObjectNotFoundError(err) {
		return err
	}
	return nil
}

// Read returns the question without a lock (the preview).
func (r *Repository) Read(ctx context.Context, eventID, eventChallengeID uuid.UUID) (Challenge, error) {
	row, err := r.q.GetEventChallengeForPreview(ctx, postgres.GetEventChallengeForPreviewParams{ID: eventChallengeID, EventID: eventID})
	if err != nil {
		return Challenge{}, err
	}
	return Challenge{ID: row.ID, EventExerciseID: row.EventExerciseID, Snapshot: row.Snapshot}, nil
}

// Lock locks the question for the length of the transaction: corrections of one question go one at a time.
func (r *Repository) Lock(ctx context.Context, eventID, eventChallengeID uuid.UUID) (Challenge, error) {
	row, err := r.q.LockEventChallengeForCorrection(ctx, postgres.LockEventChallengeForCorrectionParams{ID: eventChallengeID, EventID: eventID})
	if err != nil {
		return Challenge{}, err
	}
	return Challenge{ID: row.ID, EventExerciseID: row.EventExerciseID, Snapshot: row.Snapshot}, nil
}

func (r *Repository) Create(ctx context.Context, c eventChallengeModel.Correction) error {
	params := postgres.CreateQuestionCorrectionParams{ID: c.ID, EventID: c.EventID, EventChallengeID: c.EventChallengeID, Kind: int16(c.Kind), Reason: c.Reason, CreatedBy: c.CreatedBy, CreatedAt: c.CreatedAt}
	if c.Kind == eventChallengeModel.CorrectionAnswerAdded {
		params.Answer = pgtype.Text{String: c.Answer, Valid: true}
	}
	if c.Kind == eventChallengeModel.CorrectionWithdrawn {
		params.WithdrawMode = pgtype.Int2{Int16: int16(c.Mode), Valid: true}
	}
	if c.Kind == eventChallengeModel.CorrectionUndone {
		params.UndoesID = uuid.NullUUID{UUID: c.UndoesID, Valid: true}
	}
	return r.q.CreateQuestionCorrection(ctx, params)
}

func (r *Repository) Get(ctx context.Context, eventID, id uuid.UUID) (eventChallengeModel.Correction, error) {
	row, err := r.q.GetQuestionCorrection(ctx, postgres.GetQuestionCorrectionParams{ID: id, EventID: eventID})
	if err != nil {
		return eventChallengeModel.Correction{}, err
	}
	c := eventChallengeModel.Correction{ID: row.ID, EventID: row.EventID, EventChallengeID: row.EventChallengeID, Kind: eventChallengeModel.CorrectionKind(row.Kind), Answer: row.Answer.String,
		Reason: row.Reason, CreatedBy: row.CreatedBy, CreatedAt: row.CreatedAt, Standing: row.Kind != int16(eventChallengeModel.CorrectionUndone) && !row.Undone}
	if row.WithdrawMode.Valid {
		c.Mode = eventChallengeModel.WithdrawMode(row.WithdrawMode.Int16)
	}
	if row.UndoesID.Valid {
		c.UndoesID = row.UndoesID.UUID
	}
	return c, nil
}

// List is the log of an event, newest first; challengeID narrows it to one question.
func (r *Repository) List(ctx context.Context, eventID uuid.UUID, challengeID *uuid.UUID) ([]eventChallengeModel.Correction, error) {
	params := postgres.ListQuestionCorrectionsParams{EventID: eventID}
	if challengeID != nil {
		params.EventChallengeID = uuid.NullUUID{UUID: *challengeID, Valid: true}
	}
	rows, err := r.q.ListQuestionCorrections(ctx, params)
	if err != nil {
		return nil, err
	}
	out := make([]eventChallengeModel.Correction, 0, len(rows))
	for _, row := range rows {
		c := eventChallengeModel.Correction{ID: row.ID, EventID: eventID, EventChallengeID: row.EventChallengeID, Kind: eventChallengeModel.CorrectionKind(row.Kind), Answer: row.Answer.String,
			Reason: row.Reason, CreatedBy: row.CreatedBy, CreatedAt: row.CreatedAt, Standing: row.Standing}
		if row.WithdrawMode.Valid {
			c.Mode = eventChallengeModel.WithdrawMode(row.WithdrawMode.Int16)
		}
		if row.UndoesID.Valid {
			c.UndoesID = row.UndoesID.UUID
		}
		out = append(out, c)
	}
	return out, nil
}

// StandingAnswers are the values accepted too for a question, with the correction that accepted each.
type StandingAnswer struct {
	CorrectionID uuid.UUID
	Value        string
	By           uuid.UUID
}

func (r *Repository) StandingAnswers(ctx context.Context, eventChallengeID uuid.UUID) ([]StandingAnswer, error) {
	rows, err := r.q.ListStandingAnswerCorrections(ctx, eventChallengeID)
	if err != nil {
		return nil, err
	}
	out := make([]StandingAnswer, 0, len(rows))
	for _, row := range rows {
		out = append(out, StandingAnswer{CorrectionID: row.ID, Value: row.Answer, By: row.CreatedBy})
	}
	return out, nil
}

// Withdrawal is the standing withdrawal of a question.
type Withdrawal struct {
	CorrectionID uuid.UUID
	Mode         eventChallengeModel.WithdrawMode
	By           uuid.UUID
	At           time.Time
}

// StandingWithdrawal returns the withdrawal of a question that stands, or false when there is none.
func (r *Repository) StandingWithdrawal(ctx context.Context, eventChallengeID uuid.UUID) (Withdrawal, bool, error) {
	row, err := r.q.GetStandingWithdrawal(ctx, eventChallengeID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return Withdrawal{}, false, nil
		}
		return Withdrawal{}, false, err
	}
	return Withdrawal{CorrectionID: row.ID, Mode: eventChallengeModel.WithdrawMode(row.WithdrawMode.Int16), By: row.CreatedBy, At: row.CreatedAt}, true, nil
}

// Withdrawn are the questions of an event that stand withdrawn.
func (r *Repository) Withdrawn(ctx context.Context, eventID uuid.UUID) (map[uuid.UUID]bool, error) {
	ids, err := r.q.ListWithdrawnQuestions(ctx, eventID)
	if err != nil {
		return nil, err
	}
	out := make(map[uuid.UUID]bool, len(ids))
	for _, id := range ids {
		out[id] = true
	}
	return out, nil
}

// Attempt is an answer to judge again.
type Attempt struct {
	ID, TeamID, TeamChallengeID uuid.UUID
	Answer                      string
	ReceivedAt                  time.Time
	// Variant is the variant the team answered (set by AttemptsToRejudge).
	Variant int32
}

// Variant is one variant of a question as the teams hold it.
type Variant struct {
	Index               int32
	Snapshot, AnswerKey []byte
	Teams               int64
}

// Variants lists the variants of a question the teams hold, by index.
func (r *Repository) Variants(ctx context.Context, eventChallengeID uuid.UUID) ([]Variant, error) {
	rows, err := r.q.ListQuestionVariants(ctx, eventChallengeID)
	if err != nil {
		return nil, err
	}
	out := make([]Variant, 0, len(rows))
	for _, row := range rows {
		out = append(out, Variant{Index: row.VariantIndex, Snapshot: row.Snapshot, AnswerKey: row.AnswerKey, Teams: row.Teams})
	}
	return out, nil
}

// AttemptsToRejudge lists the answers of a question that may be the value (the comparison under the options of the
// question is made by the caller).
func (r *Repository) AttemptsToRejudge(ctx context.Context, eventChallengeID uuid.UUID, value string) ([]Attempt, error) {
	rows, err := r.q.ListQuestionAttemptsToRejudge(ctx, postgres.ListQuestionAttemptsToRejudgeParams{EventChallengeID: eventChallengeID, Value: value})
	if err != nil {
		return nil, err
	}
	out := make([]Attempt, 0, len(rows))
	for _, row := range rows {
		out = append(out, Attempt{ID: row.ID, TeamID: row.EventTeamID, TeamChallengeID: row.TeamChallengeID, Answer: row.Answer, ReceivedAt: row.ReceivedAt, Variant: row.VariantIndex})
	}
	return out, nil
}

// ExpectedValues counts the different expected values the teams hold for the question and returns one of them.
func (r *Repository) ExpectedValues(ctx context.Context, eventChallengeID uuid.UUID) (int64, string, error) {
	row, err := r.q.GetQuestionExpectedValues(ctx, eventChallengeID)
	return row.Different, row.One, err
}

// ReadSnapshot makes the transaction a consistent read of one moment, with a time limit: the preview of a correction.
func (r *Repository) ReadSnapshot(ctx context.Context, limit time.Duration) error {
	if err := r.q.SetCorrectionPreviewSnapshot(ctx); err != nil {
		return err
	}
	return r.q.SetCorrectionPreviewTimeout(ctx, strconv.FormatInt(limit.Milliseconds(), 10))
}

// DecisionsOf lists the answers whose latest verdict is one the correction gave.
func (r *Repository) DecisionsOf(ctx context.Context, correctionID uuid.UUID) ([]Attempt, error) {
	rows, err := r.q.ListCorrectionStandingDecisions(ctx, uuid.NullUUID{UUID: correctionID, Valid: true})
	if err != nil {
		return nil, err
	}
	out := make([]Attempt, 0, len(rows))
	for _, row := range rows {
		out = append(out, Attempt{ID: row.ChallengeAttemptID, TeamChallengeID: row.TeamChallengeID, TeamID: row.EventTeamID})
	}
	return out, nil
}

func (r *Repository) RefundHint(ctx context.Context, correctionID, teamChallengeID, hintID uuid.UUID) error {
	return r.q.CreateCorrectionHintRefund(ctx, postgres.CreateCorrectionHintRefundParams{CorrectionID: correctionID, TeamChallengeID: teamChallengeID, HintID: hintID})
}

// Unlock is a hint a team bought.
type Unlock struct {
	HintID     uuid.UUID
	UnlockedAt time.Time
	Cost       int32
}

func (r *Repository) UnlocksAfter(ctx context.Context, teamChallengeID uuid.UUID, after time.Time) ([]Unlock, error) {
	rows, err := r.q.ListHintUnlocksAfter(ctx, postgres.ListHintUnlocksAfterParams{TeamChallengeID: teamChallengeID, After: after})
	if err != nil {
		return nil, err
	}
	out := make([]Unlock, 0, len(rows))
	for _, row := range rows {
		out = append(out, Unlock{HintID: row.HintID, UnlockedAt: row.UnlockedAt, Cost: row.Cost})
	}
	return out, nil
}

// FreezePoints keeps what every solver of the question holds now, for the question being withdrawn.
func (r *Repository) FreezePoints(ctx context.Context, correctionID, eventID, eventChallengeID uuid.UUID) error {
	return r.q.CreateCorrectionFrozenPoints(ctx, postgres.CreateCorrectionFrozenPointsParams{CorrectionID: correctionID, EventID: eventID, EventChallengeID: eventChallengeID})
}

func (r *Repository) SetSolveAward(ctx context.Context, teamChallengeID uuid.UUID, points int32) error {
	return r.q.UpdateTeamChallengeSolveAward(ctx, postgres.UpdateTeamChallengeSolveAwardParams{TeamChallengeID: teamChallengeID, AwardedPoints: pgtype.Int4{Int32: points, Valid: true}})
}

// Members are the approved people of the given teams.
func (r *Repository) Members(ctx context.Context, eventID uuid.UUID, teamIDs []uuid.UUID) ([]uuid.UUID, error) {
	if len(teamIDs) == 0 {
		return nil, nil
	}
	return r.q.ListTeamsMemberUserIDs(ctx, postgres.ListTeamsMemberUserIDsParams{EventID: eventID, TeamIds: teamIDs})
}

// Openers are the teams that opened the question.
func (r *Repository) Openers(ctx context.Context, eventChallengeID uuid.UUID) ([]uuid.UUID, error) {
	return r.q.ListQuestionOpeners(ctx, eventChallengeID)
}
