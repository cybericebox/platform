package adminAudit

import (
	"context"
	"encoding/json"
	"regexp"
	"slices"
	"strings"

	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
)

// Target is one object an entry acted on, as the journal shows it.
type Target struct {
	Kind string `json:"Kind"`
	ID   string `json:"ID"`
	// Name is what a person reads; empty when the kind has none or the person's account is gone.
	Name string `json:"Name"`
	// Exists: the object is still there and can be opened.
	Exists bool `json:"Exists"`
}

// StoredTarget is the name of one object as it was when the entry was written. A person's name is never stored:
// PersonID names whose name completes it when the journal is read, so a deleted account leaves none behind.
type StoredTarget struct {
	Kind string `json:"Kind"`
	// Ref is the id as the entry's Target holds it; ID is the object to open (they differ for a task attached to
	// an event).
	Ref      string    `json:"Ref"`
	ID       string    `json:"ID"`
	Name     string    `json:"Name"`
	PersonID uuid.UUID `json:"PersonID"`
}

const (
	kindUser = "user"
	kindRole = "role"
)

type targetRef struct{ kind, ref string }

// routeKinds maps the names of route parameters (and of the older target tokens) to kinds.
var routeKinds = map[string]string{
	"eventID": "event", "teamID": "team", "userID": kindUser, "participant": kindUser, "agentID": "agent",
	"exerciseID": "exercise", "challengeID": "challenge", "labID": "test-lab", "deployID": "test-lab",
	"groupID": "group", "grantID": "grant", "staffID": "grant", "bannerID": "banner", "broadcastID": "broadcast",
	"providerId": "mail-provider", "reservationID": "reservation", "resource_reservation": "reservation",
	"requestID": "change-request", "resource_change": "change-request", "alarmID": "alarm", "resource_alarm": "alarm"}

// TargetKinds are the kinds a Target can have (and the values of the targetKind filter), sorted. A test holds them
// against the audited routes.
var TargetKinds = []string{
	"agent", "alarm", "assignment", "attempt", "banner", "block-preset", "booking", "broadcast",
	"case", "challenge", "change-request", "device", "dismissal", "dispatch", "elevation", "email-template",
	"error-group", "event", "exercise", "fairplay-finding", "form", "grant", "group", "hint",
	"inapp-template", "job", "mail-provider", "page", "passkey", "proposal", "report", "reservation",
	"role", "run", "saved-template", "screen", "second-factor", "secret", "selection", "stage",
	"task", "team", "team-challenge", "test-lab", "totp", "upload", "user", "variant",
	"version",
}

// paramKind is the kind of a route parameter no table names: "teamChallengeID" is "team-challenge".
func paramKind(key string) string {
	key = strings.TrimSuffix(strings.TrimSuffix(key, "ID"), "Id")
	return strings.ToLower(camelBoundary.ReplaceAllString(key, "$1-$2"))
}

var camelBoundary = regexp.MustCompile(`([a-z0-9])([A-Z])`)

// segmentKinds says what ":id" (and ":templateID") stands for by the route segment in front of it.
var segmentKinds = map[string]string{
	"events": "event", "exercises": "exercise", "groups": "group", "email": "email-template",
	"inapp": "inapp-template", "in-app": "inapp-template", "custom": "saved-template",
	"block-presets": "block-preset", "passkeys": "passkey", "sessions": "session",
}

// targetRefs splits an entry's target ("event:<id> team:<id>") into the objects it names. The route says what a
// bare parameter name such as "id" means.
func targetRefs(route, target string) []targetRef {
	var out []targetRef
	for _, token := range strings.Fields(target) {
		key, ref, ok := strings.Cut(token, ":")
		if !ok || key == "bulk" || key == "source" {
			continue
		}
		kind := key
		switch {
		case key == "id" || key == "templateID":
			// The error journal's groups are not access groups.
			kind = segmentKinds[segmentBefore(route, ":"+key)]
		case key == "groupID" && strings.Contains(route, "/admin/errors/"):
			kind = "error-group"
		case routeKinds[key] != "":
			kind = routeKinds[key]
		default:
			kind = paramKind(key)
		}
		if kind == "" {
			kind = key
		}
		out = append(out, targetRef{kind: kind, ref: ref})
	}
	return out
}

func segmentBefore(route, param string) string {
	parts := strings.Split(route, "/")
	for i := 1; i < len(parts); i++ {
		if parts[i] == param {
			return parts[i-1]
		}
	}
	return ""
}

var address = regexp.MustCompile(`[^\s@]+@[^\s@]+\.[^\s@]+`)

// noAddress drops a name that holds an e-mail address: the journal never keeps one.
func noAddress(name string) string {
	if address.MatchString(name) {
		return ""
	}
	return name
}

