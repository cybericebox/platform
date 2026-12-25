package siteBannerModel_test

import (
	"strings"
	"testing"
	"time"

	siteBannerModel "github.com/cybericebox/platform/backend/internal/model/siteBanner"
)

func input() siteBannerModel.Input {
	return siteBannerModel.Input{Text: "Planned maintenance", Level: siteBannerModel.LevelInfo, Audience: siteBannerModel.AudienceEveryone, Dismissible: true, IsActive: true}
}

func TestInputValidate(t *testing.T) {
	now := time.Now()
	earlier := now.Add(-time.Hour)
	cases := []struct {
		name   string
		event  bool
		mutate func(*siteBannerModel.Input)
		ok     bool
	}{
		{"plain banner", false, func(*siteBannerModel.Input) {}, true},
		{"empty text", false, func(in *siteBannerModel.Input) { in.Text = "  " }, false},
		{"text too long", false, func(in *siteBannerModel.Input) { in.Text = strings.Repeat("a", siteBannerModel.MaxTextLen+1) }, false},
		{"unknown level", false, func(in *siteBannerModel.Input) { in.Level = "fatal" }, false},
		{"critical level", false, func(in *siteBannerModel.Input) { in.Level = siteBannerModel.LevelCritical }, true},
		{"site path link", false, func(in *siteBannerModel.Input) { in.LinkURL = "/status" }, true},
		{"https link", false, func(in *siteBannerModel.Input) { in.LinkURL = "https://status.example.org" }, true},
		{"script link", false, func(in *siteBannerModel.Input) { in.LinkURL = "javascript:alert(1)" }, false},
		{"protocol-relative link", false, func(in *siteBannerModel.Input) { in.LinkURL = "//evil.example" }, false},
		{"unknown audience", false, func(in *siteBannerModel.Input) { in.Audience = "admins" }, false},
		{"platform participants audience", false, func(in *siteBannerModel.Input) { in.Audience = siteBannerModel.AudienceParticipants }, false},
		{"event participants audience", true, func(in *siteBannerModel.Input) { in.Audience = siteBannerModel.AudienceParticipants }, true},
		{"end before start", false, func(in *siteBannerModel.Input) { in.ActiveFrom, in.ActiveTo = &now, &earlier }, false},
		{"end after start", false, func(in *siteBannerModel.Input) { in.ActiveFrom, in.ActiveTo = &earlier, &now }, true},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			in := input()
			c.mutate(&in)
			if err := in.Validate(c.event); (err == nil) != c.ok {
				t.Fatalf("Validate = %v, want ok=%v", err, c.ok)
			}
		})
	}
}

func TestInputValidateDropsLabelWithoutLink(t *testing.T) {
	in := input()
	in.LinkLabel = "More"
	if err := in.Validate(false); err != nil {
		t.Fatal(err)
	}
	if in.LinkLabel != "" {
		t.Fatalf("label %q kept without a link", in.LinkLabel)
	}
}

// The same table as in the sites (bannerHref in id, admin, exercises and event).
func TestSafeLink(t *testing.T) {
	good := []string{
		"/",
		"/help",
		"/events?tab=1#top",
		"/a/b/",
		"/search?next=//x",
		"https://example.test",
		"https://example.test/a?b=1#c",
		"HTTP://Example.test/path",
		"https://example.test:8443/x",
		"https://приклад.укр/шлях",
	}
	for _, link := range good {
		if !siteBannerModel.SafeLink(link) {
			t.Errorf("SafeLink(%q) = false, want true", link)
		}
	}
	bad := []string{
		"",
		"javascript:alert(1)",
		"JaVaScRiPt:alert(1)",
		"data:text/html,x",
		"vbscript:x",
		"mailto:a@example.test",
		"//evil.example",
		"///evil.example",
		"/\\evil.example",
		"\\\\evil.example",
		"/\t/evil.example",
		"/\n/evil.example",
		"/\r/evil.example",
		"/ /evil.example",
		"/..//evil.example",
		"/.//evil.example",
		"/a\u00a0b",
		"help",
		"#top",
		"https:evil.example",
		"https:/evil.example",
		"https:///evil.example",
		"https://",
		"https://user@evil.example",
		"https://user:pass@evil.example",
		"https://exa mple.test",
		"https://example.test\\@evil.example",
		"java\tscript:alert(1)",
		"\u0001https://example.test",
		"https://example.test/\u0000",
	}
	for _, link := range bad {
		if siteBannerModel.SafeLink(link) {
			t.Errorf("SafeLink(%q) = true, want false", link)
		}
	}
}
