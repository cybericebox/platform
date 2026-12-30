package fairPlayCaseModel

import (
	"math/big"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"
)

func id() uuid.UUID { return uuid.Must(uuid.NewV7()) }

func TestFlagSpaceEnough(t *testing.T) {
	require.True(t, FlagSpaceEnough(nil), "a random flag is enough")
	require.False(t, FlagSpaceEnough(big.NewInt(10)), "ICE{\\d}")
	require.False(t, FlagSpaceEnough(big.NewInt(1_000_000)))
	require.True(t, FlagSpaceEnough(new(big.Int).Lsh(big.NewInt(1), 40)), "2^40 is the floor")
	require.False(t, FlagSpaceEnough(new(big.Int).Sub(new(big.Int).Lsh(big.NewInt(1), 40), big.NewInt(1))))
	require.True(t, FlagSpaceEnough(new(big.Int).Lsh(big.NewInt(1), 64)))
}

func TestForeignFlagIgnoresShortTemplates(t *testing.T) {
	a, b := id(), id()
	hit := func(space *big.Int) ForeignFlagHit {
		return ForeignFlagHit{AttemptID: id(), TeamID: a, ChallengeID: id(), At: time.Now(), OwnerTeamID: b, OwnerChallengeID: id(), FlagSpace: space}
	}
	require.Empty(t, ForeignFlagCases([]ForeignFlagHit{hit(big.NewInt(1000)), hit(big.NewInt(10))}), "a short template is shared by chance")
	cases := ForeignFlagCases([]ForeignFlagHit{hit(nil), hit(new(big.Int).Lsh(big.NewInt(1), 80)), hit(big.NewInt(1000))})
	require.Len(t, cases, 2, "one case per team and task")
	require.Equal(t, LevelStrong, cases[0].Level)
	require.Len(t, cases[0].Facts, 1)
	require.Equal(t, RoleSubject, cases[0].Teams[0].Role)
	require.Equal(t, a, cases[0].Teams[0].TeamID)
}

func TestOneCasePerTeamAndTask(t *testing.T) {
	a, b, c, task := id(), id(), id(), id()
	hit := func(owner uuid.UUID) ForeignFlagHit {
		return ForeignFlagHit{AttemptID: id(), TeamID: a, ChallengeID: task, At: time.Now(), OwnerTeamID: owner, OwnerChallengeID: id()}
	}
	cases := ForeignFlagCases([]ForeignFlagHit{hit(b), hit(c), hit(b)})
	require.Len(t, cases, 1)
	require.Len(t, cases[0].Facts, 3)
	require.Equal(t, []CaseTeam{{TeamID: a, Role: RoleSubject}, {TeamID: b, Role: RoleRelated}, {TeamID: c, Role: RoleRelated}}, cases[0].Teams)

	noWork := NoWorkCases([]NoWork{{TeamID: a, ChallengeID: task, NoLab: true}})
	require.Len(t, noWork, 1)
	require.Equal(t, RuleNoWork, noWork[0].Rule)
	require.Equal(t, LevelCheck, noWork[0].Level, "worth a look, never a proof")
	require.Equal(t, TeamTaskKey(a, task), noWork[0].Key)
	require.Equal(t, map[string]any{"no_access": false, "no_lab": true}, noWork[0].Facts[0].Payload)
}

func TestOutcomes(t *testing.T) {
	for _, o := range []Outcome{OutcomeNothing, OutcomeWarning, OutcomeAnswerAnnulled, OutcomeTeamSuspended, OutcomeTeamExcluded, OutcomePersonExcluded} {
		require.True(t, o.Valid())
		require.True(t, o.Available())
	}
	require.False(t, Outcome(6).Valid())
	require.False(t, Outcome(-1).Valid())
	require.False(t, Outcome(6).Available())
}
