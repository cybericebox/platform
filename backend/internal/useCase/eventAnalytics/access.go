package eventAnalytics

import (
	"context"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/model"
	eventAnalyticsModel "github.com/cybericebox/platform/backend/internal/model/eventAnalytics"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
)

// EventAnalyticsAccess is what the viewer may see in the event's analytics, by their rights at the event. Which routes
// they may open is the table of rights; this narrows the answer of a route.
func (u *EventAnalyticsUseCase) EventAnalyticsAccess(ctx context.Context, eventID uuid.UUID, viewer rbac.Claims) (eventAnalyticsModel.Access, error) {
	var access eventAnalyticsModel.Access
	event := rights.Event(eventID)
	for _, level := range []struct {
		right rights.Right
		on    rights.Object
		dst   *bool
	}{
		{rights.EventStatsView, event, &access.Sections},
		{rights.EventStatsSensitive, event, &access.Sensitive},
		{rights.EventAnswersView, event, &access.Answers},
		{rights.EventExport, event, &access.Export},
		{rights.EventStatsPeople, event, &access.People},
		// Traffic is a figure of the platform: its analytics, on everything.
		{rights.AnalyticsView, rights.All(), &access.Traffic},
	} {
		held, err := rights.Can(ctx, viewer.UserID, level.right, level.on)
		if err != nil {
			return eventAnalyticsModel.Access{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read your rights").Err()
		}
		*level.dst = held
	}
	return access, nil
}
