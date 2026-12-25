// When a theory task counts as read: every block was seen. A text, picture, file or provider video is seen when its
// lower edge came into view; an uploaded film when 80 % of its length was played.
export const VIDEO_SEEN_SHARE = 0.8;

// The share of a film that was really played: the played ranges, so a jump to the end counts for nothing.
export function playedShare(played: {length: number; start: (index: number) => number; end: (index: number) => number}, duration: number): number {
    if (!Number.isFinite(duration) || duration <= 0) return 0;
    let seconds = 0;
    for (let index = 0; index < played.length; index++) seconds += played.end(index) - played.start(index);
    return Math.min(1, seconds / duration);
}
