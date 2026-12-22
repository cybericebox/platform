package authz

import (
	"errors"
	"testing"
)

func TestVerdictAdmits(t *testing.T) {
	gateCalled := false
	gate := func(allowed bool) func() (bool, error) {
		return func() (bool, error) { gateCalled = true; return allowed, nil }
	}
	for _, c := range []struct {
		name       string
		mode       Mode
		jury       bool
		holds      bool
		gateAnswer bool
		want       bool
		asksGate   bool
	}{
		// Gate mode, no jury: today's gate decides, the key is not looked at.
		{"gate, no jury, organiser", ModeGate, false, false, true, true, true},
		{"gate, no jury, outsider", ModeGate, false, false, false, false, true},
		{"gate, no jury, a holder of the key who is no organiser", ModeGate, false, true, false, false, true},
		// Gate mode, a jury exists: only the holders of the key; the organisers lose it.
		{"gate, jury, organiser without the key", ModeGate, true, false, true, false, false},
		{"gate, jury, juror", ModeGate, true, true, false, true, false},
		{"gate, jury, the owner who gave themself the role", ModeGate, true, true, true, true, false},
		// Compare mode: the gate decides, with the same rule.
		{"compare, no jury, organiser", ModeCompare, false, false, true, true, true},
		{"compare, jury, organiser without the key", ModeCompare, true, false, true, false, false},
		{"compare, jury, juror", ModeCompare, true, true, false, true, false},
		// Keys mode: the key decides, with or without a jury; the gate is never asked.
		{"keys, no jury, organiser without the key", ModeKeys, false, false, true, false, false},
		{"keys, no jury, holder", ModeKeys, false, true, false, true, false},
		{"keys, jury, juror", ModeKeys, true, true, false, true, false},
		{"keys, jury, organiser without the key", ModeKeys, true, false, true, false, false},
	} {
		t.Run(c.name, func(t *testing.T) {
			gateCalled = false
			got, err := VerdictAdmits(c.mode, c.jury, c.holds, gate(c.gateAnswer))
			if err != nil || got != c.want {
				t.Fatalf("VerdictAdmits = %v, %v; want %v", got, err, c.want)
			}
			if gateCalled != c.asksGate {
				t.Fatalf("gate asked = %v, want %v", gateCalled, c.asksGate)
			}
		})
	}
	t.Run("the error of the gate comes back", func(t *testing.T) {
		boom := errors.New("boom")
		if _, err := VerdictAdmits(ModeGate, false, false, func() (bool, error) { return false, boom }); !errors.Is(err, boom) {
			t.Fatalf("err = %v", err)
		}
	})
}
