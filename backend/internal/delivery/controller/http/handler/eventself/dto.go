package eventself

import (
	"encoding/json"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/labview"
	coverModel "github.com/cybericebox/platform/backend/internal/model/cover"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	siteBannerModel "github.com/cybericebox/platform/backend/internal/model/siteBanner"
	"github.com/cybericebox/platform/backend/internal/model/usertext"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
	"github.com/cybericebox/platform/backend/pkg/pagination"
)

type ownChallengeResponse struct {
	EventExerciseID  uuid.UUID                       `json:"EventExerciseID"`
	Lab              *labview.ParticipantLabResponse `json:"Lab" extensions:"x-nullable"`
	ID               uuid.UUID                       `json:"ID"`
	EventChallengeID uuid.UUID                       `json:"EventChallengeID"`
	Snapshot         json.RawMessage                 `json:"Snapshot" swaggertype:"object"`
	// AnswerMaxBytes: the longest answer the question takes (a flag is short, a text is longer).
	AnswerMaxBytes int        `json:"AnswerMaxBytes"`
	Readiness      int16      `json:"Readiness"`
	SolvedAt       *time.Time `json:"SolvedAt"`
	Points         int32      `json:"Points"`
	Order          int32      `json:"Order"`
	ModuleName     string     `json:"ModuleName"`
	Infrastructure bool       `json:"Infrastructure"`
	HintsEnabled   bool       `json:"HintsEnabled"`
	// MaxAttempts / AttemptsLeft: the team's wrong flag submissions allowed on this task and what remains; both
	// null when unlimited or already solved. At AttemptsLeft 0 submissions are refused.
	MaxAttempts  *int32 `json:"MaxAttempts"`
	AttemptsLeft *int32 `json:"AttemptsLeft"`
	// AttemptsUsed: the wrong submissions made so far on a limited task; null when unlimited, solved, or the event's
	// team detail is minimal.
	AttemptsUsed *int32 `json:"AttemptsUsed"`
	// Locked: a prerequisite is unsolved; Snapshot then holds only name and
	// difficulty and Files is empty.
	Locked        bool                            `json:"Locked"`
	Prerequisites []challengePrerequisiteResponse `json:"Prerequisites"`
	Files         []challengeFileResponse         `json:"Files"`
	// ContentFiles are the files of the file blocks of a theory task, with their sizes; the content shows them.
	ContentFiles []challengeFileResponse `json:"ContentFiles,omitempty"`
	// Read: the caller marked this theory task as read.
	Read bool `json:"Read"`
	// Withdrawn: the organizers withdrew the question; its text stays readable and it takes no answers or hints.
	Withdrawn bool `json:"Withdrawn"`
	// SolveCount is null when the event's solves setting hides the number from participants.
	SolveCount *int64 `json:"SolveCount"`
	// LastAnswer is the own team's newest answer to the task; null when the event hides it or there is none.
	LastAnswer *lastAnswerResponse `json:"LastAnswer"`
	// Hints (hints enabled): Content only once the team unlocked the hint.
	Hints         []ownHintResponse `json:"Hints"`
	HintCostTotal int32             `json:"HintCostTotal"`
	// StageID is the stage of the task's set (null: the whole event). Closed: the part closed
	// (visible, no submissions or hints).
	StageID *uuid.UUID `json:"StageID"`
	Closed  bool       `json:"Closed"`
	// AwardedPoints, HintPenalty and SolvedBy are null while the task is unsolved: the points the team holds for
	// it now (after the hint penalty, the current value under dynamic scoring), the hint
	// cost charged to the solve and the team member who submitted the accepted answer.
	AwardedPoints *int32 `json:"AwardedPoints"`
	HintPenalty   *int32 `json:"HintPenalty"`
	// FirstSolveBonus is the part of AwardedPoints for being among the first three solves; 0 without one.
	FirstSolveBonus int32           `json:"FirstSolveBonus"`
	SolvedBy        *solverResponse `json:"SolvedBy"`
}

// lastAnswerResponse: only ever the caller's own team's answer.
type lastAnswerResponse struct {
	Answer  string    `json:"Answer"`
	Correct bool      `json:"Correct"`
	At      time.Time `json:"At"`
	ByName  string    `json:"ByName"`
}

func toLastAnswerResponse(v *eventUseCase.LastAnswerView) *lastAnswerResponse {
	if v == nil {
		return nil
	}
	return &lastAnswerResponse{Answer: v.Answer, Correct: v.Correct, At: v.At, ByName: v.ByName}
}

type solverResponse struct {
	UserID uuid.UUID `json:"UserID"`
	Name   string    `json:"Name"`
}

type boardStageResponse struct {
	ID       uuid.UUID  `json:"ID"`
	Name     string     `json:"Name"`
	OpensAt  time.Time  `json:"OpensAt"`
	ClosesAt *time.Time `json:"ClosesAt" extensions:"x-nullable"`
	// State: open | closed (upcoming stages are never sent).
	State string `json:"State"`
}

type currentStageResponse struct {
	ID      uuid.UUID `json:"ID"`
	Name    string    `json:"Name"`
	OpensAt time.Time `json:"OpensAt"`
	// EndsAt is sent only while the event's countdown setting shows the end of the running part; otherwise the field
	// is absent.
	EndsAt *time.Time `json:"EndsAt,omitempty" extensions:"x-nullable"`
	Last   bool       `json:"Last"`
}

// ownBoardResponse is the participant board: the tasks and the stage context. The client counts down against
// ServerNow and refetches at NextChangeAt.
type ownBoardResponse struct {
	Challenges   []ownChallengeResponse `json:"Challenges"`
	Stages       []boardStageResponse   `json:"Stages"`
	ServerNow    time.Time              `json:"ServerNow"`
	CurrentStage *currentStageResponse  `json:"CurrentStage"`
	// NextOpensAt is the start of the next stage, only during a break.
	NextOpensAt *time.Time `json:"NextOpensAt"`
	// NextPartPending: a break with another part still to come, also one without a promised start.
	NextPartPending bool       `json:"NextPartPending"`
	NextChangeAt    *time.Time `json:"NextChangeAt"`
	// Blocking lists the pages and forms to confirm before the tasks or the team open; empty when nothing is
	// left. While one blocks the tasks, Challenges is empty.
	Blocking []blockingItemResponse `json:"Blocking"`
	// BigTasks are the big tasks in the order of the screen. State is open | closed | over; Reason is "" | time | button
	// | dependency | confirmation. A closed one has no Story and no Total, and none of its questions is in Challenges.
	BigTasks []bigTaskResponse `json:"BigTasks"`
	// Countdown is set between the press of the button of a part and T0, and carries the moment only: no name, no task, no
	// number of tasks is sent before T0. Waiting: a part is open and the team is not in it.
	Countdown *boardCountdownResponse `json:"Countdown" extensions:"x-nullable"`
	Waiting   bool                    `json:"Waiting"`
}

type boardCountdownResponse struct {
	StartsAt time.Time `json:"StartsAt"`
}

