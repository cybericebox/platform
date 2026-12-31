package imageRegistryModel

import (
	"bytes"
	"encoding/json"
	"regexp"
	"strings"
	"time"
)

// MaxImageArchiveBytes is the upload limit for one image archive (10 GiB).
const MaxImageArchiveBytes = 10 << 30

type Provider string

const (
	ProviderDockerHub Provider = "dockerhub"
	ProviderGHCR      Provider = "ghcr"
	// ProviderGoogle is Google Artifact Registry. Its host depends on the location of the repository, so the
	// repository of the settings opens with it: <location>-docker.pkg.dev/<project>/<repository>/<image>.
	ProviderGoogle Provider = "google"
)

// GoogleAccount is the user name a service account key signs in to Artifact Registry with; the password is the key.
const GoogleAccount = "_json_key"

// maxGoogleKeyBytes is the longest password the laboratory agent takes with an image.
const maxGoogleKeyBytes = 4096

// googleRepositoryRe is the only form of a Google repository: a host of Artifact Registry, never another one (the
// key is sent to it), then at least the project, the repository and the image.
var googleRepositoryRe = regexp.MustCompile(`^[a-z0-9]+(?:-[a-z0-9]+)*-docker\.pkg\.dev(?:/[a-z0-9]+(?:[._-]+[a-z0-9]+)*){3,}$`)

func (p Provider) Valid() bool {
	return p == ProviderDockerHub || p == ProviderGHCR || p == ProviderGoogle
}

// ListsRepositories is false for a provider whose repository is typed, not picked from a list.
func (p Provider) ListsRepositories() bool {
	return p == ProviderDockerHub || p == ProviderGHCR
}

// Address splits the repository of the settings into the host the registry API is spoken to and the path under it.
func (p Provider) Address(repository string) (host, path string) {
	if p == ProviderGoogle {
		host, path, _ = strings.Cut(repository, "/")
		return host, path
	}
	return p.RegistryHost(), repository
}

// Reference is the repository as an image reference names it, with its host.
func (p Provider) Reference(repository string) string {
	if p == ProviderGoogle {
		return repository
	}
	return p.RefHost() + "/" + repository
}

// NormalizeToken checks a new token of the provider and returns it as it is stored. Google: the JSON key of a service
// account, on one line; anything else is ErrInvalidServiceAccountKey, which never carries a part of the key.
func (p Provider) NormalizeToken(token string) (string, error) {
	if p != ProviderGoogle {
		return token, nil
	}
	var key struct {
		Type        string `json:"type"`
		PrivateKey  string `json:"private_key"`
		ClientEmail string `json:"client_email"`
	}
	var line bytes.Buffer
	if json.Unmarshal([]byte(token), &key) != nil || key.Type != "service_account" || key.PrivateKey == "" || key.ClientEmail == "" ||
		json.Compact(&line, []byte(token)) != nil || line.Len() > maxGoogleKeyBytes {
		return "", ErrInvalidServiceAccountKey.Err()
	}
	return line.String(), nil
}

// RegistryHost is the host the registry API is spoken to; "" for Google (Address).
func (p Provider) RegistryHost() string {
	switch p {
	case ProviderDockerHub:
		return "index.docker.io"
	case ProviderGHCR:
		return "ghcr.io"
	}
	return ""
}

// RefHost is the host used in image references; "" for Google (Reference).
func (p Provider) RefHost() string {
	switch p {
	case ProviderDockerHub:
		return "docker.io"
	case ProviderGHCR:
		return "ghcr.io"
	}
	return ""
}

// Settings is the platform image registry configuration. Tokens are stored
// sealed only and are write-only for every outside reader.
type Settings struct {
	Provider            Provider
	Account, Repository string
	PushTokenCiphertext string
	PullTokenCiphertext string
	UpdatedAt           time.Time
	// PushCheck and PullCheck are the last results of the periodic credential check. They belong to the stored
	// tokens, not to the form: SetTokens and ClearPullToken leave them alone, Verified replaces them.
	PushCheck, PullCheck Check
}

func NewSettings(provider, account, repository string, now time.Time) (Settings, error) {
	p := Provider(strings.TrimSpace(provider))
	repo := strings.TrimSpace(repository)
	acct := strings.TrimSpace(account)
	if p == ProviderGoogle {
		if !googleRepositoryRe.MatchString(repo) {
			return Settings{}, ErrInvalidSettings.Err()
		}
		acct = GoogleAccount
	}
	// an account with ':' cannot be sent as a pull credential (the laboratory agent refuses it)
	if !p.Valid() || acct == "" || strings.Contains(acct, ":") || repo == "" || strings.ContainsAny(repo, " \t\r\n") || strings.Contains(repo, "://") {
		return Settings{}, ErrInvalidSettings.Err()
	}
	return Settings{Provider: p, Account: acct, Repository: repo, UpdatedAt: now}, nil
}

// SetTokens stores sealed tokens; an empty value keeps the stored one
// (tokens are write-only, so the client cannot send them back unchanged).
func (s *Settings) SetTokens(push, pull string, now time.Time) {
	if push != "" {
		s.PushTokenCiphertext = push
	}
	if pull != "" {
		s.PullTokenCiphertext = pull
	}
	s.UpdatedAt = now
}

func (s *Settings) Configured() bool {
	return s.Provider.Valid() && s.Repository != "" && s.PushTokenCiphertext != ""
}

// ClearPullToken removes the pull token: pulls then use the push token.
func (s *Settings) ClearPullToken(now time.Time) {
	s.PullTokenCiphertext = ""
	s.UpdatedAt = now
}

// Verified records that the save itself proved the tokens: the push token always, the pull token when one is
// used (otherwise its check is cleared, the push token pulls).
func (s *Settings) Verified(pullChecked bool, now time.Time) {
	s.PushCheck = Check{State: CheckOK, CheckedAt: now, AttemptedAt: now}
	s.PullCheck = Check{}
	if pullChecked {
		s.PullCheck = Check{State: CheckOK, CheckedAt: now, AttemptedAt: now}
	}
}

// SameAccount reports whether the settings belong to this provider account, so
// its stored tokens still apply (account names are case-insensitive).
func (s *Settings) SameAccount(provider Provider, account string) bool {
	return s.Provider == provider && strings.EqualFold(s.Account, strings.TrimSpace(account))
}
