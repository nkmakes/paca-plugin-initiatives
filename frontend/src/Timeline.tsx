export type TimelineTask = {
  id: string;
  project_id: string;
  key: string;
  title: string;
  start_date: string;
  due_date: string;
};

const day = 86_400_000;
const dateFormat = new Intl.DateTimeFormat("es", { dateStyle: "medium", timeZone: "UTC" });
const timestamp = (date: string) => date ? Date.parse(date + "T00:00:00Z") : NaN;

export default function Timeline({ tasks }: { tasks: TimelineTask[] }) {
  const ranges = tasks.map((task) => {
    const start = timestamp(task.start_date);
    const end = timestamp(task.due_date);
    return { task, start, end };
  });
  const dated = ranges.filter(({ start, end }) => Number.isFinite(start) && Number.isFinite(end) && start <= end)
    .sort((a, b) => a.start - b.start);
  const unscheduled = ranges.filter((range) => !dated.includes(range));
  const first = Math.min(...dated.map(({ start }) => start));
  const last = Math.max(...dated.map(({ end }) => end));
  const span = last - first + day;
  const href = (task: TimelineTask) => `/projects/${task.project_id}/tasks/${task.id}`;
  return <>
    <h2>Gantt</h2>
    <p>Fechas de inicio y vencimiento de las tarjetas vinculadas.</p>
    {dated.length > 0 && <div className="pi-gantt">
      <div className="pi-gantt-dates"><span>{dateFormat.format(first)}</span><span>{dateFormat.format(last)}</span></div>
      {dated.map(({ task, start, end }) => <div key={task.id} className="pi-gantt-row">
        <a href={href(task)}>{task.key} · {task.title}</a>
        <div className="pi-track">
          <span className="pi-bar" style={{ left: `${100 * (start - first) / span}%`, width: `${100 * (end - start + day) / span}%` }}
            title={`${dateFormat.format(start)} – ${dateFormat.format(end)}`} />
        </div>
        <small>{dateFormat.format(start)} – {dateFormat.format(end)}</small>
      </div>)}
    </div>}
    {unscheduled.length > 0 && <><h3>Sin intervalo completo</h3><ul>{unscheduled.map(({ task }) =>
      <li key={task.id}><a href={href(task)}>{task.key} · {task.title}</a></li>)}</ul></>}
    {!tasks.length && <p>Vincula entregas para ver su planificación.</p>}
  </>;
}
