package handler

import (
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/routerights"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	"strings"
	"testing"
)

func TestParticipantPreviewRoutesAskAnEventRight(t *testing.T) {
	count := 0
	for _, route := range buildRoutePolicy(t) {
		if strings.Contains(route.path, "/manage/participant-preview") {
			count++
			if len(route.gates) != 1 || route.gates[0] != rbac.PermSelf {
				t.Errorf("event preview broad permission: %+v", route)
			}
			if _, listed := routerights.Of(route.method, route.path); !listed {
				t.Errorf("no right asked: %+v", route)
			}
		}
	}
	if count != 18 {
		t.Fatalf("preview event routes %d want 18", count)
	}
}
