package event

import (
	"context"
	"encoding/json"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventConfigRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventExerciseRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventLabRevealRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventTeamRepo"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	eventJournalModel "github.com/cybericebox/platform/backend/internal/model/eventJournal"
	notificationModel "github.com/cybericebox/platform/backend/internal/model/notification"
	"github.com/cybericebox/platform/backend/internal/model/notification/owntext"
	notificationTypes "github.com/cybericebox/platform/backend/internal/model/notification/types"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
	signalModel "github.com/cybericebox/platform/backend/internal/model/signal"
	"github.com/cybericebox/platform/backend/internal/model/usertext"
)

// GetEventConfig returns the event's config. Route gate: events.read.
//
// A config-less event is self-healing: if CreateEvent's sequential,
// non-transactional config insert hasn't landed (or the event predates
// event configs), the safe-default row is lazily created here — so a config
// is never permanently absent for a real event.
func (u *EventUseCase) GetEventConfig(ctx context.Context, eventID uuid.UUID) (EventConfigView, error) {
	now := time.Now()
	c, err := u.configs.Get(ctx, eventID)
	if err == nil {
		return toEventConfigView(c), nil
	}
	if !repositoryTools.IsObjectNotFoundError(err) {
		return EventConfigView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event config").Err()
	}
	// event_configs.event_id FKs to events(id); confirm the event exists
	// before lazily creating its config, so a bogus/deleted eventID surfaces
	// the domain 404 instead of a raw FK-violation platform error.
	if _, evErr := u.events.GetByID(ctx, eventID); evErr != nil {
		if repositoryTools.IsObjectNotFoundError(evErr) {
			return EventConfigView{}, eventModel.ErrEventNotFound.Err()
		}
		return EventConfigView{}, model.ErrPlatform.WithError(evErr).WithMessage("Failed to get event").Err()
	}
	created, err := u.createDefaultConfig(ctx, eventID, now)
	if err != nil {
		return EventConfigView{}, err
	}
	return toEventConfigView(created), nil
}

// GetApprovedParticipantInfo is a narrow, event-scoped capability projection.
// A global login or a pending application is insufficient to read it.
func (u *EventUseCase) GetApprovedParticipantInfo(ctx context.Context, eventID, userID uuid.UUID) (ParticipantEventInfoView, error) {
	join, err := u.joinInfo(ctx, eventID, userID)
	if err != nil {
		return ParticipantEventInfoView{}, err
	}
	if join.Status != participantModel.StatusApproved {
		return ParticipantEventInfoView{}, participantModel.ErrParticipantAccessForbidden.Err()
	}
	config, err := u.GetEventConfig(ctx, eventID)
	if err != nil {
		return ParticipantEventInfoView{}, err
	}
	e, err := u.events.GetByID(ctx, eventID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return ParticipantEventInfoView{}, eventModel.ErrEventNotFound.Err()
		}
		return ParticipantEventInfoView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event").Err()
	}
	started := e.Lifecycle.HasStarted(time.Now())
	results := decideResultsAvailability(config.ScoreboardVisibility, started, false, true)
	name, err := u.ownParticipantName(ctx, eventID, userID)
	if err != nil {
		return ParticipantEventInfoView{}, err
	}
	// Who may see the results (the organisers' hidden team always) is told when they are frozen, as the results say it.
	settings, err := u.configs.Get(ctx, eventID)
	if err != nil {
		return ParticipantEventInfoView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event config").Err()
	}
	_, organiser := participantModel.HiddenTeamOf(ctx, eventID, userID)
	frozen := (results == ResultsAvailable || organiser) && settings.Results.FreezeActive(e.Lifecycle.EffectiveFinishAt(), time.Now())
	waiting, err := u.tasksWaiting(ctx, eventID, userID)
	if err != nil {
		return ParticipantEventInfoView{}, err
	}
	view := ParticipantEventInfoView{
		ResultsFrozen: frozen,
		Blocking:      waiting,
		Staff:         join.Staff, EventID: eventID, UseVPN: e.InfrastructureAllowed,
		CanViewResults:      results == ResultsAvailable,
		ResultsAvailability: results,
		CanViewParticipants: config.ParticipantsVisibility != eventConfigModel.VisibilityHidden,
		Participation:       config.Participation,
		RealName:            name.RealName,
		Pseudonym:           name.Pseudonym,
		DisplayName:         name.DisplayName,
		AllowPseudonyms:     config.AllowPseudonyms,
		PseudonymEditable:   config.AllowPseudonyms && !started,
		MaxTeamSize:         config.MaxTeamSize,
		ShowDifficulty:      config.ShowDifficulty,
		HintChargeMode:      config.HintChargeMode,
		BoardView:           config.BoardView,
	}
	if view.ResultsPage, err = u.resultsPageChoice(ctx, eventID, true); err != nil {
		return ParticipantEventInfoView{}, err
	}
	if view.HasInfrastructureChallenges, err = u.hasInfrastructureChallenges(ctx, e); err != nil {
		return ParticipantEventInfoView{}, err
	}
	if view.MinTeamSize, err = u.teams.MinTeamSize(ctx, eventID); err != nil {
		return ParticipantEventInfoView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get minimum team size").Err()
	}
	if view.AgreedPages, err = u.pageGates.Agreed(ctx, eventID, userID); err != nil {
		return ParticipantEventInfoView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read the pages agreed to").Err()
	}
	if join.TeamID != nil {
		admitted, admittedErr := u.teams.Admitted(ctx, eventID, *join.TeamID)
		if admittedErr != nil {
			return ParticipantEventInfoView{}, model.ErrPlatform.WithError(admittedErr).WithMessage("Failed to get team admission").Err()
		}
		view.TeamID, view.TeamAdmitted = join.TeamID, &admitted
	}
	return view, nil
}

