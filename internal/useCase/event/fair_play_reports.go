package event

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/cybericebox/backend/internal/authz"
	"github.com/cybericebox/backend/internal/delivery/repository/accessGrantRepo"
	"github.com/cybericebox/backend/internal/delivery/repository/participantRepo"
	"github.com/cybericebox/backend/internal/delivery/repository/postgres"
	repositoryTools "github.com/cybericebox/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/backend/internal/model"
	eventChallengeModel "github.com/cybericebox/backend/internal/model/eventChallenge"
	eventJournalModel "github.com/cybericebox/backend/internal/model/eventJournal"
	eventManagerModel "github.com/cybericebox/backend/internal/model/eventManager"
	fairPlayCaseModel "github.com/cybericebox/backend/internal/model/fairPlayCase"
	participantModel "github.com/cybericebox/backend/internal/model/participant"
	signalModel "github.com/cybericebox/backend/internal/model/signal"
	teamChallengeModel "github.com/cybericebox/backend/internal/model/teamChallenge"
)

// "Report a problem": one form for a problem (it goes to the organisers) and for an appeal against a decision (it goes to the
// jury). The platform attaches the team, the task and the state of its machines; a report gets one answer and no conversation. A report
// never opens a case by itself: a person presses "open a case".

// SendFairPlayReportInput is what the participant writes: the kind, the task they mean (a problem) and the text.
type SendFairPlayReportInput struct {
	Kind        string
	ChallengeID uuid.UUID
	Body        string
}

// FairPlayReportView is a report as an organiser or the jury reads it.
type FairPlayReportView struct {
	ID           uuid.UUID
	TeamID       uuid.UUID
	TeamName     string
	Kind         string
	ChallengeID  *uuid.UUID
	CaseID       *uuid.UUID
	Body         string
	Context      json.RawMessage
	Status       string
	Answer       string
	AnsweredBy   *uuid.UUID
	AnsweredAt   *time.Time
	OpenedCaseID *uuid.UUID
	CreatedAt    time.Time
}

// OwnFairPlayReportView is a report as the team that sent it reads it.
type OwnFairPlayReportView struct {
	ID          uuid.UUID
	Kind        string
	ChallengeID *uuid.UUID
	Body        string
	Status      string
	Answer      string
	AnsweredAt  *time.Time
	CreatedAt   time.Time
}

