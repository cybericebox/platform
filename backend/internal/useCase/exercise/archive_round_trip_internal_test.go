package exercise

import (
	"encoding/json"
	"io/fs"
	"os"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
)

// withoutIDs drops the ids an import gives anew, so that two documents compare by what they say.
func withoutIDs(value any) any {
	switch node := value.(type) {
	case map[string]any:
		for key, child := range node {
			if key == "id" || strings.HasSuffix(key, "_id") && key != "video_id" {
				delete(node, key)
				continue
			}
			node[key] = withoutIDs(child)
		}
	case []any:
		for i := range node {
			node[i] = withoutIDs(node[i])
		}
	}
	return value
}

// A module that holds every kind of content and files of its own comes back from an export as it went out.
func TestRoundTripOfAModuleWithEveryKindAndItsFiles(t *testing.T) {
	const dir = "../../../testdata/brain/create"
	files := map[string][]byte{}
	require.NoError(t, fs.WalkDir(os.DirFS(dir), "files", func(path string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() {
			return err
		}
		files[path], err = fs.ReadFile(os.DirFS(dir), path)
		return err
	}))
	files["files/cover.png"], files["files/map.txt"] = pngBytes(t), []byte("10.0.0.1 gateway")
	document, err := os.ReadFile(dir + "/exercise-2.0.json")
	require.NoError(t, err)
	var source map[string]any
	require.NoError(t, json.Unmarshal(document, &source))
	narrative := source["versions"].([]any)[0].(map[string]any)["narrative"].(map[string]any)
	narrative["cover"] = "files/cover.png"
	narrative["files"] = []any{map[string]any{"file": "files/map.txt", "name": "network.txt"}}
	document, err = json.Marshal(source)
	require.NoError(t, err)

	// trip imports a document and exports what was imported.
	trip := func(document []byte, files map[string][]byte) ([]byte, map[string][]byte, any) {
		parsed, err := toParsed(mustDecodeV2(t, string(document)), files)
		require.NoError(t, err)
		out, err := buildV2DocumentWithImages(parsed.Exercise, parsed.Versions, parsed.FilePaths, nil)
		require.NoError(t, err)
		bodies := map[string][]byte{}
		for _, path := range parsed.FilePaths {
			bodies[path] = files[path]
		}
		var shape any
		require.NoError(t, json.Unmarshal(out, &shape))
		return out, bodies, withoutIDs(shape)
	}

	first, firstFiles, want := trip(document, files)
	_, secondFiles, got := trip(first, firstFiles)

	require.Equal(t, want, got)
	require.Equal(t, firstFiles, secondFiles, "every file travels with its bytes")
	exported := string(first)
	for _, part := range []string{`"theory"`, `"embed"`, `"video"`, `"image"`, `"one"`, `"many"`, `"match"`, `"flag"`, `"text"`, `"state"`, `"linked_to"`, `"placeholders"`, `"network.txt"`, `"files/cover.png"`} {
		require.Contains(t, exported, part)
	}
}
