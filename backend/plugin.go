package main

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"

	plugin "github.com/Paca-AI/plugin-sdk-go"
)

type initiativesPlugin struct {
	db  *plugin.DB
	log *plugin.Logger
}

func (p *initiativesPlugin) Init(ctx *plugin.Context) error {
	p.db, p.log = ctx.DB(), ctx.Log()
	route := func(method, path string, handler plugin.RouteHandler) {
		ctx.Route(method, path, guard(handler))
	}
	route("GET", "/initiatives", p.list)
	route("GET", "/portfolio/:projectId/views/:viewId", p.getView)
	route("PATCH", "/portfolio/:projectId/views/:viewId", p.saveView)
	route("GET", "/initiative-projects", p.projects)
	route("POST", "/initiative-projects", p.registerProject)
	route("GET", "/initiatives/:id/docs", p.docs)
	route("POST", "/initiatives", p.create)
	route("PATCH", "/initiatives/:id", p.update)
	route("DELETE", "/initiatives/:id", p.remove)
	route("POST", "/initiatives/:id/tasks", p.link)
	route("DELETE", "/initiatives/:id/tasks/:taskId", p.unlink)
	return nil
}

// guard only lets through requests that Paca's proxy authorised. The SDK also
// matches every route behind a "/projects/:projectId" prefix, but the proxy
// runs a route's middlewares only for paths declared in plugin.json, so that
// variant reaches the handler without authentication. No route here is
// project-scoped, so the prefix is refused, and anonymous callers too.
func guard(handler plugin.RouteHandler) plugin.RouteHandler {
	return func(req *plugin.Request, res *plugin.Response) {
		if strings.SplitN(strings.Trim(req.Path, "/"), "/", 2)[0] == "projects" {
			res.Error(404, "Not found")
			return
		}
		if req.Caller.UserID == "" {
			res.Error(401, "Authentication required")
			return
		}
		handler(req, res)
	}
}

func (*initiativesPlugin) Shutdown() {}

var (
	uuidPattern    = regexp.MustCompile(`^[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$`)
	taskKeyPattern = regexp.MustCompile(`^([A-Z0-9]{1,10})-([1-9][0-9]{0,18})$`)
)

type initiativeInput struct {
	Title      string `json:"title"`
	Goal       string `json:"goal"`
	State      string `json:"state"`
	ProjectID  string `json:"project_id"`
	Importance *int   `json:"importance"`
}

type linkedTask struct {
	ID        string `json:"id"`
	ProjectID string `json:"project_id"`
	Project   string `json:"project"`
	Key       string `json:"key"`
	Title     string `json:"title"`
	Type      string `json:"type"`
	Status    string `json:"status"`
	Done      bool   `json:"done"`
	Start     string `json:"start_date"`
	Due       string `json:"due_date"`
	Direct    bool   `json:"direct"`
}

type initiative struct {
	ID  string `json:"id"`
	Key string `json:"key"`
	initiativeInput
	Tasks []linkedTask `json:"tasks"`
}

func respond(res *plugin.Response, status int, data any) {
	res.JSON(status, map[string]any{"success": true, "data": data})
}

func (p *initiativesPlugin) fail(res *plugin.Response, err error) {
	p.log.Error("initiatives: " + err.Error())
	res.Error(500, "Could not save or load initiatives")
}

func (p *initiativesPlugin) list(_ *plugin.Request, res *plugin.Response) {
	items, err := p.listInitiatives("")
	if err != nil {
		p.fail(res, err)
		return
	}
	respond(res, 200, items)
}

