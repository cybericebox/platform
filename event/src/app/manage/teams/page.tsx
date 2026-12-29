import {PeopleGate} from "@/components/event/manage/people/PeopleGate";
import {PeopleManager} from "@/components/event/manage/people/PeopleManager";

export default function TeamsPage() {
    return <PeopleGate need="event.teams.read"><PeopleManager view="teams" /></PeopleGate>;
}
