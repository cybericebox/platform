// Package brainConnectionRepo persists the platform's client connection to cyber-brain: the issued certificate in
// plain, its private key as ciphertext.
package brainConnectionRepo

import (
	"context"
	"time"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	assistantModel "github.com/cybericebox/platform/backend/internal/model/assistant"
)

type Queries interface {
	GetBrainConnection(context.Context) (postgres.BrainConnection, error)
	CreateBrainConnection(context.Context, postgres.CreateBrainConnectionParams) (int64, error)
	ReplaceBrainConnection(context.Context, postgres.ReplaceBrainConnectionParams) error
	SetBrainConnectionCertificate(context.Context, postgres.SetBrainConnectionCertificateParams) (int64, error)
	SetBrainConnectionSpeaksV2(context.Context, postgres.SetBrainConnectionSpeaksV2Params) error
}

type Repository struct{ q Queries }

func New(q Queries) *Repository { return &Repository{q: q} }

// Current reads the stored connection; found is false when nothing was ever stored. A connection with an empty
// endpoint is the mark of a disconnect.
func (r *Repository) Current(ctx context.Context) (c assistantModel.Connection, found bool, err error) {
	row, err := r.q.GetBrainConnection(ctx)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return assistantModel.Connection{}, false, nil
		}
		return assistantModel.Connection{}, false, err
	}
	return assistantModel.Connection{
		Endpoint: row.Endpoint, GRPCEndpoint: row.GrpcEndpoint, Tenant: row.Tenant, CertPEM: row.ClientCertPem, KeyCiphertext: row.ClientKeyCiphertext,
		CAPEM: row.CaPem, CertNotAfter: row.CertNotAfter, CreatedAt: row.CreatedAt, UpdatedAt: row.UpdatedAt, SpeaksV2: row.SpeaksV2,
	}, true, nil
}

// Create stores a freshly enrolled connection. It reports false when another replica stored one for the endpoint first.
func (r *Repository) Create(ctx context.Context, c assistantModel.Connection) (bool, error) {
	n, err := r.q.CreateBrainConnection(ctx, postgres.CreateBrainConnectionParams{
		Endpoint: c.Endpoint, GrpcEndpoint: c.GRPCEndpoint, Tenant: c.Tenant, ClientCertPem: c.CertPEM, ClientKeyCiphertext: c.KeyCiphertext, CaPem: c.CAPEM,
		CertNotAfter: c.CertNotAfter, CreatedAt: c.CreatedAt, UpdatedAt: c.UpdatedAt, SpeaksV2: c.SpeaksV2,
	})
	return n > 0, err
}

// Replace makes c the only stored connection: every other one, with its key and certificate, is deleted.
func (r *Repository) Replace(ctx context.Context, c assistantModel.Connection) error {
	return r.q.ReplaceBrainConnection(ctx, postgres.ReplaceBrainConnectionParams{
		Endpoint: c.Endpoint, GrpcEndpoint: c.GRPCEndpoint, Tenant: c.Tenant, ClientCertPem: c.CertPEM, ClientKeyCiphertext: c.KeyCiphertext, CaPem: c.CAPEM,
		CertNotAfter: c.CertNotAfter, CreatedAt: c.CreatedAt, UpdatedAt: c.UpdatedAt, SpeaksV2: c.SpeaksV2,
	})
}

// MarkSpeaksV2 records that the brain of the connection c serves the protocol v2.
func (r *Repository) MarkSpeaksV2(ctx context.Context, c assistantModel.Connection) error {
	return r.q.SetBrainConnectionSpeaksV2(ctx, postgres.SetBrainConnectionSpeaksV2Params{Endpoint: c.Endpoint, CreatedAt: c.CreatedAt})
}

// SetCertificate stores a renewed certificate of the connection c with its new key. It reports false when that
// enrollment is not stored any more.
func (r *Repository) SetCertificate(ctx context.Context, c assistantModel.Connection, certPEM, keyCiphertext, caPEM string, notAfter, at time.Time) (bool, error) {
	n, err := r.q.SetBrainConnectionCertificate(ctx, postgres.SetBrainConnectionCertificateParams{
		ClientCertPem: certPEM, ClientKeyCiphertext: keyCiphertext, CaPem: caPEM, CertNotAfter: notAfter, UpdatedAt: at,
		Endpoint: c.Endpoint, Tenant: c.Tenant, CreatedAt: c.CreatedAt,
	})
	return n > 0, err
}
