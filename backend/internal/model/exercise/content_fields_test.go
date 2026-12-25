package exerciseModel

import (
	"encoding/json"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func theoryWith(blocks ...ContentBlock) Task {
	return Task{Name: "Read", Key: "read", Kind: TaskKindTheory, Content: blocks}
}

func TestContentCaptionPosterAndSubtitles(t *testing.T) {
	ref := &AttachmentRef{FileID: newID(), Name: "a.vtt"}
	require.NoError(t, validateKind(theoryWith(
		ContentBlock{Type: ContentImage, FileID: newID(), Name: "a.png", Caption: "Scheme"},
		ContentBlock{Type: ContentVideo, FileID: newID(), Name: "a.mp4", Caption: "Film", Poster: ref, Subtitles: ref},
		ContentBlock{Type: ContentEmbed, Provider: EmbedVimeo, VideoID: "123456789", Caption: "Talk", Poster: ref},
	)))
	for name, c := range map[string]struct {
		block ContentBlock
		field string
	}{
		"a caption of a file":        {ContentBlock{Type: ContentFile, FileID: newID(), Name: "a.zip", Caption: "x"}, "content[1].caption"},
		"a caption of two lines":     {ContentBlock{Type: ContentImage, FileID: newID(), Name: "a.png", Caption: "a\nb"}, "content[1].caption"},
		"a poster of a picture":      {ContentBlock{Type: ContentImage, FileID: newID(), Name: "a.png", Poster: ref}, "content[1].poster"},
		"a poster without a file":    {ContentBlock{Type: ContentVideo, FileID: newID(), Name: "a.mp4", Poster: &AttachmentRef{Name: "p.png"}}, "content[1].poster"},
		"a poster with a path":       {ContentBlock{Type: ContentVideo, FileID: newID(), Name: "a.mp4", Poster: &AttachmentRef{FileID: newID(), Name: "../p"}}, "content[1].poster"},
		"subtitles of an embed":      {ContentBlock{Type: ContentEmbed, Provider: EmbedVimeo, VideoID: "123456789", Subtitles: ref}, "content[1].subtitles"},
		"subtitles without a name":   {ContentBlock{Type: ContentVideo, FileID: newID(), Name: "a.mp4", Subtitles: &AttachmentRef{FileID: newID()}}, "content[1].subtitles"},
	} {
		err := validateKind(theoryWith(c.block))
		require.ErrorIs(t, err, ErrTheoryContentInvalid.Err(), name)
		var public interface{ PublicContext() map[string]any }
		require.ErrorAs(t, err, &public)
		assert.Equal(t, c.field, public.PublicContext()["field"], name)
	}
}

func TestContentBlockLimit(t *testing.T) {
	block := ContentBlock{Type: ContentEmbed, Provider: EmbedVimeo, VideoID: "123456789"}
	full := theoryWith()
	for range 100 {
		full.Content = append(full.Content, block)
	}
	require.NoError(t, validateKind(full))
	full.Content = append(full.Content, block)
	require.ErrorIs(t, validateKind(full), ErrTheoryContentInvalid.Err())
}

func TestValidatePosterAndSubtitlesMedia(t *testing.T) {
	const png, mp4, vtt = "\x89PNG\r\n\x1a\n", "\x00\x00\x00\x18ftypisom", "WEBVTT\n\n00:00.000 --> 00:01.000\nx"
	film, poster, subtitles := newID(), newID(), newID()
	variant := Variant{Tasks: []Task{theoryWith(
		ContentBlock{Type: ContentVideo, FileID: film, Poster: &AttachmentRef{FileID: poster}, Subtitles: &AttachmentRef{FileID: subtitles}},
		ContentBlock{Type: ContentEmbed, Poster: &AttachmentRef{FileID: poster}},
	)}}
	type stored = struct {
		size int64
		head string
	}
	files := storedFiles{film: {1, mp4}, poster: {MaxTheoryImageBytes, png}, subtitles: {MaxTheorySubtitlesBytes, vtt}}
	require.NoError(t, variant.ValidateContentMedia(files))
	for name, c := range map[string]struct {
		id   uuid.UUID
		file stored
		want error
	}{
		"big poster":           {poster, stored{MaxTheoryImageBytes + 1, png}, ErrTheoryMediaTooLarge.Err()},
		"a film as poster":     {poster, stored{1, mp4}, ErrTheoryMediaType.Err()},
		"an animated poster":   {poster, stored{1, "GIF89a...."}, ErrTheoryMediaType.Err()},
		"big subtitles":        {subtitles, stored{MaxTheorySubtitlesBytes + 1, vtt}, ErrTheoryMediaTooLarge.Err()},
		"a page as subtitles":  {subtitles, stored{1, "<html>"}, ErrTheoryMediaType.Err()},
		"another word for vtt": {subtitles, stored{1, "WEBVTTX"}, ErrTheoryMediaType.Err()},
	} {
		changed := storedFiles{film: files[film], poster: files[poster], subtitles: files[subtitles]}
		changed[c.id] = c.file
		require.ErrorIs(t, variant.ValidateContentMedia(changed), c.want, name)
	}
}

// Every file of a block is a file of the exercise: it is referenced, claimed and re-pointed like an attachment.
func TestContentFilesAreFilesOfTheTask(t *testing.T) {
	film, poster, subtitles := newID(), newID(), newID()
	variants := []Variant{{Tasks: []Task{theoryWith(ContentBlock{Type: ContentVideo, FileID: film, Name: "a.mp4",
		Poster: &AttachmentRef{FileID: poster, Name: "p.png"}, Subtitles: &AttachmentRef{FileID: subtitles, Name: "s.vtt"}})}}}
	shared := *variants[0].Tasks[0].Content[0].Poster
	assert.Equal(t, []uuid.UUID{film, poster, subtitles}, CollectFileIDs(variants))
	assert.Equal(t, []string{"a.mp4", "p.png", "s.vtt"}, []string{variants[0].Tasks[0].FileRefs()[0].Name, variants[0].Tasks[0].FileRefs()[1].Name, variants[0].Tasks[0].FileRefs()[2].Name})

	copied := variants[0]
	copied.Tasks = []Task{theoryWith(variants[0].Tasks[0].Content...)}
	moved := newID()
	variants[0].EachFileRef(func(ref *AttachmentRef) {
		if ref.FileID == poster {
			ref.FileID = moved
		}
	})
	assert.Equal(t, moved, variants[0].Tasks[0].Content[0].Poster.FileID)
	assert.Equal(t, shared.FileID, poster, "the reference of another holder is not changed under it")

	old, err := json.Marshal(ContentBlock{Type: ContentImage, FileID: film})
	require.NoError(t, err)
	assert.NotContains(t, string(old), "poster", "a block without the new fields is written as before")
}