// UpdateEventConfig applies the mutable fields. Participation can change only
// until publication, the team size until the event starts. The infrastructure flag is admin-owned
// (set at event creation) and never changes here. Route gate: events.write.
func (u *EventUseCase) UpdateEventConfig(ctx context.Context, eventID uuid.UUID, in UpdateConfigInput, by uuid.UUID) (EventConfigView, error) {
	view, err := u.saveEventConfig(ctx, eventID, in, by)
	// An online event has no sessions opened by entry codes: they end once the change is committed.
	if err != nil || view.Venue != eventConfigModel.VenueOnline || in.Venue == nil || u.eventSessions == nil {
		return view, err
	}
	return view, u.eventSessions.RevokeAllEventSessions(ctx, eventID)
}

func (u *EventUseCase) saveEventConfig(ctx context.Context, eventID uuid.UUID, in UpdateConfigInput, by uuid.UUID) (EventConfigView, error) {
	if !u.lifecycleControls || in.TaskRevealMode == nil {
		view, teamsChanged, err := u.updateEventConfig(ctx, eventID, in, by)
		if err == nil && teamsChanged {
			u.rebuildFlagFiltersAfterLimitChange(ctx, eventID, view.MaxTeams)
		}
		return view, err
	}
	if u.uow == nil {
		return EventConfigView{}, model.ErrPlatform.WithMessage("Reveal mode transaction is not configured").Err()
	}
	txCtx, q, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return EventConfigView{}, err
	}
	defer unit.Restore()
	if _, err = q.LockEventForLabSourceChange(txCtx, eventID); err != nil {
		return EventConfigView{}, err
	}
	inner := *u
	inner.repo = q
	inner.configs = eventConfigRepo.New(q)
	inner.events = eventRepo.New(q)
	view, teamsChanged, err := inner.updateEventConfig(txCtx, eventID, in, by)
	if err != nil {
		return EventConfigView{}, err
	}
	if teamsChanged {
		if err = u.rebuildEventFlagFilters(txCtx, q, eventID, view.MaxTeams); err != nil {
			return EventConfigView{}, err
		}
	}
	sets, err := eventExerciseRepo.New(q).List(txCtx, eventID)
	if err != nil {
		return EventConfigView{}, err
	}
	for _, set := range activeAttachments(sets) {
		if err = eventLabRevealRepo.New(q).Invalidate(txCtx, eventID, set.ID); err != nil {
			return EventConfigView{}, err
		}
	}
	if err = unit.Save(); err != nil {
		return EventConfigView{}, err
	}
	return view, nil
}

