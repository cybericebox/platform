package exerciseModel

import (
	"encoding/json"

	"github.com/gofrs/uuid"
)

// TaskKind says whether a task is read or credited.
type TaskKind string

const (
	// TaskKindPractice is credited by an answer or a state of the lab. It is the kind of a task that names none.
	TaskKindPractice TaskKind = "practice"
	// TaskKindTheory is only read: it has content and nothing to answer.
	TaskKindTheory TaskKind = "theory"
)

// contentFileIDs are the files the content blocks of theory tasks name.
func contentFileIDs(variants []Variant) []uuid.UUID {
	var ids []uuid.UUID
	for _, variant := range variants {
		for _, task := range variant.Tasks {
			for _, block := range task.Content {
				if !block.FileID.IsNil() {
					ids = append(ids, block.FileID)
				}
			}
		}
	}
	return ids
}

// IsTheory reports whether the task is only read.
func (t Task) IsTheory() bool { return t.Kind == TaskKindTheory }

// ContentType is the kind of one block of a theory task.
type ContentType string

const (
	ContentText  ContentType = "text"
	ContentImage ContentType = "image"
	ContentVideo ContentType = "video"
	ContentEmbed ContentType = "embed"
	ContentFile  ContentType = "file"
)

// EmbedProvider is a video host a theory block may embed. A block names the provider and the video, never an address.
type EmbedProvider string

const (
	EmbedYouTube EmbedProvider = "youtube"
	EmbedVimeo   EmbedProvider = "vimeo"
)

// ContentBlock is one block of a theory task, shown in order.
type ContentBlock struct {
	Type ContentType `json:"type"`
	// Doc (text) is a rich-text document, like a task description.
	Doc json.RawMessage `json:"doc,omitempty"`
	// FileID (image, video, file) names a file of the exercise.
	FileID uuid.UUID `json:"file_id,omitzero"`
	// Name (file) is the name the participant saves it under.
	Name string `json:"name,omitempty"`
	// Alt (image) describes the picture; Title (video, embed) names the film.
	Alt   string `json:"alt,omitempty"`
	Title string `json:"title,omitempty"`
	// Provider and VideoID (embed).
	Provider EmbedProvider `json:"provider,omitempty"`
	VideoID  string        `json:"video_id,omitempty"`
}

// The items of a choice and of a matching table. Their ids are random and independent of each other: an id never says
// where an item stands or what it belongs to.
type (
	AnswerOption struct {
		ID      uuid.UUID `json:"id"`
		Text    string    `json:"text"`
		Correct bool      `json:"correct,omitempty"`
	}
	AnswerPair struct {
		LeftID  uuid.UUID `json:"left_id"`
		Left    string    `json:"left"`
		RightID uuid.UUID `json:"right_id"`
		Right   string    `json:"right"`
	}
	AnswerItem struct {
		ID   uuid.UUID `json:"id"`
		Text string    `json:"text"`
	}
)
