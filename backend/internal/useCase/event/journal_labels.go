package event

import (
	"encoding/json"
	"strings"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventJournalRepo"
	eventJournalModel "github.com/cybericebox/platform/backend/internal/model/eventJournal"
)

// labelCollector gathers the ids a page of the log shows, by what they name, each once.
type labelCollector struct {
	seen map[uuid.UUID]bool
	ids  eventJournalRepo.LabelIDs
}

func (c *labelCollector) add(kind string, id uuid.UUID) {
	if id == uuid.Nil || c.seen[id] {
		return
	}
	switch kind {
	case "team":
		c.ids.Teams = append(c.ids.Teams, id)
	case "challenge":
		c.ids.Challenges = append(c.ids.Challenges, id)
	case "task":
		c.ids.Tasks = append(c.ids.Tasks, id)
	case "page":
		c.ids.Pages = append(c.ids.Pages, id)
	case "stage":
		c.ids.Stages = append(c.ids.Stages, id)
	case "form":
		c.ids.Forms = append(c.ids.Forms, id)
	case "person":
		c.ids.People = append(c.ids.People, id)
	default:
		return
	}
	c.seen[id] = true
}

// objectKinds is what the object an entry is about names, by its object type.
var objectKinds = map[string]string{
	eventJournalModel.ObjectTeam: "team", eventJournalModel.ObjectParticipant: "person", eventJournalModel.ObjectStaff: "person",
	eventJournalModel.ObjectTask: "task", eventJournalModel.ObjectChallenge: "challenge", eventJournalModel.ObjectPage: "page",
	eventJournalModel.ObjectStage: "stage", eventJournalModel.ObjectForm: "form",
}

// factKind says what an id in a fact by its name names; "" for an id the log does not name (an event, a file, a lab).
func factKind(key string) string {
	switch {
	case strings.HasSuffix(key, "team_id") || strings.HasSuffix(key, "team_ids"):
		return "team"
	case strings.HasSuffix(key, "challenge_id"):
		return "challenge"
	case key == "event_exercise_id" || key == "task_id":
		return "task"
	case key == "page_id":
		return "page"
	case key == "stage_id":
		return "stage"
	case key == "form_id":
		return "form"
	case strings.HasSuffix(key, "user_id") || key == "captain_id" || key == "person":
		return "person"
	}
	return ""
}

func (c *labelCollector) facts(raw []byte) {
	if len(raw) == 0 {
		return
	}
	var facts map[string]any
	if json.Unmarshal(raw, &facts) != nil {
		return
	}
	for key, value := range facts {
		kind := factKind(key)
		if kind == "" {
			continue
		}
		// A fact is one id or a list of ids (the teams added to a part).
		values, isList := value.([]any)
		if !isList {
			values = []any{value}
		}
		for _, one := range values {
			if s, ok := one.(string); ok {
				if id, err := uuid.FromString(s); err == nil {
					c.add(kind, id)
				}
			}
		}
	}
}

// journalLabelIDs collects the ids of the objects and of the facts of a page of the log.
func journalLabelIDs(items []JournalEntryView) eventJournalRepo.LabelIDs {
	c := &labelCollector{seen: map[uuid.UUID]bool{}}
	for _, it := range items {
		if kind, ok := objectKinds[it.ObjectType]; ok {
			c.add(kind, it.ObjectID)
		}
		c.facts(it.Before)
		c.facts(it.After)
	}
	return c.ids
}
