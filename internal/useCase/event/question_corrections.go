package event

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgerrcode"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/rs/zerolog/log"

	"github.com/cybericebox/backend/internal/delivery/repository/challengeAttemptRepo"
	"github.com/cybericebox/backend/internal/delivery/repository/eventConfigRepo"
	"github.com/cybericebox/backend/internal/delivery/repository/eventCorrectionRepo"
	"github.com/cybericebox/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/backend/internal/delivery/repository/eventTeamRepo"
	"github.com/cybericebox/backend/internal/delivery/repository/scoreboardRepo"
	"github.com/cybericebox/backend/internal/delivery/repository/teamChallengeRepo"
	repositoryTools "github.com/cybericebox/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/backend/internal/model"
	challengeAttemptModel "github.com/cybericebox/backend/internal/model/challengeAttempt"
	eventChallengeModel "github.com/cybericebox/backend/internal/model/eventChallenge"
	eventConfigModel "github.com/cybericebox/backend/internal/model/eventConfig"
	eventJournalModel "github.com/cybericebox/backend/internal/model/eventJournal"
	inboxUseCase "github.com/cybericebox/backend/internal/useCase/notification/inbox"
	errPkg "github.com/cybericebox/backend/pkg/err"
)

// Corrections of a broken question (owner, 2026-12-22). The truth stays what it was: the answers that were sent, the
// verdicts on them and the log of corrections. A correction appends verdicts (an accepted answer is judged again by a
// verdict that points at the correction) and rows that point at it (refunded hints, frozen points); the solved cache and
// the scores are derived again from them. Undoing a correction appends the opposite, and takes away exactly what it gave.
//
// The preview runs the whole correction in a transaction that reads one consistent moment, takes no lock on the teams and is
// rolled back, then reports how the places move. Only the confirmation takes the locks, and the preview's fingerprint must
// still be the state it sees: otherwise the organizer looks again.

// correctionPreviewLimit bounds a preview, so a slow one never holds the database.
const correctionPreviewLimit = 8 * time.Second

// CorrectionTeamChange is one team whose place or points a correction moves.
type CorrectionTeamChange struct {
	TeamID                    uuid.UUID
	TeamName                  string
	PlaceBefore, PlaceAfter   int32
	PointsBefore, PointsAfter int64
	SolvedBefore, SolvedAfter int64
}

// CorrectionPreview says what a correction does. Teams lists only the teams that change.
type CorrectionPreview struct {
	// Fingerprint is the state the preview saw; the confirmation sends it back.
	Fingerprint string
	// AttemptsJudged answers get a verdict (or lose the one the correction gave).
	AttemptsJudged int
	// TeamsNewlySolved had not solved the question and now count as having solved it; TeamsSolvedEarlier had solved it
	// later (or no longer do, when an undo takes it away: TeamsUnsolved).
	TeamsNewlySolved, TeamsSolvedEarlier, TeamsUnsolved int
	// HintsRefunded are the hints bought after the moment a team now counts as having solved the question.
	HintsRefunded int
	// TeamsInformed are the teams the message goes to: those the correction touches directly (opened a withdrawn question,
	// or got a result or hint points changed) and that see the task now. A team whose place only moved is not one of them.
	TeamsInformed int
	Teams         []CorrectionTeamChange

	// affected are the teams whose own result the correction changed (their solve, or points of a hint given back), or that
	// opened a withdrawn question; recipients are those of them the message goes to.
	affected   map[uuid.UUID]struct{}
	recipients []uuid.UUID
}

func (p *CorrectionPreview) touch(teamID uuid.UUID) {
	if p.affected == nil {
		p.affected = map[uuid.UUID]struct{}{}
	}
	p.affected[teamID] = struct{}{}
}

// QuestionCorrectionInput is a correction asked for.
type QuestionCorrectionInput struct {
	EventID, EventChallengeID uuid.UUID
	// Answer is the value accepted too (accepting an answer to a typed question).
	Answer string
	// Choice is the set of options or pairs accepted too and Variant the variant it is for (a choice or a matching).
	Choice  eventChallengeModel.Choice
	Variant *int32
	// Mode is what happens to the points of the solvers (withdrawing).
	Mode   eventChallengeModel.WithdrawMode
	Reason string
	By     uuid.UUID
	// Fingerprint is the one the preview gave (confirming).
	Fingerprint string
	// Notify tells the teams about the correction, one neutral message each person: the teams that had opened the question
	// (a withdrawal) and the teams whose own result changed. The handler turns it on unless the organizer switches it off.
	Notify bool
}

// CorrectionView is a correction done.
type CorrectionView struct {
	ID      uuid.UUID
	Preview CorrectionPreview
}

type correctionSpec struct {
	kind         eventChallengeModel.CorrectionKind
	in           QuestionCorrectionInput
	undoes       uuid.UUID
	fingerprint  string
	correctionID uuid.UUID
}

