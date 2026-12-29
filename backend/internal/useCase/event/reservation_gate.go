package event

import (
	"context"
	"errors"
	"time"

	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	"github.com/cybericebox/platform/backend/internal/model"
	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
	eventExerciseModel "github.com/cybericebox/platform/backend/internal/model/eventExercise"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	infraModel "github.com/cybericebox/platform/backend/internal/model/infrastructure"
	calModel "github.com/cybericebox/platform/backend/internal/model/resourceCalendar"
	resourcesModel "github.com/cybericebox/platform/backend/internal/model/resources"
)

// ResourceGate is the resource calendar's check of a running event: whether the event's reservation can hold a
// task for ALL teams. It fails with "not enough reserved resources, request an extension". An event without a
// reservation is not checked.
type ResourceGate interface {
	HoldsForAllTeams(ctx context.Context, eventID uuid.UUID, perTeam resourcesModel.Amount, teams int, device resourcesModel.Amount) error
}

// reservationHolder is the optional part of the gate that tells whether the event has a reservation.
type reservationHolder interface {
	HasEventReservation(ctx context.Context, eventID uuid.UUID) (bool, error)
}

// reservationStarter is the optional part of the gate that tells when the event's reservation window starts.
// Before that moment nothing can be admitted, so the event waits as if it had no reservation.
type reservationStarter interface {
	EventReservationStart(ctx context.Context, eventID uuid.UUID) (startsAt time.Time, found bool, err error)
}

// errAwaitingReservation: the event needs lab tasks or accounted group services and has no reservation yet.
// It is a wait, not a fault: nothing is deployed and nothing reaches the error journal; the work starts by
// itself once the reservation exists.
var errAwaitingReservation = errors.New("event is waiting for its resource reservation")

// teamReservation is what a team's group and labs run under: the team's unit of the event reservation.
func teamReservation(eventID, teamID uuid.UUID) infraModel.ReservationRef {
	return infraModel.ReservationRef{EventID: &eventID, Unit: calModel.TeamUnit(teamID)}
}

// awaitingReservation reports whether the event needs lab tasks or accounted group services but has no
// reservation, or its reservation window has not started. A gate that cannot say (no calendar wired) does not hold anything back; a failed read holds
// the pass back and is only logged.
func (u *EventUseCase) awaitingReservation(ctx context.Context, eventID uuid.UUID) bool {
	if u.reservationWait != nil {
		return u.reservationWait(ctx, eventID)
	}
	holder, ok := u.resourceGate.(reservationHolder)
	if !ok {
		return false
	}
	need, err := u.eventPlacementNeed(ctx, eventID)
	if err != nil {
		log.Warn().Err(err).Str("event_id", eventID.String()).Msg("Reservation wait: cannot read the labs of the event")
		return true
	}
	// VPN and gateway services still need a budget when there are no lab devices.
	if need.LabDevices == 0 && !u.allocationAccounting {
		return false
	}
	if starter, ok := u.resourceGate.(reservationStarter); ok {
		startsAt, found, err := starter.EventReservationStart(ctx, eventID)
		if err != nil {
			log.Warn().Err(err).Str("event_id", eventID.String()).Msg("Reservation wait: cannot read the reservation")
			return true
		}
		// A reservation whose window has not started holds nothing yet: a wait, not a shortage.
		return !found || time.Now().UTC().Before(startsAt)
	}
	reserved, err := holder.HasEventReservation(ctx, eventID)
	if err != nil {
		log.Warn().Err(err).Str("event_id", eventID.String()).Msg("Reservation wait: cannot read the reservation")
		return true
	}
	return !reserved
}

// SetResourceGate wires the calendar after the use cases exist.
func (u *EventUseCase) SetResourceGate(g ResourceGate) { u.resourceGate = g }

// ReservationNeed is what the resource calendar reserves for the event: the plan of one team, the largest device
// any task runs and the teams reserved for.
type ReservationNeed struct {
	Teams         int
	PerTeam       resourcesModel.Amount
	LargestDevice resourcesModel.Amount
}

