package eventAnalyticsModel_test

import (
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	m "github.com/cybericebox/platform/backend/internal/model/eventAnalytics"
)

var (
	igT0    = time.Date(2026, 6, 1, 10, 0, 0, 0, time.UTC)
	igLater = igT0.Add(48 * time.Hour)
)

func igID() uuid.UUID { return uuid.Must(uuid.NewV7()) }

func igAt(d time.Duration) *time.Time { v := igT0.Add(d); return &v }

// igSolve builds a solve of team (name) on task at igT0+d that was opened at
// igT0+d-openBefore and has no other evidence.
func igSolve(team uuid.UUID, name string, task uuid.UUID, level string, d, openBefore time.Duration) m.IntegritySolve {
	return m.IntegritySolve{
		TeamChallengeID: igID(), TeamID: team, TeamName: name, ChallengeID: task, ChallengeName: "Web",
		Level: level, SolvedAt: igT0.Add(d), FirstOpen: igAt(d - openBefore),
	}
}

func igDetect(facts m.IntegrityFacts) []m.FlaggedSolve {
	return m.DetectIntegrity(facts, igT0.Add(-time.Hour), igLater, igLater)
}

func TestSolvedWithoutAccess(t *testing.T) {
	started := igAt(0)
	base := igSolve(igID(), "A", igID(), "medium", time.Hour, time.Hour)

	t.Run("flagged when nothing was opened, downloaded or unlocked", func(t *testing.T) {
		s := base
		s.FirstOpen = nil
		got := igDetect(m.IntegrityFacts{Solves: []m.IntegritySolve{s}, CollectorStart: started})
		require.Len(t, got, 1)
		sig := got[0].Signals[0]
		require.Equal(t, m.IntegrityNoWork, sig.Kind)
		require.True(t, sig.NoAccess)
		require.False(t, sig.NoLab)
	})
	t.Run("an open, a download or a hint counts as work", func(t *testing.T) {
		for _, with := range []func(*m.IntegritySolve){
			func(s *m.IntegritySolve) {},
			func(s *m.IntegritySolve) { s.FirstOpen, s.FirstFile = nil, igAt(time.Minute) },
			func(s *m.IntegritySolve) { s.FirstOpen, s.FirstHint = nil, igAt(time.Minute) },
		} {
			s := base
			with(&s)
			require.Empty(t, igDetect(m.IntegrityFacts{Solves: []m.IntegritySolve{s}, CollectorStart: started}))
		}
	})
	t.Run("an open after the solve is no work", func(t *testing.T) {
		s := base
		s.FirstOpen = igAt(2 * time.Hour)
		require.Len(t, igDetect(m.IntegrityFacts{Solves: []m.IntegritySolve{s}, CollectorStart: started}), 1)
	})
	t.Run("not judged before the collector or without one", func(t *testing.T) {
		s := base
		s.FirstOpen = nil
		require.Empty(t, igDetect(m.IntegrityFacts{Solves: []m.IntegritySolve{s}}))
		require.Empty(t, igDetect(m.IntegrityFacts{Solves: []m.IntegritySolve{s}, CollectorStart: igAt(2 * time.Hour)}))
	})
}

func TestSolvedWithoutStandContact(t *testing.T) {
	base := igSolve(igID(), "A", igID(), "medium", time.Hour, time.Hour)
	base.HasLab, base.Lab = true, m.LabUntouched

	got := igDetect(m.IntegrityFacts{Solves: []m.IntegritySolve{base}})
	require.Len(t, got, 1)
	require.True(t, got[0].Signals[0].NoLab)
	require.False(t, got[0].Signals[0].NoAccess)

	for name, with := range map[string]func(*m.IntegritySolve){
		"the stand was touched":                  func(s *m.IntegritySolve) { s.Lab = m.LabTouched },
		"no traffic data is no signal":           func(s *m.IntegritySolve) { s.Lab = "" },
		"knocking a silent stand is not counted": func(s *m.IntegritySolve) { s.LabAttempted = true },
		"a task without a stand":                 func(s *m.IntegritySolve) { s.HasLab = false },
	} {
		t.Run(name, func(t *testing.T) {
			s := base
			with(&s)
			require.Empty(t, igDetect(m.IntegrityFacts{Solves: []m.IntegritySolve{s}}))
		})
	}
	t.Run("a fresh solve waits for the traffic", func(t *testing.T) {
		require.Empty(t, m.DetectIntegrity(m.IntegrityFacts{Solves: []m.IntegritySolve{base}}, igT0, igLater, base.SolvedAt.Add(5*time.Minute)))
	})
	t.Run("both refinements are one signal", func(t *testing.T) {
		s := base
		s.FirstOpen = nil
		got := igDetect(m.IntegrityFacts{Solves: []m.IntegritySolve{s}, CollectorStart: igAt(0)})
		require.Len(t, got[0].Signals, 1)
		require.True(t, got[0].Signals[0].NoAccess && got[0].Signals[0].NoLab)
	})
}

