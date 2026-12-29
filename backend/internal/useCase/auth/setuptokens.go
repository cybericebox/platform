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

// GenerateSetupToken issues a setup link token for userID living ttl (<= 0: the default). The token does NOT vouch for the
// address of the account: whoever holds it may finish the set-up, but the finish may not give the designated super-admin role
// (see CompleteRegistration). Callers outside the auth use case (the event invitations) use this one.
func (s *SetupTokenStore) GenerateSetupToken(ctx context.Context, userID uuid.UUID, ttl time.Duration) (string, error) {
	return s.generate(ctx, userID, ttl, false)
}

// GenerateProvenSetupToken is GenerateSetupToken for the flows of the auth use case that prove the address themselves: the link
// goes to the mailbox of the address (sign-up, continue-registration, platform invitation), or the provider has verified it
// (Google), or the operator issued it on purpose (the bootstrap link of a platform without mail). Only such a token may
// finish a set-up that gives the designated super-admin role.
func (s *SetupTokenStore) GenerateProvenSetupToken(ctx context.Context, userID uuid.UUID, ttl time.Duration) (string, error) {
	return s.generate(ctx, userID, ttl, true)
}

func (s *SetupTokenStore) generate(ctx context.Context, userID uuid.UUID, ttl time.Duration, proven bool) (string, error) {
	signed, id, expiresAt, err := s.signer.IssueSetupToken(userID, ttl)
	if err != nil {
		return "", model.ErrPlatform.WithError(err).WithMessage("Failed to generate setup token").Err()
	}
	if err = s.revoke(ctx, userID); err != nil {
		return "", err
	}
	data, err := json.Marshal(temporalCodeModel.TemporalSetupLinkCodeData{UserID: userID, AddressProven: proven})
	if err != nil {
		return "", model.ErrPlatform.WithError(err).WithMessage("Failed to marshal setup link data").Err()
	}
	if err = s.codes.Create(ctx, temporalCodeModel.NewCode(tools.NewUUIDv7(), hashTemporalCode(id), temporalCodeModel.SetupLinkCodeType, data, expiresAt)); err != nil {
		return "", model.ErrPlatform.WithError(err).WithMessage("Failed to store the setup link").Err()
	}
	return signed, nil
}

// Verify resolves a setup token to its user: the signature and expiry must hold AND the link must
// still be live (not replaced, not used).
func (s *SetupTokenStore) Verify(ctx context.Context, token string) (uuid.UUID, error) {
	userID, _, err := s.VerifyWithProof(ctx, token)
	return userID, err
}

// VerifyWithProof is Verify that also says whether the link vouches for the address (GenerateProvenSetupToken).
func (s *SetupTokenStore) VerifyWithProof(ctx context.Context, token string) (uuid.UUID, bool, error) {
	userID, id, err := s.signer.ParseSetupTokenID(token)
	if err != nil {
		return uuid.Nil, false, authModel.ErrInvalidToken.WithError(fmt.Errorf("setup token: %w", err)).Err()
	}
	code, err := s.codes.GetByCode(ctx, hashTemporalCode(id))
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return uuid.Nil, false, authModel.ErrInvalidToken.WithError(errors.New("setup token: link revoked, used or never issued")).Err()
		}
		return uuid.Nil, false, model.ErrPlatform.WithError(err).WithMessage("Failed to read the setup link").Err()
	}
	if code.Type != temporalCodeModel.SetupLinkCodeType || time.Now().After(code.ExpiresAt) {
		return uuid.Nil, false, authModel.ErrInvalidToken.WithError(errors.New("setup token: not a live setup link")).Err()
	}
	var data temporalCodeModel.TemporalSetupLinkCodeData
	// A row that cannot be read is not proven.
	proven := json.Unmarshal(code.Data, &data) == nil && data.AddressProven
	return userID, proven, nil
}

// IssuedFor says whom a link of ours was issued for, also when it is spent, replaced or past its time. It gives no
// right to anything: callers may only tell that the registration is finished, or mail a new link to the account.
func (s *SetupTokenStore) IssuedFor(token string) (uuid.UUID, bool) {
	userID, _, err := s.signer.ParseSignedSetupTokenID(token)
	return userID, err == nil
}

// Revoke kills every live setup link of the user (the setup is finished, or a new link replaces them).
func (s *SetupTokenStore) Revoke(ctx context.Context, userID uuid.UUID) error {
	return s.revoke(ctx, userID)
}

func (s *SetupTokenStore) revoke(ctx context.Context, userID uuid.UUID) error {
	if _, err := s.codes.DeleteForUser(ctx, temporalCodeModel.SetupLinkCodeType, userID); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to revoke the setup links").Err()
	}
	return nil
}
