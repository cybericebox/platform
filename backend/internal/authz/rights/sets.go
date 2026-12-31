package rights

import "slices"

// Kind says which rights a role may hold.
type Kind string

const (
	// KindPlatform: any right; the role is given on all objects.
	KindPlatform Kind = "platform"
	// KindEvent: rights on events, and on modules (given at an event they reach the modules that event owns).
	KindEvent Kind = "event"
	// KindModule: rights on modules.
	KindModule Kind = "module"
)

// The keys of the ready-made roles. A role key is stored in grants and never changes.
const (
	RoleFullAccess     = "super_admin"
	RoleAdministrator  = "admin"
	RoleObserver       = "admin_viewer"
	RoleInfrastructure = "sysadmin"
	RoleSupport        = "support"

	RoleEventOwner          = "event_owner"
	RoleEventManager        = "event_manager"
	RoleEventModerator      = "event_moderator"
	RoleEventJury           = "event_jury"
	RoleEventTeams          = "event_teams"
	RoleEventContent        = "event_content"
	RoleEventLabs           = "event_lab_operator"
	RoleEventCommunications = "event_communications"
	RoleEventObserver       = "event_observer"
	RoleEventAnalyst        = "event_analyst"
	RoleEventTaskAuthor     = "event_task_author"

	RoleModuleUses     = "module_uses"
	RoleModuleReads    = "catalog_reader"
	RoleModuleAuthor   = "catalog_author"
	RoleModuleEditor   = "catalog_editor"
	RoleModuleExport   = "module_export"
	RoleModuleShare    = "module_share"
	RoleModuleOwner    = "module_owner"
	RoleCatalogManager = "catalog_manager"

	RoleBrainUser = "cyberbrain_user"
)

// Role is a named set of rights.
type Role struct {
	Key         string
	Name        string
	Description string
	Kind        Kind
	// Builtin is the role of full access: it stores no rights, holds every right and cannot be changed or removed.
	Builtin bool
	// System roles are given by the platform itself and cannot be removed; their rights can be edited.
	System bool
	Rights []Right
}

// inEvent are the event rights that act inside one event.
func inEvent(except ...Right) []Right {
	var out []Right
	for _, s := range catalogue {
		if s.Class == ClassEvent && !s.AllOnly && !slices.Contains(except, s.Right) {
			out = append(out, s.Right)
		}
	}
	return out
}

func ofClass(class Class, except ...Right) []Right {
	var out []Right
	for _, s := range catalogue {
		if s.Class == class && !slices.Contains(except, s.Right) {
			out = append(out, s.Right)
		}
	}
	return out
}

// eventModules are the rights the organisers of an event hold on the modules the event owns.
var eventModules = []Right{ModuleList, ModuleOpenParticipant, ModuleOpenFull, ModuleFlagsView, ModuleUse, ModuleCopy, ModuleCreate, ModuleEdit, ModulePublish, ModulePropose, ModuleChecks, ModuleFiles, ModuleExport, ModuleImport, ModuleArchive, ModuleDelete, ModuleUsage, ModuleElevationRequest}

// The owner of an event holds every right that acts inside it. Creating and deleting events, their limits and the use
// of their statistics belong to the platform.
var ownerRights = slices.Concat(inEvent(EventDelete, EventLimitsEdit, EventStatsSource), eventModules)

var managerRights = without(ownerRights, EventOwnerReplace, EventArchive, EventVerdictsDecide)

var moderatorRights = without(managerRights, EventBasicsEdit, EventStaffGrant, EventStaffRevoke)

// eventObserverRights show an event without answers, flags and personal data.
var eventObserverRights = []Right{EventSee, EventOpen, EventSettingsView, EventPagesView, EventFormsView, EventParticipantsView, EventTeamsView, EventTasksView, EventAttemptsView, EventFairplayView, EventResultsView, EventLabsView, EventRegistryView, EventStatsView, EventJournalView, EventStaffView}

func without(rs []Right, except ...Right) []Right {
	return slices.DeleteFunc(slices.Clone(rs), func(r Right) bool { return slices.Contains(except, r) })
}

