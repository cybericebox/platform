package exerciseModel

import (
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/assert"
)

func TestAssignItemIDsAreRandom(t *testing.T) {
	kept := uuid.Must(uuid.NewV4())
	answer := AnswerCheck{Options: []AnswerOption{
		{ID: kept}, {ID: uuid.Must(uuid.NewV7())}, {},
	}}
	assignItemIDs(&answer)
	assert.Equal(t, kept, answer.Options[0].ID)
	for _, option := range answer.Options {
		assert.Equal(t, uuid.V4, option.ID.Version())
	}
}
