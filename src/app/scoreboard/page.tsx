import type {Metadata} from "next";
import {getPublicEventInfo} from "@/api/publicEventInfo";
import {ResultsScreenPage} from "@/components/event/results/ResultsScreenPage";
import {t} from "@/i18n/t";

export async function generateMetadata(): Promise<Metadata> {
    const event = await getPublicEventInfo();
    return event ? {title: `${t("nav.results")} · ${event.Name}`} : {robots: {index: false, follow: false}};
}

export default function Page() {
    return <ResultsScreenPage />;
}
