// Every browser-storage key (localStorage, sessionStorage, cookies) of this app lives here and starts with `cib_`.
// Keys with a scope are built by a function; the scope goes in after an underscore.

export const STORAGE_INBOX_READ = "cib_inbox_read";
export const STORAGE_RETURN_ADMIN = "cib_return_admin";
export const STORAGE_TEAM_JOIN_CODE = "cib_team_join_code";
export const STORAGE_TOWER_COLLAPSED = "cib_tower_collapsed";
// The organiser side menu folded to icons; the same name as in admin.
export const STORAGE_SIDE_COLLAPSED = "cib_side_collapsed";
// The kept view of an index table (ui/table), one key per table.
export const STORAGE_TABLE_VIEW_PREFIX = "ib.view.";
// The chosen columns of the panel tables and their order, by table name.
export const STORAGE_TABLE_COLUMNS = "cib_table_columns";
const SITE_BANNER_DISMISSED = "cib_site_banner_dismissed";
const MANAGE_SETS_OPEN = "cib_manage_sets_open";

export const siteBannerDismissedKey = (id: string | number, version: string | number = ""): string => `${SITE_BANNER_DISMISSED}_${id}_${version}`;
export const manageSetsOpenKey = (eventID: string): string => `${MANAGE_SETS_OPEN}_${eventID}`;

export const STORAGE_MANUAL_DRAFT_PREFIX = "cib_manual_draft_";
export const manualDraftPagePrefix = (userID: string, eventID: string, pathname: string): string => `${STORAGE_MANUAL_DRAFT_PREFIX}${encodeURIComponent(JSON.stringify([userID, eventID, pathname]))}_`;
export const manualDraftKey = (userID: string, eventID: string, pathname: string, slot: string): string => `${manualDraftPagePrefix(userID, eventID, pathname)}${encodeURIComponent(slot)}`;

export const EVENT_LOGO_CACHE_PREFIX = "cib:event-logo:";
export const EVENT_FAVICON_CACHE_PREFIX = "cib:event-favicon:";
// Sign-in hint on the parent domain (set by the backend, only with functional consent).
export const COOKIE_SIGNED_IN = "cib_signed_in";
// The interface language the visitor picked (utils/language), shared by the sites of the platform. Necessary: their own choice, like the theme.
export const COOKIE_LANGUAGE = "cib_lang";
// Functional category (conveniences): written only with functional consent, removed when it is withdrawn. Form drafts
// (STORAGE_MANUAL_DRAFT_PREFIX) are not here: the person typed that text, refusing cookies must not lose it.
export const FUNCTIONAL_STORAGE = {
    local: [STORAGE_INBOX_READ, STORAGE_TOWER_COLLAPSED, STORAGE_SIDE_COLLAPSED, STORAGE_TABLE_COLUMNS] as string[],
    localPrefixes: [STORAGE_TABLE_VIEW_PREFIX, EVENT_LOGO_CACHE_PREFIX, EVENT_FAVICON_CACHE_PREFIX] as string[],
    session: [STORAGE_RETURN_ADMIN] as string[],
    sessionPrefixes: [MANAGE_SETS_OPEN] as string[],
    cookies: [COOKIE_SIGNED_IN] as string[],
} as const;
