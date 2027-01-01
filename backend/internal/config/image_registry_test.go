package config

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"

	"github.com/caarlos0/env/v11"
)

const registrySecret = "SECRET-REGISTRY-KEY"

func registryEnv(t *testing.T, values map[string]string) ImageRegistryConfig {
	t.Helper()
	for _, name := range []string{"PROVIDER", "REPOSITORY", "ACCOUNT", "PUSH_KEY", "PULL_KEY"} {
		t.Setenv("IMAGE_REGISTRY_"+name, values[name])
	}
	cfg, err := env.ParseAsWithOptions[ImageRegistryConfig](env.Options{Prefix: "IMAGE_REGISTRY_"})
	if err != nil {
		t.Fatal(err)
	}
	return cfg
}

func TestImageRegistryFromTheEnvironment(t *testing.T) {
	s, err := registryEnv(t, nil).Settings()
	if err != nil || s.Configured() {
		t.Fatalf("nothing set: %+v %v", s, err)
	}
	s, err = registryEnv(t, map[string]string{"PROVIDER": "ghcr", "REPOSITORY": "acme/platform", "ACCOUNT": "acme", "PUSH_KEY": registrySecret + "\n"}).Settings()
	if err != nil || !s.Configured() || s.PushKey.Reveal() != registrySecret || s.PullKey.Set() {
		t.Fatalf("ghcr: %+v %v", s, err)
	}
	// Google and Amazon have one account name; a wrong key does not stop the start
	s, err = registryEnv(t, map[string]string{"PROVIDER": "google", "REPOSITORY": "us-docker.pkg.dev/acme/modules/platform", "PUSH_KEY": registrySecret}).Settings()
	if err != nil || !s.Configured() || !s.PushKey.Malformed() || s.Account != "_json_key" {
		t.Fatalf("google: %+v %v", s, err)
	}
}

func TestAHalfSetImageRegistryNamesTheVariable(t *testing.T) {
	full := map[string]string{"PROVIDER": "ghcr", "REPOSITORY": "acme/platform", "ACCOUNT": "acme", "PUSH_KEY": registrySecret}
	for name, c := range map[string]struct {
		change map[string]string
		want   string
	}{
		"no provider":      {map[string]string{"PROVIDER": ""}, "IMAGE_REGISTRY_PROVIDER"},
		"no repository":    {map[string]string{"REPOSITORY": " "}, "IMAGE_REGISTRY_REPOSITORY"},
		"no account":       {map[string]string{"ACCOUNT": ""}, "IMAGE_REGISTRY_ACCOUNT"},
		"no write key":     {map[string]string{"PUSH_KEY": ""}, "IMAGE_REGISTRY_PUSH_KEY"},
		"a read key alone": {map[string]string{"PROVIDER": "", "REPOSITORY": "", "ACCOUNT": "", "PUSH_KEY": "", "PULL_KEY": registrySecret}, "IMAGE_REGISTRY_PUSH_KEY"},
		// a key put into the wrong variable must not be shown either
		"a key as the provider":   {map[string]string{"PROVIDER": registrySecret}, "IMAGE_REGISTRY_PROVIDER"},
		"a key as the repository": {map[string]string{"REPOSITORY": registrySecret}, "IMAGE_REGISTRY_REPOSITORY"},
		"a key as the account":    {map[string]string{"ACCOUNT": "user:" + registrySecret}, "IMAGE_REGISTRY_ACCOUNT"},
	} {
		t.Run(name, func(t *testing.T) {
			values := map[string]string{}
			for k, v := range full {
				values[k] = v
			}
			for k, v := range c.change {
				values[k] = v
			}
			_, err := registryEnv(t, values).Settings()
			if err == nil || !strings.Contains(err.Error(), c.want) || strings.Contains(err.Error(), registrySecret) {
				t.Fatalf("%v", err)
			}
		})
	}
}

func TestADumpOfTheConfigurationShowsNoRegistryKey(t *testing.T) {
	setTestHosts(t)
	t.Setenv("RECAPTCHA_SECRET", "rsecret")
	registryEnv(t, map[string]string{"PROVIDER": "ghcr", "REPOSITORY": "acme/platform", "ACCOUNT": "acme", "PUSH_KEY": registrySecret, "PULL_KEY": registrySecret + "-2"})
	cfg := MustGetConfig()
	dump, err := json.Marshal(cfg.Infrastructure.ImageRegistry)
	if err != nil {
		t.Fatal(err)
	}
	for _, out := range []string{string(dump), fmt.Sprintf("%+v", *cfg), fmt.Sprintf("%#v", *cfg)} {
		if strings.Contains(out, registrySecret) {
			t.Fatal("the dump shows a registry key")
		}
	}
}

// An installation that still sets the address of the first administrator starts as before; the value is not read.
func TestAnOldSuperAdminEmailIsIgnored(t *testing.T) {
	setTestHosts(t)
	t.Setenv("RECAPTCHA_SECRET", "rsecret")
	t.Setenv("SUPER_ADMIN_EMAIL", "not an address at all")
	if strings.Contains(fmt.Sprintf("%+v", *MustGetConfig()), "not an address") {
		t.Fatal("SUPER_ADMIN_EMAIL is read")
	}
}
