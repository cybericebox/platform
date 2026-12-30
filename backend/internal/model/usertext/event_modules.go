package usertext

import "fmt"

// Why participants see no task, for the notice to the organisers.
var emptyBoardReasons = map[string][2]string{ //nolint:gochecknoglobals // a constant table
	"no_modules": {"завдань ще немає", "there are no tasks yet"},
	"not_chosen": {"не вибрано, коли їх показувати", "no time to show them is chosen"},
	"later":      {"перші завдання відкриються %s", "the first tasks open on %s"},
	"by_button":  {"їх показують кнопкою", "they are shown with a button"},
	"hidden":     {"завдання приховані", "the tasks are hidden"},
}

// EmptyBoardFacts are what the notice about a board without tasks says.
type EmptyBoardFacts struct {
	// PartName is the organiser's, possibly empty; PartNumber counts from 1 among Parts.
	PartName          string
	PartNumber, Parts int
	// Started: the part is under way; otherwise it is about to start at StartAt.
	Started bool
	// Reason is one of no_modules, not_chosen, later, by_button, hidden.
	Reason           string
	StartAt, OpensAt string
}

// EmptyBoardTexts are the notice in both languages; Part and Reason are the Ukrainian pieces.
type EmptyBoardTexts struct {
	Part, Reason           string
	Headline, Sentence     string
	HeadlineEn, SentenceEn string
}

// EmptyBoard words the notice before the start of a part, or once it is under way.
func EmptyBoard(f EmptyBoardFacts) EmptyBoardTexts {
	// The part as it stands inside a sentence and at its beginning.
	inside, first, firstEn := "захід", "Захід", "The event"
	switch {
	case f.PartName != "":
		inside = "«" + f.PartName + "»"
		first, firstEn = inside, inside
	case f.Parts > 1:
		inside = fmt.Sprintf("частина %d", f.PartNumber)
		first, firstEn = fmt.Sprintf("Частина %d", f.PartNumber), fmt.Sprintf("Part %d", f.PartNumber)
	}
	words := emptyBoardReasons[f.Reason]
	reason, reasonEn := words[0], words[1]
	if f.Reason == "later" {
		reason, reasonEn = fmt.Sprintf(reason, f.OpensAt), fmt.Sprintf(reasonEn, f.OpensAt)
	}
	out := EmptyBoardTexts{Part: inside, Reason: reason}
	if f.Started {
		out.Headline, out.HeadlineEn = "Учасники не бачать завдань", "Participants see no tasks"
		out.Sentence = fmt.Sprintf("%s вже триває, але жодного завдання не видно: %s.", first, reason)
		out.SentenceEn = fmt.Sprintf("%s is under way, but no task is visible: %s.", firstEn, reasonEn)
		return out
	}
	out.Headline, out.HeadlineEn = "На старті не буде завдань", "No tasks at the start"
	out.Sentence = fmt.Sprintf("%s починається %s, але жодне завдання не відкриється: %s.", f.StartAt, inside, reason)
	out.SentenceEn = fmt.Sprintf("%s starts on %s, but no task will open: %s.", firstEn, f.StartAt, reasonEn)
	return out
}
