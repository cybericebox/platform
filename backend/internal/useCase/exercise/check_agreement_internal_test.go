package exercise

import (
	"context"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/pkg/exercisecheck"
)

// pkg/exercisecheck says "structure" exactly when the import refuses the document.
func TestExerciseCheckAgreesWithTheImport(t *testing.T) {
	const (
		task     = `{"key": "a", "name": "Task", "difficulty": "easy", "check": {"answer": {"type": "flag"}}}`
		exercise = `"exercise": {"name": "Sample"}`
	)
	document := func(versions string) string {
		return `{"schema": "cib-exercise/2.0", ` + exercise + `, "versions": ` + versions + `}`
	}
	version := func(variants string) string { return document(`[{"variants": ` + variants + `}]`) }
	variant := func(tasks, topology string) string {
		return version(`[{"tasks": [` + tasks + `], "topology": ` + topology + `}]`)
	}
	devices := func(list string) string { return variant(task, `{"devices": [`+list+`]}`) }
	cases := map[string]string{
		"sound":                     variant(task, `{}`),
		"comments":                  "// a comment\n" + variant(task, `{}`),
		"not JSON":                  `{`,
		"another schema":            `{"schema": "other"}`,
		"unknown key":               variant(`{"name": "Task", "colour": 1}`, `{}`),
		"wrong type":                variant(`{"name": 1}`, `{}`),
		"unknown difficulty":        variant(`{"name": "Task", "difficulty": "impossible"}`, `{}`),
		"no versions":               document(`[]`),
		"short name":                `{"schema": "cib-exercise/2.0", "exercise": {"name": ""}, "versions": [{"variants": []}]}`,
		"duplicate task key":        variant(task+","+task, `{}`),
		"unknown requires":          variant(`{"name": "Task", "requires": ["absent"]}`, `{}`),
		"rich text":                 variant(`{"name": "Task", "description": {"other": 1}}`, `{}`),
		"bad variable":              variant(task, `{"variables": [{"name": "host"}]}`),
		"command on a switch":       devices(`{"name": "sw", "type": "unmanaged-switch", "command": ["x"]}`),
		"reserved device name":      devices(`{"name": "a:b", "type": "node"}`),
		"unresolved device":         variant(task, `{"connections": [{"endpoints": [{"kind": "device", "device": "no"}]}]}`),
		"connection kind":           variant(task, `{"connections": [{"kind": "radio", "endpoints": []}]}`),
		"linked to nothing":         version(`[{"tasks": [], "topology": {}}, {"linked_to": 7, "topology": {}}]`),
		"attachment outside":        variant(`{"name": "Task", "attachments": [{"file": "../x"}]}`, `{}`),
		"attachment name":           variant(`{"name": "Task", "attachments": [{"file": "x", "name": "a/b"}]}`, `{}`),
		"publish: task name":        variant(`{"name": "", "difficulty": "easy"}`, `{}`),
		"publish: no check":         variant(`{"name": "Task", "difficulty": "easy"}`, `{}`),
		"publish: duplicate device": devices(`{"name": "a", "type": "node"}, {"name": "a", "type": "node"}`),
		"publish: interface": devices(
			`{"name": "a", "type": "node", "interfaces": [{"name": "eth0", "ip": {"type": "static"}}]}`),
		"publish: no variants": version(`[]`),
		// The import takes the draft alone: the content of another version is only read.
		"dropped version, content": document(`[{"status": "draft", "variants": []},
			{"status": "checkpoint", "variants": [{"topology": {"devices": [{"name": "a:b", "type": "node"}]}}]}]`),
		"dropped version, document": document(`[{"status": "draft", "variants": []},
			{"status": "checkpoint", "variants": [{"topology": {"variables": [{"name": "host"}]}}]}]`),
	}
	uc := &ExerciseUseCase{}
	for name, body := range cases {
		t.Run(name, func(t *testing.T) {
			archive, err := BuildArchiveNoManifest(map[string][]byte{"exercise.json": []byte(body)})
			require.NoError(t, err)
			parsed, protected, refusal := parseExerciseArchive(archive, "", DefaultLimits())
			if refusal == nil {
				refusal = uc.prepareImport(context.Background(), &parsed, protected)
			}
			problems, err := exercisecheck.Check([]byte(body))
			require.NoError(t, err)
			refused := false
			for _, problem := range problems {
				refused = refused || problem.Stage == exercisecheck.StageStructure
			}
			assert.Equal(t, refusal != nil, refused, "import: %v; check: %+v", refusal, problems)
			if strings.HasPrefix(name, "publish: ") {
				require.NotEmpty(t, problems)
				assert.Equal(t, exercisecheck.StagePublish, problems[0].Stage)
			}
		})
	}
}
