package eventModel_test

import "time"

// partEnd is the end of a part, which may be absent.
func partEnd(at time.Time) *time.Time { return &at }
