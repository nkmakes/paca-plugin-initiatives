import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import entry, { getToolContext, handleToolCall, priorityName, tools } from "./index.ts";

const context = { pluginId: "com.nkmakes.initiatives", baseURL: "http://paca.test", apiKey: "secret" };
const PROJECT = "11111111-1111-4111-8111-111111111111";
const WORK = "22222222-2222-4222-8222-222222222222";
const J1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const J2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const T12 = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const T13 = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

const task = (id: string, key: string, direct: boolean) => ({
	id, project_id: WORK, project: "CRM", key, title: `Task ${key}`, type: "Task",
	status: "Backlog", done: false, start_date: "", due_date: "", direct,
});

function portfolio() {
	return [
		{ id: J1, key: "JUS-1", title: "First", goal: "Goal one", state: "active", project_id: PROJECT, importance: 150, tasks: [task(T12, "CRM-12", true), task(T13, "CRM-13", false)] },
		{ id: J2, key: "JUS-2", title: "Second", goal: "Goal two", state: "draft", project_id: PROJECT, importance: 0, tasks: [] },
	];
}

type Call = { method: string; path: string; body: unknown; headers: Record<string, string> };
type Route = (method: string, path: string, body: unknown) => { status?: number; body: unknown } | undefined;

let calls: Call[] = [];
let route: Route;
const realFetch = globalThis.fetch;

beforeEach(() => {
	calls = [];
	route = (method, path) => {
		if (method === "GET" && path === "/initiatives") return { body: { success: true, data: portfolio() } };
		return undefined;
	};
	globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
		const url = new URL(String(input));
		const prefix = "/api/v1/plugins/com.nkmakes.initiatives";
		assert.ok(url.pathname.startsWith(prefix), `unexpected URL ${url}`);
		const path = url.pathname.slice(prefix.length);
		const method = init?.method ?? "GET";
		const body = init?.body ? JSON.parse(String(init.body)) : undefined;
		calls.push({ method, path, body, headers: init?.headers as Record<string, string> });
		const reply = route(method, path, body) ?? { status: 404, body: { error: `no handler for ${method} ${path}` } };
		return new Response(JSON.stringify(reply.body), { status: reply.status ?? 200 });
	}) as typeof fetch;
});

afterEach(() => {
	globalThis.fetch = realFetch;
});

const parse = (result: { content: Array<{ text: string }> }) => JSON.parse(result.content[0].text);
const writes = () => calls.filter((c) => c.method !== "GET");

describe("module shape", () => {
	it("exports the PluginMCPEntry contract with prefixed tool names", () => {
		assert.equal(entry.tools, tools);
		assert.equal(typeof entry.handleToolCall, "function");
		assert.equal(typeof entry.getToolContext, "function");
		for (const tool of tools) assert.match(tool.name, /^initiatives_[a-z_]+$/);
	});

	it("maps importance to Paca priority buckets", () => {
		assert.deepEqual([0, 1, 19, 20, 49, 50, 99, 100, 150].map(priorityName),
			["none", "low", "low", "medium", "medium", "high", "high", "critical", "critical"]);
	});
});

describe("initiatives_list", () => {
	it("calls the plugin route with the API key and summarises", async () => {
		const result = await handleToolCall("initiatives_list", {}, { ...context, baseURL: "http://paca.test/api/v1/" });
		assert.equal(result.isError, undefined);
		assert.equal(calls[0].headers["X-API-Key"], "secret");
		assert.deepEqual(parse(result)[0], {
			key: "JUS-1", id: J1, title: "First", state: "active", priority: "critical",
			linked_tasks: ["CRM-12"], descendant_tasks: 1,
		});
	});

	it("filters by state and can include the goal", async () => {
		const result = parse(await handleToolCall("initiatives_list", { state: "draft", include_goal: true }, context));
		assert.equal(result.length, 1);
		assert.equal(result[0].key, "JUS-2");
		assert.equal(result[0].goal, "Goal two");
	});

	it("rejects an unknown state", async () => {
		const result = await handleToolCall("initiatives_list", { state: "closed" }, context);
		assert.equal(result.isError, true);
	});
});

describe("initiatives_get", () => {
	it("finds by key regardless of case and adds documents", async () => {
		const base = route;
		route = (method, path, body) =>
			path === `/initiatives/${J1}/docs` ? { body: { success: true, data: [{ id: "d1", title: "Map" }] } } : base(method, path, body);
		const result = parse(await handleToolCall("initiatives_get", { initiative: "jus-1" }, context));
		assert.equal(result.goal, "Goal one");
		assert.deepEqual(result.documents, [{ id: "d1", title: "Map" }]);
		assert.equal(result.tasks[1].linked, "through a linked parent");
	});

	it("lists the existing keys when the initiative does not exist", async () => {
		const result = await handleToolCall("initiatives_get", { initiative: "JUS-9" }, context);
		assert.equal(result.isError, true);
		assert.match(result.content[0].text, /JUS-1, JUS-2/);
	});
});