// PreviewAcceptAnswer says how the places change when one more answer is accepted. It changes nothing.
func (u *EventUseCase) PreviewAcceptAnswer(ctx context.Context, in QuestionCorrectionInput) (CorrectionPreview, error) {
	preview, _, err := u.runCorrection(ctx, correctionSpec{kind: eventChallengeModel.CorrectionAnswerAdded, in: in}, false)
	return preview, err
}

// AcceptAnswer accepts one more answer for a question: every earlier answer is judged again, and those that send it count
// as having answered at the moment they sent it.
func (u *EventUseCase) AcceptAnswer(ctx context.Context, in QuestionCorrectionInput) (CorrectionView, error) {
	preview, id, err := u.runCorrection(ctx, correctionSpec{kind: eventChallengeModel.CorrectionAnswerAdded, in: in, fingerprint: in.Fingerprint}, true)
	return CorrectionView{ID: id, Preview: preview}, err
}

// PreviewWithdrawQuestion says how the places change when a question is withdrawn.
func (u *EventUseCase) PreviewWithdrawQuestion(ctx context.Context, in QuestionCorrectionInput) (CorrectionPreview, error) {
	preview, _, err := u.runCorrection(ctx, correctionSpec{kind: eventChallengeModel.CorrectionWithdrawn, in: in}, false)
	return preview, err
}

// WithdrawQuestion takes a question out: it takes no more answers, its text stays readable, and the solvers keep their
// points (Mode keep) or nobody has any for it (Mode void).
func (u *EventUseCase) WithdrawQuestion(ctx context.Context, in QuestionCorrectionInput) (CorrectionView, error) {
	preview, id, err := u.runCorrection(ctx, correctionSpec{kind: eventChallengeModel.CorrectionWithdrawn, in: in, fingerprint: in.Fingerprint}, true)
	return CorrectionView{ID: id, Preview: preview}, err
}

// PreviewUndoCorrection says how the places change when a correction is undone.
func (u *EventUseCase) PreviewUndoCorrection(ctx context.Context, in QuestionCorrectionInput, correctionID uuid.UUID) (CorrectionPreview, error) {
	preview, _, err := u.runCorrection(ctx, correctionSpec{kind: eventChallengeModel.CorrectionUndone, in: in, undoes: correctionID}, false)
	return preview, err
}

// UndoCorrection undoes a correction that stands. Nothing is deleted: an entry that points at it is appended, and the
// verdicts it gave are taken back by verdicts of their own.
func (u *EventUseCase) UndoCorrection(ctx context.Context, in QuestionCorrectionInput, correctionID uuid.UUID) (CorrectionView, error) {
	preview, id, err := u.runCorrection(ctx, correctionSpec{kind: eventChallengeModel.CorrectionUndone, in: in, undoes: correctionID, fingerprint: in.Fingerprint}, true)
	return CorrectionView{ID: id, Preview: preview}, err
}

// ListQuestionCorrections is the log of corrections of an event, newest first; a question narrows it.
func (u *EventUseCase) ListQuestionCorrections(ctx context.Context, eventID uuid.UUID, eventChallengeID *uuid.UUID) ([]eventChallengeModel.Correction, error) {
	list, err := eventCorrectionRepo.New(u.repo).List(ctx, eventID, eventChallengeID)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list corrections").Err()
	}
	return list, nil
}

type correctionTarget struct {
	teamID, teamChallengeID uuid.UUID
	attempts                []eventCorrectionRepo.Attempt
}

type correctionPlan struct {
	challenge eventCorrectionRepo.Challenge
	answer    eventChallengeModel.SnapshotAnswer
	// value is the answer accepted too, as compared (the stored form of AcceptedChoice for a choice).
	value   string
	targets []correctionTarget
	// withdrawal is the correction an undo takes back.
	target eventChallengeModel.Correction
	// openers are the teams that opened the question (a withdrawal tells them).
	openers []uuid.UUID
}

// correctionPreviews lets one preview of an event run at a time: a preview ranks every team twice, and a double click or two
// organizers must not pile them up on the database. Per process: a second instance has its own, and the limit of time below
// bounds each of them.
var correctionPreviews = &previewGate{running: map[uuid.UUID]struct{}{}}

type previewGate struct {
	mu      sync.Mutex
	running map[uuid.UUID]struct{}
}

func (g *previewGate) enter(eventID uuid.UUID) (leave func(), ok bool) {
	g.mu.Lock()
	defer g.mu.Unlock()
	if _, busy := g.running[eventID]; busy {
		return nil, false
	}
	g.running[eventID] = struct{}{}
	return func() {
		g.mu.Lock()
		delete(g.running, eventID)
		g.mu.Unlock()
	}, true
}

// previewTimedOut: the database stopped the statement at the limit of the preview, or the request ran out of time.
func previewTimedOut(err error) bool {
	var pgErr *pgconn.PgError
	return errors.Is(err, context.DeadlineExceeded) || (errors.As(err, &pgErr) && pgErr.Code == pgerrcode.QueryCanceled) ||
		strings.Contains(err.Error(), "statement timeout")
}

