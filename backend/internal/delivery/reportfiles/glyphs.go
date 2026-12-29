package reportfiles

import (
	"strings"
	"sync"

	"golang.org/x/image/font/sfnt"
)

var platformFont = sync.OnceValues(func() (*sfnt.Font, error) { return sfnt.Parse(fontRegular) })

// clean drops the signs the font of the platform has no picture for (an emoji in a team's name) and the space they
// leave behind, so that nothing is drawn as a question mark. The tables of the archive keep the names as they are.
func clean(s string) string {
	font, err := platformFont()
	if err != nil {
		return s
	}
	var buf sfnt.Buffer
	kept := strings.Map(func(r rune) rune {
		switch r {
		case ' ', '\t', '\n', '\r', '\u00a0':
			return r
		}
		if index, err := font.GlyphIndex(&buf, r); err != nil || index == 0 {
			return -1
		}
		return r
	}, s)
	if kept == s {
		return s
	}
	if kept = strings.Join(strings.Fields(kept), " "); kept == "" {
		return "—"
	}
	return kept
}
