package rights_test

import (
	"testing"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
)

func TestEveryRightHasASection(t *testing.T) {
	for _, spec := range rights.Catalogue() {
		if rights.Section(spec.Right) == "" {
			t.Errorf("%s has no section", spec.Right)
		}
	}
}