func (p *initiativesPlugin) listInitiatives(projectID string) ([]initiative, error) {
	rows, err := p.db.Query(`SELECT i.id::text, i.title, i.goal, i.state,
		COALESCE(t.id::text, ''), COALESCE(t.project_id::text, ''), COALESCE(pr.name, ''),
		COALESCE(pr.task_id_prefix || '-' || t.task_number, ''), COALESCE(t.title, ''),
		COALESCE(ty.name, ''), COALESCE(st.name, ''), COALESCE(st.category = 'done', false),
 COALESCE(i.project_id::text, ''), COALESCE(t.start_date::text, ''), COALESCE(t.due_date::text, ''), COALESCE(l.direct, false), i.importance::text, COALESCE(NULLIF(owner.task_id_prefix, '') || '-' || i.initiative_number, '')
		FROM initiatives i LEFT JOIN public.projects owner ON owner.id = i.project_id
 LEFT JOIN initiative_work l ON l.initiative_id = i.id
		LEFT JOIN public.tasks t ON t.id = l.task_id AND t.deleted_at IS NULL
          AND EXISTS (SELECT 1 FROM public.projects live WHERE live.id=t.project_id AND live.deleted_at IS NULL)
		LEFT JOIN public.projects pr ON pr.id = t.project_id
		LEFT JOIN public.task_types ty ON ty.id = t.task_type_id
		LEFT JOIN public.task_statuses st ON st.id = t.status_id
		WHERE ($1 = '' OR i.project_id = NULLIF($1, '')::uuid)
 AND (i.project_id IS NULL OR owner.deleted_at IS NULL)
        ORDER BY (i.state = 'active') DESC, i.importance DESC, i.updated_at DESC, i.id, pr.name, t.task_number`, projectID)
	if err != nil {
		return nil, err
	}
	items := []initiative{}
	index := map[string]int{}
	for _, row := range rows.Rows {
		id := fmt.Sprint(row[0])
		pos, exists := index[id]
		if !exists {
			pos = len(items)
			index[id] = pos
			importance, err := strconv.Atoi(fmt.Sprint(row[16]))
			if err != nil {
				return nil, fmt.Errorf("invalid importance for initiative %s: %w", id, err)
			}
			items = append(items, initiative{
				ID:              id,
				Key:             fmt.Sprint(row[17]),
				initiativeInput: initiativeInput{Title: fmt.Sprint(row[1]), Goal: fmt.Sprint(row[2]), State: fmt.Sprint(row[3]), ProjectID: fmt.Sprint(row[12]), Importance: &importance},
				Tasks:           []linkedTask{},
			})
		}
		if taskID := fmt.Sprint(row[4]); taskID != "" {
			items[pos].Tasks = append(items[pos].Tasks, linkedTask{
				ID: taskID, ProjectID: fmt.Sprint(row[5]), Project: fmt.Sprint(row[6]),
				Key: fmt.Sprint(row[7]), Title: fmt.Sprint(row[8]), Type: fmt.Sprint(row[9]),
				Status: fmt.Sprint(row[10]), Done: fmt.Sprint(row[11]) == "true", Start: fmt.Sprint(row[13]), Due: fmt.Sprint(row[14]), Direct: fmt.Sprint(row[15]) == "true",
			})
		}
	}
	return items, nil
}

func readInput(req *plugin.Request, res *plugin.Response) (initiativeInput, bool) {
	body, err := plugin.JSONBody[initiativeInput](req)
	if err != nil {
		res.Error(400, "Invalid initiative")
		return initiativeInput{}, false
	}
	body.Title, body.Goal = strings.TrimSpace(body.Title), strings.TrimSpace(body.Goal)
	if body.Title == "" || utf8.RuneCountInString(body.Title) > 160 ||
		body.Goal == "" || utf8.RuneCountInString(body.Goal) > 4000 {
		res.Error(400, "Title and objective are required (160 and 4000 characters maximum)")
		return body, false
	}
	if body.ProjectID != "" && !uuidPattern.MatchString(body.ProjectID) {
		res.Error(400, "Invalid project ID")
		return body, false
	}
	if body.Importance != nil && (*body.Importance < 0 || *body.Importance > 2147483647) {
		res.Error(400, "Importance must be a non-negative 32-bit integer")
		return body, false
	}
	switch body.State {
	case "draft", "active", "paused", "done":
		return body, true
	default:
		res.Error(400, "Invalid initiative state")
		return body, false
	}
}

func initiativeID(req *plugin.Request, res *plugin.Response) string {
	id := req.PathParam("id")
	if !uuidPattern.MatchString(id) {
		res.Error(400, "Invalid initiative ID")
		return ""
	}
	return id
}

