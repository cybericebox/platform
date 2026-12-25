package eventAnalytics

import (
	"context"
	"sort"
	"strings"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventAnalyticsRepo"
	"github.com/cybericebox/platform/backend/internal/model"
	eventStandModel "github.com/cybericebox/platform/backend/internal/model/eventStand"
)

// The run pulse is what the organisers' "Now" page reads while an event runs: one read instead of five. It is computed
// once per event and handed to every organiser (the report cache, 10 s).
const (
	// pulseQuietMinutes is one rule for "no actions" and "stuck": a team is quiet after that long without a sign of
	// life, and stuck after that long without a solve.
	pulseQuietMinutes = 30
	// pulseManyWrongAttempts: a team that keeps trying without a solve is stuck although it is active.
	pulseManyWrongAttempts = 10
	// pulseSameAnswerTeams is how many teams must give the same wrong answer to one task to be listed.
	pulseSameAnswerTeams = 3
	pulseSameAnswerRows  = 5
	pulseStuckRows       = 10
	pulseFailedStandRows = 20
)

// Failed stand reason codes (a closed list; the texts are the frontend's).
const (
	PulseReasonImageUnavailable    = "image_unavailable"
	PulseReasonStatusUnavailable   = "status_unavailable"
	PulseReasonTopologyUnavailable = "topology_unavailable"
	PulseReasonBootstrapFailed     = "bootstrap_failed"
	PulseReasonDeployFailed        = "deploy_failed"
	PulseReasonLabFailed           = "lab_failed"
)

// RunPulseStore is the run pulse part of Store.
type RunPulseStore interface {
	PulseTeams(ctx context.Context, eventID uuid.UUID, asOf time.Time) ([]eventAnalyticsRepo.PulseTeam, error)
	PulseSolves(ctx context.Context, eventID uuid.UUID, asOf time.Time) (eventAnalyticsRepo.PulseSolves, error)
	PulseSameWrongAnswers(ctx context.Context, eventID uuid.UUID, asOf time.Time, minTeams int64, limit int32) ([]eventAnalyticsRepo.PulseWrongAnswer, error)
	PulseUnopened(ctx context.Context, eventID uuid.UUID, asOf time.Time, minMinutes int32) ([]eventAnalyticsRepo.PulseUnopened, error)
	PulseFailedStands(ctx context.Context, eventID uuid.UUID, asOf time.Time) ([]eventAnalyticsRepo.PulseFailedStand, error)
	PulseWaitingChecks(ctx context.Context, eventID uuid.UUID) ([]eventAnalyticsRepo.PulseWaitingForm, error)
}

type (
	RunPulseTeams struct {
		// Active are the counted teams with a sign of life in the last 30 minutes; Total all counted teams.
		Active, Total int
	}

	RunPulseFailedStand struct {
		TeamID        uuid.UUID
		TeamName      string
		ChallengeID   uuid.UUID
		ChallengeName string
		ReasonCode    string
		// Device is what failed when the reason names it (the image of an unavailable image); empty otherwise.
		Device string
	}

	RunPulseWrongAnswer struct {
		ChallengeID uuid.UUID
		Name        string
		Answer      string
		Teams       int64
		Attempts    int64
	}

	RunPulseStuck struct {
		TeamID              uuid.UUID
		Name                string
		WrongAttempts       int64
		MinutesWithoutSolve int64
		LastActivityAt      *time.Time
	}

	RunPulseUnopened struct {
		ChallengeID      uuid.UUID
		Name             string
		OpenedForMinutes int64
	}

	// RunPulseWaitingForm is a form with answers that wait for an organiser (a team counts once) and since when the oldest does.
	RunPulseWaitingForm struct {
		FormID uuid.UUID
		Title  string
		Count  int
		Since  time.Time
	}

	// RunPulseWaitingChecks are the answers to the forms of the event that wait for an organiser (a team counts once), since
	// when the oldest does (nil when none waits) and the forms they wait in: the most waiting first, then the longest waiting.
	RunPulseWaitingChecks struct {
		Count       int
		OldestSince *time.Time
		Forms       []RunPulseWaitingForm
	}

	// RunPulseView is the whole pulse. SameWrongAnswers holds answer texts: the caller drops it without the right.
	RunPulseView struct {
		AsOf              time.Time
		Teams             RunPulseTeams
		Solves            int64
		LastSolveAt       *time.Time
		FailedStands      []RunPulseFailedStand
		FailedStandsTotal int
		SameWrongAnswers  []RunPulseWrongAnswer
		Stuck             []RunPulseStuck
		StuckTotal        int
		Unopened          []RunPulseUnopened
		WaitingChecks     RunPulseWaitingChecks
	}
)

