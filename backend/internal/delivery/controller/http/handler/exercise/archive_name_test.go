package exercise_test

import (
	"strings"
	"testing"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/exercise"
)

func TestArchiveFilenameIsTheModulesName(t *testing.T) {
	for name, want := range map[string]string{
		"SQL injection basics":   "sql-injection-basics.cybericebox.zip",
		"Трафік Пекіну: п'ята":   "трафік-пекіну-пята.cybericebox.zip",
		"  ../../etc/passwd  ":   "etc-passwd.cybericebox.zip",
		"a \"b\"\r\n<c>":         "a-b-c.cybericebox.zip",
		"web_101 -- final":       "web_101-final.cybericebox.zip",
		"!!!":                    "exercise.cybericebox.zip",
		strings.Repeat("ї", 200): strings.Repeat("ї", 80) + ".cybericebox.zip",
	} {
		if got := exercise.ArchiveFilename(name); got != want {
			t.Errorf("%q: got %q, want %q", name, got, want)
		}
	}
}