func (u *EventUseCase) runCorrection(ctx context.Context, spec correctionSpec, commit bool) (CorrectionPreview, uuid.UUID, error) {
	if commit {
		return u.runCorrectionOnce(ctx, spec, true)
	}
	leave, ok := correctionPreviews.enter(spec.in.EventID)
	if !ok {
		return CorrectionPreview{}, uuid.Nil, eventChallengeModel.ErrCorrectionPreviewBusy.WithDetail(errPkg.DetailRetryAfterSeconds, int64(2)).Err()
	}
	defer leave()
	ctx, cancel := context.WithTimeout(ctx, correctionPreviewLimit+2*time.Second)
	defer cancel()
	preview, id, err := u.runCorrectionOnce(ctx, spec, false)
	if err != nil && previewTimedOut(err) {
		return CorrectionPreview{}, uuid.Nil, eventChallengeModel.ErrCorrectionPreviewTooSlow.WithDetail(errPkg.DetailRetryAfterSeconds, int64(10)).Err()
	}
	return preview, id, err
}

func (u *EventUseCase) runCorrectionOnce(ctx context.Context, spec correctionSpec, commit bool) (CorrectionPreview, uuid.UUID, error) {
	if u.uow == nil {
		return CorrectionPreview{}, uuid.Nil, model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	if commit {
		if err := eventChallengeModel.ValidateReason(spec.in.Reason); err != nil {
			return CorrectionPreview{}, uuid.Nil, err
		}
		if spec.fingerprint == "" {
			return CorrectionPreview{}, uuid.Nil, eventChallengeModel.ErrCorrectionChanged.Err()
		}
	}
	now := time.Now()
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return CorrectionPreview{}, uuid.Nil, err
	}
	defer unit.Restore()
	corrections := eventCorrectionRepo.New(txRepo)
	if !commit {
		if err = corrections.ReadSnapshot(txCtx, correctionPreviewLimit); err != nil {
			return CorrectionPreview{}, uuid.Nil, model.ErrPlatform.WithError(err).WithMessage("Failed to start the preview").Err()
		}
	}
	challengeID := spec.in.EventChallengeID
	if spec.kind == eventChallengeModel.CorrectionUndone {
		target, getErr := corrections.Get(txCtx, spec.in.EventID, spec.undoes)
		if getErr != nil {
			if repositoryTools.IsObjectNotFoundError(getErr) {
				return CorrectionPreview{}, uuid.Nil, eventChallengeModel.ErrCorrectionNotFound.Err()
			}
			return CorrectionPreview{}, uuid.Nil, model.ErrPlatform.WithError(getErr).WithMessage("Failed to get correction").Err()
		}
		challengeID = target.EventChallengeID
		spec.in.EventChallengeID = challengeID
	}
	// The first reading takes no lock, for the confirmation as for the preview: the question is held, and the teams are
	// locked, only for the writing.
	plan, err := u.planCorrection(txCtx, txRepo, corrections, spec, true)
	if err != nil {
		return CorrectionPreview{}, uuid.Nil, err
	}
	if commit {
		if _, err = corrections.Lock(txCtx, spec.in.EventID, challengeID); err != nil {
			return CorrectionPreview{}, uuid.Nil, model.ErrPlatform.WithError(err).WithMessage("Failed to lock the question").Err()
		}
		// Only the confirmation locks the teams, in one order (their lab, then the question), and then looks again: what
		// it is about to change must be what the preview saw.
		if err = lockCorrectionTargets(txCtx, txRepo, spec.in.EventID, challengeID, plan.targets); err != nil {
			return CorrectionPreview{}, uuid.Nil, err
		}
		if plan, err = u.planCorrection(txCtx, txRepo, corrections, spec, false); err != nil {
			return CorrectionPreview{}, uuid.Nil, err
		}
	}
	scores := scoreboardRepo.New(txRepo)
	before, err := scores.List(txCtx, spec.in.EventID, scoreboardRepo.Cut{})
	if err != nil {
		return CorrectionPreview{}, uuid.Nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list event scoreboard").Err()
	}
	fingerprint := correctionFingerprint(spec, before, plan)
	if commit && fingerprint != spec.fingerprint {
		return CorrectionPreview{}, uuid.Nil, eventChallengeModel.ErrCorrectionChanged.Err()
	}
	preview := CorrectionPreview{Fingerprint: fingerprint}
	id, err := uuid.NewV7()
	if err != nil {
		return CorrectionPreview{}, uuid.Nil, model.ErrPlatform.WithError(err).WithMessage("Failed to create a correction id").Err()
	}
	if err = u.applyCorrection(txCtx, txRepo, corrections, spec, plan, id, now, &preview); err != nil {
		return CorrectionPreview{}, uuid.Nil, err
	}
	after, err := scores.List(txCtx, spec.in.EventID, scoreboardRepo.Cut{})
	if err != nil {
		return CorrectionPreview{}, uuid.Nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list event scoreboard").Err()
	}
	preview.Teams = correctionChanges(before, after)
	if preview.recipients, err = u.correctionRecipients(txCtx, txRepo, spec.in.EventID, plan.challenge.ID, preview.affected, now); err != nil {
		return CorrectionPreview{}, uuid.Nil, err
	}
	preview.TeamsInformed = len(preview.recipients)
	if !commit {
		return preview, uuid.Nil, nil
	}
	if err = u.journalCorrection(txCtx, spec, plan, id, preview); err != nil {
		return CorrectionPreview{}, uuid.Nil, err
	}
	if err = unit.Save(); err != nil {
		return CorrectionPreview{}, uuid.Nil, model.ErrPlatform.WithError(err).WithMessage("Failed to save the correction").Err()
	}
	u.wakeLabLifecycle(ctx)
	if spec.in.Notify {
		u.tellTeamsOfCorrection(ctx, spec, plan, id, preview, now)
	}
	return preview, id, nil
}

