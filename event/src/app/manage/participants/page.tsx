import {PeopleGate} from "@/components/event/manage/people/PeopleGate";
import {PeopleManager} from "@/components/event/manage/people/PeopleManager";

export default function PeoplePage() {
    return <PeopleGate need="event.participants.list"><PeopleManager /></PeopleGate>;
}
