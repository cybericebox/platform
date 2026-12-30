import type {AnalyticsReport} from "@/api/manageAnalyticsReport";
import {useT} from "@/i18n/useT";

type State = "solved" | "tried" | "none";

// Teams × tasks: what each team solved, tried or never touched. The columns go by module, then by points.
export function TaskMap({report, teamLabel}: {report: AnalyticsReport; teamLabel: string}) {
    const t = useT();
    const cells = new Map(report.Cells.map(cell => [`${cell.TeamID}:${cell.ChallengeID}`, cell.Solved ? "solved" : "tried"] as const));
    const modules = [...new Map(report.Tasks.map(task => [task.ModuleID, task.ModuleName]))];
    const tasks = modules.flatMap(([id]) => report.Tasks.filter(task => task.ModuleID === id).sort((a, b) => a.Points - b.Points));
    const legend = (state: State) => t(`manage.report.map.${state}`);
    return <>
        <p className="event-report__legend">{(["solved", "tried", "none"] as State[]).map(state => <span key={state}><i className={`event-report__cell is-${state}`} aria-hidden="true" />{legend(state)}</span>)}</p>
        <div className="event-report__map">
            <table className={report.Teams.length <= 8 ? "is-roomy" : undefined} style={{minWidth: 120 + tasks.length * 48}}>
                {/* Every task gets the same room, however long the name of its module is. */}
                <colgroup><col className="event-report__team" />{tasks.map(task => <col key={task.ChallengeID} />)}</colgroup>
                <thead>
                    <tr><th scope="col" rowSpan={2}>{teamLabel}</th>{modules.map(([id, name]) => <th key={id} scope="colgroup" colSpan={tasks.filter(task => task.ModuleID === id).length} title={name}><span className="event-report__module">{name}</span></th>)}</tr>
                    <tr>{tasks.map(task => <th key={task.ChallengeID} scope="col" className="event-report__points" aria-label={`${task.Name} · ${task.Points}`} title={`${task.Name} · ${task.Points}`}>{task.Points}</th>)}</tr>
                </thead>
                <tbody>{report.Teams.map(team => <tr key={team.TeamID}>
                    <th scope="row">{team.Name}</th>
                    {tasks.map(task => {
                        const state: State = cells.get(`${team.TeamID}:${task.ChallengeID}`) ?? "none";
                        return <td key={task.ChallengeID}><span className={`event-report__cell is-${state}`} role="img" aria-label={`${task.Name}: ${legend(state)}`} /></td>;
                    })}
                </tr>)}</tbody>
            </table>
        </div>
    </>;
}
