import type {ContentBlock} from "@/api/participantChallenges";

type Embed = Extract<ContentBlock, {type: "embed"}>;

// The frame address is built here from the provider and the id, never taken from the data. Both hosts are in the CSP.
const providers = {
    youtube: {name: "YouTube", id: /^[A-Za-z0-9_-]{11}$/, src: (id: string) => `https://www.youtube-nocookie.com/embed/${id}`},
    vimeo: {name: "Vimeo", id: /^[0-9]{6,12}$/, src: (id: string) => `https://player.vimeo.com/video/${id}?dnt=1`},
} as const;

export const embedProvider = (block: Embed) => providers[block.provider].name;
export const embedSrc = (block: Embed): string | null => providers[block.provider].id.test(block.video_id) ? providers[block.provider].src(block.video_id) : null;