// The case engine must tell «not a violation» from «cannot be judged now»: a case it already has stays for the latter.
func TestSolvesWithoutWorkKeepsTheUnjudged(t *testing.T) {
	found := igSolve(igID(), "A", igID(), "medium", time.Hour, time.Hour)
	found.HasLab, found.Lab = true, m.LabUntouched
	unknown, touched := found, found
	unknown.TeamID, unknown.Lab = igID(), ""
	touched.TeamID, touched.Lab = igID(), m.LabTouched

	got, unjudged := m.SolvesWithoutWork(m.IntegrityFacts{Solves: []m.IntegritySolve{found, unknown, touched}}, igLater)
	require.Equal(t, []m.NoWorkSolve{{TeamID: found.TeamID, ChallengeID: found.ChallengeID, SolvedAt: found.SolvedAt, NoLab: true}}, got)
	require.Len(t, unjudged, 1)
	require.Equal(t, unknown.TeamID, unjudged[0].TeamID)
}

func igCross(s m.IntegritySolve, owner string, ownerTask uuid.UUID, at time.Duration) m.IntegrityCrossSubmission {
	return m.IntegrityCrossSubmission{
		TeamChallengeID: s.TeamChallengeID, TeamID: s.TeamID, TeamName: s.TeamName, ChallengeID: s.ChallengeID,
		ChallengeName: s.ChallengeName, Level: s.Level, At: igT0.Add(at),
		OwnerTeam: m.IntegrityTeam{ID: igID(), Name: owner}, OwnerChallenge: ownerTask, OwnerName: "Other task",
	}
}

func TestCrossFlag(t *testing.T) {
	task, other := igID(), igID()
	solved := igSolve(igID(), "Thief", task, "hard", 3*time.Hour, time.Hour)
	unsolved := igSolve(igID(), "Peeker", task, "hard", 0, 0)
	facts := m.IntegrityFacts{
		Solves: []m.IntegritySolve{solved},
		CrossFlags: []m.IntegrityCrossSubmission{
			igCross(solved, "Victim", other, 2*time.Hour),
			igCross(solved, "Victim", other, 2*time.Hour+time.Minute),
			igCross(unsolved, "Victim", task, time.Hour),
		},
	}
	got := igDetect(facts)
	require.Len(t, got, 2)
	require.Equal(t, "Thief", got[0].Team.Name, "the solved item carries cross_flag and the later time")
	require.True(t, got[0].Solved)
	sig := got[0].Signals[0]
	require.Equal(t, m.IntegrityCrossFlag, sig.Kind, "the strongest signal goes first")
	require.Equal(t, 2, sig.Count)
	require.Equal(t, "Victim", sig.Owner.Team.Name)
	require.Equal(t, other, sig.Owner.ChallengeID)
	require.False(t, sig.Owner.SameTask)
	require.Equal(t, igT0.Add(2*time.Hour+time.Minute), sig.At)

	require.Equal(t, "Peeker", got[1].Team.Name)
	require.False(t, got[1].Solved, "flagged before any solve")
	require.True(t, got[1].Signals[0].Owner.SameTask)
	require.Equal(t, igT0.Add(time.Hour), got[1].At)

	t.Run("only submissions in the period", func(t *testing.T) {
		in := m.DetectIntegrity(facts, igT0.Add(90*time.Minute), igT0.Add(150*time.Minute), igLater)
		require.Len(t, in, 1)
		require.Equal(t, 2, in[0].Signals[0].Count)
	})
}

func TestValidIntegrityKind(t *testing.T) {
	require.True(t, m.ValidIntegrityKind("cross_flag"))
	require.True(t, m.ValidIntegrityKind("no_work"))
	require.False(t, m.ValidIntegrityKind("too_fast"))
}
