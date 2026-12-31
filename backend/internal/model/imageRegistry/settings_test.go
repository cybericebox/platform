package imageRegistryModel

import (
	"errors"
	"strings"
	"testing"
	"time"
)

var t0 = time.Date(2026, 10, 17, 10, 0, 0, 0, time.UTC)

func TestProvider(t *testing.T) {
	cases := []struct {
		p                Provider
		valid            bool
		regHost, refHost string
	}{
		{ProviderDockerHub, true, "index.docker.io", "docker.io"},
		{ProviderGHCR, true, "ghcr.io", "ghcr.io"},
		{ProviderGoogle, true, "", ""},
		{ProviderAmazon, true, "", ""},
		{Provider("quay"), false, "", ""},
		{Provider(""), false, "", ""},
	}
	for _, c := range cases {
		if c.p.Valid() != c.valid || c.p.RegistryHost() != c.regHost || c.p.RefHost() != c.refHost {
			t.Errorf("%q: %v %q %q", c.p, c.p.Valid(), c.p.RegistryHost(), c.p.RefHost())
		}
	}
}

func TestAddressAndReference(t *testing.T) {
	cases := []struct {
		p                                 Provider
		repository, host, path, reference string
	}{
		{ProviderDockerHub, "acme/platform", "index.docker.io", "acme/platform", "docker.io/acme/platform"},
		{ProviderGHCR, "acme/platform", "ghcr.io", "acme/platform", "ghcr.io/acme/platform"},
		{ProviderGoogle, "us-docker.pkg.dev/acme-project/modules/platform", "us-docker.pkg.dev", "acme-project/modules/platform", "us-docker.pkg.dev/acme-project/modules/platform"},
	}
	for _, c := range cases {
		if host, path := c.p.Address(c.repository); host != c.host || path != c.path || c.p.Reference(c.repository) != c.reference {
			t.Errorf("%s: %q %q %q", c.p, host, path, c.p.Reference(c.repository))
		}
	}
}

func TestNormalizeToken(t *testing.T) {
	key := "{\n  \"type\": \"service_account\",\n  \"client_email\": \"writer@acme-project.example\",\n  \"private_key\": \"line\\nline\"\n}\n"
	got, err := ProviderGoogle.NormalizeToken(key)
	if err != nil || got != `{"type":"service_account","client_email":"writer@acme-project.example","private_key":"line\nline"}` {
		t.Fatalf("%q %v", got, err)
	}
	if got, err = ProviderGHCR.NormalizeToken("plain"); got != "plain" || err != nil {
		t.Fatalf("%q %v", got, err)
	}
	for name, bad := range map[string]string{
		"not json":     "SECRET-VALUE",
		"a user key":   `{"type":"authorized_user","client_email":"a@b","private_key":"SECRET-VALUE"}`,
		"no key":       `{"type":"service_account","client_email":"a@b"}`,
		"two values":   key + key,
		"over the cap": `{"type":"service_account","client_email":"a@b","private_key":"` + strings.Repeat("x", 4096) + `"}`,
	} {
		_, err = ProviderGoogle.NormalizeToken(bad)
		if !errors.Is(err, ErrInvalidServiceAccountKey.Err()) || strings.Contains(err.Error(), "SECRET-VALUE") {
			t.Errorf("%s: %v", name, err)
		}
	}
}

