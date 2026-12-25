package pagination

import (
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"
)

func TestSortCursorBelongsToItsSort(t *testing.T) {
	c := SortCursor{By: "team", Desc: true, Key: "їжаки", ID: uuid.Must(uuid.NewV7())}
	got, err := DecodeSortCursor(c.Encode(), "team", true)
	require.NoError(t, err)
	require.Equal(t, c, *got)

	first, err := DecodeSortCursor("", "team", true)
	require.NoError(t, err)
	require.Nil(t, first)

	for name, raw := range map[string]string{"another column": c.Encode(), "not a cursor": "!!", "a dispatch id": uuid.Must(uuid.NewV7()).String()} {
		_, err = DecodeSortCursor(raw, "time", true)
		require.ErrorIs(t, err, ErrInvalidCursor, name)
	}
	_, err = DecodeSortCursor(c.Encode(), "team", false)
	require.ErrorIs(t, err, ErrInvalidCursor, "another direction")
}
