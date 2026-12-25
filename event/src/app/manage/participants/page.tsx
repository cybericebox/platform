import {redirect} from "next/navigation";

// The page of participants moved into the page of people; a link to one person keeps pointing at that person.
export default async function ParticipantsPage({searchParams}: {searchParams: Promise<{participant?: string}>}) {
    const {participant} = await searchParams;
    redirect(participant ? `/manage/people?person=${encodeURIComponent(participant)}` : "/manage/people");
}
