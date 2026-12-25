package exercise

import (
	"bytes"
	"encoding/json"
	"image"
	"image/png"
	"reflect"
	"strings"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	exerciseModel "github.com/cybericebox/backend/internal/model/exercise"
)

func pngBytes(t *testing.T) []byte {
	t.Helper()
	var buffer bytes.Buffer
	if err := png.Encode(&buffer, image.NewRGBA(image.Rect(0, 0, 4, 4))); err != nil {
		t.Fatal(err)
	}
	return buffer.Bytes()
}

const narrativeDocument = `{"schema":"cib-exercise/1.0","exercise":{"name":"Incident day"},"versions":[{"status":"draft",
 "narrative":{"cover":"cover.png","story":{"root":{"type":"root","children":[]}}},
 "variants":[{"tasks":[
   {"name":"Report","difficulty":"easy","check":{"answer":{"type":"text","values":["0a1b"],"input_hint":"the hash of the recording"}}},
   {"name":"Findings","difficulty":"easy","check":{"answer":{"type":"text","values":["done"]}}},
   {"name":"Flag","difficulty":"easy","check":{"answer":{"type":"flag","values":["ICE{x}"]}}}
 ]}]}]}`

func TestImportReadsTextChecksAndTheNarrative(t *testing.T) {
	cover := pngBytes(t)
	doc := mustDecodeV2(t, narrativeDocument)
	parsed, err := toParsed(doc, map[string][]byte{"cover.png": cover})
	if err != nil {
		t.Fatalf("toParsed: %v", err)
	}
	version := parsed.Versions[0]
	tasks := version.Variants[0].Tasks
	if a := tasks[0].Check.Answer; a == nil || len(a.Values) != 1 || a.InputHint != "the hash of the recording" {
		t.Fatalf("task 1 check = %+v", tasks[0].Check)
	}
	if a := tasks[1].Check.Answer; a == nil || len(a.Values) != 1 {
		t.Fatalf("task 2 check = %+v", tasks[1].Check)
	}
	if tasks[2].Check.Kind() != "answer" {
		t.Fatalf("task 3 check = %+v", tasks[2].Check)
	}
	n := version.Narrative
	if n.CoverFileID == nil || len(n.Story) == 0 {
		t.Fatalf("narrative = %+v", n)
	}
	meta, ok := parsed.FileMeta[*n.CoverFileID]
	if !ok || meta.ContentType != "image/png" {
		t.Fatalf("cover file meta = %+v, want the type read from the bytes", meta)
	}
	if err = version.ValidateStructure(); err != nil {
		t.Fatalf("the document is valid: %v", err)
	}
}

func TestExportWritesWhatImportReadsOfTextChecksAndTheNarrative(t *testing.T) {
	cover := pngBytes(t)
	parsed, err := toParsed(mustDecodeV2(t, narrativeDocument), map[string][]byte{"cover.png": cover})
	if err != nil {
		t.Fatal(err)
	}
	version := parsed.Versions[0]
	paths := map[uuid.UUID]string{*version.Narrative.CoverFileID: "files/v1/cover/cover.png"}
	out, err := buildV2DocumentWithImages(parsed.Exercise, parsed.Versions, paths, nil)
	if err != nil {
		t.Fatalf("export: %v", err)
	}
	again, err := decodeArchiveV2(out)
	if err != nil {
		t.Fatalf("decode the export: %v", err)
	}
	if again.Versions[0].Narrative == nil || again.Versions[0].Narrative.Cover != "files/v1/cover/cover.png" {
		t.Fatalf("the export lost the cover: %+v", again.Versions[0].Narrative)
	}
	reparsed, err := toParsed(again, map[string][]byte{"files/v1/cover/cover.png": cover})
	if err != nil {
		t.Fatalf("import the export: %v", err)
	}
	got := reparsed.Versions[0]
	if string(got.Narrative.Story) != string(version.Narrative.Story) {
		t.Fatalf("narrative changed on the way: %+v vs %+v", got.Narrative, version.Narrative)
	}
	for i := range version.Variants[0].Tasks {
		want, have := version.Variants[0].Tasks[i].Check, got.Variants[0].Tasks[i].Check
		if !reflect.DeepEqual(want, have) {
			t.Fatalf("task %d check changed: %+v vs %+v", i+1, have, want)
		}
	}
}

