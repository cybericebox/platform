"use client";

import {useId, type ReactNode} from "react";
import "./choiceTiles.css";

export type Tile<T> = {value: T; label: string; line: string; picture: ReactNode; /** Stands in the tile under the name, outside its label: fields, a note, a link. */ more?: ReactNode};

// One of a few, each option a tile with its picture: native radios, so the arrows move the choice. The label covers the
// picture and the words; what follows from the choice stands beside the label, never inside it.
export function ChoiceTiles<T extends string | number>({legend, options, value, onChange, disabled}: {legend: string; options: Tile<T>[]; value: T | null | undefined; onChange: (value: T) => void; disabled?: boolean}) {
    const name = useId();
    return <div className={`event-tiles event-tiles--${options.length}`} role="radiogroup" aria-label={legend}>
        {options.map(option => {
            const id = `${name}-${option.value}`;
            const chosen = value === option.value;
            return <div className={["event-tile", chosen && "is-on", disabled && !chosen && "is-off", disabled && "is-fixed"].filter(Boolean).join(" ")} key={option.value}>
                <label className="event-tile__pick">
                    <input type="radio" className="ib-sr" name={name} checked={chosen} disabled={disabled} onChange={() => onChange(option.value)} aria-labelledby={`${id}-name`} aria-describedby={`${id}-line`} />
                    <span className="event-tile__dot" aria-hidden="true" />
                    <span className="event-tile__art">{option.picture}</span>
                    <b id={`${id}-name`}>{option.label}</b>
                    <small id={`${id}-line`}>{option.line}</small>
                </label>
                <div className="event-tile__more">{chosen && option.more}</div>
            </div>;
        })}
    </div>;
}
