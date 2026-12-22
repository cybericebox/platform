package main

import (
	"go/scanner"
	"go/token"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"testing"
	"unicode"
)

// The words people read: the module (the container), inside it the variant, then the task. «Прапор» is the flag and
// «бали» are the points. The words below are the old ones and must not come back into the error catalog and the mail
// and notification texts.
var oldWords = []*regexp.Regexp{
	regexp.MustCompile(`(?i)підзавдан`),
	regexp.MustCompile(`(?i)прапор(ець|ц)`),
	regexp.MustCompile(`(?i)(^|[^а-яіїєґʼ])(очок|очк(о|а|и|ів|ам|ами|ах|у))($|[^а-яіїєґʼ])`),
	regexp.MustCompile(`(?i)велик(е|ого|ому|им|і|их) завдан`),
	regexp.MustCompile(`(?i)\b(sub-?tasks?|exercises?|challenges?|big tasks?)\b`),
}

// The names of the archive format and of template variables are not words.
var notWords = regexp.MustCompile(`exercise\.(json|yaml)|cib-exercise/[0-9.]+|\{\{[^}]*\}\}`)

func oldWordIn(text string) string {
	text = notWords.ReplaceAllString(text, " ")
	for _, word := range oldWords {
		if found := word.FindString(text); found != "" {
			return found
		}
	}
	return ""
}

func TestCatalogHasNoOldWords(t *testing.T) {
	for _, name := range []string{"errors.en.json", "errors.uk.json"} {
		raw, err := os.ReadFile(filepath.Join("..", "..", "error-catalog", name))
		if err != nil {
			t.Fatal(err)
		}
		for i, line := range strings.Split(string(raw), "\n") {
			if word := oldWordIn(line); word != "" {
				t.Errorf("%s:%d holds the old word %q: %s", name, i+1, word, strings.TrimSpace(line))
			}
		}
	}
}

// The mail, notification and export texts are Go literals. Keys (no space, with a dot or an underscore) and names of
// template variables (the argument of variable()) are not read by anybody.
func TestTemplatesHaveNoOldWords(t *testing.T) {
	for _, dir := range []string{"notification/emaildefaults", "notification/inappdefaults", "usertext"} {
		files, err := filepath.Glob(filepath.Join("..", "..", "internal", "model", filepath.FromSlash(dir), "*.go"))
		if err != nil || len(files) == 0 {
			t.Fatalf("no files in %s: %v", dir, err)
		}
		for _, name := range files {
			if strings.HasSuffix(name, "_test.go") {
				continue
			}
			src, readErr := os.ReadFile(name)
			if readErr != nil {
				t.Fatal(readErr)
			}
			set := token.NewFileSet()
			file := set.AddFile(name, set.Base(), len(src))
			var s scanner.Scanner
			s.Init(file, src, nil, 0)
			previous := [2]string{}
			for {
				pos, tok, literal := s.Scan()
				if tok == token.EOF {
					break
				}
				text := tok.String()
				if literal != "" {
					text = literal
				}
				if tok == token.STRING && previous != [2]string{"variable", "("} {
					value, unquoteErr := strconv.Unquote(literal)
					key := strings.IndexFunc(value, unicode.IsSpace) < 0 && strings.ContainsAny(value, "._")
					if unquoteErr == nil && !key {
						if word := oldWordIn(value); word != "" {
							t.Errorf("%s holds the old word %q: %s", set.Position(pos), word, value)
						}
					}
				}
				previous = [2]string{previous[1], text}
			}
		}
	}
}

func TestOldWordIn(t *testing.T) {
	for _, text := range []string{"Назва підзавдання", "прапорець", "Ви отримали 5 очок", "3 очки", "Exercise not found", "a big task"} {
		if oldWordIn(text) == "" {
			t.Errorf("%q passes", text)
		}
	}
	for _, text := range []string{"Назва завдання", "Прапор модуля", "точки доступу", "cib-exercise/2.0", "both exercise.json and exercise.yaml", "«{{.Challenge}}»", "Tasks of the module"} {
		if word := oldWordIn(text); word != "" {
			t.Errorf("%q is refused for %q", text, word)
		}
	}
}
