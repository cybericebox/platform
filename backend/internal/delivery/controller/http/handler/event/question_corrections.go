package event

import (
	"errors"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
	eventManagerModel "github.com/cybericebox/platform/backend/internal/model/eventManager"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	"github.com/cybericebox/platform/backend/internal/model/usertext"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
)

// choiceMatchDTO is one pair of a matching table.
type choiceMatchDTO struct {
	Left  uuid.UUID `json:"Left"`
	Right uuid.UUID `json:"Right"`
}

// choiceDTO is a set of items of a choice (Options) or of a matching table (Matches).
type choiceDTO struct {
	Options []uuid.UUID      `json:"Options"`
	Matches []choiceMatchDTO `json:"Matches"`
}

func (c choiceDTO) toChoice() eventChallengeModel.Choice {
	out := eventChallengeModel.Choice{Options: c.Options}
	for _, m := range c.Matches {
		out.Matches = append(out.Matches, eventChallengeModel.Match{Left: m.Left, Right: m.Right})
	}
	return out
}

func toChoiceDTO(c eventChallengeModel.Choice) choiceDTO {
	out := choiceDTO{Options: append([]uuid.UUID{}, c.Options...), Matches: make([]choiceMatchDTO, 0, len(c.Matches))}
	for _, m := range c.Matches {
		out.Matches = append(out.Matches, choiceMatchDTO{Left: m.Left, Right: m.Right})
	}
	return out
}

// questionCorrectionRequest asks for, or confirms, a correction of a broken question. Kind: "answer" accepts Answer too
// (a typed question) or the set Choice of the variant VariantIndex (a choice or a matching question; it is added beside
// the key, what was right stays right), "withdraw" takes the question out (Mode: "keep" the points of the solvers, "void" nobody has them), "undo" undoes the
// correction CorrectionID. The preview needs no Reason; the confirmation needs the Reason and the Fingerprint of the preview.
type questionCorrectionRequest struct {
	ChallengeID uuid.UUID `json:"ChallengeID"`
	// AttemptID (Kind answer, with an empty Answer) accepts what that attempt sent, without the caller sending the text.
	AttemptID    uuid.UUID `json:"AttemptID"`
	Kind         string    `json:"Kind" enums:"answer,withdraw,undo"`
	Answer       string    `json:"Answer"`
	Choice       choiceDTO `json:"Choice"`
	VariantIndex *int32    `json:"VariantIndex"`
	Mode         string    `json:"Mode" enums:"keep,void"`
	CorrectionID uuid.UUID `json:"CorrectionID"`
	Reason       string    `json:"Reason"`
	Fingerprint  string    `json:"Fingerprint"`
	// Notify (confirmation only; default true) sends the teams one neutral message about the correction: the teams that had
	// opened a withdrawn question and the teams whose own result changed. false sends nothing.
	Notify *bool `json:"Notify"`
}

type correctionTeamChangeResponse struct {
	// Moderators: the team is the hidden team of the organisers.
	Moderators   bool      `json:"Moderators"`
	TeamID       uuid.UUID `json:"TeamID"`
	TeamName     string    `json:"TeamName"`
	PlaceBefore  int32     `json:"PlaceBefore"`
	PlaceAfter   int32     `json:"PlaceAfter"`
	PointsBefore int64     `json:"PointsBefore"`
	PointsAfter  int64     `json:"PointsAfter"`
	SolvedBefore int64     `json:"SolvedBefore"`
	SolvedAfter  int64     `json:"SolvedAfter"`
}

// questionCorrectionPreviewResponse is how the places change. Teams lists only the teams that change.
type questionCorrectionPreviewResponse struct {
	// Fingerprint is the state the preview saw: send it back to confirm. When the results moved meanwhile the
	// confirmation fails with 409 and the organizer looks again.
	Fingerprint        string                         `json:"Fingerprint"`
	AttemptsJudged     int                            `json:"AttemptsJudged"`
	TeamsNewlySolved   int                            `json:"TeamsNewlySolved"`
	TeamsSolvedEarlier int                            `json:"TeamsSolvedEarlier"`
	TeamsUnsolved      int                            `json:"TeamsUnsolved"`
	HintsRefunded      int                            `json:"HintsRefunded"`
	TeamsInformed      int                            `json:"TeamsInformed"`
	Teams              []correctionTeamChangeResponse `json:"Teams"`
}

