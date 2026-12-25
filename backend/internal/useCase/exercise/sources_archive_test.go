package exercise_test

import (
	"testing"

	"github.com/stretchr/testify/require"

	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	exercise "github.com/cybericebox/platform/backend/internal/useCase/exercise"
)

const sourcesDocument = `{"schema":"cib-exercise/1.0","exercise":{"name":"Built task"},"versions":[{"status":"draft","variants":[{"tasks":[{"name":"One"}]}]}]}`

// Everything under sources/ of a task folder is taken as it is: a document or a manifest.json there is source code.
func TestParseArchive_SourcesFolder(t *testing.T) {
	archive, err := exercise.BuildArchiveV1(map[string][]byte{
		"exercise.json":             []byte(sourcesDocument),
		"sources/Dockerfile":        []byte("FROM scratch"),
		"sources/app/exercise.yaml": []byte("not: a task"),
		"sources/app/manifest.json": []byte("not a manifest"),
	})
	require.NoError(t, err)
	parsed, err := exercise.ParseExerciseArchive(archive, "", exerciseModel.DefaultArchiveLimits())
	require.NoError(t, err)
	require.Len(t, parsed.Sources, 3)
	require.Equal(t, "FROM scratch", string(parsed.Sources["Dockerfile"]))
	require.Contains(t, parsed.Sources, "app/exercise.yaml")
}

func TestParseArchive_SourcesStayUnlinked(t *testing.T) {
	for name, files := range map[string]map[string][]byte{
		"another unlinked file": {"exercise.json": []byte(sourcesDocument), "Sources/a.go": []byte("x")},
		"a link into sources": {
			"exercise.json": []byte(`{"schema":"cib-exercise/1.0","exercise":{"name":"Built task"},"versions":[{"status":"draft","variants":[{"tasks":[{"name":"One","attachments":[{"file":"sources/a.go"}]}]}]}]}`),
			"sources/a.go":  []byte("x"),
		},
	} {
		archive, err := exercise.BuildArchiveV1(files)
		require.NoError(t, err)
		_, err = exercise.ParseExerciseArchive(archive, "", exerciseModel.DefaultArchiveLimits())
		require.Error(t, err, name)
	}
}
