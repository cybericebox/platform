package exercise

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

// A caption, a poster and subtitles travel in the archive and come back on the same blocks; the document of the
// editor names the files of the blocks too.
func TestArchive_TheoryMediaRoundTrip(t *testing.T) {
	doc := `{"schema":"cib-exercise/2.0","exercise":{"name":"Media"},"versions":[{"variants":[{"tasks":[
{"key":"intro","name":"Read","kind":"theory","content":[
{"type":"image","file":"files/map.png","caption":"The network"},
{"type":"video","file":"files/demo.mp4","title":"Demo","caption":"Watch","poster":"files/demo.png","subtitles":"files/demo.vtt"},
{"type":"embed","provider":"youtube","video_id":"dQw4w9WgXcQ","poster":"files/talk.png"}]}],"topology":{}}]}]}`
	png := func(name string) []byte { return []byte("\x89PNG\r\n\x1a\n" + name) }
	archive, err := BuildArchiveV1(map[string][]byte{
		"exercise.json": []byte(doc), "files/map.png": png("map"), "files/demo.mp4": []byte("\x00\x00\x00\x18ftypisom"),
		"files/demo.png": png("cover"), "files/demo.vtt": []byte("WEBVTT\n"), "files/talk.png": png("talk"),
	})
	require.NoError(t, err)
	parsed, err := ParseExerciseArchive(archive, "", exerciseModel.DefaultArchiveLimits())
	require.NoError(t, err)
	task := parsed.Versions[0].Variants[0].Tasks[0]
	assert.Equal(t, "The network", task.Content[0].Caption)
	require.NotNil(t, task.Content[1].Poster)
	require.NotNil(t, task.Content[1].Subtitles)
	assert.Equal(t, "demo.png", task.Content[1].Poster.Name)
	assert.Equal(t, "demo.vtt", task.Content[1].Subtitles.Name)
	assert.Equal(t, "talk.png", task.Content[2].Poster.Name)
	require.Len(t, task.FileRefs(), 5)

	written := exportTaskV2(task, deviceRefs{}, parsed.FilePaths)
	assert.Equal(t, "files/demo.png", written.Content[1].Poster)
	assert.Equal(t, "files/demo.vtt", written.Content[1].Subtitles)
	assert.Equal(t, "Watch", written.Content[1].Caption)
	assert.Equal(t, "files/talk.png", written.Content[2].Poster)

	paths := draftFilePaths(parsed.Versions[0], nil)
	for _, ref := range task.FileRefs() {
		assert.NotEmpty(t, paths[ref.FileID], ref.Name)
	}
}
