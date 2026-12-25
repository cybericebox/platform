package exercise_test

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"
	"go.yaml.in/yaml/v3"

	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	"github.com/cybericebox/platform/backend/internal/useCase/exercise"
	"github.com/cybericebox/platform/backend/pkg/exerciseformat"
)

// unfinishedVersions is a draft left unfinished in every place a draft save lets it be.
func unfinishedVersions() []exerciseModel.ExerciseVersion {
	web, sw, gone := exportID(500), exportID(501), exportID(599)
	tasks := []exerciseModel.Task{
		{ID: exportID(510)},
		{
			ID: exportID(511), Name: "x", Key: "dup", Requires: []string{"nobody"},
			Check: exerciseModel.Check{
				Answer: &exerciseModel.AnswerCheck{},
				State:  &exerciseModel.StateCheck{},
			},
			Hints:        []exerciseModel.Hint{{ID: exportID(560)}},
			Placeholders: []exerciseModel.Placeholder{{Kind: exerciseModel.PlaceholderIP}},
		},
		{
			ID: exportID(512), Key: "dup", Name: "state",
			Check: exerciseModel.Check{State: &exerciseModel.StateCheck{Mode: exerciseModel.StateModeOnce, Conditions: []exerciseModel.Condition{
				{},
				{DeviceID: gone, File: &exerciseModel.FileObservation{}},
				{DeviceID: web, Port: &exerciseModel.PortObservation{}, Process: &exerciseModel.ProcessObservation{}},
				{DeviceID: web, Request: &exerciseModel.RequestObservation{}},
			}}},
		},
		{ID: exportID(513), Name: "state without conditions", Check: exerciseModel.Check{State: &exerciseModel.StateCheck{Mode: exerciseModel.StateModeContinuous}}},
		{ID: exportID(514), Name: "flag", Check: exerciseModel.Check{Answer: &exerciseModel.AnswerCheck{Type: exerciseModel.AnswerTypeFlag, Values: []string{"", "not a flag"}}}},
		{ID: exportID(515), Name: "one", Check: exerciseModel.Check{Answer: &exerciseModel.AnswerCheck{Type: exerciseModel.AnswerTypeOne, Options: []exerciseModel.AnswerOption{{}}}}},
		{ID: exportID(516), Name: "match", Check: exerciseModel.Check{Answer: &exerciseModel.AnswerCheck{Type: exerciseModel.AnswerTypeMatch, Pairs: []exerciseModel.AnswerPair{{}}}}},
		{ID: exportID(517), Kind: exerciseModel.TaskKindTheory, Content: []exerciseModel.ContentBlock{
			{Type: exerciseModel.ContentText},
			{Type: exerciseModel.ContentEmbed},
		}},
		{ID: exportID(518), Kind: exerciseModel.TaskKindTheory},
	}
	topology := exerciseModel.Topology{
		Variables: []exerciseModel.Variable{{}, {Name: "Bad Name", Value: "v", Template: "["}},
		Devices: []exerciseModel.Device{
			{ID: web, Name: "web", Type: exerciseModel.DeviceTypeNode,
				Interfaces: []exerciseModel.Interface{{}, {Name: "Not A Name", MAC: "zz", IP: exerciseModel.IPConfig{Type: exerciseModel.IPConfigTypeStatic}}},
				Access:     []exerciseModel.Access{{Kind: exerciseModel.AccessTerminal}, {Kind: exerciseModel.AccessHTTP}},
				Bootstrap: exerciseModel.Bootstrap{
					Env:   []exerciseModel.EnvVar{{}},
					Files: []exerciseModel.BootstrapFile{{}},
				},
			},
			{ID: sw, Name: "", Type: exerciseModel.DeviceTypeUnmanagedSwitch},
			{ID: exportID(502), Type: exerciseModel.DeviceTypeNode},
			{ID: exportID(503), Name: "Half Gateway", Type: exerciseModel.DeviceTypeVPNGateway, DHCP: true},
			{ID: exportID(504), Name: "twin", Type: exerciseModel.DeviceTypeNode},
			{ID: exportID(505), Name: "twin", Type: exerciseModel.DeviceTypeNode},
		},
		Connections: []exerciseModel.Connection{
			{},
			{Endpoints: []exerciseModel.Endpoint{{Kind: exerciseModel.EndpointDevice, DeviceID: web}}},
			{Endpoints: []exerciseModel.Endpoint{{Kind: exerciseModel.EndpointDevice}, {Kind: exerciseModel.EndpointDevice, DeviceID: gone, Interface: "eth9"}}},
			{Endpoints: []exerciseModel.Endpoint{{Kind: exerciseModel.EndpointDevice, DeviceID: sw}, {Kind: exerciseModel.EndpointDevice, DeviceID: web}}},
		},
		VisualRender: json.RawMessage(`{"version":1,"positions":{"` + gone.String() + `":{"x":0.1,"y":0.1}},"icons":{"` + web.String() + `":"no-such-icon"}}`),
	}
	return []exerciseModel.ExerciseVersion{{ID: exportID(930), Status: exerciseModel.VersionStatusDraft, Variants: []exerciseModel.Variant{
		{ID: exportID(50), Index: 1, Topology: topology, Tasks: tasks,
			Opponents: []exerciseModel.Opponent{{}}, Defender: &exerciseModel.Defender{}},
		{ID: exportID(51), Index: 2},
	}}}
}

