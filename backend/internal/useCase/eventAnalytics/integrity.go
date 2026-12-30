package eventAnalytics

import (
	"context"
	"fmt"
	"slices"
	"sync"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/model"
	eventAnalyticsModel "github.com/cybericebox/platform/backend/internal/model/eventAnalytics"
	labTraffic "github.com/cybericebox/platform/backend/internal/model/labTraffic"
)

// IntegrityStore is the statement port of "Integrity".
type IntegrityStore interface {
	IntegrityFacts(ctx context.Context, eventID uuid.UUID) (eventAnalyticsModel.IntegrityFacts, error)
}

// LabTraffic answers «did the team touch the task's lab before X»
// (docs/LAB-TRAFFIC-ACCOUNTING.md).
type LabTraffic interface {
	Ask(ctx context.Context, q labTraffic.Question) (labTraffic.Answer, error)
}

const (
	// maxLabAsks bounds the lab questions of one report; the rest stay
	// without a verdict.
	maxLabAsks    = 500
	labAskWorkers = 8
)

// IntegrityFilter narrows the list of flagged solves. An empty
// value means no filter; several values of one are alternatives.
type IntegrityFilter struct {
	// Signals keeps the solves with any of them.
	Signals      []eventAnalyticsModel.IntegrityKind
	TeamIDs      []uuid.UUID
	ChallengeIDs []uuid.UUID
}

type (
	// IntegrityView is the "Integrity" report (§6.6): the flagged solves
	// to review. It is sensitive (other teams' names), so callers gate it
	// with LevelSensitive.
	IntegrityView struct {
		Items []eventAnalyticsModel.FlaggedSolve
		// Total counts the items matching the filter, before the response cap.
		Total int
		// Counts: flagged solves per signal kind among those matching the
		// filter apart from the signal, so chips show what a click yields.
		Counts map[eventAnalyticsModel.IntegrityKind]int
		Period PeriodView
	}

	// IntegrityFlag marks a solve for the attempts journal: no evidence,
	// no other team's data.
	IntegrityFlag struct {
		TeamChallengeID uuid.UUID
		TeamID          uuid.UUID
		ChallengeID     uuid.UUID
		Signals         []eventAnalyticsModel.IntegrityKind
		// CrossFlagTimes: the submissions of another team's flag, so the
		// journal marks those very attempts.
		CrossFlagTimes []time.Time
	}
)

// integrityReport is the cached part: the flagged solves of a period.
type integrityReport struct {
	flagged []eventAnalyticsModel.FlaggedSolve
	period  PeriodView
}

func (u *EventAnalyticsUseCase) integrityReport(ctx context.Context, eventID uuid.UUID, from, to *time.Time) (integrityReport, error) {
	e, err := u.event(ctx, eventID)
	if err != nil {
		return integrityReport{}, err
	}
	period, err := eventAnalyticsModel.NewPeriod(from, to, e.Lifecycle.StartAt, e.Lifecycle.EffectiveFinishAt(), u.now())
	if err != nil {
		return integrityReport{}, err
	}
	key := fmt.Sprintf("integrity:%s:%d:%d", eventID, period.From.Unix(), period.To.Unix())
	return cachedReportOf(ctx, u.cache, key, func(ctx context.Context) (integrityReport, error) {
		facts, err := u.store.IntegrityFacts(ctx, eventID)
		if err != nil {
			return integrityReport{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read event integrity facts").Err()
		}
		askLabs(ctx, u.labTraffic, eventID, &facts, maxLabAsks)
		return integrityReport{
			flagged: eventAnalyticsModel.DetectIntegrity(facts, period.From, period.To, u.now()),
			period:  PeriodView{From: period.From, To: period.To},
		}, nil
	})
}

// askLabs puts the lab-traffic verdict on the solves of lab tasks, at most
// limit of them. A failed or missing answer leaves the solve without a
// verdict: no data is never a signal.
func askLabs(ctx context.Context, traffic LabTraffic, eventID uuid.UUID, facts *eventAnalyticsModel.IntegrityFacts, limit int) {
	if traffic == nil {
		return
	}
	var wanted []int
	for i, s := range facts.Solves {
		if s.HasLab && len(wanted) < limit {
			wanted = append(wanted, i)
		}
	}
	jobs := make(chan int)
	var wg sync.WaitGroup
	for w := 0; w < min(labAskWorkers, len(wanted)); w++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for i := range jobs {
				s := &facts.Solves[i]
				answer, err := traffic.Ask(ctx, labTraffic.Question{
					EventID: eventID, TeamID: s.TeamID, EventChallengeID: s.ChallengeID, Before: s.SolvedAt,
					Surfaces: labSurfaces(s.VPNAccess, s.ProxyAccess),
				})
				if err != nil {
					continue
				}
				switch answer.Verdict {
				case labTraffic.Touched:
					s.Lab = eventAnalyticsModel.LabTouched
				case labTraffic.Untouched:
					s.Lab, s.LabAttempted = eventAnalyticsModel.LabUntouched, answer.Attempted
				}
			}
		}()
	}
	for _, i := range wanted {
		jobs <- i
	}
	close(jobs)
	wg.Wait()
}