// journalCorrection logs the correction in the transaction that makes it: who, when, which question, what it did, and the
// reason (which is required). The accepted value itself is not a fact of the log.
func (u *EventUseCase) journalCorrection(ctx context.Context, spec correctionSpec, plan correctionPlan, id uuid.UUID, preview CorrectionPreview) error {
	action := eventJournalModel.ActionQuestionAnswerAdded
	facts := eventJournalModel.Facts{"correction_id": id, "answers_judged": preview.AttemptsJudged, "teams_newly_solved": preview.TeamsNewlySolved, "hints_refunded": preview.HintsRefunded}
	switch spec.kind {
	case eventChallengeModel.CorrectionWithdrawn:
		action = eventJournalModel.ActionQuestionWithdrawn
		mode := "keep"
		if spec.in.Mode == eventChallengeModel.WithdrawVoid {
			mode = "void"
		}
		facts = eventJournalModel.Facts{"correction_id": id, "points": mode, "teams_informed": preview.TeamsInformed}
	case eventChallengeModel.CorrectionUndone:
		action = eventJournalModel.ActionQuestionCorrectionUndone
		facts = eventJournalModel.Facts{"correction_id": id, "undoes_id": spec.undoes, "answers_judged": preview.AttemptsJudged, "teams_unsolved": preview.TeamsUnsolved}
	}
	var named struct {
		Name string `json:"name"`
	}
	_ = json.Unmarshal(plan.challenge.Snapshot, &named)
	return u.journalEntry(ctx, eventJournalModel.Entry{EventID: spec.in.EventID, ActorID: spec.in.By, Action: action, ObjectType: eventJournalModel.ObjectChallenge,
		ObjectID: plan.challenge.ID, ObjectLabel: truncateRunes(named.Name, 200), After: facts, Reason: strings.TrimSpace(spec.in.Reason)})
}

// tellTeamsOfCorrection sends the message about a correction, once, to the people of the teams it touches. It is best-effort:
// the correction is made, so a failure to tell is logged, not returned.
func (u *EventUseCase) tellTeamsOfCorrection(ctx context.Context, spec correctionSpec, plan correctionPlan, id uuid.UUID, preview CorrectionPreview, now time.Time) {
	if u.correctionInbox == nil || len(preview.recipients) == 0 {
		return
	}
	fail := func(err error) {
		log.Error().Err(err).Str("event_id", spec.in.EventID.String()).Str("correction_id", id.String()).Msg("Failed to tell the teams about a correction")
	}
	members, err := eventCorrectionRepo.New(u.repo).Members(ctx, spec.in.EventID, preview.recipients)
	if err != nil {
		fail(err)
		return
	}
	e, err := u.events.GetByID(ctx, spec.in.EventID)
	if err != nil {
		fail(err)
		return
	}
	var named struct {
		Name string `json:"name"`
	}
	_ = json.Unmarshal(plan.challenge.Snapshot, &named)
	if err = u.correctionInbox.QuestionCorrected(ctx, inboxUseCase.QuestionCorrection{EventID: e.ID, EventName: e.Name, EventTag: e.Tag, EventURL: u.eventURL(e.Tag),
		TaskName: named.Name, CorrectionID: id, UserIDs: members, At: now}); err != nil {
		fail(err)
	}
}

