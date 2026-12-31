package exercise

import (
	"bytes"
	"context"
	"encoding/json"
	"slices"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/model"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

// VersionChanges is what a reviewer reads before accepting: what differs between the version "all events" has (nil: it
// has none) and the offered one. It names parts, never their values.
type VersionChanges struct {
	Base     *VersionRef
	Proposed VersionRef
	// Card: name, description, tags, story, files, variants.
	Card  []string
	Tasks []PartChange
	Stand StandChanges
}

type VersionRef struct {
	VersionID uuid.UUID
	Version   int
}

// PartChange is a task or a device that was added, removed or changed; Fields says which parts of a task changed:
// name, text, difficulty, answer, hints, files.
type PartChange struct {
	Name   string
	Change string // added | removed | changed
	Fields []string
}

type StandChanges struct {
	Changed bool
	Devices []PartChange
}

const (
	changeAdded   = "added"
	changeRemoved = "removed"
	changeChanged = "changed"
)

// ProposalChanges compares the offered version with what "all events" had. For the author and who decides.
func (u *ExerciseUseCase) ProposalChanges(ctx context.Context, actor Actor, proposalID uuid.UUID) (VersionChanges, error) {
	proposal, err := u.exercises.GetProposal(ctx, proposalID)
	if err != nil {
		return VersionChanges{}, exerciseModel.ErrExerciseProposalNotFound.WithError(err).Err()
	}
	if _, _, _, err = u.sharingAccess(ctx, actor, proposal.ExerciseID); err != nil {
		return VersionChanges{}, err
	}
	view, err := u.proposalByID(ctx, proposalID)
	if err != nil {
		return VersionChanges{}, err
	}
	if !proposal.VersionID.Valid {
		return VersionChanges{}, exerciseModel.ErrExerciseVersionNotFound.Err()
	}
	proposed, err := u.exercises.GetVersion(ctx, proposal.VersionID.UUID)
	if err != nil {
		return VersionChanges{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get the offered version").Err()
	}
	var base *exerciseModel.ExerciseVersion
	out := VersionChanges{Proposed: VersionRef{VersionID: proposed.ID, Version: view.Version}}
	if proposal.BaseVersionID.Valid {
		had, readErr := u.exercises.GetVersion(ctx, proposal.BaseVersionID.UUID)
		if readErr != nil {
			return VersionChanges{}, model.ErrPlatform.WithError(readErr).WithMessage("Failed to get the accepted version").Err()
		}
		number, numberErr := u.exercises.VersionNumber(ctx, had.ID)
		if numberErr != nil {
			return VersionChanges{}, model.ErrPlatform.WithError(numberErr).WithMessage("Failed to number the accepted version").Err()
		}
		base, out.Base = &had, &VersionRef{VersionID: had.ID, Version: number}
	}
	compareVersions(base, proposed, &out)
	return out, nil
}

// compareVersions fills the lists. Without a base everything of the version is added.
func compareVersions(base *exerciseModel.ExerciseVersion, proposed exerciseModel.ExerciseVersion, out *VersionChanges) {
	out.Card, out.Tasks, out.Stand.Devices = []string{}, []PartChange{}, []PartChange{}
	var before exerciseModel.ExerciseVersion
	if base != nil {
		before = *base
		if before.Name != proposed.Name {
			out.Card = append(out.Card, "name")
		}
		if before.Description != proposed.Description {
			out.Card = append(out.Card, "description")
		}
		if !slices.Equal(before.Tags, proposed.Tags) {
			out.Card = append(out.Card, "tags")
		}
		if !sameJSON(before.Narrative.Story, proposed.Narrative.Story) {
			out.Card = append(out.Card, "story")
		}
		if !sameJSON(before.Narrative.Files, proposed.Narrative.Files) || !sameJSON(before.Narrative.CoverFileID, proposed.Narrative.CoverFileID) {
			out.Card = append(out.Card, "files")
		}
		if len(before.Variants) != len(proposed.Variants) {
			out.Card = append(out.Card, "variants")
		}
	}
	compareTasks(before.Variants, proposed.Variants, out)
	compareStand(before.Variants, proposed.Variants, out)
}

// compareTasks pairs the tasks by id over every variant: a task changed when it changed in any of them.
func compareTasks(before, after []exerciseModel.Variant, out *VersionChanges) {
	index := func(variants []exerciseModel.Variant) (map[uuid.UUID][]exerciseModel.Task, []uuid.UUID) {
		byID, order := map[uuid.UUID][]exerciseModel.Task{}, []uuid.UUID{}
		for _, v := range variants {
			for _, task := range v.Tasks {
				if _, seen := byID[task.ID]; !seen {
					order = append(order, task.ID)
				}
				byID[task.ID] = append(byID[task.ID], task)
			}
		}
		return byID, order
	}
	old, oldOrder := index(before)
	current, order := index(after)
	for _, id := range order {
		had, ok := old[id]
		if !ok {
			out.Tasks = append(out.Tasks, PartChange{Name: current[id][0].Name, Change: changeAdded, Fields: []string{}})
			continue
		}
		if fields := taskFields(had, current[id]); len(fields) > 0 {
			out.Tasks = append(out.Tasks, PartChange{Name: current[id][0].Name, Change: changeChanged, Fields: fields})
		}
	}
	for _, id := range oldOrder {
		if _, ok := current[id]; !ok {
			out.Tasks = append(out.Tasks, PartChange{Name: old[id][0].Name, Change: changeRemoved, Fields: []string{}})
		}
	}
}

func taskFields(before, after []exerciseModel.Task) []string {
	part := func(tasks []exerciseModel.Task, pick func(exerciseModel.Task) any) any {
		out := make([]any, len(tasks))
		for i, task := range tasks {
			out[i] = pick(task)
		}
		return out
	}
	fields := []string{}
	for _, field := range []struct {
		name string
		pick func(exerciseModel.Task) any
	}{
		{"name", func(t exerciseModel.Task) any { return t.Name }},
		{"text", func(t exerciseModel.Task) any { return []any{t.Description, t.Content, t.Placeholders} }},
		{"difficulty", func(t exerciseModel.Task) any { return t.Difficulty }},
		{"answer", func(t exerciseModel.Task) any { return t.Check }},
		{"hints", func(t exerciseModel.Task) any { return t.Hints }},
		{"files", func(t exerciseModel.Task) any { return t.Attachments }},
	} {
		if !sameJSON(part(before, field.pick), part(after, field.pick)) {
			fields = append(fields, field.name)
		}
	}
	return fields
}

// compareStand pairs the devices by id over every variant; a change of the cables alone also changes the stand.
func compareStand(before, after []exerciseModel.Variant, out *VersionChanges) {
	index := func(variants []exerciseModel.Variant) (map[uuid.UUID][]exerciseModel.Device, []uuid.UUID, []any) {
		byID, order, cables := map[uuid.UUID][]exerciseModel.Device{}, []uuid.UUID{}, []any{}
		for _, v := range variants {
			cables = append(cables, []any{v.Topology.Connections, v.ImageOverrides})
			for _, d := range v.Topology.Devices {
				if _, seen := byID[d.ID]; !seen {
					order = append(order, d.ID)
				}
				byID[d.ID] = append(byID[d.ID], d)
			}
		}
		return byID, order, cables
	}
	old, oldOrder, oldCables := index(before)
	current, order, cables := index(after)
	for _, id := range order {
		had, ok := old[id]
		switch {
		case !ok:
			out.Stand.Devices = append(out.Stand.Devices, PartChange{Name: current[id][0].Name, Change: changeAdded, Fields: []string{}})
		case !sameJSON(had, current[id]):
			out.Stand.Devices = append(out.Stand.Devices, PartChange{Name: current[id][0].Name, Change: changeChanged, Fields: []string{}})
		}
	}
	for _, id := range oldOrder {
		if _, ok := current[id]; !ok {
			out.Stand.Devices = append(out.Stand.Devices, PartChange{Name: old[id][0].Name, Change: changeRemoved, Fields: []string{}})
		}
	}
	out.Stand.Changed = len(out.Stand.Devices) > 0 || !sameJSON(oldCables, cables)
}

func sameJSON(a, b any) bool {
	left, errLeft := json.Marshal(a)
	right, errRight := json.Marshal(b)
	return errLeft == nil && errRight == nil && bytes.Equal(left, right)
}