func TestTheFilesOfAModuleTravelThroughImportAndExport(t *testing.T) {
	document := `{"schema":"cib-exercise/2.0","exercise":{"name":"Incident day"},"versions":[{"narrative":{"files":[{"file":"files/map.txt","name":"network.txt"}]},
	 "variants":[{"tasks":[{"name":"Flag","difficulty":"easy","check":{"answer":{"type":"flag","values":["ICE{x}"]}}}]}]}]}`
	body := []byte("10.0.0.1 gateway")
	parsed, err := toParsed(mustDecodeV2(t, document), map[string][]byte{"files/map.txt": body})
	require.NoError(t, err)
	version := parsed.Versions[0]
	require.Len(t, version.Narrative.Files, 1)
	file := version.Narrative.Files[0]
	require.Equal(t, "network.txt", file.Name)
	require.Contains(t, version.FileIDs(), file.FileID, "the file is referenced, so it is kept")

	out, err := buildV2DocumentWithImages(parsed.Exercise, parsed.Versions, map[uuid.UUID]string{file.FileID: "files/v1/shared/network.txt"}, nil)
	require.NoError(t, err)
	again, err := decodeArchiveV2(out)
	require.NoError(t, err)
	require.Equal(t, "cib-exercise/2.0", again.Schema, "files of a module need 2.0")
	reparsed, err := toParsed(again, map[string][]byte{"files/v1/shared/network.txt": body})
	require.NoError(t, err)
	require.Equal(t, "network.txt", reparsed.Versions[0].Narrative.Files[0].Name)

	_, err = decodeArchiveV2([]byte(strings.Replace(document, "cib-exercise/2.0", "cib-exercise/1.0", 1)))
	require.Error(t, err, "1.0 has no files of a module")
}

func TestImportRefusesABadNarrativeOrCheck(t *testing.T) {
	for _, tc := range []struct {
		name  string
		doc   string
		files map[string][]byte
	}{
		{"cover is not a picture", `{"schema":"cib-exercise/1.0","exercise":{"name":"x"},"versions":[{"narrative":{"cover":"cover.png"},"variants":[]}]}`,
			map[string][]byte{"cover.png": []byte("not a picture")}},
		{"cover file is missing", `{"schema":"cib-exercise/1.0","exercise":{"name":"x"},"versions":[{"narrative":{"cover":"missing.png"},"variants":[]}]}`, nil},
		{"substitution in the story", `{"schema":"cib-exercise/1.0","exercise":{"name":"x"},"versions":[{"narrative":{"story":{"root":{"text":"{{task.a}}"}}},"variants":[]}]}`, nil},
		{"story is a number", `{"schema":"cib-exercise/1.0","exercise":{"name":"x"},"versions":[{"narrative":{"story":42},"variants":[]}]}`, nil},
		{"story with an unknown placeholder", `{"schema":"cib-exercise/1.0","exercise":{"name":"x"},"versions":[{"narrative":{"story":"look at {{nothing}}"},"variants":[]}]}`, nil},
		{"two kinds of check", `{"schema":"cib-exercise/1.0","exercise":{"name":"x"},"versions":[{"variants":[{"tasks":[{"name":"t","check":{"state":{"conditions":[]},"answer":{"type":"text"}}}]}]}]}`, nil},
	} {
		t.Run(tc.name, func(t *testing.T) {
			doc, err := decodeArchiveV2([]byte(tc.doc))
			if err != nil {
				t.Fatalf("decode: %v", err)
			}
			if _, err = toParsed(doc, tc.files); err == nil {
				t.Fatal("the import must refuse it")
			}
		})
	}
	// A key the format does not know in the narrative is an error, like everywhere in the document.
	if _, err := decodeArchiveV2([]byte(`{"schema":"cib-exercise/1.0","exercise":{"name":"x"},"versions":[{"narrative":{"banner":"x"},"variants":[]}]}`)); err == nil {
		t.Fatal("an unknown key of the narrative must be refused")
	}
	// The platform keeps no solution texts: the key of an older draft of the format is an unknown key.
	if _, err := decodeArchiveV2([]byte(`{"schema":"cib-exercise/1.0","exercise":{"name":"x"},"versions":[{"narrative":{"solution":"x"},"variants":[]}]}`)); err == nil {
		t.Fatal("a solution key of the narrative must be refused as an unknown key")
	}
}

