// Package fairPlayCaseModel is a case of fair play: a short list of facts about one or two teams, opened by a rule of the
// engine or by a person and decided by the jury. The engine never accuses or punishes anybody: a case says "worth a look",
// a person decides. A case holds teams and derived facts only, never an address, a network, a hash or a place.
package fairPlayCaseModel

import (
	"math/big"
	"time"

	"github.com/gofrs/uuid"
)

// Rule names what opened a case.
type Rule string

const (
	// RuleForeignFlag: a team sent the per-team flag of another team.
	RuleForeignFlag Rule = "foreign_flag"
	// RuleNoWork: a team solved a task without working on it.
	RuleNoWork Rule = "no_work"
	// RuleRareWrong: no longer opened by the engine; kept to show the cases already decided.
	RuleRareWrong Rule = "rare_wrong"
	// RuleReport: opened from a report of a participant.
	RuleReport Rule = "report"
	// RuleManual: opened by a person.
	RuleManual Rule = "manual"
)

// Level says how much a case weighs. Never a proof: the jury decides.
type Level string

const (
	// LevelCheck: worth a look; honest play can produce it now and then.
	LevelCheck Level = "check"
	// LevelStrong: a fact honest play cannot produce.
	LevelStrong Level = "strong"
)

// Status of a case.
type Status string

const (
	StatusOpen    Status = "open"
	StatusDecided Status = "decided"
	// StatusWithdrawn: a case of the engine whose facts are gone; closed by the pass, without a decision and a message.
	StatusWithdrawn Status = "withdrawn"
)

// Outcome is what the jury decided. The numbers are stored.
type Outcome int16

const (
	OutcomeNothing        Outcome = 0
	OutcomeWarning        Outcome = 1
	OutcomeAnswerAnnulled Outcome = 2
	OutcomeTeamSuspended  Outcome = 3
	OutcomeTeamExcluded   Outcome = 4
	OutcomePersonExcluded Outcome = 5
)

// Valid reports whether o is one of the six outcomes.
func (o Outcome) Valid() bool { return o >= OutcomeNothing && o <= OutcomePersonExcluded }

// Available reports whether the platform can apply the outcome today: suspending and excluding need the team states that
// the next step adds, so they are refused instead of being recorded and not applied.
func (o Outcome) Available() bool { return o >= OutcomeNothing && o <= OutcomePersonExcluded }

// TeamRole is the part of a team in a case.
type TeamRole string

const (
	RoleSubject TeamRole = "subject"
	RoleRelated TeamRole = "related"
)

// CaseTeam is a team of a case.
type CaseTeam struct {
	TeamID uuid.UUID
	Role   TeamRole
}

// Fact kinds.
const (
	FactForeignFlagSent = "foreign_flag_sent"
	FactSolvedNoWork    = "solved_without_work"
)

// Fact is one derived fact of a case. Payload keys are fixed per kind.
type Fact struct {
	// Key says what the fact is about (an attempt, a task and a value), so a later pass tells a new fact from one a decision
	// already covered.
	Key         string
	Kind        string
	ChallengeID uuid.UUID
	At          time.Time
	Payload     map[string]any
}

// Case is what a rule found, before it is stored.
type Case struct {
	Rule  Rule
	Level Level
	// Key is the dedupe key within (event, rule): the teams and the tasks concerned.
	Key   string
	Teams []CaseTeam
	Facts []Fact
}

// MinFlagSpaceBits: a per-team flag proves anything only when the space it is drawn from is at least 2^40, so a wrong guess of
// one team cannot equal the flag of another by chance (60 teams, 2000 guesses: about 1e-7 false hits per event).
const MinFlagSpaceBits = 40

// FlagSpaceEnough reports whether a flag drawn from space values is large enough for the foreign-flag rule. A nil space is
// the full random mode (a random flag of several bytes): always enough.
func FlagSpaceEnough(space *big.Int) bool {
	return space == nil || space.BitLen() > MinFlagSpaceBits
}

// Texts of the neutral message a team gets after a decision. Nothing: the team hears nothing.
const (
	MessageKeyWarning        = "fairplay.warning"
	MessageKeyAnswerAnnulled = "fairplay.answer_annulled"
)

// Reports of participants.
const (
	// ReportProblem goes to the organisers; ReportAppeal goes to the jury.
	ReportProblem = "problem"
	ReportAppeal  = "appeal"
	// MaxOpenReports is how many reports of one team may wait for an answer at once.
	MaxOpenReports = 5
	// MaxReportLength is the longest text of a report or of an answer.
	MaxReportLength = 2000
	// FactReportFiled is the one fact of a case a person opened from a report.
	FactReportFiled = "report_filed"
)

// MaxReasonLength is the longest reason a decision keeps.
const MaxReasonLength = 1000
