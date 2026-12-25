package exercisedoc

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"reflect"
	"sort"
	"strings"

	exerciseModel "github.com/cybericebox/backend/internal/model/exercise"
)

// archiveInvalid is the one place ErrArchiveInvalid is raised; reason is shown to the author.
// extra is key, value pairs of more public context (for example "expected").
func archiveInvalid(reason string, extra ...string) error {
	creator := exerciseModel.ErrArchiveInvalid.WithPublicContext("reason", reason)
	for i := 0; i+1 < len(extra); i += 2 {
		creator = creator.WithPublicContext(extra[i], extra[i+1])
	}
	return creator.Err()
}

// archiveBothDocuments is the one place ErrArchiveBothDocuments is raised.
func archiveBothDocuments() error {
	return exerciseModel.ErrArchiveBothDocuments.Err()
}

// archiveUnsupportedSchema: the document does not declare a schema this import reads.
func archiveUnsupportedSchema() error {
	return exerciseModel.ErrArchiveSchemaUnsupported.WithPublicContext("expected", archiveSchema+" or "+archiveSchemaTheory).Err()
}

// probeArchiveSchema reads only the schema key of a (comment-free) document and accepts nothing
// but the JSON string archiveSchema.
func probeArchiveSchema(payload []byte) error {
	var probe struct {
		Schema json.RawMessage `json:"schema"`
	}
	if err := json.Unmarshal(payload, &probe); err != nil {
		return decodeFailure(payload, err)
	}
	var schema string
	if json.Unmarshal(probe.Schema, &schema) != nil || schema != archiveSchema && schema != archiveSchemaTheory {
		return archiveUnsupportedSchema()
	}
	return nil
}

// archiveImageFileUnsupported is the one place ErrArchiveImageFileUnsupported is raised: an image file reached a
// path that does not import image files (the synchronous import; archives naming image files run as a job).
func archiveImageFileUnsupported(device string) error {
	return exerciseModel.ErrArchiveImageFileUnsupported.WithPublicContext("device", device).Err()
}

// decodeArchiveV2 reads one document strictly: exact (case-sensitive) known keys only, no
// trailing data, enums by name. Every failure is ErrArchiveInvalid.
func decodeArchiveV2(payload []byte) (archiveDocV2, error) {
	var generic any
	decoder := json.NewDecoder(bytes.NewReader(payload))
	if err := decoder.Decode(&generic); err != nil {
		return archiveDocV2{}, decodeFailure(payload, err)
	}
	if _, err := decoder.Token(); !errors.Is(err, io.EOF) {
		return archiveDocV2{}, archiveInvalid("the document has data after its end")
	}
	// encoding/json matches keys case-insensitively, so unknown keys are checked on the generic
	// tree against the exact tags first; DisallowUnknownFields below stays as a backstop.
	if err := checkLinkedVariantKeys(payload); err != nil {
		return archiveDocV2{}, err
	}
	if err := checkOpponentKeys(payload); err != nil {
		return archiveDocV2{}, err
	}
	if err := checkArchiveKeys("", generic, reflect.TypeFor[archiveDocV2]()); err != nil {
		return archiveDocV2{}, err
	}
	var doc archiveDocV2
	strict := json.NewDecoder(bytes.NewReader(payload))
	strict.DisallowUnknownFields()
	if err := strict.Decode(&doc); err != nil {
		return archiveDocV2{}, decodeFailure(payload, err)
	}
	if doc.Schema != archiveSchema && doc.Schema != archiveSchemaTheory {
		return archiveDocV2{}, archiveInvalid("schema must be " + archiveSchema + " or " + archiveSchemaTheory)
	}
	if doc.Schema == archiveSchema && doc.NeedsTheorySchema() {
		return archiveDocV2{}, archiveInvalid("theory tasks, the new answer kinds and the files of the module need schema " + archiveSchemaTheory)
	}
	return doc, nil
}

