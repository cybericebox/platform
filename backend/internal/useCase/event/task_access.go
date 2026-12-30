package event

import (
	"context"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventFormRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventPageGateRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventTeamRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/participantRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/teamChallengeRepo"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	eventExerciseModel "github.com/cybericebox/platform/backend/internal/model/eventExercise"
	eventFormModel "github.com/cybericebox/platform/backend/internal/model/eventForm"
	eventTeamModel "github.com/cybericebox/platform/backend/internal/model/eventTeam"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
	taskAccessModel "github.com/cybericebox/platform/backend/internal/model/taskAccess"
	teamChallengeModel "github.com/cybericebox/platform/backend/internal/model/teamChallenge"
)

// This file is the use-case side of the one rule of task access (model/taskAccess). It loads the facts, asks the rule
// and turns a refusal into the error each path has always given. No participant path decides on its own whether a team
// may see, answer, hint or use the machines of a task: it asks here.

// BlockingKind says what a participant still has to confirm.
type BlockingKind string

const (
	BlockingPage BlockingKind = "page"
	BlockingForm BlockingKind = "form"
	// BlockingFields: new required fields of the person or of their team are not filled; Slug says whose.
	BlockingFields BlockingKind = "fields"
)

// The Slug of a BlockingFields item.
const (
	fieldsOfProfile = "profile"
	fieldsOfTeam    = "team"
)

// BlockingItem is one page or form the person has to confirm before something opens, with what it blocks.
type BlockingItem struct {
	Kind   BlockingKind
	ID     uuid.UUID
	Slug   string
	Title  string
	Blocks []string
}

// taskAccessRepos are the repositories the rule reads through: the ones of the use case, or the ones of a transaction.
type taskAccessRepos struct {
	participants   *participantRepo.Repository
	teams          *eventTeamRepo.Repository
	events         *eventRepo.Repository
	forms          *eventFormRepo.Repository
	pageGates      *eventPageGateRepo.Repository
	teamChallenges *teamChallengeRepo.Repository
}

func (u *EventUseCase) accessRepos() taskAccessRepos {
	return taskAccessRepos{participants: u.participants, teams: u.teams, events: u.events, forms: u.forms, pageGates: u.pageGates, teamChallenges: u.teamChallenges}
}

func accessReposOn(q IRepository) taskAccessRepos {
	return taskAccessRepos{participants: participantRepo.New(q), teams: eventTeamRepo.New(q), events: eventRepo.New(q), forms: eventFormRepo.New(q),
		pageGates: eventPageGateRepo.New(q), teamChallenges: teamChallengeRepo.New(q)}
}

// teamAccess is what is true of the person and their team before any task is looked at: they sit in an admitted,
// formed team, what the event clock says and what they still have to confirm.
type teamAccess struct {
	EventID     uuid.UUID
	Participant participantModel.Participant
	TeamID      uuid.UUID
	Event       eventModel.Event
	Status      eventModel.LifecycleStatus
	// Started: the start of the event has really come.
	Started bool
	Gates   taskAccessModel.Gates
	// Standing is what the jury decided about the team (suspended, excluded).
	Standing taskAccessModel.Standing
	Blocking []BlockingItem
	repos    taskAccessRepos
	at       time.Time
}