describe("initiatives_create", () => {
	it("uses the only initiative project and maps the priority", async () => {
		const base = route;
		route = (method, path, body) => {
			if (path === "/initiative-projects") return { body: { success: true, data: [{ id: PROJECT, name: "Justiciae", initiative: true, empty: true }, { id: WORK, name: "CRM", initiative: false, empty: false }] } };
			if (method === "POST" && path === "/initiatives") return { status: 201, body: { success: true, data: { id: J2 } } };
			return base(method, path, body);
		};
		const result = parse(await handleToolCall("initiatives_create", { title: "Second", goal: "Goal two", priority: "high" }, context));
		assert.deepEqual(writes()[0].body, { title: "Second", goal: "Goal two", state: "draft", project_id: PROJECT, importance: 75 });
		assert.equal(result.key, "JUS-2");
	});

	it("keeps a confirmed creation even if the follow-up read fails", async () => {
		route = (method, path) => {
			if (path === "/initiative-projects") return { body: { success: true, data: [{ id: PROJECT, name: "Justiciae", initiative: true, empty: true }] } };
			if (method === "POST") return { status: 201, body: { success: true, data: { id: J2 } } };
			return { status: 503, body: { error: "unavailable" } };
		};
		const result = await handleToolCall("initiatives_create", { title: "T", goal: "G" }, context);
		assert.equal(result.isError, undefined);
		assert.equal(parse(result).id, J2);
		assert.equal(writes().length, 1);
	});

	it("asks for the project when there are several", async () => {
		route = () => ({ body: { success: true, data: [{ id: PROJECT, name: "A", initiative: true, empty: true }, { id: WORK, name: "B", initiative: true, empty: true }] } });
		const result = await handleToolCall("initiatives_create", { title: "T", goal: "G" }, context);
		assert.equal(result.isError, true);
		assert.match(result.content[0].text, /project_id/);
		assert.equal(writes().length, 0);
	});
});

describe("initiatives_update", () => {
	it("keeps omitted fields and leaves importance out", async () => {
		const base = route;
		route = (method, path, body) => (method === "PATCH" ? { body: { success: true, data: true } } : base(method, path, body));
		await handleToolCall("initiatives_update", { initiative: "JUS-1", title: "Renamed" }, context);
		assert.deepEqual(writes()[0], {
			method: "PATCH", path: `/initiatives/${J1}`, headers: writes()[0].headers,
			body: { title: "Renamed", goal: "Goal one", state: "active", project_id: PROJECT },
		});
	});

	it("sends the priority when given", async () => {
		const base = route;
		route = (method, path, body) => (method === "PATCH" ? { body: { success: true, data: true } } : base(method, path, body));
		await handleToolCall("initiatives_update", { initiative: "JUS-2", priority: "medium", state: "active" }, context);
		assert.deepEqual(writes()[0].body, { title: "Second", goal: "Goal two", state: "active", project_id: PROJECT, importance: 35 });
	});

	it("leaves an old initiative without a project to the web UI", async () => {
		const orphan = { id: J2, key: "", title: "Old", goal: "Old goal", state: "draft", project_id: "", importance: 0, tasks: [] };
		route = () => ({ body: { success: true, data: [orphan] } });
		const result = await handleToolCall("initiatives_update", { initiative: J2, title: "New" }, context);
		assert.equal(result.isError, true);
		assert.equal(writes().length, 0);
	});

	it("never resolves a blank reference to an initiative without key", async () => {
		const orphan = { id: J2, key: "", title: "Old", goal: "Old goal", state: "draft", project_id: "", importance: 0, tasks: [] };
		route = () => ({ body: { success: true, data: [orphan] } });
		for (const initiative of [" ", ""]) {
			const result = await handleToolCall("initiatives_delete", { initiative, confirm: " " }, context);
			assert.equal(result.isError, true);
		}
		assert.equal(writes().length, 0);
	});

	it("refuses an empty change", async () => {
		const result = await handleToolCall("initiatives_update", { initiative: "JUS-1" }, context);
		assert.equal(result.isError, true);
		assert.equal(calls.length, 0);
	});

	it("reports the backend error", async () => {
		const base = route;
		route = (method, path, body) => (method === "PATCH" ? { status: 400, body: { error: "Title and objective are required" } } : base(method, path, body));
		const result = await handleToolCall("initiatives_update", { initiative: "JUS-1", goal: "x" }, context);
		assert.equal(result.isError, true);
		assert.match(result.content[0].text, /400: Title and objective are required/);
	});
});

