import { useEffect, useState, type FormEvent } from "react";
import type { AdminPageProps } from "@paca-ai/plugin-sdk-react";
import "./initiatives.css";

const plugin = "com.nkmakes.initiatives";
const path = "/initiatives";
const states = { draft: "Borrador", active: "En marcha", paused: "En pausa", done: "Cerrada" };

type State = keyof typeof states;
type Draft = { title: string; goal: string; state: State };
type Task = { id: string; project_id: string; project: string; key: string; title: string; type: string; status: string; done: boolean };
type Initiative = Draft & { id: string; tasks: Task[] };
const empty: Draft = { title: "", goal: "", state: "draft" };

export default function InitiativesPage({ api }: AdminPageProps) {
  const [items, setItems] = useState<Initiative[] | null>(null);
  const [filter, setFilter] = useState<State | "all">("active");
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [key, setKey] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    setItems(await api.pluginGet<Initiative[]>(plugin, path));
  }
  useEffect(() => {
    let current = true;
    api.pluginGet<Initiative[]>(plugin, path).then(
      (data) => { if (current) setItems(data); },
      () => { if (current) setError("No se pudo cargar el dashboard."); }
    );
    return () => { current = false; };
  }, [api]);

  async function run(operation: () => Promise<void>, fallback: string) {
    setBusy(true);
    setError("");
    try {
      await operation();
      await load();
    } catch (reason) {
      setError(reason instanceof Error && reason.message ? reason.message : fallback);
    } finally {
      setBusy(false);
    }
  }

  const item = items?.find((x) => x.id === selected);
  const active = items?.filter((x) => x.state === "active") ?? [];
  const activeProjects = new Set(active.flatMap((x) => x.tasks.map((t) => t.project_id)));
  const visible = items?.filter((x) => filter === "all" || x.state === filter) ?? [];

  function save(event: FormEvent) {
    event.preventDefault();
    if (!draft || busy) return;
    void run(async () => {
      if (item) await api.pluginPatch(plugin, `${path}/${item.id}`, draft);
      else {
        const created = await api.pluginPost<{ id: string }>(plugin, path, draft);
        setSelected(created.id);
      }
      setDraft(null);
    }, "No se pudo guardar la iniciativa.");
  }

  function link(event: FormEvent) {
    event.preventDefault();
    if (!item || busy) return;
    void run(async () => {
      await api.pluginPost(plugin, `${path}/${item.id}/tasks`, { key });
      setKey("");
    }, "No se pudo vincular la tarjeta.");
  }

  return <main className="paca-initiatives">
    <header className="pi-header">
      <div>
        <h1>Initiatives</h1>
        <p>Objetivos y entregas de todos los proyectos.</p>
      </div>
      <button className="pi-primary" disabled={busy} onClick={() => { setSelected(null); setDraft(empty); setError(""); }}>Nueva iniciativa</button>
    </header>
    {error && <p className="pi-error" role="alert">{error}</p>}
    {!items && !error && <p role="status">Cargando iniciativas…</p>}

    {draft ? <form className="pi-panel pi-form" onSubmit={save}>
      <h2>{item ? "Editar iniciativa" : "Nueva iniciativa"}</h2>
      <label>Título<input required maxLength={160} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></label>
      <label>Objetivo y contexto<textarea required maxLength={4000} rows={5} value={draft.goal} onChange={(e) => setDraft({ ...draft, goal: e.target.value })} /></label>
      <label>Estado<select value={draft.state} onChange={(e) => setDraft({ ...draft, state: e.target.value as State })}>
        {Object.entries(states).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select></label>
      <div className="pi-actions"><button type="submit" className="pi-primary" disabled={busy}>Guardar</button>
        <button type="button" disabled={busy} onClick={() => setDraft(null)}>Cancelar</button></div>
    </form> : item ? <>
      <button onClick={() => { setSelected(null); setKey(""); setError(""); }}>← Todas las iniciativas</button>
      <section className="pi-panel">
        <div className="pi-header"><div><span className="pi-pill">{states[item.state]}</span><h2>{item.title}</h2></div>
          <button onClick={() => setDraft({ title: item.title, goal: item.goal, state: item.state })}>Editar</button></div>
        <p className="pi-goal">{item.goal}</p>
        <p>{item.tasks.filter((t) => t.done).length} de {item.tasks.length} entregas cerradas</p>
      </section>
      <section className="pi-panel">
        <h2>Entregas vinculadas</h2>
        <form className="pi-actions pi-link-form" onSubmit={link}>
          <label>Identificador de Paca<input required placeholder="WEB-12" value={key} onChange={(e) => setKey(e.target.value)} /></label>
          <button type="submit" className="pi-primary" disabled={busy}>Vincular</button>
        </form>
        {item.tasks.length ? <div className="pi-table"><table>
          <thead><tr><th>Proyecto</th><th>Entrega</th><th>Tipo</th><th>Estado</th><th aria-label="Acciones"></th></tr></thead>
          <tbody>{item.tasks.map((task) => <tr key={task.id}>
            <td>{task.project}</td>
            <td><a href={`/projects/${task.project_id}/tasks/${task.id}`}>{task.key} · {task.title}</a></td>
            <td>{task.type || "—"}</td><td>{task.status || "—"}</td>
            <td><button type="button" disabled={busy} aria-label={`Desvincular ${task.key}`}
              onClick={() => void run(async () => { await api.pluginDelete(plugin, `${path}/${item.id}/tasks/${task.id}`); }, "No se pudo desvincular la tarjeta.")}>Desvincular</button></td>
          </tr>)}</tbody>
        </table></div> : <p>Añade una épica o tarea de cualquier proyecto por su identificador.</p>}
      </section>
    </> : items && <>
      <div className="pi-metrics">
        <div className="pi-panel"><strong>{active.length}</strong><span>En marcha</span></div>
        <div className="pi-panel"><strong>{activeProjects.size}</strong><span>Proyectos con trabajo en marcha</span></div>
      </div>
      <div className="pi-filter"><label>Mostrar <select value={filter} onChange={(e) => setFilter(e.target.value as State | "all")}>
        <option value="all">Todas</option>
        {Object.entries(states).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select></label></div>
      {visible.length ? <div className="pi-cards">{visible.map((candidate) => {
        const done = candidate.tasks.filter((t) => t.done).length;
        const projects = [...new Set(candidate.tasks.map((t) => t.project))];
        return <article className="pi-panel" key={candidate.id}>
          <span className="pi-pill">{states[candidate.state]}</span>
          <h2><button className="pi-title" onClick={() => { setSelected(candidate.id); setKey(""); setError(""); }}>{candidate.title}</button></h2>
          <p className="pi-summary">{candidate.goal}</p>
          <div className="pi-projects">{projects.map((name) => <span className="pi-pill" key={name}>{name}</span>)}</div>
          {!!candidate.tasks.length && <progress aria-label="Entregas cerradas" max={candidate.tasks.length} value={done} />}
          <p>{done} de {candidate.tasks.length} entregas cerradas</p>
        </article>;
      })}</div> : <p className="pi-panel">No hay iniciativas en esta vista. Puedes crear una o cambiar el filtro.</p>}
    </>}
  </main>;
}
