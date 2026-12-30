package inappdefaults

// The registry credential check: a platform token of the image registry stopped working,
// or works again. One pair of types per credential class (a template cannot branch). Created at daemon start
// (see startupdefaults.Seed), like the resource calendar flow.
func init() {
	for _, typ := range []string{
		"registry.push_token.broken", "registry.push_token.restored",
		"registry.pull_token.broken", "registry.pull_token.restored",
	} {
		StartupSeeded[typ] = true
	}
	uk = append(uk,
		Template{"registry.push_token.broken", "Токен запису до реєстру не працює", "Реєстр образів платформи ({{.label}}) відхилив токен запису: його відкликано, він прострочений або неправильний. Оновіть токен у налаштуваннях «Панелі платформи».", ""},
		Template{"registry.push_token.restored", "Токен запису знову працює", "Реєстр образів платформи ({{.label}}) знову приймає токен запису.", ""},
		Template{"registry.pull_token.broken", "Токен читання реєстру не працює", "Реєстр образів платформи ({{.label}}) відхилив токен читання: його відкликано, він прострочений або неправильний. Оновіть токен у налаштуваннях «Панелі платформи».", ""},
		Template{"registry.pull_token.restored", "Токен читання знову працює", "Реєстр образів платформи ({{.label}}) знову приймає токен читання.", ""},
	)
	en = append(en,
		Template{"registry.push_token.broken", "Registry push token is not working", "The platform image registry ({{.label}}) refused the push token: it was revoked, expired or is wrong. Update the token in the platform panel settings.", ""},
		Template{"registry.push_token.restored", "Registry push token works again", "The platform image registry ({{.label}}) accepts the push token again.", ""},
		Template{"registry.pull_token.broken", "Registry pull token is not working", "The platform image registry ({{.label}}) refused the pull token: it was revoked, expired or is wrong. Update the token in the platform panel settings.", ""},
		Template{"registry.pull_token.restored", "Registry pull token works again", "The platform image registry ({{.label}}) accepts the pull token again.", ""},
	)
}
