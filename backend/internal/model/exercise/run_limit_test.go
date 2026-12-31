package exerciseModel

import (
	"testing"
	"time"
)

func TestRunLimit(t *testing.T) {
	t.Parallel()
	// The same cases as exercises/src/lib/runLimit.test.ts.
	for _, c := range []struct{ expected, max, want int }{
		{0, 480, 0}, {-5, 480, 0}, {1, 480, 15}, {10, 480, 15}, {11, 480, 20}, {30, 480, 45}, {39, 480, 60},
		{40, 480, 60}, {41, 480, 75}, {60, 480, 90}, {70, 480, 105}, {90, 480, 135}, {400, 480, 480},
		{90, 120, 120}, {90, 0, 135},
	} {
		got := RunLimit(c.expected, 0, time.Duration(c.max)*time.Minute)
		if want := time.Duration(c.want) * time.Minute; got != want {
			t.Errorf("RunLimit(%d, %d min) = %s, want %s", c.expected, c.max, got, want)
		}
	}
	// Another factor of the platform, in tenths.
	for _, c := range []struct{ expected, factor, want int }{{40, 10, 40}, {40, 11, 45}, {40, 20, 90}, {40, 50, 210}, {10, 17, 20}} {
		if got := RunLimit(c.expected, c.factor, 0); got != time.Duration(c.want)*time.Minute {
			t.Errorf("RunLimit(%d, factor %d) = %s, want %d min", c.expected, c.factor, got, c.want)
		}
	}
}
