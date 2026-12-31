package assistant

import (
	"encoding/json"
	"time"

	"github.com/gofrs/uuid"
)

// RoleCheck is a check of a module by solving it: the run row holds its test lab, and each of its tasks is a SolveCheckTask that
// Cyber Brain works through as a participant would, one after another.
const RoleCheck = "check"

// The limits of a check.
const (
	// SolveTaskTime is the longest one task is worked on, SolveCheckTime the longest a whole check lasts.
	SolveTaskTime  = 30 * time.Minute
	SolveCheckTime = 3 * time.Hour
	// SolveTaskTries is how many wrong answers a task may get.
	SolveTaskTries = 20
	// SolveCheckTasks is how many tasks one check takes: as many as a chat can be told of.
	SolveCheckTasks = 20
	// SolveTellWindow is how long the chat of a check is tried to be told how it went.
	SolveTellWindow = time.Hour
)

// SolveTaskState is where a task of a check stands.
type SolveTaskState string

const (
	SolvePending SolveTaskState = "pending"
	SolveRunning SolveTaskState = "running"
	SolveDone    SolveTaskState = "done"
)

// SolveOutcome is how a task of a check ended; "" while it has not.
type SolveOutcome string

const (
	SolveSolved   SolveOutcome = "solved"
	SolveUnsolved SolveOutcome = "unsolved"
	// SolveLocked: a task it waits for was not solved.
	SolveLocked SolveOutcome = "locked"
	// SolveUnchecked: nothing can be said about the task; Reason says why.
	SolveUnchecked SolveOutcome = "unchecked"
)

// The reasons of an outcome.
const (
	// SolveReasonWeb: the machines of the task are reached only by the web access of the platform.
	SolveReasonWeb = "web"
	// SolveReasonNetwork: the lab could not be joined.
	SolveReasonNetwork = "network"
	// SolveReasonTime: the time was over; SolveReasonTries: too many wrong answers.
	SolveReasonTime  = "time"
	SolveReasonTries = "tries"
	// SolveReasonJudge: an answer could not be checked.
	SolveReasonJudge = "judge"
	// SolveReasonService: Cyber Brain could not work on the task or did not finish it.
	SolveReasonService = "service"
	SolveReasonStopped = "stopped"
	// SolveReasonLab: the lab of the check failed or was removed.
	SolveReasonLab = "lab"
	// SolveReasonLimit: a check takes no more tasks.
	SolveReasonLimit = "limit"
)

// SolveJudged is what one answer of a solving run was worth. The answer is not kept.
type SolveJudged struct {
	Number    int       `json:"number"`
	Judgement string    `json:"judgement"`
	At        time.Time `json:"at"`
}

// SolveCheckTask is one task of a check.
type SolveCheckTask struct {
	Position int
	TaskID   uuid.UUID
	Key      string
	Name     string
	Requires []string
	// ByState: judged by the state of the lab.
	ByState bool
	State   SolveTaskState
	Outcome SolveOutcome
	Reason  string

	// RequestID is what the solving run was asked with ("" before), SolverID and SolverAddress where it is.
	RequestID     string
	SolverID      string
	SolverAddress string
	SolverEndsAt  time.Time
	// SolverRemoved: the run takes no place at Cyber Brain any more. Remade: it was lost once and made again.
	SolverRemoved bool
	Remade        bool

	Judged       []SolveJudged
	Tries        int
	Steps        int
	Tokens       int64
	TokensBefore int64
	// Cost is in the unit of the server of the models; 0 when it says none.
	Cost float64
	// ExpectedMinutes is an estimate of how long a person needs for the task; 0 when there is none.
	ExpectedMinutes int
	// Report is the short record of the run as the chat is told of it, without the accepted answer.
	Report     json.RawMessage
	StartedAt  time.Time
	FinishedAt time.Time
}

// SolverLeft says that a run of the task may still take a place at Cyber Brain.
func (t SolveCheckTask) SolverLeft() bool { return t.RequestID != "" && !t.SolverRemoved }
