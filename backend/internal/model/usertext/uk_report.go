package usertext

import (
	"strconv"
	"time"
)

// Texts of the files of the story of an event: the two PDFs and the workbook, Ukrainian.

const (
	Brand                = "Cyber\u00a0ICE\u00a0Box"
	ReportTitle          = "Звіт заходу"
	ReportResults        = "Результати"
	ReportPartners       = "Партнери"
	ReportMain           = "Головне"
	ReportRating         = "Рейтинг команд"
	ReportRatingPeople   = "Рейтинг учасників"
	ReportRatingNote     = "Бали на момент завершення. За рівних балів вище той, хто набрав їх раніше."
	ReportStrength       = "Хто в чому сильний"
	ReportStrengthNote   = "Розвʼязано завдань у кожному напрямі"
	ReportMap            = "Карта команди × завдання"
	ReportMapPeople      = "Карта учасники × завдання"
	ReportMapNote        = "Видно, хто куди дійшов і де застрягали."
	ReportMapSolved      = "розвʼязали"
	ReportMapTried       = "пробували"
	ReportMapNone        = "не торкалися"
	ReportMapPoints      = "цифра над стовпцем: бали"
	ReportMapHundreds    = "цифра над стовпцем: сотні балів"
	ReportToTheEnd       = "і вже до кінця"
	ReportModuleShare    = "Частка розвʼязаного в модулі"
	ReportTasks          = "Завдання: що далося легко, а що ні"
	ReportNobody         = "жодна"
	ReportNobodyPeople   = "жоден"
	ReportDash           = "—"
	ReportHintsAfter     = "Розвʼязали після неї"
	ReportHintsNever     = "Так і не розвʼязали"
	ReportByLevel        = "Чим складніше, тим рідше розвʼязували"
	ReportTime           = "Час на розвʼязання"
	ReportStands         = "Стенди"
	ReportDeployed       = "Розгорнуто"
	ReportFailures       = "Збоїв запуску"
	ReportTopPeople      = "Найсильніші учасники"
	ReportFirsts         = "Перші розвʼязання"
	ReportRegistered     = "Зареєструвалися"
	ReportInTeams        = "Зібралися в команди"
	ReportEntered        = "Увійшли в захід"
	ReportScored         = "Здали хоча б одне"
	ReportSolvesByHour   = "Розвʼязання за годинами"
	ReportModules        = "Напрями"
	ReportColPlace       = "Місце"
	ReportColTeam        = "Команда"
	ReportColParticipant = "Учасник"
	ReportColMembers     = "Учасників"
	ReportColSolved      = "Розвʼязано"
	ReportColLast        = "Останнє"
	ReportColPoints      = "Бали"
	ReportColTask        = "Завдання"
	ReportColModule      = "Модуль"
	ReportColLevel       = "Складність"
	ReportColTeams       = "Команд"
	ReportColPeople      = "Людей"
	ReportColFirst       = "Першими"
)

// Kinds of the moments of the story, before the name of the team.
var ReportMoments = map[string]string{
	"first_solve":  "Перше розвʼязання",
	"first_hard":   "Перше складне завдання",
	"first_expert": "Перше експертне",
	"leader":       "Новий лідер",
	"last_solve":   "Останнє розвʼязання",
}

// ReportLevels are the names of the declared difficulty levels of a task.
var ReportLevels = map[string]string{
	"elementary": "Елементарне",
	"easy":       "Легке",
	"medium":     "Середнє",
	"hard":       "Складне",
	"expert":     "Експертне",
}

var reportMonths = [...]string{"січня", "лютого", "березня", "квітня", "травня", "червня", "липня", "серпня", "вересня", "жовтня", "листопада", "грудня"}

// ReportDate is a day as a report names it.
func ReportDate(t time.Time) string {
	return strconv.Itoa(t.Day()) + " " + reportMonths[t.Month()-1] + " " + strconv.Itoa(t.Year()) + " року"
}

// Plural picks the Ukrainian form of a word for n: one (1, 21), few (2, 3, 4) or many.
func Plural(n int64, one, few, many string) string {
	if n < 0 {
		n = -n
	}
	switch {
	case n%10 == 1 && n%100 != 11:
		return one
	case n%10 >= 2 && n%10 <= 4 && (n%100 < 12 || n%100 > 14):
		return few
	}
	return many
}

// Count is a number with its word.
func Count(n int64, one, few, many string) string {
	return strconv.FormatInt(n, 10) + " " + Plural(n, one, few, many)
}

// The words around the numbers of a report.

