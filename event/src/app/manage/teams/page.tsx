import {redirect} from "next/navigation";

// The page of teams moved into the page of people.
export default function TeamsPage() {
    redirect("/manage/people?view=teams");
}
