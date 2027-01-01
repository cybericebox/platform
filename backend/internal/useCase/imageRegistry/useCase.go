// Package imageRegistryUseCase works with the platform image registry. The registry (provider, repository, the write and
// the read key) is set by the environment of the server and never changes while it runs; the platform panel only shows
// it, never a key. The package also hands the other use cases (image upload, deploy) a ready registry client. The backend
// starts and works without a registry.
package imageRegistryUseCase

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/imageRegistryRepo"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	imageRegistryModel "github.com/cybericebox/platform/backend/internal/model/imageRegistry"
	"github.com/cybericebox/platform/backend/pkg/ociregistry"
	"github.com/cybericebox/platform/backend/pkg/ociregistry/provider"
)

// errMalformedKey stands in for the registry's refusal: a key that is not in the form of its provider is never sent.
var errMalformedKey = fmt.Errorf("the key is not in the form of its provider: %w", ociregistry.ErrUnauthorized)

type (
	// ClientFactory builds the OCI client for one repository of a provider's registry.
	ClientFactory func(p imageRegistryModel.Provider, repository, username, password string) *ociregistry.Client
	// ExternalClientFactory builds the OCI client for a registry host taken from an image reference (public
	// and organizer images). The default dials through ociregistry.GuardedTransport.
	ExternalClientFactory func(host, repository, username, password string) *ociregistry.Client
	// AdapterFactory returns the provider API adapter (tag deletion); nil for an unknown provider.
	AdapterFactory func(p imageRegistryModel.Provider) provider.Adapter

	Dependencies struct {
		Repo imageRegistryRepo.Queries
		// Settings is the registry the environment of the server sets; the zero value: none.
		Settings imageRegistryModel.Settings
		// NewClient defaults to the provider's real registry host.
		NewClient ClientFactory
		// NewExternalClient defaults to DefaultExternalClient (guarded transport).
		NewExternalClient ExternalClientFactory
		// Adapter defaults to provider.Default.
		Adapter AdapterFactory
		// Password defaults to the real API of Amazon ECR.
		Password PasswordSource
		// Now defaults to time.Now.
		Now func() time.Time
		// Media reads and drops the chunked uploads of image blobs; QueueBlobPush queues their background push.
		// Nil: asking for a blob push is a platform error.
		Media         MediaSource
		QueueBlobPush BlobPushQueue
		// Configs keeps the start configuration of the platform images (entrypoint, cmd, user, working directory) so a lab with
		// a bootstrap knows what to run after it. Nil: not kept, and a deploy then finds no configuration.
		Configs ImageConfigStore
		// ExternalConfigs keeps the start configuration read from the registry for images by reference to an external
		// registry (no layer is pulled), so a deploy never needs the registry for it. Nil: not kept, and such an image has
		// no known user.
		ExternalConfigs ExternalConfigStore
		// HeadTimeout bounds one registry request of an availability check (default 10 s);
		// CallTimeout bounds one whole check call (default 30 s).
		HeadTimeout, CallTimeout time.Duration
	}

	// ImageConfigStore keeps the start configuration of a platform image by its manifest digest.
	ImageConfigStore interface {
		Save(ctx context.Context, digest string, service exerciseModel.ImageService, now time.Time) error
		Get(ctx context.Context, digests []string) (map[string]exerciseModel.ImageService, error)
	}

	// ExternalConfigStore keeps the start configuration of an external image by normalized reference.
	ExternalConfigStore interface {
		Save(ctx context.Context, reference, digest string, service exerciseModel.ImageService, now time.Time) error
		Get(ctx context.Context, references []string) (map[string]imageRegistryRepo.ExternalImageConfig, error)
	}

	ImageRegistryUseCase struct {
		configs    ImageConfigStore
		extConfigs ExternalConfigStore
		settings   imageRegistryModel.Settings
		records    *imageRegistryRepo.Repository
		images     *imageRegistryRepo.PlatformImages
		media      MediaSource

		blobPushes    *imageRegistryRepo.BlobPushes
		queueBlobPush BlobPushQueue
		notifier      CheckNotifier
		newClient     ClientFactory
		external      ExternalClientFactory
		adapter       AdapterFactory
		password      PasswordSource
		passwords     passwordCache
		now           func() time.Time
		available     *availabilityCache

		headTimeout, callTimeout time.Duration
	}
)

// DefaultClient talks to the provider's public registry host. Google and Amazon ask for the
// credentials on the registry host itself, so they are never sent to another host.
func DefaultClient(p imageRegistryModel.Provider, repository, username, password string) *ociregistry.Client {
	host, path := p.Address(repository)
	return ociregistry.New(ociregistry.Options{
		Host: host, Repository: path, Username: username, Password: password,
		SameHostCredentials: p.NamesHost(),
	})
}

