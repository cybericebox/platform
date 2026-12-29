package notificationTypes

import (
	"testing"

	signalModel "github.com/cybericebox/platform/backend/internal/model/signal"
)

func TestEventResendableKeepsCodesAndSignInLinksOut(t *testing.T) {
	for _, typ := range []NotificationType{NotificationTypeBroadcast, NotificationType(signalModel.TypeParticipantEventFinished), NotificationType(signalModel.TypeParticipantApprovalRegistrationApproved)} {
		if !EventResendable(typ) {
			t.Errorf("%s: an Event message without a secret is resendable", typ)
		}
	}
	for _, typ := range []NotificationType{
		NotificationType(signalModel.TypeParticipantInvitationSent), NotificationType(signalModel.TypeParticipantTeamInvitationSent),
		NotificationTypeEmailConfirmation, NotificationTypeContinueRegistration, NotificationTypePasswordReset, NotificationTypeUserInvitation,
		NotificationTypeAccountExists, NotificationTypeGoogleLinkCode, NotificationTypeSecondFactorConfirmation, "smtp_test", "",
	} {
		if EventResendable(typ) {
			t.Errorf("%q must never be sent again by an Event", typ)
		}
	}
}
