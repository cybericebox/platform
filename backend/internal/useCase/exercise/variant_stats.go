package exercise

import (
	"context"
	"slices"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/exerciseRepo"
	"github.com/cybericebox/platform/backend/internal/model"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
)

// GetVariantStats returns the grow-only issue and solve counters of the exercise's variants, per version: only
// versions issued at least once, newest first; every variant of such a version in order and every subtask of it. The
// rule of the module statistics holds for every variant: the teams of events the person may not see are counted only
// when they are statisticsMinTeams together, and figures are told from that many counted teams. Counters of a variant
// id the version does not have are dropped.
func (u *ExerciseUseCase) GetVariantStats(ctx context.Context, exerciseID uuid.UUID) ([]VersionVariantStats, error) {
	versions, err := u.exercises.ListVersions(ctx, exerciseID)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list exercise versions").Err()
	}
	var userID uuid.UUID
	if claims, ok := rbac.CurrentUserSessionFromContext(ctx); ok {
		userID = claims.UserID
	}
	results, err := u.eventScopes(ctx, userID, rights.EventStatsView)
	if err != nil {
		return nil, err
	}
	marks, err := u.exercises.VariantMarks(ctx, exerciseID, exerciseRepo.StatisticsScope{AllEvents: results.All, Events: results.Events})
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list variant statistics").Err()
	}
	teamsBy := variantTeams(marks)

	out := make([]VersionVariantStats, 0)
	for _, version := range versions {
		stats := VersionVariantStats{VersionID: version.ID, Status: string(version.Status), CreatedAt: version.CreatedAt,
			PublishedAt: version.PublishedAt, Variants: make([]VariantStats, 0, len(version.Variants))}
		issued := false
		for i, variant := range version.Variants {
			teams := teamsBy[variantKey{version.ID, variant.ID}]
			issued = issued || len(teams) > 0
			stats.Variants = append(stats.Variants, countVariant(variant, i+1, teams))
		}
		if issued {
			out = append(out, stats)
		}
	}
	slices.SortStableFunc(out, func(a, b VersionVariantStats) int {
		return statsTime(b).Compare(statsTime(a))
	})
	return out, nil
}

type variantKey struct{ version, variant uuid.UUID }

// variantTeam is what one team did with one variant.
type variantTeam struct {
	visible, issued bool
	solved          map[uuid.UUID]bool
}

func variantTeams(marks []exerciseRepo.VariantMark) map[variantKey]map[uuid.UUID]*variantTeam {
	out := map[variantKey]map[uuid.UUID]*variantTeam{}
	for _, mark := range marks {
		key := variantKey{mark.VersionID, mark.VariantID}
		if out[key] == nil {
			out[key] = map[uuid.UUID]*variantTeam{}
		}
		team := out[key][mark.TeamID]
		if team == nil {
			team = &variantTeam{visible: mark.Visible, solved: map[uuid.UUID]bool{}}
			out[key][mark.TeamID] = team
		}
		if mark.TaskID == uuid.Nil {
			team.issued = true
		} else {
			team.solved[mark.TaskID] = true
		}
	}
	return out
}

// countVariant tells the figures of one variant. «Solved» = the team solved every subtask of it; a variant without
// subtasks is never solved.
func countVariant(variant exerciseModel.Variant, number int, teams map[uuid.UUID]*variantTeam) VariantStats {
	foreign := 0
	for _, team := range teams {
		if !team.visible {
			foreign++
		}
	}
	counted := make([]*variantTeam, 0, len(teams))
	for _, team := range teams {
		if team.visible || foreign >= statisticsMinTeams {
			counted = append(counted, team)
		}
	}
	out := VariantStats{VariantID: variant.ID, Number: number, Shown: len(counted) >= statisticsMinTeams,
		Tasks: make([]TaskSolves, 0, len(variant.Tasks))}
	for _, task := range variant.Tasks {
		out.Tasks = append(out.Tasks, TaskSolves{TaskID: task.ID, Name: task.Name})
	}
	if !out.Shown {
		return out
	}
	for _, team := range counted {
		if team.issued {
			out.Issued++
		}
		all := len(variant.Tasks) > 0
		for i, task := range variant.Tasks {
			if team.solved[task.ID] {
				out.Tasks[i].Solved++
			} else {
				all = false
			}
		}
		if all {
			out.Solved++
		}
	}
	return out
}

// statsTime orders versions: published ones by their publication, the others by creation.
func statsTime(v VersionVariantStats) time.Time {
	if v.PublishedAt != nil {
		return *v.PublishedAt
	}
	return v.CreatedAt
}