func TestNewSettings(t *testing.T) {
	cases := []struct {
		name                        string
		provider, account, repo     string
		wantErr                     bool
		wantAccount, wantRepository string
	}{
		{"hub", "dockerhub", " acme ", " acme/platform ", false, "acme", "acme/platform"},
		{"ghcr", "ghcr", "acme", "acme/platform", false, "acme", "acme/platform"},
		{"google", "google", "whatever", "europe-west1-docker.pkg.dev/acme-project/modules/platform", false, "_json_key", "europe-west1-docker.pkg.dev/acme-project/modules/platform"},
		{"google, a multi-region", "google", "", "us-docker.pkg.dev/acme-project/modules/platform", false, "_json_key", "us-docker.pkg.dev/acme-project/modules/platform"},
		{"google without the image", "google", "", "us-docker.pkg.dev/acme-project/modules", true, "", ""},
		{"google without a host", "google", "", "acme-project/modules/platform/image", true, "", ""},
		{"google on another host", "google", "", "registry.example.com/acme-project/modules/platform", true, "", ""},
		{"google, the host as a prefix", "google", "", "us-docker.pkg.dev.example.com/acme-project/modules/platform", true, "", ""},
		{"google, the host as a suffix", "google", "", "example.com-docker.pkg.dev/acme-project/modules/platform", true, "", ""},
		{"google, a user part", "google", "", "us-docker.pkg.dev@example.com/acme-project/modules/platform", true, "", ""},
		{"google, a port", "google", "", "us-docker.pkg.dev:8443/acme-project/modules/platform", true, "", ""},
		{"google, a step up", "google", "", "us-docker.pkg.dev/acme-project/../platform", true, "", ""},
		{"amazon", "amazon", "whatever", "123456789012.dkr.ecr.eu-west-1.amazonaws.com/platform", false, "AWS", "123456789012.dkr.ecr.eu-west-1.amazonaws.com/platform"},
		{"amazon, a government region", "amazon", "", "123456789012.dkr.ecr.us-gov-west-1.amazonaws.com/modules/a_b", false, "AWS", "123456789012.dkr.ecr.us-gov-west-1.amazonaws.com/modules/a_b"},
		{"amazon without a repository", "amazon", "", "123456789012.dkr.ecr.eu-west-1.amazonaws.com/", true, "", ""},
		{"amazon, a short account", "amazon", "", "12345678901.dkr.ecr.eu-west-1.amazonaws.com/platform", true, "", ""},
		{"amazon in China", "amazon", "", "123456789012.dkr.ecr.cn-north-1.amazonaws.com.cn/platform", true, "", ""},
		{"amazon, the host as a prefix", "amazon", "", "123456789012.dkr.ecr.eu-west-1.amazonaws.com.example.com/platform", true, "", ""},
		{"amazon, a host in the region", "amazon", "", "123456789012.dkr.ecr.example.com/x-1.amazonaws.com/platform", true, "", ""},
		{"amazon, a step up", "amazon", "", "123456789012.dkr.ecr.eu-west-1.amazonaws.com/../platform", true, "", ""},
		{"unknown provider", "quay", "acme", "acme/p", true, "", ""},
		{"empty repository", "ghcr", "acme", "  ", true, "", ""},
		{"scheme in repository", "ghcr", "acme", "https://ghcr.io/a", true, "", ""},
		{"space in repository", "ghcr", "acme", "a b", true, "", ""},
		{"empty account", "dockerhub", "  ", "acme/p", true, "", ""},
		{"account with a colon (the laboratory agent refuses it)", "ghcr", "ac:me", "acme/p", true, "", ""},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			s, err := NewSettings(c.provider, c.account, c.repo, t0)
			if c.wantErr {
				if err == nil {
					t.Fatal("expected error")
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			if s.Account != c.wantAccount || s.Repository != c.wantRepository || !s.UpdatedAt.Equal(t0) {
				t.Fatalf("got %+v", s)
			}
		})
	}
}

func TestSettingsSetTokensAndConfigured(t *testing.T) {
	s, _ := NewSettings("ghcr", "acme", "acme/p", t0)
	if s.Configured() {
		t.Fatal("no push token yet")
	}
	later := t0.Add(time.Hour)
	s.SetTokens("push-ct", "pull-ct", later)
	if !s.Configured() || s.PushTokenCiphertext != "push-ct" || s.PullTokenCiphertext != "pull-ct" || !s.UpdatedAt.Equal(later) {
		t.Fatalf("got %+v", s)
	}
	noProvider := Settings{Repository: "a/b", PushTokenCiphertext: "x"}
	if noProvider.Configured() {
		t.Fatal("provider is required")
	}
	noRepo := Settings{Provider: ProviderGHCR, PushTokenCiphertext: "x"}
	if noRepo.Configured() {
		t.Fatal("repository is required")
	}
}

func TestSettingsClearPullToken(t *testing.T) {
	s, _ := NewSettings("dockerhub", "acme", "acme/p", t0)
	s.SetTokens("push-ct", "pull-ct", t0)
	later := t0.Add(time.Minute)
	s.ClearPullToken(later)
	if s.PullTokenCiphertext != "" || s.PushTokenCiphertext != "push-ct" || !s.UpdatedAt.Equal(later) {
		t.Fatalf("got %+v", s)
	}
}

func TestSameAccount(t *testing.T) {
	a, _ := NewSettings("dockerhub", "acme", "acme/p", t0)
	b, _ := NewSettings("dockerhub", "acme", "acme/q", t0)
	c, _ := NewSettings("ghcr", "acme", "acme/p", t0)
	d, _ := NewSettings("dockerhub", "other", "other/p", t0)
	if !a.SameAccount(b.Provider, b.Account) || a.SameAccount(c.Provider, c.Account) || a.SameAccount(d.Provider, d.Account) {
		t.Fatal("SameAccount compares provider and account only")
	}
}
