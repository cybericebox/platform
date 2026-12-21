package exerciseModel

import (
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"github.com/gofrs/uuid"
)

func TestNarrativeNormalizeDropsEmptyParts(t *testing.T) {
	cover := uuid.Must(uuid.NewV7())
	n := Narrative{CoverFileID: &cover, Story: json.RawMessage(" { \"root\" : {} } "), Solution: json.RawMessage("null")}.Normalize()
	if string(n.Story) != `{"root":{}}` {
		t.Fatalf("story = %s, want it compact", n.Story)
	}
	if n.Solution != nil {
		t.Fatalf("a null solution must be none, got %s", n.Solution)
	}
	nilCover := uuid.Nil
	if got := (Narrative{CoverFileID: &nilCover}).Normalize(); got.CoverFileID != nil || !got.IsZero() {
		t.Fatalf("a nil cover id must be none, got %+v", got)
	}
}

func TestNarrativeStoredFormRoundTrips(t *testing.T) {
	cover := uuid.Must(uuid.NewV7())
	in := Narrative{CoverFileID: &cover, Story: json.RawMessage(`{"root":{"children":[]}}`), Solution: json.RawMessage(`{"root":{}}`)}
	raw, err := MarshalNarrative(in)
	if err != nil {
		t.Fatal(err)
	}
	out, err := UnmarshalNarrative(raw)
	if err != nil {
		t.Fatal(err)
	}
	if out.CoverFileID == nil || *out.CoverFileID != cover || string(out.Story) != string(in.Story) || string(out.Solution) != string(in.Solution) {
		t.Fatalf("round trip = %+v, want %+v", out, in)
	}
	empty, err := MarshalNarrative(Narrative{})
	if err != nil || string(empty) != "{}" {
		t.Fatalf("an empty narrative is stored as {}, got %s, %v", empty, err)
	}
	if none, err := UnmarshalNarrative(nil); err != nil || !none.IsZero() {
		t.Fatalf("no stored value is no narrative, got %+v, %v", none, err)
	}
}

func TestNarrativeValidate(t *testing.T) {
	big := json.RawMessage(`{"root":"` + strings.Repeat("a", MaxNarrativeBytes) + `"}`)
	for _, tc := range []struct {
		name string
		n    Narrative
		bad  string
	}{
		{"empty", Narrative{}, ""},
		{"documents", Narrative{Story: json.RawMessage(`{"root":{}}`), Solution: json.RawMessage(`{"root":{}}`)}, ""},
		{"story is not an object", Narrative{Story: json.RawMessage(`"text"`)}, "story"},
		{"solution is not json", Narrative{Solution: json.RawMessage(`{broken`)}, "solution"},
		{"story too big", Narrative{Story: big}, "story"},
		{"substitution in the story", Narrative{Story: json.RawMessage(`{"root":{"text":"the flag is {{task.one}}"}}`)}, "story"},
		{"escaped braces are text", Narrative{Story: json.RawMessage(`{"root":{"text":"write \\\\{{ literally"}}`)}, ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			err := tc.n.Validate()
			if tc.bad == "" {
				if err != nil {
					t.Fatalf("Validate = %v, want nil", err)
				}
				return
			}
			if !errors.Is(err, ErrNarrativeInvalid.Err()) {
				t.Fatalf("Validate = %v, want ErrNarrativeInvalid", err)
			}
			var withContext interface{ PublicContext() map[string]any }
			if !errors.As(err, &withContext) || withContext.PublicContext()["field"] != tc.bad {
				t.Fatalf("the error must name the field %q, got %v", tc.bad, err)
			}
		})
	}
}

func TestVersionFileIDsHoldTheCover(t *testing.T) {
	cover, attachment := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	v := ExerciseVersion{
		Narrative: Narrative{CoverFileID: &cover},
		Variants:  []Variant{{Tasks: []Task{{Attachments: []AttachmentRef{{FileID: attachment, Name: "a"}}}}}},
	}
	ids := v.FileIDs()
	if len(ids) != 2 || ids[0] != attachment || ids[1] != cover {
		t.Fatalf("FileIDs = %v, want the attachment and the cover", ids)
	}
}
