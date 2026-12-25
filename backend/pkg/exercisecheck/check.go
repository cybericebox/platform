// Package exercisecheck checks an exercise document (exercise.json, cib-exercise/1.0 or 2.0) before an archive is built
// from it, with the rules of the platform itself: the code of its import and of its publication, not a copy.
//
//	problems, err := exercisecheck.Check(document)
//	if err != nil {
//		return err // the check itself failed
//	}
//	for _, p := range problems {
//		// p.Stage == exercisecheck.StageStructure: the import would refuse the document.
//		// p.Stage == exercisecheck.StagePublish: it is imported as a draft, but cannot be published.
//		// p.Stage == exercisecheck.StageWarning: it is imported and can be published; the author is told.
//	}
//
// What an import brings is checked: the whole document is read, then the one version the import takes (the draft, else
// the published one, else the first) is held to the content and publication rules.
//
// The import refuses a document only for what a draft save refuses too, so that the export of any draft imports again.
// The whole list of those refusals (stage structure):
//   - the document cannot be read: not JSON or YAML, over its size limit, another schema, an unknown or mistyped key, an
//     unknown value of an enum, a bad id;
//   - a reference by name to a device or a base variant that is not there, or that two devices share; an unknown {{key}}
//     in a plain-text description; a linked variant with more than its own parts;
//   - a variant weight out of range, a flag with ignore_case or trim, a theory or 2.0 key under schema 1.0;
//   - a text a page cannot show, a reserved device name, a console cable written as a network connection or a
//     connection kind that does not exist;
//   - a name, description or tags of the module out of their limits; more variables or files of a bootstrap than a
//     device takes, or a bootstrap over its size limits;
//   - in the archive: a path that leaves the folder, a linked file that is missing and a file nothing links to, the size
//     limits, a media file of a theory task of the wrong type or size, a cover that is not a picture, a secret value in
//     an archive without a password; on the platform also a node profile it does not run.
//
// Everything else that is unfinished or wrong (a missing check, difficulty, device or text, an incomplete connection,
// a device setting that does not fit) is imported as a draft and is a problem of the publication (stage publish).
//
// Not checked, because they need the platform or the files themselves:
//   - the rights of who imports and publishes, and whether the task is archived;
//   - whether the platform runs a node profile, whether the owner may use infrastructure, and the resources it may take;
//   - whether an image reference exists in a registry, and the image files of the archive;
//   - the named files: that they exist, that none is left unlinked, their size and type (attachments, the cover, the
//     media of theory tasks, the source files of a bootstrap, which count as empty in the size limits);
//   - the archive around the document: paths of its entries, limits, manifest, password. A secret value is taken to
//     travel in a password-protected archive, which the import requires.
//
// Where only the first problem is given:
//   - a document that cannot be read at all: not JSON, an unknown or mistyped key, an unknown value of an enum, a bad id,
//     a reference to a device or a base variant that does not resolve, a bad file name. Nothing else is looked at until
//     it is fixed;
//   - a linked variant that refers to a variant it cannot be linked to;
//   - inside one item: one problem of a device, of an interface, of a task's check, of a connection; the first of the
//     opponents of a variant, of its defender block, of the narrative, and of the requires cycles of a variant;
//   - while a network connection does not resolve, whether the address references of a variant reach their gateway is
//     not judged.
package exercisecheck

import (
	"encoding/json"
	"errors"
	"fmt"

	"github.com/cybericebox/platform/backend/internal/exercisedoc"
	appErr "github.com/cybericebox/platform/backend/pkg/err"
)

// Stage says what a problem keeps from happening.
type Stage string

const (
	// StageStructure: the import refuses the document.
	StageStructure Stage = "structure"
	// StagePublish: the import accepts the document as a draft, but the draft cannot be published.
	StagePublish Stage = "publish"
	// StageWarning: nothing is refused; the author is told.
	StageWarning Stage = "warning"
)

