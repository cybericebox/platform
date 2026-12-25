// Package exerciseformat holds the description of the module document format as one plain text per language: what the
// catalog guide gives "for a language model" and what the assistant of the brain receives. It is data only and imports
// nothing of the platform.
package exerciseformat

import (
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
)

// The languages of the text.
const (
	LangUK = "uk"
	LangEN = "en"
)

var (
	//go:embed guide.uk.txt
	guideUK string
	//go:embed guide.en.txt
	guideEN string
)

// Language is the language a text is given in for a requested one: English when asked for, else Ukrainian.
func Language(lang string) string {
	if lang == LangEN {
		return LangEN
	}
	return LangUK
}

// Guide is the description of the format in the language of Language(lang).
func Guide(lang string) string {
	if Language(lang) == LangEN {
		return guideEN
	}
	return guideUK
}

// Version is a short hash of Guide(lang): it changes whenever the text does.
func Version(lang string) string {
	sum := sha256.Sum256([]byte(Guide(lang)))
	return hex.EncodeToString(sum[:8])
}
