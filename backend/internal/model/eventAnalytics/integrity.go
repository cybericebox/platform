package eventAnalyticsModel

import (
	"sort"
	"time"

	"github.com/gofrs/uuid"
)

// The integrity signals of "Integrity" (docs/EVENT-ANALYTICS.md §6.6,
// docs/ANTI-CHEAT.md). There are two reasons and no other: a team sent another
// team's flag, or solved a task without working on it. A signal is computed on
// read from the flags and the access evidence only: no IP or user agent
// (§9.3), no verdict and no penalty.

// IntegrityKind is the kind of a signal.
type IntegrityKind string

const (
	// IntegrityCrossFlag: the team submitted the flag another team owns for
	// some task of the event (a value that is not one of its own flags).
	// The strongest signal; it only exists where flags differ per team.
	IntegrityCrossFlag IntegrityKind = "cross_flag"
	// IntegrityNoWork: the team solved the task without working on it. NoAccess:
	// it never opened the task, downloaded a file or unlocked a hint. NoLab: a
	// laboratory task solved without any contact with the stand.
	IntegrityNoWork IntegrityKind = "no_work"
)

// IntegrityKinds lists every kind, in the order the UI shows them.
var IntegrityKinds = []IntegrityKind{IntegrityCrossFlag, IntegrityNoWork}

// ValidIntegrityKind reports whether s names a kind.
func ValidIntegrityKind(s string) bool {
	for _, k := range IntegrityKinds {
		if string(k) == s {
			return true
		}
	}
	return false
}

// MaxIntegrityItems bounds a response; the total is reported beside it.
const MaxIntegrityItems = 500

// IntegrityLevels are the task difficulty levels, easiest first. A task
// without a known level counts as medium.
var IntegrityLevels = []string{"elementary", "easy", "medium", "hard", "expert"}

const defaultIntegrityLevel = "medium"

// NormalizeLevel returns level when known, medium otherwise.
func NormalizeLevel(level string) string {
	for _, l := range IntegrityLevels {
		if l == level {
			return level
		}
	}
	return defaultIntegrityLevel
}

const (
	// noLabGrace: a solve this fresh is not judged by the lab, whose traffic may not be in yet.
	noLabGrace    = 10 * time.Minute
	maxCrossTimes = 20
)

type (
	IntegrityTeam struct {
		ID   uuid.UUID
		Name string
	}

	// IntegritySolve is a solve with the access evidence of the solving team.
	// A nil moment means «never happened». Level is the declared difficulty.
	IntegritySolve struct {
		TeamChallengeID uuid.UUID
		TeamID          uuid.UUID
		TeamName        string
		ChallengeID     uuid.UUID
		ChallengeName   string
		// ExerciseID and TaskID name the catalog task (stable across events).
		ExerciseID uuid.UUID
		TaskID     uuid.UUID
		Level      string
		SolvedAt   time.Time
		// HasLab: the task runs a laboratory for the team.
		HasLab bool
		// VPNAccess and ProxyAccess: the paths the task text offers to reach the lab.
		// Neither: the VPN is assumed.
		VPNAccess, ProxyAccess bool
		// Lab is the lab-traffic verdict for the team's contact with the lab before
		// the solve: "touched", "untouched", or empty when unknown or not asked.
		// Only "untouched" is a fact; no data is never a signal.
		// LabAttempted: the team knocked and the lab never answered, which is a
		// problem of the stand and not a violation.
		Lab          string
		LabAttempted bool
		FirstOpen    *time.Time
		FirstFile    *time.Time
		FirstHint    *time.Time
	}

	// IntegrityCrossSubmission is one submission of a value equal to the
	// expected flag of another team's task. Only teams visible in the results.
	IntegrityCrossSubmission struct {
		TeamChallengeID uuid.UUID
		TeamID          uuid.UUID
		TeamName        string
		ChallengeID     uuid.UUID
		ChallengeName   string
		ExerciseID      uuid.UUID
		TaskID          uuid.UUID
		Level           string
		At              time.Time
		OwnerTeam       IntegrityTeam
		OwnerChallenge  uuid.UUID
		OwnerName       string
	}

	// IntegrityFacts are the inputs of the detectors. Only teams that are
	// visible in the results are in them.
	IntegrityFacts struct {
		CrossFlags []IntegrityCrossSubmission
		Solves     []IntegritySolve
		// CollectorStart is the first task open the event recorded (nil: none).
		// A solve before it cannot be judged by access.
		CollectorStart *time.Time
	}

	// IntegrityCrossOwner is the team and task the submitted flag belongs to.
	IntegrityCrossOwner struct {
		Team          IntegrityTeam
		ChallengeID   uuid.UUID
		ChallengeName string
		// SameTask: the flag belongs to the very task the team submitted to.
		SameTask bool
	}

	// IntegritySignal is one reason with its evidence. cross_flag: Count = such
	// submissions, At = the last, Owner = whose flag and which task. no_work:
	// NoAccess and NoLab say what is missing.
	IntegritySignal struct {
		Kind     IntegrityKind
		Count    int
		NoAccess bool
		NoLab    bool
		Owner    *IntegrityCrossOwner
		At       time.Time
		// Times: every cross_flag submission (capped), for the attempts journal.
		Times []time.Time
	}

	// FlaggedSolve is a solve (or, for cross_flag, a team's task) with at
	// least one signal. Solved is false for a task flagged before any solve.
	FlaggedSolve struct {
		TeamChallengeID uuid.UUID
		Team            IntegrityTeam
		ChallengeID     uuid.UUID
		ChallengeName   string
		ExerciseID      uuid.UUID
		TaskID          uuid.UUID
		Level           string
		Solved          bool
		// At is the solve, or the last cross_flag submission when unsolved.
		At      time.Time
		Signals []IntegritySignal
	}

	// NoWorkSolve is a solve without work, as the case engine reads it.
	NoWorkSolve struct {
		TeamID      uuid.UUID
		ChallengeID uuid.UUID
		SolvedAt    time.Time
		NoAccess    bool
		NoLab       bool
	}
)

