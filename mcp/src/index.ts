/**
 * MCP tools for the Initiatives plugin.
 *
 * The Paca MCP server imports this bundle as a data: URL, so it must stay a
 * single self-contained ES module: no runtime dependencies, no relative imports.
 * Every call goes through the plugin's own backend routes under
 * /api/v1/plugins/<pluginId>/ with the MCP server's API key.
 */

export interface PluginMCPContext {
	pluginId: string;
	baseURL: string;
	apiKey: string;
}

export interface ToolResult {
	content: Array<{ type: "text"; text: string }>;
	isError?: boolean;
}

interface Tool {
	name: string;
	description: string;
	inputSchema: {
		type: "object";
		properties: Record<string, unknown>;
		required?: string[];
		additionalProperties?: boolean;
	};
}

interface LinkedTask {
	id: string;
	project_id: string;
	project: string;
	key: string;
	title: string;
	type: string;
	status: string;
	done: boolean;
	start_date: string;
	due_date: string;
	direct: boolean;
}

interface Initiative {
	id: string;
	key: string;
	title: string;
	goal: string;
	state: string;
	project_id: string;
	importance: number;
	tasks: LinkedTask[];
}

interface InitiativeProject {
	id: string;
	name: string;
	initiative: boolean;
	empty: boolean;
}

const STATES = ["draft", "active", "paused", "done"] as const;

// Paca v0.22.1 importance buckets, the same ones the plugin UI uses.
const PRIORITIES = [
	{ name: "none", minimum: 0, value: 0 },
	{ name: "low", minimum: 1, value: 10 },
	{ name: "medium", minimum: 20, value: 35 },
	{ name: "high", minimum: 50, value: 75 },
	{ name: "critical", minimum: 100, value: 150 },
] as const;
const PRIORITY_NAMES = PRIORITIES.map((p) => p.name);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_TASK_KEYS = 50;

export class UserError extends Error {}

class ApiError extends Error {
	status: number;
	constructor(status: number, message: string) {
		super(message);
		this.status = status;
	}
}

// ── API access ───────────────────────────────────────────────────────────────

function apiRoot(baseURL: string): string {
	return `${baseURL.replace(/\/+$/, "").replace(/\/api\/v1$/, "")}/api/v1`;
}

function messageOf(payload: unknown): string | undefined {
	if (typeof payload === "string") return payload || undefined;
	if (!payload || typeof payload !== "object") return undefined;
	const record = payload as Record<string, unknown>;
	if (typeof record.error === "string") return record.error;
	if (record.error && typeof record.error === "object") {
		const message = (record.error as Record<string, unknown>).message;
		if (typeof message === "string") return message;
	}
	if (typeof record.message === "string") return record.message;
	return undefined;
}

async function call<T>(
	context: PluginMCPContext,
	method: string,
	path: string,
	body?: unknown,
): Promise<T> {
	const url = `${apiRoot(context.baseURL)}/plugins/${encodeURIComponent(context.pluginId)}${path}`;
	const response = await fetch(url, {
		method,
		headers: { "Content-Type": "application/json", "X-API-Key": context.apiKey },
		body: body === undefined ? undefined : JSON.stringify(body),
	});
	const text = await response.text();
	let payload: unknown = text;
	try {
		payload = text ? JSON.parse(text) : null;
	} catch {
		// keep the raw text for the error message
	}
	if (!response.ok) {
		throw new ApiError(response.status, messageOf(payload) ?? `${response.status} ${response.statusText}`);
	}
	if (payload && typeof payload === "object" && "data" in payload) {
		return (payload as { data: T }).data;
	}
	return payload as T;
}

const listInitiatives = (context: PluginMCPContext) =>
	call<Initiative[]>(context, "GET", "/initiatives");

// After a write has succeeded, a failing read must not turn the result into an
// error: the client would retry and, for a creation, duplicate the initiative.
async function reread(context: PluginMCPContext, id: string): Promise<Initiative | undefined> {
	try {
		return (await listInitiatives(context)).find((item) => item.id === id);
	} catch {
		return undefined;
	}
}