// SendFairPlayReport files a report of the person's team. The team, the task and the state of the machines are attached by the platform.
// A team that is suspended or excluded can report too: an appeal is exactly for that.
func (u *EventUseCase) SendFairPlayReport(ctx context.Context, eventID, userID uuid.UUID, in SendFairPlayReportInput) (OwnFairPlayReportView, error) {
	body := strings.TrimSpace(in.Body)
	if body == "" || utf8.RuneCountInString(body) > fairPlayCaseModel.MaxReportLength ||
		(in.Kind != fairPlayCaseModel.ReportProblem && in.Kind != fairPlayCaseModel.ReportAppeal) {
		return OwnFairPlayReportView{}, fairPlayCaseModel.ErrFairPlayReportInvalid.Err()
	}
	if u.uow == nil {
		return OwnFairPlayReportView{}, model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	now := time.Now().UTC()
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return OwnFairPlayReportView{}, err
	}
	defer unit.Restore()
	p, err := participantRepo.New(txRepo).Get(txCtx, eventID, userID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return OwnFairPlayReportView{}, participantModel.ErrParticipantAccessForbidden.Err()
		}
		return OwnFairPlayReportView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event participant").Err()
	}
	if p.Status != participantModel.StatusApproved || p.TeamID == nil {
		return OwnFairPlayReportView{}, participantModel.ErrParticipantNotApproved.Err()
	}
	teamID := *p.TeamID
	if _, err = txRepo.LockEventTeamForReport(txCtx, postgres.LockEventTeamForReportParams{TeamID: teamID, EventID: eventID}); err != nil {
		return OwnFairPlayReportView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to lock the team").Err()
	}
	open, err := txRepo.CountOpenFairPlayReportsOfTeam(txCtx, teamID)
	if err != nil {
		return OwnFairPlayReportView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to count the reports of the team").Err()
	}
	if int(open) >= fairPlayCaseModel.MaxOpenReports {
		return OwnFairPlayReportView{}, fairPlayCaseModel.ErrFairPlayReportLimit.Err()
	}
	params := postgres.CreateFairPlayReportParams{EventID: eventID, TeamID: teamID, AuthorID: uuid.NullUUID{UUID: userID, Valid: true}, Kind: in.Kind, Body: body, CreatedAt: now}
	if params.ID, err = uuid.NewV7(); err != nil {
		return OwnFairPlayReportView{}, err
	}
	reportContext := map[string]any{"team_id": teamID.String()}
	if in.Kind == fairPlayCaseModel.ReportAppeal {
		decided, state, appealErr := appealOf(txCtx, txRepo, eventID, teamID)
		if appealErr != nil {
			return OwnFairPlayReportView{}, model.ErrPlatform.WithError(appealErr).WithMessage("Failed to find the decision to appeal against").Err()
		}
		switch state {
		case appealNoDecision:
			return OwnFairPlayReportView{}, fairPlayCaseModel.ErrFairPlayNoDecision.Err()
		case appealSent:
			return OwnFairPlayReportView{}, fairPlayCaseModel.ErrFairPlayReportLimit.Err()
		}
		params.CaseID = uuid.NullUUID{UUID: decided.ID, Valid: true}
	}
	if in.ChallengeID != uuid.Nil {
		// Only a task the team sees now: the answer must not tell a task that is hidden from them. "No such task" and "not for you" are one error.
		access, accessErr := u.loadTeamAccess(txCtx, accessReposOn(txRepo), eventID, userID, now, participantModel.ErrParticipantAccessForbidden.Err())
		if accessErr != nil {
			return OwnFairPlayReportView{}, fairPlayCaseModel.ErrFairPlayReportInvalid.Err()
		}
		decision, _, taskErr := access.task(txCtx, in.ChallengeID)
		if taskErr != nil && !errors.Is(taskErr, eventChallengeModel.ErrEventChallengeNotFound.Err()) && !errors.Is(taskErr, teamChallengeModel.ErrTeamChallengeTransition.Err()) {
			return OwnFairPlayReportView{}, taskErr
		}
		if taskErr != nil || !decision.Listed() {
			return OwnFairPlayReportView{}, fairPlayCaseModel.ErrFairPlayReportInvalid.Err()
		}
		params.ChallengeID = uuid.NullUUID{UUID: in.ChallengeID, Valid: true}
		reportContext["challenge_id"] = in.ChallengeID.String()
		// The state of the machines the platform knows: no address, only where the stand is.
		lab, labErr := txRepo.GetEventTeamLabForChallenge(txCtx, postgres.GetEventTeamLabForChallengeParams{EventTeamID: teamID, EventChallengeID: in.ChallengeID})
		switch {
		case labErr == nil:
			reportContext["machines"] = map[string]any{"desired": lab.DesiredState, "actual": lab.ActualState, "ready": lab.RuntimeReady, "failure": lab.FailureCode}
		case repositoryTools.IsObjectNotFoundError(labErr) || errors.Is(labErr, pgx.ErrNoRows):
			reportContext["machines"] = map[string]any{"actual": "none"}
		default:
			return OwnFairPlayReportView{}, model.ErrPlatform.WithError(labErr).WithMessage("Failed to read the state of the machines").Err()
		}
	}
	if params.Context, err = json.Marshal(reportContext); err != nil {
		return OwnFairPlayReportView{}, err
	}
	if err = txRepo.CreateFairPlayReport(txCtx, params); err != nil {
		return OwnFairPlayReportView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to keep the report").Err()
	}
	if err = unit.Save(); err != nil {
		return OwnFairPlayReportView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to save the report").Err()
	}
	return OwnFairPlayReportView{ID: params.ID, Kind: in.Kind, ChallengeID: nullableUUID(params.ChallengeID), Body: body, Status: "open", CreatedAt: now}, nil
}