// correctionRecipients keeps of the affected teams those the message may go to: a team that is shown in the results (not
// hidden, not the moderators) and for which the task is on the board with its questions listed. A team that cannot see the
// task must not learn its name, and a team that only changed places is not told at all.
func (u *EventUseCase) correctionRecipients(ctx context.Context, repo IRepository, eventID, challengeID uuid.UUID, affected map[uuid.UUID]struct{}, at time.Time) ([]uuid.UUID, error) {
	if len(affected) == 0 {
		return nil, nil
	}
	event, err := eventRepo.New(repo).GetByID(ctx, eventID)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to get event lifecycle").Err()
	}
	teams, challenges, access := eventTeamRepo.New(repo), teamChallengeRepo.New(repo), teamAccess{EventID: eventID, Event: event, Status: event.Lifecycle.Status(at), at: at}
	ids := make([]uuid.UUID, 0, len(affected))
	for teamID := range affected {
		ids = append(ids, teamID)
	}
	sort.Slice(ids, func(a, b int) bool { return ids[a].String() < ids[b].String() })
	out := make([]uuid.UUID, 0, len(ids))
	for _, teamID := range ids {
		visible, visErr := teams.Visible(ctx, eventID, teamID)
		if visErr != nil {
			if repositoryTools.IsObjectNotFoundError(visErr) {
				continue
			}
			return nil, model.ErrPlatform.WithError(visErr).WithMessage("Failed to check the team is shown").Err()
		}
		if !visible {
			continue
		}
		facts, factsErr := challenges.AccessFacts(ctx, teamID, challengeID, at)
		if factsErr != nil {
			if repositoryTools.IsObjectNotFoundError(factsErr) {
				continue
			}
			return nil, model.ErrPlatform.WithError(factsErr).WithMessage("Failed to get the task of the team").Err()
		}
		if decision := access.decide(facts); decision.Listed() && decision.QuestionsListed() {
			out = append(out, teamID)
		}
	}
	return out, nil
}

func truncateRunes(s string, n int) string {
	if r := []rune(s); len(r) > n {
		return string(r[:n])
	}
	return s
}

// planCorrection reads what the correction is about and refuses what it cannot be applied to.
func (u *EventUseCase) planCorrection(ctx context.Context, repo IRepository, corrections *eventCorrectionRepo.Repository, spec correctionSpec, snapshot bool) (correctionPlan, error) {
	var plan correctionPlan
	// The confirmation holds the question for an update (an answer or a hint in flight finishes first, later ones wait); a
	// preview only reads it.
	read := corrections.Lock
	if snapshot {
		read = corrections.Read
	}
	challenge, err := read(ctx, spec.in.EventID, spec.in.EventChallengeID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return plan, eventChallengeModel.ErrEventChallengeNotFound.Err()
		}
		return plan, model.ErrPlatform.WithError(err).WithMessage("Failed to lock the question").Err()
	}
	plan.challenge = challenge
	_, withdrawn, err := corrections.StandingWithdrawal(ctx, challenge.ID)
	if err != nil {
		return plan, model.ErrPlatform.WithError(err).WithMessage("Failed to read the withdrawal").Err()
	}
	switch spec.kind {
	case eventChallengeModel.CorrectionAnswerAdded:
		return u.planAcceptAnswer(ctx, corrections, plan, spec, withdrawn)
	case eventChallengeModel.CorrectionWithdrawn:
		if withdrawn || !spec.in.Mode.Valid() {
			if !spec.in.Mode.Valid() {
				return plan, eventChallengeModel.ErrWithdrawModeInvalid.Err()
			}
			return plan, eventChallengeModel.ErrCorrectionNotApplicable.Err()
		}
		plan.openers, err = corrections.Openers(ctx, challenge.ID)
		if err != nil {
			return plan, model.ErrPlatform.WithError(err).WithMessage("Failed to list the teams that opened the question").Err()
		}
		for _, teamID := range plan.openers {
			plan.targets = append(plan.targets, correctionTarget{teamID: teamID})
		}
		return plan, nil
	default:
		target, getErr := corrections.Get(ctx, spec.in.EventID, spec.undoes)
		if getErr != nil {
			if repositoryTools.IsObjectNotFoundError(getErr) {
				return plan, eventChallengeModel.ErrCorrectionNotFound.Err()
			}
			return plan, model.ErrPlatform.WithError(getErr).WithMessage("Failed to get correction").Err()
		}
		if !target.Standing || target.Kind == eventChallengeModel.CorrectionUndone {
			return plan, eventChallengeModel.ErrCorrectionNotApplicable.Err()
		}
		plan.target = target
		if target.Kind == eventChallengeModel.CorrectionAnswerAdded {
			judged, listErr := corrections.DecisionsOf(ctx, target.ID)
			if listErr != nil {
				return plan, model.ErrPlatform.WithError(listErr).WithMessage("Failed to list the verdicts of the correction").Err()
			}
			plan.targets = groupByTeamChallenge(judged)
		}
		if target.Kind == eventChallengeModel.CorrectionWithdrawn {
			// The teams that were told of the withdrawal are told that it is taken back.
			if plan.openers, err = corrections.Openers(ctx, challenge.ID); err != nil {
				return plan, model.ErrPlatform.WithError(err).WithMessage("Failed to list the teams that opened the question").Err()
			}
		}
		return plan, nil
	}
}