// ── Argument helpers ─────────────────────────────────────────────────────────

function text(args: Record<string, unknown>, name: string, required = true): string | undefined {
	const value = args[name];
	if (value === undefined || value === null || value === "") {
		if (required) throw new UserError(`"${name}" is required.`);
		return undefined;
	}
	if (typeof value !== "string") throw new UserError(`"${name}" must be a string.`);
	return value;
}

function state(args: Record<string, unknown>, required: boolean): string | undefined {
	const value = text(args, "state", required);
	if (value === undefined) return undefined;
	if (!(STATES as readonly string[]).includes(value)) {
		throw new UserError(`"state" must be one of: ${STATES.join(", ")}.`);
	}
	return value;
}

function priority(args: Record<string, unknown>): number | undefined {
	const value = text(args, "priority", false);
	if (value === undefined) return undefined;
	const match = PRIORITIES.find((p) => p.name === value.toLowerCase());
	if (!match) throw new UserError(`"priority" must be one of: ${PRIORITY_NAMES.join(", ")}.`);
	return match.value;
}

function taskKeys(args: Record<string, unknown>): string[] {
	const value = args.task_keys;
	if (!Array.isArray(value) || value.length === 0) {
		throw new UserError(`"task_keys" must be a non-empty list such as ["CRM-12"].`);
	}
	if (value.length > MAX_TASK_KEYS) throw new UserError(`At most ${MAX_TASK_KEYS} task keys per call.`);
	const keys = value.map((key) => {
		if (typeof key !== "string" || !key.trim()) throw new UserError(`Every task key must be a string such as "CRM-12".`);
		return key.trim().toUpperCase();
	});
	return [...new Set(keys)];
}

export function priorityName(importance: number): string {
	for (let index = PRIORITIES.length - 1; index > 0; index--) {
		if (importance >= PRIORITIES[index].minimum) return PRIORITIES[index].name;
	}
	return "none";
}

function findInitiative(items: Initiative[], reference: string): Initiative {
	const wanted = reference.trim();
	if (!wanted) throw new UserError(`"initiative" is required.`);
	const found = UUID.test(wanted)
		? items.find((item) => item.id.toLowerCase() === wanted.toLowerCase())
		: items.find((item) => item.key !== "" && item.key.toUpperCase() === wanted.toUpperCase());
	if (!found) {
		const keys = items.map((item) => item.key).filter(Boolean).join(", ") || "none";
		throw new UserError(`Initiative "${reference}" not found. Existing initiatives: ${keys}.`);
	}
	return found;
}

async function loadInitiative(context: PluginMCPContext, args: Record<string, unknown>): Promise<Initiative> {
	return findInitiative(await listInitiatives(context), text(args, "initiative") as string);
}

// ── Output ───────────────────────────────────────────────────────────────────

function summary(item: Initiative) {
	const direct = item.tasks.filter((task) => task.direct);
	return {
		key: item.key,
		id: item.id,
		title: item.title,
		state: item.state,
		priority: priorityName(item.importance),
		linked_tasks: direct.map((task) => task.key),
		descendant_tasks: item.tasks.length - direct.length,
	};
}

function taskView(task: LinkedTask) {
	return {
		key: task.key,
		title: task.title,
		type: task.type,
		project: task.project,
		status: task.status,
		done: task.done,
		start_date: task.start_date || null,
		due_date: task.due_date || null,
		linked: task.direct ? "direct" : "through a linked parent",
	};
}

function detail(item: Initiative) {
	return {
		key: item.key,
		id: item.id,
		project_id: item.project_id,
		title: item.title,
		state: item.state,
		priority: priorityName(item.importance),
		goal: item.goal,
		tasks: item.tasks.map(taskView),
	};
}

const json = (value: unknown): ToolResult => ({
	content: [{ type: "text", text: JSON.stringify(value, null, 2) }],
});

const failure = (message: string): ToolResult => ({
	content: [{ type: "text", text: message }],
	isError: true,
});

