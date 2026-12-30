"use client";

import {useEffect, useId, useRef, useState, type ReactNode} from "react";
import Link from "next/link";
import * as Popover from "@radix-ui/react-popover";
import {useQuery, useQueryClient, type QueryClient} from "@tanstack/react-query";
import {hasBanners} from "@/api/pulse";
import {CircleAlert, Info, TriangleAlert, X} from "lucide-react";
import {dismissPersonalBanner, getSiteBanners, type VisibleBanner} from "@/api/siteBanners";
import {EventTooltip} from "@/components/ui/EventTooltip";
import { tPlural } from "@/i18n/t";
import { useLang, useT } from "@/i18n/useT";
import { keepBrand } from "@/i18n/brand";
import "@/styles/event-site-banners.css";
import {siteBannerDismissedKey} from "@/utils/storageKeys";
import {subscribePulse} from "@/utils/pulse";

export type SiteBannerData = Pick<VisibleBanner, "Text" | "TextEn" | "LinkURL" | "LinkLabel" | "Level" | "Dismissible">;

const tones = {info: "info", warning: "warning", critical: "danger"} as const;
const icons = {info: Info, warning: TriangleAlert, critical: CircleAlert} as const;
const priorities = {critical: 0, warning: 1, info: 2} as const;

/**
 * The one rule of a banner link (the same in id, admin, exercises, event and backend SafeLink): a site path or an http(s)
 * address. No whitespace, control characters or backslashes (a browser drops or rewrites them), no "//" in a site path,
 * no credentials. Anything else gives null: the banner is shown without the link.
 */
