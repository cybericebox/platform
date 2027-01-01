package imageRegistryModel

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"errors"
	"regexp"
	"strings"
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
	// ProviderAmazon is Amazon ECR. The host names the account and the region, so the repository of the settings opens
	// with it too: <account id>.dkr.ecr.<region>.amazonaws.com/<repository>. Its key is an access key,
	// "<access key id>:<secret access key>"; the registry takes only a password made from it for 12 hours.
	ProviderAmazon Provider = "amazon"
)

// GoogleAccount is the user name a service account key signs in to Artifact Registry with; the password is the key.
const GoogleAccount = "_json_key"

// AmazonAccount is the user name of every temporary password of Amazon ECR.
const AmazonAccount = "AWS"

// MaxPullPasswordBytes is the longest password the laboratory agent takes with an image.
const MaxPullPasswordBytes = 4096

// googleRepositoryRe is the only form of a Google repository: a host of Artifact Registry, never another one (the
// key is sent to it), then at least the project, the repository and the image.
var googleRepositoryRe = regexp.MustCompile(`^[a-z0-9]+(?:-[a-z0-9]+)*-docker\.pkg\.dev(?:/[a-z0-9]+(?:[._-]+[a-z0-9]+)*){3,}$`)

// amazonRepositoryRe is the only form of an Amazon repository: a private registry of ECR (the region in it is also where
// the access key is sent), then the repository name as ECR defines it.
var amazonRepositoryRe = regexp.MustCompile(`^[0-9]{12}\.dkr\.ecr\.[a-z]{2}(?:-[a-z]+)+-[0-9]\.amazonaws\.com/([a-z0-9]+(?:(?:\.|_|__|-+)[a-z0-9]+)*(?:/[a-z0-9]+(?:(?:\.|_|__|-+)[a-z0-9]+)*)*)$`)

// amazonKeyRe is a long-term access key of an IAM user. A temporary one (ASIA...) works only with a session token and
// ends by itself, so it is refused.
var amazonKeyRe = regexp.MustCompile(`^AKIA[A-Z0-9]{12,124}:[A-Za-z0-9/+=]{16,128}$`)

// ownedRepositoryRe is the form of a Docker Hub or GitHub repository: <owner>/<name>, without the registry host (an owner
// has no dot, a host has one).
var ownedRepositoryRe = regexp.MustCompile(`^[a-z0-9]+(?:(?:_|__|-+)[a-z0-9]+)*(?:/[a-z0-9]+(?:(?:\.|_|__|-+)[a-z0-9]+)*)+$`)

func validAmazonRepository(repository string) bool {
	m := amazonRepositoryRe.FindStringSubmatch(repository)
	return m != nil && len(m[1]) >= 2 && len(m[1]) <= 256
}

func (p Provider) Valid() bool {
	return p == ProviderDockerHub || p == ProviderGHCR || p.NamesHost()
}

// NamesHost is true for a provider whose repository opens with the registry host.
func (p Provider) NamesHost() bool {
	return p == ProviderGoogle || p == ProviderAmazon
}

// Address splits the repository of the settings into the host the registry API is spoken to and the path under it.
func (p Provider) Address(repository string) (host, path string) {
	if p.NamesHost() {
		host, path, _ = strings.Cut(repository, "/")
		return host, path
	}
	return p.RegistryHost(), repository
}

// Reference is the repository as an image reference names it, with its host.
func (p Provider) Reference(repository string) string {
	if p.NamesHost() {
		return repository
	}
	return p.RefHost() + "/" + repository
}

// key checks a key of the provider and returns it as the registry takes it. Google: the JSON key of a service account on
// one line, given as it is or in base64. Amazon: an access key id and its secret. Anything else is a malformed key.
func (p Provider) key(given Key) Key {
	if given.value == "" {
		return given
	}
	ok := true
	switch p {
	case ProviderGoogle:
		given.value, ok = googleKey(given.value)
	case ProviderAmazon:
		ok = amazonKeyRe.MatchString(given.value)
	}
	if !ok {
		return Key{malformed: true}
	}
	return given
}

