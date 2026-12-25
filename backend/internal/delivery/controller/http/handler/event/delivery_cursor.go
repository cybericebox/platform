package event

import (
	"encoding/base64"
	"encoding/json"
	"time"

	"github.com/gofrs/uuid"

	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
)

// The cursor of a page of deliveries is the last row of the page before, as opaque text.
type deliveryCursorJSON struct {
	At      time.Time `json:"t"`
	User    uuid.UUID `json:"u"`
	Version uuid.UUID `json:"v"`
}

func encodeDeliveryCursor(c eventUseCase.DeliveryCursor) string {
	raw, _ := json.Marshal(deliveryCursorJSON{At: c.CreatedAt, User: c.UserID, Version: c.FormVersionID})
	return base64.RawURLEncoding.EncodeToString(raw)
}

func decodeDeliveryCursor(text string) (eventUseCase.DeliveryCursor, bool) {
	raw, err := base64.RawURLEncoding.DecodeString(text)
	if err != nil {
		return eventUseCase.DeliveryCursor{}, false
	}
	var c deliveryCursorJSON
	if json.Unmarshal(raw, &c) != nil || c.At.IsZero() || c.User == uuid.Nil || c.Version == uuid.Nil {
		return eventUseCase.DeliveryCursor{}, false
	}
	return eventUseCase.DeliveryCursor{CreatedAt: c.At, UserID: c.User, FormVersionID: c.Version}, true
}
