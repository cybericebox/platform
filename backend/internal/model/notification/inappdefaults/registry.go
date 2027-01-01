package inappdefaults

// The registry credential check: a platform key of the image registry stopped working,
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
		Template{"registry.push_token.broken", "Ключ запису до реєстру не працює", "Реєстр образів платформи ({{.label}}) не приймає ключ запису: його відкликано, він прострочений або неправильний. Ключ задають під час встановлення платформи.", ""},
		Template{"registry.push_token.restored", "Ключ запису знову працює", "Реєстр образів платформи ({{.label}}) знову приймає ключ запису.", ""},
		Template{"registry.pull_token.broken", "Ключ читання реєстру не працює", "Реєстр образів платформи ({{.label}}) не приймає ключ читання: його відкликано, він прострочений або неправильний. Ключ задають під час встановлення платформи.", ""},
		Template{"registry.pull_token.restored", "Ключ читання знову працює", "Реєстр образів платформи ({{.label}}) знову приймає ключ читання.", ""},
	)
	en = append(en,
		Template{"registry.push_token.broken", "Registry write key is not working", "The platform image registry ({{.label}}) does not accept the write key: it was revoked, expired or is wrong. The key is set when the platform is installed.", ""},
		Template{"registry.push_token.restored", "Registry write key works again", "The platform image registry ({{.label}}) accepts the write key again.", ""},
		Template{"registry.pull_token.broken", "Registry read key is not working", "The platform image registry ({{.label}}) does not accept the read key: it was revoked, expired or is wrong. The key is set when the platform is installed.", ""},
		Template{"registry.pull_token.restored", "Registry read key works again", "The platform image registry ({{.label}}) accepts the read key again.", ""},
	)
}