// Weight of a signal, for ordering: cross_flag is the strongest.
func (s IntegritySignal) Weight() int {
	if s.Kind == IntegrityCrossFlag {
		return 4
	}
	return 2
}

// Score is the total weight of a flagged solve.
func (f FlaggedSolve) Score() int {
	n := 0
	for _, s := range f.Signals {
		n += s.Weight()
	}
	return n
}

// DetectIntegrity runs the detectors over the solves whose time falls in
// [from, to) (cross_flag: over the submissions in it) and returns the flagged
// ones: heaviest first, then newest. now is the moment of the read (a solve
// too fresh for its lab traffic is not judged by the lab).
func DetectIntegrity(facts IntegrityFacts, from, to, now time.Time) []FlaggedSolve {
	inPeriod := func(at time.Time) bool { return !at.Before(from) && at.Before(to) }
	var out []FlaggedSolve
	byTeamChallenge := map[uuid.UUID]int{}
	for _, s := range facts.Solves {
		if !inPeriod(s.SolvedAt) {
			continue
		}
		signal, ok := detectNoWork(s, facts.CollectorStart, now)
		if !ok {
			continue
		}
		byTeamChallenge[s.TeamChallengeID] = len(out)
		out = append(out, FlaggedSolve{
			TeamChallengeID: s.TeamChallengeID, Team: IntegrityTeam{ID: s.TeamID, Name: s.TeamName},
			ChallengeID: s.ChallengeID, ChallengeName: s.ChallengeName, ExerciseID: s.ExerciseID, TaskID: s.TaskID,
			Level: NormalizeLevel(s.Level), Solved: true, At: s.SolvedAt, Signals: []IntegritySignal{signal},
		})
	}
	out = mergeCrossFlags(out, byTeamChallenge, facts, inPeriod)
	sortFlagged(out)
	return out
}

// SolvesWithoutWork is what the case engine opens cases from: the solves
// without work, and those whose lab cannot be judged now (no traffic data yet,
// or too fresh), so that the engine does not close a case it already has.
func SolvesWithoutWork(facts IntegrityFacts, now time.Time) (found []NoWorkSolve, unjudged []NoWorkSolve) {
	for _, s := range facts.Solves {
		solve := NoWorkSolve{TeamID: s.TeamID, ChallengeID: s.ChallengeID, SolvedAt: s.SolvedAt}
		if signal, ok := detectNoWork(s, facts.CollectorStart, now); ok {
			solve.NoAccess, solve.NoLab = signal.NoAccess, signal.NoLab
			found = append(found, solve)
			continue
		}
		if s.HasLab && (s.Lab == "" || now.Sub(s.SolvedAt) < noLabGrace) {
			unjudged = append(unjudged, solve)
		}
	}
	return found, unjudged
}