// ListOwnFairPlayReports is what the person's team sent and was answered.
func (u *EventUseCase) ListOwnFairPlayReports(ctx context.Context, eventID, userID uuid.UUID) ([]OwnFairPlayReportView, error) {
	p, err := u.participants.Get(ctx, eventID, userID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return nil, participantModel.ErrParticipantAccessForbidden.Err()
		}
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to get event participant").Err()
	}
	if p.TeamID == nil {
		return []OwnFairPlayReportView{}, nil
	}
	rows, err := u.repo.ListOwnFairPlayReports(ctx, postgres.ListOwnFairPlayReportsParams{EventID: eventID, TeamID: *p.TeamID})
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list the reports of the team").Err()
	}
	out := make([]OwnFairPlayReportView, 0, len(rows))
	for _, r := range rows {
		out = append(out, OwnFairPlayReportView{ID: r.ID, Kind: r.Kind, ChallengeID: nullableUUID(r.ChallengeID), Body: r.Body, Status: r.Status, Answer: r.Answer,
			AnsweredAt: timePtr(r.AnsweredAt), CreatedAt: r.CreatedAt})
	}
	return out, nil
}

// FairPlayReportFilter narrows a list; a zero value means no filter.
type FairPlayReportFilter struct {
	Kind, Status string
	TeamID       uuid.UUID
	// JuryView: a juror who is no organiser reads the appeals and the reports a case is tied to, and no other problem.
	JuryView bool
}

// ListFairPlayReports lists the reports of an event, the open and the newest first.
func (u *EventUseCase) ListFairPlayReports(ctx context.Context, eventID uuid.UUID, f FairPlayReportFilter, limit int) ([]FairPlayReportView, error) {
	if limit <= 0 || limit > MaxFairPlayCasePage {
		limit = MaxFairPlayCasePage
	}
	rows, err := u.repo.ListFairPlayReports(ctx, postgres.ListFairPlayReportsParams{EventID: eventID, Kind: f.Kind, Status: f.Status, TeamID: f.TeamID, TiedOnly: f.JuryView, RowLimit: int32(limit)})
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list the reports").Err()
	}
	out := make([]FairPlayReportView, 0, len(rows))
	for _, r := range rows {
		out = append(out, FairPlayReportView{ID: r.ID, TeamID: r.TeamID, TeamName: r.TeamName, Kind: r.Kind, ChallengeID: nullableUUID(r.ChallengeID), CaseID: nullableUUID(r.CaseID),
			Body: r.Body, Context: r.Context, Status: r.Status, Answer: r.Answer, AnsweredBy: nullableUUID(r.AnsweredBy), AnsweredAt: timePtr(r.AnsweredAt),
			OpenedCaseID: nullableUUID(r.OpenedCaseID), CreatedAt: r.CreatedAt})
	}
	return out, nil
}

func (u *EventUseCase) getFairPlayReport(ctx context.Context, repo IRepository, eventID, reportID uuid.UUID) (postgres.GetFairPlayReportRow, error) {
	r, err := repo.GetFairPlayReport(ctx, postgres.GetFairPlayReportParams{ID: reportID, EventID: eventID})
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) || errors.Is(err, pgx.ErrNoRows) {
			return r, fairPlayCaseModel.ErrFairPlayReportNotFound.Err()
		}
		return r, model.ErrPlatform.WithError(err).WithMessage("Failed to get the report").Err()
	}
	return r, nil
}

// GetFairPlayReport is one report.
func (u *EventUseCase) GetFairPlayReport(ctx context.Context, eventID, reportID uuid.UUID) (FairPlayReportView, error) {
	r, err := u.getFairPlayReport(ctx, u.repo, eventID, reportID)
	if err != nil {
		return FairPlayReportView{}, err
	}
	return FairPlayReportView{ID: r.ID, TeamID: r.TeamID, TeamName: r.TeamName, Kind: r.Kind, ChallengeID: nullableUUID(r.ChallengeID), CaseID: nullableUUID(r.CaseID),
		Body: r.Body, Context: r.Context, Status: r.Status, Answer: r.Answer, AnsweredBy: nullableUUID(r.AnsweredBy), AnsweredAt: timePtr(r.AnsweredAt),
		OpenedCaseID: nullableUUID(r.OpenedCaseID), CreatedAt: r.CreatedAt}, nil
}

