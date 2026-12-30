package eventContentModel

import (
	"encoding/json"
	"hash/fnv"
	"time"
)

// DocumentVersion is the version of a document in the form the version of a setting takes (ETag and If-Match). No row
// keeps a moment for the main page alone, so it is made of the document itself: other content is another version, and
// publishing the same content changes nothing.
func DocumentVersion(d Document) time.Time {
	h := fnv.New64a()
	// Through a generic value: the same content gives the same bytes, however it was written down.
	raw, err := json.Marshal(d)
	if err == nil {
		var generic any
		if err = json.Unmarshal(raw, &generic); err == nil {
			raw, _ = json.Marshal(generic)
		}
	}
	_, _ = h.Write(raw)
	return time.UnixMicro(int64(h.Sum64()>>11) + 1).UTC()
}

// EditorDocument is the document the editor of the main page shows: the draft, else the published one.
func EditorDocument(landing Document, draft *Document) Document {
	if draft != nil {
		return *draft
	}
	return landing
}
