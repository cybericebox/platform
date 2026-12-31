// Package resourceRequestsUseCase puts the two kinds of requests for resources that wait for an administrator in one
// list: a change of an event's reservation, and devices of a module above the platform frame. Each is decided where it
// always was; a person sees the kinds they may decide.
package resourceRequestsUseCase

import (
	"bytes"
	"cmp"
	"context"
	"errors"
	"slices"
	"strings"
	"time"

	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/model"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	calModel "github.com/cybericebox/platform/backend/internal/model/resourceCalendar"
	secondFactorModel "github.com/cybericebox/platform/backend/internal/model/secondFactor"
	exerciseUseCase "github.com/cybericebox/platform/backend/internal/useCase/exercise"
	calendarUseCase "github.com/cybericebox/platform/backend/internal/useCase/resourceCalendar"
	appErr "github.com/cybericebox/platform/backend/pkg/err"
)

// Kinds, statuses and subjects of a request.
const (
	KindReservationChange = "reservation_change"
	KindMachines          = "machines"

	StatusPending  = "pending"
	StatusApproved = "approved"
	StatusRejected = "rejected"

	SubjectEvent  = "event"
	SubjectModule = "module"

	// What the list can be ordered by; the default is the time of the request, the newest first.
	SortRequestedAt = "requestedAt"
	SortSubject     = "subject"
	SortRequester   = "requester"
	SortKind        = "kind"
	SortStatus      = "status"
	SortAsked       = "asked"
	SortFits        = "fits"

	defaultPageSize = 50
	maxPageSize     = 200
)

type (
	// Changes are the reservation changes of the calendar.
	Changes interface {
		ListResourceChangeRequests(ctx context.Context, statuses []calModel.ChangeStatus, eventID *uuid.UUID) ([]calendarUseCase.ChangeRequestView, error)
		GetResourceChangeRequest(ctx context.Context, id uuid.UUID) (calendarUseCase.ChangeRequestView, error)
		PreviewResourceChanges(ctx context.Context, ids []uuid.UUID) (map[uuid.UUID]calendarUseCase.RequestRoomView, error)
		ClusterFreeCapacity(ctx context.Context) (calendarUseCase.FreeCapacityView, error)
	}

	// Machines are the requests of modules for devices above the frame.
	Machines interface {
		ListElevations(ctx context.Context, statuses []string, authors []uuid.UUID) ([]exerciseUseCase.ElevationView, error)
		GetElevation(ctx context.Context, id uuid.UUID) (exerciseUseCase.ElevationView, error)
		PeopleNames(ctx context.Context, ids []uuid.UUID) map[uuid.UUID]string
	}

	UseCase struct {
		changes  Changes
		machines Machines
	}

	// Filter narrows the list: Kind and Status "" are all of them.
	Filter struct {
		Kind, Status   string
		SortBy         string
		Ascending      bool
		Page, PageSize int
	}

	// Item is one row. Asked is the size wanted for the reservation, or the sum of the devices. Fits is nil for a
	// decided request and when the room cannot be measured.
	Item struct {
		ID              uuid.UUID
		Kind, Status    string
		SubjectType     string
		SubjectID       uuid.UUID
		SubjectName     string
		RequestedByName string
		RequestedAt     time.Time
		Asked           *calendarUseCase.Amount
		From, To        *time.Time
		// DatesAsked: the change asks a new start or end of the reservation (From and To are filled either way).
		DatesAsked bool
		Fits       *bool
	}

	Page struct {
		Items []Item
		Total int
	}

	// Card is one request with what it asks and whether there is room for it. Change and Machines: one of them by the
	// kind. Room is nil for a decided request and when the room cannot be measured.
	Card struct {
		Item
		Reason, DecisionNote, DecidedByName string
		DecidedAt                           *time.Time
		Change                              *calendarUseCase.ChangeRequestView
		Machines                            *exerciseUseCase.ElevationView
		Room                                *calendarUseCase.RequestRoomView
	}

	// row is an item with where it came from.
	row struct {
		Item
		change   *calendarUseCase.ChangeRequestView
		machines *exerciseUseCase.ElevationView
	}
)

func New(changes Changes, machines Machines) *UseCase {
	return &UseCase{changes: changes, machines: machines}
}

// kinds says which kinds the caller may decide: the rights of the decisions on the routes of each kind.
func kinds(ctx context.Context) (changes, machines bool, err error) {
	claims, signedIn := rbac.CurrentUserSessionFromContext(ctx)
	checker, found := rights.From(ctx)
	if !signedIn || !found {
		return false, false, appErr.ErrForbidden.Err()
	}
	var factor error // a right that waits for the second factor: asked for only when nothing else opens the list
	holds := func(right rights.Right) (bool, error) {
		scopes, err := checker.Scopes(ctx, claims.UserID, right)
		if errors.Is(err, secondFactorModel.ErrSecondFactorNeeded.Err()) {
			factor = err
			return false, nil
		}
		if err != nil {
			return false, model.ErrPlatform.WithError(err).WithMessage("Failed to check the rights of the requests").Err()
		}
		// Both rights are held on everything only: a grant on one module or event never opens a kind, so there are no
		// rows to narrow.
		return scopes.All, nil
	}
	if changes, err = holds(rights.InfraOperate); err != nil {
		return false, false, err
	}
	if machines, err = holds(rights.ModuleElevationDecide); err != nil {
		return false, false, err
	}
	if !changes && !machines && factor != nil {
		return false, false, factor
	}
	return changes, machines, nil
}

