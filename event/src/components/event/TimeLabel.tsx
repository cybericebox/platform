import "./timeLabel.css";

// «Фінал · залишилось»: the name of the part comes first and is the only thing a narrow place cuts; the words after it
// stay whole. `name` is the start of `label`.
export function TimeLabel({label, name}: {label: string; name?: string | null}) {
    if (!name || !label.startsWith(name)) return <span className="time-label"><span className="time-label__name">{label}</span></span>;
    return <span className="time-label" title={label}><span className="time-label__name">{name}</span><span className="time-label__rest">{label.slice(name.length)}</span></span>;
}
