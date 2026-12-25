package exercise

//go:generate go run ../../../tools/archiveschema -schema 2.0 -o ../../../pkg/exercisecheck/cib-exercise-2.0.schema.json

import (
	"bytes"
	"encoding/json"
	"reflect"
	"strconv"

	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

// A rich text (a description, a story, the text of a theory block): plain text, or a document of the editor
// {"root":{"type":"root","children":[...]}}, or nothing.
var schemaRichText = map[string]any{"oneOf": []any{
	map[string]any{"type": []string{"string", "null"}},
	map[string]any{"type": "object", "required": []string{"root"}, "properties": map[string]any{
		"root": map[string]any{"type": "object", "required": []string{"type", "children"}, "properties": map[string]any{
			"type": map[string]any{"const": "root"}, "children": map[string]any{"type": "array"},
		}},
	}},
}}

// Control characters as unicode.IsControl reads them: a single line takes none, a multi-line text takes \n and \t.
const (
	schemaOneLine   = `^[^\x00-\x1F\x7F-\x9F]*$`
	schemaManyLines = `^[^\x00-\x08\x0B-\x1F\x7F-\x9F]*$`
	schemaNotBlank  = `\S`
)

type object = map[string]any

// ArchiveDocumentSchema2 is the JSON Schema (draft 2020-12) of an exercise document that declares cib-exercise/2.0: the
// description of a finished module, for people, editors and the assistant. It is the shape of ArchiveDocumentSchema
// narrowed by the content rules JSON Schema can say without guessing. It is stricter than the import, which also takes
// an unfinished draft: pkg/exercisecheck decides what is accepted and what can be published. Numbers come from the model
// (exerciseModel.Limits).
func ArchiveDocumentSchema2() ([]byte, error) {
	g := &schemaGenerator{defs: object{}, names: map[reflect.Type]string{}}
	root := g.ref(reflect.TypeFor[archiveDocV2]())
	limits := exerciseModel.Limits()

	def := func(name string) object { return g.defs[name].(object) }
	properties := func(name string) object { return def(name)["properties"].(object) }

	properties("archiveDocV2")["schema"] = object{"const": archiveSchemaTheory}
	// The 1.0 schema asks for these; the import takes a draft without them, publication does not.
	for _, name := range []string{"archiveVersionV2", "archiveTaskV2", "archiveHintV2"} {
		delete(def(name), "required")
	}

	exerciseCard := properties("archiveExerciseV2")
	exerciseCard["name"] = object{"type": "string", "minLength": limits.NameMin, "maxLength": limits.NameMax}
	exerciseCard["description"] = object{"type": "string", "maxLength": limits.Description}
	exerciseCard["tags"] = object{"type": "array", "maxItems": limits.Tags,
		"items": object{"type": "string", "minLength": 1, "maxLength": limits.Tag, "pattern": schemaNotBlank}}

	schemaVariant2(g, limits)
	properties("archiveDeviceV2")["start_after"] = object{"type": "array", "maxItems": limits.StartAfter, "uniqueItems": true,
		"items": object{"type": "string", "minLength": 1}, "description": "nodes only: names of the nodes this node starts after; never itself and never in a circle"}
	schemaTask2(g, limits)
	schemaContent2(g, limits)
	schemaAnswer2(g, limits)
	schemaLinkedAnswer2(g, limits)
	schemaState2(g, limits)

	doc := object{
		"$schema":     "https://json-schema.org/draft/2020-12/schema",
		"title":       archiveSchemaTheory,
		"description": "The exercise document of a task archive (exercise.json), schema cib-exercise/2.0. Generated from the structs and limits of the platform. It describes a finished module. The import also accepts unfinished drafts; pkg/exercisecheck decides what is accepted and what can be published.",
		"$ref":        root["$ref"],
		"$defs":       g.defs,
	}
	var out bytes.Buffer
	encoder := json.NewEncoder(&out)
	encoder.SetEscapeHTML(false)
	encoder.SetIndent("", "  ")
	if err := encoder.Encode(doc); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

// describe adds a description to the schema of a key, keeping its constraints.
func describe(properties object, key, text string) {
	out := object{"description": text}
	if own, ok := properties[key].(object); ok {
		for k, v := range own {
			out[k] = v
		}
	}
	properties[key] = out
}

// schemaVariant2 splits a variant: a linked one (linked_to) holds only its own parts and its tasks only their own
// answer values and attachments, so nothing about a task of its base is required of it.
func schemaVariant2(g *schemaGenerator, limits exerciseModel.DocumentLimits) {
	full := g.defs["archiveVariantV2"].(object)
	own := full["properties"].(object)
	own["weight"] = object{"type": "integer", "minimum": 1, "maximum": limits.VariantWeight}
	own["linked_to"] = object{"type": "null"}
	describe(own, "index", "ignored: the number of a variant is its position")
	delete(own, "device_images")

	linkedTask := object{"type": "object", "additionalProperties": false, "properties": object{
		"id": object{"type": "string"},
		"check": object{"type": "object", "additionalProperties": false, "properties": object{
			"answer": object{"$ref": "#/$defs/linkedAnswer"},
		}},
		"attachments": object{"type": "array", "items": object{"$ref": "#/$defs/archiveAttachmentV2"}},
	}}
	linked := object{"type": "object", "additionalProperties": false, "required": []string{"linked_to"},
		"description": "A linked variant: linked_to is the 1-based position of its base, which is not linked itself. Its tasks are the base's, in the same number and order, or absent.",
		"properties": object{
			"linked_to":     object{"type": "integer", "minimum": 1},
			"id":            own["id"],
			"index":         own["index"],
			"note":          own["note"],
			"weight":        own["weight"],
			"device_images": object{"type": "object", "additionalProperties": g.of(reflect.TypeFor[archiveImageV2]())},
			"tasks":         object{"type": "array", "items": linkedTask},
		}}
	g.defs["archiveVariantV2"] = object{
		"if":   object{"type": "object", "required": []string{"linked_to"}, "properties": object{"linked_to": object{"type": "integer"}}},
		"then": linked,
		"else": full,
	}
}

func schemaTask2(g *schemaGenerator, limits exerciseModel.DocumentLimits) {
	task := g.defs["archiveTaskV2"].(object)
	own := task["properties"].(object)
	own["key"] = object{"type": "string", "pattern": "^$|" + limits.KeyPattern}
	own["name"] = object{"type": "string", "description": "required to publish: trimmed, within the name limits of the exercise"}
	describe(own, "difficulty", "required to publish a practice task; a draft may leave it out, and nothing fills it in")
	own["description"] = schemaRichText
	own["requires"] = object{"type": "array", "maxItems": limits.Requires, "uniqueItems": true,
		"items": object{"type": "string", "pattern": limits.KeyPattern}}
	own["content"] = object{"type": "array", "maxItems": limits.ContentBlocks, "items": object{"$ref": "#/$defs/archiveContentV2"}}
	// Publication only: the number and the size of the hints.
	hints := own["hints"].(object)
	hints["description"] = "publication takes a limited number of hints, each with text"

	task["if"] = object{"required": []string{"kind"}, "properties": object{"kind": object{"const": string(exerciseModel.TaskKindTheory)}}}
	task["then"] = object{"properties": object{
		"difficulty":   false,
		"description":  object{"type": "null"},
		"check":        object{"type": "object", "maxProperties": 0},
		"hints":        object{"maxItems": 0},
		"placeholders": object{"maxItems": 0},
	}}
	task["else"] = object{"properties": object{"content": object{"maxItems": 0}}}

	check := g.defs["archiveCheckV2"].(object)
	check["description"] = "at most one of answer and state; publication requires exactly one in every practice task"
	check["allOf"] = []any{object{"not": object{"required": []string{"answer", "state"}}}}
}

// schemaContent2 is one block of a theory task: the keys and the requirements of each type.
func schemaContent2(g *schemaGenerator, limits exerciseModel.DocumentLimits) {
	block := g.defs["archiveContentV2"].(object)
	own := block["properties"].(object)
	own["doc"] = schemaRichText
	own["file"] = object{"type": "string"}
	own["name"] = object{"type": "string", "maxLength": limits.FileName, "pattern": `^[^/\\\x00-\x1F\x7F-\x9F]*$`}
	label := object{"type": "string", "maxLength": limits.BlockLabel, "pattern": schemaOneLine}
	own["alt"], own["title"], own["caption"] = label, label, label
	own["poster"] = object{"type": "string", "description": "a picture file of the task folder shown until the film is played: png, jpeg or webp, up to " + strconv.FormatInt(limits.ImageBytes>>20, 10) + " MB"}
	own["subtitles"] = object{"type": "string", "description": "a WebVTT file of the task folder, up to " + strconv.FormatInt(limits.SubtitlesBytes>>20, 10) + " MB"}
	block["required"] = []string{"type"}

	absent := object{"type": "string", "maxLength": 0}
	only := func(kind exerciseModel.ContentType, required []string, allowed ...string) object {
		forbidden := object{}
		keep := map[string]bool{"type": true}
		for _, key := range allowed {
			keep[key] = true
		}
		for key := range own {
			if !keep[key] {
				forbidden[key] = absent
			}
		}
		if _, ok := forbidden["doc"]; ok {
			forbidden["doc"] = false
		}
		then := object{"properties": forbidden}
		if len(required) > 0 {
			then["required"] = required
		}
		return object{"if": object{"required": []string{"type"}, "properties": object{"type": object{"const": string(kind)}}}, "then": then}
	}
	file := []string{"file"}
	rules := []any{
		only(exerciseModel.ContentText, []string{"doc"}, "doc"),
		only(exerciseModel.ContentImage, file, "file", "name", "alt", "caption"),
		only(exerciseModel.ContentVideo, file, "file", "name", "title", "caption", "poster", "subtitles"),
		only(exerciseModel.ContentFile, file, "file", "name"),
		only(exerciseModel.ContentEmbed, []string{"provider", "video_id"}, "provider", "video_id", "title", "caption", "poster"),
		object{"if": object{"required": []string{"file"}}, "then": object{"properties": object{"file": object{"minLength": 1}}}},
	}
	for _, provider := range []exerciseModel.EmbedProvider{exerciseModel.EmbedYouTube, exerciseModel.EmbedVimeo} {
		rules = append(rules, object{
			"if": object{"required": []string{"type", "provider"}, "properties": object{
				"type": object{"const": string(exerciseModel.ContentEmbed)}, "provider": object{"const": string(provider)}}},
			"then": object{"properties": object{"video_id": object{"pattern": limits.VideoIDPatterns[provider]}}},
		})
	}
	block["allOf"] = rules
}

// schemaAnswer2 is check.answer by its type.
func schemaAnswer2(g *schemaGenerator, limits exerciseModel.DocumentLimits) {
	answer := g.defs["archiveAnswerV2"].(object)
	own := answer["properties"].(object)
	answer["required"] = []string{"type"}

	own["input_hint"] = object{"type": "string", "maxLength": limits.InputHint, "pattern": schemaOneLine}
	own["accept"] = object{"type": "array", "maxItems": limits.Accept, "uniqueItems": true, "items": object{
		"type": "string", "maxLength": limits.TextRunes,
		"allOf": []any{object{"pattern": schemaNotBlank}, object{"pattern": schemaOneLine}, object{"not": object{"pattern": `\{\{`}}},
	}}
	own["pattern"] = object{"type": "string", "maxLength": limits.Pattern, "not": object{"pattern": `\{\{`},
		"description": "RE2; it must match the whole answer and must not match the empty one"}

	// An item of a column: not blank, bounded, no control characters but a line break and a tab.
	text := func(limit int) object {
		return object{"type": "string", "maxLength": limit, "allOf": []any{object{"pattern": schemaNotBlank}, object{"pattern": schemaManyLines}}}
	}
	item := func(name string, limit int, keys ...string) {
		def := g.defs[name].(object)
		for _, key := range keys {
			def["properties"].(object)[key] = text(limit)
		}
		def["required"] = keys
	}
	item("archiveOptionV2", limits.OptionRunes, "text")
	item("archivePairV2", limits.MatchItemRunes, "left", "right")
	item("archiveItemV2", limits.MatchItemRunes, "text")

	none := object{"type": "array", "maxItems": 0}
	empty := object{"type": "string", "maxLength": 0}
	is := func(types ...exerciseModel.AnswerType) object {
		names := make([]any, len(types))
		for i, t := range types {
			names[i] = string(t)
		}
		return object{"required": []string{"type"}, "properties": object{"type": object{"enum": names}}}
	}
	when := func(condition, then object) object { return object{"if": condition, "then": then} }

	right := object{"type": "object", "required": []string{"correct"}, "properties": object{"correct": object{"const": true}}}
	choices := object{"type": "array", "minItems": limits.ChoicesMin, "maxItems": limits.ChoicesMax}
	matching := []any{}
	// Pairs and distractors share the right column.
	for pairs := limits.ChoicesMin + 1; pairs <= limits.ChoicesMax; pairs++ {
		matching = append(matching, object{
			"if":   object{"required": []string{"pairs"}, "properties": object{"pairs": object{"minItems": pairs}}},
			"then": object{"properties": object{"distractors": object{"maxItems": limits.MatchRight - pairs}}},
		})
	}
	listed := object{"anyOf": []any{
		object{"required": []string{"accept"}, "properties": object{"accept": object{"minItems": 1}}},
		object{"required": []string{"pattern"}, "properties": object{"pattern": object{"minLength": 1}}},
	}}
	noChoices := object{"options": none, "pairs": none, "distractors": none}
	with := func(base object, extra object) object {
		out := object{}
		for k, v := range base {
			out[k] = v
		}
		for k, v := range extra {
			out[k] = v
		}
		return out
	}

	answer["allOf"] = []any{
		when(is(exerciseModel.AnswerTypeFlag), object{"properties": with(noChoices, object{
			"accept": none, "pattern": empty, "ignore_case": false, "trim": false,
			"values": object{"type": "array", "uniqueItems": true, "description": "every value is ICE{...} or a template of one"},
		})}),
		when(is(exerciseModel.AnswerTypeText), object{"properties": noChoices}),
		object{
			"if":   object{"allOf": []any{is(exerciseModel.AnswerTypeText), listed}},
			"then": object{"properties": object{"values": none}},
			"else": object{
				"if": is(exerciseModel.AnswerTypeText),
				"then": object{"required": []string{"values"}, "properties": object{"values": object{
					"type": "array", "minItems": 1, "maxItems": limits.Values, "uniqueItems": true,
					"items": object{"type": "string", "maxLength": limits.TextRunes, "pattern": schemaNotBlank},
				}}},
			},
		},
		when(is(exerciseModel.AnswerTypeOne, exerciseModel.AnswerTypeMany, exerciseModel.AnswerTypeMatch), object{"properties": object{
			"values": none, "input_hint": empty, "accept": none, "pattern": empty, "ignore_case": object{"const": false}, "trim": false,
		}}),
		when(is(exerciseModel.AnswerTypeOne, exerciseModel.AnswerTypeMany), object{
			"required":   []string{"options"},
			"properties": object{"options": choices, "pairs": none, "distractors": none},
		}),
		when(is(exerciseModel.AnswerTypeOne), object{"properties": object{"options": object{"contains": right, "minContains": 1, "maxContains": 1}}}),
		when(is(exerciseModel.AnswerTypeMany), object{"properties": object{"options": object{"allOf": []any{
			object{"contains": right}, object{"contains": object{"not": right}},
		}}}}),
		when(is(exerciseModel.AnswerTypeMatch), object{
			"required":   []string{"pairs"},
			"properties": object{"options": none, "pairs": choices, "distractors": object{"maxItems": limits.MatchRight - limits.ChoicesMin}},
			"allOf":      matching,
		}),
	}
}

// schemaLinkedAnswer2 is what a task of a linked variant may answer on its own: the keys of an answer without its type
// and settings, which are the base's. A list that is absent is inherited.
func schemaLinkedAnswer2(g *schemaGenerator, limits exerciseModel.DocumentLimits) {
	full := g.defs["archiveAnswerV2"].(object)["properties"].(object)
	items := func(name string) object { return object{"$ref": "#/$defs/" + name} }
	// An empty list means the same as an absent one.
	list := func(name string) object {
		return object{"type": "array", "items": items(name), "anyOf": []any{object{"maxItems": 0}, object{"minItems": limits.ChoicesMin, "maxItems": limits.ChoicesMax}}}
	}
	filled := func(key string, constraint object) object {
		return object{"required": []string{key}, "properties": object{key: constraint}}
	}
	g.defs["linkedAnswer"] = object{"type": "object", "additionalProperties": false,
		"description": "the variant's own values and lists; an absent list is the base's",
		"properties": object{
			"values":      object{"type": "array", "items": object{"type": "string"}},
			"accept":      full["accept"],
			"pattern":     full["pattern"],
			"options":     list("archiveOptionV2"),
			"pairs":       list("archivePairV2"),
			"distractors": object{"type": "array", "items": items("archiveItemV2"), "maxItems": limits.MatchRight - limits.ChoicesMin},
		},
		"not": object{"allOf": []any{
			filled("values", object{"minItems": 1}),
			object{"anyOf": []any{filled("accept", object{"minItems": 1}), filled("pattern", object{"minLength": 1})}},
		}},
	}
}

func schemaState2(g *schemaGenerator, limits exerciseModel.DocumentLimits) {
	state := g.defs["archiveStateV2"].(object)
	state["required"] = []string{"conditions"}
	state["properties"].(object)["conditions"] = object{"type": "array", "minItems": 1, "maxItems": limits.Conditions,
		"items": object{"$ref": "#/$defs/archiveConditionV2"}}

	condition := g.defs["archiveConditionV2"].(object)
	var one []any
	for _, key := range []string{"file", "directory", "process", "port", "kernel_param", "request", "permission", "custom"} {
		one = append(one, object{"required": []string{key}})
	}
	condition["oneOf"] = one

	expected := object{"type": "string", "maxLength": limits.ExpectationBytes}
	file := g.defs["archiveFileCheckV2"].(object)["properties"].(object)
	file["contains"], file["matches"] = expected, expected
	custom := g.defs["archiveCustomCheckV2"].(object)["properties"].(object)
	custom["run"] = object{"type": "string", "maxLength": limits.CustomRunBytes, "pattern": schemaNotBlank}
	custom["output_contains"], custom["output_matches"] = expected, expected
}
