import { priorityLabel } from "./priority";
import { useEffect, useState, type FormEvent } from "react";
import type { ViewExtensionProps } from "@paca-ai/plugin-sdk-react";
import { initiativeLabel, type Initiative, type Task } from "./InitiativesPage";
import Timeline from "./Timeline";
import "./initiatives.css";

const plugin = "com.nkmakes.initiatives";
const portfolio = `/plugin-pages/${plugin}/initiatives`;

type Settings = {
  initiative_id: string;
  work_project_id: string;
  show_progress: boolean;
  show_work: boolean;
};
type Portfolio = { settings: Settings; initiatives: Initiative[] };

export default function PortfolioView({ api, projectId, viewId, mode }: ViewExtensionProps & { mode: "dashboard" | "gantt" }) {
  const endpoint = `/portfolio/${projectId}/views/${viewId}`;
  const [data, setData] = useState<Portfolio | null>(null);
  const [draft, setDraft] = useState<Settings | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let current = true;
    setData(null);
    setDraft(null);
    setError("");
    api.pluginGet<Portfolio>(plugin, endpoint).then(
      (value) => { if (current) setData(value); },
      (reason) => { if (current) setError(reason instanceof Error ? reason.message : "No se pudo cargar la vista."); }
    );
    return () => { current = false; };
  }, [api, endpoint]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft || busy) return;
    setBusy(true);
    setError("");
    try {
      await api.pluginPatch(plugin, endpoint, draft);
      setData((value) => value && { ...value, settings: draft });
      setDraft(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudo guardar la vista.");
    } finally {
      setBusy(false);
    }
  }

  if (!data) return <div className="paca-initiatives">
    {error ? <p role="alert">{error}</p> : <p role="status">Cargando vista…</p>}
  </div>;

  const { settings, initiatives } = data;
  const projects = new Map(initiatives.flatMap((initiative) => initiative.tasks.map((task) => [task.project_id, task.project] as const)));
  const selected = initiatives.filter((initiative) => !settings.initiative_id || initiative.id === settings.initiative_id)
    .map((initiative) => ({ ...initiative, tasks: initiative.tasks.filter((task) => !settings.work_project_id || task.project_id === settings.work_project_id) }));
  const rows = new Map<string, { task: Task; initiatives: Initiative[] }>();
  for (const initiative of selected) for (const task of initiative.tasks) {
    const row = rows.get(task.id);
    if (row) row.initiatives.push(initiative);
    else rows.set(task.id, { task, initiatives: [initiative] });
  }
  const link = (initiative: Initiative) => `${portfolio}?initiative=${encodeURIComponent(initiative.id)}`;

  return <section className="paca-initiatives">
    <div className="pi-header">
      <div>
        <h1>{mode === "dashboard" ? "Dashboard de iniciativas" : "Planificación de iniciativas"}</h1>
        <p>{[
          settings.initiative_id ? initiatives.find((x) => x.id === settings.initiative_id)?.title ?? "Iniciativa no disponible" : "Todas las iniciativas",
          settings.work_project_id ? projects.get(settings.work_project_id) ?? "Proyecto no disponible" : "Todos los proyectos"
        ].join(" · ")}</p>
      </div>
      <div className="pi-actions">
        <a href={portfolio}>Portada de Initiatives</a>
        <button onClick={() => setDraft(settings)}>Configurar vista</button>
      </div>
    </div>
    {error && <p className="pi-error" role="alert">{error}</p>}
    {draft && <form className="pi-panel pi-form" onSubmit={save}>
      <label>Iniciativa<select value={draft.initiative_id} onChange={(e) => setDraft({ ...draft, initiative_id: e.target.value })}>
        <option value="">Todas</option>
        {initiatives.map((item) => <option value={item.id} key={item.id}>{initiativeLabel(item)}</option>)}
      </select></label>
      <label>Proyecto de trabajo<select value={draft.work_project_id} onChange={(e) => setDraft({ ...draft, work_project_id: e.target.value })}>
        <option value="">Todos</option>
        {[...projects].map(([id, name]) => <option value={id} key={id}>{name}</option>)}
      </select></label>
      {mode === "dashboard" && <div className="pi-actions">
        <label><input type="checkbox" checked={draft.show_progress} onChange={(e) => setDraft({ ...draft, show_progress: e.target.checked })} /> Progreso</label>
        <label><input type="checkbox" checked={draft.show_work} onChange={(e) => setDraft({ ...draft, show_work: e.target.checked })} /> Tabla de trabajo</label>
      </div>}
      <div className="pi-actions"><button className="pi-primary" disabled={busy}>Guardar vista</button>
        <button type="button" disabled={busy} onClick={() => setDraft(null)}>Cancelar</button></div>
    </form>}

    {mode === "gantt" ? <div className="pi-panel"><Timeline tasks={[...rows.values()].map(({ task }) => task)} /></div> : <>
      {settings.show_progress && <div className="pi-cards">
        {selected.map((initiative) => {
          const deliveries = initiative.tasks.filter((task) => task.direct);
          const done = deliveries.filter((task) => task.done).length;
          return <article className="pi-panel" key={initiative.id}>
            <h2><a href={link(initiative)}>{initiativeLabel(initiative)}</a></h2>
            <span className="pi-pill">{priorityLabel(initiative.importance)}</span>
            <p className="pi-summary">{initiative.goal}</p>
            {deliveries.length > 0 && <progress aria-label="Entregas cerradas" max={deliveries.length} value={done} />}
            <p>{done} de {deliveries.length} entregas cerradas</p>
          </article>;
        })}
      </div>}
      {settings.show_work && <div className="pi-panel">
        <h2>Trabajo vinculado</h2>
        {rows.size ? <div className="pi-table"><table>
          <thead><tr><th>Proyecto</th><th>Tarjeta</th><th>Estado</th><th>Iniciativas</th></tr></thead>
          <tbody>{[...rows.values()].map(({ task, initiatives: parents }) => <tr key={task.id}>
            <td>{task.project}</td>
            <td><a href={`/projects/${task.project_id}/tasks/${task.id}`}>{task.key} · {task.title}</a></td>
            <td>{task.status || "—"}</td>
            <td><div className="pi-actions">{parents.map((item) => <a href={link(item)} key={item.id}>{initiativeLabel(item)}</a>)}</div></td>
          </tr>)}</tbody>
        </table></div> : <p>No hay tarjetas para estos filtros.</p>}
      </div>}
    </>}
  </section>;
}