// ── Tools ────────────────────────────────────────────────────────────────────

const initiativeArg = {
	type: "string",
	description: "Initiative key such as JUS-1, or its UUID.",
};
const taskKeysArg = {
	type: "array",
	items: { type: "string" },
	minItems: 1,
	maxItems: MAX_TASK_KEYS,
	description: "Paca task keys such as CRM-12 (Epics or Tasks in work projects).",
};
const priorityArg = {
	type: "string",
	enum: PRIORITY_NAMES,
	description: "Initiative priority on Paca's scale.",
};

export const tools: Tool[] = [
	{
		name: "initiatives_list",
		description:
			"List the initiatives of the portfolio (keys such as JUS-1) with state, priority and directly linked task keys. Initiatives are measurable goals that link Epics and Tasks across Paca projects.",
		inputSchema: {
			type: "object",
			properties: {
				state: { type: "string", enum: [...STATES], description: "Only initiatives in this state." },
				include_goal: { type: "boolean", description: "Include each initiative's full goal text (default false)." },
			},
			additionalProperties: false,
		},
	},
	{
		name: "initiatives_get",
		description:
			"Read one initiative: goal, state, priority, every linked task and descendant with its status and dates, and the documents of its initiative project.",
		inputSchema: {
			type: "object",
			properties: { initiative: initiativeArg },
			required: ["initiative"],
			additionalProperties: false,
		},
	},
	{
		name: "initiatives_create",
		description:
			"Create an initiative in an initiative project. Returns its new key. The project may be omitted when the instance has a single initiative project.",
		inputSchema: {
			type: "object",
			properties: {
				title: { type: "string", description: "Title, 160 characters at most." },
				goal: { type: "string", description: "Measurable goal: indicator, how and where it is measured, baseline, target and deadline. 4000 characters at most." },
				state: { type: "string", enum: [...STATES], description: "Initial state (default draft)." },
				priority: priorityArg,
				project_id: { type: "string", description: "UUID of the initiative project (optional when there is only one)." },
			},
			required: ["title", "goal"],
			additionalProperties: false,
		},
	},
	{
		name: "initiatives_update",
		description:
			"Change an initiative's title, goal, state or priority. Fields that are omitted keep their current value. Read the initiative first and keep what still applies.",
		inputSchema: {
			type: "object",
			properties: {
				initiative: initiativeArg,
				title: { type: "string", description: "New title, 160 characters at most." },
				goal: { type: "string", description: "New goal text, replacing the whole goal. 4000 characters at most." },
				state: { type: "string", enum: [...STATES], description: "New state." },
				priority: priorityArg,
			},
			required: ["initiative"],
			additionalProperties: false,
		},
	},
	{
		name: "initiatives_link_tasks",
		description:
			"Link Epics or Tasks to an initiative by key. Their descendants count as initiative work automatically. Linking an already linked task changes nothing.",
		inputSchema: {
			type: "object",
			properties: { initiative: initiativeArg, task_keys: taskKeysArg },
			required: ["initiative", "task_keys"],
			additionalProperties: false,
		},
	},
	{
		name: "initiatives_unlink_tasks",
		description:
			"Remove direct links between an initiative and tasks. The tasks themselves are not changed. A task that only appears through a linked parent cannot be unlinked on its own.",
		inputSchema: {
			type: "object",
			properties: { initiative: initiativeArg, task_keys: taskKeysArg },
			required: ["initiative", "task_keys"],
			additionalProperties: false,
		},
	},
	{
		name: "initiatives_delete",
		description:
			"Permanently delete an initiative and its task links. Linked tasks are not changed and the key is never reused. Only when the owner asks for it. Pass the initiative key again in confirm.",
		inputSchema: {
			type: "object",
			properties: {
				initiative: initiativeArg,
				confirm: { type: "string", description: "The initiative key again (for example JUS-3), or its UUID." },
			},
			required: ["initiative", "confirm"],
			additionalProperties: false,
		},
	},
];

