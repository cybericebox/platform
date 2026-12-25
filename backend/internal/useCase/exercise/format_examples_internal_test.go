package exercise

import (
	"bytes"
	"io/fs"
	"os"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/santhosh-tekuri/jsonschema/v6"

	"github.com/cybericebox/platform/backend/internal/exercisedoc"
	"github.com/cybericebox/platform/backend/pkg/exercisecheck"
	"github.com/cybericebox/platform/backend/pkg/exerciseformat"
)

// Every example of the guide goes through the decoder of the import and the rules of a publication: a file the guide
// gives an author to copy must not be refused.
func TestFormatExamplesImportAndPublish(t *testing.T) {
	examples := exerciseformat.Examples()
	files, err := fs.Glob(os.DirFS("../../../pkg/exerciseformat/examples"), "*.yaml")
	require.NoError(t, err)
	require.Len(t, examples, len(files), "every file is in the list and every listed file exists")
	raw, err := jsonschema.UnmarshalJSON(bytes.NewReader(exercisecheck.Schema()))
	require.NoError(t, err)
	compiler := jsonschema.NewCompiler()
	require.NoError(t, compiler.AddResource("cib-exercise.schema.json", raw))
	schema, err := compiler.Compile("cib-exercise.schema.json")
	require.NoError(t, err)
	for _, example := range examples {
		t.Run(example.Name, func(t *testing.T) {
			assert.NotEmpty(t, example.TitleUK)
			assert.False(t, strings.HasPrefix(example.TitleEN, "#") || example.TitleEN == "", "the first line is the English title")
			payload, err := yamlToJSON([]byte(example.Text))
			require.NoError(t, err)
			problems, err := exercisecheck.Check(payload)
			require.NoError(t, err)
			require.Empty(t, problems)
			value, err := jsonschema.UnmarshalJSON(bytes.NewReader(payload))
			require.NoError(t, err)
			require.NoError(t, schema.Validate(value), "the schema of the document accepts it")

			// The check does not judge whether a laboratory can run the diagram: the start of a test does.
			document, err := exercisedoc.DecodeJSON(payload)
			require.NoError(t, err)
			parsed, err := document.ToParsed(exercisedoc.Input{Assumed: true, Images: map[string]string{}})
			require.NoError(t, err)
			require.Len(t, parsed.Versions, 1)
			require.NoError(t, exercisedoc.PrepareVersions(parsed.Versions, exercisedoc.Preparation{
				Fail: func(_ int, failure error) error { return failure },
			}))
			for _, variant := range parsed.Versions[0].Variants {
				require.NoError(t, variant.RequireLabSupported())
				if variant.LinkedTo.Valid {
					continue // its laboratory is the base's
				}
				require.NoError(t, variant.ValidateTopologyForDeploy())
			}
		})
	}
}
