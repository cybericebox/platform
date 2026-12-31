package useCase

import (
	"context"
	"net/http"
	"time"

	"github.com/gofrs/uuid"

	assistantModel "github.com/cybericebox/platform/backend/internal/model/assistant"
	assistantUseCase "github.com/cybericebox/platform/backend/internal/useCase/assistant"
	exerciseUseCase "github.com/cybericebox/platform/backend/internal/useCase/exercise"
)

// BrainConnection is the connection to cyber-brain with the answer of its last check.
func (u *UseCase) BrainConnection(ctx context.Context, force bool) (assistantUseCase.ConnectionView, error) {
	return u.Assistant.BrainConnection(ctx, force)
}

// ConnectBrain enrolls the platform at cyber-brain and replaces the stored connection.
func (u *UseCase) ConnectBrain(ctx context.Context, in assistantUseCase.ConnectInput) (assistantUseCase.ConnectionView, error) {
	return u.Assistant.ConnectBrain(ctx, in)
}

// DisconnectBrain removes the connection to cyber-brain.
func (u *UseCase) DisconnectBrain(ctx context.Context) error {
	return u.Assistant.DisconnectBrain(ctx)
}

// AssistantConnected says whether cyber-brain is connected (the HTTP handler's port).
func (u *UseCase) AssistantConnected(ctx context.Context) (bool, error) {
	return u.Assistant.Connected(ctx)
}

// AssistantProxy passes one call of the authoring chat to cyber-brain as the user (the HTTP handler's port).
func (u *UseCase) AssistantProxy(ctx context.Context, user uuid.UUID, call assistantUseCase.Call) (*http.Response, error) {
	return u.Assistant.Proxy(ctx, user, call)
}

// AssistantSaveSession imports the finished task of a chat session into the catalog and tells the brain (done), or
// queues the background import of a task with device images (not done yet).
func (u *UseCase) AssistantSaveSession(ctx context.Context, actor exerciseUseCase.Actor, sessionID string) (bool, error) {
	return u.Assistant.SaveSession(ctx, actor, sessionID)
}

// AssistantSaveStatus is where the save of the author's session stands (the HTTP handler's port).
func (u *UseCase) AssistantSaveStatus(ctx context.Context, user uuid.UUID, sessionID string) (assistantUseCase.SaveStatus, error) {
	return u.Assistant.SaveStatus(ctx, user, sessionID)
}

// The statistics collection settings (platform admins; the HTTP handler's port).

func (u *UseCase) AssistantStatsDefaults(ctx context.Context) ([]assistantUseCase.SourceMode, error) {
	return u.Assistant.StatsDefaults(ctx)
}

func (u *UseCase) AssistantSetStatsDefault(ctx context.Context, source string, mode assistantModel.StatsMode) error {
	return u.Assistant.SetStatsDefault(ctx, source, mode)
}

func (u *UseCase) AssistantEventStats(ctx context.Context, event uuid.UUID) (assistantUseCase.EventStatsMode, error) {
	return u.Assistant.EventStats(ctx, event)
}

func (u *UseCase) AssistantSetEventStats(ctx context.Context, event uuid.UUID, mode assistantModel.StatsMode) error {
	return u.Assistant.SetEventStats(ctx, event, mode)
}

// The grader runs of a variant (the HTTP handler's port): authorized like the variant's test deploy.

func (u *UseCase) StartGraderRun(ctx context.Context, actor exerciseUseCase.Actor, exerciseID, versionID, variantID uuid.UUID) (assistantModel.Run, error) {
	return u.Assistant.StartGraderRun(ctx, actor, exerciseID, versionID, variantID)
}

func (u *UseCase) GraderRuns(ctx context.Context, actor exerciseUseCase.Actor, exerciseID, versionID, variantID uuid.UUID) ([]assistantModel.Run, error) {
	return u.Assistant.GraderRuns(ctx, actor, exerciseID, versionID, variantID)
}

func (u *UseCase) GraderRun(ctx context.Context, actor exerciseUseCase.Actor, exerciseID, versionID, variantID, runID uuid.UUID) (assistantUseCase.RunView, error) {
	return u.Assistant.GraderRun(ctx, actor, exerciseID, versionID, variantID, runID)
}

func (u *UseCase) StopGraderRun(ctx context.Context, actor exerciseUseCase.Actor, exerciseID, versionID, variantID, runID uuid.UUID) (assistantModel.Run, error) {
	return u.Assistant.StopGraderRun(ctx, actor, exerciseID, versionID, variantID, runID)
}