func sortFlagged(out []FlaggedSolve) {
	sort.SliceStable(out, func(i, j int) bool {
		if a, b := out[i].Score(), out[j].Score(); a != b {
			return a > b
		}
		if !out[i].At.Equal(out[j].At) {
			return out[i].At.After(out[j].At)
		}
		return out[i].TeamChallengeID.String() < out[j].TeamChallengeID.String()
	})
}

// mergeCrossFlags adds one cross_flag signal per team task to the flagged
// solve of that task, or opens an unsolved item for it.
func mergeCrossFlags(out []FlaggedSolve, byTeamChallenge map[uuid.UUID]int, facts IntegrityFacts, inPeriod func(time.Time) bool) []FlaggedSolve {
	solvedAt := map[uuid.UUID]time.Time{}
	for _, s := range facts.Solves {
		solvedAt[s.TeamChallengeID] = s.SolvedAt
	}
	sorted := append([]IntegrityCrossSubmission(nil), facts.CrossFlags...)
	sort.SliceStable(sorted, func(i, j int) bool { return sorted[i].At.Before(sorted[j].At) })
	type group struct {
		first, last IntegrityCrossSubmission
		count       int
		times       []time.Time
	}
	groups := map[uuid.UUID]*group{}
	var order []uuid.UUID
	for _, c := range sorted {
		if !inPeriod(c.At) {
			continue
		}
		g, ok := groups[c.TeamChallengeID]
		if !ok {
			g = &group{first: c}
			groups[c.TeamChallengeID] = g
			order = append(order, c.TeamChallengeID)
		}
		g.last = c
		g.count++
		if len(g.times) < maxCrossTimes {
			g.times = append(g.times, c.At)
		}
	}
	for _, id := range order {
		g := groups[id]
		sig := IntegritySignal{
			Kind: IntegrityCrossFlag, Count: g.count, At: g.last.At, Times: g.times,
			Owner: &IntegrityCrossOwner{
				Team: g.first.OwnerTeam, ChallengeID: g.first.OwnerChallenge, ChallengeName: g.first.OwnerName,
				SameTask: g.first.OwnerChallenge == g.first.ChallengeID,
			},
		}
		if i, ok := byTeamChallenge[id]; ok {
			out[i].Signals = append([]IntegritySignal{sig}, out[i].Signals...)
			continue
		}
		c := g.first
		item := FlaggedSolve{
			TeamChallengeID: c.TeamChallengeID, Team: IntegrityTeam{ID: c.TeamID, Name: c.TeamName},
			ChallengeID: c.ChallengeID, ChallengeName: c.ChallengeName, ExerciseID: c.ExerciseID, TaskID: c.TaskID,
			Level: NormalizeLevel(c.Level), At: g.last.At, Signals: []IntegritySignal{sig},
		}
		if at, solved := solvedAt[id]; solved {
			item.Solved, item.At = true, at
		}
		out = append(out, item)
	}
	return out
}

func notAfter(moment *time.Time, limit time.Time) bool { return moment != nil && !moment.After(limit) }

func detectNoWork(s IntegritySolve, collectorStart *time.Time, now time.Time) (IntegritySignal, bool) {
	signal := IntegritySignal{Kind: IntegrityNoWork, NoAccess: noAccess(s, collectorStart), NoLab: noLab(s, now)}
	return signal, signal.NoAccess || signal.NoLab
}

// noAccess: the team never opened the task, downloaded a file or unlocked a hint before the solve.
func noAccess(s IntegritySolve, collectorStart *time.Time) bool {
	if collectorStart == nil || s.SolvedAt.Before(*collectorStart) {
		return false
	}
	return !notAfter(s.FirstOpen, s.SolvedAt) && !notAfter(s.FirstFile, s.SolvedAt) && !notAfter(s.FirstHint, s.SolvedAt)
}

// LabUntouched and LabTouched are the lab-traffic verdicts noLab reads.
const (
	LabTouched   = "touched"
	LabUntouched = "untouched"
)

// noLab: a stand task solved without any contact with the stand. A team that knocked while the stand never answered is not
// counted, and neither is a solve with no traffic data.
func noLab(s IntegritySolve, now time.Time) bool {
	return s.HasLab && now.Sub(s.SolvedAt) >= noLabGrace && s.Lab == LabUntouched && !s.LabAttempted
}
