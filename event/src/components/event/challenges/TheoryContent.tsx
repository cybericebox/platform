"use client";

import { useT } from "@/i18n/useT"
import {useCallback, useEffect, useRef, useState, type ReactNode} from "react";
import {Play} from "lucide-react";
import type {ContentBlock} from "@/api/participantChallenges";
import {EventRichTextView} from "@/components/event/content/EventRichTextView";
import {cfg} from "@/utils/settings";
import {AttachmentDownload} from "./AttachmentDownload";
import {embedProvider, embedSrc} from "./embed";
import {playedShare, VIDEO_SEEN_SHARE} from "./theoryRead";

// The blocks of a theory task in order. `onSeen` is called once, when all of them were seen: a text, picture or file
// when its lower edge came into view, an uploaded film when 80 % of it was played, a provider's video when the person
// opened it (nothing is measured at the provider). What cannot be played counts by its lower edge.
export function TheoryContent({blocks, mediaUrl, fileUrl, sizes, onSeen}: {
    blocks: ContentBlock[];
    // The size of each downloadable file, by file id.
    sizes?: ReadonlyMap<string, number>;
    mediaUrl: (fileID: string) => string;
    fileUrl: (fileID: string) => string;
    onSeen?: () => void;
}) {
    const t = useT()
    const [seen, setSeen] = useState<ReadonlySet<number>>(new Set());
    const see = useCallback((index: number) => setSeen(current => current.has(index) ? current : new Set(current).add(index)), []);
    // Until every picture has its height the blocks under it stand higher than they will: nothing is watched before.
    const [settled, setSettled] = useState<ReadonlySet<number>>(new Set());
    const settle = (index: number) => setSettled(current => new Set(current).add(index));
    const ready = blocks.every((block, index) => block.type !== "image" || settled.has(index));
    const [broken, setBroken] = useState<ReadonlySet<number>>(new Set());
    const byScroll = (block: ContentBlock, index: number) => block.type === "video" ? broken.has(index)
        : block.type === "embed" ? !embedSrc(block) : true;
    const told = useRef(false);
    useEffect(() => {
        if (told.current || !onSeen || !blocks.length || seen.size < blocks.length) return;
        told.current = true;
        onSeen();
    }, [seen, blocks.length, onSeen]);

    return <div className="event-theory">{blocks.map((block, index) => <div key={index} className="event-theory__block">
        {block.type === "text" && <div className="ib-cmodal__desc"><EventRichTextView value={block.doc} /></div>}
        {/* The picture is served by the API to this participant only: the image optimizer cannot read it. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {block.type === "image" && <Captioned caption={block.caption}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="event-theory__image" src={mediaUrl(block.file_id)} alt={block.alt} onLoad={() => settle(index)} onError={() => settle(index)} />
        </Captioned>}
        {block.type === "video" && broken.has(index) && <p className="ib-cmodal__hint">{t("challenges.theory.videoUnavailable")}</p>}
        {block.type === "video" && !broken.has(index) && <Captioned caption={block.caption} title={block.title}>
            {/* The subtitles come from the API's address: the film is then asked for with the session, across origins. */}
            <video className="event-theory__video" controls preload="metadata" src={mediaUrl(block.file_id)} aria-label={block.title || t("challenges.theory.video")}
                crossOrigin={block.subtitles ? "use-credentials" : undefined} poster={block.poster && mediaUrl(block.poster.file_id)}
                onTimeUpdate={event => {if (playedShare(event.currentTarget.played, event.currentTarget.duration) >= VIDEO_SEEN_SHARE) see(index);}}
                onError={() => setBroken(current => new Set(current).add(index))}>
                {block.subtitles && <track kind="captions" srcLang="uk" label={t("challenges.theory.subtitles")} src={mediaUrl(block.subtitles.file_id)} />}
            </video>
        </Captioned>}
        {block.type === "embed" && <Captioned caption={block.caption}><Embed block={block} poster={block.poster && mediaUrl(block.poster.file_id)} onOpen={() => see(index)} /></Captioned>}
        {block.type === "file" && <ul className="ib-cmodal__files"><li><AttachmentDownload url={fileUrl(block.file_id)} name={block.name || t("challenges.theory.file")} size={sizes?.get(block.file_id)} /></li></ul>}
        {ready && byScroll(block, index) && <SeenMark onSeen={() => see(index)} />}
    </div>)}</div>;
}

// A picture or a film with what is written under it; without a word under it the figure is not drawn.
function Captioned({caption, title, children}: {caption?: string; title?: string; children: ReactNode}) {
    if (!caption && !title) return children;
    return <figure className="event-theory__figure">
        {children}
        <figcaption>
            {title && <span className="event-theory__title">{title}</span>}
            {caption && <span className="event-theory__caption">{caption}</span>}
        </figcaption>
    </figure>;
}

// Stands at the lower edge of a block; its coming into view says the block was read.
function SeenMark({onSeen}: {onSeen: () => void}) {
    const ref = useRef<HTMLSpanElement>(null);
    const call = useRef(onSeen);
    useEffect(() => {call.current = onSeen;});
    useEffect(() => {
        const node = ref.current;
        if (!node || typeof IntersectionObserver === "undefined") return;
        const observer = new IntersectionObserver(entries => {
            if (entries.some(entry => entry.isIntersecting)) {call.current(); observer.disconnect();}
        });
        observer.observe(node);
        return () => observer.disconnect();
    }, []);
    return <span ref={ref} className="event-theory__mark" aria-hidden="true" />;
}

// A video of a provider: nothing is asked from the provider until the person asks for the video.
function Embed({block, poster, onOpen}: {block: Extract<ContentBlock, {type: "embed"}>; poster?: string; onOpen: () => void}) {
    const t = useT()
    const [loaded, setLoaded] = useState(false);
    const src = embedSrc(block);
    const provider = embedProvider(block);
    const title = block.title || t("challenges.theory.video");
    // Read in the browser: a task opens in a dialog that exists only there (no value: no link).
    const policy = cfg("privacy-url");
    if (!src) return <p className="ib-cmodal__hint">{t("challenges.theory.videoUnavailable")}</p>;
    // The popups are the player's «watch at the provider» link; a sandboxed tab would be refused there, so it leaves the sandbox.
    if (loaded) return <>
        <iframe className="event-theory__frame" src={src} title={title} allow="fullscreen; picture-in-picture" allowFullScreen
            sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox" referrerPolicy="strict-origin-when-cross-origin" />
        {block.title && <p className="event-theory__title">{block.title}</p>}
    </>;
    return <div className={`event-theory__facade${poster ? " has-poster" : ""}`}>
        {/* The poster is ours: it is shown before anything is asked from the provider. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {poster && <img className="event-theory__poster" src={poster} alt="" />}
        <button type="button" className="ib-btn ib-btn--primary" onClick={() => {setLoaded(true); onOpen();}}><Play aria-hidden="true" />{t("challenges.theory.play")}</button>
        <strong>{title}</strong>
        <small>{t("challenges.theory.consent", {provider})}</small>
        {policy && <small><a className="ib-link" href={policy} target="_blank" rel="noopener noreferrer">{t("challenges.theory.privacyPolicy")}</a></small>}
    </div>;
}
