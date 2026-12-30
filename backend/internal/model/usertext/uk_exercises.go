package usertext

import "fmt"

// ImportedNameSuffix is appended to the name of a task imported again under a taken name, in the language of the person
// who imports.
func ImportedNameSuffix(language string, attempt int) string {
	if language == LanguageEN {
		return fmt.Sprintf(" (import %d)", attempt)
	}
	return fmt.Sprintf(" (імпорт %d)", attempt)
}
