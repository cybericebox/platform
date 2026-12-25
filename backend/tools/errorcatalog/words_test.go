package main

import (
	"encoding/json"
	"go/scanner"
	"go/token"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"testing"
	"unicode"
)

// The words people read: the module (the container), inside it the variant, then the task. In English the container is
// an «exercise» everywhere and a «module» on the catalog site; a «task» is only a part of it. «Прапор» is the flag and
// «бали» are the points. The words below are the old ones and must not come back into the error catalog and the mail
// and notification texts.
var oldWords = []*regexp.Regexp{
	regexp.MustCompile(`(?i)підзавдан`),
	regexp.MustCompile(`(?i)прапор(ець|ц)`),
	regexp.MustCompile(`(?i)(^|[^а-яіїєґʼ])(очок|очк(о|а|и|ів|ам|ами|ах|у))($|[^а-яіїєґʼ])`),
	regexp.MustCompile(`(?i)велик(е|ого|ому|им|і|их) завдан`),
	regexp.MustCompile(`(?i)\b(sub-?tasks?|challenges?|big tasks?)\b`),
}

// «Модуль» is a word of the catalog site only; everywhere else the same thing is a «завдання» (task).
var moduleWord = regexp.MustCompile(`(?i)модул|\bmodules?\b`)

// The errors about the catalog's own objects, shown on the catalog site. The other sites carry their own texts for
// these codes and say «завдання». Nothing else may say «модуль».
var catalogCodes = strings.Fields(`
	20908 20909 20910 20923 20953 20980 20981 22902 22904 23540
	23618 30901 30902 30954 33620 40903 60957 63619 70904 70905
	70906 70922 70948 70949 70952 70955 70956 70970 72906 73509
	73512 73601 73609 73610 73621 73624 74301
`)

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
						// Mail and notification texts are never read on the catalog site.
						if moduleWord.MatchString(notWords.ReplaceAllString(value, " ")) && dir != "usertext" {
							t.Errorf("%s says «module»: %s", set.Position(pos), value)
						}
					}
				}
				previous = [2]string{previous[1], text}
			}
		}
	}
}

func TestCatalogSaysModuleOnlyForCatalogObjects(t *testing.T) {
	for _, name := range []string{"errors.en.json", "errors.uk.json"} {
		raw, err := os.ReadFile(filepath.Join("..", "..", "error-catalog", name))
		if err != nil {
			t.Fatal(err)
		}
		var texts map[string]string
		if err = json.Unmarshal(raw, &texts); err != nil {
			t.Fatal(err)
		}
		for code, text := range texts {
			if moduleWord.MatchString(notWords.ReplaceAllString(text, " ")) && !slices.Contains(catalogCodes, code) {
				t.Errorf("%s: code %s says «module»: %s", name, code, text)
			}
		}
	}
}

// The errors about the container as a whole outside the catalog name it an exercise, never a task.
var wholeCodes = strings.Fields(`
	21801 21802 21807 21814 21815 21816 22702 22704 32007 34215 41803 61811 71123 71141
	71150 71419 71805 71806 71808 71810 71812 71813 71817 71818 71819 71820 72001
`)

func TestCatalogSaysExerciseForTheWhole(t *testing.T) {
	raw, err := os.ReadFile(filepath.Join("..", "..", "error-catalog", "errors.en.json"))
	if err != nil {
		t.Fatal(err)
	}
	var texts map[string]string
	if err = json.Unmarshal(raw, &texts); err != nil {
		t.Fatal(err)
	}
	for _, code := range wholeCodes {
		if text := texts[code]; !regexp.MustCompile(`(?i)\bexercises?\b`).MatchString(text) {
			t.Errorf("code %s must say «exercise»: %q", code, text)
		}
	}
}

func TestOldWordIn(t *testing.T) {
	for _, text := range []string{"Назва підзавдання", "прапорець", "Ви отримали 5 очок", "3 очки", "A challenge", "a big task"} {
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
