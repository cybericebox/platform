package mediaModel

import (
	"bytes"
	"io"
)

// Shown is a stored file opened to be shown inside a page rather than saved (a picture or film of a theory task): a
// route that both saves and shows files answers it with byte ranges.
type Shown struct{ io.ReadSeekCloser }

// InlineHeadBytes is how much of a file InlineType looks at.
const InlineHeadBytes = 64

// InlineType is the media type a browser may show inside a page, read from the first bytes of the content (never from
// the name or the type the uploader gave): PNG, JPEG, GIF, WebP, MP4, WebM and WebVTT. Everything else, SVG included, is ok=false
// and is only ever downloaded.
func InlineType(head []byte) (contentType string, ok bool) {
	switch {
	case bytes.HasPrefix(head, []byte("\x89PNG\r\n\x1a\n")):
		return "image/png", true
	case bytes.HasPrefix(head, []byte{0xff, 0xd8, 0xff}):
		return "image/jpeg", true
	case bytes.HasPrefix(head, []byte("GIF87a")) || bytes.HasPrefix(head, []byte("GIF89a")):
		return "image/gif", true
	case len(head) >= 12 && string(head[:4]) == "RIFF" && string(head[8:12]) == "WEBP":
		return "image/webp", true
	case len(head) >= 12 && string(head[4:8]) == "ftyp" && isMP4Brand(string(head[8:12])):
		return "video/mp4", true
	case bytes.HasPrefix(head, []byte{0x1a, 0x45, 0xdf, 0xa3}) && bytes.Contains(head, []byte("webm")):
		// EBML with the WebM document type; a Matroska file of another type is not shown.
		return "video/webm", true
	case isWebVTT(head):
		return "text/vtt", true
	}
	return "", false
}

// isWebVTT: the signature of a subtitle file, a byte order mark before it allowed, alone on its line or followed by a
// space and a title.
func isWebVTT(head []byte) bool {
	rest, found := bytes.CutPrefix(bytes.TrimPrefix(head, []byte{0xef, 0xbb, 0xbf}), []byte("WEBVTT"))
	return found && (len(rest) == 0 || bytes.ContainsRune([]byte(" \t\r\n"), rune(rest[0])))
}

// isMP4Brand keeps the MP4 video brands: the same box starts HEIC and AVIF pictures and QuickTime films.
func isMP4Brand(brand string) bool {
	switch brand {
	case "isom", "iso2", "iso4", "iso5", "iso6", "mp41", "mp42", "avc1", "M4V ", "dash":
		return true
	}
	return false
}