// updateEventConfig also reports whether the team limit changed (the flag
// filters of the event are sized from it).
func (u *EventUseCase) updateEventConfig(ctx context.Context, eventID uuid.UUID, in UpdateConfigInput, by uuid.UUID) (EventConfigView, bool, error) {
	now := time.Now()
	teamsChanged := false
	var c eventConfigModel.EventConfig
	// The checks of the change read in its transaction: a second connection asked for while it is held can stop a full pool.
	err := u.inUnit(ctx, func(ctx context.Context, u *EventUseCase) (err error) {
		// The change to online takes the sign-in by code with it: read the switch before the write turns it off.
		closeCodes := false
		if in.Venue != nil && *in.Venue == eventConfigModel.VenueOnline {
			if closeCodes, err = u.SignInCodeEnabled(ctx, eventID); err != nil {
				return err
			}
		}
		c, err = u.mutateEventConfigAs(ctx, eventID, eventJournalModel.ActionConfigUpdated, func(cfg *eventConfigModel.EventConfig) error {
			wasClosed := cfg.Registration == eventConfigModel.RegistrationClose
			teamsChanged = !sameLimit(cfg.MaxTeams, in.MaxTeams)
			participationChanged := in.Participation != nil && (cfg.Participation == nil || *cfg.Participation != *in.Participation)
			teamSizeChanged := (in.MaxTeamSize != 0 && in.MaxTeamSize != cfg.MaxTeamSize) || !sameLimit(cfg.MinTeamSize, in.MinTeamSize)
			if teamSizeChanged {
				// Joining, forming and the start of the event lock the same row: what is checked below still holds when
				// the new limits are written.
				if err := lockTeamRoster(ctx, u.repo, eventID); err != nil {
					return err
				}
				// The wait for the lock may have crossed the start.
				now = time.Now()
			}
			previousMax := cfg.MaxTeamSize
			if participationChanged || teamSizeChanged {
				event, eventErr := u.events.GetByID(ctx, eventID)
				if eventErr != nil {
					if repositoryTools.IsObjectNotFoundError(eventErr) {
						return eventModel.ErrEventNotFound.Err()
					}
					return model.ErrPlatform.WithError(eventErr).WithMessage("Failed to get event").Err()
				}
				if teamSizeChanged && event.Lifecycle.HasStarted(now) {
					return eventConfigModel.ErrTeamSizeLocked.Err()
				}
				if participationChanged {
					if err := cfg.SetParticipation(*in.Participation, event.Lifecycle.Published(now), now, by); err != nil {
						return err
					}
				}
			}
			if !u.acceptablePreviewPicture(eventID, in.PreviewPicture, cfg.PreviewPicture) {
				return eventConfigModel.ErrPreviewPictureInvalid.Err()
			}
			if err := cfg.Update(in.toConfigInput(*cfg), now, by); err != nil {
				return err
			}
			if (teamSizeChanged || participationChanged) && cfg.IsTeamMode() && cfg.MaxTeamSize < 2 {
				return eventConfigModel.ErrTeamMaximumTooSmall.Err()
			}
			if teamSizeChanged && cfg.IsTeamMode() {
				if cfg.MaxTeamSize > previousMax {
					if err := u.requireRoomForTeamSize(ctx, eventID, *cfg, previousMax); err != nil {
						return err
					}
				}
				losing, err := u.confirmTeamsLosing(ctx, eventID, *cfg, in.ConfirmedTeamsLosing)
				if err != nil {
					return err
				}
				if in.CaptainsMessage != nil && len(losing) > 0 {
					if err = u.notifyCaptains(ctx, eventID, by, *cfg, losing, *in.CaptainsMessage); err != nil {
						return err
					}
				}
			}
			// Opening a closed event that people already have access to takes its main page with it.
			if wasClosed && cfg.Registration != eventConfigModel.RegistrationClose {
				open, openErr := u.published(ctx, eventID)
				if openErr != nil {
					return openErr
				}
				if open {
					has, hasErr := u.hasMainPage(ctx, eventID)
					if hasErr != nil {
						return hasErr
					}
					if !has {
						return eventContentModel.ErrLandingRequired.Err()
					}
				}
			}
			if in.ShowPartNamesBeforeOpen != nil {
				cfg.ShowPartNamesBeforeOpen = *in.ShowPartNamesBeforeOpen
			}
			if in.BoardView != nil {
				if !in.BoardView.Valid() {
					return eventConfigModel.ErrBoardViewInvalid.Err()
				}
				cfg.BoardView = *in.BoardView
			}
			if in.Venue != nil {
				if err := cfg.SetVenue(*in.Venue, now, by); err != nil {
					return err
				}
			}
			if in.LabPolicy != nil {
				if err := cfg.SetLabPolicy(in.LabPolicy.Resolve(cfg.EffectiveLabPolicy()), now, by); err != nil {
					return err
				}
			}
			if in.TaskRevealMode != nil {
				started := false
				if *in.TaskRevealMode != cfg.TaskRevealMode {
					event, eventErr := u.events.GetByID(ctx, eventID)
					if eventErr != nil {
						if repositoryTools.IsObjectNotFoundError(eventErr) {
							return eventModel.ErrEventNotFound.Err()
						}
						return model.ErrPlatform.WithError(eventErr).WithMessage("Failed to get event").Err()
					}
					started = event.Lifecycle.HasStarted(now)
				}
				if err := cfg.SetTaskRevealMode(*in.TaskRevealMode, started, now, by); err != nil {
					return err
				}
				if u.lifecycleControls {
					return u.validateExistingGroupSizing(ctx, eventID, *cfg)
				}
				return nil
			}
			if u.lifecycleControls {
				return u.validateExistingGroupSizing(ctx, eventID, *cfg)
			}
			return nil
		})
		if err != nil || !closeCodes {
			return err
		}
		return u.closeSignInCodes(ctx, eventID)
	})
	if err != nil {
		return EventConfigView{}, false, err
	}
	return toEventConfigView(c), teamsChanged, nil
}