// loadTeamAccess checks the person is an approved member of an admitted and formed team and loads the gates.
// notMember is the error for someone who is not a participant at all (the paths always differed there).
func (u *EventUseCase) loadTeamAccess(ctx context.Context, r taskAccessRepos, eventID, userID uuid.UUID, at time.Time, notMember error) (teamAccess, error) {
	p, err := r.participants.Get(ctx, eventID, userID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return teamAccess{}, notMember
		}
		return teamAccess{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event participant").Err()
	}
	if p.Status != participantModel.StatusApproved || p.TeamID == nil {
		return teamAccess{}, participantModel.ErrParticipantNotApproved.Err()
	}
	if err = requireTeamAdmitted(ctx, r.teams, eventID, *p.TeamID); err != nil {
		return teamAccess{}, err
	}
	// A team whose captain has not confirmed the roster gets no tasks, labs or VPN (EventTeam.Formed).
	if err = requireTeamFormed(ctx, r.teams, eventID, *p.TeamID); err != nil {
		return teamAccess{}, err
	}
	event, err := r.events.GetByID(ctx, eventID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return teamAccess{}, eventModel.ErrEventNotFound.Err()
		}
		return teamAccess{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event lifecycle").Err()
	}
	team, err := r.teams.Standing(ctx, eventID, *p.TeamID)
	if err != nil {
		return teamAccess{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get the standing of the event team").Err()
	}
	access := teamAccess{EventID: eventID, Participant: p, TeamID: *p.TeamID, Event: event, Status: event.Lifecycle.Status(at), Started: event.Lifecycle.HasStarted(at), repos: r, at: at, Standing: standingOf(team)}
	// Forms and pages to confirm do not hold the organisers back when they play for their hidden team.
	if _, organiser := participantModel.HiddenTeamOf(ctx, eventID, userID); !organiser {
		if access.Gates, access.Blocking, err = loadGates(ctx, r, eventID, userID, *p.TeamID); err != nil {
			return teamAccess{}, err
		}
	}
	return access, nil
}

// loadGates collects what the person has not done: required forms and gated pages to confirm, and required fields of
// their own or of their team (teamID Nil: no team) still to fill. Each closes the tasks, or the team, as it says.
func loadGates(ctx context.Context, r taskAccessRepos, eventID, userID, teamID uuid.UUID) (taskAccessModel.Gates, []BlockingItem, error) {
	var gates taskAccessModel.Gates
	var items []BlockingItem
	mark := func(blocks []string) {
		for _, block := range blocks {
			if block == string(eventContentModel.BlockTasks) {
				gates.View = true
			}
		}
	}
	forms, err := r.forms.IncompleteGates(ctx, eventID, userID)
	if err != nil {
		return gates, nil, model.ErrPlatform.WithError(err).WithMessage("Failed to check required event forms").Err()
	}
	for _, form := range forms {
		blocks := make([]string, 0, len(form.Blocks))
		for _, block := range form.Blocks {
			blocks = append(blocks, string(block))
		}
		mark(blocks)
		items = append(items, BlockingItem{Kind: BlockingForm, ID: form.FormID, Title: form.Title, Blocks: blocks})
	}
	pages, err := r.pageGates.Pending(ctx, eventID, userID)
	if err != nil {
		return gates, nil, model.ErrPlatform.WithError(err).WithMessage("Failed to check pages to confirm").Err()
	}
	for _, page := range pages {
		blocks := make([]string, 0, len(page.Blocks))
		for _, block := range page.Blocks {
			blocks = append(blocks, string(block))
		}
		mark(blocks)
		items = append(items, BlockingItem{Kind: BlockingPage, ID: page.PageID, Slug: page.Slug, Title: page.Title, Blocks: blocks})
	}
	fields, err := fieldsBlocking(ctx, r.forms, r.teams, eventID, userID, teamID)
	if err != nil {
		return gates, nil, err
	}
	for _, item := range fields {
		mark(item.Blocks)
	}
	return gates, append(items, fields...), nil
}

// task decides one task of the team at the moment of the access, reading the facts after the caller took its locks.
func (a teamAccess) task(ctx context.Context, challengeID uuid.UUID) (taskAccessModel.Decision, teamChallengeRepo.AccessFacts, error) {
	facts, err := a.repos.teamChallenges.AccessFacts(ctx, a.TeamID, challengeID, a.at)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return taskAccessModel.Decision{}, facts, eventChallengeModel.ErrEventChallengeNotFound.Err()
		}
		return taskAccessModel.Decision{}, facts, model.ErrPlatform.WithError(err).WithMessage("Failed to get the task of the team").Err()
	}
	if facts.EventID != a.EventID {
		return taskAccessModel.Decision{}, facts, teamChallengeModel.ErrTeamChallengeTransition.Err()
	}
	return a.decide(facts), facts, nil
}

func (a teamAccess) decide(facts teamChallengeRepo.AccessFacts) taskAccessModel.Decision {
	return taskAccessModel.Decide(taskAccessModel.Facts{Event: a.Status, Started: a.Started, TeamPublished: facts.TeamPublished, Published: facts.Published, Detached: facts.Detached, Withdrawn: facts.Withdrawn,
		Stage: facts.Stage, PrerequisitesSolved: facts.PrerequisitesSolved, Placement: taskPlacement(facts.Place, a.at), Gates: a.Gates, Standing: a.Standing})
}

// lockStanding reads the standing again with the row of the team locked, so a decision of the jury and a hint happen one after the
// other. It runs inside the transaction of the hint (an answer gets the same from the lock of its lab, see SubmitChallenge).
func (a *teamAccess) lockStanding(ctx context.Context) error {
	team, err := a.repos.teams.StandingForShare(ctx, a.EventID, a.TeamID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to lock the standing of the event team").Err()
	}
	a.Standing = standingOf(team)
	return nil
}

