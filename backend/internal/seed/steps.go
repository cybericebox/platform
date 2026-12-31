package seed

import (
	"context"
	"fmt"
	"io"

	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

// stepsModule is the module to look at the steps with: a theory step, a step of questions with theory between them and a
// step of one question. It is not part of the event catalog.
func stepsModule() exerciseSpec {
	const easy = exerciseModel.DifficultyEasy
	return exerciseSpec{
		Key: "stages", Name: NamePrefix + "Stages", Tags: []string{MarkerTag, "web"},
		Description: "Steps with several questions: theory and answers on one screen.",
		Variants: []variantSpec{{Tasks: []taskSpec{
			{Key: "log", Name: "How to read a web server log", Theory: true, Text: []string{
				"Every line of the log is one request: address, time, method, path and response code.",
				"Codes 2xx mean success, 4xx an error of the request, 5xx an error of the server."}},
			{Key: "check", Name: "Check yourself", Theory: true, Text: []string{
				"Three questions about what you have just read. The step counts when every answer is right."}},
			{Key: "denied", Name: "The code of a refusal", Difficulty: easy, WithPrevious: true, Answer: "one",
				Options: []string{"200", "403", "500"}, Right: []int{1},
				Text: []string{"Which response code means the server did not let you in?"}},
			{Key: "guessing", Name: "Password guessing", Difficulty: easy, WithPrevious: true, Answer: "many",
				Options: []string{"Many refusals in a row from one address", "Sign-in requests every second", "One request for a page that does not exist"}, Right: []int{0, 1},
				Text: []string{"Which of these looks like password guessing?"}},
			{Key: "example", Name: "An example from the log", Theory: true, WithPrevious: true, Text: []string{
				"Example: 203.0.113.7 — POST /login 401, forty times in a minute."}},
			{Key: "source", Name: "The source of the requests", Difficulty: easy, WithPrevious: true, Answer: "text", Flag: "203.0.113.7",
				Text: []string{"From which address did the requests in the example come?"}},
			{Key: "hidden", Name: "A hidden page", Difficulty: exerciseModel.DifficultyMedium, Flag: "ICE{seed_hidden_page}",
				Text: []string{"Find the page that nothing links to and enter the flag: ICE{seed_hidden_page}."}},
		}}},
	}
}

// SeedSteps adds only the module of steps to a seeded database, by the seeded organizer; a re-run adds nothing twice.
func (s *Seeder) SeedSteps(ctx context.Context, out io.Writer) error {
	if out != nil {
		s.out = out
	}
	admin, err := s.users.GetByEmail(ctx, organizerEmail(1))
	if err != nil {
		return fmt.Errorf("the seeded organizer is not there (run the seed first): %w", err)
	}
	spec := stepsModule()
	_, action, err := s.ensureExercise(ctx, spec, admin.ID)
	if err != nil {
		return err
	}
	s.logf("module %q: %s", spec.Name, action)
	return nil
}
