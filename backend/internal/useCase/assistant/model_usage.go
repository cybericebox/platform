package assistant

import (
	"context"
	"fmt"
	"time"

	brainv2 "github.com/cybericebox/cyber-brain-api/gen/cybericebox/brain/v2"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	assistantModel "github.com/cybericebox/platform/backend/internal/model/assistant"
)

// ModelUsageStore keeps the summed use of the models.
type ModelUsageStore interface {
	Mark(ctx context.Context) (assistantModel.ModelUsageMark, bool, error)
	Add(ctx context.Context, from, next assistantModel.ModelUsageMark, batch assistantModel.ModelUsageBatch) error
	Sum(ctx context.Context, from, to time.Time) ([]assistantModel.ModelUsageRow, bool, error)
}

// modelUsagePages bounds one pass; what is left is read by the next one.
const modelUsagePages = 50

// PullModelUsage reads what the models were used for since the last read and adds it to the daily sums. Only the calls of
// models and the losses are taken: nothing of a chat or a module is kept. It is meant for the leader replica only; a brain
// that keeps no such events is left alone.
func (u *UseCase) PullModelUsage(ctx context.Context) error {
	if u.modelUsage == nil {
		return nil
	}
	client, err := u.modelsClient(ctx)
	if err != nil || client == nil {
		return err
	}
	conn, found, err := u.current(ctx)
	if err != nil || !found {
		return err
	}
	// A mark belongs to one brain and one tenant: after a new connection the events are read from the start.
	source := conn.GRPCEndpoint + "|" + conn.Tenant
	mark, _, err := u.modelUsage.Mark(ctx)
	if err != nil {
		return fmt.Errorf("read the mark of the model usage: %w", err)
	}
	var addresses func(role string) string
	for range modelUsagePages {
		after := ""
		if mark.Source == source {
			after = mark.Mark
		}
		page, err := client.ListCreationEvents(ctx, after, 0)
		if status.Code(err) == codes.Unimplemented {
			return nil
		}
		if err != nil {
			return fmt.Errorf("list the events of the brain: %w", err)
		}
		if addresses == nil {
			if addresses, err = u.modelAddresses(ctx); err != nil {
				return err
			}
		}
		next := assistantModel.ModelUsageMark{Source: source, Mark: page.GetNext(), ReadAt: u.now().UTC()}
		if err = u.modelUsage.Add(ctx, mark, next, usageBatch(page, addresses, next.ReadAt)); err != nil {
			return fmt.Errorf("keep the model usage: %w", err)
		}
		mark = next
		if !page.GetMore() {
			return nil
		}
	}
	return nil
}

// modelAddresses says which server a role is served by now. The events name no address, so the setting at the time of the
// read stands in for that of the time of the call.
func (u *UseCase) modelAddresses(ctx context.Context) (func(role string) string, error) {
	setting, err := u.Inference(ctx)
	if err != nil {
		return nil, fmt.Errorf("read the servers of the models: %w", err)
	}
	return func(role string) string {
		if server, own := setting.RoleServers[role]; own {
			return server.BaseURL
		}
		return setting.BaseURL
	}, nil
}

func day(t time.Time) time.Time { return t.UTC().Truncate(24 * time.Hour) }

func usageBatch(page *brainv2.ListCreationEventsResponse, address func(string) string, readAt time.Time) assistantModel.ModelUsageBatch {
	batch := assistantModel.ModelUsageBatch{Usage: map[assistantModel.ModelUsageKey]assistantModel.ModelUsage{}}
	at := func(e *brainv2.CreationEvent) time.Time {
		if e.GetAt() == nil {
			return day(readAt)
		}
		return day(e.GetAt().AsTime())
	}
	if page.GetGap() {
		// What was lost came before the first event left, or before now when none is.
		first := day(readAt)
		if events := page.GetEvents(); len(events) > 0 {
			first = at(events[0])
		}
		batch.Gaps = append(batch.Gaps, first)
	}
	for _, event := range page.GetEvents() {
		if event.GetEventsLost() != nil {
			batch.Gaps = append(batch.Gaps, at(event))
			continue
		}
		call := event.GetModelCall()
		if call == nil {
			continue
		}
		key := assistantModel.ModelUsageKey{Day: at(event), Endpoint: address(call.GetRole()), RoleKey: call.GetRole(), Model: call.GetModel()}
		sum := batch.Usage[key]
		sum.Calls++
		if call.GetOutcome() == brainv2.Outcome_OUTCOME_FAILED {
			sum.FailedCalls++
		}
		if call.InputTokens == nil && call.OutputTokens == nil {
			sum.CallsWithoutTokens++
		}
		sum.InputTokens += call.GetInputTokens()
		sum.CachedInputTokens += call.GetCachedInputTokens()
		sum.OutputTokens += call.GetOutputTokens()
		if call.Cost != nil {
			sum.Cost += call.GetCost()
			sum.CostedCalls++
		} else {
			sum.UnpricedInputTokens += call.GetInputTokens()
			sum.UnpricedCachedInputTokens += call.GetCachedInputTokens()
			sum.UnpricedOutputTokens += call.GetOutputTokens()
		}
		batch.Usage[key] = sum
	}
	return batch
}
