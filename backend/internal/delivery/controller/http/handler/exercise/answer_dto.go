package exercise

import (
	"github.com/gofrs/uuid"

	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

func idOf(id *uuid.UUID) uuid.UUID {
	if id == nil {
		return uuid.Nil
	}
	return *id
}

func idPtr(id uuid.UUID) *uuid.UUID {
	if id == uuid.Nil {
		return nil
	}
	return &id
}

func refToDomain(ref *attachmentDTO) *exerciseModel.AttachmentRef {
	if ref == nil {
		return nil
	}
	return &exerciseModel.AttachmentRef{FileID: ref.FileID, Name: ref.Name}
}

func refToDTO(ref *exerciseModel.AttachmentRef) *attachmentDTO {
	if ref == nil {
		return nil
	}
	return &attachmentDTO{FileID: ref.FileID, Name: ref.Name}
}

func contentToDomain(blocks []contentDTO) []exerciseModel.ContentBlock {
	var out []exerciseModel.ContentBlock
	for _, b := range blocks {
		out = append(out, exerciseModel.ContentBlock{
			Type: exerciseModel.ContentType(b.Type), Doc: b.Doc, FileID: idOf(b.FileID), Name: b.Name, Alt: b.Alt, Title: b.Title,
			Provider: exerciseModel.EmbedProvider(b.Provider), VideoID: b.VideoID,
			Caption: b.Caption, Poster: refToDomain(b.Poster), Subtitles: refToDomain(b.Subtitles),
		})
	}
	return out
}

func contentToDTO(blocks []exerciseModel.ContentBlock) []contentDTO {
	var out []contentDTO
	for _, b := range blocks {
		out = append(out, contentDTO{
			Type: string(b.Type), Doc: b.Doc, FileID: idPtr(b.FileID), Name: b.Name, Alt: b.Alt, Title: b.Title,
			Provider: string(b.Provider), VideoID: b.VideoID,
			Caption: b.Caption, Poster: refToDTO(b.Poster), Subtitles: refToDTO(b.Subtitles),
		})
	}
	return out
}

func (a answerDTO) choicesToDomain(out *exerciseModel.AnswerCheck) {
	out.Accept, out.Pattern = a.Accept, a.Pattern
	for _, o := range a.Options {
		out.Options = append(out.Options, exerciseModel.AnswerOption{ID: idOf(o.ID), Text: o.Text, Correct: o.Correct})
	}
	for _, p := range a.Pairs {
		out.Pairs = append(out.Pairs, exerciseModel.AnswerPair{LeftID: idOf(p.LeftID), Left: p.Left, RightID: idOf(p.RightID), Right: p.Right})
	}
	for _, d := range a.Distractors {
		out.Distractors = append(out.Distractors, exerciseModel.AnswerItem{ID: idOf(d.ID), Text: d.Text})
	}
}

func choicesToDTO(a exerciseModel.AnswerCheck, out *answerDTO) {
	out.Accept, out.Pattern = a.Accept, a.Pattern
	for _, o := range a.Options {
		out.Options = append(out.Options, answerOptionDTO{ID: idPtr(o.ID), Text: o.Text, Correct: o.Correct})
	}
	for _, p := range a.Pairs {
		out.Pairs = append(out.Pairs, answerPairDTO{LeftID: idPtr(p.LeftID), Left: p.Left, RightID: idPtr(p.RightID), Right: p.Right})
	}
	out.Distractors = itemsToDTO(a.Distractors)
	out.Left, out.Right = itemsToDTO(a.Left), itemsToDTO(a.Right)
}

func itemsToDTO(items []exerciseModel.AnswerItem) []answerItemDTO {
	var out []answerItemDTO
	for _, item := range items {
		out = append(out, answerItemDTO{ID: idPtr(item.ID), Text: item.Text})
	}
	return out
}
