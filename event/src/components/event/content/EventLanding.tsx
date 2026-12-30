import {getPublicEventInfo} from "@/api/publicEventInfo";
import {getCommonPage} from "@/api/commonPage";
import {getLandingContent} from "@/api/eventContent";
import {LiveContentBlocks} from "@/components/event/content/LiveContentBlocks";
import {PrivateLanding} from "@/components/event/content/PrivateLanding";
import {NoMainPage} from "@/components/event/content/NoMainPage";
import {LandingJoin} from "@/components/event/content/LandingJoin";
import {ParticipantToTasks} from "@/components/event/content/ParticipantToTasks";

export async function EventLanding() {
    const event = await getPublicEventInfo();
    if (!event) return <PrivateLanding />;
    const content = await getLandingContent();
    // A published page with nothing on it is the same to a visitor as no page.
    if (!content?.Landing.blocks.length) return <NoMainPage event={event} />;

    const bundle = (await getCommonPage())!;
    // This server-only request snapshot becomes the client's deterministic initial clock.
    // eslint-disable-next-line react-hooks/purity
    const initialNow = Date.now();
    // A page its organizers built without a join button would leave nobody a way in: it gets one at the end.
    const joins = content.Landing.blocks.some(block => "action" in block && [block.action, block.secondaryAction].some(action => action?.kind === "join_event"));
    return <ParticipantToTasks eventID={event.EventID}><div className="event-landing ib-blocks">
        <LiveContentBlocks initialNow={initialNow} nextChangeAt={bundle.NextChangeAt} imageDimensions={bundle.Images} revision={bundle.Revision} eventID={event.EventID} document={content.Landing} initialVariables={content.Variables} title={event.Name} coverImage={event.PreviewPicture} />
        {!joins && <LandingJoin event={event} />}
    </div></ParticipantToTasks>;
}
