package exerciseformat_test

import (
	"encoding/json"
	"os"
	"regexp"
	"strconv"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	exerciseModel "github.com/cybericebox/backend/internal/model/exercise"
	"github.com/cybericebox/backend/pkg/exerciseformat"
)

const schemaFile = "../../testdata/brain/schema/cib-exercise-2.0.schema.json"

// notForAuthors are the names of the schema the text leaves out on purpose, each with its reason.
var notForAuthors = map[string]string{
	// The schema is generated from the Go struct, which has no JSON name here; the document key is "after" (the model
	// writes and reads it itself), and the text names that one.
	"After": "a Go field name, the document key is after",
	// The inside of an editor document: the text tells the author to write plain strings instead.
	"children": "editor document internals",
}

var languages = []string{exerciseformat.LangUK, exerciseformat.LangEN}

// schemaWords are every property name and every string value of an enum or a const of the schema.
func schemaWords(t *testing.T) []string {
	t.Helper()
	raw, err := os.ReadFile(schemaFile)
	require.NoError(t, err)
	var doc any
	require.NoError(t, json.Unmarshal(raw, &doc))
	seen := map[string]bool{}
	var words []string
	add := func(value any) {
		if word, ok := value.(string); ok && word != "" && !seen[word] {
			seen[word] = true
			words = append(words, word)
		}
	}
	var walk func(any)
	walk = func(value any) {
		switch node := value.(type) {
		case map[string]any:
			if properties, ok := node["properties"].(map[string]any); ok {
				for name := range properties {
					add(name)
				}
			}
			if values, ok := node["enum"].([]any); ok {
				for _, v := range values {
					add(v)
				}
			}
			add(node["const"])
			for _, child := range node {
				walk(child)
			}
		case []any:
			for _, child := range node {
				walk(child)
			}
		}
	}
	walk(doc)
	return words
}

// names says whether the text holds the word on its own, not as a part of a longer one.
func names(text, word string) bool {
	return regexp.MustCompile(`(^|[^A-Za-z0-9_])` + regexp.QuoteMeta(word) + `($|[^A-Za-z0-9_])`).MatchString(text)
}

func TestGuideNamesTheWholeSchema(t *testing.T) {
	words := schemaWords(t)
	require.Greater(t, len(words), 150, "the schema was not read")
	for _, lang := range languages {
		text := exerciseformat.Guide(lang)
		var missing []string
		for _, word := range words {
			if _, skipped := notForAuthors[word]; !skipped && !names(text, word) {
				missing = append(missing, word)
			}
		}
		assert.Empty(t, missing, "%s: keys and values of the schema the text does not name", lang)
	}
}

func TestGuideStatesTheLimitsOfTheModel(t *testing.T) {
	limits := exerciseModel.Limits()
	kib := func(bytes int) string { return n(bytes >> 10) }
	// Each fragment is written the same way in both languages: a name next to the number, or a range.
	both := []string{
		"name: " + n(limits.NameMin) + "–" + n(limits.NameMax),
		"weight?: 1–" + n(limits.VariantWeight),
		"host: 2–254",
		"GigabitEthernet0/48",
		"vm-medium",
		exerciseModel.DefaultConsoleCommand,
		exerciseModel.SerialPathPrefix,
		limits.KeyPattern,
	}
	perLanguage := map[string][]int{}
	for _, lang := range languages {
		perLanguage[lang] = []int{
			limits.Description, limits.Tags, limits.Tag, limits.HintsMax, limits.HintBytes, limits.ContentBlocks, limits.BlockLabel,
			limits.Values, limits.TextRunes, limits.InputHint, limits.Accept, limits.Pattern, limits.ChoicesMax, limits.MatchRight,
			limits.OptionRunes, limits.MatchItemRunes, limits.Requires, limits.Conditions, limits.ExpectationBytes, limits.CustomRunBytes,
			exerciseModel.MaxLabGateways, exerciseModel.MaxDeviceNameLen, exerciseModel.MaxDeviceEnvVars, exerciseModel.MaxEnvValueBytes,
			exerciseModel.MaxBootstrapFiles, exerciseModel.MaxVariables, exerciseModel.MaxVariableValueBytes, exerciseModel.MaxCommandEntries,
			exerciseModel.MaxArgsEntries, exerciseModel.MaxConsolePorts, exerciseModel.MaxSerialPorts, exerciseModel.MaxConsoleCablesPerLab,
			exerciseModel.MaxVMDiskSizeGiB, exerciseModel.MaxVMInterfaces, exerciseModel.MaxOpponents, exerciseModel.MaxDefenderCredentials,
			exerciseModel.MaxDirectoryEntries, exerciseModel.MaxRequestPathBytes,
		}
	}
	for _, lang := range languages {
		text := exerciseformat.Guide(lang)
		for _, fragment := range both {
			assert.Contains(t, text, fragment, lang)
		}
		for _, limit := range perLanguage[lang] {
			assert.True(t, names(text, n(limit)), "%s: the limit %d is not stated", lang, limit)
		}
		for _, size := range []int{limits.ContentBytes, exerciseModel.MaxNarrativeBytes, exerciseModel.MaxBootstrapContentBytes, exerciseModel.MaxBootstrapFileBytes, exerciseModel.MaxBootstrapDeviceBytes} {
			assert.True(t, names(text, kib(size)), "%s: the size %s KiB is not stated", lang, kib(size))
		}
		for _, kind := range exerciseModel.ObservationKinds {
			assert.True(t, names(text, string(kind)), "%s: the state check %s is not named", lang, kind)
		}
	}
}