func TestImportMapsATextStoryToADocument(t *testing.T) {
	doc := mustDecodeV2(t, `{"schema":"cib-exercise/1.0","exercise":{"name":"x"},"versions":[{"narrative":{"story":"One.\n\nTwo."},"variants":[]}]}`)
	parsed, err := toParsed(doc, nil)
	if err != nil {
		t.Fatalf("toParsed: %v", err)
	}
	story := parsed.Versions[0].Narrative.Story
	if len(story) == 0 || story[0] != '{' {
		t.Fatalf("a text story must become an editor document, got %s", story)
	}
	if parsed.Versions[0].Narrative.CoverFileID != nil {
		t.Fatalf("only the story was given: %+v", parsed.Versions[0].Narrative)
	}
}

func TestNarrativeChangedComparesTheStoryAndTheCoverBytes(t *testing.T) {
	coverA, coverB := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	story := json.RawMessage(`{"root":{"a":1}}`)
	base := exerciseModel.Narrative{CoverFileID: &coverA, Story: story}
	sameBytes := map[uuid.UUID]string{coverA: "h1", coverB: "h1"}
	for _, tc := range []struct {
		name          string
		source, other exerciseModel.Narrative
		want          bool
	}{
		{"equal", base, exerciseModel.Narrative{CoverFileID: &coverB, Story: json.RawMessage(`{ "root": {"a": 1} }`)}, false},
		{"none and none", exerciseModel.Narrative{}, exerciseModel.Narrative{}, false},
		{"a story added", exerciseModel.Narrative{}, exerciseModel.Narrative{Story: story}, true},
		{"a story changed", exerciseModel.Narrative{Story: story}, exerciseModel.Narrative{Story: json.RawMessage(`{"root":{"a":2}}`)}, true},
		{"a cover removed", base, exerciseModel.Narrative{Story: story}, true},
	} {
		if got := narrativeChanged(tc.source, tc.other, sameBytes, sameBytes); got != tc.want {
			t.Errorf("%s: narrativeChanged = %v, want %v", tc.name, got, tc.want)
		}
	}
	if !narrativeChanged(base, exerciseModel.Narrative{CoverFileID: &coverB, Story: story}, map[uuid.UUID]string{coverA: "h1"}, map[uuid.UUID]string{coverB: "h2"}) {
		t.Error("another picture is a change")
	}
}

// The platform checks every answer: the key of the answer a person reviewed is an unknown key in both formats.
func TestImportRefusesTheReviewedKey(t *testing.T) {
	for _, schema := range []string{"cib-exercise/1.0", "cib-exercise/2.0"} {
		doc := `{"schema":"` + schema + `","exercise":{"name":"x"},"versions":[{"variants":[{"tasks":[{"name":"t","check":{"reviewed":{}}}]}]}]}`
		if _, err := decodeArchiveV2([]byte(doc)); err == nil {
			t.Fatalf("%s: a reviewed check must be refused", schema)
		}
	}
}

// The keys of placeholders are each catalog's own, so a story that names the same values is the same story.
func TestSameStoryIgnoresPlaceholderKeys(t *testing.T) {
	narrative := func(key string, octet int) exerciseModel.Narrative {
		return exerciseModel.Narrative{
			Story:        json.RawMessage(`{"root":{"children":[{"type":"variable","varName":"` + key + `"}]}}`),
			Placeholders: []exerciseModel.Placeholder{{Key: key, Kind: exerciseModel.PlaceholderIP, IPReference: "static", LastOctet: octet}},
		}
	}
	require.True(t, sameStory(narrative("a", 1), narrative("b", 1)))
	require.False(t, sameStory(narrative("a", 1), narrative("b", 2)))
}
