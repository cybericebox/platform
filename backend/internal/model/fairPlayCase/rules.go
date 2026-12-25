package fairPlayCaseModel

import (
	"crypto/sha256"
	"fmt"
	"math/big"
	"sort"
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

// ForeignFlagCases is rule 1: a team sent the flag that belongs to another team. Only flags no one can guess count (see
// MinFlagSpaceBits): a short template is shared by chance. One case per (team, owner), every submission one fact.
func ForeignFlagCases(hits []ForeignFlagHit) []Case {
	byKey := map[string]*Case{}
	var order []string
	for _, h := range hits {
		if h.TeamID == h.OwnerTeamID || !FlagSpaceEnough(h.FlagSpace) {
			continue
		}
		key := fmt.Sprintf("%s>%s", h.TeamID, h.OwnerTeamID)
		c, ok := byKey[key]
		if !ok {
			c = &Case{Rule: RuleForeignFlag, Level: LevelStrong, Key: key,
				Teams: []CaseTeam{{TeamID: h.TeamID, Role: RoleSubject}, {TeamID: h.OwnerTeamID, Role: RoleRelated}}}
			byKey[key] = c
			order = append(order, key)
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

// MinSharedWrongTasks: one shared rare value is never a case (two teams find the same hard decoy by chance in almost every
// event); the same two teams sharing such values on this many tasks is (0 of 100 simulated honest events at 100 teams, 1-2 of
// 100 at 30 teams).
const MinSharedWrongTasks = 3

// SharedWrong is one wrong value a team sent to one task; only values sent by two or three teams are given to the rule.
type SharedWrong struct {
	TeamID      uuid.UUID
	ChallengeID uuid.UUID
	Value       string
	FirstAt     time.Time
}

// RareWrongCases is rule 3: the same two teams sent the same rare wrong value to at least MinSharedWrongTasks tasks. A case is
// "worth a look" (LevelCheck), never a proof.
func RareWrongCases(rows []SharedWrong) []Case {
	type groupKey struct {
		challenge uuid.UUID
		value     string
	}
	groups := map[groupKey][]SharedWrong{}
	for _, r := range rows {
		k := groupKey{r.ChallengeID, r.Value}
		groups[k] = append(groups[k], r)
	}
	type pairKey struct{ a, b uuid.UUID }
	type shared struct {
		challenge uuid.UUID
		value     string
		first     SharedWrong
		second    SharedWrong
	}
	pairs := map[pairKey][]shared{}
	for k, g := range groups {
		if len(g) < 2 || len(g) > 3 {
			continue
		}
		sort.Slice(g, func(i, j int) bool { return g[i].FirstAt.Before(g[j].FirstAt) })
		for i := 0; i < len(g); i++ {
			for j := i + 1; j < len(g); j++ {
				a, b := g[i].TeamID, g[j].TeamID
				if a == b {
					continue
				}
				first, second := g[i], g[j]
				if a.String() > b.String() {
					a, b = b, a
				}
				pk := pairKey{a, b}
				pairs[pk] = append(pairs[pk], shared{k.challenge, k.value, first, second})
			}
		}
	}
	var out []Case
	for pk, list := range pairs {
		tasks := map[uuid.UUID]bool{}
		for _, s := range list {
			tasks[s.challenge] = true
		}
		if len(tasks) < MinSharedWrongTasks {
			continue
		}
		sort.Slice(list, func(i, j int) bool { return list[i].second.FirstAt.Before(list[j].second.FirstAt) })
		c := Case{Rule: RuleRareWrong, Level: LevelCheck, Key: fmt.Sprintf("%s|%s", pk.a, pk.b),
			Teams: []CaseTeam{{TeamID: pk.a, Role: RoleSubject}, {TeamID: pk.b, Role: RoleSubject}}}
		for _, s := range list {
			c.Facts = append(c.Facts, Fact{Key: fmt.Sprintf("wrong:%s:%s:%x", s.challenge, s.second.TeamID, sha256.Sum256([]byte(s.value))), Kind: FactRareWrongShared, ChallengeID: s.challenge, At: s.second.FirstAt, Payload: map[string]any{
				"value": s.value, "first_team_id": s.first.TeamID.String(), "first_at": s.first.FirstAt.UTC(), "second_team_id": s.second.TeamID.String(),
			}})
		}
		out = append(out, c)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Key < out[j].Key })
	return out
}
