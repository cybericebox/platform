import type {Metadata} from "next";
import {getPublicEventInfo} from "@/api/publicEventInfo";
import {getCommonPage} from "@/api/commonPage";
import {getEventPageContent} from "@/api/eventContent";
import {LiveContentBlocks} from "@/components/event/content/LiveContentBlocks";
import {ClientContentPage} from "@/components/event/content/ClientContentPage";
import {PageColumn} from "@/components/event/content/PageColumn";
import {PageConfirmGate} from "@/components/event/BlockingPageConfirm";
import {BRAND} from "@/i18n/brand";

export async function generateMetadata({params}: {params: Promise<{slug: string}>}): Promise<Metadata> {
    const {slug} = await params;
    const event = await getPublicEventInfo();
    if (!event) return {robots: {index: false, follow: false}};
    const content = await getEventPageContent(slug);
    return content ? {title: `${content.Page.Title} · ${event.Name}`, description: `${content.Page.Title} · ${event.Name} · ${BRAND}`} : {robots: {index: false, follow: false}};
}

export default async function ContentPage({params}: {params: Promise<{slug: string}>}) {
    const {slug} = await params;
    const event = await getPublicEventInfo();
    if (!event) return <ClientContentPage slug={slug} />;
    const content = await getEventPageContent(slug);
    if (!content) return <ClientContentPage slug={slug} publicEventID={event.EventID} />;
    const bundle = (await getCommonPage(slug))!;
    // This server-only request snapshot becomes the client's deterministic initial clock.
    // eslint-disable-next-line react-hooks/purity
    const initialNow = Date.now();
    return <PageColumn title={content.Page.Title} document={content.Page.Document} foot={<PageConfirmGate eventID={event.EventID} slug={slug} />}><LiveContentBlocks initialNow={initialNow} nextChangeAt={bundle.NextChangeAt} imageDimensions={bundle.Images} revision={bundle.Revision} eventID={event.EventID} document={content.Page.Document} initialVariables={content.Variables} title={content.Page.Title} coverImage={event.PreviewPicture} page={slug} /></PageColumn>;
}
