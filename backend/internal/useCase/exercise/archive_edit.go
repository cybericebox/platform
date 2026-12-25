package exercise

import (
	"context"
	"errors"
	"io"

	"github.com/gofrs/uuid"

	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

// EditBase is what an edit started from: the version the editor was given and the revision of the task's working copy then
// ("" when it had none). It travels in the document, so the save of the edit can tell whether the working copy has moved on.
type EditBase struct {
	VersionID     uuid.UUID
	DraftRevision string
	// PublishedVersionID is the task's published version then (uuid.Nil: none). An edit with no working copy is applied only while
	// it is still the published one.
	PublishedVersionID uuid.UUID
}

// EditTarget is the task an archive is the edit of (ExerciseID uuid.Nil: no edit, a new task) and what the edit started from.
type EditTarget struct {
	ExerciseID uuid.UUID
	Base       EditBase
}

// InspectedArchive is what the save of an archive the brain made needs to know of it.
type InspectedArchive struct {
	// HasImages: the archive holds device image files, so its import runs in the background.
	HasImages bool
	// CarriesSecretValue: it holds the value of a secret variable (an empty secret is only declared). A task made by the
	// brain never does: the brain sets no secret value.
	CarriesSecretValue bool
	// SourceExerciseID is the task the document names (uuid.Nil: none), EditBase what an edit of it started from.
	SourceExerciseID uuid.UUID
	EditBase         EditBase
}

// InspectArchive reads the one task of an archive the brain made, where it lies. Unlike ParseExerciseArchive it accepts
// device image files: they are only named, their bytes are not read. A broken archive is an error.
func (u *ExerciseUseCase) InspectArchive(r io.ReaderAt, size int64, lim exerciseModel.ArchiveLimits) (InspectedArchive, error) {
	entries, protected, err := openZipAt(r, size, "", lim)
	if err != nil {
		return InspectedArchive{}, err
	}
	read, err := readArchiveEntries(entries, protected, lim)
	if err != nil {
		return InspectedArchive{}, err
	}
	tasks, err := parseArchiveRead(read)
	if err != nil {
		return InspectedArchive{}, err
	}
	if len(tasks) != 1 {
		return InspectedArchive{}, archiveInvalid("the archive must hold exactly one task")
	}
	return InspectedArchive{
		HasImages:          len(read.images) > 0,
		CarriesSecretValue: firstSecretValue(tasks[0].Versions) != "",
		SourceExerciseID:   tasks[0].SourceExerciseID,
		EditBase:           tasks[0].EditBase,
	}, nil
}

// EditedArchiveTarget says which task an archive is the edited version of: the task its document names (it came from an
// ExportTaskVersionForEdit), when the caller may edit that task and it is not archived. uuid.Nil is no edit: an archive that
// names no task is a new task. The edit export of a task (the document has its "edit" base) is refused when the caller may no
// longer edit the task or see its flags (ErrExerciseForbidden), when it is gone (ErrExerciseNotFound) or archived
// (ErrExerciseArchived): such an edit is never saved as a new task. Any other archive that names a task the caller may not edit,
// or that is gone, is a new task. It writes nothing.
func (u *ExerciseUseCase) EditedArchiveTarget(ctx context.Context, actor Actor, parsed InspectedArchive) (EditTarget, error) {
	var err error
	if parsed.SourceExerciseID == uuid.Nil {
		return EditTarget{}, nil
	}
	if parsed.EditBase.VersionID != uuid.Nil {
		access, accessErr := u.AuthorizeExercise(ctx, actor, parsed.SourceExerciseID, ActionWrite)
		if accessErr != nil {
			return EditTarget{}, accessErr
		}
		if !access.Full || !access.Flags {
			return EditTarget{}, exerciseModel.ErrExerciseForbidden.Err()
		}
		if _, _, err = u.previewTarget(ctx, actor, parsed.SourceExerciseID); err != nil {
			return EditTarget{}, err
		}
		return EditTarget{ExerciseID: parsed.SourceExerciseID, Base: parsed.EditBase}, nil
	}
	if _, _, err = u.previewTarget(ctx, actor, parsed.SourceExerciseID); err != nil {
		if errors.Is(err, exerciseModel.ErrExerciseForbidden.Err()) || errors.Is(err, exerciseModel.ErrExerciseNotFound.Err()) || errors.Is(err, exerciseModel.ErrExerciseArchived.Err()) {
			return EditTarget{}, nil
		}
		return EditTarget{}, err
	}
	return EditTarget{ExerciseID: parsed.SourceExerciseID, Base: parsed.EditBase}, nil
}
