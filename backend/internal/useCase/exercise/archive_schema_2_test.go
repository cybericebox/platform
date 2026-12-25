package exercise_test

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/require"

	exercise "github.com/cybericebox/platform/backend/internal/useCase/exercise"
)

const (
	archiveSchema2File = "../../../pkg/exercisecheck/cib-exercise-2.0.schema.json"
	example2File       = brainFixtures + "/create/exercise-2.0.json"
)

func TestArchiveSchema2IsUpToDate(t *testing.T) {
	got, err := exercise.ArchiveDocumentSchema2()
	require.NoError(t, err)
	if *updateBrainFixtures {
		require.NoError(t, os.WriteFile(archiveSchema2File, got, 0o644))
		return
	}
	want, err := os.ReadFile(archiveSchema2File)
	require.NoError(t, err, "missing schema: run go generate ./internal/useCase/exercise")
	require.Equal(t, string(want), string(got), "schema is out of date: run go generate ./internal/useCase/exercise")
}

// archiveOf is the archive of the document with the files of testdata/brain/create/files it names.
func archiveOf(t *testing.T, document []byte) []byte {
	t.Helper()
	var buffer bytes.Buffer
	writer := zip.NewWriter(&buffer)
	add := func(name string, body []byte) {
		entry, err := writer.Create(name)
		require.NoError(t, err)
		_, err = entry.Write(body)
		require.NoError(t, err)
	}
	add("exercise.json", document)
	names, err := filepath.Glob(brainFixtures + "/create/files/*")
	require.NoError(t, err)
	for _, name := range names {
		if !bytes.Contains(document, []byte("files/"+filepath.Base(name))) {
			continue
		}
		body, readErr := os.ReadFile(name)
		require.NoError(t, readErr)
		add("files/"+filepath.Base(name), body)
	}
	require.NoError(t, writer.Close())
	return buffer.Bytes()
}

// importDocument is what an import does with a document before it stores anything: read, strict decode, checks.
func importDocument(t *testing.T, document []byte) (exercise.ParsedExerciseArchive, error) {
	t.Helper()
	parsed, err := exercise.ParseExerciseArchive(archiveOf(t, document), "", exercise.DefaultLimits())
	if err != nil {
		return parsed, err
	}
	uc := exercise.NewExerciseUseCase(exercise.Dependencies{Rights: everyRight()})
	return parsed, exercise.ValidateImportContentForTest(context.Background(), uc, &parsed, false)
}

func TestExample2ImportsAndSatisfiesTheSchema(t *testing.T) {
	document, err := os.ReadFile(example2File)
	require.NoError(t, err)
	require.NoError(t, validateDocument(t, compileSchemaFile(t, archiveSchema2File), document))
	parsed, err := importDocument(t, document)
	require.NoError(t, err)
	require.Len(t, parsed.Versions[0].Variants, 2)
	require.NoError(t, parsed.Versions[0].ValidateForPublish(), "the example can be published as it is")
}

// What the document format itself does not allow is refused by both.
func TestSchema2AndImportRefuseTheSameDocuments(t *testing.T) {
	schema := compileSchemaFile(t, archiveSchema2File)
	document := func(task string) []byte {
		return []byte(`{"schema":"cib-exercise/2.0","exercise":{"name":"Refused"},"versions":[{"variants":[{"tasks":[` + task + `]}]}]}`)
	}
	answer := func(body string) string { return `{"name":"task","check":{"answer":` + body + `}}` }
	theory := func(extra string) string { return `{"name":"task","kind":"theory",` + extra + `}` }
	block := func(body string) string { return theory(`"content":[` + body + `]`) }

	for name, task := range map[string]string{
		"a block of an unknown type": block(`{"type":"audio"}`),
		"a reviewed check":           `{"name":"task","check":{"reviewed":{}}}`,
		"ignore_case on a flag":      answer(`{"type":"flag","ignore_case":false}`),
		"an unknown kind":            `{"name":"task","kind":"lecture"}`,
		"an unknown answer type":     answer(`{"type":"number"}`),
	} {
		t.Run(name, func(t *testing.T) {
			raw := document(task)
			var probe any
			require.NoError(t, json.Unmarshal(raw, &probe), "the case itself is JSON")
			require.Error(t, validateDocument(t, schema, raw), "the schema")
			_, err := importDocument(t, raw)
			require.Error(t, err, "the import")
		})
	}
}

