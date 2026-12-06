# Initiatives for Paca

Initiatives is a global portfolio above Paca work projects. It designates an empty native Paca project as an initiative project for documentation and Initiative cards. An initiative project can house multiple Initiatives. Work stays in normal projects with its original keys, dates, and status.

## Usage

1. Create an empty project in Paca. In **Administration → Initiatives → Registrar proyecto**, designate it as an initiative project.
2. Use **Nueva iniciativa** to create an Initiative in that project. Its Documentation tab lists the native documents from the project.
3. Link a native Epic or Task in a work project by its key (for example `WEB-12` or `CRM-8`). The initiative shows directly linked cards and their descendants, and measures delivery progress using the directly linked cards.
4. Open **Todas las tareas** to see a single list of work across initiatives. A work item appears once with all its initiative associations. **Gantt** uses the original dates.

### Identifiers

Initiatives have their own number within the initiative project. The display key combines the project prefix and that number, for example `JUS-1`. Existing initiatives receive numbers in last-update order during the migration. New numbers are allocated atomically and never reused within a project. Links still use the original UUID, so changing a project prefix leaves existing links usable.

### Priority

Initiatives use Paca's task importance scale: none, low, medium, high and critical. Set it in the initiative editor. Initiatives in progress come first, with higher importance first within each group. Linked cards keep their own priority. Existing initiatives start with no priority, and updates that omit importance preserve its current value.

The database rejects native task creation, restore, or transfer into initiative projects. Existing work projects cannot be designated as initiative projects. Paca still shows its native create controls on the project page and can return a generic internal error for rejected actions. Create initiatives in the plugin UI. The classification and links do not replace native parent relationships.

This release requires Paca v0.22.1 and the global `plugins:write` permission. Treat access as instance-wide administration: the dashboard displays linked task metadata across projects. An installation with ordinary project-scoped users should keep the dashboard restricted to administrators.

### Portfolio and project views

Bookmark `/plugin-pages/com.nkmakes.initiatives/initiatives` as the portfolio entry point. This is a plugin page on the Paca origin, independent of the built-in Home page.

In an initiative project's Product Backlog, use **Add view** to create a **Dashboard de iniciativas** or **Gantt de iniciativas**. Name, duplicate, order, and delete views via Paca. **Configurar vista** stores a filter per saved view, by initiative or work project, and lets you show or hide the dashboard's progress and work panels. These are shared settings for that view. Native Paca views and Documentation remain available.

Both custom view types use the original linked tasks and descendants. Dates are read-only and prompts to edit a task open its own project. These views do not depend on the official Dashboard plugin.

### MCP tools

From version 0.7 the plugin adds tools to the Paca MCP server, so an AI client can manage the portfolio without the web UI:

| Tool | What it does |
|---|---|
| `initiatives_list` | Initiatives with state, priority and directly linked task keys. Optional state filter and goal text. |
| `initiatives_get` | One initiative by key (`JUS-1`) or UUID: goal, linked tasks and descendants with status and dates, and the documents of its project. |
| `initiatives_create` | New initiative. The project may be omitted when there is a single initiative project. |
| `initiatives_update` | Title, goal, state or priority. Omitted fields keep their value. |
| `initiatives_link_tasks` / `initiatives_unlink_tasks` | Add or remove direct links by task key. |
| `initiatives_delete` | Delete an initiative and its links. Requires the key or the UUID again in `confirm`. Linked tasks are untouched and the number is never reused. It is refused while a saved view filters by that initiative, because the view would otherwise fall back to every initiative. |

`get_task` and `get_task_by_number` also show the initiatives a task belongs to, directly or through a linked parent. Priorities use Paca's names: none, low, medium, high and critical.

The MCP server loads plugin tools when it starts, so restart MCP clients after installing or upgrading the plugin. The module runs inside the MCP server process with its API key, which needs the global `plugins:write` permission like the UI.

The backend also accepts `DELETE /initiatives/:id`. The web UI has no delete button yet.

Every route refuses anonymous callers and paths under `/projects/:projectId/`. The plugin SDK also matches routes behind that prefix, but Paca's proxy only enforces the middlewares of the paths declared in `plugin.json`, so that variant would otherwise reach the plugin without authentication.

### Database lifecycle

Version 0.3 registers previously attached projects automatically. If any contain native cards, the migration stops and keeps their data. It installs the trigger `nkmakes_initiatives_prevent_native_cards` on `public.tasks`. The trigger stays active when the plugin is disabled. To retire the classification, a database administrator can remove that trigger after taking a backup. Re-enabling the plugin alone does not recreate a manually removed trigger.

## Build and install

Build the frontend with Node.js and the backend with Go 1.24 or newer:

```sh
(cd frontend && npm ci && npm run build)
(cd backend && GOOS=wasip1 GOARCH=wasm go build -buildmode=c-shared -o backend.wasm .)
(cd mcp && npm ci && npm test && npm run build)
```

The MCP tests run TypeScript directly and need Node.js 22.18 or newer. The bundle itself runs on Node.js 20 or newer.

As with first-party Paca plugins, put `plugin.json`, `backend/backend.wasm`, and the contents of `backend/migrations/` in the backend plugin store at `com.nkmakes.initiatives/`. Put the contents of `frontend/dist/` at the same path in the frontend plugin store, and `mcp/dist/mcp.js` at `com.nkmakes.initiatives/mcp.js` in the MCP plugin store (served at `/plugins-mcp/`). Register the manifest using Paca's local plugin installer or the admin plugins API. Keep the instance's plugin stores on persistent volumes.

The data model and UI are original to this repository. Packaging follows the [Paca dashboard plugin](https://github.com/Paca-AI/paca-plugin-dashboard) and the [Paca plugin developer guide](https://github.com/Paca-AI/paca/blob/master/docs/plugins/developer-guide.md). The portfolio level takes inspiration from [Jira Plans hierarchy above epics](https://support.atlassian.com/jira-software-cloud/docs/configure-custom-hierarchy-levels-in-advanced-roadmaps/).