describe("initiatives_link_tasks", () => {
	it("links each distinct key and flags partial failures", async () => {
		const base = route;
		route = (method, path, body) => {
			if (method === "POST") {
				return (body as { key: string }).key === "CRM-99"
					? { status: 404, body: { error: "Choose an Epic or Task in a work project" } }
					: { body: { success: true, data: true } };
			}
			return base(method, path, body);
		};
		const result = await handleToolCall("initiatives_link_tasks", { initiative: "JUS-2", task_keys: ["crm-5", "CRM-5", "CRM-99"] }, context);
		assert.equal(result.isError, true);
		assert.deepEqual(writes().map((c) => c.body), [{ key: "CRM-5" }, { key: "CRM-99" }]);
		assert.equal(parse(result).results[0].result, "linked");
	});
});

describe("initiatives_unlink_tasks", () => {
	it("unlinks direct links by task UUID and explains the others", async () => {
		const base = route;
		route = (method, path, body) => (method === "DELETE" ? { body: { success: true, data: true } } : base(method, path, body));
		const result = await handleToolCall("initiatives_unlink_tasks", { initiative: "JUS-1", task_keys: ["CRM-12", "CRM-13", "CRM-77"] }, context);
		assert.deepEqual(writes().map((c) => c.path), [`/initiatives/${J1}/tasks/${T12}`]);
		const results = parse(result).results;
		assert.equal(results[0].result, "unlinked");
		assert.match(results[1].result, /linked parent/);
		assert.match(results[2].result, /not linked/);
		assert.equal(result.isError, true);
	});
});

describe("initiatives_delete", () => {
	it("requires the key as confirmation", async () => {
		const result = await handleToolCall("initiatives_delete", { initiative: "JUS-1", confirm: "JUS-2" }, context);
		assert.equal(result.isError, true);
		assert.equal(writes().length, 0);
	});

	it("accepts the UUID as confirmation", async () => {
		const base = route;
		route = (method, path, body) => (method === "DELETE" ? { body: { success: true, data: true } } : base(method, path, body));
		await handleToolCall("initiatives_delete", { initiative: "JUS-2", confirm: J2.toUpperCase() }, context);
		assert.deepEqual(writes().map((c) => c.path), [`/initiatives/${J2}`]);
	});

	it("reports a refusal from the backend", async () => {
		const base = route;
		route = (method, path, body) => (method === "DELETE" ? { status: 409, body: { error: "Saved views filter by this initiative: Dashboard" } } : base(method, path, body));
		const result = await handleToolCall("initiatives_delete", { initiative: "JUS-1", confirm: "JUS-1" }, context);
		assert.equal(result.isError, true);
		assert.match(result.content[0].text, /409: Saved views/);
	});

	it("deletes when confirmed", async () => {
		const base = route;
		route = (method, path, body) => (method === "DELETE" ? { body: { success: true, data: true } } : base(method, path, body));
		const result = parse(await handleToolCall("initiatives_delete", { initiative: J1, confirm: "jus-1" }, context));
		assert.deepEqual(writes().map((c) => `${c.method} ${c.path}`), [`DELETE /initiatives/${J1}`]);
		assert.deepEqual(result, { deleted: "JUS-1", title: "First", unlinked_tasks: ["CRM-12"] });
	});
});

describe("getToolContext", () => {
	it("names the initiatives of a task read by id", async () => {
		const text = await getToolContext("get_task", { projectId: WORK, taskId: T13.toUpperCase() }, context);
		assert.equal(text, "## Initiatives\n\n- JUS-1 · First (active, through a linked parent)");
	});

	it("matches a task id written without dashes", async () => {
		const text = await getToolContext("get_task", { projectId: WORK, taskId: T12.replaceAll("-", "") }, context);
		assert.match(text ?? "", /JUS-1/);
	});

	it("matches a task read by number", async () => {
		const text = await getToolContext("get_task_by_number", { projectId: WORK, taskNumber: 12 }, context);
		assert.equal(text, "## Initiatives\n\n- JUS-1 · First (active, linked directly)");
	});

	it("adds nothing for unlinked tasks or other tools", async () => {
		assert.equal(await getToolContext("get_task_by_number", { projectId: WORK, taskNumber: 1 }, context), null);
		assert.equal(await getToolContext("get_task_by_number", { projectId: PROJECT, taskNumber: 12 }, context), null);
		const before = calls.length;
		assert.equal(await getToolContext("list_tasks", { projectId: WORK }, context), null);
		assert.equal(calls.length, before);
	});
});

describe("handleToolCall", () => {
	it("rejects unknown tools", async () => {
		const result = await handleToolCall("initiatives_nope", {}, context);
		assert.equal(result.isError, true);
	});
});
