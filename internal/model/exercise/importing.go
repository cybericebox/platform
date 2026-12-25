package exerciseModel

import (
	"iter"
	"strings"
	"time"

	"github.com/gofrs/uuid"
)

// What an import does to a version it has read, beyond reading the document: the one version it brings, the checks no
// draft escapes and the ids its content gets.

// WorkingImportVersion is the source working copy: the draft, else the published version, else the first one (-1: there
// is none). An import (new or update) brings only this snapshot. A history-only export is already ordered newest first;
// do not reorder a manually authored archive.
func WorkingImportVersion(versions []ExerciseVersion) int {
	for _, status := range []VersionStatus{VersionStatusDraft, VersionStatusPublished} {
		for i := range versions {
			if versions[i].Status == status {
				return i
			}
		}
	}
	if len(versions) > 0 {
		return 0
	}
	return -1
}

// ImportContentFailures is what an import refuses the content of a version for: the lists of its linked variants, the
// device names and the console lines.
func (v ExerciseVersion) ImportContentFailures() iter.Seq[error] {
	return every(func(f *failures) {
		v.linkedAnswerFailures(f)
		deviceNameFailures(f, v.Variants)
		consoleLinesFailures(f, v.Variants)
	})
}

// MetadataFailures is what an import refuses the authored name, description and tags of a version for, one per field.
func (v ExerciseVersion) MetadataFailures() iter.Seq[error] {
	const fine = "name" // a name no rule refuses, so that each other field is judged on its own
	return every(func(f *failures) {
		f.add((&Exercise{}).UpdateIdentity(v.Name, "", nil, uuid.Nil, time.Time{}))
		f.add((&Exercise{}).UpdateIdentity(fine, v.Description, nil, uuid.Nil, time.Time{}))
		f.add((&Exercise{}).UpdateIdentity(fine, "", v.Tags, uuid.Nil, time.Time{}))
	})
}

// NormalizeMetadata checks the authored name, description and tags of a version and brings them to their stored form.
func (v *ExerciseVersion) NormalizeMetadata() error {
	metadata := Exercise{}
	if err := metadata.UpdateIdentity(v.Name, v.Description, v.Tags, uuid.Nil, time.Time{}); err != nil {
		return err
	}
	v.Name, v.Description, v.Tags = metadata.Name, metadata.Description, metadata.Tags
	return nil
}

// inheritTaskKeys gives a task without a key the key of the first variant's task at the same position.
func inheritTaskKeys(tasks, first []Task) {
	for ti := range min(len(tasks), len(first)) {
		if tasks[ti].Key == "" {
			tasks[ti].Key = first[ti].Key
		}
	}
}

// assignItemIDs gives every option and matching item without one a random id: not a time-ordered one, which would tell
// the order the author listed them in.
func assignItemIDs(answer *AnswerCheck) {
	give := func(id *uuid.UUID) {
		// A client's own id of another version (a time-ordered one above all) is replaced too.
		if *id == uuid.Nil || id.Version() != uuid.V4 {
			*id = uuid.Must(uuid.NewV4())
		}
	}
	for i := range answer.Options {
		give(&answer.Options[i].ID)
	}
	for i := range answer.Pairs {
		give(&answer.Pairs[i].LeftID)
		give(&answer.Pairs[i].RightID)
	}
	for i := range answer.Distractors {
		give(&answer.Distractors[i].ID)
	}
}

// NormalizeContentIDs gives every variant, task, hint, item, placeholder and device without an id one, the variants
// sharing those of the first where they match by position.
func NormalizeContentIDs(variants []Variant) {
	for vi := range variants {
		if variants[vi].ID == uuid.Nil {
			variants[vi].ID = uuid.Must(uuid.NewV7())
		}
		for ti := range variants[vi].Tasks {
			if vi == 0 && variants[vi].Tasks[ti].ID == uuid.Nil {
				variants[vi].Tasks[ti].ID = uuid.Must(uuid.NewV7())
			}
			if vi > 0 && variants[vi].Tasks[ti].ID == uuid.Nil && ti < len(variants[0].Tasks) {
				variants[vi].Tasks[ti].ID = variants[0].Tasks[ti].ID
			}
			for hi := range variants[vi].Tasks[ti].Hints {
				hint := &variants[vi].Tasks[ti].Hints[hi]
				if hint.ID != uuid.Nil {
					continue
				}
				if vi > 0 && ti < len(variants[0].Tasks) && hi < len(variants[0].Tasks[ti].Hints) {
					hint.ID = variants[0].Tasks[ti].Hints[hi].ID
				} else {
					hint.ID = uuid.Must(uuid.NewV7())
				}
			}
			if answer := variants[vi].Tasks[ti].Check.Answer; answer != nil {
				assignItemIDs(answer)
			}
			for pi := range variants[vi].Tasks[ti].Placeholders {
				placeholder := &variants[vi].Tasks[ti].Placeholders[pi]
				if placeholder.Key == "" {
					placeholder.Key = "ph_" + strings.ReplaceAll(uuid.Must(uuid.NewV7()).String(), "-", "")
				}
			}
		}
		for di := range variants[vi].Topology.Devices {
			if variants[vi].Topology.Devices[di].ID == uuid.Nil {
				variants[vi].Topology.Devices[di].ID = uuid.Must(uuid.NewV7())
			}
		}
		// Task keys: a task without one takes the key of the task at its position in the first variant, else a
		// stable generated one, so {{task.<key>}} and requires mean the same task in every variant.
		if vi > 0 {
			inheritTaskKeys(variants[vi].Tasks, variants[0].Tasks)
		}
		variants[vi].NormalizeTaskKeys()
	}
}