type bigTaskAfterResponse struct {
	ID   uuid.UUID `json:"ID"`
	Name string    `json:"Name"`
}

type bigTaskResponse struct {
	ID       uuid.UUID       `json:"ID"`
	Name     string          `json:"Name"`
	Story    json.RawMessage `json:"Story" swaggertype:"object"`
	CoverURL *string         `json:"CoverURL"`
	// Cover is the generated cover of the module; absent while the task is closed.
	Cover *coverModel.Cover `json:"Cover,omitempty"`
	// StoryPlaceholders are the values of the lab the story names; empty while it is closed.
	StoryPlaceholders []exerciseModel.Placeholder `json:"StoryPlaceholders,omitempty"`
	// Tags are the tags of the module; only when the event shows them, and never while it is closed.
	Tags []string `json:"Tags,omitempty"`
	// Files are the files of the whole module; empty while it is closed.
	Files  []challengeFileResponse `json:"Files"`
	Order  int32                   `json:"Order"`
	State  string                  `json:"State"`
	Reason string                  `json:"Reason"`
	// OpensAt is set only for the reason "time".
	OpensAt  *time.Time `json:"OpensAt"`
	ClosesAt *time.Time `json:"ClosesAt"`
	// After lists the big tasks it comes after that the team has not finished yet.
	After  []bigTaskAfterResponse `json:"After"`
	Total  *int32                 `json:"Total"`
	Solved *int32                 `json:"Solved"`
}

// blockingItemResponse is a page or a form the person has to confirm. Kind is page or form; Slug is set for a page;
// Blocks names what it holds back: challenge.view (the tasks with everything in them), team.join_or_create, team.manage.
type blockingItemResponse struct {
	Kind   string    `json:"Kind"`
	ID     uuid.UUID `json:"ID"`
	Slug   string    `json:"Slug"`
	Title  string    `json:"Title"`
	Blocks []string  `json:"Blocks"`
}

func toOwnBoardResponse(v eventUseCase.OwnBoardView) ownBoardResponse {
	out := ownBoardResponse{Challenges: make([]ownChallengeResponse, 0, len(v.Challenges)), Stages: make([]boardStageResponse, 0, len(v.Stages)),
		ServerNow: v.ServerNow, NextOpensAt: v.NextOpensAt, NextPartPending: v.NextPartPending, NextChangeAt: v.NextChangeAt, Waiting: v.Waiting, Blocking: make([]blockingItemResponse, 0, len(v.Blocking)), BigTasks: make([]bigTaskResponse, 0, len(v.BigTasks))}
	if v.Countdown != nil {
		out.Countdown = &boardCountdownResponse{StartsAt: v.Countdown.StartsAt}
	}
	for _, task := range v.BigTasks {
		after := make([]bigTaskAfterResponse, 0, len(task.After))
		for _, item := range task.After {
			after = append(after, bigTaskAfterResponse{ID: item.ID, Name: item.Name})
		}
		files := make([]challengeFileResponse, 0, len(task.Files))
		for _, f := range task.Files {
			files = append(files, challengeFileResponse{FileID: f.FileID, Name: f.Name, Size: f.Size})
		}
		out.BigTasks = append(out.BigTasks, bigTaskResponse{Cover: task.Cover, Tags: task.Tags, Files: files, ID: task.ID, Name: task.Name, Story: task.Story, StoryPlaceholders: task.StoryPlaceholders, CoverURL: task.CoverURL, Order: task.Order, State: task.State, Reason: task.Reason,
			OpensAt: task.OpensAt, ClosesAt: task.ClosesAt, After: after, Total: task.Total, Solved: task.Solved})
	}
	for _, item := range v.Blocking {
		out.Blocking = append(out.Blocking, blockingItemResponse{Kind: string(item.Kind), ID: item.ID, Slug: item.Slug, Title: item.Title, Blocks: item.Blocks})
	}
	for _, item := range v.Challenges {
		out.Challenges = append(out.Challenges, toOwnChallengeResponse(item))
	}
	for _, stage := range v.Stages {
		out.Stages = append(out.Stages, boardStageResponse{ID: stage.ID, Name: stage.Name, OpensAt: stage.OpensAt, ClosesAt: stage.ClosesAt, State: string(stage.State)})
	}
	if c := v.CurrentStage; c != nil {
		out.CurrentStage = &currentStageResponse{ID: c.ID, Name: c.Name, OpensAt: c.OpensAt, EndsAt: c.EndsAt, Last: c.Last}
	}
	return out
}

// ownHintResponse: participants see the price, never the hint level (that is
// for organizers and moderators).
type ownHintResponse struct {
	ID             uuid.UUID  `json:"ID"`
	Cost           int32      `json:"Cost"`
	Unlocked       bool       `json:"Unlocked"`
	Content        *string    `json:"Content"`
	UnlockedAt     *time.Time `json:"UnlockedAt"`
	UnlockedByName string     `json:"UnlockedByName"`
}

func toOwnHintResponse(hint eventUseCase.OwnHintView) ownHintResponse {
	return ownHintResponse{ID: hint.ID, Cost: hint.Cost, Unlocked: hint.Unlocked, Content: hint.Content, UnlockedAt: hint.UnlockedAt, UnlockedByName: hint.UnlockedByName}
}

// ToOwnHintResponses maps a participant board's hints.
func ToOwnHintResponses(hints []eventUseCase.OwnHintView) []ownHintResponse {
	out := make([]ownHintResponse, 0, len(hints))
	for _, hint := range hints {
		out = append(out, toOwnHintResponse(hint))
	}
	return out
}

type challengePrerequisiteResponse struct {
	EventChallengeID uuid.UUID `json:"EventChallengeID"`
	Name             string    `json:"Name"`
	Solved           bool      `json:"Solved"`
}
type challengeFileResponse struct {
	FileID uuid.UUID `json:"FileID"`
	Name   string    `json:"Name"`
	Size   int64     `json:"Size"`
}
type challengeSolveResponse struct {
	TeamName string `json:"TeamName"`
	// NameHidden: the participant's real name is withheld by the event's participants visibility (TeamName is empty).
	NameHidden bool      `json:"NameHidden"`
	SolvedAt   time.Time `json:"SolvedAt"`
	Own        bool      `json:"Own"`
	// Hidden: the hidden team of the organisers, shown to its members only.
	Hidden bool `json:"Hidden"`
	// FirstBlood marks the earliest solve among the visible teams.
	FirstBlood bool `json:"FirstBlood"`
}

type challengeSolvesPageResponse struct {
	pagination.CursorPage[challengeSolveResponse]
	Frozen bool `json:"Frozen"`
	// Visibility is what the event shows participants of the solves: names | count (Items empty) | hidden (Items empty, Total 0).
	Visibility string `json:"Visibility" enums:"names,count,hidden"`
	// HiddenFromParticipants: an organiser reads names participants are not shown.
	HiddenFromParticipants bool `json:"HiddenFromParticipants"`
}

