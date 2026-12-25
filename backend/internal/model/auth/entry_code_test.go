package authModel

import (
	"strings"
	"testing"

	"github.com/gofrs/uuid"
)

func TestEntryCode(t *testing.T) {
	seen := map[string]bool{}
	for range 200 {
		code, err := NewEntryCode()
		if err != nil {
			t.Fatal(err)
		}
		if len(code) != 8 || strings.ContainsAny(code, "01OI") || strings.ToUpper(code) != code {
			t.Fatalf("code %q", code)
		}
		if back, ok := NormalizeEntryCode(FormatEntryCode(code)); !ok || back != code {
			t.Fatalf("shown %q reads %q %v", FormatEntryCode(code), back, ok)
		}
		seen[code] = true
	}
	if len(seen) != 200 {
		t.Fatal("codes repeat")
	}
	if len(entryCodeAlphabet) != 32 {
		t.Fatal("the alphabet is not 32 signs")
	}
}

func TestNormalizeEntryCode(t *testing.T) {
	for typed, want := range map[string]string{"k7mp-4xrt": "K7MP4XRT", "K7MP4XRT": "K7MP4XRT", " k7mp 4xrt ": "K7MP4XRT"} {
		if got, ok := NormalizeEntryCode(typed); !ok || got != want {
			t.Errorf("%q -> %q %v", typed, got, ok)
		}
	}
	for _, typed := range []string{"", "K7MP-4XR", "K7MP-4XRTT", "K7MP-4XR0", "K7MP-4XRO", "K7MP-4XR1", "K7MP-4XRI", "K7MP_4XRT", "кодкодко"} {
		if got, ok := NormalizeEntryCode(typed); ok {
			t.Errorf("%q must not read as a code, got %q", typed, got)
		}
	}
}

func TestEntryCodeKeys(t *testing.T) {
	event, other := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	old := EntryCodeKeys{{1}}
	rotated := EntryCodeKeys{{2}, {1}}
	stored := old.Hash(event, "K7MP4XRT")
	if strings.Contains(stored, "K7MP4XRT") || stored == old.Hash(other, "K7MP4XRT") || stored == rotated.Hash(event, "K7MP4XRT") {
		t.Fatal("the hash is bound to the key and the event and hides the code")
	}
	if hashes := rotated.Hashes(event, "K7MP4XRT"); hashes[1] != stored {
		t.Fatal("a rotated key still verifies what the old one stored")
	}
	if old.Mark("browser", "x") == old.Mark("address", "x") {
		t.Fatal("kinds must differ")
	}
}
