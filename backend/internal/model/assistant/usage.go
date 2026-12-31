package assistant

// Usage is what the platform itself knows about the use of the assistant in a period: counts only.
type Usage struct {
	NewChats int64
	// Saved tasks came out of a chat; Authors is how many people saved them.
	Saved, Authors int64
	NotSaved       []UsageFailure
}

// UsageFailure is how many saves failed with one error code.
type UsageFailure struct {
	Code  int
	Count int64
}
