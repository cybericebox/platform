package exerciseModel

import (
	"net/http"

	"github.com/cybericebox/platform/backend/internal/model"
	"github.com/cybericebox/platform/backend/pkg/err"
)

// Errors of the exercise document cib-exercise/1.0 (the check of a task, the keys and requirements of tasks, the
// runtime keys of a device and the variables). Each names the place in the public context: task (a name), device (a
// name), key, field (a document path under that task or device) or reference.
var (
	// ErrTaskKeyInvalid: a task key is not a slug (a-z, 0-9, _; starts with a letter; up to 32) or repeats in a variant.
	ErrTaskKeyInvalid = err.ErrInvalidData.WithObjectCode(model.ExerciseDocumentObjectCode).
				WithMessage("A task key must be 1-32 characters: lowercase a-z, 0-9 and '_', starting with a letter, and unique in the variant").
				WithDetailCode(1)
	// ErrTaskRequiresInvalid: requires names an unknown task, the task itself, a task twice, or makes a cycle.
	ErrTaskRequiresInvalid = err.ErrInvalidData.WithObjectCode(model.ExerciseDocumentObjectCode).
				WithMessage("A task may wait only for other tasks of its variant, without repeats and cycles").
				WithDetailCode(2)
	// ErrTaskCheckInvalid: a task has neither an answer nor a state, both, or another kind than its twin in
	// another variant.
	ErrTaskCheckInvalid = err.ErrInvalidData.WithObjectCode(model.ExerciseDocumentObjectCode).
				WithMessage("A task needs exactly one check, an answer or a state, of the same kind in every variant").
				WithDetailCode(3)
	// ErrAnswerInvalid: a key of check.answer is wrong; field names it.
	ErrAnswerInvalid = err.ErrInvalidData.WithObjectCode(model.ExerciseDocumentObjectCode).
				WithMessage("The answer of the task is invalid").
				WithDetailCode(4)
	// ErrStateInvalid: a key of check.state is wrong, or a condition names a device that is not a node of the
	// variant; field names it.
	ErrStateInvalid = err.ErrInvalidData.WithObjectCode(model.ExerciseDocumentObjectCode).
			WithMessage("The state check of the task is invalid").
			WithDetailCode(5)
	// ErrDeviceRuntimeInvalid: command, args, system, hardware, terminal or bootstrap of a device is invalid; field
	// names the key.
	ErrDeviceRuntimeInvalid = err.ErrInvalidData.WithObjectCode(model.ExerciseDocumentObjectCode).
				WithMessage("A runtime setting of the device is invalid").
				WithDetailCode(6)
	// ErrVariableInvalid: a variable of the infrastructure is invalid; field names it.
	ErrVariableInvalid = err.ErrInvalidData.WithObjectCode(model.ExerciseDocumentObjectCode).
				WithMessage("A variable of the infrastructure is invalid").
				WithDetailCode(7)
	// ErrSubstitutionUnresolved: a {{task.<key>}} or {{var.<name>}} is malformed or names nothing; field is the text
	// that holds it and reference the substitution.
	ErrSubstitutionUnresolved = err.ErrInvalidData.WithObjectCode(model.ExerciseDocumentObjectCode).
					WithMessage("A substitution names a task or a variable that does not exist").
					WithDetailCode(8)
	// ErrRuntimeNotSupported: the lab would start without something the document asks for (files, script, command,
	// terminal, a state check); features lists it.
	ErrRuntimeNotSupported = err.ErrConflict.WithObjectCode(model.ExerciseDocumentObjectCode).
				WithMessage("The laboratory cannot apply everything this exercise asks for yet").
				WithDetailCode(9)
	// ErrRuntimeDeviceUnresolved: a resolved bootstrap names a device the topology does not have.
	ErrRuntimeDeviceUnresolved = err.ErrInvalidData.WithObjectCode(model.ExerciseDocumentObjectCode).
					WithMessage("The device of a resolved bootstrap is not in the topology").
					WithDetailCode(10)
	// ErrVPNOptionInvalid: reverse_connections is set on a device that is not a VPN gateway; device and field name it.
	ErrVPNOptionInvalid = err.ErrInvalidData.WithObjectCode(model.ExerciseDocumentObjectCode).
				WithMessage("Reverse connections can only be set on a VPN gateway").
				WithDetailCode(20)
	// ErrGatewayLimit: the variant has more gateways (VPN and Internet together) than a lab may have; device is the first one
	// over the limit, limit the most allowed (the capabilities response gives it as MaxLabGateways).
	ErrGatewayLimit = err.ErrInvalidData.WithObjectCode(model.ExerciseDocumentObjectCode).
			WithMessage("The lab has more gateways than allowed").
			WithDetailCode(22)
	// ErrGatewayOneNetwork: two gateways are connected to the same network; device and other_device name them.
	ErrGatewayOneNetwork = err.ErrInvalidData.WithObjectCode(model.ExerciseDocumentObjectCode).
				WithMessage("A network can have only one gateway").
				WithDetailCode(23)
	// ErrGatewayDeviceInvalid: a gateway carries something only a node has (an image, interfaces, access, a bootstrap...).
	ErrGatewayDeviceInvalid = err.ErrInvalidData.WithObjectCode(model.ExerciseDocumentObjectCode).
				WithMessage("A gateway has only its own settings: DHCP, DNS and reverse connections").
				WithDetailCode(24)
	// ErrStartOrderInvalid: "start this device after others" cannot hold; device names it and reason says why: not_node (a
	// switch, hub or gateway waits or is waited for), too_many (over MaxStartAfter), self, unknown, repeated or cycle.
	ErrStartOrderInvalid = err.ErrInvalidData.WithObjectCode(model.ExerciseDocumentObjectCode).
				WithMessage("The start order of a device is invalid: only nodes, at most 8, never itself and never in a circle").
				WithDetailCode(47)
	// ErrServiceUserUnknown: a device is started through the launcher (a bootstrap list, a command or arguments) and the
	// platform does not know which user its image declares: an image by reference to an external registry, or a platform
	// image uploaded before its configuration was kept. device and variant name the place, field is "image".
	ErrServiceUserUnknown = err.ErrInvalidData.WithObjectCode(model.ExerciseDocumentObjectCode).
				WithMessage("The user of the image is not known: upload the image to the platform (a device started with a bootstrap or a command needs it)").
				WithDetailCode(21)
	// ErrServiceCommandUnknown: a device needs the laboratory told what to run after its bootstrap (or has a command of
	// its own) but neither the author's command nor the image configuration gives one; device names it.
	ErrServiceCommandUnknown = err.ErrConflict.WithObjectCode(model.ExerciseDocumentObjectCode).
					WithMessage("The command to start after the bootstrap of a device is unknown: set the command of the device").
					WithDetailCode(11)
	// ErrSignInInvalid: a sign-in entry of a device; device, field and reason name it.
	ErrSignInInvalid = err.ErrInvalidData.WithObjectCode(model.ExerciseDocumentObjectCode).
				WithMessage("A sign-in entry of a device is not filled in correctly").
				WithDetailCode(27)
	// ErrLabOptionUnavailable: the target laboratory lacks an option the task needs (checks, terminal, a bootstrap limit);
	// options names it and limit the value when it is a limit.
	ErrLabOptionUnavailable = err.ErrConflict.WithObjectCode(model.ExerciseDocumentObjectCode).
				WithMessage("The laboratory does not offer an option this exercise needs").
				WithDetailCode(12)
	// ErrStateTaskNotForEvent: a task with check.state belongs to the Academy and cannot be part of an event.
	ErrStateTaskNotForEvent = err.ErrInvalidData.WithObjectCode(model.ExerciseDocumentObjectCode).
				WithMessage("A task checked by the state of the lab cannot be used in an event").
				WithDetailCode(13)
	// ErrTaskKindInvalid: the kind of a task is unknown, differs between variants, or the task carries what its kind does
	// not take; field names it.
	ErrTaskKindInvalid = err.ErrInvalidData.WithObjectCode(model.ExerciseDocumentObjectCode).
				WithMessage("The task carries something its kind does not take").
				WithDetailCode(41)
	// ErrTheoryContentInvalid: a block of a theory task is wrong or the content is empty at publish; field names it.
	ErrTheoryContentInvalid = err.ErrInvalidData.WithObjectCode(model.ExerciseDocumentObjectCode).
				WithMessage("The content of the theory task is invalid").
				WithDetailCode(42)
	// ErrTheoryMediaTooLarge: a picture of a theory task is over 5 MB or a film over 50 MB; field and limit (bytes) say which.
	ErrTheoryMediaTooLarge = err.ErrInvalidData.WithObjectCode(model.ExerciseDocumentObjectCode).
				WithMessage("A picture of the theory is over 5 MB or a video over 50 MB (show a longer video as an embed)").
				WithDetailCode(44)
	// ErrTheoryMediaType: a picture of a theory task is not PNG, JPEG or WebP, or a film is not MP4 or WebM; field says which.
	ErrTheoryMediaType = err.ErrInvalidData.WithObjectCode(model.ExerciseDocumentObjectCode).
				WithMessage("A picture of the theory must be PNG, JPEG or WebP, a video MP4 or WebM").
				WithDetailCode(45)
	// ErrTaskLocked: the task waits for other tasks (requires) that are not done; waits_for names them.
	ErrTaskLocked = err.ErrConflict.WithObjectCode(model.ExerciseDocumentObjectCode).
			WithMessage("This task opens after the tasks it waits for are done").
			WithDetailCode(14)
	// ErrChecksRunNotAllowed: the task does not allow a manual run of its checks (or has no checks).
	ErrChecksRunNotAllowed = err.ErrConflict.WithObjectCode(model.ExerciseDocumentObjectCode).
				WithMessage("This task does not allow a manual check").
				WithDetailCode(15)
	// ErrChecksRunTooOften: the manual run was asked for too often (HTTP 429, Retry-After).
	ErrChecksRunTooOften = err.ErrConflict.WithObjectCode(model.ExerciseDocumentObjectCode).
				WithMessage("The check was asked for too often, try again later").
				WithDetailCode(16).
				WithHTTPCode(http.StatusTooManyRequests)
	// ErrSubstitutionNotAllowed: a {{task.<key>}} or {{var.<name>}} is in the description or a hint, which the participant reads;
	// task names the task and field the place (description, hints[N].text).
	ErrSubstitutionNotAllowed = err.ErrInvalidData.WithObjectCode(model.ExerciseDocumentObjectCode).
					WithMessage("A description or a hint cannot hold a task or variable substitution").
					WithDetailCode(19)
	// ErrBootstrapTooLarge: a bootstrap file is over 256 KiB, or the script and files of a device are over 512 KiB in
	// all; device, field, file (the file's path in the device) and limit (bytes) say where and how much.
	// ErrTestDeployNoConsole: the lab cannot give a console link (it does not have the device, or it cannot say its base domain).
	ErrTestDeployNoConsole = err.ErrObjectNotFound.WithObjectCode(model.ExerciseDocumentObjectCode).
				WithMessage("The console of the device is not available").
				WithDetailCode(18)
	// ErrOpponentInvalid: an opponent of a variant is wrong; field is its path under the variant with 1-based
	// positions (opponents[2].operates[1]) and reason says what is wrong: too_many, role, band, goal_empty,
	// goal_unknown, goal_repeated, start_unknown, operates_required, operates_forbidden, operates_unknown, foothold_required, foothold_forbidden, foothold_unknown,
	// operates_repeated, brief_too_long, forbidden_field (the image, toolset, key or budget are the platform's), or one of the
	// seat: seat_unknown, seat_no_serial, seat_forbidden, seat_repeated, seat_operated, seat_on_foothold, seat_no_network,
	// seat_referenced, seat_console_end.
	ErrOpponentInvalid = err.ErrInvalidData.WithObjectCode(model.ExerciseDocumentObjectCode).
				WithMessage("An opponent of the variant is invalid").
				WithDetailCode(25)
	// ErrSecretValueMissing: a secret variable has no value yet (a task made automatically declares its secrets and the author
	// enters them), and the version cannot be published until it has. secrets lists each one: variant (1-based), device, key.
	ErrSecretValueMissing = err.ErrInvalidData.WithObjectCode(model.ExerciseDocumentObjectCode).
				WithMessage("Secret variables have no value yet: enter them before publishing").
				WithDetailCode(26)
	// ErrNarrativeInvalid: the story of a version is not a rich-text document of the allowed size, or
	// holds a substitution, or the cover is not a stored raster picture; field names the part (story, cover).
	ErrNarrativeInvalid = err.ErrInvalidData.WithObjectCode(model.ExerciseDocumentObjectCode).
				WithMessage("The story or the cover of the exercise is invalid").
				WithDetailCode(40)
	// ErrRichTextInvalid: a description, a hint, a text block of the theory or a story is not a document of the editor
	// ({"root":{"type":"root","children":[...]}}); field names it.
	ErrRichTextInvalid = err.ErrInvalidData.WithObjectCode(model.ExerciseDocumentObjectCode).
				WithMessage("The text is not a document of the editor").
				WithDetailCode(46)
	// ErrTaskStageInvalid: the steps of a variant cannot be so: the first item joins nothing, a task waits for one of its
	// own step, or the variants group their tasks differently; field names it (with_previous, requires).
	ErrTaskStageInvalid = err.ErrInvalidData.WithObjectCode(model.ExerciseDocumentObjectCode).
				WithMessage("The tasks cannot be joined into steps like this").
				WithDetailCode(28)
	ErrBootstrapTooLarge = err.ErrInvalidData.WithObjectCode(model.ExerciseDocumentObjectCode).
				WithMessage("A bootstrap file is over 256 KiB, or the script and files of a device are over 512 KiB").
				WithDetailCode(17)
)
