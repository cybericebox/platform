package eventExerciseModel

import (
	"bytes"
	"hash/fnv"
	"slices"
	"time"

	"github.com/gofrs/uuid"
)

// OrderedActive is the active attachments as the participant list shows them: by their place, then by when they were added.
func OrderedActive(all []EventExercise) []uuid.UUID {
	active := make([]EventExercise, 0, len(all))
	for _, one := range all {
		if one.Status == StatusActive {
			active = append(active, one)
		}
	}
	slices.SortFunc(active, func(a, b EventExercise) int {
		if a.SortOrder != b.SortOrder {
			return int(a.SortOrder - b.SortOrder)
		}
		if c := a.CreatedAt.Compare(b.CreatedAt); c != 0 {
			return c
		}
		return bytes.Compare(a.ID[:], b.ID[:])
	})
	ids := make([]uuid.UUID, len(active))
	for i, one := range active {
		ids[i] = one.ID
	}
	return ids
}

// OrderVersion is the version of an order of the big tasks, in the form the version of a setting takes (ETag and
// If-Match). No row keeps a moment for the order, so it is made of the order itself: another order, or another set of big
// tasks, is another version.
func OrderVersion(ids []uuid.UUID) time.Time {
	h := fnv.New64a()
	for _, id := range ids {
		_, _ = h.Write(id[:])
	}
	return time.UnixMicro(int64(h.Sum64()>>11) + 1).UTC()
}
