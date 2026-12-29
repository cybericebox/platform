package eventAnalyticsRepo

import (
	"context"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	eventAnalyticsModel "github.com/cybericebox/platform/backend/internal/model/eventAnalytics"
)

// IntegrityQueries are the statements of "Integrity" (§6.6); Queries
// embeds it.
type IntegrityQueries interface {
	ListEventIntegritySolves(context.Context, uuid.UUID) ([]postgres.ListEventIntegritySolvesRow, error)
	ListEventIntegrityCrossFlags(context.Context, uuid.UUID) ([]postgres.ListEventIntegrityCrossFlagsRow, error)
	GetEventIntegrityCollectorStart(context.Context, uuid.UUID) (time.Time, error)
}

// noMoment maps the epoch sentinel of the SQL («never happened») to nil.
func noMoment(t time.Time) *time.Time {
	if t.IsZero() || t.Unix() <= 0 {
		return nil
	}
	return &t
}

// IntegrityFacts reads what the integrity detectors work on: every solve of the
// teams visible in the results (not hidden, not the moderators team) with its
// access evidence, and the submissions of another team's flag.
func (r *Repository) IntegrityFacts(ctx context.Context, eventID uuid.UUID) (eventAnalyticsModel.IntegrityFacts, error) {
	solves, err := r.q.ListEventIntegritySolves(ctx, eventID)
	if err != nil {
		return eventAnalyticsModel.IntegrityFacts{}, err
	}
	crossFlags, err := r.q.ListEventIntegrityCrossFlags(ctx, eventID)
	if err != nil {
		return eventAnalyticsModel.IntegrityFacts{}, err
	}
	start, err := r.q.GetEventIntegrityCollectorStart(ctx, eventID)
	if err != nil {
		return eventAnalyticsModel.IntegrityFacts{}, err
	}
	facts := eventAnalyticsModel.IntegrityFacts{
		Solves:         make([]eventAnalyticsModel.IntegritySolve, 0, len(solves)),
		CollectorStart: noMoment(start),
		CrossFlags:     make([]eventAnalyticsModel.IntegrityCrossSubmission, 0, len(crossFlags)),
	}
	for _, x := range crossFlags {
		facts.CrossFlags = append(facts.CrossFlags, eventAnalyticsModel.IntegrityCrossSubmission{
			TeamChallengeID: x.TeamChallengeID, TeamID: x.TeamID, TeamName: x.TeamName,
			ChallengeID: x.ChallengeID, ChallengeName: x.ChallengeName, ExerciseID: x.ExerciseID, TaskID: x.TaskID,
			Level: x.Level, At: x.At, OwnerTeam: eventAnalyticsModel.IntegrityTeam{ID: x.OwnerTeamID, Name: x.OwnerTeamName},
			OwnerChallenge: x.OwnerChallengeID, OwnerName: x.OwnerChallengeName,
		})
	}
	for _, s := range solves {
		facts.Solves = append(facts.Solves, eventAnalyticsModel.IntegritySolve{
			TeamChallengeID: s.TeamChallengeID, TeamID: s.TeamID, TeamName: s.TeamName,
			ChallengeID: s.ChallengeID, ChallengeName: s.ChallengeName, ExerciseID: s.ExerciseID, TaskID: s.TaskID, Level: s.Level,
			SolvedAt: s.SolvedAt, HasLab: s.HasLab, VPNAccess: s.VpnAccess, ProxyAccess: s.ProxyAccess,
			FirstOpen: noMoment(s.FirstOpenAt), FirstFile: noMoment(s.FirstDownloadAt),
			FirstHint: noMoment(s.FirstHintAt),
		})
	}
	return facts, nil
}
