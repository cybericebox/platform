package fairPlayCaseModel

import (
	"fmt"
	"math/big"
	"slices"
	"time"

	"github.com/gofrs/uuid"
)

// ForeignFlagHit is a submission equal to the flag of another team's task. FlagSpace is the number of values the owner's
// flag is drawn from (nil: a random flag).
type ForeignFlagHit struct {
	AttemptID        uuid.UUID
	TeamID           uuid.UUID
	ChallengeID      uuid.UUID
	At               time.Time
	OwnerTeamID      uuid.UUID
	OwnerChallengeID uuid.UUID
	FlagSpace        *big.Int
}

// ForeignFlagCases: a team sent the flag that belongs to another team. Only flags no one can guess count (see
// MinFlagSpaceBits): a short template is shared by chance. One case per team and task, every submission one fact.
func ForeignFlagCases(hits []ForeignFlagHit) []Case {
	byKey := map[string]*Case{}
	var order []string
	for _, h := range hits {
		if h.TeamID == h.OwnerTeamID || !FlagSpaceEnough(h.FlagSpace) {
			continue
		}
		key := TeamTaskKey(h.TeamID, h.ChallengeID)
		c, ok := byKey[key]
		if !ok {
			c = &Case{Rule: RuleForeignFlag, Level: LevelStrong, Key: key, Teams: []CaseTeam{{TeamID: h.TeamID, Role: RoleSubject}}}
			byKey[key] = c
			order = append(order, key)
		}
		if owner := (CaseTeam{TeamID: h.OwnerTeamID, Role: RoleRelated}); !slices.Contains(c.Teams, owner) {
			c.Teams = append(c.Teams, owner)
		}
		c.Facts = append(c.Facts, Fact{Key: "attempt:" + h.AttemptID.String(), Kind: FactForeignFlagSent, ChallengeID: h.ChallengeID, At: h.At, Payload: map[string]any{
			"attempt_id": h.AttemptID.String(), "owner_challenge_id": h.OwnerChallengeID.String(),
		}})
	}
	out := make([]Case, 0, len(order))
	for _, k := range order {
		out = append(out, *byKey[k])
	}
	return out
}

// TeamTaskKey is the key of a case of the engine: one per team and task.
func TeamTaskKey(teamID, challengeID uuid.UUID) string {
	return fmt.Sprintf("%s|%s", teamID, challengeID)
}

// NoWork is a solve without work on the task: never opened, no file and no hint (NoAccess), or a stand task without any
// contact with the stand (NoLab).
type NoWork struct {
	TeamID      uuid.UUID
	ChallengeID uuid.UUID
	SolvedAt    time.Time
	NoAccess    bool
	NoLab       bool
}

// NoWorkCases: a task solved without working on it. Worth a look, never a proof.
func NoWorkCases(solves []NoWork) []Case {
	out := make([]Case, 0, len(solves))
	for _, s := range solves {
		key := TeamTaskKey(s.TeamID, s.ChallengeID)
		out = append(out, Case{Rule: RuleNoWork, Level: LevelCheck, Key: key, Teams: []CaseTeam{{TeamID: s.TeamID, Role: RoleSubject}},
			Facts: []Fact{{Key: "solve:" + key, Kind: FactSolvedNoWork, ChallengeID: s.ChallengeID, At: s.SolvedAt, Payload: map[string]any{
				"no_access": s.NoAccess, "no_lab": s.NoLab,
			}}}})
	}
	return out
}
