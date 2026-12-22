package eventModel

import (
	"context"
	"errors"
	"testing"
	"time"
)

func TestVersionRoundTripsThroughTheHeader(t *testing.T) {
	at := time.Date(2026, 12, 22, 10, 0, 0, 123456789, time.FixedZone("EET", 2*3600))
	header := Version(at)
	got, ok := ParseVersion(header)
	if !ok || !got.Equal(at.Truncate(time.Microsecond)) {
		t.Fatalf("%q parsed as %v, %v", header, got, ok)
	}
	for _, weak := range []string{"W/" + header, " " + header + " ", header[1 : len(header)-1]} {
		if v, ok := ParseVersion(weak); !ok || !v.Equal(got) {
			t.Errorf("%q: %v, %v", weak, v, ok)
		}
	}
	for _, bad := range []string{"", "*", "banana", `"0"`, `"-5"`, `"1.5"`} {
		if _, ok := ParseVersion(bad); ok {
			t.Errorf("%q must not be a version", bad)
		}
	}
}

func TestCheckExpectedVersion(t *testing.T) {
	stored := time.Date(2026, 12, 22, 10, 0, 0, 123456000, time.UTC)
	if err := CheckExpectedVersion(context.Background(), stored); err != nil {
		t.Fatalf("no version sent: %v", err)
	}
	same := WithExpectedVersion(context.Background(), stored)
	if err := CheckExpectedVersion(same, stored.Add(789*time.Nanosecond)); err != nil {
		t.Fatalf("the database keeps microseconds: %v", err)
	}
	other := WithExpectedVersion(context.Background(), stored.Add(-time.Second))
	if err := CheckExpectedVersion(other, stored); !errors.Is(err, ErrEventModified.Err()) {
		t.Fatalf("another version = %v, want the event-modified conflict", err)
	}
	// one request edits one setting: the version is checked against the first one it writes, never against the next
	// (a rollback of its own, a second row of the same save)
	if err := CheckExpectedVersion(other, stored.Add(time.Hour)); err != nil {
		t.Fatalf("the second check of a request: %v", err)
	}
}