// teamMemberResponse.Role is participantModel.TeamRole: 0 captain, 1 member.
// UserID is omitted for other people unless the caller is the captain.
type teamMemberResponse struct {
	UserID      *uuid.UUID `json:"UserID,omitempty"`
	DisplayName string     `json:"DisplayName"`
	Role        int16      `json:"Role"`
	Own         bool       `json:"Own"`
	Pending     bool       `json:"Pending"`
}
type participantAnswersResponse struct {
	Form    participantFormResponse `json:"Form"`
	Answers map[string]any          `json:"Answers"`
	// ErasedAnswers: questions whose answers were removed after their retention period; they are not asked again.
	ErasedAnswers []string `json:"ErasedAnswers,omitempty"`
	Editable      bool     `json:"Editable"`
	// Missing lists the required fields the caller still has to fill;
	// Blocking: solution submissions wait until they do.
	Missing  []string `json:"Missing"`
	Blocking bool     `json:"Blocking"`
}
type updateParticipantAnswersRequest struct {
	Answers map[string]any `json:"Answers"`
}

func toParticipantAnswersResponse(v eventUseCase.OwnParticipantAnswersView) participantAnswersResponse {
	missing := v.Missing
	if missing == nil {
		missing = []string{}
	}
	return participantAnswersResponse{Form: toParticipantFormResponse(v.Form), Answers: participantVisibleAnswers(v.Form.Document, v.Answers), ErasedAnswers: v.ErasedAnswers, Editable: v.Editable, Missing: missing, Blocking: v.Blocking}
}

type scoreboardEntryResponse struct {
	Rank     int32     `json:"Rank"`
	TeamID   uuid.UUID `json:"TeamID"`
	TeamName string    `json:"TeamName"`
	// NameHidden: the participant's real name is withheld by the event's participants visibility (TeamName is empty).
	NameHidden bool  `json:"NameHidden"`
	Points     int64 `json:"Points"`
	Solved     int64 `json:"Solved"`
	// TaskDone: the questions solved in every big task of the snapshot's BigTasks, in the same order; only when a table shows them.
	TaskDone []int32 `json:"TaskDone,omitempty"`
}

// ratingScopeResponse is a part that counts in the overall rating at the moment of the read.
type ratingScopeResponse struct {
	PartID uuid.UUID `json:"PartID"`
	// Name is the organizer's own text.
	Name   string `json:"Name"`
	Weight int32  `json:"Weight"`
}

// ratingPartResponse is the standing of a team in one part: the points, the rating 0..100 against the best counted team of the part
// and the place inside the part. Points are 0 for a reader who sees totals only.
type ratingPartResponse struct {
	PartID uuid.UUID `json:"PartID"`
	Points int64     `json:"Points"`
	Rating float64   `json:"Rating"`
	Place  int32     `json:"Place"`
}

// ratingRowResponse is a team of the overall rating: Rating 0..100 is the main number, Points are the points of the whole event beside it.
type ratingRowResponse struct {
	Place    int32     `json:"Place"`
	TeamID   uuid.UUID `json:"TeamID"`
	TeamName string    `json:"TeamName"`
	// NameHidden: the participant's real name is withheld by the event's participants visibility (TeamName is empty).
	NameHidden bool                 `json:"NameHidden"`
	Rating     float64              `json:"Rating"`
	Points     int64                `json:"Points"`
	Parts      []ratingPartResponse `json:"Parts"`
}

// resultsRatingResponse is the overall rating of the event: the parts that count and the teams ranked by it.
type resultsRatingResponse struct {
	Scopes  []ratingScopeResponse `json:"Scopes"`
	Entries []ratingRowResponse   `json:"Entries"`
}

func toResultsRatingResponse(v *eventUseCase.ResultsRatingView) *resultsRatingResponse {
	if v == nil {
		return nil
	}
	out := &resultsRatingResponse{Scopes: make([]ratingScopeResponse, 0, len(v.Scopes)), Entries: make([]ratingRowResponse, 0, len(v.Entries))}
	for _, scope := range v.Scopes {
		out.Scopes = append(out.Scopes, ratingScopeResponse{PartID: scope.PartID, Name: scope.Name, Weight: scope.Weight})
	}
	for _, row := range v.Entries {
		item := ratingRowResponse{Place: row.Place, TeamID: row.TeamID, TeamName: row.TeamName, NameHidden: row.NameHidden, Rating: row.Rating, Points: row.Points, Parts: make([]ratingPartResponse, 0, len(row.Parts))}
		for _, part := range row.Parts {
			item.Parts = append(item.Parts, ratingPartResponse{PartID: part.PartID, Points: part.Points, Rating: part.Rating, Place: part.Place})
		}
		out.Entries = append(out.Entries, item)
	}
	return out
}

type ownScoreTimelineEntryResponse struct {
	EventChallengeID uuid.UUID `json:"EventChallengeID"`
	Points           int32     `json:"Points"`
	SolvedAt         time.Time `json:"SolvedAt"`
}
type ownResultsResponse struct {
	Entry    scoreboardEntryResponse         `json:"Entry"`
	Timeline []ownScoreTimelineEntryResponse `json:"Timeline"`
}
type ownTeamResultsResponse struct {
	Entry    scoreboardEntryResponse
	Timeline []ownScoreTimelineEntryResponse
}
type eventScoreTimelineEntryResponse struct {
	EventTeamID      uuid.UUID `json:"EventTeamID"`
	EventChallengeID uuid.UUID `json:"EventChallengeID"`
	ChallengeName    string    `json:"ChallengeName"`
	Points           int32     `json:"Points"`
	SolvedAt         time.Time `json:"SolvedAt"`
}
type resultsFactsResponse struct {
	Solves      int                              `json:"Solves"`
	SolvedTasks int                              `json:"SolvedTasks"`
	FirstSolve  *eventScoreTimelineEntryResponse `json:"FirstSolve,omitempty"`
}

type bigTaskResultResponse struct {
	ID    uuid.UUID `json:"ID"`
	Name  string    `json:"Name"`
	Total int32     `json:"Total"`
	// FirstTeamID: the team that finished the task first; absent while none did.
	FirstTeamID *uuid.UUID `json:"FirstTeamID,omitempty"`
}

type resultsSnapshotResponse struct {
	// HiddenFromParticipants: an organiser reads a table participants are not shown.
	HiddenFromParticipants bool                              `json:"HiddenFromParticipants"`
	Revision               int64                             `json:"Revision"`
	Scoreboard             []scoreboardEntryResponse         `json:"Scoreboard"`
	Timeline               []eventScoreTimelineEntryResponse `json:"Timeline"`
	TotalTeams             int                               `json:"TotalTeams"`
	// Tasks: the published tasks count, only on the live screen (view=live).
	Tasks *int64 `json:"Tasks,omitempty"`
	// MaxPoints: the points all published tasks can award at most (static
	// points or dynamic max), only on the live screen (view=live).
	MaxPoints *int64 `json:"MaxPoints,omitempty"`
	// Facts: ready numbers about the solves, only for a reader who gets no
	// solve list (a screen or a results block).
	Facts *resultsFactsResponse `json:"Facts,omitempty"`
	// BigTasks: the big tasks of the progress columns, only when a table shows them.
	BigTasks []bigTaskResultResponse `json:"BigTasks,omitempty"`
	// Scene: the event state the cut was made for (see the screen scenes); empty when not cut.
	Scene   string                 `json:"Scene,omitempty"`
	Freeze  resultsFreezeResponse  `json:"Freeze"`
	Display resultsDisplayResponse `json:"Display"`
	// Rating is the overall rating of the event (the cumulative rating over its parts); absent while no part counts.
	Rating *resultsRatingResponse `json:"Rating,omitempty"`
}

