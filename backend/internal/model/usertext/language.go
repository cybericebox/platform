package usertext

import "context"

// The languages of the sites; Ukrainian when the person has chosen nothing.
const (
	LanguageUK = "uk"
	LanguageEN = "en"
)

type languageKey struct{}

// WithLanguage keeps the language of the person who acts in ctx; anything but English is Ukrainian.
func WithLanguage(ctx context.Context, language string) context.Context {
	if language != LanguageEN {
		language = LanguageUK
	}
	return context.WithValue(ctx, languageKey{}, language)
}

// Language is the language kept in ctx, Ukrainian without one.
func Language(ctx context.Context) string {
	if language, ok := ctx.Value(languageKey{}).(string); ok {
		return language
	}
	return LanguageUK
}
