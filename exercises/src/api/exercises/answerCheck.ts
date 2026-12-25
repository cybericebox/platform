import { apiPost } from "@/api/client"

export type AnswerCheckInput = { Accept: string[]; Pattern: string; IgnoreCase: boolean; Trim: boolean; Value: string }

/** Tries one typed answer against spellings and an expression that are not saved yet, the way an answer is judged. */
export function checkAnswer(input: AnswerCheckInput): Promise<{ Match: boolean }> {
  return apiPost<{ Match: boolean }>("/api/exercises/answer-check", input)
}
