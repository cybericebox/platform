package authz

import "github.com/cybericebox/backend/internal/authz/rights"

// eventKeyRights names, for every event key the panel of an event still asks by (GET /events/:id/manage/access), the
// rights that stand for it; one of them is enough. It lives until the panel asks by rights.
var eventKeyRights = map[Key][]rights.Right{
	ExercisesTestlabStart: {rights.ModuleChecks},

	EventRead:                   {rights.EventOpen},
	EventSettingsRead:           {rights.EventSettingsView},
	EventSettingsUpdate:         {rights.EventSettingsEdit},
	EventPagesRead:              {rights.EventPagesView},
	EventPagesUpdate:            {rights.EventPagesEdit},
	EventPagesDelete:            {rights.EventPagesDelete},
	EventParticipantsList:       {rights.EventParticipantsView},
	EventParticipantsRead:       {rights.EventParticipantsView},
	EventParticipantsUpdate:     {rights.EventParticipantsEdit},
	EventParticipantsDelete:     {rights.EventParticipantsDelete},
	EventPersonalDataRead:       {rights.EventParticipantsPersonal},
	EventTeamsRead:              {rights.EventTeamsView},
	EventTeamsUpdate:            {rights.EventTeamsEdit},
	EventTeamsDelete:            {rights.EventTeamsDelete},
	EventFormsRead:              {rights.EventFormsView},
	EventFormsUpdate:            {rights.EventFormsEdit},
	EventRequirementsReview:     {rights.EventFormsReview},
	EventTasksList:              {rights.EventTasksView},
	EventTasksRead:              {rights.EventTasksView},
	EventTasksUpdate:            {rights.EventTasksEdit},
	EventTasksDelete:            {rights.EventTasksRemove},
	EventRunControl:             {rights.EventRun},
	EventTasksExport:            {rights.ModuleExport},
	EventExercisesList:          {rights.ModuleList},
	EventExercisesRead:          {rights.ModuleOpenFull},
	EventExercisesCreate:        {rights.ModuleCreate},
	EventExercisesUpdate:        {rights.ModuleEdit},
	EventExercisesDelete:        {rights.ModuleDelete},
	EventExercisesPublish:       {rights.ModulePublish},
	EventFlagsRead:              {rights.EventAnswersView},
	EventAttemptsRead:           {rights.EventAttemptsView},
	EventAttemptsAnswersRead:    {rights.EventAnswersView},
	EventAttemptsUpdate:         {rights.EventAttemptsDecide},
	EventScoreboardRead:         {rights.EventResultsView},
	EventScoreboardUpdate:       {rights.EventResultsEdit},
	EventLabsRead:               {rights.EventLabsView},
	EventLabsUpdate:             {rights.EventLabsOperate},
	EventLabsModeratorTeamUse:   {rights.EventLabsModteam},
	EventRegistryImagesRead:     {rights.EventRegistryView},
	EventRegistryRead:           {rights.EventRegistryView},
	EventRegistryUpdate:         {rights.EventRegistryEdit},
	EventRegistryDelete:         {rights.EventRegistryEdit},
	EventCommsRead:              {rights.EventCommsView},
	EventCommsUpdate:            {rights.EventCommsSend},
	EventCommsDelete:            {rights.EventCommsDelete},
	EventStatsRead:              {rights.EventStatsView},
	// The page of the cases of fair play is asked for by this key too.
	EventStatsSensitiveRead:   {rights.EventStatsSensitive, rights.EventFairplayView},
	EventStatsSensitiveUpdate: {rights.EventStatsReview},
	EventStatsPeopleRead:      {rights.EventStatsPeople},
	EventExport:               {rights.EventExport},
	EventStaffRead:            {rights.EventStaffView},
	EventStaffUpdate:          {rights.EventStaffGrant},
	EventStaffDelete:          {rights.EventStaffRevoke},
	EventOwnerTransfer:        {rights.EventOwnerReplace},
	EventPreviewParticipant:   {rights.EventPreview},
	EventAccessAuditRead:      {rights.EventJournalView},
	EventJournalRead:          {rights.EventJournalView},
	EventVerdictsDecide:       {rights.EventVerdictsDecide},
	EventArchive:              {rights.EventArchive},
	EventArchivedRead:         {rights.EventSee},
}

// EventKeysOf lists, in catalogue order, the event keys that the held rights stand for.
func EventKeysOf(held rights.Set) []Key {
	var out []Key
	for _, spec := range catalogue {
		for _, r := range eventKeyRights[spec.Key] {
			if held.Has(r) {
				out = append(out, spec.Key)
				break
			}
		}
	}
	return out
}
