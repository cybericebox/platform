package media

import (
	"bytes"
	"io"
	"testing"

	"github.com/stretchr/testify/require"
)

// The stream of a range opens the store once, at the position asked for.
func TestSeekStreamOpensTheStoreAtThePosition(t *testing.T) {
	data := []byte("0123456789")
	var opened []int64
	s := &seekStream{size: int64(len(data)), open: func(offset int64) (io.ReadCloser, error) {
		opened = append(opened, offset)
		return io.NopCloser(bytes.NewReader(data[offset:])), nil
	}}
	end, err := s.Seek(0, io.SeekEnd)
	require.NoError(t, err)
	require.EqualValues(t, 10, end)
	_, err = s.Seek(4, io.SeekStart)
	require.NoError(t, err)
	require.Empty(t, opened, "a seek alone reads nothing")
	got, err := io.ReadAll(s)
	require.NoError(t, err)
	require.Equal(t, "456789", string(got))
	require.Equal(t, []int64{4}, opened)
	_, err = s.Seek(0, io.SeekStart)
	require.NoError(t, err)
	got, err = io.ReadAll(s)
	require.NoError(t, err)
	require.Equal(t, data, got)
	require.NoError(t, s.Close())
}