// Problem is one thing wrong with a document. Numbers are 1-based positions in the document; zero and empty mean the
// problem does not name that place.
type Problem struct {
	// Code is the platform's full error code.
	Code int `json:"code"`
	// Message is the English message of the code.
	Message string `json:"message"`
	Stage   Stage  `json:"stage"`
	Version int    `json:"version,omitempty"`
	Variant int    `json:"variant,omitempty"`
	// Task is the key of the task.
	Task      string `json:"task,omitempty"`
	Device    string `json:"device,omitempty"`
	Interface string `json:"interface,omitempty"`
	// Field is the key inside the named place, as the platform writes it.
	Field      string `json:"field,omitempty"`
	Connection int    `json:"connection,omitempty"`
	// Context is the rest of what the error tells whoever caused it (the reason, a limit, a name).
	Context map[string]any `json:"context,omitempty"`
}

// Check reports every problem of the document it can find; none for a document that imports and can be published. The
// error is a failure of the check, never of the document.
func Check(document []byte) (problems []Problem, err error) {
	defer func() {
		if recovered := recover(); recovered != nil {
			problems, err = nil, fmt.Errorf("check of the exercise document failed: %v", recovered)
		}
	}()
	found := &collection{seen: map[string]bool{}}
	found.check(document)
	if found.err != nil {
		return nil, found.err
	}
	return found.problems, nil
}

type collection struct {
	problems []Problem
	seen     map[string]bool
	err      error
}

func (c *collection) check(document []byte) {
	doc, err := exercisedoc.DecodeJSON(document)
	if err != nil {
		c.add(StageStructure, 0, err)
		return
	}
	read, err := doc.ToParsed(exercisedoc.Input{
		Assumed: true,
		Images:  map[string]string{},
		Report:  func(version int, failure error) { c.add(StageStructure, version, failure) },
	})
	if err != nil {
		c.add(StageStructure, 0, err)
		return
	}
	versions, number := exercisedoc.KeepImportVersion(read.Versions)
	// The preparation of the import itself; here no failure ends it.
	err = exercisedoc.PrepareVersions(versions, exercisedoc.Preparation{
		Fail: func(_ int, failure error) error {
			c.add(StageStructure, number, failure)
			return nil
		},
	})
	if err != nil {
		c.add(StageStructure, number, err)
		return
	}
	// The publication gate runs the first of these; its other gates need the platform or the files.
	version := versions[0]
	for failure := range version.PublishFailures() {
		c.add(StagePublish, number, failure)
	}
	for _, warning := range version.Warnings() {
		c.add(StageWarning, number, warning)
	}
}

// add keeps the failure unless the same one of the same place is there already (the publication repeats the checks of
// the import).
func (c *collection) add(stage Stage, version int, failure error) {
	var coded appErr.Error
	if !errors.As(failure, &coded) {
		c.err = fmt.Errorf("check of the exercise document failed: %w", failure)
		return
	}
	status := coded.StatusCode()
	public := coded.PublicContext()
	problem := Problem{Code: status.FullCode(), Message: status.Message(), Stage: stage, Version: version}
	// "path" is the archive path the import adds: it says the version and the variant again.
	path := public["path"]
	delete(public, "path")
	rest, err := json.Marshal(public)
	if err != nil {
		c.err = fmt.Errorf("check of the exercise document failed: %w", err)
		return
	}
	key := fmt.Sprintf("%d|%d|%s", version, problem.Code, rest)
	if c.seen[key] {
		return
	}
	c.seen[key] = true
	problem.Variant = take[int](public, "variant")
	problem.Task = take[string](public, "task")
	problem.Device = take[string](public, "device")
	problem.Interface = take[string](public, "interface")
	problem.Field = take[string](public, "field")
	problem.Connection = take[int](public, "connection")
	if path != nil {
		public["path"] = path
	}
	if len(public) > 0 {
		problem.Context = public
	}
	c.problems = append(c.problems, problem)
}

// take moves a value of that type out of the context; a value of another type stays in it.
func take[T any](public map[string]any, key string) T {
	value, ok := public[key].(T)
	if ok {
		delete(public, key)
	}
	return value
}
