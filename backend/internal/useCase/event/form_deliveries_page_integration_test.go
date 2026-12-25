package event_test

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	eventFormModel "github.com/cybericebox/platform/backend/internal/model/eventForm"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// The deliveries of a form come by pages with a cursor; the plain list is still the first page, so a screen that never heard of
// pages keeps working.
func TestFormDeliveriesPageWithACursor(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	member := f.secondMember(t)
	form, err := f.uc.CreateEventForm(ctx, f.eventID, proofForm())
	require.NoError(t, err)
	require.NoError(t, f.uc.AssignEventForm(ctx, f.eventID, form.ID, event.CreateEventFormAssignmentInput{Enabled: true, Rule: eventFormModel.Assignment{
		Trigger: eventFormModel.TriggerManual, Audience: eventFormModel.Audience{Kind: eventFormModel.AudienceSelectedUsers, UserIDs: []uuid.UUID{f.captainID, member}},
		Presentation: eventFormModel.PresentationTask}}))

	all, err := f.uc.ListEventFormDeliveries(ctx, f.eventID, form.ID)
	require.NoError(t, err)
	require.Len(t, all, 2, "the plain list is the first page, whole while the form is small")

	first, err := f.uc.ListEventFormDeliveriesPage(ctx, f.eventID, form.ID, nil, 1)
	require.NoError(t, err)
	require.Len(t, first.Items, 1)
	require.NotNil(t, first.Next, "another page follows")
	second, err := f.uc.ListEventFormDeliveriesPage(ctx, f.eventID, form.ID, first.Next, 1)
	require.NoError(t, err)
	require.Len(t, second.Items, 1)
	require.Nil(t, second.Next, "the last page has no cursor")
	require.NotEqual(t, first.Items[0].UserID, second.Items[0].UserID)
	require.ElementsMatch(t, []uuid.UUID{all[0].UserID, all[1].UserID}, []uuid.UUID{first.Items[0].UserID, second.Items[0].UserID})

	// a limit is bounded, whatever the caller asks for
	big, err := f.uc.ListEventFormDeliveriesPage(ctx, f.eventID, form.ID, nil, 100000)
	require.NoError(t, err)
	require.Len(t, big.Items, 2)
	require.Nil(t, big.Next)
}