// rebuildFlagFiltersAfterLimitChange resizes the event's flag filters in their
// own transaction after a team limit change was saved. A failure only logs: a
// filter that does not fit the new limit is rebuilt when it next issues a flag.
func (u *EventUseCase) rebuildFlagFiltersAfterLimitChange(ctx context.Context, eventID uuid.UUID, maxTeams *int32) {
	if u.uow == nil {
		return
	}
	err := func() error {
		txCtx, q, unit, err := u.uow.UnitOfWork(ctx)
		if err != nil {
			return err
		}
		defer unit.Restore()
		if err = u.rebuildEventFlagFilters(txCtx, q, eventID, maxTeams); err != nil {
			return err
		}
		return unit.Save()
	}()
	if err != nil {
		log.Warn().Err(err).Stringer("eventID", eventID).Msg("Failed to rebuild the flag filters after a team limit change")
	}
}

// acceptablePreviewPicture: the preview picture is the event's own uploaded image (our API URL, set by the
// upload route), unchanged, or cleared. Any other address would make every link preview of the
// event fetch it from a host the organizer controls (a tracking pixel).
func (u *EventUseCase) acceptablePreviewPicture(eventID uuid.UUID, requested, current string) bool {
	requested = strings.TrimSpace(requested)
	if requested == "" || requested == current {
		return true
	}
	ours, err := u.eventPreviewPictureURL(eventID, uuid.Nil)
	if err != nil {
		return false
	}
	return strings.HasPrefix(requested, strings.TrimSuffix(ours, uuid.Nil.String()))
}

// teamsLosingNamed is how many of the teams that lose access are named in the question.
const teamsLosingNamed = 3

// confirmTeamsLosing refuses new limits that leave ready teams outside them unless the caller agreed to that very
// number of teams: the number asked about may have changed meanwhile. It returns the teams that lose access.
func (u *EventUseCase) confirmTeamsLosing(ctx context.Context, eventID uuid.UUID, cfg eventConfigModel.EventConfig, confirmed *int32) ([]eventTeamRepo.TeamSize, error) {
	minimum := cfg.EffectiveMinTeamSize()
	teams, err := u.teams.LosingAdmission(ctx, eventID, minimum, cfg.MaxTeamSize)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to check the teams against the new size").Err()
	}
	if len(teams) == 0 || (confirmed != nil && int(*confirmed) == len(teams)) {
		return teams, nil
	}
	over, under, names := 0, 0, make([]string, 0, teamsLosingNamed)
	for _, team := range teams {
		if team.Members > cfg.MaxTeamSize {
			over++
		} else {
			under++
		}
		if len(names) < teamsLosingNamed {
			names = append(names, team.Name)
		}
	}
	// The question carries the ready message: the organiser reads it, and may edit it, before saving.
	text, example, err := u.teamSizeNotice(ctx, eventID, cfg, teams[0])
	if err != nil {
		return nil, err
	}
	return nil, eventConfigModel.ErrTeamSizeDropsTeams.
		WithPublicContext("Message", text).WithPublicContext("Example", example).
		WithPublicContext("Teams", len(teams)).WithPublicContext("Names", names).
		WithPublicContext("Over", over).WithPublicContext("Under", under).
		WithPublicContext("Min", minimum).WithPublicContext("Max", cfg.MaxTeamSize).Err()
}