func (u *EventUseCase) planAcceptAnswer(ctx context.Context, corrections *eventCorrectionRepo.Repository, plan correctionPlan, spec correctionSpec, withdrawn bool) (correctionPlan, error) {
	var holder struct {
		Answer *eventChallengeModel.SnapshotAnswer `json:"answer"`
	}
	if json.Unmarshal(plan.challenge.Snapshot, &holder) != nil || holder.Answer == nil || holder.Answer.Reviewed || withdrawn {
		return plan, eventChallengeModel.ErrCorrectionNotApplicable.Err()
	}
	if eventChallengeModel.IsChoice(holder.Answer.Type) {
		return u.planAcceptChoice(ctx, corrections, plan, spec)
	}
	value := strings.TrimSpace(spec.in.Answer)
	if value == "" || len(value) > eventChallengeModel.MaxCorrectionAnswerBytes {
		return plan, eventChallengeModel.ErrCorrectionAnswerInvalid.Err()
	}
	plan.answer, plan.value = *holder.Answer, value
	different, expected, err := corrections.ExpectedValues(ctx, plan.challenge.ID)
	if err != nil {
		return plan, model.ErrPlatform.WithError(err).WithMessage("Failed to read the expected answers").Err()
	}
	// Teams that hold different answers (a lab gives each its own) cannot share an answer accepted for all.
	if different > 1 || plan.answer.Matches(expected, value, value) {
		return plan, eventChallengeModel.ErrCorrectionNotApplicable.Err()
	}
	standing, err := corrections.StandingAnswers(ctx, plan.challenge.ID)
	if err != nil {
		return plan, model.ErrPlatform.WithError(err).WithMessage("Failed to read the accepted answers").Err()
	}
	for _, accepted := range standing {
		if plan.answer.Matches(accepted.Value, value, value) {
			return plan, eventChallengeModel.ErrCorrectionNotApplicable.Err()
		}
	}
	attempts, err := corrections.AttemptsToRejudge(ctx, plan.challenge.ID, value)
	if err != nil {
		return plan, model.ErrPlatform.WithError(err).WithMessage("Failed to list the answers to judge again").Err()
	}
	matching := make([]eventCorrectionRepo.Attempt, 0)
	for _, attempt := range attempts {
		if plan.answer.Matches(value, strings.TrimSpace(attempt.Answer), attempt.Answer) {
			matching = append(matching, attempt)
		}
	}
	plan.targets = groupByTeamChallenge(matching)
	return plan, nil
}

// planAcceptChoice plans one more right set of options or pairs for one variant. It adds beside the key: what was
// right stays right, so no result goes down.
func (u *EventUseCase) planAcceptChoice(ctx context.Context, corrections *eventCorrectionRepo.Repository, plan correctionPlan, spec correctionSpec) (correctionPlan, error) {
	invalid := eventChallengeModel.ErrCorrectionAnswerInvalid.Err()
	if spec.in.Variant == nil || spec.in.Choice.Empty() || spec.in.Choice.TooLong() {
		return plan, invalid
	}
	variants, err := corrections.Variants(ctx, plan.challenge.ID)
	if err != nil {
		return plan, model.ErrPlatform.WithError(err).WithMessage("Failed to read the variants of the question").Err()
	}
	index := slices.IndexFunc(variants, func(v eventCorrectionRepo.Variant) bool { return v.Index == *spec.in.Variant })
	if index < 0 {
		return plan, invalid
	}
	variant := variants[index]
	plan.answer = eventChallengeModel.AnswerOfSnapshot(variant.Snapshot)
	canonical, err := plan.answer.CanonicalChoice(spec.in.Choice)
	if err != nil {
		return plan, invalid
	}
	// What the key accepts already needs no correction.
	already, _, err := plan.answer.Judge(variant.AnswerKey, "", canonical, canonical)
	if err != nil {
		return plan, model.ErrPlatform.WithError(err).WithMessage("Failed to judge the answer").Err()
	}
	if already {
		return plan, eventChallengeModel.ErrCorrectionNotApplicable.Err()
	}
	accepted := eventChallengeModel.AcceptedChoice{Variant: variant.Index}
	if err = json.Unmarshal([]byte(canonical), &accepted.Choice); err != nil {
		return plan, model.ErrPlatform.WithError(err).WithMessage("Failed to read the choice").Err()
	}
	if plan.value, err = accepted.Value(); err != nil {
		return plan, model.ErrPlatform.WithError(err).WithMessage("Failed to encode the choice").Err()
	}
	standing, err := corrections.StandingAnswers(ctx, plan.challenge.ID)
	if err != nil {
		return plan, model.ErrPlatform.WithError(err).WithMessage("Failed to read the accepted answers").Err()
	}
	if slices.ContainsFunc(standing, func(s eventCorrectionRepo.StandingAnswer) bool { return s.Value == plan.value }) {
		return plan, eventChallengeModel.ErrCorrectionNotApplicable.Err()
	}
	attempts, err := corrections.AttemptsToRejudge(ctx, plan.challenge.ID, canonical)
	if err != nil {
		return plan, model.ErrPlatform.WithError(err).WithMessage("Failed to list the answers to judge again").Err()
	}
	matching := make([]eventCorrectionRepo.Attempt, 0)
	for _, attempt := range attempts {
		if accepted.Accepts(attempt.Variant, attempt.Answer) {
			matching = append(matching, attempt)
		}
	}
	plan.targets = groupByTeamChallenge(matching)
	return plan, nil
}

