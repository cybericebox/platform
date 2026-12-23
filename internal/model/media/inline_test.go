package mediaModel

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestInlineTypeTakesWebVTT(t *testing.T) {
	for _, head := range []string{"WEBVTT", "WEBVTT\n\n", "WEBVTT - lecture", "\xef\xbb\xbfWEBVTT\r\n"} {
		if got, ok := InlineType([]byte(head)); !ok || got != "text/vtt" {
			t.Fatalf("%q = %q, %v", head, got, ok)
		}
	}
	for _, head := range []string{"WEBVTTX", "webvtt\n", " WEBVTT", "<svg>"} {
		if got, ok := InlineType([]byte(head)); ok {
			t.Fatalf("%q = %q", head, got)
		}
	}
}

func TestInlineTypeReadsTheContent(t *testing.T) {
	for name, c := range map[string]struct{ head, want string }{
		"png":  {"\x89PNG\r\n\x1a\n....", "image/png"},
		"jpeg": {"\xff\xd8\xff\xe0....", "image/jpeg"},
		"gif":  {"GIF89a....", "image/gif"},
		"webp": {"RIFF\x00\x00\x00\x00WEBPVP8 ", "image/webp"},
		"mp4":  {"\x00\x00\x00\x20ftypisom\x00\x00", "video/mp4"},
		"webm": {"\x1a\x45\xdf\xa3\x01\x00\x42\x82\x84webm", "video/webm"},
	} {
		got, ok := InlineType([]byte(c.head))
		require.True(t, ok, name)
		require.Equal(t, c.want, got, name)
	}
	for name, head := range map[string]string{
		"svg":      "<svg xmlns='http://www.w3.org/2000/svg' onload='alert(1)'/>",
		"html":     "<!doctype html><script>alert(1)</script>",
		"pdf":      "%PDF-1.7",
		"heic":     "\x00\x00\x00\x20ftypheic\x00\x00",
		"matroska": "\x1a\x45\xdf\xa3\x01\x00\x42\x82\x88matroska",
		"empty":    "",
		"short":    "RIFF",
	} {
		_, ok := InlineType([]byte(head))
		require.False(t, ok, name)
	}
}
