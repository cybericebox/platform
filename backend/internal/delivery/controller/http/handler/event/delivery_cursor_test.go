package event

import (
	"testing"
	"time"

	"github.com/gofrs/uuid"

	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
)

func TestDeliveryCursorRoundTrip(t *testing.T) {
	in := eventUseCase.DeliveryCursor{CreatedAt: time.Date(2026, 12, 22, 10, 0, 0, 123456000, time.UTC), UserID: uuid.Must(uuid.NewV7()), FormVersionID: uuid.Must(uuid.NewV7())}
	out, ok := decodeDeliveryCursor(encodeDeliveryCursor(in))
	if !ok || !out.CreatedAt.Equal(in.CreatedAt) || out.UserID != in.UserID || out.FormVersionID != in.FormVersionID {
		t.Fatalf("round trip: %+v ok=%v", out, ok)
	}
	for _, bad := range []string{"", "!!!", "e30", "bm90LWpzb24"} {
		if _, ok = decodeDeliveryCursor(bad); ok {
			t.Errorf("%q must not decode", bad)
		}
	}
}
