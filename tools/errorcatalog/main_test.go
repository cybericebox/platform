package main

import (
	"encoding/json"
	"os"
	"strings"
	"testing"
)

// TestCatalogUpToDate fails when error-catalog/errors.en.json differs from a fresh
// generation; fix it with `mise run error-catalog`.
func TestCatalogUpToDate(t *testing.T) {
	got, err := generate("../../internal/model")
	if err != nil {
		t.Fatal(err)
	}
	want, err := os.ReadFile("../../error-catalog/errors.en.json")
	if err != nil {
		t.Fatal(err)
	}
	if got != string(want) {
		t.Fatal("error-catalog/errors.en.json is stale: run `mise run error-catalog` and commit the result")
	}
}

func loadCatalog(t *testing.T, name string) map[string]string {
	t.Helper()
	data, err := os.ReadFile("../../error-catalog/" + name)
	if err != nil {
		t.Fatal(err)
	}
	m := map[string]string{}
	if err := json.Unmarshal(data, &m); err != nil {
		t.Fatal(err)
	}
	return m
}

// TestUkrainianCatalogComplete fails when a code has no Ukrainian text (or the
// uk file keeps a code the backend no longer has), or uk uses an ASCII apostrophe.
func TestUkrainianCatalogComplete(t *testing.T) {
	en, uk := loadCatalog(t, "errors.en.json"), loadCatalog(t, "errors.uk.json")
	for code := range en {
		if _, ok := uk[code]; !ok {
			t.Errorf("errors.uk.json has no text for code %s: add it", code)
		}
	}
	for code, msg := range uk {
		if _, ok := en[code]; !ok {
			t.Errorf("errors.uk.json has code %s that is not in the catalog: remove it", code)
		}
		if strings.ContainsAny(msg, "'’") {
			t.Errorf("errors.uk.json code %s: use ʼ (U+02BC) as the apostrophe", code)
		}
	}
}

func writeModel(t *testing.T, src string) string {
	t.Helper()
	dir := t.TempDir()
	if err := os.WriteFile(dir+"/errors.go", []byte(src), 0o600); err != nil {
		t.Fatal(err)
	}
	return dir
}

// A detail code above 99 would run into the next object and show another error's text: the generator refuses it.
func TestGenerateRefusesADetailCodeAbove99(t *testing.T) {
	dir := writeModel(t, `package x
var ErrA = err.ErrConflict.WithObjectCode(model.EventObjectCode).WithMessage("a").WithDetailCode(111)
`)
	if _, err := generate(dir); err == nil || !strings.Contains(err.Error(), "between 1 and 99") {
		t.Fatalf("want the detail code refused, got %v", err)
	}
}

// Two errors with the same full code are one entry of the catalog: the generator refuses it.
func TestGenerateRefusesTwoErrorsWithTheSameCode(t *testing.T) {
	dir := writeModel(t, `package x
var ErrA = err.ErrConflict.WithObjectCode(model.EventObjectCode).WithMessage("a").WithDetailCode(5)
var ErrB = err.ErrConflict.WithObjectCode(model.EventObjectCode).WithMessage("b").WithDetailCode(5)
`)
	if _, err := generate(dir); err == nil || !strings.Contains(err.Error(), "already the code") {
		t.Fatalf("want the duplicate refused, got %v", err)
	}
}

// The text of a fair play code is its own: no other error answers to it.
func TestFairPlayCodesAreTheirOwn(t *testing.T) {
	en := loadCatalog(t, "errors.en.json")
	if en["74002"] != "The case is already decided" {
		t.Fatalf("code 74002: %q", en["74002"])
	}
}