// AnswerFairPlayReport gives the one answer. A problem is answered by an organiser (mayAnswerProblem), an appeal by the jury
// (mayDecide), and by another person than the one who decided the case when there is another to answer. The team is told in the same
// transaction, once.
func (u *EventUseCase) AnswerFairPlayReport(ctx context.Context, eventID, reportID uuid.UUID, answer string, by uuid.UUID, mayAnswerProblem, mayDecide bool) (FairPlayReportView, error) {
	answer = strings.TrimSpace(answer)
	if answer == "" || utf8.RuneCountInString(answer) > fairPlayCaseModel.MaxReportLength {
		return FairPlayReportView{}, fairPlayCaseModel.ErrFairPlayReportInvalid.Err()
	}
	if u.uow == nil {
		return FairPlayReportView{}, model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	now := time.Now().UTC()
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return FairPlayReportView{}, err
	}
	defer unit.Restore()
	tx := u.withTx(txRepo)
	r, err := u.getFairPlayReport(txCtx, txRepo, eventID, reportID)
	if err != nil {
		return FairPlayReportView{}, err
	}
	if r.Status != "open" {
		return FairPlayReportView{}, fairPlayCaseModel.ErrFairPlayReportAnswered.Err()
	}
	// Nobody answers a report of their own team, or an appeal about a case of their own team.
	own := []uuid.UUID{r.TeamID}
	if r.CaseID.Valid {
		caseTeams, listErr := txRepo.ListFairPlayCaseTeamIDs(txCtx, r.CaseID.UUID)
		if listErr != nil {
			return FairPlayReportView{}, model.ErrPlatform.WithError(listErr).WithMessage("Failed to list the teams of the case").Err()
		}
		for _, t := range caseTeams {
			own = append(own, t.TeamID)
		}
	}
	if err = refuseOwnTeam(txCtx, txRepo, eventID, by, own); err != nil {
		return FairPlayReportView{}, err
	}
	switch r.Kind {
	case fairPlayCaseModel.ReportAppeal:
		if !mayDecide {
			return FairPlayReportView{}, eventManagerModel.ErrEventManagementForbidden.Err()
		}
		if r.CaseID.Valid {
			if decider, derr := tx.deciderOf(txCtx, txRepo, eventID, r.CaseID.UUID); derr != nil {
				return FairPlayReportView{}, derr
			} else if decider == by {
				// Another person with the jury key (their own grant or a group's) must answer when one exists.
				other, listErr := anotherJuror(txCtx, txRepo, eventID, by, now)
				if listErr != nil {
					return FairPlayReportView{}, model.ErrPlatform.WithError(listErr).WithMessage("Failed to find the other members of the jury").Err()
				}
				if other {
					return FairPlayReportView{}, fairPlayCaseModel.ErrFairPlayAnswerBySameDecider.Err()
				}
			}
		}
	default:
		if !mayAnswerProblem {
			return FairPlayReportView{}, eventManagerModel.ErrEventManagementForbidden.Err()
		}
	}
	if _, err = txRepo.AnswerFairPlayReport(txCtx, postgres.AnswerFairPlayReportParams{ID: reportID, EventID: eventID, Answer: answer, AnsweredBy: uuid.NullUUID{UUID: by, Valid: by != uuid.Nil},
		Now: pgtype.Timestamptz{Time: now, Valid: true}}); err != nil {
		if repositoryTools.IsObjectNotFoundError(err) || errors.Is(err, pgx.ErrNoRows) {
			return FairPlayReportView{}, fairPlayCaseModel.ErrFairPlayReportAnswered.Err()
		}
		return FairPlayReportView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to keep the answer").Err()
	}
	if err = tx.journalEntry(txCtx, eventJournalModel.Entry{EventID: eventID, ActorID: by, Action: eventJournalModel.ActionReportAnswered,
		ObjectType: eventJournalModel.ObjectReport, ObjectID: reportID, Reason: answer,
		Before: eventJournalModel.Facts{"status": "open"}, After: eventJournalModel.Facts{"status": "answered", "kind": r.Kind, "team_id": r.TeamID.String()}}); err != nil {
		return FairPlayReportView{}, err
	}
	if tx.signalPublishers != nil {
		if marked, markErr := txRepo.MarkFairPlayReportNotified(txCtx, postgres.MarkFairPlayReportNotifiedParams{ID: reportID, Now: pgtype.Timestamptz{Time: now, Valid: true}}); markErr != nil {
			return FairPlayReportView{}, model.ErrPlatform.WithError(markErr).WithMessage("Failed to mark the report as told").Err()
		} else if marked > 0 {
			if err = tx.queueFairPlayNotice(txCtx, txRepo, eventID, signalModel.TypeParticipantFairPlayAnswer, []uuid.UUID{r.TeamID}, nil, answer, by); err != nil {
				return FairPlayReportView{}, err
			}
		}
	}
	if err = unit.Save(); err != nil {
		return FairPlayReportView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to save the answer").Err()
	}
	return u.GetFairPlayReport(ctx, eventID, reportID)
}

