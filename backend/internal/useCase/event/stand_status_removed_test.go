package event

import (
	"testing"

	"github.com/stretchr/testify/assert"

	eventStandModel "github.com/cybericebox/platform/backend/internal/model/eventStand"
	labBindingModel "github.com/cybericebox/platform/backend/internal/model/labBinding"
)

func TestStandStatusFollowsRemovedLabs(t *testing.T) {
	gone := []labBindingModel.Readiness{labBindingModel.ReadinessDestroyed, labBindingModel.ReadinessDestroyed}
	status, reason := standStatusAfterRemoval(eventStandModel.StatusCreating, "waiting", gone)
	assert.Equal(t, eventStandModel.StatusRemoved, status)
	assert.Empty(t, reason)

	// One lab left, or none at all: the stored status stays.
	status, reason = standStatusAfterRemoval(eventStandModel.StatusCreating, "waiting",
		[]labBindingModel.Readiness{labBindingModel.ReadinessDestroyed, labBindingModel.ReadinessPending})
	assert.Equal(t, eventStandModel.StatusCreating, status)
	assert.Equal(t, "waiting", reason)
	status, _ = standStatusAfterRemoval(eventStandModel.StatusCreating, "", nil)
	assert.Equal(t, eventStandModel.StatusCreating, status)
}