// resultsFreezeResponse: Applied tells whether this response is the frozen
// table (the viewer is not a moderator and the freeze is active).
type resultsFreezeResponse struct {
	Enabled     bool                  `json:"Enabled"`
	FrozenAt    *time.Time            `json:"FrozenAt"`
	FinishAt    *time.Time            `json:"FinishAt"`
	OpenedAt    *time.Time            `json:"OpenedAt"`
	Active      bool                  `json:"Active"`
	Applied     bool                  `json:"Applied"`
	BannerText  string                `json:"BannerText"`
	BannerLevel siteBannerModel.Level `json:"BannerLevel" swaggertype:"string" enums:"info,warning,critical" default:"warning"`
}
type resultsDisplayResponse struct {
	// What this viewer is shown of the solves: names | count | hidden.
	SolvesVisibility string `json:"SolvesVisibility" enums:"names,count,hidden"`
	// The presentation settings below are gone and answer fixed values, for screens that still read them.
	ChartEnabled    bool   `json:"ChartEnabled"`
	ChartTeams      int32  `json:"ChartTeams"`
	RowsLimit       *int32 `json:"RowsLimit"`
	ResultsDetail   string `json:"ResultsDetail" enums:"full"`
	OwnPointsHidden bool   `json:"OwnPointsHidden"`
}
type participantFormResponse struct {
	Version  int32 `json:"Version"`
	Enabled  bool  `json:"Enabled"`
	Required bool  `json:"Required"`
	Document any   `json:"Document"`
	// SensitiveRetentionDays: the days after the event the answer to a sensitive question is kept (0: none asked).
	SensitiveRetentionDays int `json:"SensitiveRetentionDays"`
}

// participantFormWithAnswersResponse adds the caller's stored answers
// (prefilled by organizers or submitted earlier) to the form.
type participantFormWithAnswersResponse struct {
	participantFormResponse
	Answers map[string]any `json:"Answers"`
}
type publicEventContentResponse struct {
	Landing   any            `json:"Landing"`
	Live      any            `json:"Live"`
	Variables map[string]any `json:"Variables"`
}
type publicEventPageResponse struct {
	Page      publicEventPageContentResponse `json:"Page"`
	Variables map[string]any                 `json:"Variables"`
	// AwaitsConfirmation: the page blocks something and the caller has not confirmed it yet; personal, false for a guest and for staff.
	AwaitsConfirmation bool `json:"AwaitsConfirmation"`
	// AgreeText: the organizer's text of the button of agreement while the page awaits one; empty: the site's default.
	AgreeText string `json:"AgreeText"`
	// AgreeAlign: where the button stands, while the page awaits agreement and after it: left, center or right.
	AgreeAlign string `json:"AgreeAlign"`
	// AgreedAt: when the caller agreed to the current version (null: not agreed, or nothing to agree to); the button then
	// stays, inactive, with AgreedText (empty: the site's default).
	AgreedAt   *time.Time `json:"AgreedAt"`
	AgreedText string     `json:"AgreedText"`
	// ServerNow is the server's clock; NextChangeAt the next moment another set of blocks is due (null when none is known).
	ServerNow    time.Time  `json:"ServerNow"`
	NextChangeAt *time.Time `json:"NextChangeAt"`
}
type publicEventPageContentResponse struct {
	Slug     string `json:"Slug"`
	Title    string `json:"Title"`
	Document any    `json:"Document"`
}

func toPublicEventPageResponse(v eventUseCase.PublicEventPageView) publicEventPageResponse {
	return publicEventPageResponse{
		Page:      publicEventPageContentResponse{Slug: v.Page.Slug, Title: v.Page.Title, Document: v.Page.Document},
		Variables: v.Variables,

		AwaitsConfirmation: v.AwaitsConfirmation,
		AgreeText:          v.AgreeText,
		AgreeAlign:         v.AgreeAlign,
		AgreedAt:           v.AgreedAt,
		AgreedText:         v.AgreedText,
		ServerNow:          v.ServerNow,
		NextChangeAt:       v.NextChangeAt,
	}
}

type submitParticipantFormRequest struct {
	Answers map[string]any `json:"Answers"`
}
type submitEventFormResponseRequest struct {
	FormVersionID uuid.UUID      `json:"FormVersionID"`
	Answers       map[string]any `json:"Answers"`
}

func (r submitEventFormResponseRequest) toInput() eventUseCase.SubmitEventFormResponseInput {
	return eventUseCase.SubmitEventFormResponseInput{FormVersionID: r.FormVersionID, Answers: r.Answers}
}

type participantFormAnswerResponse struct {
	FormVersion int32          `json:"FormVersion"`
	Answers     map[string]any `json:"Answers"`
	SubmittedAt time.Time      `json:"SubmittedAt"`
}

// toParticipantFormResponse is what a participant receives: staff-only
// questions are removed here whatever the use case handed over.
func toParticipantFormResponse(v eventUseCase.ParticipantFormView) participantFormResponse {
	v = v.ForParticipant()
	return participantFormResponse{Version: v.Version, Enabled: v.Enabled, Required: v.Required, Document: v.Document, SensitiveRetentionDays: v.SensitiveRetentionDays}
}
func toParticipantFormAnswerResponse(v eventUseCase.ParticipantFormAnswerView) participantFormAnswerResponse {
	return participantFormAnswerResponse{FormVersion: v.FormVersion, Answers: v.Answers, SubmittedAt: v.SubmittedAt}
}

type labStatusResponse struct {
	// State: ready | starting | restarting | unavailable | failed | closed. Access holds addresses only when ready.
	State string                          `json:"State"`
	Lab   *labview.ParticipantLabResponse `json:"Lab"`
	Phase string                          `json:"Phase"`
	Ready bool                            `json:"Ready"`
	// Gateways are the VPN entries and Internet exits of the lab with their /24 and readiness; empty for a lab without any.
	Gateways []labview.GatewayResponse `json:"Gateways"`
	Access   []labAccessResponse       `json:"Access"`
}

type labVPNConfigResponse struct {
	Config string `json:"Config"`
}