func (u *EventUseCase) deciderOf(ctx context.Context, repo IRepository, eventID, caseID uuid.UUID) (uuid.UUID, error) {
	c, err := repo.GetFairPlayCase(ctx, postgres.GetFairPlayCaseParams{ID: caseID, EventID: eventID})
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) || errors.Is(err, pgx.ErrNoRows) {
			return uuid.Nil, nil
		}
		return uuid.Nil, model.ErrPlatform.WithError(err).WithMessage("Failed to get the case").Err()
	}
	return c.DecidedBy.UUID, nil
}

// OpenFairPlayCaseFromReport opens a case of the rule "report" from a report, once; the report keeps the link. The case has the team of
// the report as its subject and the report as its only fact; nobody is told.
func (u *EventUseCase) OpenFairPlayCaseFromReport(ctx context.Context, eventID, reportID, by uuid.UUID) (FairPlayCaseDetailView, error) {
	if u.uow == nil {
		return FairPlayCaseDetailView{}, model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	now := time.Now().UTC()
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return FairPlayCaseDetailView{}, err
	}
	defer unit.Restore()
	tx := u.withTx(txRepo)
	// The report is locked first: a second call (another organiser, a double click) waits and then finds the case the first one made.
	if _, err = txRepo.LockFairPlayReport(txCtx, postgres.LockFairPlayReportParams{ID: reportID, EventID: eventID}); err != nil {
		if repositoryTools.IsObjectNotFoundError(err) || errors.Is(err, pgx.ErrNoRows) {
			return FairPlayCaseDetailView{}, fairPlayCaseModel.ErrFairPlayReportNotFound.Err()
		}
		return FairPlayCaseDetailView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to lock the report").Err()
	}
	r, err := u.getFairPlayReport(txCtx, txRepo, eventID, reportID)
	if err != nil {
		return FairPlayCaseDetailView{}, err
	}
	if r.OpenedCaseID.Valid {
		return u.GetFairPlayCase(ctx, eventID, r.OpenedCaseID.UUID)
	}
	c := fairPlayCaseModel.Case{Rule: fairPlayCaseModel.RuleReport, Level: fairPlayCaseModel.LevelCheck, Key: "report:" + reportID.String(),
		Teams: []fairPlayCaseModel.CaseTeam{{TeamID: r.TeamID, Role: fairPlayCaseModel.RoleSubject}},
		Facts: []fairPlayCaseModel.Fact{{Key: "report:" + reportID.String(), Kind: fairPlayCaseModel.FactReportFiled, ChallengeID: r.ChallengeID.UUID, At: r.CreatedAt,
			Payload: map[string]any{"report_id": reportID.String(), "kind": r.Kind}}}}
	if _, err = tx.storeFairPlayCase(txCtx, eventID, c, now); err != nil {
		return FairPlayCaseDetailView{}, err
	}
	latest, err := txRepo.GetLatestFairPlayCaseByKey(txCtx, postgres.GetLatestFairPlayCaseByKeyParams{EventID: eventID, Rule: string(c.Rule), CaseKey: c.Key})
	if err != nil {
		return FairPlayCaseDetailView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read the case").Err()
	}
	if _, err = txRepo.LinkFairPlayReportCase(txCtx, postgres.LinkFairPlayReportCaseParams{ID: reportID, EventID: eventID, CaseID: uuid.NullUUID{UUID: latest.ID, Valid: true}}); err != nil {
		return FairPlayCaseDetailView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to link the report").Err()
	}
	if err = tx.journalEntry(txCtx, eventJournalModel.Entry{EventID: eventID, ActorID: by, Action: eventJournalModel.ActionCaseOpened, ObjectType: eventJournalModel.ObjectCase, ObjectID: latest.ID,
		After: eventJournalModel.Facts{"rule": string(c.Rule), "report_id": reportID.String(), "team_id": r.TeamID.String()}}); err != nil {
		return FairPlayCaseDetailView{}, err
	}
	if err = unit.Save(); err != nil {
		return FairPlayCaseDetailView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to open the case").Err()
	}
	return u.GetFairPlayCase(ctx, eventID, latest.ID)
}