// TargetKindsOf are the kinds of the objects of an entry, each once.
func TargetKindsOf(route, target string) []string {
	out := []string{}
	for _, r := range targetRefs(route, target) {
		if !slices.Contains(out, r.kind) {
			out = append(out, r.kind)
		}
	}
	return out
}

// resolve reads the objects behind the refs (and the people in persons) in one query.
func (u *UseCase) resolve(
	ctx context.Context,
	refs []targetRef,
	persons []uuid.UUID,
) (map[targetRef]postgres.ResolveAuditTargetsRow, error) {
	params := postgres.ResolveAuditTargetsParams{Ids: persons, RoleKeys: []string{}}
	for _, r := range refs {
		if r.kind == kindRole {
			params.RoleKeys = append(params.RoleKeys, r.ref)
		} else if id, err := uuid.FromString(r.ref); err == nil {
			params.Ids = append(params.Ids, id)
		}
	}
	found := map[targetRef]postgres.ResolveAuditTargetsRow{}
	if len(params.Ids) == 0 && len(params.RoleKeys) == 0 {
		return found, nil
	}
	rows, err := u.repo.ResolveAuditTargets(ctx, params)
	if err != nil {
		return nil, err
	}
	for _, row := range rows {
		found[targetRef{kind: row.Kind, ref: row.Ref}] = row
	}
	return found, nil
}

// SnapshotTargets reads the names of what a request is about to act on, so that a deleted object keeps its name in
// the entry (Entry.Known). A failed read only loses names.
func (u *UseCase) SnapshotTargets(ctx context.Context, route, target string) []StoredTarget {
	refs := targetRefs(route, target)
	found, err := u.resolve(ctx, refs, nil)
	if err != nil {
		log.Warn().Err(err).Str("route", route).Msg("Failed to read the names of an admin audit target")
		return nil
	}
	var out []StoredTarget
	for _, r := range refs {
		row, ok := found[r]
		if !ok || r.kind == kindUser {
			continue
		}
		out = append(out, StoredTarget{
			Kind: r.kind, Ref: r.ref, ID: row.ObjectID, Name: noAddress(row.Name), PersonID: row.PersonID,
		})
	}
	return out
}

// storedNames is what one entry keeps: the current names, and for objects already gone the ones read before the
// action.
func (u *UseCase) storedNames(ctx context.Context, entry Entry) []StoredTarget {
	out := u.SnapshotTargets(ctx, entry.Route, entry.Target)
	have := map[targetRef]bool{}
	for _, s := range out {
		have[targetRef{kind: s.Kind, ref: s.Ref}] = true
	}
	for _, s := range entry.Known {
		if !have[targetRef{kind: s.Kind, ref: s.Ref}] {
			out = append(out, s)
		}
	}
	if out == nil {
		out = []StoredTarget{}
	}
	return out
}

// TargetsOf is the objects of every entry of a page (in the order of rows), all read in one query.
func (u *UseCase) TargetsOf(ctx context.Context, rows []postgres.AdminAuditLog) ([][]Target, error) {
	refs := make([][]targetRef, len(rows))
	stored := make([]map[targetRef]StoredTarget, len(rows))
	var all []targetRef
	var persons []uuid.UUID
	for i, row := range rows {
		refs[i] = targetRefs(row.Route, row.Target)
		all = append(all, refs[i]...)
		var names []StoredTarget
		if len(row.TargetNames) > 0 {
			if err := json.Unmarshal(row.TargetNames, &names); err != nil {
				return nil, err
			}
		}
		stored[i] = map[targetRef]StoredTarget{}
		for _, s := range names {
			stored[i][targetRef{kind: s.Kind, ref: s.Ref}] = s
			if s.PersonID != uuid.Nil {
				persons = append(persons, s.PersonID)
			}
		}
	}
	found, err := u.resolve(ctx, all, persons)
	if err != nil {
		return nil, err
	}
	out := make([][]Target, len(rows))
	for i := range rows {
		out[i] = make([]Target, 0, len(refs[i]))
		for _, r := range refs[i] {
			current, exists := found[r]
			t := Target{Kind: r.kind, ID: r.ref, Name: current.Name, Exists: exists && current.Present}
			person, personName := current.PersonID, current.PersonName
			if exists {
				t.ID = current.ObjectID
			}
			if s, ok := stored[i][r]; ok {
				t.ID, t.Name = s.ID, s.Name
				if s.PersonID != uuid.Nil {
					person = s.PersonID
					personName = found[targetRef{kind: kindUser, ref: person.String()}].Name
				}
			}
			t.Name = joinNames(t.Name, personName)
			if r.kind == "device" {
				t.Name = r.ref
			}
			out[i] = append(out[i], t)
		}
	}
	return out, nil
}

func joinNames(object, person string) string {
	if object == "" || person == "" {
		return object + person
	}
	return object + " — " + person
}
