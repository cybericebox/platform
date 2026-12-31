package exercise

import (
	"context"
	"testing"
	"time"

	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

func TestLimitedReplacesOnlyAnUnchosenLease(t *testing.T) {
	t.Parallel()
	uc := &ExerciseUseCase{settings: nil}
	uc.flagConfig.TestDeployTTLMax = 2 * time.Hour
	ctx := context.Background()
	for _, c := range []struct {
		name     string
		chosen   time.Duration
		expected int
		want     time.Duration
	}{
		{"no estimate keeps the platform's lease", 0, 0, time.Hour},
		{"an estimate gives the limit", 0, 40, exerciseModel.RunLimit(40, 0, 2*time.Hour)},
		{"the longest run caps it", 0, 400, 2 * time.Hour},
		{"a length asked for is kept", time.Hour, 40, time.Hour},
	} {
		if got := uc.limited(ctx, time.Hour, c.chosen, c.expected); got != c.want {
			t.Errorf("%s: %s, want %s", c.name, got, c.want)
		}
	}
}