type standStatusResponse struct {
	VPNReady bool   `json:"VPNReady"`
	Status   string `json:"Status"`
}
type labVPNStatusResponse struct {
	Connected *bool  `json:"Connected"`
	GatewayIP string `json:"GatewayIP"`
	ProbeURL  string `json:"ProbeURL"`
}
type labAccessResponse struct {
	Device   string `json:"Device"`
	Port     int32  `json:"Port"`
	Protocol string `json:"Protocol"`
	URL      string `json:"URL"`
}

func toOwnChallengeResponse(v eventUseCase.OwnChallengeView) ownChallengeResponse {
	out := ownChallengeResponse{EventExerciseID: v.EventExerciseID, Lab: labview.ParticipantLab(v.Lab), ID: v.ID, EventChallengeID: v.EventChallengeID, Snapshot: v.Snapshot, AnswerMaxBytes: eventChallengeModel.AnswerMaxBytes(v.Snapshot), Readiness: int16(v.Readiness), SolvedAt: v.SolvedAt, Points: v.Points, Order: v.Order, ModuleName: v.ModuleName,
		Infrastructure: v.Infrastructure, HintsEnabled: v.HintsEnabled, MaxAttempts: v.MaxAttempts, AttemptsLeft: v.AttemptsLeft, AttemptsUsed: v.AttemptsUsed, Locked: v.Locked, SolveCount: v.SolveCount, LastAnswer: toLastAnswerResponse(v.LastAnswer), StageID: v.StageID, Closed: v.Closed, Read: v.Read, Withdrawn: v.Withdrawn,
		Prerequisites: make([]challengePrerequisiteResponse, 0, len(v.Prerequisites)), Files: make([]challengeFileResponse, 0, len(v.Files)),
		Hints: ToOwnHintResponses(v.Hints), HintCostTotal: v.HintCostTotal, AwardedPoints: v.AwardedPoints, HintPenalty: v.HintPenalty, FirstSolveBonus: v.FirstSolveBonus}
	if v.SolvedBy != nil {
		out.SolvedBy = &solverResponse{UserID: v.SolvedBy.UserID, Name: v.SolvedBy.Name}
	}
	for _, p := range v.Prerequisites {
		out.Prerequisites = append(out.Prerequisites, challengePrerequisiteResponse{EventChallengeID: p.EventChallengeID, Name: p.Name, Solved: p.Solved})
	}
	for _, f := range v.Files {
		out.Files = append(out.Files, challengeFileResponse{FileID: f.FileID, Name: f.Name, Size: f.Size})
	}
	for _, f := range v.ContentFiles {
		out.ContentFiles = append(out.ContentFiles, challengeFileResponse{FileID: f.FileID, Name: f.Name, Size: f.Size})
	}
	return out
}
func toScoreboardEntryResponse(v eventUseCase.ScoreboardEntryView) scoreboardEntryResponse {
	return scoreboardEntryResponse{Rank: v.Rank, TeamID: v.TeamID, TeamName: v.TeamName, NameHidden: v.NameHidden, Points: v.Points, Solved: v.Solved, TaskDone: v.TaskDone}
}
func toOwnScoreTimelineEntryResponse(v eventUseCase.OwnScoreTimelineEntryView) ownScoreTimelineEntryResponse {
	return ownScoreTimelineEntryResponse{EventChallengeID: v.EventChallengeID, Points: v.Points, SolvedAt: v.SolvedAt}
}
func toOwnTeamResultsResponse(v eventUseCase.OwnTeamResultsView) ownTeamResultsResponse {
	timeline := make([]ownScoreTimelineEntryResponse, 0, len(v.Timeline))
	for _, x := range v.Timeline {
		timeline = append(timeline, toOwnScoreTimelineEntryResponse(x))
	}
	return ownTeamResultsResponse{Entry: toScoreboardEntryResponse(v.Entry), Timeline: timeline}
}
func toResultsFreezeResponse(f eventUseCase.ResultsFreezeView) resultsFreezeResponse {
	bannerText, bannerLevel := "", siteBannerModel.LevelWarning
	if f.Applied {
		bannerText, bannerLevel = f.BannerText, eventConfigModel.FreezeBannerLevelOrDefault(f.BannerLevel)
	}
	return resultsFreezeResponse{Enabled: f.Enabled, FrozenAt: f.FrozenAt, FinishAt: f.FinishAt, OpenedAt: f.OpenedAt, Active: f.Active, Applied: f.Applied, BannerText: bannerText, BannerLevel: bannerLevel}
}

func toResultsSnapshotResponse(v eventUseCase.ResultsSnapshotView) resultsSnapshotResponse {
	entries := make([]scoreboardEntryResponse, 0, len(v.Scoreboard))
	for _, item := range v.Scoreboard {
		entries = append(entries, toScoreboardEntryResponse(item))
	}
	timeline := make([]eventScoreTimelineEntryResponse, 0, len(v.Timeline))
	for _, item := range v.Timeline {
		timeline = append(timeline, eventScoreTimelineEntryResponse{EventTeamID: item.EventTeamID, EventChallengeID: item.EventChallengeID, ChallengeName: item.ChallengeName, Points: item.Points, SolvedAt: item.SolvedAt})
	}
	var facts *resultsFactsResponse
	if v.Facts != nil {
		facts = &resultsFactsResponse{Solves: v.Facts.Solves, SolvedTasks: v.Facts.SolvedTasks}
		if first := v.Facts.FirstSolve; first != nil {
			facts.FirstSolve = &eventScoreTimelineEntryResponse{EventTeamID: first.EventTeamID, EventChallengeID: first.EventChallengeID, ChallengeName: first.ChallengeName, Points: first.Points, SolvedAt: first.SolvedAt}
		}
	}
	var bigTasks []bigTaskResultResponse
	for _, task := range v.BigTasks {
		bigTasks = append(bigTasks, bigTaskResultResponse{ID: task.ID, Name: task.Name, Total: task.Total, FirstTeamID: task.FirstTeamID})
	}
	return resultsSnapshotResponse{HiddenFromParticipants: v.HiddenFromParticipants, Revision: v.Revision, Scoreboard: entries, BigTasks: bigTasks, Timeline: timeline, TotalTeams: v.TotalTeams, Tasks: v.Tasks, MaxPoints: v.MaxPoints, Facts: facts, Scene: v.Scene,
		Freeze: toResultsFreezeResponse(v.Freeze), Rating: toResultsRatingResponse(v.Rating),
		Display: resultsDisplayResponse{SolvesVisibility: string(v.Display.SolvesVisibility.OrDefault()),
			ChartEnabled: true, ChartTeams: eventConfigModel.ResultsChartTeams, ResultsDetail: "full"}}
}