type questionCorrectionResponse struct {
	ID      uuid.UUID                         `json:"ID"`
	Preview questionCorrectionPreviewResponse `json:"Preview"`
}

type correctionEntryResponse struct {
	ID          uuid.UUID `json:"ID"`
	ChallengeID uuid.UUID `json:"ChallengeID"`
	Kind        string    `json:"Kind" enums:"answer,withdraw,undo"`
	// Answer, or Choice with VariantIndex for a choice or a matching question, is what was accepted too; all are null
	// for a reader without the right to read answers.
	Answer       *string    `json:"Answer"`
	Choice       *choiceDTO `json:"Choice"`
	VariantIndex *int32     `json:"VariantIndex"`
	Mode         *string    `json:"Mode" enums:"keep,void"`
	UndoesID     *uuid.UUID `json:"UndoesID"`
	Reason       string     `json:"Reason"`
	CreatedBy    uuid.UUID  `json:"CreatedBy"`
	CreatedAt    time.Time  `json:"CreatedAt"`
	// Standing: the correction has not been undone.
	Standing bool `json:"Standing"`
}

func correctionKindName(kind eventChallengeModel.CorrectionKind) string {
	switch kind {
	case eventChallengeModel.CorrectionAnswerAdded:
		return "answer"
	case eventChallengeModel.CorrectionWithdrawn:
		return "withdraw"
	default:
		return "undo"
	}
}

func toCorrectionPreviewResponse(p eventUseCase.CorrectionPreview) questionCorrectionPreviewResponse {
	out := questionCorrectionPreviewResponse{Fingerprint: p.Fingerprint, AttemptsJudged: p.AttemptsJudged, TeamsNewlySolved: p.TeamsNewlySolved, TeamsSolvedEarlier: p.TeamsSolvedEarlier,
		TeamsUnsolved: p.TeamsUnsolved, HintsRefunded: p.HintsRefunded, TeamsInformed: p.TeamsInformed, Teams: make([]correctionTeamChangeResponse, 0, len(p.Teams))}
	for _, team := range p.Teams {
		out.Teams = append(out.Teams, correctionTeamChangeResponse{Moderators: usertext.IsOrganisersTeam(team.TeamName), TeamID: team.TeamID, TeamName: team.TeamName, PlaceBefore: team.PlaceBefore, PlaceAfter: team.PlaceAfter,
			PointsBefore: team.PointsBefore, PointsAfter: team.PointsAfter, SolvedBefore: team.SolvedBefore, SolvedAfter: team.SolvedAfter})
	}
	return out
}

// toCorrectionEntryResponse leaves the accepted answer null for a caller who may not read answers (an observer).
func toCorrectionEntryResponse(c eventChallengeModel.Correction, withAnswers bool) correctionEntryResponse {
	out := correctionEntryResponse{ID: c.ID, ChallengeID: c.EventChallengeID, Kind: correctionKindName(c.Kind), Reason: c.Reason, CreatedBy: c.CreatedBy, CreatedAt: c.CreatedAt, Standing: c.Standing}
	switch c.Kind {
	case eventChallengeModel.CorrectionAnswerAdded:
		if !withAnswers {
			break
		}
		if set, ok := eventChallengeModel.ParseAcceptedChoice(c.Answer); ok {
			choice, variant := toChoiceDTO(set.Choice), set.Variant
			out.Choice, out.VariantIndex = &choice, &variant
			break
		}
		answer := c.Answer
		out.Answer = &answer
	case eventChallengeModel.CorrectionWithdrawn:
		mode := "keep"
		if c.Mode == eventChallengeModel.WithdrawVoid {
			mode = "void"
		}
		out.Mode = &mode
	default:
		undoes := c.UndoesID
		out.UndoesID = &undoes
	}
	return out
}

