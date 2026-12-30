import {t} from "@/i18n/t";
import {getLocale} from "@/utils/language";

// An event's time is a list of parts. A part may have no name, and the only part of an event without one is not a part
// to anybody: the event simply has its start and its end. Every list that offers or names parts goes through here.

type PartLike = {ID?: string | null; PartID?: string | null; Name: string};
type Dated = {OpensAt?: string | null; ClosesAt?: string | null};

// The parts there are to choose from or to show: none for an ordinary event.
export function namedParts<T extends {Name: string}>(parts: T[]): T[] {
    return parts.length === 1 && !parts[0].Name ? [] : parts;
}

// What a part is called: its name, else its number in the order of all the parts («Частина 2»).
export function partLabel(part: PartLike, parts: PartLike[]): string {
    if (part.Name) return part.Name;
    const id = part.ID ?? part.PartID;
    const place = parts.findIndex(item => item === part || (!!id && (item.ID ?? item.PartID) === id));
    return t("manage.stages.partN", {n: place + 1 || parts.length + 1});
}

// When a part runs, for the quiet second line of a list: «7 січ., 11:09 – 14:09»; the date is repeated only when the
// part ends on another day.
export function partDates({OpensAt, ClosesAt}: Dated): string {
    if (!OpensAt) return "";
    const day = new Intl.DateTimeFormat(getLocale(), {day: "numeric", month: "short"});
    const time = new Intl.DateTimeFormat(getLocale(), {hour: "2-digit", minute: "2-digit"});
    const from = new Date(OpensAt);
    const start = `${day.format(from)}, ${time.format(from)}`;
    if (!ClosesAt) return start;
    const to = new Date(ClosesAt);
    return `${start} – ${day.format(to) === day.format(from) ? "" : `${day.format(to)}, `}${time.format(to)}`;
}

// Under a part without a name, a list says when it runs: its number alone does not tell which it is.
export const partHint = (part: PartLike & Dated): string | undefined => part.Name ? undefined : partDates(part) || undefined;

// The parts of a drop-down list: the name, and under a number the dates as a quiet second line.
export function partOptions<T extends PartLike & Dated>(parts: T[], all: PartLike[] = parts) {
    return parts.map(part => ({value: (part.ID ?? part.PartID)!, label: partLabel(part, all), description: partHint(part)}));
}
