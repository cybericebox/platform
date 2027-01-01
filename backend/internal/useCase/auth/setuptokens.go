package auth

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/temporalCodeRepo"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
	temporalCodeModel "github.com/cybericebox/platform/backend/internal/model/temporalCode"
	"github.com/cybericebox/platform/backend/pkg/tools"
)

// ISetupTokenSigner is the part of the token client the setup-link store needs.
type ISetupTokenSigner interface {
	IssueSetupToken(userID uuid.UUID, ttl time.Duration) (signed, id string, expiresAt time.Time, err error)
	ParseSetupTokenID(tokenStr string) (uuid.UUID, string, error)
	ParseSignedSetupTokenID(tokenStr string) (uuid.UUID, string, error)
}

// SetupTokenStore makes setup links (sign-up, Google registration, invitations) single-use and
// revocable without a table of their own: the signed token carries an id, and the hash of that id
// is kept as a temporal code of its own type. A link works only while its row exists; issuing a
// link for a user deletes the user's earlier ones (a re-invite revokes the old link), and
// finishing the setup deletes the row.
type SetupTokenStore struct {
	signer ISetupTokenSigner
	codes  *temporalCodeRepo.Repository
}

func NewSetupTokenStore(codes temporalCodeRepo.Queries, signer ISetupTokenSigner) *SetupTokenStore {
	return &SetupTokenStore{signer: signer, codes: temporalCodeRepo.New(codes)}
}

// setupLink is a live setup link: whom it was issued to, its stored code, and whether it is the link of the first
// administrator, the only kind that gives full access.
type setupLink struct {
	UserID, CodeID uuid.UUID
	FirstAdmin     bool
}

// GenerateSetupToken issues a setup link token for userID living ttl (<= 0: the default). It replaces the user's earlier
// ones, but never the link of the first administrator: whoever signs up with that address cannot end it.
func (s *SetupTokenStore) GenerateSetupToken(ctx context.Context, userID uuid.UUID, ttl time.Duration) (string, error) {
	if err := s.revoke(ctx, temporalCodeModel.SetupLinkCodeType, userID); err != nil {
		return "", err
	}
	return s.generate(ctx, userID, ttl, temporalCodeModel.SetupLinkCodeType)
}

// generateFirstAdminToken issues the token of the operator command (IssueFirstAdminLink). It replaces every earlier one
// and the ordinary links of the user.
func (s *SetupTokenStore) generateFirstAdminToken(ctx context.Context, userID uuid.UUID, ttl time.Duration) (string, error) {
	if _, err := s.codes.DeleteOfType(ctx, temporalCodeModel.FirstAdminLinkCodeType); err != nil {
		return "", model.ErrPlatform.WithError(err).WithMessage("Failed to revoke the setup links").Err()
	}
	if err := s.revoke(ctx, temporalCodeModel.SetupLinkCodeType, userID); err != nil {
		return "", err
	}
	return s.generate(ctx, userID, ttl, temporalCodeModel.FirstAdminLinkCodeType)
}

func (s *SetupTokenStore) generate(ctx context.Context, userID uuid.UUID, ttl time.Duration, codeType int32) (string, error) {
	signed, id, expiresAt, err := s.signer.IssueSetupToken(userID, ttl)
	if err != nil {
		return "", model.ErrPlatform.WithError(err).WithMessage("Failed to generate setup token").Err()
	}
	data, err := json.Marshal(temporalCodeModel.TemporalSetupLinkCodeData{UserID: userID})
	if err != nil {
		return "", model.ErrPlatform.WithError(err).WithMessage("Failed to marshal setup link data").Err()
	}
	if err = s.codes.Create(ctx, temporalCodeModel.NewCode(tools.NewUUIDv7(), hashTemporalCode(id), codeType, data, expiresAt)); err != nil {
		return "", model.ErrPlatform.WithError(err).WithMessage("Failed to store the setup link").Err()
	}
	return signed, nil
}

// Verify resolves a setup token to its link: the signature and expiry must hold AND the link must
// still be live (not replaced, not used).
func (s *SetupTokenStore) Verify(ctx context.Context, token string) (setupLink, error) {
	userID, id, err := s.signer.ParseSetupTokenID(token)
	if err != nil {
		return setupLink{}, authModel.ErrInvalidToken.WithError(fmt.Errorf("setup token: %w", err)).Err()
	}
	code, err := s.codes.GetByCode(ctx, hashTemporalCode(id))
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return setupLink{}, authModel.ErrInvalidToken.WithError(errors.New("setup token: link revoked, used or never issued")).Err()
		}
		return setupLink{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read the setup link").Err()
	}
	firstAdmin := code.Type == temporalCodeModel.FirstAdminLinkCodeType
	if (code.Type != temporalCodeModel.SetupLinkCodeType && !firstAdmin) || time.Now().After(code.ExpiresAt) {
		return setupLink{}, authModel.ErrInvalidToken.WithError(errors.New("setup token: not a live setup link")).Err()
	}
	return setupLink{UserID: userID, CodeID: code.ID, FirstAdmin: firstAdmin}, nil
}

// IssuedFor says whom a link of ours was issued for, also when it is spent, replaced or past its time. It gives no
// right to anything: callers may only tell that the registration is finished, or mail a new link to the account.
func (s *SetupTokenStore) IssuedFor(token string) (uuid.UUID, bool) {
	userID, _, err := s.signer.ParseSignedSetupTokenID(token)
	return userID, err == nil
}

// Revoke kills every live setup link of the user, of either kind (the setup is finished).
func (s *SetupTokenStore) Revoke(ctx context.Context, userID uuid.UUID) error {
	if err := s.revoke(ctx, temporalCodeModel.FirstAdminLinkCodeType, userID); err != nil {
		return err
	}
	return s.revoke(ctx, temporalCodeModel.SetupLinkCodeType, userID)
}

func (s *SetupTokenStore) revoke(ctx context.Context, codeType int32, userID uuid.UUID) error {
	if _, err := s.codes.DeleteForUser(ctx, codeType, userID); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to revoke the setup links").Err()
	}
	return nil
}