// correctionRequest reads the body into the input of the use case and the kind asked for.
func (h *Handler) correctionRequest(ctx *gin.Context) (eventUseCase.QuestionCorrectionInput, questionCorrectionRequest, bool) {
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithUnauthenticated(ctx)
		return eventUseCase.QuestionCorrectionInput{}, questionCorrectionRequest{}, false
	}
	eventID, ok := parseEventID(ctx)
	if !ok {
		return eventUseCase.QuestionCorrectionInput{}, questionCorrectionRequest{}, false
	}
	var req questionCorrectionRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return eventUseCase.QuestionCorrectionInput{}, questionCorrectionRequest{}, false
	}
	// Accepting an answer tells about answers (what was already right, who else sent it), so it needs the right to read
	// them on top of the right to decide.
	if req.Kind == "answer" {
		if err := h.requireRight(ctx, eventID, claims.UserID, rights.EventAnswersView); err != nil {
			response.AbortWithError(ctx, err)
			return eventUseCase.QuestionCorrectionInput{}, questionCorrectionRequest{}, false
		}
	}
	if req.Kind == "answer" && req.Answer == "" && req.AttemptID != uuid.Nil {
		answer, err := h.useCase.SolutionAttemptAnswer(ctx, eventID, req.AttemptID, &req.ChallengeID)
		if err != nil {
			response.AbortWithError(ctx, err)
			return eventUseCase.QuestionCorrectionInput{}, questionCorrectionRequest{}, false
		}
		req.Answer = answer
	}
	mode := eventChallengeModel.WithdrawMode(0)
	switch req.Mode {
	case "keep":
		mode = eventChallengeModel.WithdrawKeep
	case "void":
		mode = eventChallengeModel.WithdrawVoid
	}
	return eventUseCase.QuestionCorrectionInput{EventID: eventID, EventChallengeID: req.ChallengeID, Answer: req.Answer, Choice: req.Choice.toChoice(), Variant: req.VariantIndex, Mode: mode, Reason: req.Reason, By: claims.UserID, Fingerprint: req.Fingerprint, Notify: req.Notify == nil || *req.Notify}, req, true
}

type choiceItemResponse struct {
	ID   uuid.UUID `json:"ID"`
	Text string    `json:"Text"`
}

type questionChoiceVariantResponse struct {
	VariantIndex int32                `json:"VariantIndex"`
	Teams        int64                `json:"Teams"`
	Options      []choiceItemResponse `json:"Options"`
	Left         []choiceItemResponse `json:"Left"`
	Right        []choiceItemResponse `json:"Right"`
	Key          choiceDTO            `json:"Key"`
	Accepted     []choiceDTO          `json:"Accepted"`
}

type questionChoicesResponse struct {
	Type     string                          `json:"Type" enums:"one,many,match"`
	Variants []questionChoiceVariantResponse `json:"Variants"`
}

func toChoiceItems(items []exerciseModel.AnswerItem) []choiceItemResponse {
	out := make([]choiceItemResponse, 0, len(items))
	for _, item := range items {
		out = append(out, choiceItemResponse{ID: item.ID, Text: item.Text})
	}
	return out
}

// listQuestionChoices godoc
// @Summary The items and right answers of a choice or a matching question, per variant, to accept another answer
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Param challengeID query string true "the question"
// @Success 200 {object} response.Response{data=questionChoicesResponse}
// @Router /events/{id}/manage/question-corrections/choices [get]
func (h *Handler) listQuestionChoices(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	challengeID, err := uuid.FromString(ctx.Query("challengeID"))
	if err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithUnauthenticated(ctx)
		return
	}
	// The whole list is answers.
	if err = h.requireRight(ctx, eventID, claims.UserID, rights.EventAnswersView); err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	view, err := h.useCase.ListQuestionChoices(ctx, eventID, challengeID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	out := questionChoicesResponse{Type: string(view.Type), Variants: make([]questionChoiceVariantResponse, 0, len(view.Variants))}
	for _, v := range view.Variants {
		item := questionChoiceVariantResponse{VariantIndex: v.Variant, Teams: v.Teams, Options: toChoiceItems(v.Options), Left: toChoiceItems(v.Left),
			Right: toChoiceItems(v.Right), Key: toChoiceDTO(v.Key), Accepted: make([]choiceDTO, 0, len(v.Accepted))}
		for _, set := range v.Accepted {
			item.Accepted = append(item.Accepted, toChoiceDTO(set))
		}
		out.Variants = append(out.Variants, item)
	}
	response.AbortWithData(ctx, out)
}