// eventInfoResponse is the participant-facing view of an event: the tenancy
// window plus the participant-visible config settings. Deliberately NOT the
// landing-page content (that lives in the pages slice, not here).
type eventInfoResponse struct {
	EventID             uuid.UUID              `json:"EventID"`
	Tag                 string                 `json:"Tag"`
	Name                string                 `json:"Name"`
	StartTime           time.Time              `json:"StartTime"`
	FinishTime          *time.Time             `json:"FinishTime"`
	Status              int32                  `json:"Status"`
	Participation       *int32                 `json:"Participation"`
	Registration        int32                  `json:"Registration"`
	CanViewResults      bool                   `json:"CanViewResults"`
	ResultsAvailability string                 `json:"ResultsAvailability"`
	CanViewParticipants bool                   `json:"CanViewParticipants"`
	PreviewDescription  string                 `json:"PreviewDescription"`
	PreviewPicture      string                 `json:"PreviewPicture"`
	FooterSignature     json.RawMessage        `json:"FooterSignature" swaggertype:"object"`
	LogoURL             string                 `json:"LogoURL"`
	FaviconURL          string                 `json:"FaviconURL"`
	Theme               eventConfigModel.Theme `json:"Theme"`
	// Countdown policy for the challenges and results pages.
	ShowStartCountdown     bool  `json:"ShowStartCountdown"`
	ShowFinishCountdown    bool  `json:"ShowFinishCountdown"`
	FinishCountdownMinutes int32 `json:"FinishCountdownMinutes"`
	// FinishCountdownMode: before_end | from_start (see the manage config).
	FinishCountdownMode string `json:"FinishCountdownMode"`
}

type agreedPageResponse struct {
	Slug     string    `json:"Slug"`
	Title    string    `json:"Title"`
	AgreedAt time.Time `json:"AgreedAt"`
}

type participantEventInfoResponse struct {
	// ResultsFrozen: the results the caller may see are frozen now.
	ResultsFrozen bool `json:"ResultsFrozen"`
	// Blocking: the pages and forms that close the tasks for the caller; empty when they are open. While it is not empty
	// every route with task data answers the refusal of closed tasks.
	Blocking []blockingItemResponse `json:"Blocking"`
	// AgreedPages: the pages that ask for agreement and have the caller's, at their current version.
	AgreedPages []agreedPageResponse `json:"AgreedPages"`
	// Staff: an organiser who is here as a member of the hidden team of the organisers.
	Staff               bool       `json:"Staff"`
	EventID             uuid.UUID  `json:"EventID"`
	UseVPN              bool       `json:"UseVPN"`
	CanViewResults      bool       `json:"CanViewResults"`
	ResultsAvailability string     `json:"ResultsAvailability"`
	CanViewParticipants bool       `json:"CanViewParticipants"`
	Participation       *int32     `json:"Participation"`
	RealName            string     `json:"RealName"`
	Pseudonym           *string    `json:"Pseudonym"`
	DisplayName         string     `json:"DisplayName"`
	AllowPseudonyms     bool       `json:"AllowPseudonyms"`
	PseudonymEditable   bool       `json:"PseudonymEditable"`
	TeamID              *uuid.UUID `json:"TeamID"`
	TeamAdmitted        *bool      `json:"TeamAdmitted"`
	MinTeamSize         int32      `json:"MinTeamSize"`
	MaxTeamSize         int32      `json:"MaxTeamSize"`
	// ShowDifficulty.
	ShowDifficulty bool `json:"ShowDifficulty"`
	// HasInfrastructureChallenges: infrastructure allowed AND an active
	// exercise has a lab topology.
	HasInfrastructureChallenges bool `json:"HasInfrastructureChallenges"`
	// HintChargeMode: reward (hint costs reduce the solve) | balance.
	HintChargeMode string `json:"HintChargeMode"`
	// BoardView: how the board is drawn: list | tiles | columns. A setting of the event.
	BoardView string `json:"BoardView"`
	// ResultsPage: the slug of the organizers' own results page this reader may open; "" when there is none or it is not
	// for them. ResultsPageOwn: an own page exists, so the built-in results page is off.
	ResultsPage    string `json:"ResultsPage"`
	ResultsPageOwn bool   `json:"ResultsPageOwn"`
}

func toParticipantEventInfoResponse(v eventUseCase.ParticipantEventInfoView) participantEventInfoResponse {
	var participation *int32
	if v.Participation != nil {
		value := int32(*v.Participation)
		participation = &value
	}
	agreed := make([]agreedPageResponse, 0, len(v.AgreedPages))
	for _, page := range v.AgreedPages {
		agreed = append(agreed, agreedPageResponse{Slug: page.Slug, Title: page.Title, AgreedAt: page.AgreedAt})
	}
	blocking := make([]blockingItemResponse, 0, len(v.Blocking))
	for _, item := range v.Blocking {
		blocking = append(blocking, blockingItemResponse{Kind: string(item.Kind), ID: item.ID, Slug: item.Slug, Title: item.Title, Blocks: item.Blocks})
	}
	return participantEventInfoResponse{
		ResultsFrozen: v.ResultsFrozen,
		Blocking:      blocking,
		AgreedPages:   agreed, Staff: v.Staff, EventID: v.EventID, UseVPN: v.UseVPN, ResultsPage: v.ResultsPage.Slug, ResultsPageOwn: v.ResultsPage.Own, CanViewResults: v.CanViewResults, ResultsAvailability: string(v.ResultsAvailability), CanViewParticipants: v.CanViewParticipants,
		Participation: participation, RealName: v.RealName, Pseudonym: v.Pseudonym, DisplayName: v.DisplayName,
		AllowPseudonyms: v.AllowPseudonyms, PseudonymEditable: v.PseudonymEditable, TeamID: v.TeamID, TeamAdmitted: v.TeamAdmitted,
		MinTeamSize: v.MinTeamSize, MaxTeamSize: v.MaxTeamSize,
		ShowDifficulty: v.ShowDifficulty, HasInfrastructureChallenges: v.HasInfrastructureChallenges,
		HintChargeMode: hintChargeModeName(v.HintChargeMode),
		BoardView:      v.BoardView.String(),
	}
}

type setPseudonymRequest struct {
	Pseudonym *string `json:"Pseudonym"`
}

type participantNameResponse struct {
	Pseudonym   *string `json:"Pseudonym"`
	DisplayName string  `json:"DisplayName"`
}

type updateTeamFieldsRequest struct {
	Fields map[string]any `json:"Fields" binding:"required"`
}

