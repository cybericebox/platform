package exercise

//go:generate go run ../../../tools/archiveschema -schema 2.0 -o ../../../pkg/exercisecheck/cib-exercise-2.0.schema.json

import (
	"bytes"
	"encoding/json"
	"reflect"

	exerciseModel "github.com/cybericebox/backend/internal/model/exercise"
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

const schemaNotBlank = `\S`

type object = map[string]any

// ArchiveDocumentSchema2 is the JSON Schema (draft 2020-12) of an exercise document that declares cib-exercise/2.0. It is
// the shape of ArchiveDocumentSchema narrowed by the rules the import itself enforces and JSON Schema can say without
// guessing: it refuses only what the import refuses (but for one thing: names are trimmed by the import before they
// are counted). What only publication requires is not an error here; the descriptions of the keys and
// testdata/brain/create/README.md say it. Numbers come from the model (exerciseModel.Limits).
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
	schemaTask2(g)
	schemaAnswer2(g)
	schemaLinkedAnswer2(g)

	doc := object{
		"$schema":     "https://json-schema.org/draft/2020-12/schema",
		"title":       archiveSchemaTheory,
		"description": "The exercise document of a task archive (exercise.json), schema cib-exercise/2.0. Generated from the structs and limits of the platform. It holds what the import refuses; publication asks for more (see testdata/brain/create/README.md).",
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

func schemaTask2(g *schemaGenerator) {
	own := g.defs["archiveTaskV2"].(object)["properties"].(object)
	describe(own, "key", "publication takes a lowercase latin key, unique in the variant")
	describe(own, "name", "required to publish: trimmed, within the name limits of the module")
	describe(own, "difficulty", "required to publish a practice task; a draft may leave it out, and nothing fills it in")
	describe(own, "requires", "publication takes keys of other tasks of the variant, without a cycle")
	describe(own, "hints", "publication takes a limited number of hints, each with text")
	g.defs["archiveCheckV2"].(object)["description"] = "publication requires exactly one of answer and state in every practice task, and none in a theory task"
	g.defs["archiveContentV2"].(object)["description"] = "a block of a theory task; publication requires the keys its type needs (text: doc; image, video, file: file; embed: provider, video_id)"
}

// schemaAnswer2 is check.answer: the import refuses only the comparison settings on a flag.
func schemaAnswer2(g *schemaGenerator) {
	answer := g.defs["archiveAnswerV2"].(object)
	answer["description"] = "publication rules by type: flag: values are ICE{...} or templates of one; text: values, or accept and pattern; " +
		"one, many: options with the right ones marked; match: pairs, with distractors if wanted"
	answer["if"] = object{"required": []string{"type"}, "properties": object{"type": object{"const": string(exerciseModel.AnswerTypeFlag)}}}
	answer["then"] = object{"properties": object{"ignore_case": false, "trim": false}}
}

// schemaLinkedAnswer2 is what a task of a linked variant may answer on its own: the keys of an answer without its type
// and settings, which are the base's. A list that is absent is inherited.
func schemaLinkedAnswer2(g *schemaGenerator) {
	full := g.defs["archiveAnswerV2"].(object)["properties"].(object)
	items := func(name string) object { return object{"type": "array", "items": object{"$ref": "#/$defs/" + name}} }
	g.defs["linkedAnswer"] = object{"type": "object", "additionalProperties": false,
		"description": "the variant's own values and lists; an absent list is the base's",
		"properties": object{
			"values":      object{"type": "array", "items": object{"type": "string"}},
			"accept":      full["accept"],
			"pattern":     full["pattern"],
			"options":     items("archiveOptionV2"),
			"pairs":       items("archivePairV2"),
			"distractors": items("archiveItemV2"),
		}}
}

// describe adds a description to the property, keeping its shape.
func describe(properties object, key, description string) {
	shape := object{"description": description}
	switch own := properties[key].(type) {
	case object:
		for k, v := range own {
			shape[k] = v
		}
	}
	properties[key] = shape
}