// maxCaptainsMessage bounds the organiser's own text to the captains.
const maxCaptainsMessage = 1000

// notifyCaptains tells the captains, one message each, inside the transaction of the change: it goes out only if the
// change is saved. Writing to people asks for the right to send messages of the event. text is the organiser's own
// words for this sending; empty sends the ready text of the template.
func (u *EventUseCase) notifyCaptains(ctx context.Context, eventID, by uuid.UUID, cfg eventConfigModel.EventConfig, teams []eventTeamRepo.TeamSize, text string) error {
	if err := requireEventRight(ctx, eventID, rights.EventCommsSend); err != nil {
		return err
	}
	text = strings.TrimSpace(strings.ReplaceAll(text, "\r\n", "\n"))
	if utf8.RuneCountInString(text) > maxCaptainsMessage {
		return notificationModel.ErrBroadcastInvalid.WithMessage("The message to the captains is too long").
			WithPublicContext("field", "CaptainsMessage").Err()
	}
	if u.signalPublishers == nil {
		return model.ErrPlatform.WithMessage("Event signal publisher is not configured").Err()
	}
	publisher := u.signalPublishers(u.repo)
	if publisher == nil {
		return model.ErrPlatform.WithMessage("Event signal publisher is not configured").Err()
	}
	e, err := u.events.GetByID(ctx, eventID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event for the message to the captains").Err()
	}
	// Text that is the ready one is not the organiser's own: the template then speaks, in both its languages.
	if ready, _, err := u.teamSizeNotice(ctx, eventID, cfg, teams[0]); err != nil {
		return err
	} else if ready == text {
		text = ""
	}
	if err = u.journalEntry(ctx, eventJournalModel.Entry{EventID: eventID, ActorID: by, Action: eventJournalModel.ActionConfigUpdated,
		ObjectType: eventJournalModel.ObjectEvent, ObjectID: eventID,
		After: eventJournalModel.Facts{"captains_told": len(teams)}}); err != nil {
		return err
	}
	teamURL := ""
	if u.eventDomain != "" {
		teamURL = "https://" + e.Tag + "." + u.eventDomain + "/profile"
	}
	for _, team := range teams {
		if err = publisher.Publish(ctx, signalModel.TypeParticipantTeamSizeChanged, &signalModel.TeamSizeNoticePayload{
			ScopeEventID: e.ID, ActorUserID: by, SubjectUserID: team.CaptainID, EventTag: e.Tag, EventName: e.Name, TeamURL: teamURL,
			TeamName: team.Name, TeamSize: usertext.Members(team.Members), TeamMembers: team.Members,
			Min: cfg.EffectiveMinTeamSize(), Max: cfg.MaxTeamSize, CustomText: text,
		}); err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to publish the message to the captains").Err()
		}
	}
	return nil
}

// teamSizeNotice is the ready message as the template of the event (or of the platform) words it for these limits, and
// the line it adds about a team, filled for one of the teams the change leaves out. Both are empty when there is no
// published template.
func (u *EventUseCase) teamSizeNotice(ctx context.Context, eventID uuid.UUID, cfg eventConfigModel.EventConfig, sample eventTeamRepo.TeamSize) (text, example string, err error) {
	if u.emailTemplates == nil {
		return "", "", nil
	}
	typ := notificationTypes.NotificationType(signalModel.TypeParticipantTeamSizeChanged)
	template, err := u.emailTemplates.GetPublishedByType(ctx, string(typ), &eventID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return "", "", nil
		}
		return "", "", model.ErrPlatform.WithError(err).WithMessage("Failed to load the message template").Err()
	}
	vars := map[string]string{
		"min": strconv.Itoa(int(cfg.EffectiveMinTeamSize())), "max": strconv.Itoa(int(cfg.MaxTeamSize)),
		"team_name": sample.Name, "team_size": usertext.Members(sample.Members), "team_members": strconv.Itoa(int(sample.Members)),
	}
	keep := notificationTypes.KeptVariables(typ)
	return owntext.EmailText(template.Body, vars, keep...), owntext.EmailKept(template.Body, vars, keep...), nil
}

