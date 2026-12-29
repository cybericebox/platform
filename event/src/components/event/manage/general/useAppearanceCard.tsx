"use client";

import { useT } from "@/i18n/useT"
import {useDraftDirty, useSessionDraftState} from "@/components/event/manage/manualDraft";

import {useId, useMemo, useState, type CSSProperties, type FormEvent} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import type {PublicEventInfo} from "@/types/publicEventInfo";
import {FormCard} from "@ui/page/FormPage";
import {toast} from "react-hot-toast";
import {isVersionConflict} from "@/api/versionConflict";
import {toastConflict, toastFailure} from "@/components/ui/toastApiError";
import {getManageConfig, ManageApiError, putManageAppearance} from "@/api/manage";
import {BrandDraftField, useBrandDraft} from "@/components/event/manage/BrandDraftField";
import {paletteFromLogo} from "@/components/event/manage/paletteFromLogo";
import {deriveTheme, whiteTextContrast} from "@/components/event/manage/deriveTheme";
import {useManager} from "@/components/event/manage/ManagerShell";
import {resolveEventLogoURL} from "@/utils/eventLogoURL";
import {EventLoading} from "@/components/event/EventLoading";
import {EventLoadError} from "@/components/event/EventLoadError";
import {ManageFieldLabel} from "@/components/event/manage/ManageFieldLabel";
import {ManageDialog} from "@/components/event/manage/invites/ManageDialog";
import {EventRichTextField} from "@/components/event/manage/EventRichTextField";
import {emptyRichText, richTextHasContent, type ContentRichText} from "@/components/event/content/richTextState";
import {themeVars} from "@/utils/themeVars";
import {applyEventTheme} from "@/utils/applyEventTheme";

const defaultBrand = "#211A52";
const colorPattern = /^#[0-9a-fA-F]{6}$/;

// `fallback` is the color an empty or invalid value stands for: the swatch and the picker show it.
function ColorField({title, where, help, value, fallback, placeholder = fallback, onChange, disabled, optional = false}: {
    title: string; where: string; help: string; value: string; fallback: string; placeholder?: string; onChange: (value: string) => void; disabled: boolean; optional?: boolean;
}) {
    const t = useT()
    const inputID = useId();
    const error = !colorPattern.test(value) && !(optional && !value) ? t("manage.appearance.invalidColor") : "";
    return <div className="event-manage-field">
        <ManageFieldLabel htmlFor={`${inputID}`} title={title} help={help} required={!optional} />
        <small className="event-general__where">{where}</small>
        <div className="event-manage-color"><label className="event-color-picker"><span className="event-color-swatch" style={{backgroundColor: colorPattern.test(value) ? value : fallback}} /><input type="color" aria-label={t("manage.appearance.pick", {title: title.toLowerCase()})} value={colorPattern.test(value) ? value : fallback} onChange={event => onChange(event.target.value)} disabled={disabled} /></label><input id={inputID} aria-invalid={!!error || undefined} aria-describedby={error ? `${inputID}-error` : undefined} className="event-manage-input" value={value} onChange={event => onChange(event.target.value)} placeholder={placeholder} maxLength={7} disabled={disabled} /></div>
        {error && <p id={`${inputID}-error`} className="event-manage-validation" role="alert">{error}</p>}
    </div>;
}