// blankEnums also takes the values a select would give: a draft stored by another client may lack them.
func blankEnums(versions []exerciseModel.ExerciseVersion) []exerciseModel.ExerciseVersion {
	variant := &versions[0].Variants[0]
	variant.Tasks[1].Placeholders[0].Kind = ""
	variant.Topology.Devices[0].Access[0].Kind = ""
	variant.Topology.Devices[2].Type = ""
	variant.Topology.Connections[3].Endpoints[0].Kind = ""
	return versions
}

func TestExportOfAnUnfinishedDraftImportsAgain(t *testing.T) {
	for name, versions := range map[string][]exerciseModel.ExerciseVersion{
		"as the editor leaves it": unfinishedVersions(),
		"without select values":   blankEnums(unfinishedVersions()),
	} {
		t.Run(name, func(t *testing.T) {
			data := exportVersions(t, versions, richMedia())
			parsed, err := exercise.ParseExerciseArchive(data, "", exercise.DefaultLimits())
			require.NoError(t, err, string(exportedDocument(t, data)))
			uc := exercise.NewExerciseUseCase(exercise.Dependencies{Rights: everyRight()})
			require.NoError(t, exercise.ValidateImportContentForTest(context.Background(), uc, &parsed, false))
		})
	}
}

// exportOfTheExample is the export of the example module, the finished module with every kind of content.
func exportOfTheExample(t *testing.T) []byte {
	t.Helper()
	document, err := os.ReadFile(example2File)
	require.NoError(t, err)
	parsed, err := importDocument(t, document)
	require.NoError(t, err)
	media := &exportMedia{fakeMedia: newFakeMedia(), files: map[uuid.UUID]storedFile{}}
	for id, path := range parsed.FilePaths {
		media.files[id] = storedFile{name: filepath.Base(path), body: parsed.Files[path]}
	}
	for i := range parsed.Versions {
		exercise.NormalizeContentIDs(parsed.Versions[i].Variants)
		parsed.Versions[i].ID = exportID(940 + i)
	}
	return exportVersions(t, parsed.Versions, media)
}

// The export of a finished module satisfies the schema of the version it declares. An unfinished draft need not.
func TestExportsOfFinishedModulesSatisfyTheSchema(t *testing.T) {
	for name, data := range map[string][]byte{
		"the example": exportOfTheExample(t),
		"fixture":     exportFixture(t),
		"rich":        exportVersions(t, richVersions(), richMedia()),
	} {
		t.Run(name, func(t *testing.T) {
			document := exportedDocument(t, data)
			var head struct {
				Schema string `json:"schema"`
			}
			require.NoError(t, json.Unmarshal(document, &head))
			file := archiveSchema2File
			if head.Schema == "cib-exercise/1.0" {
				file = brainFixtures + "/schema/cib-exercise-1.0.schema.json"
			}
			require.NoError(t, validateDocument(t, compileSchemaFile(t, file), document), head.Schema)
		})
	}
}

// The examples of the format guide are finished modules: the schema takes each.
func TestFormatExamplesSatisfyTheSchema(t *testing.T) {
	schema := compileSchemaFile(t, archiveSchema2File)
	for _, example := range exerciseformat.Examples() {
		t.Run(example.Name, func(t *testing.T) {
			var tree any
			require.NoError(t, yaml.Unmarshal([]byte(example.Text), &tree))
			document, err := json.Marshal(tree)
			require.NoError(t, err)
			require.NoError(t, validateDocument(t, schema, document))
		})
	}
}
