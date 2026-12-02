# Initiatives for Paca

A global dashboard for business initiatives above project work. An initiative has its own objective and state and is backed by one native Paca project. Paca stores its documentation in that project. Link existing Paca epics or tasks by their project key (for example `WEB-12` and `CRM-8`). The portfolio shows the projects involved and the number of directly linked cards whose Paca status belongs to the done category. Open a card from the initiative to manage its children and status in Paca.

## Usage

Open **Administration → Initiatives**. Create or choose a Paca project, then register it once as a draft or active initiative. Open the initiative and add keys under **Entregas vinculadas**. **Gantt** reads the original task dates across the linked projects. **Documentation** lists the native documents from the initiative project and opens them in Paca. The first screen defaults to active initiatives. Use the state filter to find drafts, paused initiatives, and closed initiatives. Unlinking removes the association and preserves the original card. The project association and links are stored in the plugin database schema. Existing initiatives without a project can be assigned one from Edit. If the project is deleted, the initiative is retained without a project. No native Paca hierarchy is changed.

This release requires Paca v0.22.1 and the global `plugins:write` permission. Treat access as instance-wide administration: the dashboard displays linked task metadata across projects. An installation with ordinary project-scoped users should keep the dashboard restricted to administrators.

## Build and install

Build the frontend with Node.js and the backend with Go 1.24 or newer:

```sh
(cd frontend && npm ci && npm run build)
(cd backend && GOOS=wasip1 GOARCH=wasm go build -buildmode=c-shared -o backend.wasm .)
```

As with first-party Paca plugins, put `plugin.json`, `backend/backend.wasm`, and the contents of `backend/migrations/` in the backend plugin store at `com.nkmakes.initiatives/`. Put the contents of `frontend/dist/` at the same path in the frontend plugin store. Register the manifest using Paca's local plugin installer or the admin plugins API. Keep the instance's plugin stores on persistent volumes.

The data model and UI are original to this repository. Packaging follows the [Paca dashboard plugin](https://github.com/Paca-AI/paca-plugin-dashboard) and the [Paca plugin developer guide](https://github.com/Paca-AI/paca/blob/master/docs/plugins/developer-guide.md). The portfolio level takes inspiration from [Jira Plans hierarchy above epics](https://support.atlassian.com/jira-software-cloud/docs/configure-custom-hierarchy-levels-in-advanced-roadmaps/).
