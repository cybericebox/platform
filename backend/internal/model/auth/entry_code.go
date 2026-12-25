package authModel

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"strings"
	"time"

	"github.com/gofrs/uuid"
)

// The entry code of an event: the organizer reads it aloud to a person who cannot sign in.
const (
	// entryCodeAlphabet is 32 signs without 0, O, 1 and I; 32 divides 256, so a random byte picks one without bias.
	entryCodeAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
	entryCodeLength   = 8
	// EntryCodeTTL is how long a code may be used.
	EntryCodeTTL = 15 * time.Minute
	// EntryCodeWindow is the span the wrong tries are counted over; older ones hold nothing the limits need.
	EntryCodeWindow = time.Minute
	// EntryCodeKeyPurpose derives the HMAC keys of the codes from the session keyring.
	EntryCodeKeyPurpose = "cybericebox:event-sign-in-code:v1"
)

// NewEntryCode is a random code in its stored form: eight signs, no dash.
func NewEntryCode() (string, error) {
	raw := make([]byte, entryCodeLength)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	for i, b := range raw {
		raw[i] = entryCodeAlphabet[int(b)%len(entryCodeAlphabet)]
	}
	return string(raw), nil
}

// FormatEntryCode shows a code as two groups of four.
func FormatEntryCode(code string) string {
	return code[:entryCodeLength/2] + "-" + code[entryCodeLength/2:]
}

// NormalizeEntryCode reads what a person typed: letters in any case, the dash and spaces optional. ok is false when
// it cannot be a code.
func NormalizeEntryCode(typed string) (string, bool) {
	code := strings.ToUpper(strings.NewReplacer("-", "", " ", "").Replace(typed))
	if len(code) != entryCodeLength || strings.Trim(code, entryCodeAlphabet) != "" {
		return "", false
	}
	return code, true
}

// EntryCodeKeys are the HMAC keys of the entry codes, the current one first; the others only verify. A code is 40
// bits, so a plain hash of it could be searched: without the key a copy of the database reveals nothing.
type EntryCodeKeys [][32]byte

func (k EntryCodeKeys) mac(key [32]byte, parts ...string) string {
	m := hmac.New(sha256.New, key[:])
	for _, part := range parts {
		m.Write([]byte(part))
		m.Write([]byte{0})
	}
	return hex.EncodeToString(m.Sum(nil))
}

// Hash is the stored form of a code of an event.
func (k EntryCodeKeys) Hash(eventID uuid.UUID, code string) string {
	return k.mac(k[0], "code", eventID.String(), code)
}

// Hashes are the forms a code may be stored in, one per key.
func (k EntryCodeKeys) Hashes(eventID uuid.UUID, code string) []string {
	out := make([]string, len(k))
	for i := range k {
		out[i] = k.mac(k[i], "code", eventID.String(), code)
	}
	return out
}

// Mark is the stored form of what a limit counts by (the browser, the address), so neither is kept as it is.
func (k EntryCodeKeys) Mark(kind, value string) string {
	return k.mac(k[0], kind, value)
}
