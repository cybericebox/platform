package usertext

import (
	"strings"
	"sync"
	"unicode"
)

// organisersStoredPrefix starts the stored name of the hidden team of the organisers.
const organisersStoredPrefix = "moderators:"

// reservedNames are the names nobody may take for a team or as a public name: they would pass for the organisers or for
// the platform itself. Each is compared as a whole name, so «Admin Slayers» stays free.
var reservedNames = []string{
	// Ukrainian.
	"Організатор", "Організатори", "Команда організаторів", "Модератор", "Модератори", "Команда модераторів",
	"Адміністратор", "Адмін", "Журі", "Суддя", "Підтримка", "Служба підтримки", "Система", "Платформа",
	"Демонстраційна команда",
	// Russian spellings.
	"Организатор", "Организаторы", "Команда организаторов", "Модераторы", "Команда модераторов", "Администратор", "Админ",
	"Жюри", "Судья", "Поддержка", "Служба поддержки", "Демонстрационная команда",
	// English.
	"Organiser", "Organisers", "Organizer", "Organizers", "Organisers' team", "Organizers' team", "Moderator", "Moderators",
	"Admin", "Administrator", "Jury", "Judge", "Support", "System", "Platform", "Staff", "Root", "Demo team",
	// The product.
	"Cyber ICE Box", "CyberICEBox",
}

var (
	addedMu    sync.RWMutex
	addedNames []string
)

// ReserveNames adds names to the reserved ones, on top of the defaults; it replaces what was added before. The
// installation sets it once at start-up.
func ReserveNames(names []string) {
	addedMu.Lock()
	defer addedMu.Unlock()
	addedNames = nil
	for _, name := range names {
		if strings.TrimSpace(name) != "" {
			addedNames = append(addedNames, name)
		}
	}
}

// lookAlikes folds the Latin letters and apostrophes that read as others, for comparing names only.
var lookAlikes = strings.NewReplacer("a", "а", "b", "в", "c", "с", "e", "е", "h", "н", "i", "і", "k", "к", "m", "м",
	"o", "о", "p", "р", "t", "т", "x", "х", "y", "у", "’", "'", "‘", "'", "ʼ", "'", "`", "'", "′", "'")

func comparableName(name string) string {
	return lookAlikes.Replace(strings.Join(strings.FieldsFunc(strings.ToLower(name), unicode.IsSpace), " "))
}

// IsReservedName reports a name nobody may take. Case, the kind and number of spaces and look-alike letters do not
// count.
func IsReservedName(name string) bool {
	given := comparableName(name)
	if strings.HasPrefix(given, comparableName(organisersStoredPrefix)) {
		return true
	}
	addedMu.RLock()
	defer addedMu.RUnlock()
	for _, list := range [][]string{reservedNames, addedNames} {
		for _, reserved := range list {
			if given == comparableName(reserved) {
				return true
			}
		}
	}
	return false
}

// IsOrganisersTeam says whether a team named so in an answer of the server is the hidden team of the organisers. Only
// that team can carry these names (IsReservedName).
func IsOrganisersTeam(name string) bool {
	return name == ModeratorsTeamName || strings.HasPrefix(name, organisersStoredPrefix)
}
