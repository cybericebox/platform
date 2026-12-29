package usertext

import (
	"fmt"
	"time"
)

// Texts of events: invitation results, roles, preview values, defaults.

// The banner of a results freeze for which the organiser wrote no text (the site's scoreboard.frozenDefaultMessage).
const (
	FreezeBanner   = "Результати заморожено. Оновлені результати зʼявляться після підбиття підсумків."
	FreezeBannerEn = "Results are frozen. Updated results will appear after the results are finalized."
)

// PublicationMissing names, for the notice to the organisers, what keeps a publication waiting.
var PublicationMissing = map[string]string{ //nolint:gochecknoglobals // a constant table
	"copy_unchecked":       "скопійований захід ще не перевірено",
	"participation":        "не вибрано тип участі",
	"landing_missing":      "немає головної сторінки",
	"challenges_none":      "немає жодного модуля",
	"challenges_blocked":   "є модулі з інфраструктурою, а її вимкнено",
	"challenges_hidden":    "є приховані завдання",
	"challenges_not_shown": "для частини модулів не вибрано показ",
	"agreement_empty":      "сторінка, з якою треба погодитися, порожня",
	"resources":            "не заброньовано ресурси",
	"stands":               "лабораторії недоступні",
}

// Results of one invitation entry.
const (
	InvitationFieldsInvalid      = "Некоректні значення полів анкети"
	InvitationEmailInvalid       = "Некоректна адреса електронної пошти"
	InvitationAlreadyParticipant = "Уже бере участь або подав заявку"
	InvitationExcluded           = "Виключення за рішенням журі"
	InvitationStaff              = "Власник і організатори заходу не беруть участі як учасники"
	InvitationFailed             = "Не вдалося надіслати запрошення"
)

// Event roles in the instrumental case, for «assigned as ...» notices.
const (
	RoleModerator = "модератором"
	RoleObserver  = "спостерігачем"
)

// How the head of an event changed, the second sentence of the notices about it.
const (
	HeadAssignedNote       = "Тепер ви маєте всі права на заході."
	HeadPassedNote         = "Ви передали захід."
	HeadChangedByAdminNote = "Власника змінив адміністратор платформи."
	HeadSelfAppointedNote  = "Адміністратор платформи призначив себе власником."
)

// Placeholder values of the notification preview of an event.
const (
	PreviewFirstName       = "Імʼя"
	PreviewLastName        = "Прізвище"
	PreviewParticipantName = "Імʼя учасника"
	PreviewTeamName        = "Назва команди"
)

// ModeratorsTeamName is the name shown for the hidden team of the organisers (event_team_public_name says the same).
const ModeratorsTeamName = "Команда організаторів"

// UngroupedChallenges is the category of a solve whose module is gone (participation page).
const UngroupedChallenges = "Інші"

// ForkNameSuffix marks the copy of an event exercise.
const ForkNameSuffix = " (копія)"

// Defaults of the live event content.
const (
	LiveWidgetOrganizers = "Організатори"
	LiveWidgetPartners   = "Партнери"
)

// LiveDisplayName is the default name of the n-th live screen.
func LiveDisplayName(n int) string {
	return fmt.Sprintf("Екран %d", n)
}

// ContentVariableLabels are the editor labels of the event content variables.
var ContentVariableLabels = map[string]string{
	"event.name":                     "Назва заходу",
	"event.tag":                      "Тег заходу",
	"event.previewDescription":       "Короткий опис",
	"event.phase":                    "Поточний етап",
	"event.publishAt":                "Час публікації",
	"event.startAt":                  "Початок",
	"event.finishAt":                 "Завершення за розкладом",
	"event.withdrawAt":               "Закриття доступу",
	"event.manualFinishAt":           "Ручне завершення",
	"event.effectiveFinishAt":        "Фактичне завершення",
	"event.isPublished":              "Опубліковано",
	"event.isStarted":                "Розпочато",
	"event.isFinished":               "Завершено",
	"event.isWithdrawn":              "Доступ закрито",
	"event.runtimeOpen":              "Проходження відкрите",
	"event.registrationOpen":         "Реєстрація відкрита",
	"event.rosterOpen":               "Зміна команд відкрита",
	"event.participation":            "Формат участі",
	"event.registration":             "Режим реєстрації",
	"event.joinPolicy":               "Період приєднання",
	"event.maxTeamSize":              "Максимум у команді",
	"event.minTeamSize":              "Мінімум у команді",
	"event.maxTeams":                 "Кількість команд",
	"event.scoreboardVisibility":     "Видимість результатів",
	"event.participantsVisibility":   "Видимість учасників",
	"event.scoringProfile":           "Система оцінювання",
	"event.forceEventScoring":        "Єдина система балів",
	"event.teamCount":                "Усі команди",
	"event.approvedTeamCount":        "Схвалені команди",
	"event.participantCount":         "Усі учасники",
	"event.approvedParticipantCount": "Схвалені учасники",
	"event.registrationUnitCount":    "Зареєстровані одиниці",
	"event.challengeCount":           "Усі завдання",
	"event.availableChallengeCount":  "Доступні завдання",
	"event.solvedChallengeCount":     "Розвʼязані завдання",
	"event.solveCount":               "Успішні розвʼязання",
}

// StaffRoleInstrumental is the name of a role of an event in the instrumental case, for «assigned as ...» notices and
// letters; the key is the role key of the access model.
func StaffRoleInstrumental(role string) string {
	if name, ok := staffRoles[role]; ok {
		return name
	}
	return role
}

var staffRoles = map[string]string{
	"event_owner":          "власником",
	"event_manager":        "керівником",
	"event_moderator":      RoleModerator,
	"event_observer":       RoleObserver,
	"event_task_author":    "автором завдань",
	"event_analyst":        "аналітиком",
	"event_jury":           "членом журі",
	"event_content":        "відповідальним за вміст",
	"event_teams":          "відповідальним за команди",
	"event_lab_operator":   "оператором стендів",
	"event_communications": "відповідальним за повідомлення",
}

// StaffUntil formats the end of a grant for a letter, in Kyiv time.
func StaffUntil(t time.Time) string {
	loc, err := time.LoadLocation("Europe/Kyiv")
	if err != nil {
		loc = time.UTC
	}
	return t.In(loc).Format("02.01.2006 15:04")
}

// StaffInvitationSubject is the subject of the letter that invites an address to the staff of an event.
func StaffInvitationSubject(eventName string) string {
	return fmt.Sprintf("Вас запрошено до організаторів заходу «%s»", eventName)
}

// StaffInvitationText is the plain text of that letter.
func StaffInvitationText(eventName, role, until, url string) string {
	text := fmt.Sprintf("Вас запрошено стати %s заходу «%s».\n\nЩоб прийняти запрошення, увійдіть на %s з цією адресою електронної пошти (або зареєструйтеся з нею). Запрошення діє 14 днів.", role, eventName, url)
	if until != "" {
		text += fmt.Sprintf("\n\nДоступ діятиме до %s.", until)
	}
	return text
}

// StaffInvitationHTML is the HTML of that letter; the arguments are already escaped.
func StaffInvitationHTML(eventName, role, until, url string) string {
	body := fmt.Sprintf("<p>Вас запрошено стати %s заходу «%s».</p><p>Щоб прийняти запрошення, увійдіть на <a href=\"%s\">%s</a> з цією адресою електронної пошти (або зареєструйтеся з нею). Запрошення діє 14 днів.</p>", role, eventName, url, url)
	if until != "" {
		body += fmt.Sprintf("<p>Доступ діятиме до %s.</p>", until)
	}
	return body
}
