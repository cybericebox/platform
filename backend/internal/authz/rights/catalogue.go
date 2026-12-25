package rights

// The catalogue of rights. The names are stored in role rows, so a name is never changed without a migration.
const (
	UsersView                 Right = "users.view"
	UsersPersonal             Right = "users.personal"
	UsersInvite               Right = "users.invite"
	UsersStatus               Right = "users.status"
	UsersDelete               Right = "users.delete"
	RolesView                 Right = "roles.view"
	RolesManage               Right = "roles.manage"
	RolesGrant                Right = "roles.grant"
	GroupsManage              Right = "groups.manage"
	AuditView                 Right = "audit.view"
	AuditAddresses            Right = "audit.addresses"
	ErrorsView                Right = "errors.view"
	ErrorsManage              Right = "errors.manage"
	SettingsView              Right = "settings.view"
	SettingsEdit              Right = "settings.edit"
	MailView                  Right = "mail.view"
	MailEdit                  Right = "mail.edit"
	MailResend                Right = "mail.resend"
	TemplatesView             Right = "templates.view"
	TemplatesEdit             Right = "templates.edit"
	TemplatesDelete           Right = "templates.delete"
	BroadcastView             Right = "broadcast.view"
	BroadcastSend             Right = "broadcast.send"
	BroadcastDelete           Right = "broadcast.delete"
	AnalyticsView             Right = "analytics.view"
	AnalyticsPeople           Right = "analytics.people"
	InfraView                 Right = "infra.view"
	InfraOperate              Right = "infra.operate"
	InfraAgents               Right = "infra.agents"
	InfraDelete               Right = "infra.delete"
	BrainUse                  Right = "brain.use"
	BrainStats                Right = "brain.stats"
	BrainConnection           Right = "brain.connection"
	EventSee                  Right = "event.see"
	EventCreate               Right = "event.create"
	EventBasicsEdit           Right = "event.basics.edit"
	EventLimitsEdit           Right = "event.limits.edit"
	EventStatsSource          Right = "event.stats_source"
	EventArchive              Right = "event.archive"
	EventDelete               Right = "event.delete"
	EventOwnerReplace         Right = "event.owner.replace"
	EventOpen                 Right = "event.open"
	EventSettingsView         Right = "event.settings.view"
	EventSettingsEdit         Right = "event.settings.edit"
	EventRun                  Right = "event.run"
	EventPagesView            Right = "event.pages.view"
	EventPagesEdit            Right = "event.pages.edit"
	EventPagesDelete          Right = "event.pages.delete"
	EventFormsView            Right = "event.forms.view"
	EventFormsEdit            Right = "event.forms.edit"
	EventFormsAnswers         Right = "event.forms.answers"
	EventFormsReview          Right = "event.forms.review"
	EventParticipantsView     Right = "event.participants.view"
	EventParticipantsPersonal Right = "event.participants.personal"
	EventParticipantsEdit     Right = "event.participants.edit"
	EventParticipantsSignin   Right = "event.participants.signin"
	EventParticipantsDelete   Right = "event.participants.delete"
	EventTeamsView            Right = "event.teams.view"
	EventTeamsEdit            Right = "event.teams.edit"
	EventTeamsDelete          Right = "event.teams.delete"
	EventTasksView            Right = "event.tasks.view"
	EventTasksEdit            Right = "event.tasks.edit"
	EventTasksShow            Right = "event.tasks.show"
	EventTasksHints           Right = "event.tasks.hints"
	EventTasksScoring         Right = "event.tasks.scoring"
	EventTasksRemove          Right = "event.tasks.remove"
	EventAttemptsView         Right = "event.attempts.view"
	EventAnswersView          Right = "event.answers.view"
	EventAttemptsDecide       Right = "event.attempts.decide"
	EventVerdictsDecide       Right = "event.verdicts.decide"
	EventFairplayView         Right = "event.fairplay.view"
	EventFairplayAnswer       Right = "event.fairplay.answer"
	EventResultsView          Right = "event.results.view"
	EventResultsEdit          Right = "event.results.edit"
	EventLabsView             Right = "event.labs.view"
	EventLabsOperate          Right = "event.labs.operate"
	EventLabsModteam          Right = "event.labs.modteam"
	EventPreview              Right = "event.preview"
	EventRegistryView         Right = "event.registry.view"
	EventRegistryEdit         Right = "event.registry.edit"
	EventCommsView            Right = "event.comms.view"
	EventCommsSend            Right = "event.comms.send"
	EventCommsDelete          Right = "event.comms.delete"
	EventMailSecrets          Right = "event.mail.secrets"
	EventStatsView            Right = "event.stats.view"
	EventStatsPeople          Right = "event.stats.people"
	EventStatsSensitive       Right = "event.stats.sensitive"
	EventStatsReview          Right = "event.stats.review"
	EventExport               Right = "event.export"
	EventJournalView          Right = "event.journal.view"
	EventStaffView            Right = "event.staff.view"
	EventStaffGrant           Right = "event.staff.grant"
	EventStaffRevoke          Right = "event.staff.revoke"
	ModuleList                Right = "module.list"
	ModuleOpenParticipant     Right = "module.open.participant"
	ModuleOpenFull            Right = "module.open.full"
	ModuleFlagsView           Right = "module.flags.view"
	ModuleUse                 Right = "module.use"
	ModuleCopy                Right = "module.copy"
	ModuleCreate              Right = "module.create"
	ModuleEdit                Right = "module.edit"
	ModulePublish             Right = "module.publish"
	ModulePropose             Right = "module.propose"
	ModuleProposalsDecide     Right = "module.proposals.decide"
	ModuleChecks              Right = "module.checks"
	ModuleFiles               Right = "module.files"
	ModuleExport              Right = "module.export"
	ModuleExportSecrets       Right = "module.export.secrets"
	ModuleImport              Right = "module.import"
	ModuleAccessGrant         Right = "module.access.grant"
	ModuleOwnerReplace        Right = "module.owner.replace"
	ModuleArchive             Right = "module.archive"
	ModuleDelete              Right = "module.delete"
	ModuleUsage               Right = "module.usage"
	ModuleElevationRequest    Right = "module.elevation.request"
	ModuleElevationDecide     Right = "module.elevation.decide"
)

