package teamChallengeModel

import (
	"encoding/json"

	"github.com/gofrs/uuid"
)

// Attachment is a file reference of a pinned task snapshot.
type Attachment struct {
	FileID uuid.UUID `json:"file_id"`
	Name   string    `json:"name"`
}

// PrerequisitesLock reports whether a challenge stays locked for a team: it
// is locked while any of its prerequisites is unsolved by that team.
func PrerequisitesLock(solved []bool) bool {
	for _, ok := range solved {
		if !ok {
			return true
		}
	}
	return false
}

// LockedSnapshot reduces a pinned snapshot to what a locked challenge may
// show: its name, difficulty and whether it is theory or practice (a board counts them apart). Everything else stays
// hidden.
func LockedSnapshot(snapshot json.RawMessage) (json.RawMessage, error) {
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(snapshot, &fields); err != nil {
		return nil, err
	}
	locked := make(map[string]json.RawMessage, 3)
	for _, key := range []string{"name", "difficulty"} {
		if value, ok := fields[key]; ok {
			locked[key] = value
		}
	}
	locked["kind"] = json.RawMessage(`"practice"`)
	if string(fields["kind"]) == `"theory"` {
		locked["kind"] = fields["kind"]
	}
	return json.Marshal(locked)
}

// SnapshotContentFiles reads the files a theory task offers to download: its file blocks.
func SnapshotContentFiles(snapshot json.RawMessage) ([]Attachment, error) {
	var value struct {
		Kind    string `json:"kind"`
		Content []struct {
			Type   string    `json:"type"`
			FileID uuid.UUID `json:"file_id"`
			Name   string    `json:"name"`
		} `json:"content"`
	}
	if err := json.Unmarshal(snapshot, &value); err != nil {
		return nil, err
	}
	var files []Attachment
	for _, block := range value.Content {
		if value.Kind == "theory" && block.Type == "file" && !block.FileID.IsNil() {
			files = append(files, Attachment{FileID: block.FileID, Name: block.Name})
		}
	}
	return files, nil
}

// mediaRef is the file of a poster or of subtitles in a snapshot.
type mediaRef struct {
	FileID uuid.UUID `json:"file_id"`
}

// SnapshotMedia reads the files of a pinned snapshot that are shown inside the page: the pictures and films of a
// theory task. A practice task has none, whatever it attaches.
func SnapshotMedia(snapshot json.RawMessage) ([]uuid.UUID, error) {
	var value struct {
		Kind    string `json:"kind"`
		Content []struct {
			Type      string    `json:"type"`
			FileID    uuid.UUID `json:"file_id"`
			Poster    mediaRef  `json:"poster"`
			Subtitles mediaRef  `json:"subtitles"`
		} `json:"content"`
	}
	if err := json.Unmarshal(snapshot, &value); err != nil {
		return nil, err
	}
	if value.Kind != "theory" {
		return nil, nil
	}
	var ids []uuid.UUID
	for _, block := range value.Content {
		if (block.Type == "image" || block.Type == "video") && !block.FileID.IsNil() {
			ids = append(ids, block.FileID)
		}
		// The poster and the subtitles of a film are shown inside the page too, under the same access rule.
		if (block.Type == "video" || block.Type == "embed") && !block.Poster.FileID.IsNil() {
			ids = append(ids, block.Poster.FileID)
		}
		if block.Type == "video" && !block.Subtitles.FileID.IsNil() {
			ids = append(ids, block.Subtitles.FileID)
		}
	}
	return ids, nil
}

// SnapshotAttachments reads the attachment references of a pinned snapshot.
func SnapshotAttachments(snapshot json.RawMessage) ([]Attachment, error) {
	var value struct {
		Attachments []Attachment `json:"attachments"`
	}
	if err := json.Unmarshal(snapshot, &value); err != nil {
		return nil, err
	}
	if value.Attachments == nil {
		return []Attachment{}, nil
	}
	return value.Attachments, nil
}