// ResourceRequests lists the requests of the kinds the caller may decide, ordered and paged.
func (u *UseCase) ResourceRequests(ctx context.Context, f Filter) (Page, error) {
	seeChanges, seeMachines, err := kinds(ctx)
	if err != nil {
		return Page{}, err
	}
	var rows []row
	if seeChanges && f.Kind != KindMachines {
		var statuses []calModel.ChangeStatus
		if f.Status != "" {
			statuses = []calModel.ChangeStatus{calModel.ChangeStatus(f.Status)}
		}
		list, err := u.changes.ListResourceChangeRequests(ctx, statuses, nil)
		if err != nil {
			return Page{}, err
		}
		for _, c := range list {
			rows = append(rows, changeRow(c))
		}
	}
	if seeMachines && f.Kind != KindReservationChange {
		var statuses []string
		if f.Status != "" {
			statuses = []string{f.Status}
		}
		list, err := u.machines.ListElevations(ctx, statuses, nil)
		if err != nil {
			return Page{}, err
		}
		for _, e := range list {
			rows = append(rows, machinesRow(e))
		}
	}
	// The names of who asked and whether there is room are read for the shown rows only, unless the order needs them.
	all := f.SortBy == SortRequester || f.SortBy == SortFits
	if all {
		if err = u.complete(ctx, rows); err != nil {
			return Page{}, err
		}
	}
	order(rows, f.SortBy, f.Ascending)

	size := f.PageSize
	if size <= 0 || size > maxPageSize {
		size = defaultPageSize
	}
	total := len(rows)
	start := min(max(f.Page-1, 0), total/size+1) * size
	rows = rows[min(start, total):min(start+size, total)]
	if !all {
		if err = u.complete(ctx, rows); err != nil {
			return Page{}, err
		}
	}
	page := Page{Items: make([]Item, 0, len(rows)), Total: total}
	for _, r := range rows {
		page.Items = append(page.Items, r.Item)
	}
	return page, nil
}

// order sorts the rows. Rows equal by the column go newest first; a row without a value goes last either way.
func order(rows []row, by string, ascending bool) {
	text := func(r row) string {
		switch by {
		case SortSubject:
			return strings.ToLower(r.SubjectName)
		case SortRequester:
			return strings.ToLower(r.RequestedByName)
		case SortKind:
			return r.Kind
		case SortStatus:
			return r.Status
		}
		return ""
	}
	number := func(r row) (int64, bool) {
		switch {
		case by == SortAsked && r.Asked != nil:
			return r.Asked.CPUMillicores, true
		case by == SortFits && r.Fits != nil:
			if *r.Fits {
				return 1, true
			}
			return 0, true
		}
		return 0, false
	}
	direction := -1
	if ascending {
		direction = 1
	}
	slices.SortFunc(rows, func(a, b row) int {
		switch by {
		case SortSubject, SortRequester, SortKind, SortStatus:
			x, y := text(a), text(b)
			if (x == "") != (y == "") {
				return cmp.Compare(y, x) // the named one first
			}
			if c := strings.Compare(x, y); c != 0 {
				return c * direction
			}
		case SortAsked, SortFits:
			x, hasX := number(a)
			y, hasY := number(b)
			if hasX != hasY {
				if hasX {
					return -1
				}
				return 1
			}
			if c := cmp.Compare(x, y); c != 0 {
				return c * direction
			}
		}
		newest := b.RequestedAt.Compare(a.RequestedAt)
		if (by == "" || by == SortRequestedAt) && ascending {
			newest = -newest
		}
		if newest != 0 {
			return newest
		}
		return bytes.Compare(b.ID.Bytes(), a.ID.Bytes())
	})
}

// complete fills what is read only for the rows that are shown: the names and whether there is room.
func (u *UseCase) complete(ctx context.Context, rows []row) error {
	var people, changes []uuid.UUID
	machines := false
	for _, r := range rows {
		switch {
		case r.change != nil:
			people = append(people, r.change.RequestedBy)
			if r.Status == StatusPending {
				changes = append(changes, r.ID)
			}
		case r.Status == StatusPending:
			machines = true
		}
	}
	var names map[uuid.UUID]string
	if len(people) > 0 {
		names = u.machines.PeopleNames(ctx, people)
	}
	rooms, err := u.changes.PreviewResourceChanges(ctx, changes)
	if err != nil {
		return err
	}
	var free *calendarUseCase.FreeCapacityView
	if machines {
		free = u.freeRoom(ctx)
	}
	for i := range rows {
		r := &rows[i]
		switch {
		case r.change != nil:
			r.RequestedByName = names[r.change.RequestedBy]
			if room, measured := rooms[r.ID]; measured {
				fits := room.Fits
				r.Fits = &fits
			}
		case r.Status == StatusPending && free != nil:
			fits := machinesRoom(*r.machines, *free).Fits
			r.Fits = &fits
		}
	}
	return nil
}