async function listTool(args: Record<string, unknown>, context: PluginMCPContext): Promise<ToolResult> {
	const wanted = state(args, false);
	const includeGoal = args.include_goal === true;
	const items = (await listInitiatives(context)).filter((item) => !wanted || item.state === wanted);
	return json(items.map((item) => (includeGoal ? { ...summary(item), goal: item.goal } : summary(item))));
}

async function getTool(args: Record<string, unknown>, context: PluginMCPContext): Promise<ToolResult> {
	const item = await loadInitiative(context, args);
	const documents = await call<Array<{ id: string; title: string }>>(
		context,
		"GET",
		`/initiatives/${item.id}/docs`,
	);
	return json({ ...detail(item), documents });
}

async function createTool(args: Record<string, unknown>, context: PluginMCPContext): Promise<ToolResult> {
	const title = text(args, "title") as string;
	const goal = text(args, "goal") as string;
	const initialState = state(args, false) ?? "draft";
	const importance = priority(args);
	const projects = (await call<InitiativeProject[]>(context, "GET", "/initiative-projects")).filter(
		(project) => project.initiative,
	);
	let projectID = text(args, "project_id", false);
	if (projectID === undefined) {
		if (projects.length !== 1) {
			const options = projects.map((project) => `${project.name} (${project.id})`).join(", ") || "none";
			throw new UserError(`Choose "project_id". Initiative projects: ${options}.`);
		}
		projectID = projects[0].id;
	} else if (!projects.some((project) => project.id === projectID)) {
		throw new UserError(`"${projectID}" is not an initiative project.`);
	}
	const body: Record<string, unknown> = { title, goal, state: initialState, project_id: projectID };
	if (importance !== undefined) body.importance = importance;
	const created = await call<{ id: string }>(context, "POST", "/initiatives", body);
	const item = await reread(context, created.id);
	return json(item ? summary(item) : { id: created.id, created: true, note: "Created. Use initiatives_list to see its key." });
}

async function updateTool(args: Record<string, unknown>, context: PluginMCPContext): Promise<ToolResult> {
	const changes = {
		title: text(args, "title", false),
		goal: text(args, "goal", false),
		state: state(args, false),
		importance: priority(args),
	};
	if (Object.values(changes).every((value) => value === undefined)) {
		throw new UserError("Nothing to change: pass title, goal, state or priority.");
	}
	const current = await loadInitiative(context, args);
	if (!current.project_id) {
		throw new UserError("This initiative predates initiative projects. Attach it to one in the web UI first.");
	}
	const body: Record<string, unknown> = {
		title: changes.title ?? current.title,
		goal: changes.goal ?? current.goal,
		state: changes.state ?? current.state,
		project_id: current.project_id,
	};
	// The backend keeps the stored importance when the field is omitted.
	if (changes.importance !== undefined) body.importance = changes.importance;
	await call(context, "PATCH", `/initiatives/${current.id}`, body);
	const updated = await reread(context, current.id);
	return json(updated ? detail(updated) : { key: current.key, id: current.id, updated: true });
}

async function linkTool(args: Record<string, unknown>, context: PluginMCPContext): Promise<ToolResult> {
	const keys = taskKeys(args);
	const item = await loadInitiative(context, args);
	const results: Array<{ key: string; result: string }> = [];
	for (const key of keys) {
		try {
			await call(context, "POST", `/initiatives/${item.id}/tasks`, { key });
			results.push({ key, result: "linked" });
		} catch (error) {
			results.push({ key, result: `not linked: ${error instanceof Error ? error.message : String(error)}` });
		}
	}
	const result = json({ initiative: item.key, results });
	return results.some((entry) => entry.result !== "linked") ? { ...result, isError: true } : result;
}