func googleKey(given string) (string, bool) {
	if !strings.HasPrefix(given, "{") {
		// a long base64 value may come folded into lines
		raw, err := base64.StdEncoding.DecodeString(strings.Join(strings.Fields(given), ""))
		if err != nil {
			return "", false
		}
		given = string(raw)
	}
	var key struct {
		Type        string `json:"type"`
		PrivateKey  string `json:"private_key"`
		ClientEmail string `json:"client_email"`
	}
	var line bytes.Buffer
	if json.Unmarshal([]byte(given), &key) != nil || key.Type != "service_account" || key.PrivateKey == "" || key.ClientEmail == "" ||
		json.Compact(&line, []byte(given)) != nil || line.Len() > MaxPullPasswordBytes {
		return "", false
	}
	return line.String(), true
}

// RegistryHost is the host the registry API is spoken to; "" where the repository names it (Address).
func (p Provider) RegistryHost() string {
	switch p {
	case ProviderDockerHub:
		return "index.docker.io"
	case ProviderGHCR:
		return "ghcr.io"
	}
	return ""
}

// RefHost is the host used in image references; "" where the repository names it (Reference).
func (p Provider) RefHost() string {
	switch p {
	case ProviderDockerHub:
		return "docker.io"
	case ProviderGHCR:
		return "ghcr.io"
	}
	return ""
}

// Settings is the platform image registry, as the environment of the server sets it. The zero value: none is set.
type Settings struct {
	Provider            Provider
	Account, Repository string
	// PushKey writes (and deletes unused tags); PullKey, when set, is what labs read with.
	PushKey, PullKey Key
}

// What is wrong with the settings. None of them carries a given value.
var (
	ErrUnknownProvider   = errors.New("must be dockerhub, ghcr, google or amazon")
	ErrInvalidRepository = errors.New("is not a repository of the provider")
	ErrInvalidAccount    = errors.New("must be the user name in the registry, without spaces and ':'")
)

// NewSettings checks the settings. A key that is not in the form of its provider is no error: the settings stand, the key
// counts as refused (Key.Malformed) and the check of the registry says so.
func NewSettings(provider, account, repository string, push, pull Key) (Settings, error) {
	s := Settings{Provider: Provider(strings.TrimSpace(provider)), Account: strings.TrimSpace(account), Repository: strings.TrimSpace(repository)}
	valid := false
	switch s.Provider {
	case ProviderDockerHub, ProviderGHCR:
		valid = ownedRepositoryRe.MatchString(s.Repository)
	case ProviderGoogle:
		valid, s.Account = googleRepositoryRe.MatchString(s.Repository), GoogleAccount
	case ProviderAmazon:
		valid, s.Account = validAmazonRepository(s.Repository), AmazonAccount
	default:
		return Settings{}, ErrUnknownProvider
	}
	if !valid {
		return Settings{}, ErrInvalidRepository
	}
	// an account with ':' cannot be sent as a pull credential (the laboratory agent refuses it)
	if s.Account == "" || strings.ContainsAny(s.Account, ": \t\r\n") {
		return Settings{}, ErrInvalidAccount
	}
	s.PushKey, s.PullKey = s.Provider.key(push), s.Provider.key(pull)
	return s, nil
}

// Configured reports whether a registry is set.
func (s Settings) Configured() bool {
	return s.Provider.Valid() && s.Repository != "" && s.PushKey.Set()
}

// ReadKey is the key the images are read with: the read key, else the write key.
func (s Settings) ReadKey() Key {
	if s.PullKey.Set() {
		return s.PullKey
	}
	return s.PushKey
}

// Reference names the repository with its host: what the checks belong to and what people see in an alert.
func (s Settings) Reference() string { return s.Provider.Reference(s.Repository) }