// publicEventInfoResponse is the allowlisted event identity/theme needed by
// anonymous event pages. Team and infrastructure internals stay out of it.
type publicEventInfoResponse struct {
	EventID             uuid.UUID              `json:"EventID"`
	Tag                 string                 `json:"Tag"`
	Name                string                 `json:"Name"`
	StartTime           time.Time              `json:"StartTime"`
	FinishTime          *time.Time             `json:"FinishTime"`
	Status              int32                  `json:"Status"`
	Participation       *int32                 `json:"Participation"`
	Registration        int32                  `json:"Registration"`
	RegistrationOpen    bool                   `json:"RegistrationOpen"`
	PublishTime         time.Time              `json:"PublishTime"`
	CanViewResults      bool                   `json:"CanViewResults"`
	ResultsAvailability string                 `json:"ResultsAvailability"`
	CanViewParticipants bool                   `json:"CanViewParticipants"`
	PreviewDescription  string                 `json:"PreviewDescription"`
	PreviewPicture      string                 `json:"PreviewPicture"`
	FooterSignature     json.RawMessage        `json:"FooterSignature" swaggertype:"object"`
	LogoURL             string                 `json:"LogoURL"`
	FaviconURL          string                 `json:"FaviconURL"`
	Theme               eventConfigModel.Theme `json:"Theme"`
	// Countdown policy for the challenges and results pages.
	ShowStartCountdown     bool  `json:"ShowStartCountdown"`
	ShowFinishCountdown    bool  `json:"ShowFinishCountdown"`
	FinishCountdownMinutes int32 `json:"FinishCountdownMinutes"`
	// FinishCountdownMode: before_end | from_start (see the manage config).
	FinishCountdownMode string `json:"FinishCountdownMode"`
	// ResultsPage: the slug of the organizers' own results page this reader may open; "" when there is none or it is not
	// for them. ResultsPageOwn: an own page exists, so the built-in results page is off.
	ResultsPage    string `json:"ResultsPage"`
	ResultsPageOwn bool   `json:"ResultsPageOwn"`
}

func toPublicEventInfoResponse(v eventUseCase.EventInfoView) publicEventInfoResponse {
	var participation *int32
	if v.Participation != nil {
		value := int32(*v.Participation)
		participation = &value
	}
	return publicEventInfoResponse{
		EventID: v.EventID, Tag: v.Tag, Name: v.Name,
		StartTime: v.StartTime, FinishTime: v.FinishTime, Status: int32(v.Status),
		Participation:       participation,
		Registration:        int32(v.Registration),
		RegistrationOpen:    v.RegistrationOpen,
		PublishTime:         v.PublishTime,
		ResultsPage:         v.ResultsPage.Slug,
		ResultsPageOwn:      v.ResultsPage.Own,
		CanViewResults:      v.ResultsAvailability == eventUseCase.ResultsAvailable,
		ResultsAvailability: string(v.ResultsAvailability),
		CanViewParticipants: v.ParticipantsVisibility == eventConfigModel.VisibilityPublic,
		PreviewDescription:  v.PreviewDescription, PreviewPicture: v.PreviewPicture,
		FooterSignature:    v.FooterSignature,
		LogoURL:            v.LogoURL,
		FaviconURL:         v.FaviconURL,
		Theme:              v.Theme,
		ShowStartCountdown: v.Countdown.ShowStart, ShowFinishCountdown: v.Countdown.ShowFinish, FinishCountdownMinutes: v.Countdown.FinishMinutes, FinishCountdownMode: string(v.Countdown.Mode()),
	}
}

func toEventInfoResponse(v eventUseCase.EventInfoView) eventInfoResponse {
	var participation *int32
	if v.Participation != nil {
		p := int32(*v.Participation)
		participation = &p
	}
	return eventInfoResponse{
		EventID:             v.EventID,
		Tag:                 v.Tag,
		Name:                v.Name,
		StartTime:           v.StartTime,
		FinishTime:          v.FinishTime,
		Status:              int32(v.Status),
		Participation:       participation,
		Registration:        int32(v.Registration),
		CanViewResults:      v.ResultsAvailability == eventUseCase.ResultsAvailable,
		ResultsAvailability: string(v.ResultsAvailability),
		CanViewParticipants: v.ParticipantsVisibility == eventConfigModel.VisibilityPublic,
		PreviewDescription:  v.PreviewDescription,
		PreviewPicture:      v.PreviewPicture,
		FooterSignature:     v.FooterSignature,
		LogoURL:             v.LogoURL,
		FaviconURL:          v.FaviconURL,
		Theme:               v.Theme,
		ShowStartCountdown:  v.Countdown.ShowStart, ShowFinishCountdown: v.Countdown.ShowFinish, FinishCountdownMinutes: v.Countdown.FinishMinutes, FinishCountdownMode: string(v.Countdown.Mode()),
	}
}

// joinInfoResponse reports the caller's participation status for an event —
// enough for the client to render "not joined" / "pending" / "approved" /
// "rejected".
type joinInfoResponse struct {
	// Staff: an organiser who is here as a member of the hidden team of the organisers.
	Staff             bool       `json:"Staff"`
	Status            int32      `json:"Status"`
	Invited           bool       `json:"Invited"`
	InvitedTeamName   string     `json:"InvitedTeamName"`
	InvitedTeamID     *uuid.UUID `json:"InvitedTeamID"`
	TeamUnavailable   bool       `json:"TeamUnavailable"`
	InvitationExpired bool       `json:"InvitationExpired"`
	// InvitationAwaitingPublication: the invitation is pending and the event is not
	// published yet, but the join period will be open at publication; it cannot be
	// accepted before then (InvitationExpired is false).
	InvitationAwaitingPublication bool `json:"InvitationAwaitingPublication"`
	// CanWithdraw: an organizer added the caller and they have not answered yet (POST participation/withdraw gives it up).
	CanWithdraw bool `json:"CanWithdraw"`
	// Participation is what the caller can do right now and why not; the event
	// site renders it instead of deriving the rules from dates. Only the
	// join/info read fills it.
	Participation *participationResponse `json:"Participation,omitempty"`
}

// capabilityResponse is one participation action: allowed, or a reason code.
type capabilityResponse struct {
	Allowed bool   `json:"Allowed"`
	Reason  string `json:"Reason"`
}

type participationResponse struct {
	// Phase: not_published, published, started, finished or withdrawn.
	Phase string `json:"Phase"`
	// RegistrationClosesAt is when registration and the team roster close together (null: not on its own).
	RegistrationClosesAt   *time.Time `json:"RegistrationClosesAt"`
	Staff                  bool       `json:"Staff"`
	Manager                bool       `json:"Manager"`
	RegistrationWindowOpen bool       `json:"RegistrationWindowOpen"`
	RosterOpen             bool       `json:"RosterOpen"`
	// RegistrationReason and RosterReason: why registration or the roster is closed ("" while open).
	RegistrationReason string             `json:"RegistrationReason"`
	RosterReason       string             `json:"RosterReason"`
	Register           capabilityResponse `json:"Register"`
	CreateTeam         capabilityResponse `json:"CreateTeam"`
	JoinTeam           capabilityResponse `json:"JoinTeam"`
	LeaveTeam          capabilityResponse `json:"LeaveTeam"`
	ManageTeam         capabilityResponse `json:"ManageTeam"`
	RemoveMember       capabilityResponse `json:"RemoveMember"`
	DisbandTeam        capabilityResponse `json:"DisbandTeam"`
	FormTeam           capabilityResponse `json:"FormTeam"`
	// TeamFormed: the caller's team roster is closed for good.
	TeamFormed bool `json:"TeamFormed"`
	// TeamNeedsConfirmation: the caller's team waits for its captain to confirm the roster (late-join team events only).
	TeamNeedsConfirmation bool               `json:"TeamNeedsConfirmation"`
	EditAnswers           capabilityResponse `json:"EditAnswers"`
	SeeTasks              capabilityResponse `json:"SeeTasks"`
	Submit                capabilityResponse `json:"Submit"`
}

