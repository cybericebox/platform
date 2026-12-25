package exerciseModel

import (
	"encoding/json"

	"github.com/gofrs/uuid"
)

// Sources is the source code the images and files of a module were built from: one private packed file kept with a
// version. It never reaches participants, and its access level is that of secret values.
type Sources struct {
	FileID uuid.UUID `json:"file"`
	// Hash is the fingerprint of the packed content (names and bytes), whatever the file it is stored in.
	Hash string `json:"hash"`
	// Files and Size are the number of source files and their unpacked size together.
	Files int   `json:"files"`
	Size  int64 `json:"size"`
}

// SourcesHash is the fingerprint of the version's sources ("" without sources).
func (v ExerciseVersion) SourcesHash() string {
	if v.Sources == nil {
		return ""
	}
	return v.Sources.Hash
}

// MarshalSources is the stored form of the sources (nil without them).
func MarshalSources(s *Sources) ([]byte, error) {
	if s == nil {
		return nil, nil
	}
	return json.Marshal(s)
}

// UnmarshalSources reads the stored form of the sources.
func UnmarshalSources(b []byte) (*Sources, error) {
	if len(b) == 0 {
		return nil, nil
	}
	var s Sources
	if err := json.Unmarshal(b, &s); err != nil {
		return nil, err
	}
	return &s, nil
}