// anotherJuror reports whether a person other than by holds the jury key at the event: by their own grant, through a group, or by a
// platform grant. The evaluator reads the grants without a cache, so a grant given a moment ago counts.
func anotherJuror(ctx context.Context, repo IRepository, eventID, by uuid.UUID, now time.Time) (bool, error) {
	candidates, err := repo.ListEventJuryCandidates(ctx, eventID)
	if err != nil {
		return false, err
	}
	evaluator := authz.NewEvaluator(accessGrantRepo.New(repo), func() time.Time { return now })
	for _, id := range candidates {
		if id == by {
			continue
		}
		held, checkErr := evaluator.Check(ctx, authz.Subject{UserID: id, SignedIn: true}, authz.EventVerdictsDecide, authz.EventScope(eventID))
		if checkErr != nil {
			return false, checkErr
		}
		if held {
			return true, nil
		}
	}
	return false, nil
}

// appealState is whether a team may appeal now.
type appealState int

const (
	// appealNoDecision: no decision about the team that said anything to it ("nothing" says nothing and has nothing to appeal).
	appealNoDecision appealState = iota
	// appealSent: the latest decision has an appeal already (a revision is a new decision, an answer is the end of that one).
	appealSent
	// appealOpen: the latest decision can be appealed.
	appealOpen
)

// appealOf is the one rule of the appeal: the sending of an appeal and the button on the page of the team both read it.
func appealOf(ctx context.Context, repo IRepository, eventID, teamID uuid.UUID) (postgres.GetLatestDecidedFairPlayCaseOfTeamRow, appealState, error) {
	decided, err := repo.GetLatestDecidedFairPlayCaseOfTeam(ctx, postgres.GetLatestDecidedFairPlayCaseOfTeamParams{EventID: eventID, TeamID: teamID})
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) || errors.Is(err, pgx.ErrNoRows) {
			return decided, appealNoDecision, nil
		}
		return decided, appealNoDecision, err
	}
	sent, err := repo.CountFairPlayAppealsOfCase(ctx, postgres.CountFairPlayAppealsOfCaseParams{InTeam: teamID, InCase: decided.ID, Since: decided.DecidedAt.Time})
	if err != nil {
		return decided, appealNoDecision, err
	}
	if sent > 0 {
		return decided, appealSent, nil
	}
	return decided, appealOpen, nil
}

// canAppeal tells the page of the team whether to show the button.
func (u *EventUseCase) canAppeal(ctx context.Context, eventID, teamID uuid.UUID) (bool, error) {
	_, state, err := appealOf(ctx, u.repo, eventID, teamID)
	if err != nil {
		return false, model.ErrPlatform.WithError(err).WithMessage("Failed to find the decision to appeal against").Err()
	}
	return state == appealOpen, nil
}
