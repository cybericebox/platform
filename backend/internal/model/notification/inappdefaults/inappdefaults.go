// Package inappdefaults is the code-owned source of the default in-app
// (inbox) notification copy: title, body and the one action link of every
// participant/manager notification type, in Ukrainian (the seeded rows) and
// English. Titles match the h1 of the email of the same type. The seed
// migration is generated from it. Icon and tone stay as seeded.
//
// Bodies use only variables the emitter always provides ({{.name}} text
// templates, a missing key fails delivery), so there are no optional parts.
// The link is empty unless the user has to act or can go to the event.
package inappdefaults

// Lang is the language of a copy set.
type Lang string

const (
	UK Lang = "uk"
	EN Lang = "en"
)

// Template is the copy of one in-app notification type.
type Template struct {
	Type, Title, Body, Link string
}

// StartupSeeded are the in-app types created at daemon start from these defaults instead of by a migration
// (see startupdefaults.Seed): the resource elevation flow. Database tests that compare the migrated rows with
// the defaults skip them.
var StartupSeeded = map[string]bool{
	"exercise.elevation.requested": true, "exercise.elevation.approved": true, "exercise.elevation.rejected": true,
	"participant.fair_play.decision": true, "participant.fair_play.answer": true,
	"participant.team.size_changed":    true,
	"event.modules.unscheduled":        true,
	"event.modules.none_visible":       true,
	"event.publication.held":           true,
	"participant.requirement.reminder": true, "participant.requirement.deadline_near": true, "participant.requirement.overdue": true,
	"event.head.assigned": true, "event.head.removed": true,
}

// All returns the copy of lang, one entry per type whose text is rewritten.
func All(lang Lang) []Template {
	if lang == EN {
		return en
	}
	return uk
}

var uk = []Template{
	{"flag_accepted", "Прапор зараховано", "«{{.Challenge}}»: {{.Points}} балів.", ""},
	{"event.head.assigned", "Вас призначено власником заходу", "Вас призначено власником заходу «{{.event_name}}». {{.note}}", "{{.event_url}}manage/"},
	{"event.head.removed", "Ви більше не власник заходу", "Ви більше не власник заходу «{{.event_name}}». {{.note}}", "{{.event_url}}"},
	{"event.manager.assigned", "Вам надано доступ до заходу", "Вас призначено {{.role_name}} заходу «{{.event_name}}».", "{{.event_url}}manage/"},
	{"event.lab.failed", "Лабораторія не працює", "Команда «{{.team_name}}», захід «{{.event_name}}». Перевірте лабораторію на сторінці «Лабораторії».", ""},
	{"participant.approval_registration.submitted", "Заявку подано", "Заявку на участь у заході «{{.event_name}}» отримано. Очікуйте рішення.", ""},
	{"participant.approval_registration.approved", "Участь схвалено", "Заявку на участь у заході «{{.event_name}}» схвалено.", "{{.event_url}}"},
	{"participant.approval_registration.rejected", "Заявку відхилено", "Заявку на участь у заході «{{.event_name}}» відхилено.", ""},
	{"participant.open_registration.completed", "Ви зареєстровані", "Ви зареєстровані на захід «{{.event_name}}».", "{{.event_url}}"},
	{"participant.invitation.sent", "Вас додали до заходу", "Ви учасник заходу «{{.event_name}}».{{.bell_rules}}", "{{.event_url}}"},
	{"participant.team_invitation.sent", "Вас додали до заходу", "Ви учасник заходу «{{.event_name}}», команда «{{.team_name}}».{{.bell_rules}}", "{{.event_url}}"},
	{"participant.invitation.accepted", "Вас додали до заходу", "Ви учасник заходу «{{.event_name}}».", "{{.event_url}}"},
	{"participant.invitation.revoked", "Запрошення скасовано", "Запрошення до заходу «{{.event_name}}» скасовано.", ""},
	{"participant.invitation.expired", "Термін запрошення минув", "Запрошення до заходу «{{.event_name}}» більше не чинне.", ""},
	{"participant.event.start_reminder", "Захід скоро почнеться", "Захід «{{.event_name}}» починається {{.start_at}} (за київським часом).", "{{.event_url}}"},
	{"participant.event.finished", "Захід завершено", "Дякуємо за участь у заході «{{.event_name}}»!", "{{.event_url}}"},
	{"participant.event.results_published", "Підсумки відкрито", "Результати заходу «{{.event_name}}» уже доступні.", "{{.event_url}}"},
	{"event.modules.unscheduled", "Завдання без часу показу", "Завдань без показу: {{.count}}. Захід «{{.event_name}}», старт {{.start_at}}.", "{{.manage_url}}"},
	{"event.modules.none_visible", "{{.headline}}", "{{.sentence}}", "{{.manage_url}}"},
	{"event.publication.held", "Захід не опубліковано", "Публікацію заходу «{{.event_name}}» ({{.publish_at}}) відкладено, бо {{.missing}}. Захід опублікується сам, щойно це виправити.", "{{.manage_url}}"},
	{"participant.team.size_changed", "Змінено розмір команди", "<p>Організатори змінили розмір команди: тепер від {{.min}} до {{.max}} учасників. Ваша команда поки не може брати участь. Змініть склад до початку заходу.</p><p>Команда «{{.team_name}}»: {{.team_size}}, потрібно від {{.min}} до {{.max}}</p>", "{{.team_url}}"},
	{"participant.fair_play.decision", "Повідомлення журі", "{{.message}}", "{{.event_url}}"},
	{"participant.fair_play.answer", "Відповідь на звернення", "{{.message}}", "{{.event_url}}"},
	{"participant.requirement.reminder", "Заповніть форму", "Форма «{{.form_title}}» чекає на вашу відповідь.", "{{.event_url}}"},
	{"participant.requirement.deadline_near", "Строк наближається", "Форма «{{.form_title}}»: відповісти треба до {{.deadline_at}}.", "{{.event_url}}"},
	{"participant.requirement.overdue", "Строк минув", "Строк форми «{{.form_title}}» ({{.deadline_at}}) минув, а відповіді ще немає.", "{{.event_url}}"},
	{"exercise.elevation.requested", "Запит на більше ресурсів", "{{.requester_name}} просить дозволити пристроям завдання «{{.exercise_name}}» більше ресурсів, ніж дає платформа: {{.devices}}.", "{{.admin_url}}laboratory/requests/detail/?id={{.elevation_id}}"},
	{"exercise.elevation.approved", "Більше ресурсів схвалено", "Пристроям завдання «{{.exercise_name}}» дозволено більше ресурсів: {{.devices}}.", ""},
	{"exercise.elevation.rejected", "Запит на ресурси відхилено", "Запит на більше ресурсів для завдання «{{.exercise_name}}» відхилено.", ""},
}

