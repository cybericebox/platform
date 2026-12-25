import type {EventBoardChallenge, EventExerciseAttachment} from "@/api/manageChallenges";
import type {SnapshotPlaceholder} from "@/api/participantChallenges";
import {placeholderChips} from "@/components/event/challenges/placeholderLabel";
import {richTextPlainText} from "@/components/event/content/richTextState";

export type BoardSet = {attachment: EventExerciseAttachment; challenges: EventBoardChallenge[]};
// The first non-empty line of a task description as plain text.
// Inline placeholders read as «[label]» chips instead of their raw keys.
export function descriptionFirstLine(description: unknown, placeholders: SnapshotPlaceholder[] = []): string {
    const text = typeof description === "string" ? description : richTextPlainText(description, placeholderChips(placeholders));
    return text.split("\n").map(line => line.trim()).find(Boolean) ?? "";
}
