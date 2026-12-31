// Every browser-storage key (localStorage, sessionStorage, cookies) of this app lives here and starts with `cib_`.
// Keys with a scope are built by a function; the scope goes in after an underscore.

export const STORAGE_INBOX_READ = "cib_inbox_read"
export const STORAGE_SIDE_COLLAPSED = "cib_side_collapsed"
export const STORAGE_BACK = "cib_back"
export const STORAGE_EXERCISES_RETURN = "cib_exercises_return"
export const STORAGE_CATALOG_COLUMNS = "cib_catalog_columns"
const SITE_BANNER_DISMISSED = "cib_site_banner_dismissed"
export const EXERCISE_POSITION = "cib_exercise_position"
const EXERCISE_PENDING = "cib_exercise_pending"
const CHUNKED_UPLOAD = "cib_chunked_upload"

export function siteBannerDismissedKey(id: string | number, version: string | number = ""): string {
  return `${SITE_BANNER_DISMISSED}_${id}_${version}`
}

export function exercisePositionKey(userId: string, exerciseId: string): string {
  return `${EXERCISE_POSITION}_${userId}_${exerciseId}`
}

export function exercisePendingKey(userId: string, exerciseId: string): string {
  return `${EXERCISE_PENDING}_${userId}_${exerciseId}`
}
/** The id of an unfinished chunked upload of one file (name, size, modified time): where a resumed upload starts. */
export function chunkedUploadKey(file: string): string {
  return `${CHUNKED_UPLOAD}_${file}`
}

export const COOKIE_RETURN_TO = "cib_return_to"
export const STORAGE_LAB_LAYOUTS = "cib_lab_layouts"
/** The share of the task beside the windows of a run. */
export const STORAGE_LAB_SPLIT = "cib_lab_split"
/** What a person has read in one run (the answers are the server's): cleaned when the run is ended. */
const RUN_READ = "cib_run_read"
export const runReadKey = (run: string) => `${RUN_READ}_${run}`
export const STORAGE_LAB_DOCK_SHOWN = "cib_lab_dock_shown"
// Sign-in hint on the parent domain (set by the backend, only with functional consent).
export const COOKIE_SIGNED_IN = "cib_signed_in"
// The interface language the visitor picked (lib/language), shared by the sites of the platform. Necessary: their own choice, like the theme.
export const COOKIE_LANGUAGE = "cib_lang"
// Functional category (conveniences): written only with functional consent, removed when it is withdrawn. Unsaved work
// (the pending buffer, uploads, import jobs) is not here: it carries out the user's own action.
export const FUNCTIONAL_STORAGE = {
  local: [STORAGE_INBOX_READ, STORAGE_SIDE_COLLAPSED, STORAGE_CATALOG_COLUMNS, STORAGE_LAB_LAYOUTS, STORAGE_LAB_DOCK_SHOWN, STORAGE_LAB_SPLIT],
  localPrefixes: [EXERCISE_POSITION, RUN_READ] as string[],
  session: [STORAGE_EXERCISES_RETURN, STORAGE_BACK],
  sessionPrefixes: [] as string[],
  cookies: [COOKIE_SIGNED_IN],
} as const
