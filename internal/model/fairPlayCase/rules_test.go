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
	require.Len(t, cases, 1, "one case per pair of teams")
	require.Equal(t, LevelStrong, cases[0].Level)
	require.Len(t, cases[0].Facts, 2)
	require.Equal(t, RoleSubject, cases[0].Teams[0].Role)
	require.Equal(t, a, cases[0].Teams[0].TeamID)
}

func TestRareWrongNeedsThreeTasksOfTheSameTwoTeams(t *testing.T) {
	a, b, c := id(), id(), id()
	t0 := time.Date(2026, 12, 22, 10, 0, 0, 0, time.UTC)
	shared := func(task uuid.UUID, value string, teams ...uuid.UUID) []SharedWrong {
		var out []SharedWrong
		for i, tm := range teams {
			out = append(out, SharedWrong{TeamID: tm, ChallengeID: task, Value: value, FirstAt: t0.Add(time.Duration(i) * time.Minute)})
		}
		return out
	}
	t1, t2, t3 := id(), id(), id()
	var rows []SharedWrong
	rows = append(rows, shared(t1, "decoy one", a, b)...)
	rows = append(rows, shared(t2, "decoy two", a, b)...)
	require.Empty(t, RareWrongCases(rows), "two tasks are not enough: 11-34 of 100 honest events at 30 teams")
	rows = append(rows, shared(t3, "decoy three", b, a)...)
	cases := RareWrongCases(rows)
	require.Len(t, cases, 1)
	require.Equal(t, LevelCheck, cases[0].Level, "worth a look, never a proof")
	require.Len(t, cases[0].Facts, 3)

	// three teams sharing one value on three tasks make three pairs; a team that shares with only one of them on one task is no case
	var many []SharedWrong
	for _, task := range []uuid.UUID{t1, t2, t3} {
		many = append(many, shared(task, "same", a, b, c)...)
	}
	require.Len(t, RareWrongCases(many), 3)
	require.Empty(t, RareWrongCases(shared(t1, "four", a, b, c, id())), "a value sent by four teams is a common mistake")
	require.Empty(t, RareWrongCases(shared(t1, "alone", a)))
}

func TestOutcomesAvailableToday(t *testing.T) {
	for _, o := range []Outcome{OutcomeNothing, OutcomeWarning, OutcomeAnswerAnnulled} {
		require.True(t, o.Available())
	}
	for _, o := range []Outcome{OutcomeTeamSuspended, OutcomeTeamExcluded, OutcomePersonExcluded} {
		require.True(t, o.Valid())
		require.False(t, o.Available(), "applied by the next step")
	}
	require.False(t, Outcome(6).Valid())
	require.False(t, Outcome(-1).Valid())
}
