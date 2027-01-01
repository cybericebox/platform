package imageRegistryModel

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"strings"
	"testing"
)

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

const testGoogleRepository = "us-docker.pkg.dev/acme-project/modules/platform"

func TestAGoogleKeyIsReadAsJSONAndAsBase64(t *testing.T) {
	key := "{\n  \"type\": \"service_account\",\n  \"client_email\": \"writer@acme-project.example\",\n  \"private_key\": \"line\\nline\"\n}\n"
	encoded := base64.StdEncoding.EncodeToString([]byte(key))
	for name, given := range map[string]string{
		"json": key, "base64": encoded, "base64 in lines": encoded[:40] + "\n" + encoded[40:] + "\n",
	} {
		s, err := NewSettings("google", "", testGoogleRepository, NewKey(given), Key{})
		if err != nil || s.PushKey.Malformed() || s.PushKey.Reveal() != `{"type":"service_account","client_email":"writer@acme-project.example","private_key":"line\nline"}` {
			t.Errorf("%s: %q %v", name, s.PushKey.Reveal(), err)
		}
	}
}

// A key that is no key of its provider does not stop anything: the settings stand, the value is dropped.
func TestAMalformedKeyIsSetButNeverRevealed(t *testing.T) {
	user := `{"type":"authorized_user","client_email":"a@b","private_key":"SECRET-VALUE"}`
	for name, c := range map[string]struct{ provider, repository, key string }{
		"google, not json":           {"google", testGoogleRepository, "SECRET-VALUE"},
		"google, a user key":         {"google", testGoogleRepository, user},
		"google, a user key, base64": {"google", testGoogleRepository, base64.StdEncoding.EncodeToString([]byte(user))},
		"google, no private key":     {"google", testGoogleRepository, `{"type":"service_account","client_email":"a@b"}`},
		"google, over the cap":       {"google", testGoogleRepository, `{"type":"service_account","client_email":"a@b","private_key":"` + strings.Repeat("x", 4096) + `"}`},
		"amazon, a temporary key":    {"amazon", "123456789012.dkr.ecr.eu-west-1.amazonaws.com/platform", "ASIAEXAMPLEEXAMPLE00:SECRET-VALUE-SECRET"},
	} {
		s, err := NewSettings(c.provider, "", c.repository, NewKey(c.key), NewKey(c.key))
		if err != nil || !s.Configured() || !s.PushKey.Malformed() || !s.PullKey.Malformed() || s.PushKey.Reveal() != "" {
			t.Errorf("%s: %+v %v", name, s, err)
		}
	}
}

// No way to print or encode the settings shows a key.
func TestAKeyIsNeverShown(t *testing.T) {
	const value = "SECRET-VALUE"
	s, err := NewSettings("ghcr", "acme", "acme/platform", NewKey(" "+value+"\n"), Key{})
	if err != nil || s.PushKey.Reveal() != value {
		t.Fatal(err)
	}
	encoded, err := json.Marshal(s)
	if err != nil {
		t.Fatal(err)
	}
	shown := []string{string(encoded), fmt.Sprint(s), fmt.Sprint(&s), s.PushKey.String()}
	for _, verb := range []string{"%v", "%+v", "%#v", "%s", "%q", "%x", "%X", "%d"} {
		shown = append(shown, fmt.Sprintf(verb, s), fmt.Sprintf(verb, s.PushKey), fmt.Sprintf(verb, &s.PushKey))
	}
	for _, out := range shown {
		if strings.Contains(out, value) || strings.Contains(strings.ToLower(out), fmt.Sprintf("%x", value)) {
			t.Errorf("a key is shown: %s", out)
		}
	}
	if !strings.Contains(string(encoded), `"PushKey":"[set]","PullKey":""`) {
		t.Errorf("json %s", encoded)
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
		{"a host in the repository", "ghcr", "acme", "ghcr.io/acme/p", true, "", ""},
		{"no owner in the repository", "dockerhub", "acme", "platform", true, "", ""},
		{"upper case in the repository", "ghcr", "acme", "Acme/p", true, "", ""},
		{"empty account", "dockerhub", "  ", "acme/p", true, "", ""},
		{"account with a colon (the laboratory agent refuses it)", "ghcr", "ac:me", "acme/p", true, "", ""},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			s, err := NewSettings(c.provider, c.account, c.repo, NewKey("key"), Key{})
			if c.wantErr {
				if err == nil {
					t.Fatal("expected error")
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			if s.Account != c.wantAccount || s.Repository != c.wantRepository {
				t.Fatalf("got %+v", s)
			}
		})
	}
}

func TestConfiguredAndReadKey(t *testing.T) {
	if (Settings{}).Configured() {
		t.Fatal("the zero value is no registry")
	}
	s, _ := NewSettings("ghcr", "acme", "acme/p", NewKey("push"), Key{})
	if !s.Configured() || s.ReadKey().Reveal() != "push" || s.Reference() != "ghcr.io/acme/p" {
		t.Fatalf("got %+v", s)
	}
	s, _ = NewSettings("ghcr", "acme", "acme/p", NewKey("push"), NewKey("pull"))
	if s.ReadKey().Reveal() != "pull" {
		t.Fatal("the read key reads")
	}
}
