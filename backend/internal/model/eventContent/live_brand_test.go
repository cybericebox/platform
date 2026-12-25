package eventContentModel

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestLiveLayoutWithoutBrandIsValidAndKeepsItsJSON(t *testing.T) {
	layout := DefaultLiveLayout()
	if err := layout.Validate(); err != nil || layout.Brand != nil {
		t.Fatalf("the default layout has no brand and is valid: %v", err)
	}
	raw, err := json.Marshal(layout)
	if err != nil || strings.Contains(string(raw), "brand") {
		t.Fatalf("a layout without a brand must not write one: %s", raw)
	}
	var stored LiveLayout
	if err = json.Unmarshal(raw, &stored); err != nil || stored.ValidateStored() != nil {
		t.Fatalf("a stored layout without a brand loads: %v", err)
	}
}

func TestLiveBrandIsValidated(t *testing.T) {
	good := LiveBrand{Background: "#06262B", Text: "#F3F7F4", Accent: "#FFB52E", Image: "/api/files/x.webp", Shade: 55, Logo: "https://example.org/logo.svg"}
	for _, tc := range []struct {
		name  string
		brand LiveBrand
		ok    bool
	}{
		{"empty brand", LiveBrand{}, true},
		{"everything set", good, true},
		{"colours only", LiveBrand{Background: "#000000", Text: "#ffffff", Accent: "#ff8800"}, true},
		{"short hex", LiveBrand{Background: "#000"}, false},
		{"colour name", LiveBrand{Text: "white"}, false},
		{"css as a colour", LiveBrand{Accent: "#fff;background:url(x)"}, false},
		{"alpha hex", LiveBrand{Background: "#000000ff"}, false},
		{"http picture", LiveBrand{Image: "http://example.org/a.png", Shade: 10}, false},
		{"javascript picture", LiveBrand{Image: "javascript:alert(1)"}, false},
		{"protocol relative picture", LiveBrand{Image: "//example.org/a.png"}, false},
		{"data picture", LiveBrand{Logo: "data:image/png;base64,AAAA"}, false},
		{"shade too dark", LiveBrand{Image: "/a.png", Shade: 91}, false},
		{"negative shade", LiveBrand{Image: "/a.png", Shade: -1}, false},
		{"darkest shade", LiveBrand{Image: "/a.png", Shade: 90}, true},
		{"shade without a picture", LiveBrand{Shade: 30}, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			layout := DefaultLiveLayout()
			brand := tc.brand
			layout.Brand = &brand
			if err := layout.Validate(); (err == nil) != tc.ok {
				t.Fatalf("Validate = %v, want ok=%v", err, tc.ok)
			}
			if err := layout.ValidateStored(); (err == nil) != tc.ok {
				t.Fatalf("ValidateStored = %v, want ok=%v", err, tc.ok)
			}
		})
	}
}

// The brand has no room for anything free: an unknown field in the stored
// layout is dropped on load, so it can never reach a screen.
func TestLiveBrandDropsUnknownFields(t *testing.T) {
	var layout LiveLayout
	raw := `{"brand":{"background":"#000000","css":"body{display:none}","font":"x"}}`
	if err := json.Unmarshal([]byte(raw), &layout); err != nil {
		t.Fatal(err)
	}
	out, err := json.Marshal(layout.Brand)
	if err != nil || string(out) != `{"background":"#000000"}` {
		t.Fatalf("brand = %s", out)
	}
}