func (u *UseCase) GraderRunEvents(ctx context.Context, actor exerciseUseCase.Actor, exerciseID, versionID, variantID, runID uuid.UUID) (func(ctx context.Context, after int64, limit int) ([]assistantModel.RunEvent, assistantModel.RunState, error), error) {
	return u.Assistant.GraderRunEvents(ctx, actor, exerciseID, versionID, variantID, runID)
}

// The opponent runs of a variant (the HTTP handler's port): authorized like the variant's test deploy.

func (u *UseCase) StartOpponentRun(ctx context.Context, actor exerciseUseCase.Actor, exerciseID, versionID, variantID uuid.UUID, index int) (assistantModel.Run, error) {
	return u.Assistant.StartOpponentRun(ctx, actor, exerciseID, versionID, variantID, index)
}

func (u *UseCase) StartOpponentRuns(ctx context.Context, actor exerciseUseCase.Actor, exerciseID, versionID, variantID uuid.UUID, indexes []int) ([]assistantModel.Run, error) {
	return u.Assistant.StartOpponentRuns(ctx, actor, exerciseID, versionID, variantID, indexes)
}

func (u *UseCase) OpponentRuns(ctx context.Context, actor exerciseUseCase.Actor, exerciseID, versionID, variantID uuid.UUID, index int) ([]assistantModel.Run, error) {
	return u.Assistant.OpponentRuns(ctx, actor, exerciseID, versionID, variantID, index)
}

func (u *UseCase) OpponentRun(ctx context.Context, actor exerciseUseCase.Actor, exerciseID, versionID, variantID uuid.UUID, index int, runID uuid.UUID) (assistantUseCase.RunView, error) {
	return u.Assistant.OpponentRun(ctx, actor, exerciseID, versionID, variantID, index, runID)
}

func (u *UseCase) StopOpponentRun(ctx context.Context, actor exerciseUseCase.Actor, exerciseID, versionID, variantID uuid.UUID, index int, runID uuid.UUID) (assistantModel.Run, error) {
	return u.Assistant.StopOpponentRun(ctx, actor, exerciseID, versionID, variantID, index, runID)
}

func (u *UseCase) OpponentRunEvents(ctx context.Context, actor exerciseUseCase.Actor, exerciseID, versionID, variantID uuid.UUID, index int, runID uuid.UUID) (func(ctx context.Context, after int64, limit int) ([]assistantModel.RunEvent, assistantModel.RunState, error), error) {
	return u.Assistant.OpponentRunEvents(ctx, actor, exerciseID, versionID, variantID, index, runID)
}

// Inference reads where the models of cyber-brain come from.
func (u *UseCase) Inference(ctx context.Context) (assistantUseCase.InferenceView, error) {
	return u.Assistant.Inference(ctx)
}

// SetInference changes the source of the models.
func (u *UseCase) SetInference(ctx context.Context, in assistantUseCase.InferenceInput, ifRevision string) (assistantUseCase.InferenceView, error) {
	return u.Assistant.SetInference(ctx, in, ifRevision)
}

// ResetInference goes back to the default source of the models.
func (u *UseCase) ResetInference(ctx context.Context, ifRevision string) (assistantUseCase.InferenceView, error) {
	return u.Assistant.ResetInference(ctx, ifRevision)
}

// BrainState is the version, limits and use of the connected brain.
func (u *UseCase) BrainState(ctx context.Context) (assistantUseCase.ServerStateView, error) {
	return u.Assistant.BrainState(ctx)
}

// SetInferenceRole gives one role its model; the other roles are not touched.
func (u *UseCase) SetInferenceRole(ctx context.Context, role string, in assistantUseCase.RoleInput, ifRevision string) (assistantUseCase.InferenceView, error) {
	return u.Assistant.SetInferenceRole(ctx, role, in, ifRevision)
}

// RemoveInferenceRole takes the model and the server of one role away.
func (u *UseCase) RemoveInferenceRole(ctx context.Context, role, ifRevision string) (assistantUseCase.InferenceView, error) {
	return u.Assistant.RemoveInferenceRole(ctx, role, ifRevision)
}

// CheckInferenceRole tries the change of one role.
func (u *UseCase) CheckInferenceRole(ctx context.Context, role string, in assistantUseCase.RoleInput) (assistantUseCase.InferenceCheck, error) {
	return u.Assistant.CheckInferenceRole(ctx, role, in)
}

// Usage counts the use of the assistant in a period.
func (u *UseCase) Usage(ctx context.Context, from, to *time.Time) (assistantUseCase.UsageView, error) {
	return u.Assistant.Usage(ctx, from, to)
}

// CheckInference tries a change of the source of the models.
func (u *UseCase) CheckInference(ctx context.Context, in assistantUseCase.InferenceInput) (assistantUseCase.InferenceCheck, error) {
	return u.Assistant.CheckInference(ctx, in)
}
