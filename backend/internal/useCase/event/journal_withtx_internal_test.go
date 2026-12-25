package event

import (
	"reflect"
	"strings"
	"testing"

	"go.uber.org/mock/gomock"

	postgresMocks "github.com/cybericebox/platform/backend/internal/delivery/repository/postgres/mocks"
)

// notRebound lists the repositories a use case keeps on its pool on purpose after withTx. It is empty: a repository added
// to EventUseCase and left out of withTx would write outside the transaction its journal entry commits in, so a new field
// of a repository type must be bound in withTx, or named here with the reason.
var notRebound = map[string]string{}

func TestWithTxRebindsEveryRepository(t *testing.T) {
	ctrl := gomock.NewController(t)
	pool, tx := postgresMocks.NewMockQuerier(ctrl), postgresMocks.NewMockQuerier(ctrl)
	original := NewEventUseCase(Dependencies{Repo: pool})
	bound := original.withTx(tx)

	isRepo := func(v reflect.Value) bool {
		for v.Kind() == reflect.Interface && !v.IsNil() {
			v = v.Elem()
		}
		if v.Kind() == reflect.Pointer && !v.IsNil() {
			return strings.Contains(v.Type().Elem().PkgPath(), "/delivery/repository/")
		}
		return false
	}
	ot, bt := reflect.ValueOf(original).Elem(), reflect.ValueOf(bound).Elem()
	checked := 0
	for i := 0; i < ot.NumField(); i++ {
		name := ot.Type().Field(i).Name
		o, b := ot.Field(i), bt.Field(i)
		switch {
		case name == "repo" || name == "userProfiles":
			if b.Elem().Pointer() != reflect.ValueOf(tx).Pointer() {
				t.Errorf("%s is not bound to the transaction", name)
			}
			checked++
		case isRepo(o):
			checked++
			if why, ok := notRebound[name]; ok {
				if why == "" {
					t.Errorf("%s is excepted without a reason", name)
				}
				continue
			}
			ov, bv := o, b
			for ov.Kind() == reflect.Interface {
				ov, bv = ov.Elem(), bv.Elem()
			}
			if ov.Pointer() == bv.Pointer() {
				t.Errorf("%s is not rebound by withTx: a change written with it would leave the transaction", name)
			}
		}
	}
	if checked < 20 {
		t.Fatalf("only %d repository fields recognised: the check no longer sees the struct", checked)
	}
}