const (
	ReportFactSolved     = "завдань розвʼязано"
	ReportFactWrong      = "відповідей були хибні"
	ReportFactFirstSolve = "перше розвʼязання"
	reportOf             = " з "
)

// ReportOf is «a з b»: a part of a whole, a page of the pages.
func ReportOf(part, whole string) string { return part + reportOf + whole }

// ReportSides names n sides of an event: participants of an individual one, teams of the others.
func ReportSides(n int64, individual bool) string {
	if individual {
		return Plural(n, "учасник", "учасники", "учасників")
	}
	return Plural(n, "команда", "команди", "команд")
}

// ReportPlayed follows the number of those who played: how many of the registered that is.
func ReportPlayed(entered, registered int64, registeredNumber string) string {
	return Plural(entered, "учасник грав", "учасники грали", "учасників грали") + reportOf + registeredNumber + " " +
		Plural(registered, "зареєстрованого", "зареєстрованих", "зареєстрованих")
}

// ReportSolves follows the number of solves; hours are left out when there are none.
func ReportSolves(solves, hours int64) string {
	text := Plural(solves, "розвʼязання", "розвʼязання", "розвʼязань")
	if hours > 0 {
		text += " за " + Count(hours, "годину", "години", "годин")
	}
	return text
}

// ReportWinner heads the main page; changes of the leader are added when there were any.
func ReportWinner(name string, individual bool, changes int64) string {
	title := "Перемогла команда «" + name + "»"
	if individual {
		title = "Переміг " + name
	}
	if changes > 0 {
		title += ": лідер змінювався " + Count(changes, "раз", "рази", "разів")
	}
	return title
}

// ReportTaskPoints is a task with what it gave.
func ReportTaskPoints(task string, points int64) string {
	return "«" + task + "» · " + Count(points, "бал", "бали", "балів")
}

// ReportHottest names the stretch of time with the most solves.
func ReportHottest(from, to string, solves int64) string {
	return "Найгарячіше — з " + from + " до " + to + ": " + Count(solves, "розвʼязання", "розвʼязання", "розвʼязань")
}

// ReportStrongest names the module solved the most.
func ReportStrongest(module string) string {
	return "Найсильніший напрям — " + module
}

// ReportTakingPart heads the page of participation.
func ReportTakingPart(share string) string {
	return "Участь: " + share + " зареєстрованих щось розвʼязали"
}

// ReportHintsHelped heads the block of hints.
func ReportHintsHelped(share string) string {
	return "Підказки допомогли у " + share + " випадків"
}

// ReportDuration is a time spent, in minutes and hours.
func ReportDuration(minutes int64) string {
	if minutes < 60 {
		return strconv.FormatInt(max(minutes, 1), 10) + " хв"
	}
	return strconv.FormatInt(minutes/60, 10) + " год " + strconv.FormatInt(minutes%60, 10) + " хв"
}

// Names of the tables of the archive.
const (
	SheetRating       = "Рейтинг"
	SheetTeams        = "Команди"
	SheetParticipants = "Учасники"
	SheetTasks        = "Завдання"
	SheetSolves       = "Розвʼязання"
	SheetAttempts     = "Спроби"
	SheetDecisions    = "Ручні рішення"
	SheetHints        = "Підказки"
	SheetViolations   = "Порушення"
	SheetForm         = "Анкети"
)

// Columns and words only the tables of the archive have.
const (
	SheetColSolvedBy   = "Розвʼязали"
	SheetColTriedBy    = "Пробували"
	SheetColMedian     = "Медіана (с)"
	SheetColFirstSolve = "Перше розвʼязання"
	SheetColTime       = "Час"
	SheetColCost       = "Вартість"
	SheetColOpened     = "Відкрито"
	SheetColRule       = "Правило"
	SheetColState      = "Стан"
	SheetColDecided    = "Вирішено"
	SheetAccepted      = "Зараховано"
	SheetRejected      = "Відхилено"
)

// Words of the integrity cases.
var (
	CaseRules    = map[string]string{"foreign_flag": "Чужий прапор", "no_work": "Розвʼязано без роботи", "rare_wrong": "Рідкісна хибна відповідь", "report": "Звернення", "manual": "Вручну"}
	CaseLevels   = map[string]string{"check": "Перевірити", "strong": "Вагомий факт"}
	CaseStates   = map[string]string{"open": "Відкрита", "decided": "Вирішена", "withdrawn": "Знята"}
	CaseOutcomes = map[int16]string{0: "Без наслідків", 1: "Попередження", 2: "Відповіді скасовано", 3: "Команду відсторонено", 4: "Команду виключено", 5: "Учасника виключено"}
)
