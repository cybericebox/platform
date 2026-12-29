import type {ManageContent} from "@/api/manage";
import {t} from "@/i18n/t";

// The one rule of «the main page is published», for the editor, the checklist and the server's publication gate alike:
// the published landing has something on it.
export const landingPublished = (content: Pick<ManageContent, "Landing">) => content.Landing.blocks.length > 0;

// What keeps a publication waiting, in words.
export const missingNames = (codes: string[]) => codes.map(code => t(`manage.setup.missing.${code}`)).join(", ");