// DefaultExternalClient talks to a user-supplied registry host through the
// guarded transport: loopback, private, link-local and unspecified addresses
// are refused at connect time.
func DefaultExternalClient(host, repository, username, password string) *ociregistry.Client {
	return ociregistry.New(ociregistry.Options{
		Host: host, Repository: repository, Username: username, Password: password,
		Transport: ociregistry.GuardedTransport(nil), RequireHTTPS: true,
	})
}

// DefaultAdapter is the provider's real API.
func DefaultAdapter(p imageRegistryModel.Provider) provider.Adapter {
	return provider.Default(string(p))
}

func New(deps Dependencies) *ImageRegistryUseCase {
	u := &ImageRegistryUseCase{
		configs:       deps.Configs,
		extConfigs:    deps.ExternalConfigs,
		settings:      deps.Settings,
		records:       imageRegistryRepo.New(deps.Repo),
		images:        imageRegistryRepo.NewPlatformImages(deps.Repo),
		media:         deps.Media,
		blobPushes:    imageRegistryRepo.NewBlobPushes(deps.Repo),
		queueBlobPush: deps.QueueBlobPush,
		newClient:     deps.NewClient,
		external:      deps.NewExternalClient,
		adapter:       deps.Adapter,
		password:      deps.Password,
		now:           deps.Now,
		available:     newAvailabilityCache(),
		headTimeout:   deps.HeadTimeout,
		callTimeout:   deps.CallTimeout,
	}
	if u.newClient == nil {
		u.newClient = DefaultClient
	}
	if u.external == nil {
		u.external = DefaultExternalClient
	}
	if u.adapter == nil {
		u.adapter = DefaultAdapter
	}
	if u.password == nil {
		u.password = provider.NewAmazon(nil, nil).Password
	}
	if u.now == nil {
		u.now = time.Now
	}
	if u.headTimeout <= 0 {
		u.headTimeout = defaultHeadTimeout
	}
	if u.callTimeout <= 0 {
		u.callTimeout = defaultCallTimeout
	}
	return u
}

// PlatformRegistryClient returns a client for the platform repository. push selects the write key; a pull uses the read
// key, and the write key when none is set. No registry set: ErrRegistryNotConfigured.
func (u *ImageRegistryUseCase) PlatformRegistryClient(ctx context.Context, push bool) (*ociregistry.Client, error) {
	if !u.settings.Configured() {
		return nil, imageRegistryModel.ErrRegistryNotConfigured.Err()
	}
	key, name := u.settings.ReadKey(), pullTokenName
	if push {
		key, name = u.settings.PushKey, pushTokenName
	}
	client, _, err := u.client(ctx, key, false)
	if err != nil {
		return nil, RegistryFailure(err, name)
	}
	return client, nil
}

// RequireImageUploads refuses an image upload before it starts while the platform registry is not configured
// (ErrRegistryNotConfigured, as PlatformRegistryClient): the blobs would be uploaded for nothing.
func (u *ImageRegistryUseCase) RequireImageUploads(context.Context) error {
	if !u.settings.Configured() {
		return imageRegistryModel.ErrRegistryNotConfigured.Err()
	}
	return nil
}

// ReasonOf classifies a registry or provider failure for admins. It never
// carries the error text (which could name a host or a status, never a token).
func ReasonOf(cause error) imageRegistryModel.Reason {
	switch {
	case errors.Is(cause, ociregistry.ErrUnauthorized):
		return imageRegistryModel.ReasonUnauthorized
	case errors.Is(cause, ociregistry.ErrNotFound):
		return imageRegistryModel.ReasonNotFound
	case errors.Is(cause, ociregistry.ErrRateLimited):
		return imageRegistryModel.ReasonRateLimited
	}
	return imageRegistryModel.ReasonUnreachable
}

// Unavailable is the error for a registry that refused or failed: the upload
// refusal message for everyone, the reason (and which token, when known) in
// the public context for admins. cause stays in server logs only.
func Unavailable(cause error, token string) error {
	e := imageRegistryModel.ErrRegistryUnavailable.WithError(cause).
		WithPublicContext(imageRegistryModel.ContextReason, string(ReasonOf(cause)))
	if token != "" {
		e = e.WithPublicContext(imageRegistryModel.ContextToken, token)
	}
	return e.Err()
}

// RegistryFailure is Unavailable, except that a registry that answered and refused the key (401/403) is
// ErrRegistryAccessDenied: the registry works, the key of the platform does not. Outages, throttling and other
// failures stay ErrRegistryUnavailable with their reason.
func RegistryFailure(cause error, token string) error {
	if !errors.Is(cause, ociregistry.ErrUnauthorized) {
		return Unavailable(cause, token)
	}
	e := imageRegistryModel.ErrRegistryAccessDenied.WithError(cause).
		WithPublicContext(imageRegistryModel.ContextReason, string(imageRegistryModel.ReasonUnauthorized))
	if token != "" {
		e = e.WithPublicContext(imageRegistryModel.ContextToken, token)
	}
	return e.Err()
}