// decodeFailure turns an encoding/json failure into ErrArchiveInvalid. The reason is built here
// and never carries the decoder's own text or Go type names: a type error names the 1-based
// path and the expected JSON kind; a syntax error names the line.
func decodeFailure(payload []byte, err error) error {
	if errors.Is(err, exerciseModel.ErrArchiveInvalid.Err()) {
		return err
	}
	var typeErr *json.UnmarshalTypeError
	if errors.As(err, &typeErr) {
		where := pathAtOffset(payload, typeErr.Offset)
		if where == "" {
			where = typeErr.Field
		}
		if where == "" {
			where = "the document"
		}
		return archiveInvalid(fmt.Sprintf("%s must be %s, got %s", where, jsonKindName(typeErr.Type), typeErr.Value))
	}
	var syntaxErr *json.SyntaxError
	if errors.As(err, &syntaxErr) {
		return archiveInvalid(fmt.Sprintf("invalid JSON at line %d", lineAt(payload, syntaxErr.Offset)))
	}
	if key, ok := strings.CutPrefix(err.Error(), "json: unknown field "); ok {
		return archiveInvalid("unknown key " + key)
	}
	return archiveInvalid("invalid JSON")
}

// lineAt is the 1-based line of the byte the decoder stopped at.
func lineAt(payload []byte, offset int64) int {
	if offset > int64(len(payload)) {
		offset = int64(len(payload))
	}
	if offset > 0 {
		offset-- // Offset counts the bytes read, including the offending one
	}
	return 1 + bytes.Count(payload[:offset], []byte("\n"))
}

// jsonKindName names, in JSON terms, what a Go type expects.
func jsonKindName(t reflect.Type) string {
	switch t.Kind() {
	case reflect.String:
		return "a string"
	case reflect.Bool:
		return "a boolean"
	case reflect.Slice, reflect.Array:
		return "a list"
	case reflect.Struct, reflect.Map:
		return "an object"
	case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64,
		reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64, reflect.Float32, reflect.Float64:
		return "a number"
	}
	return "another kind of value"
}

// pathAtOffset finds the 1-based path ("versions[1].variants[1].tasks[2].name") of the value the
// decoder had consumed at offset; "" when it cannot be found.
func pathAtOffset(payload []byte, offset int64) string {
	type frame struct {
		array     bool
		n         int
		key       string
		expectKey bool
	}
	var stack []frame
	pathOf := func() string {
		var b strings.Builder
		for _, f := range stack {
			if f.array {
				fmt.Fprintf(&b, "[%d]", f.n)
			} else if f.key != "" {
				if b.Len() > 0 {
					b.WriteByte('.')
				}
				b.WriteString(f.key)
			}
		}
		return b.String()
	}
	valueDone := func() {
		if len(stack) > 0 && !stack[len(stack)-1].array {
			stack[len(stack)-1].expectKey = true
		}
	}
	valueStart := func() {
		if len(stack) > 0 && stack[len(stack)-1].array {
			stack[len(stack)-1].n++
		}
	}
	decoder := json.NewDecoder(bytes.NewReader(payload))
	for {
		token, err := decoder.Token()
		if err != nil {
			return ""
		}
		if delim, ok := token.(json.Delim); ok {
			switch delim {
			case '{', '[':
				valueStart()
				if decoder.InputOffset() >= offset {
					return pathOf() // the container itself has the wrong type
				}
				stack = append(stack, frame{array: delim == '[', expectKey: delim == '{'})
			default:
				found := decoder.InputOffset() >= offset
				where := pathOf()
				stack = stack[:len(stack)-1]
				if found {
					return where
				}
				valueDone()
			}
			continue
		}
		if len(stack) > 0 && !stack[len(stack)-1].array && stack[len(stack)-1].expectKey {
			key, _ := token.(string)
			stack[len(stack)-1].key, stack[len(stack)-1].expectKey = key, false
			continue
		}
		valueStart()
		if decoder.InputOffset() >= offset {
			return pathOf()
		}
		valueDone()
	}
}

var jsonUnmarshalerType = reflect.TypeFor[json.Unmarshaler]()

