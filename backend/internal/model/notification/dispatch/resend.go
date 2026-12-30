package dispatchModel

import notificationTypes "github.com/cybericebox/platform/backend/internal/model/notification/types"

// EventResendable: a failed delivery of an Event message that its organizers may send again. A skipped channel (a
// reserved domain, an unsubscribed address) is not a failure and is never forced.
func (d DispatchDetail) EventResendable() bool {
	if d.Status != string(DispatchStatusDone) {
		return false // still on its way
	}
	if !notificationTypes.EventResendable(notificationTypes.NotificationType(d.NotificationType)) {
		return false
	}
	for _, target := range d.Targets {
		if target.Status == string(TargetStatusError) {
			return true
		}
	}
	return false
}