// catalogue holds, for every right: its class, whether it is held only on all objects, what it requires, what it
// reveals, its traits and its description. The last field is filled from secondFactorRights.
var catalogue = []Spec{
	{UsersView, ClassPlatform, true, nil, 0, 0, "The list of people, their cards and participations; addresses are masked", false},
	{UsersPersonal, ClassPlatform, true, []Right{UsersView}, RevealsPersonal, 0, "Full e-mail and contacts of people", false},
	{UsersInvite, ClassPlatform, true, []Right{UsersView}, 0, Gives, "Invite people and send an invitation again", false},
	{UsersStatus, ClassPlatform, true, []Right{UsersView}, 0, Destroys, "Block, unblock and end sessions", false},
	{UsersDelete, ClassPlatform, true, []Right{UsersView}, 0, Destroys, "Delete an account", false},
	{RolesView, ClassPlatform, true, []Right{UsersView}, 0, 0, "Roles and who holds them", false},
	{RolesManage, ClassPlatform, true, []Right{RolesView}, 0, Gives, "Create, change and delete platform roles", false},
	{RolesGrant, ClassPlatform, true, []Right{RolesView}, 0, Gives, "Give a role to a person or a group and take it back", false},
	{GroupsManage, ClassPlatform, true, []Right{RolesView}, 0, Gives, "Groups and their members", false},
	{AuditView, ClassPlatform, true, nil, 0, 0, "The action log of the platform and its export", false},
	{AuditAddresses, ClassPlatform, true, []Right{AuditView}, RevealsPersonal, 0, "IP addresses of people and address-based fair play findings", false},
	{ErrorsView, ClassPlatform, true, nil, 0, 0, "The error journal", false},
	{ErrorsManage, ClassPlatform, true, []Right{ErrorsView}, 0, 0, "Error statuses and the alert settings of the journal", false},
	{SettingsView, ClassPlatform, true, nil, 0, 0, "Platform settings", false},
	{SettingsEdit, ClassPlatform, true, []Right{SettingsView}, 0, Destroys | Configures, "Change and reset platform settings", false},
	{MailView, ClassPlatform, true, nil, RevealsPersonal, 0, "Mail sending settings and the letters sent, with addresses", false},
	{MailEdit, ClassPlatform, true, []Right{MailView}, RevealsSecrets, Configures, "Mail providers and senders, with their secrets", false},
	{MailResend, ClassPlatform, true, []Right{MailView}, 0, 0, "Send letters again", false},
	{TemplatesView, ClassPlatform, true, nil, 0, 0, "Notification templates and signal defaults", false},
	{TemplatesEdit, ClassPlatform, true, []Right{TemplatesView}, 0, 0, "Change, publish, roll back and test templates", false},
	{TemplatesDelete, ClassPlatform, true, []Right{TemplatesView}, 0, Destroys, "Delete templates", false},
	{BroadcastView, ClassPlatform, true, nil, RevealsPersonal, 0, "Platform broadcasts, their deliveries and banners", false},
	{BroadcastSend, ClassPlatform, true, []Right{BroadcastView}, 0, 0, "Send and cancel broadcasts, manage banners", false},
	{BroadcastDelete, ClassPlatform, true, []Right{BroadcastView}, 0, Destroys, "Delete broadcasts and banners", false},
	{AnalyticsView, ClassPlatform, true, nil, 0, 0, "Platform analytics and its exports", false},
	{AnalyticsPeople, ClassPlatform, true, []Right{AnalyticsView}, RevealsPersonal, 0, "Per-person rows of the analytics", false},
	{InfraView, ClassPlatform, true, nil, 0, 0, "Agents, stands, test labs, monitoring and the calendar", false},
	{InfraOperate, ClassPlatform, true, []Right{InfraView}, 0, Destroys | Configures, "Recreate stands, end test labs, manage reservations", false},
	{InfraAgents, ClassPlatform, true, []Right{InfraView}, RevealsSecrets, Configures, "Enroll and change agents, rotate keys and certificates", false},
	{InfraDelete, ClassPlatform, true, []Right{InfraView}, 0, Destroys | Configures, "Delete agents and reservations", false},
	{BrainUse, ClassPlatform, true, nil, 0, 0, "Cyber Brain chat, sessions and runs", false},
	{BrainStats, ClassPlatform, true, []Right{SettingsView}, 0, 0, "Cyber Brain statistics and collection settings", false},
	{BrainConnection, ClassPlatform, true, nil, 0, Configures, "Connect, check and disconnect Cyber Brain", false},
	{EventSee, ClassEvent, false, nil, 0, 0, "See events in the list and their card", false},
	{EventCreate, ClassEvent, true, []Right{EventSee}, 0, 0, "Create an event and name its owner", false},
	{EventBasicsEdit, ClassEvent, false, []Right{EventSee}, 0, 0, "Name, address and access window of an event", false},
	{EventLimitsEdit, ClassEvent, false, []Right{EventSee}, 0, 0, "Turn infrastructure on and set limits", false},
	{EventStatsSource, ClassEvent, false, []Right{EventSee}, 0, 0, "Use the event statistics for learning", false},
	{EventArchive, ClassEvent, false, []Right{EventSee}, 0, Destroys, "Archive an event and bring it back", false},
	{EventDelete, ClassEvent, false, []Right{EventSee}, 0, Destroys, "Delete an event", false},
	{EventOwnerReplace, ClassEvent, false, []Right{EventSee}, 0, Gives, "Replace the owner of an event", false},
	{EventOpen, ClassEvent, false, []Right{EventSee}, 0, 0, "Open the management pages of an event", false},
	{EventSettingsView, ClassEvent, false, []Right{EventOpen}, 0, 0, "Read the configuration and schedule", false},
	{EventSettingsEdit, ClassEvent, false, []Right{EventSettingsView}, 0, 0, "Settings, schedule, look and theme", false},
	{EventRun, ClassEvent, false, []Right{EventSettingsView}, 0, Destroys, "Start, extend and finish the event and its stages", false},
	{EventPagesView, ClassEvent, false, []Right{EventOpen}, 0, 0, "Read pages, content and screens", false},
	{EventPagesEdit, ClassEvent, false, []Right{EventPagesView}, 0, 0, "Change and publish pages and screens", false},
	{EventPagesDelete, ClassEvent, false, []Right{EventPagesView}, 0, Destroys, "Delete pages and screens", false},
	{EventFormsView, ClassEvent, false, []Right{EventOpen}, 0, 0, "Read forms and their assignments", false},
	{EventFormsEdit, ClassEvent, false, []Right{EventFormsView}, 0, 0, "Change, assign and remind about forms", false},
	{EventFormsAnswers, ClassEvent, false, []Right{EventFormsView}, RevealsPersonal, 0, "Answers and files of participants in forms", false},
	{EventFormsReview, ClassEvent, false, []Right{EventFormsAnswers}, 0, 0, "Accept, return and waive requirements", false},
	{EventParticipantsView, ClassEvent, false, []Right{EventOpen}, 0, 0, "The list of participants and their cards, addresses masked", false},
	{EventParticipantsPersonal, ClassEvent, false, []Right{EventParticipantsView}, RevealsPersonal, 0, "Full e-mail and contacts of participants", false},
	{EventParticipantsEdit, ClassEvent, false, []Right{EventParticipantsView}, 0, 0, "Invite, accept, reject and move participants", false},
	{EventParticipantsSignin, ClassEvent, false, []Right{EventParticipantsView}, RevealsPersonal | RevealsSecrets, 0, "Issue a sign-in code on behalf of a participant", false},
	{EventParticipantsDelete, ClassEvent, false, []Right{EventParticipantsView}, 0, Destroys, "Remove a participant or an invitation", false},
	{EventTeamsView, ClassEvent, false, []Right{EventOpen}, 0, 0, "Teams and their members", false},
	{EventTeamsEdit, ClassEvent, false, []Right{EventTeamsView}, 0, 0, "Create and change teams", false},
	{EventTeamsDelete, ClassEvent, false, []Right{EventTeamsView}, 0, Destroys, "Delete a team or a member of it", false},
	{EventTasksView, ClassEvent, false, []Right{EventOpen}, 0, 0, "Modules of the event, stages, showing and hints, without flags", false},
	{EventTasksEdit, ClassEvent, false, []Right{EventTasksView}, 0, 0, "Add modules, their order, stages and versions", false},
	{EventTasksShow, ClassEvent, false, []Right{EventTasksView}, 0, 0, "Show and open modules and tasks", false},
	{EventTasksHints, ClassEvent, false, []Right{EventTasksView}, 0, 0, "Hints of tasks", false},
	{EventTasksScoring, ClassEvent, false, []Right{EventTasksView}, 0, Destroys, "Points and scoring rules", false},
	{EventTasksRemove, ClassEvent, false, []Right{EventTasksView}, 0, Destroys, "Remove a module from the event", false},
	{EventAttemptsView, ClassEvent, false, []Right{EventOpen}, 0, 0, "The log of attempts and hints, without the submitted text", false},
	{EventAnswersView, ClassEvent, false, []Right{EventAttemptsView}, RevealsFlags | RevealsAnswers, 0, "Submitted and right answers", false},
	{EventAttemptsDecide, ClassEvent, false, []Right{EventAnswersView}, 0, Destroys, "Credit or annul an answer", false},
	{EventVerdictsDecide, ClassEvent, false, []Right{EventFairplayView}, 0, Destroys, "Give a verdict on a fair play case", false},
	{EventFairplayView, ClassEvent, false, []Right{EventOpen}, 0, 0, "Fair play cases, reports and timeline", false},
	{EventFairplayAnswer, ClassEvent, false, []Right{EventFairplayView}, 0, 0, "Answer a report and open a case", false},
	{EventResultsView, ClassEvent, false, []Right{EventOpen}, 0, 0, "The scoreboard of the organisers and its settings", false},
	{EventResultsEdit, ClassEvent, false, []Right{EventResultsView}, 0, 0, "Publish and announce results", false},
	{EventLabsView, ClassEvent, false, []Right{EventOpen}, 0, 0, "State of the stands and resources", false},
	{EventLabsOperate, ClassEvent, false, []Right{EventLabsView}, 0, Destroys, "Reset and recreate stands, request resources", false},
	{EventLabsModteam, ClassEvent, false, []Right{EventLabsView, EventTasksView}, 0, 0, "Solve tasks as the hidden team of the moderators", false},
	{EventPreview, ClassEvent, false, []Right{EventTasksView}, 0, 0, "Walk through the modules as a participant", false},
	{EventRegistryView, ClassEvent, false, []Right{EventOpen}, 0, 0, "Availability of images", false},
	{EventRegistryEdit, ClassEvent, false, []Right{EventRegistryView}, RevealsSecrets, Destroys, "Registry secrets of the event", false},
	{EventCommsView, ClassEvent, false, []Right{EventOpen}, RevealsPersonal, 0, "Broadcasts, banners, templates and letters, with addresses", false},
	{EventCommsSend, ClassEvent, false, []Right{EventCommsView}, 0, 0, "Send broadcasts, banners and templates", false},
	{EventCommsDelete, ClassEvent, false, []Right{EventCommsView}, 0, Destroys, "Delete broadcasts, banners and templates", false},
	{EventMailSecrets, ClassEvent, false, []Right{EventCommsView}, RevealsSecrets, 0, "SMTP server and sender of the event", false},
	{EventStatsView, ClassEvent, false, []Right{EventOpen}, 0, 0, "Counts and charts of the event", false},
	{EventStatsPeople, ClassEvent, false, []Right{EventStatsView}, RevealsPersonal, 0, "Per-person rows and VPN sessions", false},
	{EventStatsSensitive, ClassEvent, false, []Right{EventStatsView}, RevealsAnswers, 0, "Integrity signals and wrong answers", false},
	{EventStatsReview, ClassEvent, false, []Right{EventStatsSensitive}, 0, 0, "Mark an integrity signal reviewed", false},
	{EventExport, ClassEvent, false, []Right{EventOpen}, 0, Exports, "Export files; the data itself needs its own right", false},
	{EventJournalView, ClassEvent, false, []Right{EventOpen}, 0, 0, "The journal of the event", false},
	{EventStaffView, ClassEvent, false, []Right{EventOpen}, 0, 0, "Who holds rights on the event", false},
	{EventStaffGrant, ClassEvent, false, []Right{EventStaffView}, 0, Gives, "Give and compose roles of the event", false},
	{EventStaffRevoke, ClassEvent, false, []Right{EventStaffView}, 0, Gives, "Take roles of the event back", false},
	{ModuleList, ClassModule, false, nil, 0, 0, "See modules in the catalog", false},
	{ModuleOpenParticipant, ClassModule, false, []Right{ModuleList}, 0, 0, "Open a module as a participant, without flags and solution", false},
	{ModuleOpenFull, ClassModule, false, []Right{ModuleList}, 0, 0, "The whole content of a module and its versions", false},
	{ModuleFlagsView, ClassModule, false, []Right{ModuleOpenFull}, RevealsFlags, 0, "Flags, answers and solution of a module", false},
	{ModuleUse, ClassModule, false, []Right{ModuleList}, 0, 0, "Add a module to an event", false},
	{ModuleCopy, ClassModule, false, []Right{ModuleOpenFull, ModuleCreate}, 0, 0, "Copy a module or make a variant", false},
	{ModuleCreate, ClassModule, false, []Right{ModuleList}, 0, 0, "Create a module", false},
	{ModuleEdit, ClassModule, false, []Right{ModuleOpenFull, ModuleFlagsView}, 0, 0, "Change the draft, files and images", false},
	{ModulePublish, ClassModule, false, []Right{ModuleEdit}, 0, Destroys, "Publish, snapshot, restore and roll back versions", false},
	{ModulePropose, ClassModule, false, []Right{ModulePublish}, 0, 0, "Propose an event module to the catalog", false},
	{ModuleProposalsDecide, ClassModule, true, []Right{ModuleOpenFull, ModuleCreate}, 0, 0, "Accept or reject proposals", false},
	{ModuleChecks, ClassModule, false, []Right{ModuleOpenFull}, 0, 0, "Test lab, checks and trial runs", false},
	{ModuleFiles, ClassModule, false, []Right{ModuleOpenFull}, RevealsFlags, 0, "Download files and images of a module", false},
	{ModuleExport, ClassModule, false, []Right{ModuleFlagsView}, RevealsFlags, Exports, "Export the archive of a module", false},
	{ModuleExportSecrets, ClassModule, false, []Right{ModuleExport}, RevealsSecrets, Exports, "Export with secret values", false},
	{ModuleImport, ClassModule, false, []Right{ModuleCreate}, 0, 0, "Import an archive", false},
	{ModuleAccessGrant, ClassModule, false, []Right{ModuleList}, 0, Gives, "Let others see and use a module", false},
	{ModuleOwnerReplace, ClassModule, false, []Right{ModuleAccessGrant}, 0, Gives, "Hand the ownership of a module over", false},
	{ModuleArchive, ClassModule, false, []Right{ModuleEdit}, 0, Destroys, "Archive a module and bring it back", false},
	{ModuleDelete, ClassModule, false, []Right{ModuleOpenFull}, 0, Destroys, "Delete a module", false},
	{ModuleUsage, ClassModule, false, []Right{ModuleList}, 0, 0, "Where a module is used and variant statistics", false},
	{ModuleElevationRequest, ClassModule, false, []Right{ModuleEdit}, 0, 0, "Ask for more resources for a module", false},
	{ModuleElevationDecide, ClassModule, true, []Right{ModuleList}, 0, 0, "Decide on requests for more resources", false},
}
