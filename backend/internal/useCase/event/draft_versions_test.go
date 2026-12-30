package event

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
)

type landingRepo struct {
	IRepository
	landing, draft []byte
	saved          int
}

func (r *landingRepo) GetEventContentSettings(context.Context, uuid.UUID) (postgres.GetEventContentSettingsRow, error) {
	return postgres.GetEventContentSettingsRow{LandingDocument: r.landing, LandingDraft: r.draft}, nil
}

func (r *landingRepo) SaveEventLandingDraft(context.Context, postgres.SaveEventLandingDraftParams) (int64, error) {
	r.saved++
	return 1, nil
}

func TestSaveLandingDraftRefusesAnotherPersonsText(t *testing.T) {
	eventID := uuid.Must(uuid.NewV7())
	theirs := eventContentModel.Document{Blocks: []eventContentModel.Block{{ID: "a", Type: "divider"}}}
	r := &landingRepo{landing: []byte(`{"blocks":[]}`), draft: []byte(`{"blocks":[{"type":"divider","id":"a"}]}`)}
	u := NewEventUseCase(Dependencies{Repo: r})
	mine := eventContentModel.Document{Blocks: []eventContentModel.Block{{ID: "b", Type: "divider"}}}

	// The version of the text read before somebody else wrote theirs.
	stale := eventModel.WithExpectedVersion(context.Background(), eventContentModel.DocumentVersion(eventContentModel.Document{Blocks: []eventContentModel.Block{}}))
	if err := u.SaveLandingDraft(stale, eventID, mine); !eventModel.ErrEventModified.Err().Is(err) || r.saved != 0 {
		t.Fatalf("stale: err %v, writes %d", err, r.saved)
	}
	// The version of what is stored now, however the database wrote its keys down.
	fresh := eventModel.WithExpectedVersion(context.Background(), eventContentModel.DocumentVersion(theirs))
	if err := u.SaveLandingDraft(fresh, eventID, mine); err != nil || r.saved != 1 {
		t.Fatalf("fresh: err %v, writes %d", err, r.saved)
	}
}
