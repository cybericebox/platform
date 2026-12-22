package exercise

import (
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/assert"

	exerciseModel "github.com/cybericebox/backend/internal/model/exercise"
)

func TestAssignItemIDsAreRandom(t *testing.T) {
	kept := uuid.Must(uuid.NewV4())
	answer := exerciseModel.AnswerCheck{Options: []exerciseModel.AnswerOption{
		{ID: kept}, {ID: uuid.Must(uuid.NewV7())}, {},
	}}
	assignItemIDs(&answer)
	assert.Equal(t, kept, answer.Options[0].ID)
	for _, option := range answer.Options {
		assert.Equal(t, uuid.V4, option.ID.Version())
	}
}
