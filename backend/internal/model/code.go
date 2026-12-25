package model

// Object codes — one per domain, used to namespace error detail codes.
const (
	PlatformObjectCode = iota
	SettingObjectCode
	NotificationObjectCode
	UserObjectCode
	AuthObjectCode
	TemporalCodeObjectCode
	AuthRecaptchaObjectCode
	// Infrastructure packages (pkg/...) also namespace their error codes here
	// so the registry stays single and collision-free.
	IPAMObjectCode     // reserved: it was pkg/ipam (removed); the constant stays so the object codes after it keep their numbers
	WgKeyGenObjectCode // reserved: it was pkg/wgkeygen (removed); kept so the codes after it keep their numbers
	ExerciseObjectCode
	MediaObjectCode
	EventObjectCode
	EventConfigObjectCode
	ParticipantObjectCode
	InfrastructureObjectCode
	VPNConfigObjectCode
	EventManagerObjectCode
	EventTeamObjectCode
	EventExerciseObjectCode
	EventChallengeObjectCode
	EventStandObjectCode
	MailObjectCode
	EventAnalyticsObjectCode
	PlatformAnalyticsObjectCode
	ErrorJournalObjectCode
	ResourceCalendarObjectCode
	EventLabObjectCode
	ParticipantPreviewObjectCode
	ImageRegistryObjectCode
	ExerciseImportObjectCode
	LinkedVariantObjectCode
	NodeProfileObjectCode
	DeviceObjectCode
	PasskeyObjectCode
	TablePrefsObjectCode
	ExerciseDocumentObjectCode
	AssistantObjectCode
	ConsoleObjectCode
	SecondFactorObjectCode
	AccessGroupObjectCode
	// FairPlayObjectCode is the errors of the cases, the reports and the decisions of the jury (detail codes from 1, never above 99).
	FairPlayObjectCode
	// EventStaffObjectCode is the errors of the staff page of an event (detail codes from 1, never above 99).
	EventStaffObjectCode
	// AccessRoleObjectCode is the errors of the roles and grants of the access model (detail codes from 1, never above 99).
	AccessRoleObjectCode
	// ExerciseLifecycleObjectCode continues ExerciseObjectCode, which has no free detail code left: the refusals
	// to remove a module or its draft (detail codes from 1, never above 99).
	ExerciseLifecycleObjectCode
	// ExerciseWarningObjectCode is the warnings of a module: what is told and refuses nothing (detail codes from 1).
	ExerciseWarningObjectCode
)
