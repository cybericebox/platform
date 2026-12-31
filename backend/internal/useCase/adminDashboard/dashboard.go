// Package adminDashboard builds the platform admin dashboard (docs/specs/ADMIN.md §3) in one answer: only the blocks
// the caller has the permission for are present.
package adminDashboard

import (
	"context"
	"time"

	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/dashboardRepo"
	"github.com/cybericebox/platform/backend/internal/model"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
)

// Attention kinds: what needs the admin and where to fix it (Target is a place of the admin panel: stands,
// reservations, elevations, errors, mail; the items point at events or error groups). mail_not_set_up is a state, not a
// list: its Count is 0.
const (
	KindFailedStands        = "failed_stands"
	KindEventsNoReservation = "events_without_reservation"
	KindPendingElevations   = "pending_elevations"
	KindWaitingProposals    = "waiting_proposals"
	KindOpenErrors          = "open_errors"
	KindMailErrors          = "mail_errors"
	KindMailNotSetUp        = "mail_not_set_up"
	TargetStands            = "stands"
	TargetReservations      = "reservations"
	TargetElevations        = "elevations"
	TargetProposals         = "proposals"
	TargetErrors            = "errors"
	TargetMail              = "mail"
	attentionItems          = 5
	currentEventsLimit      = 20
	upcomingDays            = 7
	reservationHorizonDays  = 14
	mailErrorsDays          = 7
	hoursInDay              = 24 * time.Hour
)

type (
	Store interface {
		FailedStands(
			ctx context.Context,
			now time.Time,
			limit int32,
		) (dashboardRepo.ItemList, error)
		EventsWithoutReservation(
			ctx context.Context,
			now, horizon time.Time,
			limit int32,
		) (dashboardRepo.ItemList, error)
		PendingElevations(ctx context.Context) (int64, *time.Time, error)
		WaitingProposals(ctx context.Context) (int64, *time.Time, error)
		OpenErrors(ctx context.Context, limit int32) (dashboardRepo.ItemList, error)
		MailErrors(ctx context.Context, since time.Time) (int64, error)
		CurrentEvents(
			ctx context.Context,
			now, horizon time.Time,
			limit int32,
		) ([]dashboardRepo.CurrentEvent, error)
	}

	// Mail tells whether platform mail has a server to go out through (satisfied by *mail.MailUseCase).
	Mail interface {
		PlatformMailConfigured(ctx context.Context) (bool, error)
	}

	Dashboard struct {
		store Store
		mail  Mail
		now   func() time.Time
	}

	AttentionItem struct {
		ID    uuid.UUID
		Label string
		Count int64
		At    *time.Time
	}

	// Attention is one thing that needs the admin: Count of them, Target where to go, Items the first few.
	Attention struct {
		Kind   string
		Count  int64
		Target string
		Items  []AttentionItem
	}

	CurrentEvent = dashboardRepo.CurrentEvent

	// View is the dashboard; a block the caller has no permission for is nil.
	View struct {
		Attention          []Attention
		CurrentAndUpcoming []CurrentEvent
	}
)

func New(store Store, mail Mail) *Dashboard {
	return &Dashboard{store: store, mail: mail, now: time.Now}
}

// SetClock replaces the clock (tests).
func (d *Dashboard) SetClock(now func() time.Time) { d.now = now }

// allowed is the block gate: whether the caller holds the right of the block on everything.
func allowed(ctx context.Context, right rights.Right) bool {
	claims, ok := rbac.CurrentUserSessionFromContext(ctx)
	if !ok {
		return false
	}
	held, err := rights.Can(ctx, claims.UserID, right, rights.All())
	if err != nil {
		log.Warn().Err(err).Str("right", string(right)).Msg("Failed to check a dashboard block")
	}
	return err == nil && held
}

// GetAdminDashboard builds the blocks the caller may see.
func (d *Dashboard) GetAdminDashboard(ctx context.Context) (View, error) {
	now := d.now().UTC()
	var view View
	var err error
	if view.Attention, err = d.attention(ctx, now); err != nil {
		return View{}, err
	}
	if allowed(ctx, rights.EventSee) {
		if view.CurrentAndUpcoming, err = d.store.CurrentEvents(
			ctx,
			now,
			now.Add(upcomingDays*hoursInDay),
			currentEventsLimit,
		); err != nil {
			return View{}, fail(err, "Failed to read the current events")
		}
	}
	return view, nil
}

