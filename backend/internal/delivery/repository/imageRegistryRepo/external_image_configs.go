package imageRegistryRepo

import (
	"context"
	"encoding/json"
	"time"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

// ExternalImageConfig is the stored start configuration of an external image reference.
type ExternalImageConfig struct {
	Digest     string
	Service    exerciseModel.ImageService
	ResolvedAt time.Time
}

// ExternalImageConfigs keeps the start configuration of images by reference to an external registry, by normalized
// reference.
type ExternalImageConfigs struct{ db postgres.DBTX }

func NewExternalImageConfigs(db postgres.DBTX) *ExternalImageConfigs {
	return &ExternalImageConfigs{db: db}
}

// Save stores the configuration read for a reference; reading it again replaces it.
func (r *ExternalImageConfigs) Save(ctx context.Context, reference, digest string, service exerciseModel.ImageService, now time.Time) error {
	encoded, err := json.Marshal(service)
	if err != nil {
		return err
	}
	_, err = r.db.Exec(ctx, `INSERT INTO external_image_configs (reference, digest, service, resolved_at) VALUES ($1, $2, $3, $4)
ON CONFLICT (reference) DO UPDATE SET digest = EXCLUDED.digest, service = EXCLUDED.service, resolved_at = EXCLUDED.resolved_at`,
		reference, digest, encoded, now)
	return err
}

// Get reads the configurations of the references. A reference without one is not in the answer.
func (r *ExternalImageConfigs) Get(ctx context.Context, references []string) (map[string]ExternalImageConfig, error) {
	out := map[string]ExternalImageConfig{}
	if len(references) == 0 {
		return out, nil
	}
	rows, err := r.db.Query(ctx, `SELECT reference, digest, service, resolved_at FROM external_image_configs WHERE reference = ANY($1)`, references)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var reference string
		var entry ExternalImageConfig
		var raw []byte
		if err = rows.Scan(&reference, &entry.Digest, &raw, &entry.ResolvedAt); err != nil {
			return nil, err
		}
		if json.Unmarshal(raw, &entry.Service) != nil {
			continue // an unreadable row reads as "not known"
		}
		out[reference] = entry
	}
	return out, rows.Err()
}