var roles = []Role{
	{Key: RoleFullAccess, Name: "Full access", Description: "Every right on everything", Kind: KindPlatform, Builtin: true, System: true},
	{Key: RoleAdministrator, Name: "Administrator", Description: "People, groups, all events and all modules; no platform settings or infrastructure", Kind: KindPlatform,
		Rights: slices.Concat([]Right{UsersView, UsersPersonal, UsersInvite, UsersStatus, UsersDelete, RolesView, RolesGrant, GroupsManage, AuditView, AnalyticsView, BroadcastView, BroadcastSend},
			ofClass(ClassEvent), ofClass(ClassModule, ModuleExportSecrets, ModuleElevationDecide, ModuleAccessGrant, ModuleOwnerReplace, ModuleUse, ModuleCopy, ModuleExport))},
	{Key: RoleObserver, Name: "Observer", Description: "Sees everything and changes nothing, without flags, answers and personal data", Kind: KindPlatform,
		Rights: slices.Concat([]Right{UsersView, RolesView, AuditView, ErrorsView, SettingsView, TemplatesView, AnalyticsView, InfraView},
			eventObserverRights, []Right{ModuleList, ModuleOpenParticipant, ModuleOpenFull, ModuleUsage})},
	{Key: RoleInfrastructure, Name: "Infrastructure", Description: "Infrastructure, platform settings, the error journal and resource requests", Kind: KindPlatform,
		Rights: []Right{InfraView, InfraOperate, InfraAgents, InfraDelete, SettingsView, SettingsEdit, ErrorsView, ErrorsManage, ModuleList, ModuleElevationDecide}},
	{Key: RoleSupport, Name: "Support", Description: "Invite, block and unblock people", Kind: KindPlatform,
		Rights: []Right{UsersView, UsersInvite, UsersStatus}},

	{Key: RoleEventOwner, Name: "Owner", Description: "Every right on the event, and hands them out", Kind: KindEvent, System: true, Rights: ownerRights},
	{Key: RoleEventManager, Name: "Manager", Description: "As the owner, without replacing the owner, archiving and verdicts", Kind: KindEvent, Rights: managerRights},
	{Key: RoleEventModerator, Name: "Moderator", Description: "Works in every section, sees the staff and does not change it", Kind: KindEvent, Rights: moderatorRights},
	{Key: RoleEventJury, Name: "Jury", Description: "Sees tasks, attempts and right answers, and gives verdicts", Kind: KindEvent,
		Rights: []Right{EventSee, EventOpen, EventTasksView, EventAttemptsView, EventAnswersView, EventFairplayView, EventResultsView, EventVerdictsDecide}},
	{Key: RoleEventTeams, Name: "Teams", Description: "Participants, their personal data and teams", Kind: KindEvent,
		Rights: []Right{EventSee, EventOpen, EventParticipantsView, EventParticipantsPersonal, EventParticipantsEdit, EventParticipantsSignin, EventParticipantsDelete, EventTeamsView, EventTeamsEdit, EventTeamsDelete, EventFormsView, EventFormsAnswers, EventFormsReview}},
	{Key: RoleEventContent, Name: "Content", Description: "Settings, pages and forms", Kind: KindEvent,
		Rights: []Right{EventSee, EventOpen, EventSettingsView, EventSettingsEdit, EventPagesView, EventPagesEdit, EventPagesDelete, EventFormsView, EventFormsEdit}},
	{Key: RoleEventLabs, Name: "Labs", Description: "Stands and the team of the organizers", Kind: KindEvent,
		Rights: []Right{EventSee, EventOpen, EventTasksView, EventLabsView, EventLabsOperate, EventLabsModteam, EventRegistryView}},
	{Key: RoleEventCommunications, Name: "Communications", Description: "Pages and communications", Kind: KindEvent,
		Rights: []Right{EventSee, EventOpen, EventPagesView, EventPagesEdit, EventPagesDelete, EventCommsView, EventCommsSend, EventCommsDelete}},
	{Key: RoleEventObserver, Name: "Observer", Description: "Sees the event without flags, answers and personal data", Kind: KindEvent, Rights: eventObserverRights},
	{Key: RoleEventAnalyst, Name: "Analyst", Description: "Reads the analytics counts", Kind: KindEvent,
		Rights: []Right{EventSee, EventOpen, EventStatsView}},
	{Key: RoleEventTaskAuthor, Name: "Module author", Description: "Creates and attaches the modules of the event", Kind: KindEvent,
		Rights: []Right{EventSee, EventOpen, EventTasksView, EventTasksEdit, EventTasksRemove, EventRegistryView, ModuleList, ModuleOpenFull, ModuleFlagsView, ModuleUse, ModuleCreate, ModuleEdit, ModuleChecks, ModuleFiles}},

	{Key: RoleModuleUses, Name: "Uses", Description: "Adds a module to an event without seeing its flags", Kind: KindModule,
		Rights: []Right{ModuleList, ModuleOpenParticipant, ModuleUse}},
	{Key: RoleModuleReads, Name: "Reads", Description: "Reads a module without its flags", Kind: KindModule,
		Rights: []Right{ModuleList, ModuleOpenParticipant, ModuleOpenFull, ModuleUse}},
	{Key: RoleModuleAuthor, Name: "Author", Description: "Writes modules and sees their flags", Kind: KindModule,
		Rights: []Right{ModuleList, ModuleOpenFull, ModuleFlagsView, ModuleCreate, ModuleEdit, ModulePublish, ModuleChecks, ModuleFiles, ModuleElevationRequest}},
	{Key: RoleModuleEditor, Name: "Editor", Description: "As the author, and archives", Kind: KindModule,
		Rights: []Right{ModuleList, ModuleOpenFull, ModuleFlagsView, ModuleCreate, ModuleEdit, ModulePublish, ModuleChecks, ModuleFiles, ModuleElevationRequest, ModuleArchive, ModuleOpenParticipant, ModuleUse}},
	{Key: RoleModuleExport, Name: "Export", Description: "Exports a module; added to another role", Kind: KindModule,
		Rights: []Right{ModuleList, ModuleOpenFull, ModuleFlagsView, ModuleExport}},
	{Key: RoleModuleShare, Name: "Can give access", Description: "Gives others access to a module; added to the editor role", Kind: KindModule, System: true,
		Rights: []Right{ModuleList, ModuleAccessGrant}},
	{Key: RoleModuleOwner, Name: "Module owner", Description: "Every right on one module; export with secrets is separate", Kind: KindModule, System: true,
		Rights: ofClass(ClassModule, ModuleProposalsDecide, ModuleElevationDecide, ModuleExportSecrets)},
	{Key: RoleCatalogManager, Name: "Catalog owner", Description: "Works with every module; copying and exporting one, adding it to an event and giving access are the author's", Kind: KindPlatform, Rights: ofClass(ClassModule, ModuleElevationDecide, ModuleAccessGrant, ModuleOwnerReplace, ModuleUse, ModuleCopy, ModuleExport, ModuleExportSecrets)},

	{Key: RoleBrainUser, Name: "Cyber Brain", Description: "Cyber Brain chat and runs", Kind: KindPlatform, Rights: []Right{BrainUse}},
}

