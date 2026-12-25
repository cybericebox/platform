package exerciseModel_test

import (
	"errors"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

func TestStartOrderIsCheckedAtPublication(t *testing.T) {
	node := func(name string) exerciseModel.Device {
		return exerciseModel.Device{ID: uuid.Must(uuid.NewV7()), Name: name, Type: exerciseModel.DeviceTypeNode}
	}
	web, db, cache := node("web"), node("db"), node("cache")
	hub := exerciseModel.Device{ID: uuid.Must(uuid.NewV7()), Name: "hub", Type: exerciseModel.DeviceTypeHub}
	many := make([]uuid.UUID, exerciseModel.MaxStartAfter+1)
	for i := range many {
		many[i] = uuid.Must(uuid.NewV7())
	}
	reasons := func(devices ...exerciseModel.Device) []string {
		version := exerciseModel.ExerciseVersion{Variants: []exerciseModel.Variant{{Topology: exerciseModel.Topology{Devices: devices}}}}
		var out []string
		for failure := range version.PublishFailures() {
			if errors.Is(failure, exerciseModel.ErrStartOrderInvalid.Err()) {
				out = append(out, publicContext(t, failure)["reason"].(string))
			}
		}
		return out
	}
	after := func(device exerciseModel.Device, ids ...uuid.UUID) exerciseModel.Device {
		device.StartAfter = ids
		return device
	}

	require.Empty(t, reasons(after(web, db.ID, cache.ID), after(db, cache.ID), cache))
	require.Equal(t, []string{"self"}, reasons(after(web, web.ID)))
	require.Equal(t, []string{"unknown"}, reasons(after(web, uuid.Must(uuid.NewV7()))))
	require.Equal(t, []string{"repeated"}, reasons(after(web, db.ID, db.ID), db))
	require.Equal(t, []string{"not_node"}, reasons(after(web, hub.ID), hub))
	require.Equal(t, []string{"not_node"}, reasons(after(hub, web.ID), web))
	require.Equal(t, []string{"cycle"}, reasons(after(web, db.ID), after(db, cache.ID), after(cache, web.ID)))
	require.Contains(t, reasons(after(web, many...)), "too_many")
}