// checkArchiveKeys walks the generic JSON tree next to the Go type it decodes into and names the
// first key (alphabetical, for stable messages) no field declares, matching case-sensitively.
// Paths are 1-based, as in every message to the author.
func checkArchiveKeys(path string, value any, t reflect.Type) error {
	for t.Kind() == reflect.Pointer {
		t = t.Elem()
	}
	if reflect.PointerTo(t).Implements(jsonUnmarshalerType) {
		return nil // opaque or custom: json.RawMessage, archiveImageV2
	}
	switch t.Kind() {
	case reflect.Struct:
		object, ok := value.(map[string]any)
		if !ok {
			return nil // a type mismatch, reported by the decode
		}
		fields := make(map[string]reflect.Type, t.NumField())
		for i := range t.NumField() {
			field := t.Field(i)
			if name, _, _ := strings.Cut(field.Tag.Get("json"), ","); name != "" && name != "-" {
				fields[name] = field.Type
			}
		}
		keys := make([]string, 0, len(object))
		for key := range object {
			keys = append(keys, key)
		}
		sort.Strings(keys)
		for _, key := range keys {
			fieldType, known := fields[key]
			if !known {
				where := path
				if where == "" {
					where = "the document"
				}
				return archiveInvalid(fmt.Sprintf("unknown key %q in %s", key, where))
			}
			child := key
			if path != "" {
				child = path + "." + key
			}
			if err := checkArchiveKeys(child, object[key], fieldType); err != nil {
				return err
			}
		}
	case reflect.Slice:
		items, ok := value.([]any)
		if !ok {
			return nil
		}
		for i, item := range items {
			if err := checkArchiveKeys(fmt.Sprintf("%s[%d]", path, i+1), item, t.Elem()); err != nil {
				return err
			}
		}
	}
	return nil
}

// stripJSONComments blanks out `// …` (to end of line) and `/* … */` comments outside string
// literals, in one pass. Comment bytes become spaces and newlines inside a block comment stay,
// so the length of the input and every decoder offset and line number are unchanged. Nothing
// else is touched: a trailing comma is still a decoder error.
func stripJSONComments(in []byte) ([]byte, error) {
	out := make([]byte, len(in))
	copy(out, in)
	inString := false
	for i := 0; i < len(in); i++ {
		c := in[i]
		if inString {
			switch c {
			case '\\':
				i++ // the escaped byte (a quote included) never ends the string
			case '"':
				inString = false
			}
			continue
		}
		if c == '"' {
			inString = true
			continue
		}
		if c != '/' || i+1 >= len(in) {
			continue
		}
		switch in[i+1] {
		case '/':
			for ; i < len(in) && in[i] != '\n'; i++ {
				out[i] = ' '
			}
			i-- // the newline itself is kept by the loop increment
		case '*':
			end := -1
			for j := i + 2; j+1 < len(in); j++ {
				if in[j] == '*' && in[j+1] == '/' {
					end = j + 1
					break
				}
			}
			if end < 0 {
				return nil, archiveInvalid("unterminated comment")
			}
			for ; i <= end; i++ {
				if in[i] != '\n' {
					out[i] = ' '
				}
			}
			i--
		}
	}
	return out, nil
}

func noVersions() error { return archiveInvalid("versions: at least one version is required") }

// MaxDocumentBytes caps one exercise document (JSON or YAML) before it is parsed.
const MaxDocumentBytes = 4 << 20

// DecodeJSON reads an exercise.json: the size cap, comments, the schema key, then the strict decode.
func DecodeJSON(body []byte) (archiveDocV2, error) {
	if len(body) > MaxDocumentBytes { // the same cap as YAML, before any work on the bytes
		return archiveDocV2{}, archiveInvalid("the document is too large")
	}
	body, err := stripJSONComments(body)
	if err != nil {
		return archiveDocV2{}, err
	}
	return Decode(body)
}

// Decode reads a document that is already plain JSON: the schema key, then the strict decode.
func Decode(body []byte) (archiveDocV2, error) {
	if err := probeArchiveSchema(body); err != nil {
		return archiveDocV2{}, err
	}
	return decodeArchiveV2(body)
}
