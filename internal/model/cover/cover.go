// Package coverModel chooses the generated cover of a module: the backend picks the parts, the sites draw them.
package coverModel

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"regexp"
	"slices"
	"sort"
	"strings"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/backend/internal/model/usertext"
)

// MaxObjects is the most parts one cover holds.
const MaxObjects = 3

// KeyPurpose names the key the seeds are made with.
const KeyPurpose = "module-cover-v1"

// Cover is what a site draws a module with. Objects are part ids, the main one first; none means the form made of the
// letters of the name. Seed fixes the arrangement: it follows the module, not its name.
type Cover struct {
	Objects []string `json:"Objects"`
	Seed    string   `json:"Seed"`
}

// Maker makes covers with a keyed seed, so that the seed does not tell the module. A nil Maker makes none.
type Maker struct{ key [32]byte }

type keyDeriver interface {
	DeriveKeys(purpose string) [][32]byte
}

// NewMaker takes the current key of the ring; every maker of one ring gives the same seeds.
func NewMaker(keys keyDeriver) *Maker {
	return &Maker{key: keys.DeriveKeys(KeyPurpose)[0]}
}

// Make is the cover of a module. The module is the catalog one: a copy made for an event keeps the arrangement of its
// origin. Only what the reader is shown anyway goes in: tags, name and description of the version on screen.
func (m *Maker) Make(module uuid.UUID, title string, tags []string, description string) *Cover {
	if m == nil {
		return nil
	}
	mac := hmac.New(sha256.New, m.key[:])
	mac.Write(module.Bytes())
	seed := hex.EncodeToString(mac.Sum(nil)[:8])
	return &Cover{Objects: Choose(seed, title, tags, description), Seed: seed}
}

// Module is the module whose arrangement a module takes: an event copy keeps that of the catalog one it was made from.
func Module(id uuid.UUID, eventCopy bool, forkedFrom uuid.NullUUID) uuid.UUID {
	if eventCopy && forkedFrom.Valid {
		return forkedFrom.UUID
	}
	return id
}

type matcher struct {
	usertext.CoverTopic
	re *regexp.Regexp
}

var matchers = compile()

const wordEdge = `[^\p{L}\p{N}]`

func compile() []matcher {
	out := make([]matcher, len(topics))
	for i, t := range topics {
		words := strings.ReplaceAll(t.Words, `\b`, `(?:`+wordEdge+`|$)`)
		out[i] = matcher{CoverTopic: t, re: regexp.MustCompile(`(?i)(?:^|` + wordEdge + `)((?:` + words + `))`)}
	}
	return out
}

// find lists the topics a text speaks of, in the order it mentions them.
func find(text string) []usertext.CoverTopic {
	type hit struct {
		at int
		usertext.CoverTopic
	}
	var hits []hit
	for _, m := range matchers {
		if at := m.re.FindStringSubmatchIndex(text); at != nil {
			hits = append(hits, hit{at[2], m.CoverTopic})
		}
	}
	sort.SliceStable(hits, func(i, j int) bool { return hits[i].at < hits[j].at })
	out := make([]usertext.CoverTopic, len(hits))
	for i, h := range hits {
		out[i] = h.CoverTopic
	}
	return out
}

// ofTag is the topic of one tag: the known tag itself, else the first one its words speak of.
func ofTag(tag string) (usertext.CoverTopic, bool) {
	tag = normalize(tag)
	for _, t := range topics {
		if strings.EqualFold(t.Tag, tag) {
			return t, true
		}
	}
	if hits := find(tag); len(hits) > 0 {
		return hits[0], true
	}
	return usertext.CoverTopic{}, false
}

func normalize(text string) string { return strings.Join(strings.Fields(text), " ") }

// Choose picks at most MaxObjects parts. The sources count in order: tags, title, description. The same input always
// gives the same parts.
func Choose(seed, title string, tags []string, description string) []string {
	sum := sha256.Sum256([]byte(seed))
	// reversed: a wide topic shows its second part first; full: the cover wants three parts rather than two.
	reversed, full := sum[0]&1 == 0, int(binary.BigEndian.Uint16(sum[1:3])&1)

	var tagged []usertext.CoverTopic
	for _, tag := range tags {
		if t, ok := ofTag(tag); ok {
			tagged = append(tagged, t)
		}
	}
	var hits []usertext.CoverTopic
	for _, source := range [][]usertext.CoverTopic{tagged, find(normalize(title)), find(normalize(description))} {
		source = slices.Clone(source)
		sort.SliceStable(source, func(i, j int) bool { return !wide[source[i].Tag] && wide[source[j].Tag] })
		for _, t := range source {
			if wide[t.Tag] && reversed {
				t.Parts = slices.Clone(t.Parts)
				slices.Reverse(t.Parts)
			}
			hits = append(hits, t)
		}
	}

	objects := []string{}
	add := func(part string) bool {
		if len(objects) == MaxObjects || slices.Contains(objects, part) {
			return false
		}
		objects = append(objects, part)
		return true
	}
	if len(hits) == 0 {
		return objects
	}
	// A narrow leading topic shows both of its first parts (ssh: terminal and key), then every other one adds a part.
	if !wide[hits[0].Tag] {
		for _, part := range hits[0].Parts[:min(2, len(hits[0].Parts))] {
			add(part)
		}
	}
	rest := hits
	if len(objects) > 0 {
		rest = hits[1:]
	}
	for _, t := range rest {
		for _, part := range t.Parts {
			if !slices.Contains(objects, part) {
				add(part)
				break
			}
		}
	}
	if len(objects) < 2+full {
		for _, part := range hits[0].Parts {
			add(part)
		}
	}
	return objects
}

// KnownTags are the known technology tags a query means: by a part of the tag, a synonym or a topic, in Ukrainian or
// English. An empty query means all of them.
func KnownTags(query string) []string {
	query = strings.ToLower(normalize(query))
	var named []usertext.CoverTopic
	if len([]rune(query)) > 1 {
		named = find(query)
	}
	out := []string{}
	for _, t := range topics {
		contains := func(term string) bool { return strings.Contains(strings.ToLower(term), query) }
		isNamed := slices.ContainsFunc(named, func(n usertext.CoverTopic) bool { return n.Tag == t.Tag })
		// One letter is too little for the synonyms: it starts a tag.
		if len([]rune(query)) == 1 && strings.HasPrefix(t.Tag, query) ||
			len([]rune(query)) != 1 && (contains(t.Tag) || isNamed || slices.ContainsFunc(t.Search, contains)) {
			out = append(out, t.Tag)
		}
	}
	return out
}
