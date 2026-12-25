package retentionModel_test

import (
	"testing"
	"time"

	retentionModel "github.com/cybericebox/platform/backend/internal/model/retention"
)

func TestSensitiveAnswersKeptThirtyDays(t *testing.T) {
	now := time.Date(2026, 12, 22, 12, 0, 0, 0, time.UTC)
	got := retentionModel.DefaultPolicy().Cutoffs(now).SensitiveBefore
	if want := now.Add(-30 * 24 * time.Hour); !got.Equal(want) {
		t.Fatalf("SensitiveBefore = %s, want %s", got, want)
	}
	if retentionModel.SensitiveAfterEventEnd != 30*24*time.Hour {
		t.Fatal("the form promises 30 days")
	}
}

func TestClientAddressesKeptNinetyDays(t *testing.T) {
	now := time.Date(2026, 11, 28, 12, 0, 0, 0, time.UTC)
	got := retentionModel.DefaultPolicy().Cutoffs(now).ClientAddressesBefore
	if want := now.Add(-90 * 24 * time.Hour); !got.Equal(want) {
		t.Fatalf("ClientAddressesBefore = %s, want %s", got, want)
	}
}