// GetEventAnalyticsIntegrity lists the flagged solves of the period (nil
// bounds: the event's own window), most signals first, narrowed by filter.
func (u *EventAnalyticsUseCase) GetEventAnalyticsIntegrity(ctx context.Context, eventID uuid.UUID, from, to *time.Time, filter IntegrityFilter) (IntegrityView, error) {
	report, err := u.integrityReport(ctx, eventID, from, to)
	if err != nil {
		return IntegrityView{}, err
	}
	view := IntegrityView{
		Items:  []eventAnalyticsModel.FlaggedSolve{},
		Counts: map[eventAnalyticsModel.IntegrityKind]int{},
		Period: report.period,
	}
	for _, f := range report.flagged {
		if !filter.matchesExceptSignal(f) {
			continue
		}
		for _, s := range f.Signals {
			view.Counts[s.Kind]++
		}
		if len(filter.Signals) > 0 && !slices.ContainsFunc(filter.Signals, func(k eventAnalyticsModel.IntegrityKind) bool { return hasSignal(f, k) }) {
			continue
		}
		view.Total++
		if len(view.Items) >= eventAnalyticsModel.MaxIntegrityItems {
			continue
		}
		view.Items = append(view.Items, f)
	}
	return view, nil
}

func (f IntegrityFilter) matchesExceptSignal(s eventAnalyticsModel.FlaggedSolve) bool {
	switch {
	case len(f.TeamIDs) > 0 && !slices.Contains(f.TeamIDs, s.Team.ID),
		len(f.ChallengeIDs) > 0 && !slices.Contains(f.ChallengeIDs, s.ChallengeID):
		return false
	}
	return true
}

func hasSignal(s eventAnalyticsModel.FlaggedSolve, kind eventAnalyticsModel.IntegrityKind) bool {
	for _, x := range s.Signals {
		if x.Kind == kind {
			return true
		}
	}
	return false
}

// GetEventAnalyticsIntegrityFlags lists the flagged solves of the
// whole event for the attempts journal. Sensitive, like the report.
func (u *EventAnalyticsUseCase) GetEventAnalyticsIntegrityFlags(ctx context.Context, eventID uuid.UUID) ([]IntegrityFlag, error) {
	report, err := u.integrityReport(ctx, eventID, nil, nil)
	if err != nil {
		return nil, err
	}
	flags := make([]IntegrityFlag, 0, len(report.flagged))
	for _, f := range report.flagged {
		flag := IntegrityFlag{TeamChallengeID: f.TeamChallengeID, TeamID: f.Team.ID, ChallengeID: f.ChallengeID}
		for _, s := range f.Signals {
			flag.Signals = append(flag.Signals, s.Kind)
			if s.Kind == eventAnalyticsModel.IntegrityCrossFlag {
				flag.CrossFlagTimes = s.Times
			}
		}
		flags = append(flags, flag)
	}
	return flags, nil
}

// labSurfaces lists the access paths of a task whose contact counts: the VPN
// unless the text offers only a proxy link, plus the proxy when it is offered.
func labSurfaces(vpn, proxy bool) []labTraffic.Surface {
	var out []labTraffic.Surface
	if vpn || !proxy {
		out = append(out, labTraffic.SurfaceVPN)
	}
	if proxy {
		out = append(out, labTraffic.SurfaceProxy)
	}
	return out
}