// groupByTeamChallenge groups answers by team challenge, in the order the locks are taken.
func groupByTeamChallenge(attempts []eventCorrectionRepo.Attempt) []correctionTarget {
	index := map[uuid.UUID]int{}
	var out []correctionTarget
	for _, attempt := range attempts {
		i, found := index[attempt.TeamChallengeID]
		if !found {
			i = len(out)
			index[attempt.TeamChallengeID] = i
			out = append(out, correctionTarget{teamID: attempt.TeamID, teamChallengeID: attempt.TeamChallengeID})
		}
		out[i].attempts = append(out[i].attempts, attempt)
	}
	sort.Slice(out, func(a, b int) bool { return out[a].teamChallengeID.String() < out[b].teamChallengeID.String() })
	return out
}

// lockCorrectionTargets locks the labs and the team challenges a correction is about to change, teams in the order of their
// ids, as nothing else locks more than one team.
func lockCorrectionTargets(ctx context.Context, repo IRepository, eventID, challengeID uuid.UUID, targets []correctionTarget) error {
	ordered := append([]correctionTarget(nil), targets...)
	sort.Slice(ordered, func(a, b int) bool { return ordered[a].teamID.String() < ordered[b].teamID.String() })
	attempts := challengeAttemptRepo.New(repo)
	for _, target := range ordered {
		if _, err := lockChallengeLabInTransaction(ctx, repo, target.teamID, challengeID); err != nil {
			return err
		}
		if _, err := attempts.LockTeamChallenge(ctx, eventID, target.teamID, challengeID); err != nil && !repositoryTools.IsObjectNotFoundError(err) {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to lock team challenge").Err()
		}
	}
	return nil
}

// correctionFingerprint is the state a preview saw: the standing of the teams, the answers the correction is about and the
// corrections that stand.
func correctionFingerprint(spec correctionSpec, before []scoreboardRepo.Entry, plan correctionPlan) string {
	h := sha256.New()
	fmt.Fprintf(h, "%d|%s|%s|%s|%d\n", spec.kind, plan.challenge.ID, plan.value, spec.undoes, spec.in.Mode)
	for _, row := range before {
		fmt.Fprintf(h, "t|%s|%d|%d\n", row.TeamID, row.Points, row.Solved)
	}
	var ids []string
	for _, target := range plan.targets {
		ids = append(ids, "c|"+target.teamChallengeID.String())
		for _, attempt := range target.attempts {
			ids = append(ids, "a|"+attempt.ID.String())
		}
	}
	sort.Strings(ids)
	for _, id := range ids {
		fmt.Fprintln(h, id)
	}
	return hex.EncodeToString(h.Sum(nil))
}

// correctionChanges lists the teams whose place or points differ between two readings of the scoreboard.
func correctionChanges(before, after []scoreboardRepo.Entry) []CorrectionTeamChange {
	type row struct {
		place          int32
		points, solved int64
		name           string
	}
	index := func(entries []scoreboardRepo.Entry) map[uuid.UUID]row {
		out := make(map[uuid.UUID]row, len(entries))
		for i, entry := range entries {
			out[entry.TeamID] = row{place: int32(i + 1), points: entry.Points, solved: entry.Solved, name: entry.TeamName}
		}
		return out
	}
	was, now := index(before), index(after)
	changes := make([]CorrectionTeamChange, 0)
	for _, entry := range after {
		a, b := was[entry.TeamID], now[entry.TeamID]
		if a.place != b.place || a.points != b.points || a.solved != b.solved {
			changes = append(changes, CorrectionTeamChange{TeamID: entry.TeamID, TeamName: entry.TeamName, PlaceBefore: a.place, PlaceAfter: b.place,
				PointsBefore: a.points, PointsAfter: b.points, SolvedBefore: a.solved, SolvedAfter: b.solved})
		}
	}
	return changes
}