// GetRunPulse reads the pulse of the event (shared, at most 10 seconds old).
func (u *EventAnalyticsUseCase) GetRunPulse(ctx context.Context, eventID uuid.UUID) (RunPulseView, error) {
	return cachedReportOf(ctx, u.cache, "run-pulse:"+eventID.String(), func(ctx context.Context) (RunPulseView, error) {
		return u.loadRunPulse(ctx, eventID, u.now())
	})
}

func (u *EventAnalyticsUseCase) loadRunPulse(ctx context.Context, eventID uuid.UUID, asOf time.Time) (RunPulseView, error) {
	store, ok := u.store.(RunPulseStore)
	if !ok {
		return RunPulseView{}, model.ErrPlatform.WithMessage("The run pulse is not available").Err()
	}
	fail := func(err error, what string) (RunPulseView, error) {
		return RunPulseView{}, model.ErrPlatform.WithError(err).WithMessage(what).Err()
	}
	teams, err := store.PulseTeams(ctx, eventID, asOf)
	if err != nil {
		return fail(err, "Failed to read the run pulse teams")
	}
	solves, err := store.PulseSolves(ctx, eventID, asOf)
	if err != nil {
		return fail(err, "Failed to read the run pulse solves")
	}
	wrong, err := store.PulseSameWrongAnswers(ctx, eventID, asOf, pulseSameAnswerTeams, pulseSameAnswerRows)
	if err != nil {
		return fail(err, "Failed to read the run pulse wrong answers")
	}
	unopened, err := store.PulseUnopened(ctx, eventID, asOf, pulseQuietMinutes)
	if err != nil {
		return fail(err, "Failed to read the run pulse unopened tasks")
	}
	stands, err := store.PulseFailedStands(ctx, eventID, asOf)
	if err != nil {
		return fail(err, "Failed to read the run pulse stands")
	}
	waitingForms, err := store.PulseWaitingChecks(ctx, eventID)
	if err != nil {
		return fail(err, "Failed to read the answers that wait for a check")
	}
	waiting := RunPulseWaitingChecks{Forms: make([]RunPulseWaitingForm, 0, len(waitingForms))}
	for _, form := range waitingForms {
		waiting.Count += form.Count
		if waiting.OldestSince == nil || form.Since.Before(*waiting.OldestSince) {
			since := form.Since
			waiting.OldestSince = &since
		}
		waiting.Forms = append(waiting.Forms, RunPulseWaitingForm{FormID: form.FormID, Title: form.Title, Count: form.Count, Since: form.Since})
	}

	view := RunPulseView{
		AsOf: asOf, Teams: RunPulseTeams{Total: len(teams)}, Solves: solves.Solves, LastSolveAt: solves.LastSolveAt,
		FailedStands: []RunPulseFailedStand{}, SameWrongAnswers: []RunPulseWrongAnswer{}, Stuck: []RunPulseStuck{}, Unopened: []RunPulseUnopened{},
		WaitingChecks: waiting,
	}
	quiet := time.Duration(pulseQuietMinutes) * time.Minute
	var stuck []RunPulseStuck
	for _, team := range teams {
		if team.LastActivityAt != nil && asOf.Sub(*team.LastActivityAt) < quiet {
			view.Teams.Active++
		}
		// A team with nothing left to solve, a team outside every running part and the break between parts are never
		// stuck. The count starts at the later of the last solve and the opening of the part that runs for the team.
		if !team.HasUnsolved {
			continue
		}
		base := team.CountingSince
		if team.LastSolveAt != nil && (base == nil || team.LastSolveAt.After(*base)) {
			base = team.LastSolveAt
		}
		if base == nil || asOf.Before(*base) {
			continue
		}
		sinceSolve := asOf.Sub(*base)
		sinceSign := sinceSolve
		if team.LastActivityAt != nil && team.LastActivityAt.After(*base) {
			sinceSign = asOf.Sub(*team.LastActivityAt)
		}
		if sinceSolve >= quiet && (sinceSign >= quiet || team.WrongAttempts >= pulseManyWrongAttempts) {
			stuck = append(stuck, RunPulseStuck{TeamID: team.TeamID, Name: team.TeamName, WrongAttempts: team.WrongAttempts, MinutesWithoutSolve: int64(sinceSolve / time.Minute), LastActivityAt: team.LastActivityAt})
		}
	}
	sort.SliceStable(stuck, func(i, j int) bool {
		if stuck[i].MinutesWithoutSolve != stuck[j].MinutesWithoutSolve {
			return stuck[i].MinutesWithoutSolve > stuck[j].MinutesWithoutSolve
		}
		if stuck[i].WrongAttempts != stuck[j].WrongAttempts {
			return stuck[i].WrongAttempts > stuck[j].WrongAttempts
		}
		return stuck[i].Name < stuck[j].Name
	})
	view.StuckTotal = len(stuck)
	if len(stuck) > pulseStuckRows {
		stuck = stuck[:pulseStuckRows]
	}
	if stuck != nil {
		view.Stuck = stuck
	}

	view.FailedStandsTotal = len(stands)
	for i, stand := range stands {
		if i >= pulseFailedStandRows {
			break
		}
		code, device := pulseReason(stand.Reason)
		view.FailedStands = append(view.FailedStands, RunPulseFailedStand{TeamID: stand.TeamID, TeamName: stand.TeamName, ChallengeID: stand.ChallengeID, ChallengeName: stand.ChallengeName, ReasonCode: code, Device: device})
	}
	for _, row := range wrong {
		view.SameWrongAnswers = append(view.SameWrongAnswers, RunPulseWrongAnswer{ChallengeID: row.ChallengeID, Name: row.ChallengeName, Answer: row.Answer, Teams: row.Teams, Attempts: row.Attempts})
	}
	for _, row := range unopened {
		view.Unopened = append(view.Unopened, RunPulseUnopened{ChallengeID: row.ChallengeID, Name: row.Name, OpenedForMinutes: row.OpenedForMinutes})
	}
	return view, nil
}

// pulseReason turns the stored free text of a failed lab into a code of the closed list (the prefixes are the ones the
// stand engine writes) and the device it names, if any.
func pulseReason(reason string) (code, device string) {
	switch {
	case strings.HasPrefix(reason, eventStandModel.ReasonImageUnavailable):
		return PulseReasonImageUnavailable, strings.TrimSpace(strings.TrimPrefix(strings.TrimPrefix(reason, eventStandModel.ReasonImageUnavailable), ":"))
	case strings.HasPrefix(reason, eventStandModel.ReasonStatusUnavailable):
		return PulseReasonStatusUnavailable, ""
	case strings.HasPrefix(reason, eventStandModel.ReasonTopologyUnavailable):
		return PulseReasonTopologyUnavailable, ""
	case strings.HasPrefix(reason, eventStandModel.ReasonBootstrapFailed):
		return PulseReasonBootstrapFailed, ""
	case strings.HasPrefix(reason, eventStandModel.ReasonDeployFailed):
		return PulseReasonDeployFailed, ""
	default:
		return PulseReasonLabFailed, ""
	}
}
