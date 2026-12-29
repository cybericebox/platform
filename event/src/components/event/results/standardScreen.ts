import type {LiveLayout} from "@/api/manageLive";

// The standard results screen as it was made: the chart over the table, both across the whole width, nothing else and
// no own settings (the number of chart lines apart). The «Результати» page draws such a screen as an ordinary page of
// the site; a screen the organizer has changed is drawn as the screen it is.
export function standardScreen(layout: LiveLayout): {lines: number} | null {
    const chart = layout.widgets.filter(widget => widget.type === "chart");
    const table = layout.widgets.filter(widget => widget.type === "table");
    if (table.length !== 1 || chart.length > 1 || chart.length + table.length !== layout.widgets.length) return null;
    if (layout.widgets.some(widget => widget.x !== 1 || widget.w !== layout.grid.cols)) return null;
    const brand = layout.brand;
    if (Object.keys(table[0].props).length || brand && (brand.background || brand.text || brand.accent || brand.image || brand.logo)) return null;
    if (!chart.length) return {lines: 0};
    if (chart[0].y > table[0].y || Object.keys(chart[0].props).some(key => key !== "lines")) return null;
    return {lines: Number(chart[0].props.lines) || 10};
}
