package stub_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/tools/labstub/stub"
)

func readToken(t *testing.T, dir string) string {
	t.Helper()
	raw, err := os.ReadFile(filepath.Join(dir, stub.TokenFile))
	require.NoError(t, err)
	return strings.TrimSpace(string(raw))
}