var en = []Template{
	{"flag_accepted", "Flag accepted", "«{{.Challenge}}»: {{.Points}} points.", ""},
	{"event.head.assigned", "You are the owner of an event", "You have been appointed owner of the event «{{.event_name}}». {{.note}}", "{{.event_url}}manage/"},
	{"event.head.removed", "You are no longer the owner of an event", "You are no longer the owner of the event «{{.event_name}}». {{.note}}", "{{.event_url}}"},
	{"event.manager.assigned", "You now have access to an event", "You have been assigned as {{.role_name}} of the event «{{.event_name}}».", "{{.event_url}}manage/"},
	{"event.lab.failed", "A lab is down", "Team «{{.team_name}}», event «{{.event_name}}». Check the lab on the «Labs» page.", ""},
	{"participant.approval_registration.submitted", "Application received", "Your application to «{{.event_name}}» is received. Wait for the decision.", ""},
	{"participant.approval_registration.approved", "Participation approved", "Your application to «{{.event_name}}» is approved.", "{{.event_url}}"},
	{"participant.approval_registration.rejected", "Application declined", "Your application to «{{.event_name}}» was declined.", ""},
	{"participant.open_registration.completed", "You are registered", "You are registered for «{{.event_name}}».", "{{.event_url}}"},
	{"participant.invitation.sent", "You were added to an event", "You take part in «{{.event_name}}».{{.bell_rules}}", "{{.event_url}}"},
	{"participant.team_invitation.sent", "You were added to an event", "You take part in «{{.event_name}}», team «{{.team_name}}».{{.bell_rules}}", "{{.event_url}}"},
	{"participant.invitation.accepted", "You were added to an event", "You take part in «{{.event_name}}».", "{{.event_url}}"},
	{"participant.invitation.revoked", "Invitation withdrawn", "The invitation to «{{.event_name}}» was withdrawn.", ""},
	{"participant.invitation.expired", "Invitation expired", "The invitation to «{{.event_name}}» is no longer valid.", ""},
	{"participant.event.start_reminder", "The event starts soon", "«{{.event_name}}» starts {{.start_at}} (Kyiv time).", "{{.event_url}}"},
	{"participant.event.finished", "The event has ended", "Thank you for taking part in «{{.event_name}}»!", "{{.event_url}}"},
	{"participant.event.results_published", "Results are open", "The results of «{{.event_name}}» are now available.", "{{.event_url}}"},
	{"event.modules.unscheduled", "Exercises without a show time", "Exercises without a show time: {{.count}}. Event «{{.event_name}}», start {{.start_at}}.", "{{.manage_url}}"},
	{"event.modules.none_visible", "{{.headline_en}}", "{{.sentence_en}}", "{{.manage_url}}"},
	{"event.publication.held", "The event is not published", "Publication of event «{{.event_name}}» ({{.publish_at}}) waits: {{.missing}}. The event publishes itself once this is fixed.", "{{.manage_url}}"},
	{"participant.team.size_changed", "The team size has changed", "<p>The organisers changed the team size: now from {{.min}} to {{.max}} members. Your team cannot take part yet. Change the line-up before the event starts.</p><p>Team «{{.team_name}}»: {{.team_members}} members, needs {{.min}} to {{.max}}</p>", "{{.team_url}}"},
	{"participant.fair_play.decision", "A message from the jury", "{{.message}}", "{{.event_url}}"},
	{"participant.fair_play.answer", "The answer to your report", "{{.message}}", "{{.event_url}}"},
	{"participant.requirement.reminder", "Please fill in the form", "The form “{{.form_title}}” is waiting for your answer.", "{{.event_url}}"},
	{"participant.requirement.deadline_near", "The deadline is near", "The form “{{.form_title}}” must be answered by {{.deadline_at}}.", "{{.event_url}}"},
	{"participant.requirement.overdue", "The deadline has passed", "The deadline of the form “{{.form_title}}” ({{.deadline_at}}) has passed and there is no answer yet.", "{{.event_url}}"},
	{"exercise.elevation.requested", "More resources requested", "{{.requester_name}} asks to give devices of the exercise «{{.exercise_name}}» more than the platform frame: {{.devices}}.", "{{.admin_url}}laboratory/requests/detail/?id={{.elevation_id}}"},
	{"exercise.elevation.approved", "More resources approved", "Devices of the exercise «{{.exercise_name}}» may use more resources: {{.devices}}.", ""},
	{"exercise.elevation.rejected", "Resource request declined", "The request for more resources for the exercise «{{.exercise_name}}» was declined.", ""},
}
