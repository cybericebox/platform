package exercise

import (
	"fmt"
	"net/http"

	"github.com/gofrs/uuid"

	exerciseModel "github.com/cybericebox/backend/internal/model/exercise"
	mediaModel "github.com/cybericebox/backend/internal/model/media"
)

// toDomain maps the narrative of a version of the document: the cover is linked like an attachment and must be a raster
// picture (its type is read from the bytes, not from the name); the story and the solution are text (paragraphs
// separated by an empty line) or an editor document, like the description of a task, and keep the rules of
// exerciseModel.Narrative. A document without a narrative gives none. where is the 1-based document path.
func (n *archiveNarrativeV2) toDomain(where string, links *archiveLinks) (exerciseModel.Narrative, error) {
	if n == nil {
		return exerciseModel.Narrative{}, nil
	}
	story, err := descriptionToRaw(n.Story, nil, "story")
	if err != nil {
		return exerciseModel.Narrative{}, archiveInvalid(where + ".story must be text or an editor document")
	}
	solution, err := descriptionToRaw(n.Solution, nil, "solution")
	if err != nil {
		return exerciseModel.Narrative{}, archiveInvalid(where + ".solution must be text or an editor document")
	}
	narrative := exerciseModel.Narrative{Story: story, Solution: solution}
	if n.Cover != "" {
		ref, linkErr := links.attachment(where+".cover", archiveAttachmentV2{File: n.Cover})
		if linkErr != nil {
			return exerciseModel.Narrative{}, linkErr
		}
		body := links.files[links.parsed.FilePaths[ref.FileID]]
		contentType := http.DetectContentType(body)
		if !mediaModel.IsRasterType(contentType) {
			return exerciseModel.Narrative{}, archiveInvalid(fmt.Sprintf("%s.cover is not a png, jpeg, gif or webp picture", where))
		}
		if err = mediaModel.CheckImagePixels(body); err != nil {
			return exerciseModel.Narrative{}, archiveInvalid(fmt.Sprintf("%s.cover is not a readable picture or has too many pixels", where))
		}
		meta := links.parsed.FileMeta[ref.FileID]
		meta.ContentType = contentType
		links.parsed.FileMeta[ref.FileID] = meta
		narrative.CoverFileID = &ref.FileID
	}
	narrative = narrative.Normalize()
	if err := narrative.Validate(); err != nil {
		return exerciseModel.Narrative{}, err
	}
	return narrative, nil
}

// exportNarrativeV2 writes the narrative of a version; nil when it has none. paths holds the archive path of each file.
func exportNarrativeV2(n exerciseModel.Narrative, paths map[uuid.UUID]string) *archiveNarrativeV2 {
	if n.IsZero() {
		return nil
	}
	out := &archiveNarrativeV2{Story: n.Story, Solution: n.Solution}
	if n.CoverFileID != nil {
		out.Cover = paths[*n.CoverFileID]
	}
	return out
}