// applyCorrection writes the correction and everything it changes. It runs for the preview as well, in a transaction that is
// rolled back.
func (u *EventUseCase) applyCorrection(ctx context.Context, repo IRepository, corrections *eventCorrectionRepo.Repository, spec correctionSpec, plan correctionPlan, id uuid.UUID, now time.Time, preview *CorrectionPreview) error {
	reason := strings.TrimSpace(spec.in.Reason)
	if reason == "" {
		reason = "preview"
	}
	by := spec.in.By
	entry := eventChallengeModel.Correction{ID: id, EventID: spec.in.EventID, EventChallengeID: plan.challenge.ID, Kind: spec.kind, Reason: reason, CreatedBy: by, CreatedAt: now}
	switch spec.kind {
	case eventChallengeModel.CorrectionAnswerAdded:
		entry.Answer = plan.value
	case eventChallengeModel.CorrectionWithdrawn:
		entry.Mode = spec.in.Mode
	default:
		entry.UndoesID = spec.undoes
	}
	if err := corrections.Create(ctx, entry); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to record the correction").Err()
	}
	switch spec.kind {
	case eventChallengeModel.CorrectionWithdrawn:
		if spec.in.Mode == eventChallengeModel.WithdrawKeep {
			if err := corrections.FreezePoints(ctx, id, spec.in.EventID, plan.challenge.ID); err != nil {
				return model.ErrPlatform.WithError(err).WithMessage("Failed to keep the points of the solvers").Err()
			}
		}
		for _, teamID := range plan.openers {
			preview.touch(teamID)
		}
		return recordScoreboardRecalculation(ctx, repo, spec.in.EventID)
	case eventChallengeModel.CorrectionUndone:
		if plan.target.Kind != eventChallengeModel.CorrectionAnswerAdded {
			for _, teamID := range plan.openers {
				preview.touch(teamID)
			}
			return recordScoreboardRecalculation(ctx, repo, spec.in.EventID)
		}
	}
	decision := challengeAttemptModel.DecisionAccepted
	if spec.kind == eventChallengeModel.CorrectionUndone {
		decision = challengeAttemptModel.DecisionAutomatic
	}
	config, err := eventConfigRepo.New(repo).Get(ctx, spec.in.EventID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event config").Err()
	}
	attempts := challengeAttemptRepo.New(repo)
	for _, target := range plan.targets {
		before, getErr := teamChallengeRepo.New(repo).Get(ctx, target.teamID, plan.challenge.ID)
		if getErr != nil {
			return model.ErrPlatform.WithError(getErr).WithMessage("Failed to get team challenge").Err()
		}
		for _, attempt := range target.attempts {
			verdict, verdictErr := challengeAttemptModel.NewManualDecision(attempt.ID, decision, reason, by, now)
			if verdictErr != nil {
				return verdictErr
			}
			if err = attempts.RecordCorrectionDecision(ctx, verdict, id); err != nil {
				return model.ErrPlatform.WithError(err).WithMessage("Failed to record challenge attempt decision").Err()
			}
			preview.AttemptsJudged++
		}
		effective, effErr := attempts.EffectiveSolvedAt(ctx, target.teamChallengeID)
		if effErr != nil {
			return model.ErrPlatform.WithError(effErr).WithMessage("Failed to calculate challenge result").Err()
		}
		var award *int32
		if effective.Solved {
			if award, err = fixedAward(ctx, attempts, target.teamChallengeID, effective.SolvedAt); err != nil {
				return model.ErrPlatform.WithError(err).WithMessage("Failed to calculate challenge award").Err()
			}
		}
		if _, _, err = attempts.RefreshSolvedProjectionValue(ctx, target.teamChallengeID, effective, award); err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to recalculate challenge result").Err()
		}
		movedEarlier := effective.Solved && before.SolvedAt != nil && effective.SolvedAt.Before(*before.SolvedAt)
		movedLater := effective.Solved && before.SolvedAt != nil && effective.SolvedAt.After(*before.SolvedAt)
		if award != nil && (movedEarlier || movedLater) {
			if err = corrections.SetSolveAward(ctx, target.teamChallengeID, *award); err != nil {
				return model.ErrPlatform.WithError(err).WithMessage("Failed to set the award of the solve").Err()
			}
		}
		if effective.Solved != (before.SolvedAt != nil) || movedEarlier || movedLater {
			preview.touch(target.teamID)
		}
		switch {
		case effective.Solved && before.SolvedAt == nil:
			preview.TeamsNewlySolved++
		case movedEarlier:
			preview.TeamsSolvedEarlier++
		case !effective.Solved && before.SolvedAt != nil:
			preview.TeamsUnsolved++
		}
		if effective.Solved && spec.kind == eventChallengeModel.CorrectionAnswerAdded && config.HintChargeMode == eventConfigModel.HintChargeBalance {
			unlocks, listErr := corrections.UnlocksAfter(ctx, target.teamChallengeID, effective.SolvedAt)
			if listErr != nil {
				return model.ErrPlatform.WithError(listErr).WithMessage("Failed to list the hints bought after the solve").Err()
			}
			for _, unlock := range unlocks {
				if err = corrections.RefundHint(ctx, id, target.teamChallengeID, unlock.HintID); err != nil {
					return model.ErrPlatform.WithError(err).WithMessage("Failed to refund a hint").Err()
				}
				preview.HintsRefunded++
				preview.touch(target.teamID)
			}
		}
		if effective.Solved != (before.SolvedAt != nil) {
			// What opens after a solve opens now; what an unsolved question held closes again by the usual rule.
			if err = u.requestLabAccessSyncInTransaction(ctx, repo, target.teamID, now); err != nil {
				return err
			}
			if effective.Solved {
				if _, err = completeLabInTransaction(ctx, repo, target.teamID, plan.challenge.ID, now); err != nil {
					return err
				}
			}
		}
	}
	return recordScoreboardRecalculation(ctx, repo, spec.in.EventID)
}
