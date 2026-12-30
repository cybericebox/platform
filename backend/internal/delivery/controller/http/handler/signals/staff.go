package signals

import (
	"context"
	"slices"
	"strings"
	"time"

	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	"github.com/cybericebox/platform/backend/internal/authz"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
)

// The names of the organisers' pages.
const (
	// NameShowing: GET manage/showing changed (what participants see now).
	NameShowing = "showing"
	// NameReports: the waiting reports changed.
	NameReports = "reports"
	// NameAttempts: attempts or decisions on them.
	NameAttempts = "attempts"
	// NameHints: opened hints.
	NameHints = "hints"
	// NamePeople: participants and teams.
	NamePeople = "people"
	// NameStands: the labs of the teams.
	NameStands = "stands"
	// NameDeliveries: the deliveries of the forms (answered, reminded).
	NameDeliveries = "deliveries"
	// NameActivity: something was solved or tried: the numbers of the analytics moved.
	NameActivity = "activity"
	// NameCases: the cases of integrity.
	NameCases = "cases"
	// NameJournal: the organisers' actions.
	NameJournal = "journal"
	// NameSetup: what the preparation of the event is made of (settings, modules, pages, mail, organisers, reservation).
	NameSetup = "setup"
)

// manageRead is the read behind a name of the organisers: a name is granted by the very rule of that read.
type manageRead struct {
	path string
	key  authz.Key
}

var manageReads = map[string]manageRead{
	NameShowing:    {"showing", authz.EventTasksRead},
	NameReports:    {"fairplay/reports", authz.EventStatsSensitiveRead},
	NameAttempts:   {"solution-attempts", authz.EventAttemptsRead},
	NameHints:      {"hint-unlocks", authz.EventAttemptsRead},
	NamePeople:     {"participants", authz.EventParticipantsList},
	NameStands:     {"labs", authz.EventLabsRead},
	NameActivity:   {"analytics/overview", authz.EventStatsRead},
	NameDeliveries: {"forms", authz.EventFormsRead},
	NameCases:      {"fairplay/cases", authz.EventStatsSensitiveRead},
	NameJournal:    {"journal", authz.EventJournalRead},
	NameSetup:      {"readiness", authz.EventRead},
}

// ManageReads are the reads behind the organisers' names, "path under manage" and the key, for the test that holds them
// to the router.
func ManageReads() map[string]authz.Decl {
	out := make(map[string]authz.Decl, len(manageReads))
	for _, read := range manageReads {
		out[read.path] = authz.AnyOf(authz.SourceEventParam("id"), read.key)
	}
	return out
}

var staffNames = []string{NameShowing, NameReports, NameAttempts, NameHints, NamePeople, NameStands, NameDeliveries, NameActivity, NameCases, NameJournal, NameSetup}

// allowedNames are the names whose reads the rights of the user open now, the grants read anew.
func (h *Handler) allowedNames(ctx context.Context, eventID, userID uuid.UUID, wanted []string) []string {
	id := eventID.String()
	param := func(string) string { return id }
	return slices.DeleteFunc(slices.Clone(wanted), func(name string) bool {
		read := manageReads[name]
		allowed, err := h.prot.Allows(ctx, userID, "/api/events/:id/manage/"+read.path, authz.AnyOf(authz.SourceEventParam("id"), read.key), param)
		if err != nil {
			log.Warn().Err(err).Str("name", name).Msg("Signal stream: cannot check the rights of a name")
		}
		return !allowed
	})
}

// staffSources watch the organisers' names the caller may read. A name is granted by its read and asked about again
// while the stream is open: a right taken away ends it.
func (h *Handler) staffSources(ctx context.Context, eventID, userID uuid.UUID, wanted []string) []source {
	granted := h.allowedNames(ctx, eventID, userID, wanted)
	var sources []source
	// The frame of the panel: what participants see and the waiting reports, one poller per event and part.
	for _, name := range []string{NameShowing, NameReports} {
		if !slices.Contains(granted, name) {
			continue
		}
		part := eventUseCase.PanelShowing
		if name == NameReports {
			part = eventUseCase.PanelReports
			if jury, err := h.useCase.SeesJuryReportsOnly(ctx, eventID, userID); err != nil {
				continue
			} else if jury {
				part = eventUseCase.PanelJuryReports
			}
		}
		current, changes, leave, err := h.useCase.WatchPanelPart(ctx, eventID, part)
		if err != nil {
			log.Warn().Err(err).Str("name", name).Msg("Signal stream: cannot watch a part")
			continue
		}
		sources = append(sources, source{revs: map[string]string{name: current.Revision}, leave: leave,
			run: h.watchStaff(eventID, userID, []string{name}, changes, map[string]string{name: current.Revision},
				func(revision string) map[string]string { return map[string]string{name: revision} })})
	}
	journal := slices.DeleteFunc(slices.Clone(granted), func(name string) bool { return name == NameShowing || name == NameReports })
	if len(journal) == 0 {
		return sources
	}
	current, changes, leave, err := h.useCase.WatchStaff(ctx, eventID)
	if err != nil {
		log.Warn().Err(err).Str("event_id", eventID.String()).Msg("Signal stream: cannot watch the organisers' stamps")
		return sources
	}
	of := func(revision string) map[string]string {
		stamps := eventUseCase.ParseStaffStamps(revision)
		all := map[string]string{
			NameAttempts: stamps.Attempts, NameHints: stamps.Hints, NamePeople: stamps.People, NameStands: stamps.Stands,
			NameDeliveries: stamps.Deliveries, NameCases: stamps.Cases, NameJournal: stamps.Journal, NameSetup: stamps.Setup,
			NameActivity: strings.Join([]string{stamps.Attempts, stamps.Hints}, "-"),
		}
		out := make(map[string]string, len(journal))
		for _, name := range journal {
			out[name] = all[name]
		}
		return out
	}
	first := of(current.Revision)
	return append(sources, source{revs: first, leave: leave, run: h.watchStaff(eventID, userID, journal, changes, first, of)})
}

// watchStaff tells the changed names of one poller while their reads stay open to the caller.
func (h *Handler) watchStaff(eventID, userID uuid.UUID, names []string, changes <-chan eventUseCase.RunSignal, first map[string]string,
	of func(revision string) map[string]string) func(context.Context, func(string, string)) bool {
	return func(ctx context.Context, changed func(string, string)) bool {
		recheck := time.NewTicker(h.recheck)
		defer recheck.Stop()
		last := first
		lost := func() bool { return len(h.allowedNames(ctx, eventID, userID, names)) != len(names) && ctx.Err() == nil }
		for {
			select {
			case <-ctx.Done():
				return false
			case signal := <-changes:
				next := of(signal.Revision)
				if lost() {
					return true
				}
				for _, name := range names {
					if next[name] != last[name] {
						changed(name, next[name])
					}
				}
				last = next
			case <-recheck.C:
				if lost() {
					return true
				}
			}
		}
	}
}
