package exercise

import (
	"github.com/gofrs/uuid"

	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

// exportNarrativeV2 writes the narrative of a version; nil when it has none. paths holds the archive path of each file.
func exportNarrativeV2(n exerciseModel.Narrative, paths map[uuid.UUID]string) *archiveNarrativeV2 {
	if n.IsZero() {
		return nil
	}
	out := &archiveNarrativeV2{Story: n.Story, Placeholders: n.Placeholders}
	if n.CoverFileID != nil {
		out.Cover = paths[*n.CoverFileID]
	}
	for _, file := range n.Files {
		out.Files = append(out.Files, archiveAttachmentV2{File: paths[file.FileID], Name: file.Name})
	}
	return out
}
