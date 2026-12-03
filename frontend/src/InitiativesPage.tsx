import { priorityBucket, priorityLabel, priorityLevels } from "./priority";
import { useEffect, useState, type FormEvent } from "react";
import type { AdminPageProps } from "@paca-ai/plugin-sdk-react";
import "./initiatives.css";
import Timeline, { type TimelineTask } from "./Timeline";

const plugin = "com.nkmakes.initiatives";
const path = "/initiatives";
const states = { draft: "Borrador", active: "En marcha", paused: "En pausa", done: "Cerrada" };

type State = keyof typeof states;
type Draft = { title: string; goal: string; state: State; project_id: string; importance: number };
export type Task = TimelineTask & { project: string; type: string; status: string; done: boolean; direct: boolean };
type Project = { id: string; name: string; initiative: boolean; empty: boolean };
type Doc = { id: string; title: string };
export type Initiative = Draft & { id: string; key?: string; tasks: Task[] };
export function initiativeLabel(item: Initiative) {
  return item.key ? `${item.key} · ${item.title}` : item.title;
}

const empty: Draft = { title: "", goal: "", state: "draft", project_id: "", importance: 0 };

export default function InitiativesPage({ api }: AdminPageProps) {
  const [items, setItems] = useState<Initiative[] | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [tab, setTab] = useState<"summary" | "gantt" | "docs">("summary");
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [globalView, setGlobalView] = useState<"initiatives" | "work">("initiatives");
  const [registration, setRegistration] = useState<string | null>(null);
  const [projectFilter, setProjectFilter] = useState("");
  const [filter, setFilter] = useState<State | "all">("active");
  const [selected, setSelected] = useState<string | null>(() => new URLSearchParams(location.search).get("initiative"));
  const [draft, setDraft] = useState<Draft | null>(null);
  const [key, setKey] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    const [data, projectList] = await Promise.all([
      api.pluginGet<Initiative[]>(plugin, path),
      api.pluginGet<Project[]>(plugin, "/initiative-projects")
    ]);
    setItems(data);
    setProjects(projectList);
  }
  useEffect(() => {
    let current = true;
    api.pluginGet<Project[]>(plugin, "/initiative-projects").then(
      (data) => { if (current) setProjects(data); },
      () => { if (current) setError("No se pudieron cargar los proyectos."); }
    );
    api.pluginGet<Initiative[]>(plugin, path).then(
      (data) => { if (current) setItems(data); },
      () => { if (current) setError("No se pudo cargar el dashboard."); }
    );
    return () => { current = false; };
  }, [api]);

  useEffect(() => {
    if (tab !== "docs" || !selected) return;
    let current = true;
    api.pluginGet<Doc[]>(plugin, `${path}/${selected}/docs`).then(
      (data) => { if (current) setDocs(data); },
      () => { if (current) setError("No se pudo cargar la documentación."); }
    );
    return () => { current = false; };
  }, [api, selected, tab]);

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
  const scoped = items?.filter((x) => !projectFilter || x.project_id === projectFilter) ?? [];
  const active = scoped.filter((x) => x.state === "active");
  const entries = new Map<string, { task: Task; initiatives: Initiative[] }>();
  for (const initiative of scoped) {
    for (const task of initiative.tasks) {
      const row = entries.get(task.id);
      if (row) row.initiatives.push(initiative);
      else entries.set(task.id, { task, initiatives: [initiative] });
    }
  }
  const activeProjects = new Set(active.flatMap((x) => x.tasks.map((t) => t.project_id)));
  const visible = scoped.filter((x) => filter === "all" || x.state === filter);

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
      <button className="pi-primary" disabled={busy || !projects.some((project) => project.initiative)} onClick={() => { setSelected(null); setTab("summary"); setDraft({ ...empty, project_id: projectFilter || projects.find((project) => project.initiative)?.id || "" }); setError(""); }}>Nueva iniciativa</button>
    </header>
    {error && <p className="pi-error" role="alert">{error}</p>}
    {!items && !error && <p role="status">Cargando iniciativas…</p>}

    {draft ? <form className="pi-panel pi-form" onSubmit={save}>
      <h2>{item ? "Editar iniciativa" : "Nueva iniciativa"}</h2>
      <label>Título<input required maxLength={160} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></label>
      <label>Objetivo y contexto<textarea required maxLength={4000} rows={5} value={draft.goal} onChange={(e) => setDraft({ ...draft, goal: e.target.value })} /></label>
      <label>Proyecto de iniciativas<select required disabled={!!item?.project_id} value={draft.project_id} onChange={(e) => setDraft({ ...draft, project_id: e.target.value })}>
        <option value="" disabled>Selecciona un proyecto</option>
        {projects.filter((project) => project.initiative)
          .map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
      </select></label>
      <label>Estado<select aria-label="Estado" value={draft.state} onChange={(e) => setDraft({ ...draft, state: e.target.value as State })}>
        {Object.entries(states).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select></label>
      <label>Prioridad<select value={priorityBucket(draft.importance)} onChange={(e) => setDraft({ ...draft, importance: Number(e.target.value) })}>
        {priorityLevels.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <div className="pi-actions"><button type="submit" className="pi-primary" disabled={busy}>Guardar</button>
        <button type="button" disabled={busy} onClick={() => setDraft(null)}>Cancelar</button></div>
    </form> : item ? <>
      <button onClick={() => { setSelected(null); setKey(""); setError(""); }}>← Todas las iniciativas</button>
      <section className="pi-panel">
        <div className="pi-header"><div><span className="pi-pill">{states[item.state]}</span> <span className="pi-pill">{priorityLabel(item.importance)}</span><h2>{initiativeLabel(item)}</h2></div>
          <button onClick={() => setDraft({ title: item.title, goal: item.goal, state: item.state, project_id: item.project_id, importance: item.importance ?? 0 })}>Editar</button></div>
        <p className="pi-goal">{item.goal}</p>
        {item.project_id && <a href={`/projects/${item.project_id}/interactions/backlog`}>Abrir vistas del proyecto · {projects.find((project) => project.id === item.project_id)?.name}</a>}
        <p>{item.tasks.filter((t) => t.direct && t.done).length} de {item.tasks.filter((t) => t.direct).length} entregas cerradas</p>
      </section>
      <nav className="pi-actions" aria-label="Vistas de la iniciativa">
        {([["summary", "Resumen"], ["gantt", "Gantt"], ["docs", "Documentation"]] as const).map(([id, label]) =>
          <button key={id} aria-pressed={tab === id} onClick={() => { if (tab !== id) { setTab(id); setDocs(null); setError(""); } }}>{label}</button>)}
      </nav>
      {tab === "gantt" ? <section className="pi-panel"><Timeline tasks={item.tasks} /></section>
      : tab === "docs" ? <section className="pi-panel">
        <h2>Documentation</h2>
        {!item.project_id ? <p>Vincula un proyecto en «Editar» para usar su documentación.</p> :
          <><a href={`/projects/${item.project_id}`}>Abrir documentación en el proyecto</a>
          {docs === null ? (!error && <p>Cargando documentos…</p>) : docs.length ?
            <ul>{docs.map((doc) => <li key={doc.id}><a href={`/projects/${item.project_id}/docs/${doc.id}`}>{doc.title}</a></li>)}</ul> :
            <p>El proyecto todavía no tiene documentos.</p>}</>}
      </section> : <section className="pi-panel">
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
            <td>{task.direct ? <button type="button" disabled={busy} aria-label={`Desvincular ${task.key}`}
              onClick={() => void run(async () => { await api.pluginDelete(plugin, `${path}/${item.id}/tasks/${task.id}`); }, "No se pudo desvincular la tarjeta.")}>Desvincular</button> : "Tarea hija"}</td>
          </tr>)}</tbody>
        </table></div> : <p>Añade una épica o tarea de cualquier proyecto por su identificador.</p>}
      </section>}
    </> : items && <>
      <nav className="pi-actions" aria-label="Vistas globales">
        <button aria-pressed={globalView === "initiatives"} onClick={() => setGlobalView("initiatives")}>Iniciativas</button>
        <button aria-pressed={globalView === "work"} onClick={() => setGlobalView("work")}>Todas las tareas</button>
        <button onClick={() => setRegistration(registration === null ? "" : null)}>Registrar proyecto</button>
        <label>Proyecto <select value={projectFilter} onChange={(event) => setProjectFilter(event.target.value)}>
          <option value="">Todos</option>
          {projects.filter((project) => project.initiative).map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
        </select></label>
      </nav>
      {registration !== null && <form className="pi-form pi-panel" onSubmit={(event) => {
        event.preventDefault();
        if (!registration || busy) return;
        void run(async () => { await api.pluginPost(plugin, "/initiative-projects", { project_id: registration }); setRegistration(null); }, "No se pudo registrar el proyecto.");
      }}>
        <label>Proyecto vacío de Paca<select required value={registration} onChange={(event) => setRegistration(event.target.value)}>
          <option value="" disabled>Selecciona un proyecto</option>
          {projects.filter((project) => project.empty && !project.initiative).map((project) =>
            <option key={project.id} value={project.id}>{project.name}</option>)}
        </select></label>
        <p>Una vez registrado, solo admitirá tarjetas Initiative.</p>
        <button className="pi-primary" disabled={busy || !registration}>Registrar como proyecto de iniciativas</button>
      </form>}
      {globalView === "work" ? <section className="pi-panel">
        <h2>Todas las tareas de iniciativas</h2>
        {entries.size ? <div className="pi-table"><table>
          <thead><tr><th>Proyecto</th><th>Tarjeta</th><th>Tipo</th><th>Estado</th><th>Iniciativas</th></tr></thead>
          <tbody>{Array.from(entries.values()).map(({ task, initiatives }) => <tr key={task.id}>
            <td>{task.project}</td><td><a href={`/projects/${task.project_id}/tasks/${task.id}`}>{task.key} · {task.title}</a></td>
            <td>{task.type || "—"}</td><td>{task.status || "—"}</td>
            <td><div className="pi-actions">{initiatives.map((initiative) => <button key={initiative.id} className="pi-title"
              onClick={() => { setSelected(initiative.id); setTab("summary"); setKey(""); setError(""); }}>{initiativeLabel(initiative)}</button>)}</div></td>
          </tr>)}</tbody>
        </table></div> : <p>Aún no hay tareas vinculadas a iniciativas.</p>}
      </section> : <>
      <div className="pi-metrics">
        <div className="pi-panel"><strong>{active.length}</strong><span>En marcha</span></div>
        <div className="pi-panel"><strong>{activeProjects.size}</strong><span>Proyectos con trabajo en marcha</span></div>
      </div>
      <div className="pi-filter"><label>Mostrar <select value={filter} onChange={(e) => setFilter(e.target.value as State | "all")}>
        <option value="all">Todas</option>
        {Object.entries(states).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select></label></div>
      {visible.length ? <div className="pi-cards">{visible.map((candidate) => {
        const deliveries = candidate.tasks.filter((t) => t.direct);
        const done = deliveries.filter((t) => t.done).length;
        const projects = [...new Set(candidate.tasks.map((t) => t.project))];
        return <article className="pi-panel" key={candidate.id}>
          <span className="pi-pill">{states[candidate.state]}</span> <span className="pi-pill">{priorityLabel(candidate.importance)}</span>
          <h2><button className="pi-title" onClick={() => { setSelected(candidate.id); setTab("summary"); setKey(""); setError(""); }}>{initiativeLabel(candidate)}</button></h2>
          <p className="pi-summary">{candidate.goal}</p>
          <div className="pi-projects">{projects.map((name) => <span className="pi-pill" key={name}>{name}</span>)}</div>
          {!!deliveries.length && <progress aria-label="Entregas cerradas" max={deliveries.length} value={done} />}
          <p>{done} de {deliveries.length} entregas cerradas</p>
        </article>;
      })}</div> : <p className="pi-panel">No hay iniciativas en esta vista. Puedes crear una o cambiar el filtro.</p>}
    </>}</>}
  </main>;
}
