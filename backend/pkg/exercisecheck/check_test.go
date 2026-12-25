package exercisecheck_test

import (
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"go.yaml.in/yaml/v3"

	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	appErr "github.com/cybericebox/platform/backend/pkg/err"
	"github.com/cybericebox/platform/backend/pkg/exercisecheck"
)

func ExampleCheck() {
	problems, err := exercisecheck.Check([]byte(`{"schema": "cib-exercise/2.0", "exercise": {"name": "Empty"}, "versions": []}`))
	if err != nil {
		panic(err)
	}
	for _, problem := range problems {
		fmt.Println(problem.Stage, problem.Code, problem.Context["reason"])
	}
	// Output: structure 20980 versions: at least one version is required
}

func twoMachines(t *testing.T) []byte {
	t.Helper()
	document, err := os.ReadFile("testdata/two-machines.json")
	require.NoError(t, err)
	return document
}

func check(t *testing.T, document []byte) []exercisecheck.Problem {
	t.Helper()
	problems, err := exercisecheck.Check(document)
	require.NoError(t, err)
	return problems
}

func TestCheckPassesSoundDocuments(t *testing.T) {
	assert.Empty(t, check(t, twoMachines(t)))

	assert.Empty(t, check(t, exampleDocument(t)))
}

// A warning stops nothing and names its place like a problem does.
func TestCheckWarns(t *testing.T) {
	var document map[string]any
	require.NoError(t, json.Unmarshal(twoMachines(t), &document))
	topology := object(t, document, "versions", 0, "variants", 0, "topology")
	topology["visual_render"] = map[string]any{"positions": map[string]any{"ghost": map[string]any{"x": 0.5, "y": 0.5}}}
	changed, err := json.Marshal(document)
	require.NoError(t, err)

	problems := check(t, changed)
	require.Len(t, problems, 1)
	assert.Equal(t, exercisecheck.StageWarning, problems[0].Stage)
	assert.Equal(t, "ghost", problems[0].Device)
	assert.Equal(t, "visual_render.positions", problems[0].Field)
	assert.Equal(t, 1, problems[0].Variant)
}

// exampleDocument is the example of the repository, as JSON.
func exampleDocument(t *testing.T) []byte {
	t.Helper()
	source, err := os.ReadFile("../../internal/useCase/exercise/example/exercise.yaml")
	require.NoError(t, err)
	var example any
	require.NoError(t, yaml.Unmarshal(source, &example))
	document, err := json.Marshal(example)
	require.NoError(t, err)
	return document
}

// object walks the decoded document: a string key of an object, an int index of a list.
func object(t *testing.T, value any, path ...any) map[string]any {
	t.Helper()
	for _, step := range path {
		switch key := step.(type) {
		case string:
			value = value.(map[string]any)[key]
		case int:
			value = value.([]any)[key]
		}
	}
	out, ok := value.(map[string]any)
	require.True(t, ok, "no object at %v", path)
	return out
}

func TestCheckReportsEveryProblemWithItsPlace(t *testing.T) {
	var document map[string]any
	require.NoError(t, json.Unmarshal(twoMachines(t), &document))
	variant := object(t, document, "versions", 0, "variants", 0)
	first, second := object(t, variant, "tasks", 0), object(t, variant, "tasks", 1)
	first["requires"] = []any{"absent"}
	delete(first, "description")
	delete(second, "difficulty")
	object(t, variant, "topology", "devices", 0, "interfaces", 0)["mac"] = "zz"
	object(t, variant, "topology", "devices", 3, "interfaces", 0)["mac"] = "zz"
	object(t, variant, "topology")["variables"] = []any{map[string]any{"name": "host"}}
	object(t, variant, "topology", "connections", 3, "endpoints", 1)["interface"] = "eth7"
	changed, err := json.Marshal(document)
	require.NoError(t, err)

	type place struct {
		stage               exercisecheck.Stage
		code                int
		task, device, iface string
		field               string
		connection          int
	}
	var got []place
	for _, problem := range check(t, changed) {
		assert.Equal(t, 1, problem.Version)
		assert.Equal(t, 1, problem.Variant)
		assert.NotEmpty(t, problem.Message)
		got = append(got, place{problem.Stage, problem.Code, problem.Task, problem.Device, problem.Interface, problem.Field, problem.Connection})
	}
	at := func(failure appErr.ErrorCreator) int { return failure.Err().StatusCode().FullCode() }
	publish := exercisecheck.StagePublish
	assert.ElementsMatch(t, []place{
		{stage: publish, code: at(exerciseModel.ErrVariableInvalid), field: "variables[1].value"},
		{stage: publish, code: at(exerciseModel.ErrTaskRequiresInvalid), task: "task_1"},
		{stage: publish, code: at(exerciseModel.ErrTaskDifficultyInvalid), task: "task_2"},
		{stage: publish, code: at(exerciseModel.ErrDeviceInterfaceInvalid), device: "web1", iface: "eth0", field: "mac"},
		{stage: publish, code: at(exerciseModel.ErrDeviceInterfaceInvalid), device: "web2", iface: "eth0", field: "mac"},
		{stage: publish, code: at(exerciseModel.ErrEndpointUnresolved), device: "web2", iface: "eth7", connection: 4},
		{stage: publish, code: at(exerciseModel.ErrTaskDescriptionRequired), task: "task_1", field: "description"},
	}, got)
}

func TestCheckReportsAnUnreadableDocument(t *testing.T) {
	for name, document := range map[string]string{
		"empty": "", "not JSON": "{", "null": "null", "a list": "[]", "another schema": `{"schema": "other"}`,
		"unknown key": `{"schema": "cib-exercise/2.0", "extra": 1}`,
	} {
		t.Run(name, func(t *testing.T) {
			problems := check(t, []byte(document))
			require.Len(t, problems, 1)
			assert.Equal(t, exercisecheck.StageStructure, problems[0].Stage)
		})
	}
}

func TestSchemaIsJSON(t *testing.T) {
	assert.True(t, json.Valid(exercisecheck.Schema()))
}

// The package is for another module's checker: it must not bring the platform with it. (database/sql itself comes with
// the UUID type; no driver or client does.)
func TestPackageStaysLight(t *testing.T) {
	out, err := exec.Command("go", "list", "-deps", ".").Output()
	require.NoError(t, err)
	for _, dependency := range strings.Fields(string(out)) {
		for _, heavy := range []string{
			"github.com/jackc/", "github.com/nats-io/", "k8s.io/", "sigs.k8s.io/", "google.golang.org/grpc",
			"github.com/redis/", "github.com/aws/", "github.com/minio/", "github.com/spf13/", "github.com/riverqueue/",
			"github.com/google/go-containerregistry", "github.com/cybericebox/platform/backend/internal/config",
			"github.com/cybericebox/platform/backend/internal/delivery", "github.com/cybericebox/platform/backend/internal/useCase",
		} {
			assert.False(t, strings.HasPrefix(dependency, heavy), "heavy dependency %s", dependency)
		}
	}
}