func toCapabilityResponse(c eventUseCase.Capability) capabilityResponse {
	return capabilityResponse{Allowed: c.Allowed, Reason: string(c.Reason)}
}

func toParticipationResponse(s *eventUseCase.ParticipationState) *participationResponse {
	if s == nil {
		return nil
	}
	return &participationResponse{
		Phase: participationPhase(s.Phase), RegistrationClosesAt: s.RegistrationClosesAt, Staff: s.Staff, Manager: s.Manager,
		RegistrationWindowOpen: s.RegistrationWindowOpen, RosterOpen: s.RosterOpen,
		RegistrationReason: string(s.RegistrationReason), RosterReason: string(s.RosterReason),
		Register: toCapabilityResponse(s.Register), CreateTeam: toCapabilityResponse(s.CreateTeam), JoinTeam: toCapabilityResponse(s.JoinTeam),
		LeaveTeam: toCapabilityResponse(s.LeaveTeam), ManageTeam: toCapabilityResponse(s.ManageTeam),
		RemoveMember: toCapabilityResponse(s.RemoveMember), DisbandTeam: toCapabilityResponse(s.DisbandTeam),
		FormTeam: toCapabilityResponse(s.FormTeam), TeamFormed: s.TeamFormed, TeamNeedsConfirmation: s.TeamNeedsConfirmation,
		EditAnswers: toCapabilityResponse(s.EditAnswers), SeeTasks: toCapabilityResponse(s.SeeTasks), Submit: toCapabilityResponse(s.Submit),
	}
}

func participationPhase(s eventModel.LifecycleStatus) string {
	switch s {
	case eventModel.LifecyclePublished:
		return "published"
	case eventModel.LifecycleStarted:
		return "started"
	case eventModel.LifecycleFinished:
		return "finished"
	case eventModel.LifecycleWithdrawn:
		return "withdrawn"
	default:
		return "not_published"
	}
}

func toJoinInfoResponse(v eventUseCase.JoinInfoView) joinInfoResponse {
	return joinInfoResponse{Staff: v.Staff, Status: int32(v.Status), Invited: v.Invited, InvitedTeamName: v.InvitedTeamName, InvitedTeamID: v.InvitedTeamID, TeamUnavailable: v.TeamUnavailable, InvitationExpired: v.InvitationExpired, InvitationAwaitingPublication: v.InvitationAwaitingPublication, CanWithdraw: v.CanWithdraw, Participation: toParticipationResponse(v.Participation)}
}

// unlockHintRequest carries the price the person saw when asking to open a hint.
type unlockHintRequest struct {
	ExpectedCost *int32 `json:"ExpectedCost"`
}

type createTeamRequest struct {
	Name   string         `json:"Name"`
	Fields map[string]any `json:"Fields"`
}

type joinTeamRequest struct {
	JoinCode string `json:"JoinCode"`
}

type regenerateJoinCodeRequest struct {
	Expiry string `json:"Expiry"`
}

type updateTeamRequest struct {
	Name string `json:"Name"`
}

type transferCaptainRequest struct {
	UserID uuid.UUID `json:"UserID"`
}

type submitChallengeRequest struct {
	Answer string `json:"Answer"`
	// Options answers a one- or several-option task, Matches a matching table (every left item with one right item);
	// either stands instead of Answer. The ids are those of the task's snapshot.
	Options []uuid.UUID    `json:"Options"`
	Matches []matchRequest `json:"Matches"`
}

type matchRequest struct {
	Left  uuid.UUID `json:"Left"`
	Right uuid.UUID `json:"Right"`
}

func toChoice(options []uuid.UUID, matches []matchRequest) eventChallengeModel.Choice {
	choice := eventChallengeModel.Choice{Options: options}
	for _, match := range matches {
		choice.Matches = append(choice.Matches, eventChallengeModel.Match{Left: match.Left, Right: match.Right})
	}
	return choice
}

type submitChallengeResponse struct {
	Lab     *labview.ParticipantLabResponse `json:"Lab" extensions:"x-nullable"`
	Correct bool                            `json:"Correct"`
	// FirstSolve is false whenever the event does not tell participants who solves what.
	FirstSolve bool `json:"FirstSolve"`
	// LastAnswer is the own team's newest answer to the task (the one just given); null when the event hides it.
	LastAnswer *lastAnswerResponse `json:"LastAnswer"`
}

// ownTeamResponse carries no account ids: Role says whether the caller is the captain.
type ownTeamResponse struct {
	// Moderators: the team is the hidden team of the organisers.
	Moderators bool      `json:"Moderators"`
	ID         uuid.UUID `json:"ID"`
	Name       string    `json:"Name"`
	JoinCode   string    `json:"JoinCode"`
	// JoinCode and JoinCodeExpiresAt are sent to the captain only.
	JoinCodeExpiresAt *time.Time     `json:"JoinCodeExpiresAt"`
	MemberCount       int32          `json:"MemberCount"`
	ExtraFields       map[string]any `json:"ExtraFields"`
	ErasedFields      []string       `json:"ErasedFields,omitempty"`
	Role              int16          `json:"Role"`
	Admitted          bool           `json:"Admitted"`
	MinTeamSize       int32          `json:"MinTeamSize"`
	MaxTeamSize       int32          `json:"MaxTeamSize"`
	// MissingFields lists the required team fields still unfilled;
	// BlockingFields: solution submissions wait until they are.
	MissingFields  []string `json:"MissingFields"`
	BlockingFields bool     `json:"BlockingFields"`
	// Formed: the roster is closed for good (FormedAt says when).
	Formed   bool       `json:"Formed"`
	FormedAt *time.Time `json:"FormedAt"`
	// Notice is one neutral line when the jury suspended or excluded the team; empty otherwise. Only the team sees it.
	Notice string `json:"Notice"`
	// CanAppeal: the latest decision about the team can be appealed now; the page shows the appeal button only then.
	CanAppeal bool `json:"CanAppeal"`
}

func toOwnTeamResponse(v eventUseCase.OwnTeamView) ownTeamResponse {
	return ownTeamResponse{Moderators: usertext.IsOrganisersTeam(v.Name), ID: v.ID, Name: v.Name, JoinCode: v.JoinCode, JoinCodeExpiresAt: v.JoinCodeExpiresAt, MemberCount: v.MemberCount, ExtraFields: v.ExtraFields, ErasedFields: v.ErasedFields, Role: int16(v.Role),
		Admitted: v.Admitted, MinTeamSize: v.MinTeamSize, MaxTeamSize: v.MaxTeamSize,
		MissingFields: nonNilKeys(v.MissingFields), BlockingFields: v.BlockingFields, Formed: v.Formed, FormedAt: v.FormedAt, Notice: v.Notice, CanAppeal: v.CanAppeal}
}

func hintChargeModeName(m eventConfigModel.HintChargeMode) string {
	if m == eventConfigModel.HintChargeBalance {
		return "balance"
	}
	return "reward"
}