export function bannerHref(url: string | null | undefined): string | null {
    const value = (url ?? "").trim()
    if (/[\s\p{Cc}\\]/u.test(value)) return null
    if (value.startsWith("/")) return value.split(/[?#]/, 1)[0].includes("//") ? null : value
    const authority = /^https?:\/\/([^/?#]+)/i.exec(value)?.[1]
    if (!authority || authority.includes("@")) return null
    try { return new URL(value).hostname ? value : null } catch { return null }
}

export function safeBannerLink(url: string): boolean {
    return bannerHref(url) !== null;
}

// The banner row of the site: a calm tinted line above the navbar with the text,
// one optional link and (when dismissible) a close button. Purely presentational:
// the shared ds-v2 banner (no left accent border, no shadow), used both by the
// site and by the live preview in the banner editor.
export function SiteBanner({banner, onDismiss, actions}: {banner: SiteBannerData; onDismiss?: () => void; actions?: ReactNode}) {
    const t = useT()
    const lang = useLang();
    const Icon = icons[banner.Level];
    const link = bannerHref(banner.LinkURL);
    const label = keepBrand(banner.LinkLabel.trim() || t("siteBanner.more"));
    return <div className={`ib-banner ib-banner--${tones[banner.Level]}`} role={banner.Level === "critical" ? "alert" : "status"} data-level={banner.Level}>
        <span className="ib-banner__icon"><Icon aria-hidden="true" /></span>
        <div className="ib-banner__text"><span className="ib-banner__msg">{keepBrand((lang === "en" && banner.TextEn) || banner.Text)}</span></div>
        {(link || actions) && <div className="ib-banner__action">
            {link && (link.startsWith("/") ? <Link className="ib-link ib-link--standalone" href={link}>{label}</Link>
                : <a className="ib-link ib-link--standalone" href={link} target="_blank" rel="noopener noreferrer">{label}<span className="ib-sr"> {t("siteBanner.newTab")}</span></a>)}
            {actions}
        </div>}
        {banner.Dismissible && onDismiss && <EventTooltip content={t("siteBanner.dismiss")} silent>{() =>
            <button className="ib-icon-btn ib-icon-btn--sm ib-banner__close" type="button" aria-label={t("siteBanner.dismiss")} onClick={onDismiss}><X aria-hidden="true" /></button>}</EventTooltip>}
    </div>;
}

// The stable start of the id of the results-freeze banner (backend pulse.FreezeBannerIDPrefix).
const freezeBannerPrefix = "system-results-freeze:";

export const bannerDismissKey = (banner: Pick<VisibleBanner, "ID" | "Version">) => siteBannerDismissedKey(banner.ID, banner.Version);

function isDismissed(banner: VisibleBanner): boolean {
    try {return window.localStorage.getItem(bannerDismissKey(banner)) === "1";} catch {return false;}
}

function rememberDismissal(banner: VisibleBanner) {
    try {window.localStorage.setItem(bannerDismissKey(banner), "1");} catch {/* storage is unavailable: the banner stays hidden until reload */}
}

// The Banners version each cached list stands for, per query client and event (module level, so a remount reuses it).
const bannerVersions = new WeakMap<QueryClient, Map<string, string>>();
function heldVersions(client: QueryClient): Map<string, string> {
    let versions = bannerVersions.get(client);
    if (!versions) { versions = new Map(); bannerVersions.set(client, versions); }
    return versions;
}

// The data part: the banners of the event site for the current viewer. The list is never read on its own:
// the first pulse (it fires on mount) and every later pulse with a new Banners version fetch it, so the version
// held is always the one reported by the pulse; a version of an empty list is never fetched, and a remount with
// the version already held asks nothing. The bar shows nothing until then. A dismissed site/system banner
// stays hidden by `${ID}:${Version}`, so an edited banner shows up again; a personal one is dismissed on the server.
export function SiteBannerBar({eventID}: {eventID: string}) {
    const queryClient = useQueryClient();
    const query = useQuery({
        queryKey: ["site-banners", eventID], queryFn: () => getSiteBanners(eventID),
        enabled: false, staleTime: Infinity, refetchInterval: false, refetchOnWindowFocus: false, refetchOnReconnect: false, retry: false,
    });
    useEffect(() => {
        const key = ["site-banners", eventID];
        const versions = heldVersions(queryClient);
        return subscribePulse(eventID, pulse => {
            // The version held survives a remount (/manage ↔ the public pages) as long as its list is still cached.
            const held = queryClient.getQueryData(key) === undefined ? null : versions.get(eventID) ?? null;
            if (held === pulse.Banners) return;
            versions.set(eventID, pulse.Banners);
            // No banners at all: nothing to ask, the list is simply empty.
            if (!hasBanners(pulse.Banners)) { queryClient.setQueryData(key, []); return; }
            queryClient.fetchQuery({queryKey: key, queryFn: () => getSiteBanners(eventID), staleTime: 0})
                .catch(() => { if (versions.get(eventID) === pulse.Banners) { if (held === null) versions.delete(eventID); else versions.set(eventID, held); } }); // a failed read is retried by the next pulse
        });
    }, [eventID, queryClient]);
    const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
    // No strip for a results freeze: the results page says it with its own quiet line.
    const banners = (query.data ?? []).filter(banner => !banner.ID.startsWith(freezeBannerPrefix));
    const visible = banners.filter(banner => !(banner.Dismissible && (hidden.has(bannerDismissKey(banner)) || (banner.Kind !== "personal" && isDismissed(banner)))))
        .sort((left, right) => priorities[left.Level] - priorities[right.Level]);
    if (visible.length === 0) return null;
    const dismiss = (banner: VisibleBanner) => {
        const key = bannerDismissKey(banner);
        setHidden(current => new Set(current).add(key));
        if (banner.Kind !== "personal") { rememberDismissal(banner); return; }
        dismissPersonalBanner(banner.ID).catch(() => {
            // The server kept it: show it again.
            setHidden(current => { const next = new Set(current); next.delete(key); return next; });
        });
    };
    return <div className="ib-banner-stack" data-testid="site-banners">
        <SiteBanner banner={visible[0]} onDismiss={() => dismiss(visible[0])}
            actions={visible.length > 1 ? <OtherAnnouncements banners={visible.slice(1)} onDismiss={dismiss} /> : undefined} />
    </div>;
}

function OtherAnnouncements({banners, onDismiss}: {banners: VisibleBanner[]; onDismiss: (banner: VisibleBanner) => void}) {
    const t = useT()
    const titleID = useId();
    const titleRef = useRef<HTMLHeadingElement>(null);
    return <Popover.Root modal={false}>
        <Popover.Trigger className="event-announcements-trigger" type="button">{tPlural("siteBanner.moreAnnouncements", banners.length)}</Popover.Trigger>
        <Popover.Portal>
            <Popover.Content className="event-announcements-panel" align="end" side="bottom" sideOffset={8} collisionPadding={16} aria-labelledby={titleID} onOpenAutoFocus={event => {event.preventDefault(); titleRef.current?.focus();}}>
                <h2 ref={titleRef} id={titleID} tabIndex={-1}>{t("siteBanner.others")}</h2>
                {banners.map(banner => <SiteBanner key={bannerDismissKey(banner)} banner={banner} onDismiss={() => onDismiss(banner)} />)}
            </Popover.Content>
        </Popover.Portal>
    </Popover.Root>;
}
