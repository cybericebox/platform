package inboxModel_test

import (
	"strings"
	"testing"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/model/notification/emaildefaults"
	"github.com/cybericebox/platform/backend/internal/model/notification/inappdefaults"
	inboxModel "github.com/cybericebox/platform/backend/internal/model/notification/inbox"
	notificationTypes "github.com/cybericebox/platform/backend/internal/model/notification/types"
)

// aboutAnEvent reports whether the type is a notification about one event.
func aboutAnEvent(typ string) bool {
	for _, prefix := range []string{"event.", "participant.", "registry.event_secret.", "resources.reservation.ending"} {
		if strings.HasPrefix(typ, prefix) {
			return true
		}
	}
	return false
}

// A new notification about an event cannot be added without saying who is told about it.
func TestEveryEventNotificationSaysWhoIsTold(t *testing.T) {
	seen := map[string]bool{}
	for _, info := range notificationTypes.Types() {
		seen[string(info.Type)] = true
	}
	for _, typ := range notificationTypes.EventScopedTypes() {
		seen[string(typ)] = true
	}
	for _, template := range inappdefaults.All(inappdefaults.UK) {
		seen[template.Type] = true
	}
	for _, template := range emaildefaults.All(emaildefaults.UK) {
		seen[template.Type] = true
	}
	for _, typ := range []string{inboxModel.TypeApplicationSubmitted, inboxModel.TypeLabRevealTimedOut, inboxModel.TypeReservationEnding,
		inboxModel.TypeRegistrySecretBroken, inboxModel.TypeRegistrySecretRestored, inboxModel.TypeQuestionCorrected} {
		seen[typ] = true
	}
	found := 0
	for typ := range seen {
		if !aboutAnEvent(typ) {
			continue
		}
		found++
		if !inboxModel.ListedForAnEvent(typ) {
			t.Errorf("%s: not in the table of who is told (event_rights.go)", typ)
		}
	}
	if found < 25 {
		t.Errorf("only %d event notifications found: the test reads the wrong lists", found)
	}
}

func TestEventStaffRight(t *testing.T) {
	if got := inboxModel.EventStaffRight("event.something.new"); got != rights.EventSettingsEdit {
		t.Errorf("a type without a right goes to %s", got)
	}
	if got := inboxModel.EventStaffRight(inboxModel.TypeApplicationSubmitted); got != rights.EventParticipantsEdit {
		t.Errorf("a request to join goes to %s", got)
	}
}
