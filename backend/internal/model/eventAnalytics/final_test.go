package eventAnalyticsModel_test

import (
	"testing"
	"time"

	eventAnalyticsModel "github.com/cybericebox/platform/backend/internal/model/eventAnalytics"
)

func TestFinalAndFreeze(t *testing.T) {
	finish := time.Date(2026, 9, 29, 18, 0, 0, 0, time.UTC)
	if eventAnalyticsModel.Final(nil, finish.AddDate(1, 0, 0)) {
		t.Fatal("an event without a finish is never final")
	}
	if eventAnalyticsModel.Final(&finish, finish.Add(14*time.Minute)) || !eventAnalyticsModel.Final(&finish, finish.Add(15*time.Minute)) {
		t.Fatal("final 15 minutes after the finish")
	}
	if got := eventAnalyticsModel.FreezeAt(&finish, true, 60); got == nil || !got.Equal(finish.Add(-time.Hour)) {
		t.Fatalf("freeze at: %v", got)
	}
	if eventAnalyticsModel.FreezeAt(&finish, false, 60) != nil || eventAnalyticsModel.FreezeAt(nil, true, 60) != nil {
		t.Fatal("no freeze without the setting or a finish")
	}
}
