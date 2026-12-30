import {figure} from "./nowModel";

/** The numbers beside «Потребує уваги»: two in a row, as tall as the card. A number not read yet stands as a dash. */
export function Tiles({items}: {items: {value: number | string | null; label: string}[]}) {
    return <dl className="event-now__tiles">{items.map(item => <div key={item.label} className="event-now__card"><dt>{item.label}</dt><dd className="ib-num">{typeof item.value === "number" ? figure(item.value) : item.value ?? "—"}</dd></div>)}</dl>;
}
