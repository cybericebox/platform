// The one place that says which time zone dates are read and written in: the browser's. A choice of zone would go here.

export const currentZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** «GMT+2»: of the zone on that date, so it follows summer time. */
export function zoneOffset(at: Date = new Date(), zone: string = currentZone()): string {
    return new Intl.DateTimeFormat("en-US", {timeZone: zone, timeZoneName: "shortOffset"}).formatToParts(at).find(part => part.type === "timeZoneName")?.value ?? "";
}

/** The city of the zone; null for Kyiv, whose name each site translates (Chrome still reports «Europe/Kiev»). */
export function zoneCity(zone: string = currentZone()): string | null {
    if (zone === "Europe/Kiev" || zone === "Europe/Kyiv") return null;
    return zone.slice(zone.lastIndexOf("/") + 1).replace(/_/g, " ");
}
