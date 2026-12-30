package imageRegistry

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"

	imageRegistryModel "github.com/cybericebox/platform/backend/internal/model/imageRegistry"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	imageRegistryUseCase "github.com/cybericebox/platform/backend/internal/useCase/imageRegistry"
)

var (
	attID  = uuid.Must(uuid.FromString("0199a000-0000-7000-8000-0000000000c1"))
	exID   = uuid.Must(uuid.FromString("0199a000-0000-7000-8000-0000000000e1"))
	evA    = uuid.Must(uuid.FromString("0199a000-0000-7000-8000-00000000000a"))
	userID = uuid.Must(uuid.FromString("0199a000-0000-7000-8000-0000000000f1"))
)

// eventEngine serves the handler to a signed-in user.
func eventEngine(uc IUseCase) *gin.Engine {
	gin.SetMode(gin.TestMode)
	engine := gin.New()
	engine.Use(response.WithErrorHandler, func(c *gin.Context) {
		c.Request = c.Request.WithContext(rbac.ContextWithCurrentUserSession(c.Request.Context(), rbac.Claims{UserID: userID}))
	})
	New(uc, fakeProt{granted: map[rbac.Permission]bool{rbac.PermSelf: true}}).Init(engine.Group("api"))
	return engine
}

func (f *fakeUseCase) EventImagesAvailability(_ context.Context, eventID uuid.UUID) ([]imageRegistryUseCase.EventExerciseImages, error) {
	f.availabilityEvent = eventID
	return []imageRegistryUseCase.EventExerciseImages{{
		EventExerciseID: attID, ExerciseID: exID, ExerciseName: "Web",
		Unavailable: []imageRegistryModel.Availability{{Image: "ghcr.io/acme/x:1", Status: imageRegistryModel.StatusUnavailable, Reason: imageRegistryModel.ReasonUnauthorized}},
	}}, nil
}

func TestEventImagesAvailabilityRoute(t *testing.T) {
	uc := &fakeUseCase{}
	w := do(eventEngine(uc), http.MethodGet, "/api/events/"+evA.String()+"/manage/images/availability", "")
	if w.Code != http.StatusOK || uc.availabilityEvent != evA {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	var body struct {
		Data []struct {
			EventExerciseID, ExerciseID, ExerciseName string
			Unavailable                               []map[string]string
		}
	}
	if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if len(body.Data) != 1 || body.Data[0].EventExerciseID != attID.String() || body.Data[0].ExerciseName != "Web" ||
		len(body.Data[0].Unavailable) != 1 || body.Data[0].Unavailable[0]["Reason"] != "unauthorized" || body.Data[0].Unavailable[0]["Image"] != "ghcr.io/acme/x:1" {
		t.Fatalf("body %s", w.Body)
	}
}
