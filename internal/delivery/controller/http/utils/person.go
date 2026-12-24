package http_utils

import (
	"errors"

	"github.com/gofrs/uuid"
)

// OnePerson checks that a request names a person once: by their address or by their id.
func OnePerson(email string, userID uuid.UUID) error {
	if (email == "") == userID.IsNil() {
		return errors.New("give exactly one of Email and UserID")
	}
	return nil
}