func sameLimit(a, b *int32) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return *a == *b
}

// UpdateEventTheme keeps visual settings independent of the general config
// PUT, so a client saving registration or team limits cannot erase branding.
func (u *EventUseCase) UpdateEventTheme(ctx context.Context, eventID uuid.UUID, brand, accent string, by uuid.UUID) (EventConfigView, error) {
	now := time.Now()
	c, err := u.mutateEventConfigAs(ctx, eventID, eventJournalModel.ActionThemeUpdated, func(cfg *eventConfigModel.EventConfig) error {
		return cfg.SetTheme(brand, accent, now, by)
	})
	if err != nil {
		return EventConfigView{}, err
	}
	return toEventConfigView(c), nil
}

// updateEventAppearanceConfig changes the theme and website signature in one aggregate write.
func (u *EventUseCase) updateEventAppearanceConfig(ctx context.Context, eventID uuid.UUID, brand, accent string, signature json.RawMessage, by uuid.UUID) (EventConfigView, error) {
	now := time.Now()
	c, err := u.mutateEventConfigAs(ctx, eventID, eventJournalModel.ActionAppearanceUpdated, func(cfg *eventConfigModel.EventConfig) error {
		if err := cfg.SetTheme(brand, accent, now, by); err != nil {
			return err
		}
		if len(signature) > 0 {
			return cfg.SetFooterSignature(signature, now, by)
		}
		return nil
	})
	if err != nil {
		return EventConfigView{}, err
	}
	return toEventConfigView(c), nil
}

// GetEventInfo composes the participant-facing view: the tenancy window from
// Event plus the participant-visible settings from EventConfig. Same
// lazy-create self-heal as GetEventConfig. Route gate: events.read.
func (u *EventUseCase) GetEventInfo(ctx context.Context, eventID uuid.UUID) (EventInfoView, error) {
	now := time.Now()
	e, err := u.events.GetByID(ctx, eventID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return EventInfoView{}, eventModel.ErrEventNotFound.Err()
		}
		return EventInfoView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event").Err()
	}
	c, err := u.configs.Get(ctx, eventID)
	if err != nil {
		if !repositoryTools.IsObjectNotFoundError(err) {
			return EventInfoView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event config").Err()
		}
		// The event is already confirmed to exist (fetched above), so it is
		// safe to lazily create its config without re-checking.
		if c, err = u.createDefaultConfig(ctx, eventID, now); err != nil {
			return EventInfoView{}, err
		}
	}
	plan, err := u.eventInfrastructurePlan(ctx, eventID)
	if err != nil {
		return EventInfoView{}, err
	}
	view := toEventInfoView(e, now, c, plan)
	if view.ResultsPage, err = u.resultsPageChoice(ctx, eventID, false); err != nil {
		return EventInfoView{}, err
	}
	view.LogoURL, err = u.EventLogoURL(ctx, eventID)
	if err != nil {
		return EventInfoView{}, err
	}
	view.FaviconURL, err = u.EventFaviconURL(ctx, eventID)
	if err != nil {
		return EventInfoView{}, err
	}
	return view, nil
}

// createDefaultConfig persists the safe-default config row for an event
// already confirmed to exist but without one yet.
//
// Two concurrent first-reads of the same config-less event can both reach
// here; event_configs.event_id is the primary key, so the loser's Create
// fails with a unique-violation rather than corrupting anything. Tolerate
// that race by re-reading and returning the winner's row instead of
// surfacing a spurious platform error.
func (u *EventUseCase) createDefaultConfig(ctx context.Context, eventID uuid.UUID, now time.Time) (eventConfigModel.EventConfig, error) {
	created, err := u.configs.Create(ctx, eventConfigModel.NewEventConfig(eventID, now))
	if err != nil {
		if _, ok := repositoryTools.UniqueViolationError(err, model.ErrPlatform); ok {
			return u.configs.Get(ctx, eventID)
		}
		return eventConfigModel.EventConfig{}, model.ErrPlatform.WithError(err).WithMessage("Failed to create default event config").Err()
	}
	return created, nil
}
