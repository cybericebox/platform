// The hidden team of the organisers is named by the interface, never by what is stored: the server flags the answers
// where it can appear (Moderators). No name is taken for it by its look.
import {z} from "zod";
import {t} from "@/i18n/t";

export const moderatorsFlag = z.boolean().optional();

export const organisersNamed = <F extends string>(field: F) => <T extends {Moderators?: boolean} & {[K in F]: string}>(value: T): T =>
    value.Moderators ? {...value, [field]: t("team.organisersName")} : value;
