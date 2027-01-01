// Package imageRegistryRepo is the repository of what the platform keeps about its image registry: the last results of
// checking its keys (one row, no key in it), platform_images.go: the record of each image pushed to the platform registry;
// blob_pushes.go: the state of the background image blob pushes; event_images.go: the read-side list of the images an
// event's exercises use. The registry itself is set by the environment of the server.
package imageRegistryRepo

import (
	"context"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	imageRegistryModel "github.com/cybericebox/platform/backend/internal/model/imageRegistry"
)

// Queries is the narrow slice of the sqlc Querier this repository needs.
type Queries interface {
	GetImageRegistryChecks(ctx context.Context) (postgres.ImageRegistryCheck, error)
	SaveImageRegistryChecks(ctx context.Context, arg postgres.SaveImageRegistryChecksParams) error
	DeleteImageRegistryChecks(ctx context.Context) (int64, error)

	GetEventByID(ctx context.Context, id uuid.UUID) (postgres.Event, error)

	UpsertPlatformImage(ctx context.Context, arg postgres.UpsertPlatformImageParams) error
	PlatformImageTagTakenByOtherDigest(ctx context.Context, arg postgres.PlatformImageTagTakenByOtherDigestParams) (bool, error)
	ListUnreferencedPlatformImages(ctx context.Context, before time.Time) ([]postgres.PlatformImage, error)
	DeletePlatformImage(ctx context.Context, arg postgres.DeletePlatformImageParams) (int64, error)
	IsDigestCollectable(ctx context.Context, arg postgres.IsDigestCollectableParams) (pgtype.Bool, error)
	DeleteStaleImageBlobPushes(ctx context.Context, updatedAt time.Time) (int64, error)
	UpsertImageBlobPush(ctx context.Context, arg postgres.UpsertImageBlobPushParams) error
	GetImageBlobPush(ctx context.Context, digest string) (postgres.ImageBlobPush, error)
	DeleteImageBlobPush(ctx context.Context, digest string) error

	ListEventExerciseImages(ctx context.Context, eventID uuid.UUID) ([]postgres.ListEventExerciseImagesRow, error)
	GetExerciseByID(ctx context.Context, id uuid.UUID) (postgres.Exercise, error)
}

type Repository struct {
	q Queries
}

func New(q Queries) *Repository {
	return &Repository{q: q}
}

// GetChecks loads the last results. Not found propagates the raw repo error for the caller to classify
// (repositoryTools.IsObjectNotFoundError).
func (r *Repository) GetChecks(ctx context.Context) (imageRegistryModel.Checks, error) {
	row, err := r.q.GetImageRegistryChecks(ctx)
	if err != nil {
		return imageRegistryModel.Checks{}, err
	}
	push, _ := imageRegistryModel.ParseCheck(row.PushCheck) // a corrupt value reads as never checked
	pull, _ := imageRegistryModel.ParseCheck(row.PullCheck)
	return imageRegistryModel.Checks{Registry: row.Registry, Push: push, Pull: pull}, nil
}

// SaveChecks writes the results whole (created or replaced).
func (r *Repository) SaveChecks(ctx context.Context, c imageRegistryModel.Checks) error {
	push, err := c.Push.Marshal()
	if err != nil {
		return err
	}
	pull, err := c.Pull.Marshal()
	if err != nil {
		return err
	}
	return r.q.SaveImageRegistryChecks(ctx, postgres.SaveImageRegistryChecksParams{Registry: c.Registry, PushCheck: push, PullCheck: pull})
}

// DeleteChecks drops the results (no registry is set any more) and says whether there were any.
func (r *Repository) DeleteChecks(ctx context.Context) (bool, error) {
	n, err := r.q.DeleteImageRegistryChecks(ctx)
	return n > 0, err
}