func (p *initiativesPlugin) create(req *plugin.Request, res *plugin.Response) {
	body, valid := readInput(req, res)
	if !valid {
		return
	}
	if body.ProjectID == "" {
		res.Error(400, "Choose a project for the initiative")
		return
	}
	importance := 0
	if body.Importance != nil {
		importance = *body.Importance
	}
	rows, err := p.db.Query(`INSERT INTO initiatives (title, goal, state, project_id, importance)
    SELECT $1,$2,$3,ip.project_id,$5 FROM initiative_projects ip
    JOIN public.projects pr ON pr.id=ip.project_id AND pr.deleted_at IS NULL
    WHERE ip.project_id=$4 RETURNING id::text`, body.Title, body.Goal, body.State, body.ProjectID, importance)
	if err != nil {
		p.fail(res, err)
		return
	}
	if len(rows.Rows) == 0 {
		res.Error(400, "Choose an initiative project")
		return
	}
	respond(res, 201, map[string]any{"id": rows.Rows[0][0]})
}

func (p *initiativesPlugin) update(req *plugin.Request, res *plugin.Response) {
	id := initiativeID(req, res)
	if id == "" {
		return
	}
	body, valid := readInput(req, res)
	if !valid {
		return
	}
	// A client that omits importance leaves the existing priority intact.
	importance := -1
	if body.Importance != nil {
		importance = *body.Importance
	}
	n, err := p.db.Exec(`UPDATE initiatives SET title=$2, goal=$3, state=$4,
      importance=COALESCE(NULLIF($6,-1),importance),
      project_id=COALESCE(project_id,NULLIF($5,'')::uuid),updated_at=now()
    WHERE id=$1 AND (
      (project_id IS NOT NULL AND project_id=NULLIF($5,'')::uuid)
      OR (project_id IS NULL AND EXISTS (SELECT 1 FROM initiative_projects WHERE project_id=NULLIF($5,'')::uuid))
    )`, id, body.Title, body.Goal, body.State, body.ProjectID, importance)
	if err != nil {
		p.fail(res, err)
		return
	}
	if n == 0 {
		res.Error(404, "Initiative not found or initiative project does not match")
		return
	}
	respond(res, 200, true)
}

// remove deletes an initiative and its links (ON DELETE CASCADE). Linked work
// items stay untouched, and the project counter keeps the number retired.
// A saved view filtered by the initiative would otherwise fall back to every
// initiative and silently show more, so its filter must change first.
func (p *initiativesPlugin) remove(req *plugin.Request, res *plugin.Response) {
	id := initiativeID(req, res)
	if id == "" {
		return
	}
	// Migration 0007 makes the view filter RESTRICT deletion, so a filter saved
	// concurrently fails the statement instead of being cleared.
	n, err := p.db.Exec(`DELETE FROM initiatives i WHERE i.id=$1
    AND NOT EXISTS (SELECT 1 FROM initiative_view_settings s WHERE s.initiative_id=i.id)`, id)
	if err != nil && !isForeignKeyViolation(err) {
		p.fail(res, err)
		return
	}
	if err == nil && n > 0 {
		respond(res, 200, true)
		return
	}
	rows, err := p.db.Query(`SELECT v.name FROM initiative_view_settings s
    JOIN public.sprint_views v ON v.id=s.view_id WHERE s.initiative_id=$1 ORDER BY v.name`, id)
	if err != nil {
		p.fail(res, err)
		return
	}
	if len(rows.Rows) > 0 {
		names := make([]string, 0, len(rows.Rows))
		for _, row := range rows.Rows {
			names = append(names, fmt.Sprint(row[0]))
		}
		res.Error(409, "Saved views filter by this initiative: "+strings.Join(names, ", ")+". Change their filter first.")
		return
	}
	res.Error(404, "Initiative not found")
}

func isForeignKeyViolation(err error) bool {
	return strings.Contains(err.Error(), "23503") || strings.Contains(err.Error(), "violates foreign key constraint")
}

