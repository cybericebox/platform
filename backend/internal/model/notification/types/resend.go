package notificationTypes

// EventResendable: whether an Event may send a failed message of this type again from its stored content. Only the
// participant messages of an Event qualify, and never an invitation: its link signs the person in or sets the account
// up. Account messages (codes, confirmation and reset links) are not of an Event at all.
func EventResendable(t NotificationType) bool {
	return IsEventScoped(t) && !IsRequiredEmail(t)
}
