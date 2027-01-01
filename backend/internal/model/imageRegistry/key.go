package imageRegistryModel

import (
	"fmt"
	"io"
	"strings"
)

// Key is a registry key from the environment. It never shows its value: every way to print or encode it gives keyShown,
// so a dump of the configuration, a log line or an error cannot carry it. Reveal is the one way to the value.
type Key struct {
	value string
	// malformed: a value was given, but it is not a key of the provider. The value is dropped.
	malformed bool
}

const keyShown = "[set]"

// NewKey is the given value without the spaces and line ends around it.
func NewKey(value string) Key { return Key{value: strings.TrimSpace(value)} }

// Set reports whether a key was given, also one that is not in the form of its provider.
func (k Key) Set() bool { return k.value != "" || k.malformed }

// Malformed reports whether the given key is not in the form of its provider: it is never sent anywhere.
func (k Key) Malformed() bool { return k.malformed }

// Reveal is the key itself, "" when none was given or it is malformed.
func (k Key) Reveal() string { return k.value }

func (k Key) String() string {
	if k.Set() {
		return keyShown
	}
	return ""
}

// Format answers every verb (%+v, %#v, %x and the rest) with String.
func (k Key) Format(s fmt.State, _ rune) { _, _ = io.WriteString(s, k.String()) }

// MarshalText covers JSON and every other text encoder.
func (k Key) MarshalText() ([]byte, error) { return []byte(k.String()), nil }

// UnmarshalText reads the key from an environment variable.
func (k *Key) UnmarshalText(text []byte) error {
	*k = NewKey(string(text))
	return nil
}
