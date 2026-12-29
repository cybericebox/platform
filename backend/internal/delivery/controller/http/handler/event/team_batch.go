package event

import (
	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/audit"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
)

type batchTeamMemberRequest struct {
	Email string `json:"Email"`
	// UserID names a person found by the people search, instead of an address.
	UserID    uuid.UUID `json:"UserID"`
	FirstName string    `json:"FirstName"`
	LastName  string    `json:"LastName"`
	// Fields prefill the participant form answers (CSV import).
	Fields map[string]any `json:"Fields"`
}

type batchTeamRequest struct {
	Name          string                   `json:"Name"`
	CaptainEmail  string                   `json:"CaptainEmail"`
	CaptainUserID uuid.UUID                `json:"CaptainUserID"`
	Members       []batchTeamMemberRequest `json:"Members"`
	Fields        map[string]any           `json:"Fields"`
}

type createManagedTeamsRequest struct {
	Teams []batchTeamRequest `json:"Teams" binding:"required"`
	refusedDryRun
	// Import marks a CSV import: team and member fields are checked by type
	// only, required ones may stay empty.
	Import bool `json:"Import"`
	// SendEmails false creates the same invitations without any email (people
	// accept on the event site). Omitted means send.
	SendEmails *bool `json:"SendEmails"`
}

type batchTeamIssueResponse struct {
	// Team is the index in the request; -1 is about the whole batch.
	Team   int        `json:"Team"`
	Email  string     `json:"Email,omitempty"`
	UserID *uuid.UUID `json:"UserID,omitempty"`
	Code   string     `json:"Code"`
	// Field is the question whose answer was refused, when one question is to blame.
	Field string `json:"Field,omitempty"`
}

type batchTeamOutcomeResponse struct {
	ID      uuid.UUID `json:"ID"`
	Name    string    `json:"Name"`
	Created bool      `json:"Created"`
}

type createManagedTeamsResponse struct {
	Issues    []batchTeamIssueResponse   `json:"Issues"`
	Teams     []batchTeamOutcomeResponse `json:"Teams"`
	Assigned  int                        `json:"Assigned"`
	Invited   int                        `json:"Invited"`
	Unchanged int                        `json:"Unchanged"`
	NotSent   []string                   `json:"NotSent"`
	// NotSentUserIDs, PendingEmails and PendingUserIDs name people as the request did.
	NotSentUserIDs []uuid.UUID `json:"NotSentUserIDs,omitempty"`
	PendingEmails  []string    `json:"PendingEmails,omitempty"`
	PendingUserIDs []uuid.UUID `json:"PendingUserIDs,omitempty"`
}

// @Summary Create event teams with members and invitations (moderator)
// @Description One transaction: with any issue nothing is written and Issues lists them. Approved participants join at once; other addresses get a pending team invitation (a pending account is created for unknown ones). Idempotent per address.
// @Tags events
// @Accept json
// @Param id path string true "event ID"
// @Param body body createManagedTeamsRequest true "teams"
// @Success 200 {object} response.Response{data=createManagedTeamsResponse}
// @Router /events/{id}/manage/teams/batch [post]
func (h *Handler) createManagedTeams(ctx *gin.Context) { h.addTeams(ctx, false) }

// @Summary Check a batch of teams: the issues and counts, with nothing written or sent
// @Tags events
// @Accept json
// @Param id path string true "event ID"
// @Param body body createManagedTeamsRequest true "teams"
// @Success 200 {object} response.Response{data=createManagedTeamsResponse}
// @Router /events/{id}/manage/teams/batch/check [post]
func (h *Handler) checkManagedTeams(ctx *gin.Context) { h.addTeams(ctx, true) }

func (h *Handler) addTeams(ctx *gin.Context, dryRun bool) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithUnauthenticated(ctx)
		return
	}
	var req createManagedTeamsRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	if req.DryRun {
		response.AbortWithBadRequest(ctx, errDryRunHere)
		return
	}
	in := make([]eventUseCase.BatchTeamInput, 0, len(req.Teams))
	for _, team := range req.Teams {
		members := make([]eventUseCase.BatchTeamMemberInput, 0, len(team.Members))
		for _, member := range team.Members {
			members = append(members, eventUseCase.BatchTeamMemberInput{Email: member.Email, UserID: member.UserID, FirstName: member.FirstName, LastName: member.LastName, Fields: member.Fields})
		}
		in = append(in, eventUseCase.BatchTeamInput{Name: team.Name, CaptainEmail: team.CaptainEmail, CaptainUserID: team.CaptainUserID, Members: members, Fields: team.Fields, Partial: req.Import})
	}
	result, err := h.useCase.CreateManagedTeams(ctx, eventID, claims.UserID, in, dryRun, req.SendEmails != nil && !*req.SendEmails)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	out := createManagedTeamsResponse{
		Issues: make([]batchTeamIssueResponse, 0, len(result.Issues)), Teams: make([]batchTeamOutcomeResponse, 0, len(result.Teams)),
		Assigned: result.Assigned, Invited: result.Invited, Unchanged: result.Unchanged, NotSent: result.NotSent,
		NotSentUserIDs: result.NotSentUserIDs, PendingEmails: result.PendingEmails, PendingUserIDs: result.PendingUserIDs,
	}
	if out.NotSent == nil {
		out.NotSent = []string{}
	}
	for _, issue := range result.Issues {
		item := batchTeamIssueResponse{Team: issue.Team, Email: issue.Email, Code: issue.Code, Field: issue.Field}
		if !issue.UserID.IsNil() {
			item.UserID = &issue.UserID
		}
		out.Issues = append(out.Issues, item)
	}
	for _, team := range result.Teams {
		out.Teams = append(out.Teams, batchTeamOutcomeResponse{ID: team.ID, Name: team.Name, Created: team.Created})
	}
	if dryRun {
		audit.Skip(ctx)
	}
	for _, team := range result.Teams {
		if team.Created && !dryRun {
			audit.AddCreated(ctx, "team", team.ID.String())
		}
	}
	response.AbortWithData(ctx, out)
}
