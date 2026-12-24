"use client";

import { useT } from "@/i18n/useT"
import {useState} from "react";
import type {AnswerOptions} from "@/api/participantChallenges";
import {EventCheckbox} from "@/components/ui/EventCheckbox";
import {EventSelect} from "@/components/ui/EventSelect";
import {pairItem, type Choice} from "./answerChoice";

// The answer of the kinds that are chosen, not typed. The order of the items is the server's (it differs by team).
export function ChoiceAnswer({answer, value, onChange, disabled, name, describedBy}: {
    answer: AnswerOptions; value: Choice; onChange: (value: Choice) => void; disabled: boolean;
    // Names the radio group and the fields, unique per task on the page.
    name: string; describedBy?: string;
}) {
    const t = useT()
    if (answer.type === "match") return <MatchTable answer={answer} value={value} onChange={onChange} disabled={disabled} describedBy={describedBy} />;
    const many = answer.type === "many";
    return <fieldset className="event-choices" aria-describedby={describedBy}>
        <legend className="ib-sr">{t(many ? "challenges.answers.chooseMany" : "challenges.answers.chooseOne")}</legend>
        {(answer.options ?? []).map(option => many
            ? <EventCheckbox key={option.id} className="event-choice" disabled={disabled} label={option.text} checked={value.options.includes(option.id)}
                onCheckedChange={checked => onChange({...value, options: checked ? [...value.options, option.id] : value.options.filter(id => id !== option.id)})} />
            : <label key={option.id} className="event-choice event-choice--one">
                <input type="radio" name={name} checked={value.options[0] === option.id} disabled={disabled} onChange={() => onChange({...value, options: [option.id]})} />
                <span className="event-choice__dot" aria-hidden="true" />
                <span>{option.text}</span>
            </label>)}
    </fieldset>;
}

// A real table, no dragging: each left item is a row header with one list of the right items beside it.
function MatchTable({answer, value, onChange, disabled, describedBy}: {answer: AnswerOptions; value: Choice; onChange: (value: Choice) => void; disabled: boolean; describedBy?: string}) {
    const t = useT()
    const left = answer.left ?? [], right = answer.right ?? [];
    const textOf = (id: string) => left.find(item => item.id === id)?.text ?? "";
    // What the screen reader hears when a choice moved away from another row.
    const [moved, setMoved] = useState("");
    function choose(row: string, chosen: string) {
        const next = pairItem(value.matches, row, chosen);
        setMoved(next.from ? t("challenges.answers.moved", {item: textOf(next.from)}) : "");
        onChange({...value, matches: next.matches});
    }
    return <div className="event-match">
        <table aria-describedby={describedBy}>
            <thead><tr><th scope="col">{t("challenges.answers.item")}</th><th scope="col">{t("challenges.answers.pair")}</th></tr></thead>
            <tbody>{left.map(row => <tr key={row.id}>
                <th scope="row">{row.text}</th>
                <td><EventSelect className="event-match__select" ariaLabel={t("challenges.answers.pairFor", {item: row.text})} placeholder={t("challenges.answers.choosePair")} disabled={disabled}
                    value={value.matches[row.id] ?? ""} onValueChange={chosen => choose(row.id, chosen)}
                    options={right.map(item => {
                        const holder = Object.keys(value.matches).find(other => other !== row.id && value.matches[other] === item.id);
                        return {value: item.id, label: holder ? t("challenges.answers.taken", {text: item.text, item: textOf(holder)}) : item.text};
                    })} /></td>
            </tr>)}</tbody>
        </table>
        <p className="ib-sr" role="status">{moved}</p>
    </div>;
}