// ReadyRoles returns the ready-made roles the platform starts with. They are data: after the first start only the
// database says what they hold.
func ReadyRoles() []Role {
	out := slices.Clone(roles)
	for i := range out {
		out[i].Rights = NewSet(out[i].Rights...).List()
	}
	return out
}

// Problems lists why a role of a kind cannot hold these rights: a right the catalogue does not know, a right the kind
// does not take, or a required right that is missing.
func Problems(kind Kind, rs []Right) []Problem {
	held := NewSet(rs...)
	var out []Problem
	for _, r := range rs {
		s, ok := Lookup(r)
		if !ok {
			out = append(out, Problem{Right: r, Reason: ProblemUnknown})
			continue
		}
		if !kindTakes(kind, s) {
			out = append(out, Problem{Right: r, Reason: ProblemKind})
			continue
		}
		for _, req := range s.Requires {
			if !held.Has(req) {
				out = append(out, Problem{Right: r, Reason: ProblemRequires, Needs: req})
			}
		}
	}
	return out
}

func kindTakes(kind Kind, s Spec) bool {
	switch kind {
	case KindPlatform:
		return true
	case KindEvent:
		return !s.AllOnly && (s.Class == ClassEvent || s.Class == ClassModule)
	case KindModule:
		return !s.AllOnly && s.Class == ClassModule
	}
	return false
}

// Problem is one reason a set of rights is refused.
type Problem struct {
	Right  Right
	Reason ProblemReason
	Needs  Right
}

// ProblemReason says what is wrong with a right of a role.
type ProblemReason string

const (
	ProblemUnknown  ProblemReason = "unknown"
	ProblemKind     ProblemReason = "kind"
	ProblemRequires ProblemReason = "requires"
)