// ReservationNeed reuses the event's resource plan: the devices of its tasks (the largest variant of each) plus
// the group's own pods, per team, and the teams.
func (u *EventUseCase) ReservationNeed(ctx context.Context, eventID uuid.UUID) (ReservationNeed, error) {
	plan, err := u.GetResourcePlan(ctx, eventID)
	if err != nil {
		return ReservationNeed{}, err
	}
	need := ReservationNeed{Teams: plan.Teams, PerTeam: plan.PerTeam.Amount}
	for _, t := range plan.Tasks {
		need.LargestDevice = need.LargestDevice.Max(t.deviceMax)
	}
	return need, nil
}

// requireReservedForTask refuses a task that a running event's reservation cannot hold for every team: a new
// task deploys for all teams or not at all. Events that are not running, have no lab topology for the task or no
// reservation are not checked.
func (u *EventUseCase) requireReservedForTask(ctx context.Context, eventID uuid.UUID, version exerciseModel.ExerciseVersion, link eventExerciseModel.EventExercise, now time.Time) error {
	if u.resourceGate == nil || !exerciseModel.HasInfrastructure(version.Variants) {
		return nil
	}
	e, err := u.events.GetByID(ctx, eventID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event for the resource check").Err()
	}
	if !e.InfrastructureAllowed || !e.Lifecycle.RuntimeOpen(now) {
		return nil
	}
	plan, err := u.GetResourcePlan(ctx, eventID)
	if err != nil {
		return err
	}
	task := planTask(u.resourcePolicy(), link, version.Variants, u.approvals(ctx, []uuid.UUID{version.ExerciseID})[version.ExerciseID])
	device := task.deviceMax
	for _, t := range plan.Tasks {
		device = device.Max(t.deviceMax)
	}
	return u.resourceGate.HoldsForAllTeams(ctx, eventID, plan.PerTeam.Amount.Add(task.Reserved.Amount), plan.Teams, device)
}

// requireReservedForChange is the same gate for a task that is already attached and changes what it runs: the pinned
// version moves (update, replace, revert) or the task becomes the event's own copy (fork). The task is deployed
// for every team as it is now, so the plan of one team changes by the difference between the new size of the task
// and its size now, and the largest device may grow. A change that grows neither (the usual case of a fix, or a
// fork, which copies the pinned topology) is not checked: the reservation held the task before. A change that grows
// the task passes only if the reservation can hold the new size for all teams; otherwise it fails with the
// "not enough reserved resources, request an extension" error and nothing is switched.
func (u *EventUseCase) requireReservedForChange(ctx context.Context, eventID uuid.UUID, link eventExerciseModel.EventExercise, version exerciseModel.ExerciseVersion, now time.Time) error {
	if u.resourceGate == nil || !exerciseModel.HasInfrastructure(version.Variants) {
		return nil
	}
	e, err := u.events.GetByID(ctx, eventID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event for the resource check").Err()
	}
	if !e.InfrastructureAllowed || !e.Lifecycle.RuntimeOpen(now) {
		return nil
	}
	plan, err := u.GetResourcePlan(ctx, eventID)
	if err != nil {
		return err
	}
	changed := planTask(u.resourcePolicy(), link, version.Variants, u.approvals(ctx, []uuid.UUID{version.ExerciseID})[version.ExerciseID])
	perTeam, device := plan.PerTeam.Amount, changed.deviceMax
	var before resourcesModel.Amount
	for _, t := range plan.Tasks {
		if t.EventExerciseID == link.ID {
			before = t.Reserved.Amount
			continue
		}
		device = device.Max(t.deviceMax)
	}
	// What the task asks for now comes off, what it will ask for goes on.
	perTeam = resourcesModel.Amount{
		CPUMillicores: perTeam.CPUMillicores - before.CPUMillicores + changed.Reserved.CPUMillicores,
		MemoryBytes:   perTeam.MemoryBytes - before.MemoryBytes + changed.Reserved.MemoryBytes,
	}
	if changed.Reserved.Amount.Within(before) && changed.deviceMax.Within(taskDevice(plan, link.ID)) {
		return nil
	}
	return u.resourceGate.HoldsForAllTeams(ctx, eventID, perTeam, plan.Teams, device)
}

