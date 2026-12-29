package event

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
)

// The signals of the organisers' journals and lists: one poller per event and process reads their stamps for everybody
// who listens. The caller checks the right behind each name; a stamp only says that something changed.

// StaffStamps are the opaque stamps of what the organisers' pages show.
type StaffStamps struct {
	Attempts, Hints, People, Stands, Deliveries, Cases, Journal, Setup string
}

// staffPollInterval is how often the stamps of an event are read.
const staffPollInterval = 3 * time.Second

// The stamps travel through the hub of the run as one revision.
func (s StaffStamps) revision() string {
	return strings.Join([]string{s.Attempts, s.Hints, s.People, s.Stands, s.Deliveries, s.Cases, s.Journal, s.Setup}, " ")
}

// ParseStaffStamps is the stamps of a revision of the staff hub.
func ParseStaffStamps(revision string) StaffStamps {
	parts := append(strings.Split(revision, " "), "", "", "", "", "", "", "", "")
	return StaffStamps{Attempts: parts[0], Hints: parts[1], People: parts[2], Stands: parts[3], Deliveries: parts[4], Cases: parts[5], Journal: parts[6], Setup: parts[7]}
}

// StaffStampsOf reads the stamps of the organisers' pages of an event.
func (u *EventUseCase) StaffStampsOf(ctx context.Context, eventID uuid.UUID) (StaffStamps, error) {
	journal, err := u.GetSolutionAttemptsStamp(ctx, eventID)
	if err != nil {
		return StaffStamps{}, err
	}
	lists, err := u.signals.Staff(ctx, eventID)
	if err != nil {
		return StaffStamps{}, fmt.Errorf("read the staff stamps: %w", err)
	}
	setup, err := u.signals.Setup(ctx, eventID)
	if err != nil {
		return StaffStamps{}, fmt.Errorf("read the setup stamp: %w", err)
	}
	return StaffStamps{
		Attempts: fmt.Sprintf("%d.%d", journal.Attempts, journal.Decisions), Hints: fmt.Sprint(journal.HintUnlocks),
		People: opaque(lists.People), Stands: opaque(lists.Stands), Deliveries: opaque(lists.Deliveries),
		Cases: opaque(lists.Cases), Journal: opaque(lists.Journal), Setup: opaque(setup),
	}, nil
}

// WatchStaff joins the stream of the stamps of the organisers' pages: the current one as a revision, the channel of the
// next ones and the function that leaves (see ParseStaffStamps).
func (u *EventUseCase) WatchStaff(ctx context.Context, eventID uuid.UUID) (RunSignal, <-chan RunSignal, func(), error) {
	u.runHub.journalOnce.Do(func() {
		u.runHub.journal = newRunHub(func(ctx context.Context, id uuid.UUID) (RunSignal, error) {
			stamps, err := u.StaffStampsOf(ctx, id)
			return RunSignal{Revision: stamps.revision()}, err
		})
		u.runHub.journal.interval = staffPollInterval
	})
	return u.runHub.journal.Subscribe(ctx, eventID)
}

// SeesJuryReportsOnly says whether the user sees the reports as a juror who decides no attempts, as the read does.
func (u *EventUseCase) SeesJuryReportsOnly(ctx context.Context, eventID, userID uuid.UUID) (bool, error) {
	verdicts, err := rights.Can(ctx, userID, rights.EventVerdictsDecide, rights.Event(eventID))
	if err != nil || !verdicts {
		return false, err
	}
	attempts, err := rights.Can(ctx, userID, rights.EventAttemptsDecide, rights.Event(eventID))
	return err == nil && !attempts, err
}
