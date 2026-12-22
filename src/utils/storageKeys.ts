// Every browser-storage key (localStorage, sessionStorage, cookies) of this app lives here and starts with `cib_`.
// Keys with a scope are built by a function; the scope goes in after an underscore.

export const STORAGE_INBOX_READ = "cib_inbox_read";
export const STORAGE_RETURN_ADMIN = "cib_return_admin";
export const STORAGE_TEAM_JOIN_CODE = "cib_team_join_code";
export const STORAGE_TOWER_COLLAPSED = "cib_tower_collapsed";
const SITE_BANNER_DISMISSED = "cib_site_banner_dismissed";
const MANAGE_SETS_OPEN = "cib_manage_sets_open";
const INTEGRITY_THRESHOLDS = "cib_integrity_thresholds";

export const siteBannerDismissedKey = (id: string | number, version: string | number = ""): string => `${SITE_BANNER_DISMISSED}_${id}_${version}`;
export const manageSetsOpenKey = (eventID: string): string => `${MANAGE_SETS_OPEN}_${eventID}`;
export const integrityThresholdsKey = (eventID: string): string => `${INTEGRITY_THRESHOLDS}_${eventID}`;

export const STORAGE_MANUAL_DRAFT_PREFIX = "cib_manual_draft_";
export const manualDraftPagePrefix = (userID: string, eventID: string, pathname: string): string => `${STORAGE_MANUAL_DRAFT_PREFIX}${encodeURIComponent(JSON.stringify([userID, eventID, pathname]))}_`;
export const manualDraftKey = (userID: string, eventID: string, pathname: string, slot: string): string => `${manualDraftPagePrefix(userID, eventID, pathname)}${encodeURIComponent(slot)}`;
