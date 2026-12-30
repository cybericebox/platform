package eventChallengeModel

import (
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gofrs/uuid"
)

// MaxWrongMarkComment is the longest comment of a mark.
const MaxWrongMarkComment = 500

// WrongMark says that an organiser found the task wrong. It changes nothing for participants, points or answers.
type WrongMark struct {
	ChallengeID uuid.UUID
	Comment     string
	MarkedAt    time.Time
}

// WrongMarkComment trims the comment of a mark, which must say something and be short.
func WrongMarkComment(value string) (string, error) {
	value = strings.TrimSpace(value)
	if value == "" || utf8.RuneCountInString(value) > MaxWrongMarkComment {
		return "", ErrEventChallengeWrongMarkComment.Err()
	}
	return value, nil
}
