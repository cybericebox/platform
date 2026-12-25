package rights_test

import (
	"context"
	"testing"
	"testing/synctest"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
)

type takenBack struct{ gone bool }

func (s *takenBack) Grants(context.Context, uuid.UUID) (rights.Grants, error) {
	if s.gone {
		return rights.Grants{}, nil
	}
	return rights.Grants{All: []rights.Grant{{Rights: []rights.Right{rights.EventSee}}}}, nil
}

// A request, a long stream too, answers from the grants it read for two seconds at most: then a removal is seen.
func TestMemoForgetsWhatItReadWithinSeconds(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		store := &takenBack{}
		checker := rights.NewChecker(rights.Memo(store), rights.FactorsOff, nil)
		may := func() bool {
			ok, err := checker.Check(context.Background(), uuid.Must(uuid.FromString("01900000-0000-7000-8000-000000000001")), rights.EventSee, rights.All())
			if err != nil {
				t.Fatal(err)
			}
			return ok
		}
		if !may() {
			t.Fatal("the right is held")
		}
		store.gone = true
		time.Sleep(3 * time.Second)
		if may() {
			t.Fatal("a right taken away is still answered from the memo")
		}
	})
}
