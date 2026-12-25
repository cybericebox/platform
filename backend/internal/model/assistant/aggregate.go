package assistant

import "time"

// TaskRef names the task a statistic is about, with the same keys the brain's runs carry: the exercise id, the exercise
// version id the event pinned, and a fingerprint of the version's device images ("" when it has none).
type TaskRef struct {
	TaskRef string `json:"task_ref"`
	Version string `json:"version"`
	Image   string `json:"image"`
}

// TimeStats is the distribution of the time participants took to solve a task, in seconds.
type TimeStats struct {
	Median float64 `json:"median"`
	P25    float64 `json:"p25"`
	P75    float64 `json:"p75"`
}

// Distribution is a figure over teams as three quartiles. Which figure, and over which teams, is said where it is used.
type Distribution struct {
	P25    float64 `json:"p25"`
	Median float64 `json:"median"`
	P75    float64 `json:"p75"`
}

// MinTeamsForPercentiles is the fewest teams a percentile may be told over: a figure over fewer is left out (SuppressedBelowMinN), because with
// two or three teams a percentile is nearly a team's own value. 0 switches the suppression OFF, which is what it is until the owner decides on a
// minimum group size (an earlier decision says there is none): then every figure with at least one contributing team is told. The mechanism
// is built and tested with a minimum given by the test (BuildAggregatesWithMinN).
const MinTeamsForPercentiles = 0

// SuppressedBelowMinN is the marker of a percentile object that is left out because fewer than MinTeamsForPercentiles teams contribute.
const SuppressedBelowMinN = "below_min_n"

// Percentiles is the p50, p90 and p95 of a figure over the teams that contribute to it (linear between the two nearest values). With fewer than
// the minimum of teams (MinTeamsForPercentiles, when it is on) there are no figures and Suppressed says why. With no contributing team there are
// none either and the object is empty: "no figure" is never a zero.
type Percentiles struct {
	P50        *float64 `json:"p50,omitempty"`
	P90        *float64 `json:"p90,omitempty"`
	P95        *float64 `json:"p95,omitempty"`
	Suppressed string   `json:"suppressed,omitempty"`
}

// TaskPercentiles are the percentiles of a task over teams, for the brain that pulls them. MinN is the fewest contributing teams of any of them (0: no minimum).
// Each figure says over which teams it is: TimeToSolveS over the teams that solved (with a solve time), AttemptsPerTeam, WrongSubmissionsPerTeam and
// HintsUsedPerTeam over every team that engaged. The attempts and wrong submissions are left out (nil) for a task that is only state-checked: it has none.
type TaskPercentiles struct {
	MinN                    int          `json:"min_n"`
	TimeToSolveS            Percentiles  `json:"time_to_solve_s"`
	AttemptsPerTeam         *Percentiles `json:"attempts_per_team,omitempty"`
	WrongSubmissionsPerTeam *Percentiles `json:"wrong_submissions_per_team,omitempty"`
	HintsUsedPerTeam        Percentiles  `json:"hints_used_per_team"`
}

// StateCheck is the figure of one state-checked subtask (no answer is submitted for it, so this is the only human-time
// signal): how many teams passed it, and the seconds from the lab being ready to the pass over those teams.
type StateCheck struct {
	SubtaskRef  string       `json:"subtask_ref"`
	TeamsPassed int64        `json:"teams_passed"`
	TimeToPassS Distribution `json:"time_to_pass_s"`
	// TimeToPassPercentiles are the same seconds as p50, p90 and p95, over the teams that passed (suppressed below MinTeamsForPercentiles).
	TimeToPassPercentiles Percentiles `json:"time_to_pass_percentiles"`
}

// LabHealth is the noise filter: how the labs of the task's teams behaved. ReadyTimeS is over the team-instances whose lab
// came up (nil when none did); RestartsPerTeam is the mean number of lab restarts per team-instance; BrokenShare the
// share of team-instances that hit a lab failure.
type LabHealth struct {
	ReadyTimeS      *Distribution `json:"ready_time_s"`
	RestartsPerTeam float64       `json:"restarts_per_team"`
	BrokenShare     float64       `json:"broken_share"`
}

// HintBucket says how many teams opened this many hints of the task.
type HintBucket struct {
	Hints int   `json:"hints"`
	Teams int64 `json:"teams"`
}

// Aggregate is what the platform tells the brain about one task: figures over all teams, never a row of one person or
// one team. Source names where they come from ("events"): the brain gets one entry per (source, task_ref, version,
// image) and decides itself what to do with several. AsOf is the moment the figures were taken; they are cumulative up
// to it, so a later push replaces an earlier one.
type Aggregate struct {
	Source string `json:"source"`
	TaskRef
	Solves    int64        `json:"solves"`
	Attempts  int64        `json:"attempts"`
	SolveRate float64      `json:"solve_rate"`
	Time      TimeStats    `json:"time"`
	HintsUsed []HintBucket `json:"hints_used"`
	TaskKind  string       `json:"task_kind"`
	AsOf      time.Time    `json:"as_of"`

	// TeamsEngaged are the teams that opened or tried the task: the denominator SolveRate is read against.
	TeamsEngaged int64 `json:"teams_engaged"`
	// StateChecks is absent for a task without state-checked subtasks.
	StateChecks []StateCheck `json:"state_checks,omitempty"`
	// WrongSubmissionsPerTeam is over the solving teams (wrong answers before the solve); absent for a state-only task or
	// when nobody solved. WrongSubmissionsPerNonsolver is over the teams that did not solve (their total wrong answers).
	WrongSubmissionsPerTeam      *Distribution `json:"wrong_submissions_per_team,omitempty"`
	WrongSubmissionsPerNonsolver *Distribution `json:"wrong_submissions_per_nonsolver,omitempty"`
	// EgressEnabled: the topology has an Internet gateway.
	EgressEnabled bool `json:"egress_enabled"`
	// LabHealth is absent for a task without a lab.
	LabHealth *LabHealth `json:"lab_health,omitempty"`
	// The figures below come from the laboratory's activity reports; null (no figure) while it does not report them. null is
	// "not reported yet", never "none".
	EgressShare           *float64      `json:"egress_share"`
	VPNBytesPerTeam       *Distribution `json:"vpn_bytes_per_team"`
	DevicesTouchedPerTeam *Distribution `json:"devices_touched_per_team"`
	ConsoleMinutesPerTeam *Distribution `json:"console_minutes_per_team"`
	// Percentiles are the p50, p90 and p95 of the task over teams, each left out with a marker when too few teams contribute.
	Percentiles TaskPercentiles `json:"percentiles"`
}

// Unavailable stands in the answer of a pull request for a task whose statistics are not collected: the code says so, so
// that "off" is not mistaken for "no data yet".
type Unavailable struct {
	TaskRef
	Error string `json:"error"`
}

// RunLabActivity is what the laboratory's activity reports said of a grader run's lab, kept on the run until its lab facts are
// sent. Reported false: nothing is reported (the reports are off, or the lab is unknown to them).
type RunLabActivity struct {
	Reported       bool     `json:"reported"`
	EgressUsed     bool     `json:"egress_used"`
	VPNBytes       *float64 `json:"vpn_bytes"`
	DevicesTouched *float64 `json:"devices_touched"`
	ConsoleMinutes float64  `json:"console_minutes"`
}