func (p *initiativesPlugin) link(req *plugin.Request, res *plugin.Response) {
	id := initiativeID(req, res)
	if id == "" {
		return
	}
	body, err := plugin.JSONBody[struct {
		Key string `json:"key"`
	}](req)
	if err != nil {
		res.Error(400, "Invalid task link")
		return
	}
	match := taskKeyPattern.FindStringSubmatch(strings.ToUpper(strings.TrimSpace(body.Key)))
	if match == nil {
		res.Error(400, "Use a task ID such as WEB-12")
		return
	}
	number, err := strconv.ParseInt(match[2], 10, 64)
	if err != nil {
		res.Error(400, "Invalid task number")
		return
	}
	rows, err := p.db.Query(`SELECT t.id::text FROM public.tasks t
		JOIN public.projects pr ON pr.id=t.project_id AND pr.deleted_at IS NULL
    JOIN public.task_types ty ON ty.id=t.task_type_id
    WHERE pr.task_id_prefix=$1 AND t.task_number=$2 AND t.deleted_at IS NULL
      AND ty.name IN ('Epic','Task')
      AND NOT EXISTS (SELECT 1 FROM initiative_projects WHERE project_id=t.project_id)`, match[1], number)
	if err != nil {
		p.fail(res, err)
		return
	}
	if len(rows.Rows) != 1 {
		res.Error(404, "Choose an Epic or Task in a work project")
		return
	}
	taskID := rows.Rows[0][0]
	// Checking initiative existence and inserting the link happen in one statement.
	linked, err := p.db.Query(`INSERT INTO initiative_tasks (initiative_id,task_id)
        SELECT id,$2 FROM initiatives WHERE id=$1 AND project_id IS NOT NULL
        ON CONFLICT (initiative_id,task_id) DO UPDATE SET task_id=excluded.task_id
        RETURNING initiative_id::text`, id, taskID)
	if err != nil {
		p.fail(res, err)
		return
	}
	if len(linked.Rows) == 0 {
		res.Error(404, "Initiative not found")
		return
	}
	respond(res, 200, true)
}

func (p *initiativesPlugin) unlink(req *plugin.Request, res *plugin.Response) {
	id := initiativeID(req, res)
	if id == "" {
		return
	}
	taskID := req.PathParam("taskId")
	if !uuidPattern.MatchString(taskID) {
		res.Error(400, "Invalid task ID")
		return
	}
	if _, err := p.db.Exec(`DELETE FROM initiative_tasks WHERE initiative_id=$1 AND task_id=$2`, id, taskID); err != nil {
		p.fail(res, err)
		return
	}
	respond(res, 200, true)
}

func (p *initiativesPlugin) projects(_ *plugin.Request, res *plugin.Response) {
	rows, err := p.db.Query(`SELECT pr.id::text, pr.name, ip.project_id IS NOT NULL,
     NOT EXISTS (SELECT 1 FROM public.tasks t WHERE t.project_id=pr.id)
   FROM public.projects pr LEFT JOIN initiative_projects ip ON ip.project_id=pr.id
   WHERE pr.deleted_at IS NULL ORDER BY pr.name,pr.id`)
	if err != nil {
		p.fail(res, err)
		return
	}
	result := []map[string]any{}
	for _, row := range rows.Rows {
		result = append(result, map[string]any{"id": fmt.Sprint(row[0]), "name": fmt.Sprint(row[1]), "initiative": fmt.Sprint(row[2]) == "true", "empty": fmt.Sprint(row[3]) == "true"})
	}
	respond(res, 200, result)
}

func (p *initiativesPlugin) registerProject(req *plugin.Request, res *plugin.Response) {
	body, err := plugin.JSONBody[struct {
		ID string `json:"project_id"`
	}](req)
	if err != nil || !uuidPattern.MatchString(body.ID) {
		res.Error(400, "Invalid project ID")
		return
	}
	if _, err := p.db.Exec(`INSERT INTO initiative_projects(project_id) VALUES ($1) ON CONFLICT DO NOTHING`, body.ID); err != nil {
		if strings.Contains(err.Error(), "23514") || strings.Contains(err.Error(), "Initiative projects") {
			res.Error(409, "Choose an empty Paca project")
			return
		}
		p.fail(res, err)
		return
	}
	respond(res, 200, true)
}

func (p *initiativesPlugin) docs(req *plugin.Request, res *plugin.Response) {
	id := initiativeID(req, res)
	if id == "" {
		return
	}
	rows, err := p.db.Query(`SELECT d.id::text,d.title FROM public.documents d
   JOIN initiatives i ON i.project_id=d.project_id
   WHERE i.id=$1 AND d.deleted_at IS NULL ORDER BY d.updated_at DESC,d.id`, id)
	if err != nil {
		p.fail(res, err)
		return
	}
	result := []map[string]string{}
	for _, row := range rows.Rows {
		result = append(result, map[string]string{"id": fmt.Sprint(row[0]), "title": fmt.Sprint(row[1])})
	}
	respond(res, 200, result)
}
