package teamChallengeModel_test

import (
	"encoding/json"
	"slices"
	"testing"

	"github.com/gofrs/uuid"

	teamChallengeModel "github.com/cybericebox/platform/backend/internal/model/teamChallenge"
)

func TestLockedSnapshotKeepsOnlyNameDifficultyAndKind(t *testing.T) {
	fileID := uuid.Must(uuid.NewV7())
	full := json.RawMessage(`{"name":"Web 1","description":{"blocks":[]},"difficulty":2,"attachments":[{"file_id":"` + fileID.String() + `","name":"a.zip"}]}`)
	got, err := teamChallengeModel.LockedSnapshot(full)
	if err != nil {
		t.Fatal(err)
	}
	var fields map[string]json.RawMessage
	if err = json.Unmarshal(got, &fields); err != nil {
		t.Fatal(err)
	}
	if len(fields) != 3 || string(fields["name"]) != `"Web 1"` || string(fields["difficulty"]) != `2` || string(fields["kind"]) != `"practice"` {
		t.Fatalf("locked snapshot = %s", got)
	}
	theory, err := teamChallengeModel.LockedSnapshot(json.RawMessage(`{"name":"Read","kind":"theory","content":[{"type":"text"}]}`))
	if err != nil || string(theory) != `{"kind":"theory","name":"Read"}` {
		t.Fatalf("locked theory = %s, %v", theory, err)
	}
}

func TestLockedSnapshotRejectsCorruptSnapshot(t *testing.T) {
	if _, err := teamChallengeModel.LockedSnapshot(json.RawMessage(`[`)); err == nil {
		t.Fatal("a corrupt snapshot must not be passed through when locked")
	}
}

// The poster and the subtitles of a film are shown inside the page, so the media route opens them by the same rule.
func TestSnapshotMediaTakesPostersAndSubtitles(t *testing.T) {
	ids := make([]uuid.UUID, 6)
	for i := range ids {
		ids[i] = uuid.Must(uuid.NewV7())
	}
	image, film, poster, subtitles, embedPoster, stray := ids[0], ids[1], ids[2], ids[3], ids[4], ids[5]
	ref := func(id uuid.UUID) string { return `{"file_id":"` + id.String() + `","name":"x"}` }
	got, err := teamChallengeModel.SnapshotMedia(json.RawMessage(`{"kind":"theory","content":[
		{"type":"image","file_id":"` + image.String() + `","poster":` + ref(stray) + `},
		{"type":"video","file_id":"` + film.String() + `","poster":` + ref(poster) + `,"subtitles":` + ref(subtitles) + `},
		{"type":"embed","poster":` + ref(embedPoster) + `,"subtitles":` + ref(stray) + `}]}`))
	if err != nil || !slices.Equal(got, []uuid.UUID{image, film, poster, subtitles, embedPoster}) {
		t.Fatalf("media = %v, %v", got, err)
	}
}

func TestSnapshotAttachments(t *testing.T) {
	fileID := uuid.Must(uuid.NewV7())
	got, err := teamChallengeModel.SnapshotAttachments(json.RawMessage(`{"name":"x","attachments":[{"file_id":"` + fileID.String() + `","name":"a.zip"}]}`))
	if err != nil || len(got) != 1 || got[0].FileID != fileID || got[0].Name != "a.zip" {
		t.Fatalf("attachments = %+v, %v", got, err)
	}
	none, err := teamChallengeModel.SnapshotAttachments(json.RawMessage(`{"name":"x"}`))
	if err != nil || len(none) != 0 {
		t.Fatalf("no attachments = %+v, %v", none, err)
	}
}

func TestPrerequisitesLock(t *testing.T) {
	if teamChallengeModel.PrerequisitesLock(nil) {
		t.Fatal("no prerequisites never locks")
	}
	if teamChallengeModel.PrerequisitesLock([]bool{true, true}) {
		t.Fatal("solved prerequisites unlock")
	}
	if !teamChallengeModel.PrerequisitesLock([]bool{true, false}) {
		t.Fatal("an unsolved prerequisite locks")
	}
}