func TestGuideLanguagesMatch(t *testing.T) {
	section := regexp.MustCompile(`(?m)^=== .+ ===$`)
	uk, en := exerciseformat.Guide(exerciseformat.LangUK), exerciseformat.Guide(exerciseformat.LangEN)
	assert.Len(t, section.FindAllString(en, -1), len(section.FindAllString(uk, -1)))
	assert.NotContains(t, uk+en, "(infrastruktura)")
	// The one Ukrainian text the English one quotes: the suffix an import gives a taken name.
	assert.NotRegexp(t, `\p{Cyrillic}`, strings.ReplaceAll(en, "(імпорт N)", ""))
	for lang, rules := range map[string]string{"uk": "=== ПРАВИЛА ГЕНЕРАТОРА ===", "en": "=== GENERATOR RULES ==="} {
		_, after, found := strings.Cut(exerciseformat.Guide(lang), rules)
		require.True(t, found, lang)
		list, _, _ := strings.Cut(after, "===")
		for i := 1; i <= 22; i++ {
			assert.Contains(t, list, n(i)+" ", "%s: rule %d", lang, i)
		}
	}
}

func TestSections(t *testing.T) {
	uk, en := exerciseformat.Sections(exerciseformat.LangUK), exerciseformat.Sections(exerciseformat.LangEN)
	// The names another program asks for, each with its heading in English: a moved or renamed heading shows here.
	expected := [][2]string{
		{"purpose", "PURPOSE"}, {"terms", "TERMS"}, {"document", "DOCUMENT"}, {"tasks", "TASKS (tasks[])"},
		{"answers", "ANSWERS (check.answer)"}, {"state-check", "STATE CHECK (check.state)"}, {"hints", "HINTS"}, {"notes", "NOTES"},
		{"variants", "VARIANTS"}, {"topology", "TOPOLOGY"}, {"network", "NETWORK"}, {"opponents-defender", "OPPONENTS AND DEFENDER"}, {"images", "IMAGES"},
		{"archive", "ARCHIVE"}, {"publishing", "PUBLISHING"}, {"generator-rules", "GENERATOR RULES"},
		{"recommendations", "RECOMMENDATIONS"}, {"errors", "ERRORS"},
	}
	got := make([][2]string, len(en))
	for i, section := range en {
		got[i] = [2]string{section.Name, section.Title}
	}
	assert.Equal(t, expected, got)
	require.Len(t, uk, len(en))
	for i := range uk {
		assert.Equal(t, en[i].Name, uk[i].Name)
		assert.NotEmpty(t, uk[i].Title)
		// The same section in both languages names the same document keys.
		for _, key := range []string{"(tasks[])", "(check.answer)", "(check.state)"} {
			assert.Equal(t, strings.HasSuffix(en[i].Title, key), strings.HasSuffix(uk[i].Title, key), en[i].Name)
		}
	}
	for lang, sections := range map[string][]exerciseformat.Section{"uk": uk, "en": en} {
		texts := make([]string, len(sections))
		for i, section := range sections {
			texts[i] = section.Text
			assert.Contains(t, section.Text, section.Title, "%s %s", lang, section.Name)
			assert.NotContains(t, section.Text, "\n=== ", "%s %s", lang, section.Name)
		}
		assert.Equal(t, exerciseformat.Guide(lang), strings.Join(texts, "\n\n")+"\n", lang)
	}
}

func TestGuideNamesEveryExample(t *testing.T) {
	for _, lang := range languages {
		for _, example := range exerciseformat.Examples() {
			assert.True(t, names(strings.ReplaceAll(exerciseformat.Guide(lang), "-", "_"), strings.ReplaceAll(example.Name, "-", "_")), "%s: the example %s is not named", lang, example.Name)
		}
	}
}

func TestLanguageAndVersion(t *testing.T) {
	assert.Equal(t, exerciseformat.Guide("uk"), exerciseformat.Guide(""))
	assert.Equal(t, exerciseformat.Guide("uk"), exerciseformat.Guide("de"))
	assert.NotEqual(t, exerciseformat.Guide("uk"), exerciseformat.Guide("en"))
	assert.Len(t, exerciseformat.Version("uk"), 16)
	assert.NotEqual(t, exerciseformat.Version("uk"), exerciseformat.Version("en"))
}

func n(i int) string { return strconv.Itoa(i) }
