package provider

import (
	"context"
	"errors"
	"strings"

	"github.com/cybericebox/platform/backend/pkg/ociregistry"
)

type google struct {
	client func(host, repository, account, key string) *ociregistry.Client
}

// NewGoogle returns the Google Artifact Registry adapter. A repository here opens with its registry host
// ("<location>-docker.pkg.dev/project/repository/image"). client defaults to the real registry.
func NewGoogle(client func(host, repository, account, key string) *ociregistry.Client) Adapter {
	if client == nil {
		client = func(host, repository, account, key string) *ociregistry.Client {
			return ociregistry.New(ociregistry.Options{Host: host, Repository: repository, Username: account, Password: key, SameHostCredentials: true})
		}
	}
	return &google{client: client}
}

// ListRepositories is not offered: the key of one repository may not list the project, so the repository is typed.
func (g *google) ListRepositories(context.Context, string, string) ([]string, error) {
	return nil, errors.ErrUnsupported
}

// DeleteTags removes the tags through the registry API (the distribution API deletes a manifest reference that is a
// tag as that tag alone). The key needs the right to delete tags. An image left without tags stays in the
// repository until its cleanup policy removes it.
func (g *google) DeleteTags(ctx context.Context, account, token, repository string, tags []string) error {
	host, path, _ := strings.Cut(repository, "/")
	c := g.client(host, path, account, token)
	for _, tag := range tags {
		if err := c.DeleteTag(ctx, tag); err != nil && !errors.Is(err, ociregistry.ErrNotFound) {
			return err
		}
	}
	return nil
}