// requireRoomForTeamSize refuses a larger maximum that the lab groups already created (they are never resized) or
// the event's reservation cannot hold. The refusal carries what to do: FitsMax, the largest maximum that still fits,
// and Book, set when only the reservation is short, so booking more resources lets the wanted size through.
func (u *EventUseCase) requireRoomForTeamSize(ctx context.Context, eventID uuid.UUID, cfg eventConfigModel.EventConfig, previousMax int32) error {
	// check tells what a maximum runs into: the groups, then the reservation. Any other failure is returned as it is.
	check := func(size int32) (groups, reserved bool, err error) {
		trial := cfg
		trial.MaxTeamSize = size
		if u.lifecycleControls {
			if err = u.validateExistingGroupSizing(ctx, eventID, trial); err != nil {
				if !errors.Is(err, calModel.ErrNotEnoughReserved.Err()) {
					return false, false, err
				}
				groups = true
			}
		}
		if err = u.requireReservedForTeamSize(ctx, eventID, size); err != nil {
			if !errors.Is(err, calModel.ErrNotEnoughReserved.Err()) {
				return false, false, err
			}
			reserved = true
		}
		return groups, reserved, nil
	}
	groups, reserved, err := check(cfg.MaxTeamSize)
	if err != nil || !groups && !reserved {
		return err
	}
	// The room needed only grows with the size, and the size there is now stays: search between the two.
	fits, above := previousMax, cfg.MaxTeamSize
	for above-fits > 1 {
		size := fits + (above-fits)/2
		g, r, checkErr := check(size)
		if checkErr != nil {
			return checkErr
		}
		if g || r {
			above = size
		} else {
			fits = size
		}
	}
	return calModel.ErrNotEnoughReserved.WithPublicContext("FitsMax", fits).WithPublicContext("Book", !groups).Err()
}

// requireReservedForTeamSize refuses a larger team size that the event's reservation cannot hold: the VPN of a
// team's lab group is sized by the maximum. A size that asks for no more than now is not checked.
func (u *EventUseCase) requireReservedForTeamSize(ctx context.Context, eventID uuid.UUID, maxTeamSize int32) error {
	if u.resourceGate == nil {
		return nil
	}
	e, err := u.events.GetByID(ctx, eventID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event for the resource check").Err()
	}
	planner, ok := u.infra.(resourcePlanner)
	if !e.InfrastructureAllowed || !ok {
		return nil
	}
	in, err := u.resourcePlanInputs(ctx, eventID)
	if err != nil {
		return err
	}
	perTeam := func(in planInputs) resourcesModel.Amount {
		var total resourcesModel.Amount
		for _, t := range in.tasks {
			total = total.Add(t.Reserved.Amount)
		}
		if sizes, known := planner.GroupSizes(in.placementNeed().Plan); known {
			total = total.Add(sizes.VPN).Add(sizes.Gateway)
		}
		return total
	}
	before := perTeam(in)
	in.maxUsers, in.allowedRelations = int(maxTeamSize), int(maxTeamSize)*in.activeLabs
	after := perTeam(in)
	if after.Within(before) {
		return nil
	}
	var device resourcesModel.Amount
	for _, t := range in.tasks {
		device = device.Max(t.deviceMax)
	}
	return u.resourceGate.HoldsForAllTeams(ctx, eventID, after, in.teams, device)
}

// taskDevice is the largest device of an attached task in the plan; zero when it is not in it.
func taskDevice(plan EventResourcePlan, eventExerciseID uuid.UUID) resourcesModel.Amount {
	for _, t := range plan.Tasks {
		if t.EventExerciseID == eventExerciseID {
			return t.deviceMax
		}
	}
	return resourcesModel.Amount{}
}
