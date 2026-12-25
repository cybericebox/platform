package exercise

import (
	"context"
	"errors"
	"fmt"
	"time"
	"unicode/utf8"

	"github.com/gofrs/uuid"

	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	mediaModel "github.com/cybericebox/platform/backend/internal/model/media"
)

// maxCopyNames bounds the search for a free name of a copy.
const maxCopyNames = 20

// DuplicateExercise copies a module for somebody who reads it in full and may create modules where it lives: a new
// closed module with a draft of its content (the working copy), without access lists, history or usage. The secret
// values and the sources travel only when the actor may change the original; otherwise the copy asks for them again, so copying never
// gives a reader of a module the use of its secrets.
func (u *ExerciseUseCase) DuplicateExercise(ctx context.Context, actor Actor, id uuid.UUID, name string) (ExerciseView, error) {
	u.observeModule(ctx, "DuplicateExercise", id)
	read, err := u.AuthorizeExercise(ctx, actor, id, ActionRead)
	if err != nil {
		return ExerciseView{}, err
	}
	if !read.Full || !read.Flags {
		return ExerciseView{}, exerciseModel.ErrExerciseForbidden.Err()
	}
	source, err := u.exercises.GetByID(ctx, id)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return ExerciseView{}, exerciseModel.ErrExerciseNotFound.Err()
		}
		return ExerciseView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get exercise").Err()
	}
	var owner *uuid.UUID
	if source.IsEventScoped() {
		if !source.OwnerEventID.Valid {
			return ExerciseView{}, exerciseModel.ErrExerciseForbidden.Err()
		}
		owner = &source.OwnerEventID.UUID
	}
	u.observeAt(ctx, "DuplicateDestination", owner)
	if err = u.requireCreateScope(ctx, actor, owner); err != nil {
		return ExerciseView{}, err
	}
	content, err := u.secretMergeSource(ctx, source)
	if err != nil {
		return ExerciseView{}, err
	}
	if content != nil {
		source = source.WithVersionMetadata(*content)
	}
	if name == "" {
		name = source.Name
	}

	created, err := u.createCopyCard(ctx, source, owner, name, actor.UserID)
	if err != nil {
		return ExerciseView{}, err
	}
	if content != nil {
		variants, sources := content.Variants, content.Sources
		if _, writeErr := u.AuthorizeExercise(ctx, actor, id, ActionWrite); writeErr != nil {
			variants, sources = maskSecrets(variants), nil
		}
		if err = u.insertCopyDraft(ctx, created, *content, variants, sources, actor.UserID); err != nil {
			if _, deleteErr := u.exercises.Delete(ctx, created.ID); deleteErr != nil {
				return ExerciseView{}, errors.Join(err, deleteErr)
			}
			return ExerciseView{}, err
		}
	}
	view, err := u.GetExercise(ctx, created.ID)
	if err != nil {
		return ExerciseView{}, err
	}
	return u.decorateView(ctx, actor, view)
}

// createCopyCard creates the closed card of a copy under the given name, numbered when the name is taken.
func (u *ExerciseUseCase) createCopyCard(ctx context.Context, source exerciseModel.Exercise, owner *uuid.UUID, name string, by uuid.UUID) (exerciseModel.Exercise, error) {
	var lastErr error
	for n := 1; n <= maxCopyNames; n++ {
		candidate := numberedName(name, n)
		var (
			card exerciseModel.Exercise
			err  error
		)
		if owner != nil {
			card, err = exerciseModel.NewEventExercise(candidate, source.Description, source.Tags, *owner, by, time.Now())
		} else {
			card, err = exerciseModel.NewExercise(candidate, source.Description, source.Tags, by, time.Now())
		}
		if err != nil {
			return exerciseModel.Exercise{}, err
		}
		created, err := u.exercises.Create(ctx, card)
		if err == nil {
			return created, nil
		}
		lastErr = classifyExerciseWriteError(err, "create")
		if _, taken := repositoryTools.UniqueViolationError(err, exerciseModel.ErrExerciseExists); !taken {
			break
		}
	}
	return exerciseModel.Exercise{}, lastErr
}

// numberedName is name, or «name n» from the second try on, kept within the length of a name.
func numberedName(name string, n int) string {
	suffix := ""
	if n > 1 {
		suffix = fmt.Sprintf(" %d", n)
	}
	for utf8.RuneCountInString(name)+len(suffix) > exerciseModel.NameMaxLen {
		_, size := utf8.DecodeLastRuneInString(name)
		name = name[:len(name)-size]
	}
	return name + suffix
}

// insertCopyDraft stores the content as the draft of the copy.
func (u *ExerciseUseCase) insertCopyDraft(ctx context.Context, copyOf exerciseModel.Exercise, content exerciseModel.ExerciseVersion, variants []exerciseModel.Variant, sources *exerciseModel.Sources, by uuid.UUID) error {
	version := exerciseModel.ExerciseVersion{
		ID: uuid.Must(uuid.NewV7()), ExerciseID: copyOf.ID, Status: exerciseModel.VersionStatusDraft,
		Name: copyOf.Name, Description: copyOf.Description, Tags: copyOf.Tags,
		AdminNote: content.AdminNote, Narrative: content.Narrative, Sources: sources, Variants: variants, CreatedAt: time.Now(),
		CreatedBy: uuid.NullUUID{UUID: by, Valid: by != uuid.Nil},
	}
	if _, err := u.exercises.InsertImportedVersion(ctx, version); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to copy exercise version").Err()
	}
	if err := u.exercises.SetImportedPointers(ctx, copyOf.ID, uuid.NullUUID{UUID: version.ID, Valid: true}, uuid.NullUUID{}); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to finalize exercise copy").Err()
	}
	return u.media.ReplaceReferences(ctx, mediaModel.RefTypeExerciseVersion, version.ID, version.FileIDs())
}