func (d *Dashboard) attention(ctx context.Context, now time.Time) ([]Attention, error) {
	out := []Attention{}
	for _, collect := range []func(context.Context, time.Time) ([]Attention, error){
		d.mailSetupAttention, d.standAttention, d.elevationAttention, d.proposalAttention, d.errorAttention, d.mailAttention,
	} {
		items, err := collect(ctx, now)
		if err != nil {
			return nil, err
		}
		out = append(out, items...)
	}
	return out, nil
}

// listAttention is the attention row of a list; nothing when the list is empty.
func listAttention(kind, target string, list dashboardRepo.ItemList) []Attention {
	if list.Total == 0 {
		return nil
	}
	item := Attention{
		Kind: kind, Count: list.Total, Target: target,
		Items: make([]AttentionItem, 0, len(list.Items)),
	}
	for _, i := range list.Items {
		item.Items = append(item.Items,
			AttentionItem{ID: i.ID, Label: i.Label, Count: i.Count, At: i.At})
	}
	return []Attention{item}
}

func (d *Dashboard) standAttention(ctx context.Context, now time.Time) ([]Attention, error) {
	if !allowed(ctx, rights.InfraView) {
		return nil, nil
	}
	failed, err := d.store.FailedStands(ctx, now, attentionItems)
	if err != nil {
		return nil, fail(err, "Failed to read the failed stands")
	}
	missing, err := d.store.EventsWithoutReservation(
		ctx,
		now,
		now.Add(reservationHorizonDays*hoursInDay),
		attentionItems,
	)
	if err != nil {
		return nil, fail(err, "Failed to read the events without a reservation")
	}
	return append(
		listAttention(KindFailedStands, TargetStands, failed),
		listAttention(KindEventsNoReservation, TargetReservations, missing)...), nil
}

func (d *Dashboard) elevationAttention(ctx context.Context, _ time.Time) ([]Attention, error) {
	if !allowed(ctx, rights.ModuleElevationDecide) {
		return nil, nil
	}
	total, oldest, err := d.store.PendingElevations(ctx)
	if err != nil {
		return nil, fail(err, "Failed to read the pending elevations")
	}
	if total == 0 {
		return nil, nil
	}
	return []Attention{
		{
			Kind:   KindPendingElevations,
			Count:  total,
			Target: TargetElevations,
			Items:  []AttentionItem{{Count: total, At: oldest}},
		},
	}, nil
}

// proposalAttention: modules offered to all events that wait for who may decide.
func (d *Dashboard) proposalAttention(ctx context.Context, _ time.Time) ([]Attention, error) {
	if !allowed(ctx, rights.ModuleProposalsDecide) {
		return nil, nil
	}
	total, _, err := d.store.WaitingProposals(ctx)
	if err != nil {
		return nil, fail(err, "Failed to read the waiting proposals")
	}
	if total == 0 {
		return nil, nil
	}
	return []Attention{
		{
			Kind:   KindWaitingProposals,
			Count:  total,
			Target: TargetProposals,
			Items:  []AttentionItem{},
		},
	}, nil
}

func (d *Dashboard) errorAttention(ctx context.Context, _ time.Time) ([]Attention, error) {
	if !allowed(ctx, rights.ErrorsView) {
		return nil, nil
	}
	open, err := d.store.OpenErrors(ctx, attentionItems)
	if err != nil {
		return nil, fail(err, "Failed to read the open errors")
	}
	return listAttention(KindOpenErrors, TargetErrors, open), nil
}

// mailSetupAttention is for who may read the mail settings. That key alone does not open the dashboard, so it is not
// one of the block keys.
func (d *Dashboard) mailSetupAttention(ctx context.Context, _ time.Time) ([]Attention, error) {
	if !allowed(ctx, rights.MailView) {
		return nil, nil
	}
	configured, err := d.mail.PlatformMailConfigured(ctx)
	if err != nil {
		return nil, fail(err, "Failed to read the mail settings")
	}
	if configured {
		return nil, nil
	}
	return []Attention{{Kind: KindMailNotSetUp, Target: TargetMail}}, nil
}

func (d *Dashboard) mailAttention(ctx context.Context, now time.Time) ([]Attention, error) {
	if !allowed(ctx, rights.AnalyticsView) {
		return nil, nil
	}
	failed, err := d.store.MailErrors(ctx, now.Add(-mailErrorsDays*hoursInDay))
	if err != nil {
		return nil, fail(err, "Failed to read the mail errors")
	}
	if failed == 0 {
		return nil, nil
	}
	return []Attention{{Kind: KindMailErrors, Count: failed, Target: TargetMail}}, nil
}

func fail(err error, message string) error {
	return model.ErrPlatform.WithError(err).WithMessage(message).Err()
}
