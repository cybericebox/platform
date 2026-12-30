package usertext

import "testing"

func TestReservedNames(t *testing.T) {
	cases := []struct {
		name     string
		reserved bool
	}{
		{"moderators:0199", true}, {" MODERATORS:x", true}, {"mоderators:x", true},
		{"Команда організаторів", true}, {"  команда   ОРГАНІЗАТОРІВ ", true}, {"Команда\u00a0організаторів", true},
		{"Команда\u2009організаторів", true}, {"Koманда організаторів", true}, {"Команда opганізаторів", true},
		{"Команда модераторів", true}, {"Організатор", true}, {"АДМІН", true}, {"журі", true}, {"Служба  підтримки", true},
		{"Демонстраційна команда", true}, {"Организаторы", true}, {"Жюри", true}, {"Organisers' team", true},
		{"organisers’ TEAM", true}, {"Organizers", true}, {"admin", true}, {"Аdmin", true}, {"Demo Team", true}, {"root", true},
		{"Cyber ICE Box", true}, {"cybericebox", true},
		{"Admin Slayers", false}, {"Команда", false}, {"Organisers team B", false}, {"Blue", false}, {"Support Vectors", false},
		{"Cyber ICE Box fans", false}, {"moderators", true},
	}
	for _, tc := range cases {
		if got := IsReservedName(tc.name); got != tc.reserved {
			t.Errorf("IsReservedName(%q) = %v, want %v", tc.name, got, tc.reserved)
		}
	}
}

func TestReserveNamesAddsToTheDefaults(t *testing.T) {
	t.Cleanup(func() { ReserveNames(nil) })
	if IsReservedName("Acme") {
		t.Fatal("not reserved yet")
	}
	ReserveNames([]string{" Acme ", ""})
	for _, name := range []string{"acme", "admin"} {
		if !IsReservedName(name) {
			t.Errorf("%q is not refused", name)
		}
	}
	if IsReservedName("") {
		t.Error("an empty entry reserves nothing")
	}
}
