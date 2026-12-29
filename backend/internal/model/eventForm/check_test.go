package eventFormModel

import (
	"errors"
	"strings"
	"testing"

	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
)

func bound(n float64) *float64 { return &n }

func question(input string, check *eventContentModel.AnswerCheck) eventContentModel.Block {
	block := eventContentModel.Block{ID: "q", Type: eventContentModel.BlockField, Key: "q", Label: "Q", Input: input, Check: check}
	if input == "select" || input == "multi_select" {
		block.Options = []string{"a", "b", "c"}
	}
	return block
}

func formOf(blocks ...eventContentModel.Block) Form {
	return Form{Enabled: true, Document: eventContentModel.Document{Blocks: blocks}}
}

func TestAnswerChecks(t *testing.T) {
	type check = eventContentModel.AnswerCheck
	cases := []struct {
		input     string
		check     check
		good, bad []any
	}{
		{"text", check{Type: "text", Op: "email"}, []any{"a@b.ua", " a@b.ua "}, []any{"a@b", "Ann <a@b.ua>", "nope"}},
		{"text", check{Type: "text", Op: "url"}, []any{"https://a.ua/x"}, []any{"a.ua", "ftp://a.ua", "https://a"}},
		{"text", check{Type: "text", Op: "phone"}, []any{"+380 (67) 123-45-67"}, []any{"12345", "телефон", "+1234567890123456"}},
		{"text", check{Type: "text", Op: "contains", Value: "ICE"}, []any{"xICEx"}, []any{"ice"}},
		{"text", check{Type: "text", Op: "not_contains", Value: "ICE"}, []any{"ice"}, []any{"ICE"}},
		{"text", check{Type: "number", Op: "integer"}, []any{"7", " -2 "}, []any{"7.5", "сім", "NaN"}},
		{"text", check{Type: "number", Op: "gt", Min: bound(3)}, []any{"3,5"}, []any{"3"}},
		{"text", check{Type: "number", Op: "lt", Max: bound(3)}, []any{"2"}, []any{"3"}},
		{"text", check{Type: "number", Op: "between", Min: bound(1), Max: bound(3)}, []any{"1", "3"}, []any{"4"}},
		{"number", check{Type: "number", Op: "range", Integer: true, Min: bound(1), Max: bound(9)}, []any{float64(1), float64(9)}, []any{float64(0), float64(2.5)}},
		{"long_text", check{Type: "length", Op: "min", Min: bound(3)}, []any{"абв"}, []any{"аб"}},
		{"text", check{Type: "length", Op: "max", Max: bound(3)}, []any{"абв"}, []any{"абвг"}},
		{"text", check{Type: "pattern", Op: "matches", Value: "[A-Z]{2}|x"}, []any{"AB", "x"}, []any{"ABC", "ax"}},
		{"long_text", check{Type: "pattern", Op: "not_matches", Value: "a+"}, []any{"b"}, []any{"aaa", strings.Repeat("b", MaxPatternAnswerBytes+1)}},
		{"multi_select", check{Type: "count", Op: "at_least", Min: bound(2)}, []any{[]any{"a", "b"}, []any{}}, []any{[]any{"a"}}},
		{"multi_select", check{Type: "count", Op: "at_most", Min: bound(1)}, []any{[]any{"a"}}, []any{[]any{"a", "b"}}},
		{"multi_select", check{Type: "count", Op: "exactly", Min: bound(2)}, []any{[]any{"a", "b"}}, []any{[]any{"a", "b", "c"}}},
	}
	for _, c := range cases {
		c.check.Message = "свій текст"
		form := formOf(question(c.input, &c.check))
		if err := form.Validate(); err != nil {
			t.Fatalf("%+v: the check is refused: %v", c.check, err)
		}
		for _, value := range c.good {
			if err := form.CheckAnswers(map[string]any{"q": value}, nil); err != nil {
				t.Errorf("%s/%s refused %.40v: %v", c.check.Type, c.check.Op, value, err)
			}
		}
		for _, value := range c.bad {
			var failed *CheckFailedError
			if err := form.CheckAnswers(map[string]any{"q": value}, nil); !errors.As(err, &failed) || failed.Key != "q" || failed.Message != "свій текст" {
				t.Errorf("%s/%s accepted %.40v: %v", c.check.Type, c.check.Op, value, err)
			}
		}
	}
}

func TestStoredAndHiddenAnswersAreNotChecked(t *testing.T) {
	gate := eventContentModel.Block{ID: "g", Type: eventContentModel.BlockField, Key: "g", Label: "G", Input: "checkbox"}
	phone := question("text", &eventContentModel.AnswerCheck{Type: "text", Op: "phone"})
	phone.Condition = &eventContentModel.Condition{FieldKey: "g", Operator: "equals", Value: true}
	form := formOf(gate, phone)
	if err := form.CheckAnswers(map[string]any{"g": false, "q": "x"}, nil); err != nil {
		t.Fatalf("a hidden question was checked: %v", err)
	}
	if err := form.CheckAnswers(map[string]any{"g": true, "q": "x"}, map[string]any{"q": "x"}); err != nil {
		t.Fatalf("a stored answer was checked: %v", err)
	}
	if form.CheckAnswers(map[string]any{"g": true, "q": "y"}, map[string]any{"q": "x"}) == nil {
		t.Fatal("an edited answer passed")
	}
	if form.CheckValues(map[string]any{"q": "x"}, nil) == nil {
		t.Fatal("an imported value passed")
	}
}

func TestScaleAndRefusedChecks(t *testing.T) {
	scale := question("number", nil)
	scale.Look, scale.ScaleMax, scale.LowLabel = LookScale, 5, "ні"
	form := formOf(scale)
	if err := form.Validate(); err != nil {
		t.Fatal(err)
	}
	if form.CheckAnswers(map[string]any{"q": float64(5)}, nil) != nil || form.CheckAnswers(map[string]any{"q": float64(6)}, nil) == nil {
		t.Fatal("the scale bounds are wrong")
	}
	for name, block := range map[string]eventContentModel.Block{
		"bad pattern":    question("text", &eventContentModel.AnswerCheck{Type: "pattern", Op: "matches", Value: "(?=a)"}),
		"long pattern":   question("text", &eventContentModel.AnswerCheck{Type: "pattern", Op: "matches", Value: strings.Repeat("a", MaxPatternBytes+1)}),
		"wrong input":    question("number", &eventContentModel.AnswerCheck{Type: "text", Op: "email"}),
		"count too big":  question("multi_select", &eventContentModel.AnswerCheck{Type: "count", Op: "exactly", Min: bound(4)}),
		"no number":      question("text", &eventContentModel.AnswerCheck{Type: "number", Op: "gt"}),
		"reversed":       question("number", &eventContentModel.AnswerCheck{Type: "number", Op: "range", Min: bound(2), Max: bound(1)}),
		"radio on text":  {ID: "q", Type: eventContentModel.BlockField, Key: "q", Label: "Q", Input: "text", Look: LookRadio},
		"scale too long": {ID: "q", Type: eventContentModel.BlockField, Key: "q", Label: "Q", Input: "number", Look: LookScale, ScaleMax: 11},
	} {
		if formOf(block).Validate() == nil {
			t.Errorf("%s was saved", name)
		}
	}
}
