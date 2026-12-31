package exercise

import (
	"encoding/json"
	"testing"

	"github.com/stretchr/testify/require"

	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

// Readers without the right to see answers (or what the stand runs) get the entry's name and port only.
func TestSignInHiddenFromReaders(t *testing.T) {
	entry := exerciseModel.SignIn{Name: "PostgreSQL", Port: 5432, User: "u-1f3a", Password: "p-9c2e", Command: "c-77aa", Note: "n-51bb"}
	view := VersionView{Variants: []exerciseModel.Variant{{Topology: exerciseModel.Topology{Devices: []exerciseModel.Device{{Name: "db", Type: exerciseModel.DeviceTypeNode, SignIn: []exerciseModel.SignIn{entry}}}}}}}
	for name, hidden := range map[string]VersionView{"without notes": WithoutNotes(view), "without stand": WithoutStand(view)} {
		body, err := json.Marshal(hidden.Variants)
		require.NoError(t, err)
		require.Contains(t, string(body), "PostgreSQL", name)
		for _, secret := range []string{"u-1f3a", "p-9c2e", "c-77aa", "n-51bb"} {
			require.NotContains(t, string(body), secret, name)
		}
	}
	require.Equal(t, entry, view.Variants[0].Topology.Devices[0].SignIn[0], "the view given in is not changed")
}
