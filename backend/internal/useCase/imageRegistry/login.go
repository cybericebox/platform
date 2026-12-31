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

// PasswordSource gives a temporary password of a registry host for a stored key (Amazon ECR).
type PasswordSource func(ctx context.Context, host, key string) (provider.Password, error)

// passwordReuse is how long a temporary password is given out after it was made. It lives 12 hours, and a lab keeps the
// one it was started with, so each lab gets most of that time.
const passwordReuse = time.Hour

// registryLogin is what a registry takes: the account with its token, or a temporary password made from the token.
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

// login turns a stored token into what the registry of the repository takes. Only Amazon needs a call for it. fresh asks
// for a new password whatever is kept: a check must prove the key as it is now.
func (u *ImageRegistryUseCase) login(ctx context.Context, p imageRegistryModel.Provider, repository, account, token string, fresh bool) (registryLogin, error) {
	if p != imageRegistryModel.ProviderAmazon {
		return registryLogin{account, token}, nil
	}
	host, _ := p.Address(repository)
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

// client is the OCI client of the settings' repository for a stored token (see login).
func (u *ImageRegistryUseCase) client(ctx context.Context, s imageRegistryModel.Settings, token string, fresh bool) (*ociregistry.Client, registryLogin, error) {
	l, err := u.login(ctx, s.Provider, s.Repository, s.Account, token, fresh)
	if err != nil {
		return nil, l, err
	}
	return u.newClient(s.Provider, s.Repository, l.username, l.password), l, nil
}

// pingWith proves a stored token: it signs in anew and runs one call of the client.
func (u *ImageRegistryUseCase) pingWith(s imageRegistryModel.Settings, token string, call func(*ociregistry.Client, context.Context) error) func(context.Context) error {
	return func(ctx context.Context) error {
		c, _, err := u.client(ctx, s, token, true)
		if err != nil {
			return err
		}
		return call(c, ctx)
	}
}
