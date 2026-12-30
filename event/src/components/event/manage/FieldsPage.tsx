"use client";

import {useT} from "@/i18n/useT";
import {ExtraFieldsEditor} from "./ExtraFieldsEditor";
import type {FieldsScope} from "./FormBlockCard";
import {useManager} from "./ManagerShell";
import {PageName} from "./PageLine";
import {PeopleGate} from "./people/PeopleGate";

// The tab of extra fields of «Команди й учасники»: what a team or a person is asked.
export function FieldsPage({scope}: {scope: FieldsScope}) {
    const t = useT()
    const {event} = useManager();
    return <PeopleGate need="event.forms.read">
        <div className="event-manage-settings">
            <PageName>{t(event.Participation === 1 ? "manage.nav.teamsAndPeople" : "manage.nav.people")}</PageName>
            <ExtraFieldsEditor key={scope} scope={scope} />
        </div>
    </PeopleGate>;
}
