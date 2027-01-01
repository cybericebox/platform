package imageRegistryUseCase

import (
	"context"
	"crypto/sha256"
	"sync"
	"time"

	imageRegistryModel "github.com/cybericebox/platform/backend/internal/model/imageRegistry"
	"github.com/cybericebox/platform/backend/pkg/ociregistry"
	"github.com/cybericebox/platform/backend/pkg/ociregistry/provider"
)

// PasswordSource gives a temporary password of a registry host for a key (Amazon ECR).
type PasswordSource func(ctx context.Context, host, key string) (provider.Password, error)

// passwordReuse is how long a temporary password is given out after it was made. It lives 12 hours, and a lab keeps the
// one it was started with, so each lab gets most of that time.
const passwordReuse = time.Hour

// registryLogin is what a registry takes: the account with its key, or a temporary password made from the key.
type registryLogin struct{ username, password string }

// passwordCache holds the temporary passwords, in memory only, by a hash of the host and the key.
type passwordCache struct {
	mu    sync.Mutex
	items map[[sha256.Size]byte]cachedPassword
}

type cachedPassword struct {
	registryLogin
	until time.Time
}

// login turns a key into what the registry of the repository takes. Only Amazon needs a call for it. fresh asks
// for a new password whatever is kept: a check must prove the key as it is now.
func (u *ImageRegistryUseCase) login(ctx context.Context, key imageRegistryModel.Key, fresh bool) (registryLogin, error) {
	if key.Malformed() {
		return registryLogin{}, errMalformedKey
	}
	s, token := u.settings, key.Reveal()
	if s.Provider != imageRegistryModel.ProviderAmazon {
		return registryLogin{s.Account, token}, nil
	}
	host, _ := s.Provider.Address(s.Repository)
	id := sha256.Sum256([]byte(host + "\n" + token))
	now := u.now()
	c := &u.passwords
	c.mu.Lock()
	kept, ok := c.items[id]
	c.mu.Unlock()
	if ok && !fresh && now.Before(kept.until) {
		return kept.registryLogin, nil
	}
	made, err := u.password(ctx, host, token)
	if err != nil {
		return registryLogin{}, err
	}
	kept = cachedPassword{registryLogin{made.Username, made.Password}, now.Add(passwordReuse)}
	if made.ExpiresAt.Before(kept.until) {
		kept.until = made.ExpiresAt
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.items == nil {
		c.items = map[[sha256.Size]byte]cachedPassword{}
	}
	for old, item := range c.items {
		if !now.Before(item.until) {
			delete(c.items, old)
		}
	}
	c.items[id] = kept
	return kept.registryLogin, nil
}

// client is the OCI client of the platform repository for a key (see login).
func (u *ImageRegistryUseCase) client(ctx context.Context, key imageRegistryModel.Key, fresh bool) (*ociregistry.Client, registryLogin, error) {
	l, err := u.login(ctx, key, fresh)
	if err != nil {
		return nil, l, err
	}
	return u.newClient(u.settings.Provider, u.settings.Repository, l.username, l.password), l, nil
}
