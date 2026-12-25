import type {EventExerciseAttachment} from "@/api/manageChallenges";

// The big tasks of the event as the participant list orders them: by their place, then by when they were added.
export function bigTaskOrder(attachments: EventExerciseAttachment[]): EventExerciseAttachment[] {
    return attachments.filter(item => item.Status === 0 && !item.DetachedAt && !item.SupersededAt)
        .sort((a, b) => (a.SortOrder ?? 0) - (b.SortOrder ?? 0) || a.CreatedAt.localeCompare(b.CreatedAt) || a.ID.localeCompare(b.ID));
}
