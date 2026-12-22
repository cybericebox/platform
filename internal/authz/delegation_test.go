package authz

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"
)

type fixedStore struct{ roles []RoleName }

func (f fixedStore) PlatformGrants(context.Context, Subject) ([]Grant, error) { return nil, nil }
func (f fixedStore) EventGrants(context.Context, Subject, uuid.UUID) ([]Grant, error) {
	out := make([]Grant, len(f.roles))
	for i, r := range f.roles {
		out[i] = Grant{Role: r}
	}
	return out, nil
}
func (f fixedStore) AllEventGrants(context.Context, Subject) (map[uuid.UUID][]Grant, error) {
	return nil, nil
}

// The owner and the manager do not hold event.verdicts.decide, so they hold every key of the jury role but one: the one
// exception of the staff page names that key, and nothing else is excused.
func TestMissingKey_TheJuryRoleLacksOnlyTheVerdictKeyForTheOwnerAndTheManager(t *testing.T) {
	jury, _ := BuiltinRole(EventJury)
	event := uuid.Must(uuid.NewV4())
	for _, held := range []RoleName{EventOwner, EventManager} {
		ev := NewEvaluator(fixedStore{roles: []RoleName{held}}, nil)
		s := Subject{UserID: uuid.Must(uuid.NewV4()), SignedIn: true}
		missing, ok, err := MissingKey(context.Background(), ev, s, jury, EventScope(event))
		if err != nil || ok || missing != EventVerdictsDecide {
			t.Fatalf("%s: missing %q ok %v err %v; want only %s missing", held, missing, ok, err, EventVerdictsDecide)
		}
		if _, ok, err = MissingKey(context.Background(), ev, s, jury, EventScope(event), EventVerdictsDecide); err != nil || !ok {
			t.Fatalf("%s: with the exception the jury role is still not held (ok %v, err %v)", held, ok, err)
		}
	}
}

// The exception covers one key: a moderator lacks the staff keys, an observer lacks more, and the manager role is not excused.
func TestMissingKey_TheExceptionDoesNotExcuseOtherKeys(t *testing.T) {
	manager, _ := BuiltinRole(EventManager)
	event := uuid.Must(uuid.NewV4())
	ev := NewEvaluator(fixedStore{roles: []RoleName{EventModerator}}, nil)
	s := Subject{UserID: uuid.Must(uuid.NewV4()), SignedIn: true}
	missing, ok, err := MissingKey(context.Background(), ev, s, manager, EventScope(event), EventVerdictsDecide)
	if err != nil || ok || missing == "" || missing == EventVerdictsDecide {
		t.Fatalf("a moderator gave the manager role: missing %q ok %v err %v", missing, ok, err)
	}
}