// previewQuestionCorrection godoc
// @Summary How the places change when a broken question is corrected; nothing is changed
// @Description Accept one more answer (Kind answer), withdraw the question (Kind withdraw, Mode keep or void) or undo a correction (Kind undo). Runs on one consistent reading of the results and holds no lock on the teams. One preview of an event runs at a time and each has a short limit of time (8 s): a second one while another runs, or one that is too slow, answers 429 with Retry-After (71970, 71971).
// @Tags events
// @Accept json
// @Produce json
// @Param id path string true "event ID"
// @Param body body questionCorrectionRequest true "the correction"
// @Success 200 {object} response.Response{data=questionCorrectionPreviewResponse}
// @Failure 429 {object} response.Response
// @Router /events/{id}/manage/question-corrections/preview [post]
func (h *Handler) previewQuestionCorrection(ctx *gin.Context) {
	in, req, ok := h.correctionRequest(ctx)
	if !ok {
		return
	}
	var (
		preview eventUseCase.CorrectionPreview
		err     error
	)
	probe := isAttemptProbe(req)
	switch req.Kind {
	case "answer":
		preview, err = h.useCase.PreviewAcceptAnswer(ctx, in)
	case "withdraw":
		preview, err = h.useCase.PreviewWithdrawQuestion(ctx, in)
	case "undo":
		preview, err = h.useCase.PreviewUndoCorrection(ctx, in, req.CorrectionID)
	default:
		response.AbortWithError(ctx, eventChallengeModel.ErrCorrectionNotApplicable.Err())
		return
	}
	if err != nil && !(probe && nothingToAccept(err)) {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, toCorrectionPreviewResponse(preview))
}

// isAttemptProbe reports the question the page of one attempt asks by itself: who else would this answer count for.
func isAttemptProbe(req questionCorrectionRequest) bool {
	return req.Kind == "answer" && req.AttemptID != uuid.Nil
}

// nothingToAccept are the refusals that mean "for nobody else" (the answer counts already, the teams hold different
// answers, a choice question takes no typed answer): for a probe that is an empty preview, not an error.
func nothingToAccept(err error) bool {
	return errors.Is(err, eventChallengeModel.ErrCorrectionNotApplicable.Err()) || errors.Is(err, eventChallengeModel.ErrCorrectionAnswerInvalid.Err())
}

// applyQuestionCorrection godoc
// @Summary Correct a broken question: accept one more answer, withdraw it, or undo a correction
// @Description Needs the Reason and the Fingerprint of the preview; when the results moved since the preview the answer is 409.
// @Tags events
// @Accept json
// @Produce json
// @Param id path string true "event ID"
// @Param body body questionCorrectionRequest true "the correction"
// @Success 200 {object} response.Response{data=questionCorrectionResponse}
// @Router /events/{id}/manage/question-corrections [post]
func (h *Handler) applyQuestionCorrection(ctx *gin.Context) {
	in, req, ok := h.correctionRequest(ctx)
	if !ok {
		return
	}
	var (
		view eventUseCase.CorrectionView
		err  error
	)
	switch req.Kind {
	case "answer":
		view, err = h.useCase.AcceptAnswer(ctx, in)
	case "withdraw":
		view, err = h.useCase.WithdrawQuestion(ctx, in)
	case "undo":
		view, err = h.useCase.UndoCorrection(ctx, in, req.CorrectionID)
	default:
		response.AbortWithError(ctx, eventChallengeModel.ErrCorrectionNotApplicable.Err())
		return
	}
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, questionCorrectionResponse{ID: view.ID, Preview: toCorrectionPreviewResponse(view.Preview)})
}

// listQuestionCorrections godoc
// @Summary The log of corrections of broken questions, newest first
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Param challengeID query string false "only this question"
// @Success 200 {object} response.Response{data=[]correctionEntryResponse}
// @Router /events/{id}/manage/question-corrections [get]
func (h *Handler) listQuestionCorrections(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	var challengeID *uuid.UUID
	if raw := ctx.Query("challengeID"); raw != "" {
		parsed, err := uuid.FromString(raw)
		if err != nil {
			response.AbortWithBadRequest(ctx, err)
			return
		}
		challengeID = &parsed
	}
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithUnauthenticated(ctx)
		return
	}
	// The accepted values are answers: only who may read answers sees them, the rest of the entry is for every reader.
	denied := h.requireRight(ctx, eventID, claims.UserID, rights.EventAnswersView)
	if denied != nil && !errors.Is(denied, eventManagerModel.ErrEventManagementForbidden.Err()) {
		response.AbortWithError(ctx, denied)
		return
	}
	list, err := h.useCase.ListQuestionCorrections(ctx, eventID, challengeID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	out := make([]correctionEntryResponse, 0, len(list))
	for _, c := range list {
		out = append(out, toCorrectionEntryResponse(c, denied == nil))
	}
	response.AbortWithData(ctx, out)
}
