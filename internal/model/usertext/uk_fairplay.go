package usertext

// Texts a team gets after the jury decided a case of fair play. Neutral on purpose: no rule, no suspicion, no number.
const (
	FairPlayWarning = "Журі розглянуло хід змагання й просить вашу команду уважно дотримуватися правил. Дякуємо за розуміння."
	// The line a team sees on its own page after a decision about its standing; nobody else sees it.
	FairPlayTeamSuspended  = "Участь вашої команди в розвʼязанні завдань призупинено за рішенням журі."
	FairPlayTeamExcluded   = "Вашу команду виключено з рейтингу за рішенням журі: відповіді не приймаються, завдання можна читати."
	FairPlayPersonExcluded = "За рішенням журі одного з учасників вашої команди виключено із заходу."
	// FairPlayRevised is what a team gets when the jury changes its earlier decision.
	FairPlayRevised        = "Журі переглянуло своє попереднє рішення щодо вашої команди. Подробиці можна уточнити в організаторів."
	FairPlayAnswerAnnulled = "За рішенням журі відповідь вашої команди на одне із завдань не зараховано."
)