// The schema describes a finished module; what is unfinished or wrong in the content is imported as a draft all the same.
func TestSchema2IsStricterThanTheImportOfADraft(t *testing.T) {
	schema := compileSchemaFile(t, archiveSchema2File)
	answer := func(body string) string { return `{"name":"task","check":{"answer":` + body + `}}` }
	theory := func(extra string) string { return `{"name":"task","kind":"theory",` + extra + `}` }
	block := func(body string) string { return theory(`"content":[` + body + `]`) }

	for name, task := range map[string]string{
		"a theory task with a check":         theory(`"check":{"answer":{"type":"flag"}}`),
		"a theory task with a difficulty":    theory(`"difficulty":"easy"`),
		"a theory task with a description":   theory(`"description":"text"`),
		"a theory task with a hint":          theory(`"hints":[{"text":"h"}]`),
		"content of a practice task":         `{"name":"task","content":[{"type":"text","doc":"a"}]}`,
		"a text block without a document":    block(`{"type":"text"}`),
		"an image block without a file":      block(`{"type":"image"}`),
		"a title on an image":                block(`{"type":"image","file":"files/diagram.png","title":"t"}`),
		"an embed without a video":           block(`{"type":"embed","provider":"youtube"}`),
		"an embed with an address":           block(`{"type":"embed","provider":"youtube","video_id":"https://x"}`),
		"two checks":                         `{"name":"task","check":{"answer":{"type":"flag"},"state":{"conditions":[]}}}`,
		"an answer without a type":           answer(`{"values":["a"]}`),
		"values beside accept":               answer(`{"type":"text","values":["a"],"accept":["b"]}`),
		"values beside a pattern":            answer(`{"type":"text","values":["a"],"pattern":"b"}`),
		"a text without what is right":       answer(`{"type":"text"}`),
		"a blank spelling":                   answer(`{"type":"text","accept":[" "]}`),
		"one option":                         answer(`{"type":"one","options":[{"text":"a","correct":true}]}`),
		"one with two right":                 answer(`{"type":"one","options":[{"text":"a","correct":true},{"text":"b","correct":true}]}`),
		"many with every option right":       answer(`{"type":"many","options":[{"text":"a","correct":true},{"text":"b","correct":true}]}`),
		"values on a choice":                 answer(`{"type":"one","values":["a"],"options":[{"text":"a","correct":true},{"text":"b"}]}`),
		"one pair":                           answer(`{"type":"match","pairs":[{"left":"a","right":"b"}]}`),
		"a state without conditions":         `{"name":"task","check":{"state":{"mode":"once"}}}`,
		"a condition without an observation": `{"name":"task","check":{"state":{"conditions":[{}]}}}`,
		"a task key with a dash":             `{"name":"task","key":"a-b"}`,
	} {
		t.Run(name, func(t *testing.T) {
			raw := []byte(`{"schema":"cib-exercise/2.0","exercise":{"name":"Draft"},"versions":[{"variants":[{"tasks":[` + task + `]}]}]}`)
			require.Error(t, validateDocument(t, schema, raw), "the schema")
			_, err := importDocument(t, raw)
			require.NoError(t, err, "the import")
		})
	}
}

// What the import accepts the schema accepts too: drafts and what only publication refuses are not schema errors.
func TestSchema2AcceptsWhatTheImportAccepts(t *testing.T) {
	schema := compileSchemaFile(t, archiveSchema2File)
	document := func(variants string) []byte {
		return []byte(`{"schema":"cib-exercise/2.0","exercise":{"name":"Draft"},"versions":[{"variants":[` + variants + `]}]}`)
	}
	tasks := func(list string) string { return `{"tasks":[` + list + `]}` }
	answer := func(body string) string { return tasks(`{"name":"task","check":{"answer":` + body + `}}`) }

	for name, variants := range map[string]string{
		"a task without a check":         tasks(`{"name":"task"}`),
		"a version without variants":     ``,
		"an empty check":                 tasks(`{"name":"task","check":{}}`),
		"a task without a name":          tasks(`{}`),
		"a variant without tasks":        `{}`,
		"a hint without a text":          tasks(`{"name":"task","hints":[{}]}`),
		"a theory task without blocks":   tasks(`{"name":"task","kind":"theory","check":{}}`),
		"a theory block in plain text":   tasks(`{"name":"task","kind":"theory","content":[{"type":"text","doc":"a"}]}`),
		"a flag with empty lists":        answer(`{"type":"flag","accept":[],"pattern":"","options":[]}`),
		"a choice with empty keys":       answer(`{"type":"one","values":[],"ignore_case":false,"options":[{"text":"a","correct":true},{"text":"b"}]}`),
		"a text with accept and pattern": answer(`{"type":"text","values":[],"accept":["a"],"pattern":"b"}`),
		"a linked variant":               tasks(`{"name":"task","check":{"answer":{"type":"flag"}}}`) + `,{"linked_to":1,"tasks":[{}]}`,
		"a linked variant without tasks": tasks(`{"name":"task"}`) + `,{"linked_to":1}`,
		"a linked variant with lists of its own": tasks(`{"name":"task","check":{"answer":{"type":"text","accept":["a"]}}}`) +
			`,{"linked_to":1,"tasks":[{"check":{"answer":{"accept":["b"],"pattern":"c","options":[]}}}]}`,
		"linked_to null": `{"linked_to":null,"tasks":[{"name":"task"}]}`,
	} {
		t.Run(name, func(t *testing.T) {
			raw := document(variants)
			_, err := importDocument(t, raw)
			require.NoError(t, err, "the import")
			require.NoError(t, validateDocument(t, schema, raw), "the schema")
		})
	}
}

// The own lists of a linked variant are held to the limits of any answer by the schema; the import takes them as a draft
// and refuses only a type of their own.
func TestSchema2OfLinkedAnswers(t *testing.T) {
	schema := compileSchemaFile(t, archiveSchema2File)
	for name, pair := range map[string][2]string{
		"one option":           {`{"type":"one","options":[{"text":"a","correct":true},{"text":"b"}]}`, `{"options":[{"text":"c","correct":true}]}`},
		"a blank spelling":     {`{"type":"text","accept":["a"]}`, `{"accept":[" "]}`},
		"values beside accept": {`{"type":"text","accept":["a"]}`, `{"values":["b"],"accept":["c"]}`},
		"a type of its own":    {`{"type":"text","accept":["a"]}`, `{"type":"text","accept":["b"]}`},
	} {
		t.Run(name, func(t *testing.T) {
			raw := []byte(`{"schema":"cib-exercise/2.0","exercise":{"name":"Refused"},"versions":[{"variants":[{"tasks":[{"name":"task","check":{"answer":` +
				pair[0] + `}}]},{"linked_to":1,"tasks":[{"check":{"answer":` + pair[1] + `}}]}]}]}`)
			require.Error(t, validateDocument(t, schema, raw), "the schema")
			_, err := importDocument(t, raw)
			if name == "a type of its own" {
				require.Error(t, err, "the import")
				return
			}
			require.NoError(t, err, "the import")
		})
	}
}