// «Вигляд»: logo, icon, colours and the signature. `preview` is what the example beside shows.
export function useAppearanceCard() {
    const t = useT()
    const {event, canManage} = useManager();
    const eventID = event.EventID;
    const queryClient = useQueryClient();
    const configQuery = useQuery({queryKey: ["event-management-config", eventID], queryFn: () => getManageConfig(eventID), refetchOnWindowFocus: false});
    const [edit, setEdit] = useSessionDraftState<{eventID: string; brand: string; accent: string} | null>("appearance-colors", null);
    const [footerEdit, setFooterEdit] = useSessionDraftState<{eventID: string; value: ContentRichText} | null>("appearance-footer", null);
    const footer = footerEdit?.eventID === eventID ? footerEdit.value : configQuery.data?.FooterSignature ?? emptyRichText();
    // Both sides without words are the same: no signature.
    const words = (value: ContentRichText | null | undefined) => JSON.stringify(value && richTextHasContent(value) ? value : null);
    const footerDirty = !!configQuery.data && words(footer) !== words(configQuery.data.FooterSignature);
    useDraftDirty("appearance-footer", configQuery.data ? footerDirty : undefined);
    const [suggestion, setSuggestion] = useState<{brand: string; accent: string} | null>(null);
    const [saving, setSaving] = useState(false);
    const brand = edit?.eventID === eventID ? edit.brand : configQuery.data?.Theme.Brand ?? defaultBrand;
    const accent = edit?.eventID === eventID ? edit.accent : configQuery.data?.Theme.Accent ?? "";
    const logo = useBrandDraft(eventID, "logo", resolveEventLogoURL(event.LogoURL) ?? "", 2 << 20);
    const favicon = useBrandDraft(eventID, "favicon", resolveEventLogoURL(event.FaviconURL) ?? "", 512 << 10);
    const theme = useMemo(() => deriveTheme(brand, accent, configQuery.data?.Theme.Version ?? 1), [brand, accent, configQuery.data?.Theme.Version]);
    const dirty = !!configQuery.data && (brand.trim().toUpperCase() !== configQuery.data.Theme.Brand.trim().toUpperCase() || accent.trim().toUpperCase() !== configQuery.data.Theme.Accent.trim().toUpperCase() || logo.dirty || favicon.dirty || footerDirty);
    useDraftDirty("appearance-colors", configQuery.data ? brand.trim().toUpperCase() !== (configQuery.data?.Theme.Brand ?? defaultBrand).trim().toUpperCase() || accent.trim().toUpperCase() !== (configQuery.data?.Theme.Accent ?? "").trim().toUpperCase() : undefined);
    const disabled = !canManage;
    const previewStyle = theme ? themeVars(theme) as CSSProperties : undefined;
    const changeBrand = (value: string) => setEdit({eventID, brand: value, accent});
    const changeAccent = (value: string) => setEdit({eventID, brand, accent: value});
    // The offer comes from a chosen file, not from a button: closing it gives the keyboard to the logo.
    function closeSuggestion() {
        setSuggestion(null);
        setTimeout(() => document.getElementById("event-logo")?.focus(), 0);
    }
    async function offerPalette(file: File) {
        if (configQuery.data?.Theme.Brand.toUpperCase() !== defaultBrand || brand.toUpperCase() !== defaultBrand) return;
        const palette = await paletteFromLogo(file);
        if (palette && (whiteTextContrast(palette.brand) ?? 0) >= 4.5) setSuggestion(palette);
    }

    async function save(submitEvent?: FormEvent<HTMLFormElement>) {
        submitEvent?.preventDefault();
        if (!dirty || !theme || logo.uploading || favicon.uploading || logo.expired || favicon.expired || saving || !canManage) return;
        setSaving(true);
        try {
            const result = await putManageAppearance(eventID, {Brand: brand.trim(), Accent: accent.trim(), Logo: logo.change, Favicon: favicon.change, FooterSignature: richTextHasContent(footer) ? footer : null});
            queryClient.setQueryData(["event-management-config", eventID], result.Config);
            queryClient.setQueryData<PublicEventInfo>(["event-manager-public-info"], current =>
                current?.EventID === eventID ? {...current, LogoURL: result.LogoURL, FaviconURL: result.FaviconURL, Theme: result.Config.Theme, FooterSignature: result.Config.FooterSignature} : current
            );
            const sentFooter = footerEdit; setFooterEdit(current => current === sentFooter ? null : current);
            const sent = edit; setEdit(current => current === sent ? null : current); logo.saved(resolveEventLogoURL(result.LogoURL) ?? ""); favicon.saved(resolveEventLogoURL(result.FaviconURL) ?? ""); setSuggestion(null);
            applyEventTheme(result.Config.Theme);
            toast.success(t("manage.appearance.saved"));
        } catch (error) {
            if (isVersionConflict(error)) toastConflict(t("manage.appearance.conflict"), () => {setEdit(null); setFooterEdit(null); void configQuery.refetch();});
            else toastFailure(error, error instanceof ManageApiError && error.status === 409 ? t("manage.appearance.conflict") : t("manage.appearance.saveFailed"));
        } finally {setSaving(false);}
    }

    const title = t("manage.nav.appearance");
    const preview = {style: previewStyle, logo: logo.source, icon: favicon.source, footer};
    const blocked = disabled || !theme || logo.uploading || favicon.uploading || logo.expired || favicon.expired;
    const reset = !disabled && (brand.toUpperCase() !== defaultBrand || !!accent) ? () => setEdit({eventID, brand: defaultBrand, accent: ""}) : undefined;
    // The signature of the site is a part of its look.
    const signature = configQuery.data && <EventRichTextField eventID={eventID} label={t("manage.appearance.footerLabel")} minimal lists={false} required={false} value={footer} onChange={value => setFooterEdit({eventID, value})} catalog={[]} values={{}} disabled={disabled} />;
    const discard = () => {setEdit(null); setFooterEdit(null); logo.discard(); favicon.discard(); setSuggestion(null);};
    const state = {loading: false, preview, dirty, busy: saving, blocked, save, reset, discard};
    if (configQuery.isPending) return {...state, loading: true, card: <FormCard title={title}><EventLoading event={event} compact /></FormCard>};
    if (configQuery.isError || !configQuery.data) return {...state, card: <FormCard title={title}><EventLoadError compact message={t("manage.appearance.loadFailed")} error={configQuery.error} onRetry={() => void configQuery.refetch()} /></FormCard>};

    return {...state, card: <form method="post" id="event-appearance-form" onSubmit={save}>
        <FormCard title={title}>
            {!canManage && <p className="event-manage-notice">{t("manage.appearance.readOnly")}</p>}
            <div className="event-general__marks">
                <BrandDraftField id="event-logo" title={t("manage.appearance.logo")} where={t("manage.appearance.logoWhere")} format={t("manage.appearance.logoFormat")} kind="logo" draft={logo} disabled={disabled} onFileSelected={file => {void offerPalette(file);}} />
                <BrandDraftField id="event-favicon" title={t("manage.appearance.favicon")} where={t("manage.appearance.faviconWhere")} format={t("manage.appearance.faviconFormat")} kind="favicon" draft={favicon} disabled={disabled} />
            </div>
            <div className="event-general__colors">
                <ColorField where={t("manage.appearance.brandWhere")} title={t("manage.appearance.brand")} help={t("manage.appearance.brandHelp")} value={brand} fallback={defaultBrand} onChange={changeBrand} disabled={disabled} />
                <div>
                    <ColorField where={t("manage.appearance.accentWhere")} title={t("manage.appearance.accent")} help={t("manage.appearance.accentHelp")} value={accent} fallback={colorPattern.test(brand.trim()) ? brand.trim() : defaultBrand} placeholder={t("manage.appearance.accentAuto")} onChange={changeAccent} disabled={disabled} optional />
                </div>
            </div>
            {signature}
        </FormCard>
        <ManageDialog open={suggestion !== null} onOpenChange={open => {if (!open) closeSuggestion();}} title={t("manage.appearance.paletteTitle")} description={t("manage.appearance.paletteBody")}
            footer={<><button className="ib-btn" type="button" autoFocus onClick={closeSuggestion}>{t("manage.appearance.keepCurrent")}</button><button className="ib-btn ib-btn--primary" type="button" disabled={disabled} onClick={() => {if (suggestion && (whiteTextContrast(suggestion.brand) ?? 0) >= 4.5) setEdit({eventID, brand: suggestion.brand, accent: suggestion.accent}); closeSuggestion();}}>{t("manage.appearance.applyColors")}</button></>}>
            {suggestion && <div className="event-brand-palette-dialog__colors"><div><span>{t("manage.appearance.brand")}</span><strong><i style={{backgroundColor: suggestion.brand}} />{suggestion.brand}</strong></div><div><span>{t("manage.appearance.accent")}</span><strong><i style={{backgroundColor: suggestion.accent || "#FFFFFF"}} />{suggestion.accent || t("manage.appearance.undefined")}</strong></div></div>}
        </ManageDialog>
    </form>};
}
