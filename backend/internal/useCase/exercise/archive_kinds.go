package exercise

import (
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

func exportChoices(a exerciseModel.AnswerCheck, out *archiveAnswerV2) {
	out.Accept, out.Pattern = a.Accept, a.Pattern
	for _, o := range a.Options {
		out.Options = append(out.Options, archiveOptionV2{ID: optionalID(o.ID), Text: o.Text, Correct: o.Correct})
	}
	for _, p := range a.Pairs {
		out.Pairs = append(out.Pairs, archivePairV2{LeftID: optionalID(p.LeftID), Left: p.Left, RightID: optionalID(p.RightID), Right: p.Right})
	}
	for _, d := range a.Distractors {
		out.Distractors = append(out.Distractors, archiveItemV2{ID: optionalID(d.ID), Text: d.Text})
	}
}

// linkedAnswer is the part of an answer a linked variant writes: its own values and lists (nil: it has none). Inherited
// lists are the base's and are not repeated.
func linkedAnswer(a exerciseModel.AnswerCheck) *archiveAnswerV2 {
	out := &archiveAnswerV2{Values: a.Values}
	if !a.Inherited {
		exportChoices(a, out)
	}
	if len(out.Values) == 0 && len(out.Accept) == 0 && out.Pattern == "" && len(out.Options) == 0 && len(out.Pairs) == 0 && len(out.Distractors) == 0 {
		return nil
	}
	return out
}