async function unlinkTool(args: Record<string, unknown>, context: PluginMCPContext): Promise<ToolResult> {
	const keys = taskKeys(args);
	const item = await loadInitiative(context, args);
	const results: Array<{ key: string; result: string }> = [];
	for (const key of keys) {
		const matches = item.tasks.filter((task) => task.key.toUpperCase() === key);
		const direct = matches.find((task) => task.direct);
		if (!direct) {
			results.push({
				key,
				result: matches.length > 0
					? "not unlinked: it only appears through a linked parent; unlink the parent instead"
					: "not unlinked: it is not linked to this initiative",
			});
			continue;
		}
		try {
			await call(context, "DELETE", `/initiatives/${item.id}/tasks/${direct.id}`);
			results.push({ key, result: "unlinked" });
		} catch (error) {
			results.push({ key, result: `not unlinked: ${error instanceof Error ? error.message : String(error)}` });
		}
	}
	const result = json({ initiative: item.key, results });
	return results.some((entry) => entry.result !== "unlinked") ? { ...result, isError: true } : result;
}

async function deleteTool(args: Record<string, unknown>, context: PluginMCPContext): Promise<ToolResult> {
	const confirm = (text(args, "confirm") as string).trim().toLowerCase();
	const item = await loadInitiative(context, args);
	if (confirm !== item.id.toLowerCase() && (!item.key || confirm !== item.key.toLowerCase())) {
		throw new UserError(`Not deleted: "confirm" must be the initiative key${item.key ? ` ${item.key}` : ""} or its UUID ${item.id}.`);
	}
	await call(context, "DELETE", `/initiatives/${item.id}`);
	return json({
		deleted: item.key,
		title: item.title,
		unlinked_tasks: item.tasks.filter((task) => task.direct).map((task) => task.key),
	});
}

const handlers: Record<
	string,
	(args: Record<string, unknown>, context: PluginMCPContext) => Promise<ToolResult>
> = {
	initiatives_list: listTool,
	initiatives_get: getTool,
	initiatives_create: createTool,
	initiatives_update: updateTool,
	initiatives_link_tasks: linkTool,
	initiatives_unlink_tasks: unlinkTool,
	initiatives_delete: deleteTool,
};

export async function handleToolCall(
	name: string,
	args: Record<string, unknown>,
	context: PluginMCPContext,
): Promise<ToolResult> {
	const handler = handlers[name];
	if (!handler) return failure(`Unknown tool: ${name}`);
	try {
		return await handler(args ?? {}, context);
	} catch (error) {
		if (error instanceof UserError) return failure(error.message);
		if (error instanceof ApiError) return failure(`Paca answered ${error.status}: ${error.message}`);
		return failure(error instanceof Error ? error.message : String(error));
	}
}

// ── Context for core task tools ──────────────────────────────────────────────

const canonical = (uuid: string) => uuid.replace(/[^0-9a-f]/gi, "").toLowerCase();

function taskMatcher(toolId: string, args: Record<string, unknown>): ((task: LinkedTask) => boolean) | null {
	if (toolId === "get_task" && typeof args.taskId === "string") {
		const id = canonical(args.taskId);
		return (task) => canonical(task.id) === id;
	}
	if (
		toolId === "get_task_by_number" &&
		typeof args.projectId === "string" &&
		(typeof args.taskNumber === "number" || typeof args.taskNumber === "string")
	) {
		const projectID = canonical(args.projectId);
		const number = String(args.taskNumber).trim();
		return (task) =>
			canonical(task.project_id) === projectID && task.key.slice(task.key.lastIndexOf("-") + 1) === number;
	}
	return null;
}

export async function getToolContext(
	toolId: string,
	args: Record<string, unknown>,
	context: PluginMCPContext,
): Promise<string | null> {
	const matches = taskMatcher(toolId, args ?? {});
	if (!matches) return null;
	const lines: string[] = [];
	for (const item of await listInitiatives(context)) {
		const linked = item.tasks.filter(matches);
		if (linked.length === 0) continue;
		const how = linked.some((task) => task.direct) ? "linked directly" : "through a linked parent";
		lines.push(`- ${item.key} · ${item.title} (${item.state}, ${how})`);
	}
	return lines.length > 0 ? `## Initiatives\n\n${lines.join("\n")}` : null;
}

export default { tools, handleToolCall, getToolContext };
