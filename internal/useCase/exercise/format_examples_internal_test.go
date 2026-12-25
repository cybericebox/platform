package exercise

import (
	"io/fs"
	"os"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/backend/pkg/exerciseformat"
)

// Every example of the guide goes through the decoder of the import and the rules of a publication: a file the guide
// gives an author to copy must not be refused.
func TestFormatExamplesImportAndPublish(t *testing.T) {
	examples := exerciseformat.Examples()
	files, err := fs.Glob(os.DirFS("../../../pkg/exerciseformat/examples"), "*.yaml")
	require.NoError(t, err)
	require.Len(t, examples, len(files), "every file is in the list and every listed file exists")
	for _, example := range examples {
		t.Run(example.Name, func(t *testing.T) {
			assert.NotEmpty(t, example.TitleUK)
			assert.False(t, strings.HasPrefix(example.TitleEN, "#") || example.TitleEN == "", "the first line is the English title")
			payload, err := yamlToJSON([]byte(example.Text))
			require.NoError(t, err)
			document, err := decodeArchiveV2(payload)
			require.NoError(t, err)
			parsed, err := document.toParsed(map[string][]byte{})
			require.NoError(t, err)
			require.Len(t, parsed.Versions, 1)
			// As the import does: a linked variant is rebuilt from its base before the rules are applied.
			require.NoError(t, syncImportedLinks(parsed.Versions))
			version := parsed.Versions[0]
			require.NoError(t, version.ValidateForPublish())
			for _, variant := range version.Variants {
				require.NoError(t, variant.RequireLabSupported())
				if variant.LinkedTo.Valid {
					continue // its laboratory is the base's
				}
				require.NoError(t, variant.ValidateTopologyForDeploy())
			}
		})
	}
}
