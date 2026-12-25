package eventAnalyticsRepo

import (
	"context"
	"sort"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
)

// RunPulseQueries are the statements of the run pulse of the organisers' "Now" page; Queries embeds it.
type RunPulseQueries interface {
	ListRunPulseTeams(context.Context, postgres.ListRunPulseTeamsParams) ([]postgres.ListRunPulseTeamsRow, error)
	GetRunPulseSolves(context.Context, postgres.GetRunPulseSolvesParams) (postgres.GetRunPulseSolvesRow, error)
	ListRunPulseSameWrongAnswers(context.Context, postgres.ListRunPulseSameWrongAnswersParams) ([]postgres.ListRunPulseSameWrongAnswersRow, error)
	ListRunPulseUnopened(context.Context, postgres.ListRunPulseUnopenedParams) ([]postgres.ListRunPulseUnopenedRow, error)
	ListRunPulseFailedStands(context.Context, postgres.ListRunPulseFailedStandsParams) ([]postgres.ListRunPulseFailedStandsRow, error)
	ListEventFormWaitingChecks(context.Context, uuid.UUID) ([]postgres.ListEventFormWaitingChecksRow, error)
}

type (
	// PulseTeam is a counted team with its last signs of life. The times are nil when there was none.
	PulseTeam struct {
		TeamID         uuid.UUID
		TeamName       string
		LastSolveAt    *time.Time
		LastActivityAt *time.Time
		// WrongAttempts are the wrong answers since the last solve (since the start without a solve).
		WrongAttempts int64
		// CountingSince is the latest opening of a part that runs for the team (the start of the event for a task
		// without a part); nil when nothing is open for it. HasUnsolved: an open task the team has not solved.
		CountingSince *time.Time
		HasUnsolved   bool
	}

	PulseSolves struct {
		Solves      int64
		LastSolveAt *time.Time
	}

	PulseWrongAnswer struct {
		ChallengeID   uuid.UUID
		ChallengeName string
		Answer        string
		Teams         int64
		Attempts      int64
	}

	PulseUnopened struct {
		ChallengeID      uuid.UUID
		Name             string
		OpenedForMinutes int64
	}

	PulseFailedStand struct {
		TeamID        uuid.UUID
		TeamName      string
		ChallengeID   uuid.UUID
		ChallengeName string
		Reason        string
		FailedAt      *time.Time
	}
)

func epochToNil(at time.Time) *time.Time {
	if at.IsZero() || at.Unix() == 0 {
		return nil
	}
	return &at
}

// PulseTeams lists the counted teams with their last activity, as of asOf.
func (r *Repository) PulseTeams(ctx context.Context, eventID uuid.UUID, asOf time.Time) ([]PulseTeam, error) {
	rows, err := r.q.ListRunPulseTeams(ctx, postgres.ListRunPulseTeamsParams{EventID: eventID, AsOf: asOf})
	if err != nil {
		return nil, err
	}
	out := make([]PulseTeam, 0, len(rows))
	for _, row := range rows {
		out = append(out, PulseTeam{
			TeamID: row.TeamID, TeamName: row.TeamName, LastSolveAt: epochToNil(row.LastSolveAt),
			LastActivityAt: epochToNil(row.LastActivityAt), WrongAttempts: row.WrongAttempts, CountingSince: epochToNil(row.CountingSince), HasUnsolved: row.HasUnsolved,
		})
	}
	return out, nil
}

// PulseSolves counts the solves of the counted teams.
func (r *Repository) PulseSolves(ctx context.Context, eventID uuid.UUID, asOf time.Time) (PulseSolves, error) {
	row, err := r.q.GetRunPulseSolves(ctx, postgres.GetRunPulseSolvesParams{EventID: eventID, AsOf: asOf})
	if err != nil {
		return PulseSolves{}, err
	}
	return PulseSolves{Solves: row.Solves, LastSolveAt: epochToNil(row.LastSolveAt)}, nil
}

// PulseSameWrongAnswers lists the wrong answers given by at least minTeams counted teams to one task.
func (r *Repository) PulseSameWrongAnswers(ctx context.Context, eventID uuid.UUID, asOf time.Time, minTeams int64, limit int32) ([]PulseWrongAnswer, error) {
	rows, err := r.q.ListRunPulseSameWrongAnswers(ctx, postgres.ListRunPulseSameWrongAnswersParams{EventID: eventID, AsOf: asOf, MinTeams: minTeams, RowLimit: limit})
	if err != nil {
		return nil, err
	}
	out := make([]PulseWrongAnswer, 0, len(rows))
	for _, row := range rows {
		out = append(out, PulseWrongAnswer{ChallengeID: row.ChallengeID, ChallengeName: row.ChallengeName, Answer: row.Answer, Teams: row.Teams, Attempts: row.Attempts})
	}
	return out, nil
}

// PulseUnopened lists the published tasks open for at least minMinutes that no counted team has touched.
func (r *Repository) PulseUnopened(ctx context.Context, eventID uuid.UUID, asOf time.Time, minMinutes int32) ([]PulseUnopened, error) {
	rows, err := r.q.ListRunPulseUnopened(ctx, postgres.ListRunPulseUnopenedParams{EventID: eventID, AsOf: asOf, MinMinutes: minMinutes})
	if err != nil {
		return nil, err
	}
	out := make([]PulseUnopened, 0, len(rows))
	for _, row := range rows {
		out = append(out, PulseUnopened{ChallengeID: row.ChallengeID, Name: row.Name, OpenedForMinutes: row.OpenedForMinutes})
	}
	return out, nil
}

// PulseFailedStands lists the failed machines of the counted teams.
func (r *Repository) PulseFailedStands(ctx context.Context, eventID uuid.UUID, asOf time.Time) ([]PulseFailedStand, error) {
	rows, err := r.q.ListRunPulseFailedStands(ctx, postgres.ListRunPulseFailedStandsParams{EventID: eventID, AsOf: asOf})
	if err != nil {
		return nil, err
	}
	out := make([]PulseFailedStand, 0, len(rows))
	for _, row := range rows {
		out = append(out, PulseFailedStand{TeamID: row.TeamID, TeamName: row.TeamName, ChallengeID: row.ChallengeID, ChallengeName: row.ChallengeName, Reason: row.FailureReason, FailedAt: epochToNil(row.FailedAt)})
	}
	return out, nil
}

// PulseWaitingForm is one form with answers that wait for an organiser: how many (a team counts once) and since when the oldest does.
type PulseWaitingForm struct {
	FormID uuid.UUID
	Title  string
	Count  int
	Since  time.Time
}

// PulseWaitingChecks lists the forms of the event with answers that wait for an organiser: the most waiting first, then the one
// that has waited longest.
func (r *Repository) PulseWaitingChecks(ctx context.Context, eventID uuid.UUID) ([]PulseWaitingForm, error) {
	rows, err := r.q.ListEventFormWaitingChecks(ctx, eventID)
	if err != nil {
		return nil, err
	}
	out := make([]PulseWaitingForm, 0, len(rows))
	for _, row := range rows {
		out = append(out, PulseWaitingForm{FormID: row.FormID, Title: row.Title, Count: int(row.Waiting), Since: row.OldestSince})
	}
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].Count != out[j].Count {
			return out[i].Count > out[j].Count
		}
		if !out[i].Since.Equal(out[j].Since) {
			return out[i].Since.Before(out[j].Since)
		}
		return out[i].FormID.String() < out[j].FormID.String()
	})
	return out, nil
}
