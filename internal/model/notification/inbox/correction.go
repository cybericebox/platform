package inboxModel

import "github.com/gofrs/uuid"

// TypeQuestionCorrected tells a team that the organizers corrected a question: the places and the points may have moved.
// The message names the question and nothing of its answer.
const TypeQuestionCorrected = "participant.question.corrected"

func init() {
	categoryRules[TypeQuestionCorrected] = map[RecipientRole]Category{"": CategoryActivity}
}

// QuestionCorrectionRef ties the copies of the message of one correction together (it is sent once).
func QuestionCorrectionRef(correctionID uuid.UUID) string {
	return "question_correction:" + correctionID.String()
}
