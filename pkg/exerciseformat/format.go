// Package exerciseformat holds the description of the module document format as one plain text per language: what the
// catalog guide gives "for a language model" and what the assistant of the brain receives. It is data only and imports
// nothing of the platform.
package exerciseformat

import (
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"strings"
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

// Section is one part of the text. Name is the same in every language; Title is the heading; Text starts with the
// heading line and reads on its own.
type Section struct {
	Name  string
	Title string
	Text  string
}

// sectionNames are the names of the sections in the order of the text. The text before the first heading is the first.
var sectionNames = []string{
	"purpose", "terms", "document", "tasks", "answers", "state-check", "hints", "notes", "variants", "topology",
	"network", "opponents-defender", "images", "archive", "publishing", "generator-rules", "recommendations", "errors",
}

const (
	headingStart = "=== "
	headingEnd   = " ==="
	between      = "\n\n"
)

// Sections is the text of Language(lang) part by part, in a stable order.
func Sections(lang string) []Section {
	text := guideUK
	if Language(lang) == LangEN {
		text = guideEN
	}
	parts := strings.Split(strings.TrimRight(text, "\n"), between+headingStart)
	sections := make([]Section, len(parts))
	for i, part := range parts {
		var title string
		if i == 0 {
			// The opening has no heading line: its first word, before the colon, titles it.
			title, _, _ = strings.Cut(part, ":")
		} else {
			part = headingStart + part
			title, _, _ = strings.Cut(strings.TrimPrefix(part, headingStart), headingEnd)
		}
		name := ""
		if i < len(sectionNames) {
			name = sectionNames[i]
		}
		sections[i] = Section{Name: name, Title: title, Text: strings.TrimRight(part, "\n")}
	}
	return sections
}

// Guide is the description of the format in the language of Language(lang): the sections one after another.
func Guide(lang string) string {
	sections := Sections(lang)
	texts := make([]string, len(sections))
	for i, section := range sections {
		texts[i] = section.Text
	}
	return strings.Join(texts, between) + "\n"
}

// Version is a short hash of Guide(lang): it changes whenever the text does.
func Version(lang string) string {
	sum := sha256.Sum256([]byte(Guide(lang)))
	return hex.EncodeToString(sum[:8])
}