// refreshStanding reads the standing again (the caller holds the lock of the team row, so a decision cannot slip in after it).
func (a *teamAccess) refreshStanding(ctx context.Context) error {
	team, err := a.repos.teams.Standing(ctx, a.EventID, a.TeamID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to read the standing of the event team").Err()
	}
	a.Standing = standingOf(team)
	return nil
}

// standingOf is what the jury decided about a team, as the rule of task access reads it.
func standingOf(team eventTeamModel.EventTeam) taskAccessModel.Standing {
	switch {
	case team.ExcludedAt != nil:
		return taskAccessModel.StandingExcluded
	case team.SuspendedAt != nil:
		return taskAccessModel.StandingSuspended
	}
	return ""
}

// taskPlacement reads the place of a big task at a moment: not open yet (at a time or by the button), after other big
// tasks the team has not finished, and closed on its own time. A task without a place says nothing.
func taskPlacement(place teamChallengeRepo.Place, now time.Time) taskAccessModel.Placement {
	opened := eventExerciseModel.EventExercise{OpenMode: place.OpenMode, OpenAt: place.OpenAt, OpenedAt: place.OpenedAt}.IsOpen(now)
	return taskAccessModel.Placement{
		Unscheduled:   place.OpenMode == eventExerciseModel.OpenNotChosen,
		NotOpen:       !opened,
		ByButton:      place.OpenMode == eventExerciseModel.OpenByButton,
		WaitsForAfter: !place.AfterDone,
		Closed:        place.CloseAt != nil && !place.CloseAt.After(now),

		HiddenBeforeOpen: place.HiddenBeforeOpen, HiddenAfterClose: place.HiddenAfterClose,
	}
}

// taskAction is what a path wants to do with a task; it picks the error a refusal is told with.
type taskAction int

const (
	actionSubmit taskAction = iota
	actionHint
	actionMachine
)

// refusal is nil when the decision allows the action, otherwise the error that path gave before the rule was one.
func refusal(d taskAccessModel.Decision, action taskAction) error {
	allowed := false
	switch action {
	case actionSubmit:
		allowed = d.CanSubmit()
	case actionHint:
		allowed = d.CanHint()
	case actionMachine:
		allowed = d.CanUseMachine()
	}
	if allowed {
		return nil
	}
	if d.Standing != "" && d.Cause == taskAccessModel.CauseNone && action != actionMachine {
		return eventTeamModel.ErrEventTeamStanding.Err()
	}
	switch d.Cause {
	case taskAccessModel.CauseNotReady, taskAccessModel.CauseNotPublished, taskAccessModel.CauseDetached, taskAccessModel.CauseNeverOpened,
		taskAccessModel.CauseStageUpcoming:
		// A task that is not shown answers every action as one that does not exist.
		return eventChallengeModel.ErrEventChallengeNotFound.Err()
	case taskAccessModel.CauseEventNotStarted, taskAccessModel.CauseEventWithdrawn, taskAccessModel.CauseEventFinished:
		return eventModel.ErrEventRuntimeNotOpen.Err()
	case taskAccessModel.CauseQuestionWithdrawn:
		return eventChallengeModel.ErrQuestionWithdrawn.Err()
	case taskAccessModel.CauseStageClosed, taskAccessModel.CauseTaskClosed:
		return eventChallengeModel.ErrEventChallengeStageClosed.Err()
	case taskAccessModel.CauseNotOpen:
		// Not open yet: it says nothing of the task, only that it is not there for the team now.
		return teamChallengeModel.ErrTeamChallengeTransition.Err()
	case taskAccessModel.CauseAfter, taskAccessModel.CauseDependency:
		return teamChallengeModel.ErrTeamChallengePrerequisites.Err()
	case taskAccessModel.CauseConfirmation:
		return participantModel.ErrEventFormRequired.Err()
	}
	// The task is open and only a confirmation for this very action is missing.
	return participantModel.ErrEventFormRequired.Err()
}

// requireTeamCapability is the gate of a team action (join, manage): the required forms and the gated pages the person has
// not confirmed, for one capability.
func requireTeamCapability(ctx context.Context, repo IRepository, eventID, userID uuid.UUID, capability eventFormModel.Capability) error {
	if err := requireEventCapability(ctx, eventFormRepo.New(repo), eventID, userID, capability); err != nil {
		return err
	}
	pages, err := eventPageGateRepo.New(repo).Pending(ctx, eventID, userID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to check pages to confirm").Err()
	}
	for _, page := range pages {
		for _, block := range page.Blocks {
			if string(block) == string(capability) {
				return participantModel.ErrEventFormRequired.Err()
			}
		}
	}
	return nil
}
