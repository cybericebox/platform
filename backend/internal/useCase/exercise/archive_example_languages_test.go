package exercise_test

import (
	"regexp"
	"strings"
	"testing"
	"unicode"

	"github.com/stretchr/testify/require"

	exercise "github.com/cybericebox/platform/backend/internal/useCase/exercise"
	"github.com/cybericebox/platform/backend/pkg/exerciseformat"
)

var lineShape = regexp.MustCompile(`^\s*(?:- )?(?:[A-Za-z0-9_]+:)?`)

func cyrillic(s string) bool {
	return strings.ContainsFunc(s, func(r rune) bool { return unicode.Is(unicode.Cyrillic, r) })
}

// sameShape: the English copy has the lines of the Ukrainian one, each with the same indent and key.
func sameShape(t *testing.T, name, uk, en string) {
	t.Helper()
	ukLines, enLines := strings.Split(uk, "\n"), strings.Split(en, "\n")
	require.Len(t, enLines, len(ukLines), name)
	for i := range ukLines {
		require.Equal(t, lineShape.FindString(ukLines[i]), lineShape.FindString(enLines[i]), "%s line %d", name, i+1)
		require.Equal(t, strings.Contains(ukLines[i], "# обовʼязкове."), strings.Contains(enLines[i], "# required."), "%s line %d", name, i+1)
		require.Equal(t, strings.Contains(ukLines[i], "# можна пропустити."), strings.Contains(enLines[i], "# optional."), "%s line %d", name, i+1)
	}
}

// Whoever reads the site in English gets the examples without a Ukrainian word, built the same way.
func TestExamplesInEnglish(t *testing.T) {
	ukYAML, _, err := exercise.ExampleDocuments("uk")
	require.NoError(t, err)
	enYAML, enJSON, err := exercise.ExampleDocuments("en")
	require.NoError(t, err)
	sameShape(t, "example", ukYAML, enYAML)
	require.False(t, cyrillic(enYAML), "the YAML has Ukrainian left")
	require.False(t, cyrillic(enJSON), "the JSON has Ukrainian left")

	uk, en := exerciseformat.ExamplesIn("uk"), exerciseformat.ExamplesIn("en")
	require.Len(t, en, len(uk))
	for i := range uk {
		sameShape(t, uk[i].Name, uk[i].Text, en[i].Text)
		require.False(t, cyrillic(en[i].Text), "%s has Ukrainian left", en[i].Name)
		require.Equal(t, uk[i].TitleUK, en[i].TitleUK)
	}
}