func (u *UseCase) freeRoom(ctx context.Context) *calendarUseCase.FreeCapacityView {
	free, err := u.changes.ClusterFreeCapacity(ctx)
	if err != nil {
		log.Warn().Err(err).Msg("Cluster capacity unavailable for the resource requests")
		return nil
	}
	return &free
}

// ResourceRequest is one request of the kind.
func (u *UseCase) ResourceRequest(ctx context.Context, kind string, id uuid.UUID) (Card, error) {
	seeChanges, seeMachines, err := kinds(ctx)
	if err != nil {
		return Card{}, err
	}
	var r row
	switch {
	case kind == KindReservationChange && seeChanges:
		c, err := u.changes.GetResourceChangeRequest(ctx, id)
		if err != nil {
			return Card{}, err
		}
		r = changeRow(c)
	case kind == KindMachines && seeMachines:
		e, err := u.machines.GetElevation(ctx, id)
		if err != nil {
			return Card{}, err
		}
		r = machinesRow(e)
	default:
		return Card{}, appErr.ErrForbidden.Err()
	}
	one := []row{r}
	if err = u.complete(ctx, one); err != nil {
		return Card{}, err
	}
	r = one[0]
	card := Card{Item: r.Item, Change: r.change, Machines: r.machines}
	if c := r.change; c != nil {
		card.Reason, card.DecisionNote, card.DecidedAt = c.Reason, c.DecisionNote, c.DecidedAt
		if c.DecidedBy != nil {
			card.DecidedByName = u.machines.PeopleNames(ctx, []uuid.UUID{*c.DecidedBy})[*c.DecidedBy]
		}
		rooms, err := u.changes.PreviewResourceChanges(ctx, []uuid.UUID{id})
		if err != nil {
			return Card{}, err
		}
		if room, measured := rooms[id]; measured {
			card.Room = &room
		}
		return card, nil
	}
	e := r.machines
	card.Reason, card.DecisionNote, card.DecidedAt, card.DecidedByName = e.Reason, e.DecisionNote, e.DecidedAt, e.DecidedByName
	if r.Status == StatusPending {
		if free := u.freeRoom(ctx); free != nil {
			room := machinesRoom(*e, *free)
			card.Room = &room
		}
	}
	return card, nil
}

func changeRow(c calendarUseCase.ChangeRequestView) row {
	out := row{change: &c, Item: Item{
		ID: c.ID, Kind: KindReservationChange, Status: string(c.Status), SubjectType: SubjectEvent, SubjectID: c.EventID,
		SubjectName: c.EventName, RequestedAt: c.RequestedAt, Asked: c.Size,
		DatesAsked: c.WindowStart != nil || c.WindowEnd != nil,
	}}
	from, to := c.CurrentFrom, c.CurrentTo
	if c.WindowStart != nil {
		from = *c.WindowStart
	}
	if c.WindowEnd != nil {
		to = *c.WindowEnd
	}
	if !from.IsZero() {
		out.From = &from
	}
	if !to.IsZero() {
		out.To = &to
	}
	return out
}

func asked(e exerciseUseCase.ElevationView) calendarUseCase.Amount {
	var sum calendarUseCase.Amount
	for _, d := range e.Requested {
		sum.CPUMillicores += d.CPUMillicores
		sum.MemoryBytes += d.MemoryBytes
	}
	return sum
}

func machinesRow(e exerciseUseCase.ElevationView) row {
	sum := asked(e)
	return row{machines: &e, Item: Item{
		ID: e.ID, Kind: KindMachines, Status: e.Status, SubjectType: SubjectModule, SubjectID: e.ExerciseID,
		SubjectName: e.ExerciseName, RequestedByName: e.RequestedByName, RequestedAt: e.RequestedAt, Asked: &sum,
	}}
}

// machinesRoom compares the devices with the room the cluster has now; a resource without a limit always has room.
func machinesRoom(e exerciseUseCase.ElevationView, free calendarUseCase.FreeCapacityView) calendarUseCase.RequestRoomView {
	want := asked(e)
	room := calendarUseCase.RequestRoomView{Overlaps: []calendarUseCase.RequestOverlapView{}}
	if !free.CPUUnlimited {
		room.Missing.CPUMillicores = max(want.CPUMillicores-free.Free.CPUMillicores, 0)
	}
	if !free.MemoryUnlimited {
		room.Missing.MemoryBytes = max(want.MemoryBytes-free.Free.MemoryBytes, 0)
	}
	room.Fits = room.Missing.CPUMillicores == 0 && room.Missing.MemoryBytes == 0
	return room
}
