package notificationPayloads

import (
	"encoding/json"

	notificationTypes "github.com/cybericebox/platform/backend/internal/model/notification/types"
)

// SignInMethodAddedPayload tells the owner that sign-in with Google was added to the account.
type SignInMethodAddedPayload struct {
	Name        string `var:"Name"        desc:"User name"                       default:"John Doe"`
	GoogleEmail string `var:"GoogleEmail" desc:"The connected Google account"    default:"john.doe@gmail.com"`
	SecurityURL string `var:"SecurityURL" desc:"Account security settings link"  default:"https://id.example.org/profile/"`
}

func (SignInMethodAddedPayload) NotificationType() notificationTypes.NotificationType {
	return notificationTypes.NotificationTypeSignInMethodAdded
}
func (SignInMethodAddedPayload) NotificationChannels() []notificationTypes.NotificationChannel {
	return []notificationTypes.NotificationChannel{notificationTypes.NotificationChannelEmail}
}
func (p SignInMethodAddedPayload) Marshal() (json.RawMessage, error) { return json.Marshal(p) }

func init() { notificationTypes.Register(SignInMethodAddedPayload{}) }
