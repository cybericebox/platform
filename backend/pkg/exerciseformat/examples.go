package exerciseformat

import (
	"embed"
	"regexp"
	"strings"
)

// Example is one complete module file (exercise.yaml) that shows one way to build a laboratory. It imports as it is; only
// an image of a registry of your own (a virtual machine disk) has to be replaced before a start.
type Example struct {
	Name string
	// Title is per language: the module name of the file, and the English title of its first comment line.
	TitleUK string
	TitleEN string
	Text    string
}

//go:embed examples/*.yaml examples/en/*.yaml
var exampleFiles embed.FS

// exampleNames are the examples in the order the guide shows them.
var exampleNames = []string{
	"web-machine",
	"web-and-database",
	"two-offices",
	"three-networks",
	"pivot",
	"internet-access",
	"reverse-connection",
	"flag-delivery",
	"participant-network",
	"console-cable",
	"own-dns",
	"linux-vm",
	"windows-vm",
	"linked-variants",
	"theory-and-answers",
	"variables",
}

var moduleName = regexp.MustCompile(`(?m)^exercise:\n  name: "?([^"\n]+)`)

const titleMark = "# Title: "

// Examples are the example modules in the order of the guide.
func Examples() []Example { return ExamplesIn("uk") }

// ExamplesIn are the examples with the module text in the language: "en", else Ukrainian. The titles of both languages
// come with either.
func ExamplesIn(language string) []Example {
	out := make([]Example, 0, len(exampleNames))
	for _, name := range exampleNames {
		body, err := exampleFiles.ReadFile("examples/" + name + ".yaml")
		if err != nil {
			continue // a missing file is caught by the test that counts them
		}
		text := string(body)
		title, _, _ := strings.Cut(text, "\n")
		example := Example{Name: name, TitleEN: strings.TrimPrefix(title, titleMark), Text: text}
		if match := moduleName.FindStringSubmatch(text); match != nil {
			example.TitleUK = match[1]
		}
		if language == "en" {
			english, err := exampleFiles.ReadFile("examples/en/" + name + ".yaml")
			if err != nil {
				continue // the same test counts them
			}
			example.Text = string(english)
		}
		out = append(out, example)
	}
	return out
}
