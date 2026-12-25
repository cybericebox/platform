package exercise_test

import (
	"testing"

	"github.com/stretchr/testify/require"
)

// start_after is written by names: a device may wait for one written below it, the export writes the names back, and a
// name no single device has is refused like a connection's.
func TestStartAfterByName(t *testing.T) {
	document := func(after string) []byte {
		return []byte(`{"schema":"cib-exercise/2.0","exercise":{"name":"Order"},"versions":[{"variants":[{"tasks":[{"name":"task"}],"topology":{"devices":[
			{"name":"web","type":"node","start_after":` + after + `},{"name":"db","type":"node"}]}}]}]}`)
	}
	parsed, err := importDocument(t, document(`["db"]`))
	require.NoError(t, err)
	devices := parsed.Versions[0].Variants[0].Topology.Devices
	require.Equal(t, devices[1].ID, devices[0].StartAfter[0])

	parsed.Versions[0].ID = exportID(950)
	exported := exportedDocument(t, exportVersions(t, parsed.Versions, richMedia()))
	require.Contains(t, string(exported), `"start_after"`)
	again, err := importDocument(t, exported)
	require.NoError(t, err)
	devices = again.Versions[0].Variants[0].Topology.Devices
	require.Equal(t, devices[1].ID, devices[0].StartAfter[0])

	_, err = importDocument(t, document(`["nobody"]`))
	require.Error(t, err)
}
