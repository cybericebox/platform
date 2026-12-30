import {z} from "zod";
import {tPlural} from "@/i18n/t";

// What the server says when new size limits leave ready teams outside: how many, the first names, why, and the limits asked.
export const losingSchema = z.object({Teams: z.number().int().positive(), Names: z.array(z.string()), Over: z.number().int(), Under: z.number().int(), Min: z.number().int(), Max: z.number().int(),
    // The ready message of the captains' letter type and its line about a team, as the template words them.
    Message: z.string().default(""), Example: z.string().default("")});
export type Losing = z.infer<typeof losingSchema>;

type Translate = (key: string, vars?: Record<string, string | number>) => string;

// «3 команди втратять доступ до заходу: у них більше ніж 4 учасники. Alpha, Beta, Gamma, ще 2.»
export function losingText(t: Translate, losing: Losing): string {
    const why = [
        losing.Over > 0 ? tPlural("manage.participation.drop.over", losing.Max) : "",
        losing.Under > 0 ? tPlural("manage.participation.drop.under", losing.Min) : "",
    ].filter(Boolean).join(t("manage.participation.drop.or"));
    const rest = losing.Teams - losing.Names.length;
    const names = [...losing.Names, ...(rest > 0 ? [t("manage.participation.drop.more", {count: rest})] : [])].join(", ");
    const whose = t(losing.Teams === 1 ? "manage.participation.drop.whoseOne" : "manage.participation.drop.whoseMany");
    return `${tPlural("manage.participation.drop.teams", losing.Teams)}: ${whose} ${why}. ${names}.`;
}
