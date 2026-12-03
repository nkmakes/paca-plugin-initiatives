package main

import (
	"fmt"

	plugin "github.com/Paca-AI/plugin-sdk-go"
)

type viewSettings struct {
	InitiativeID  string `json:"initiative_id"`
	WorkProjectID string `json:"work_project_id"`
	ShowProgress  bool   `json:"show_progress"`
	ShowWork      bool   `json:"show_work"`
}

// Only views installed through Paca's view selector on designated initiative
// projects may query this endpoint. Deleting a native view drops its settings.
func (p *initiativesPlugin) viewSettings(req *plugin.Request, res *plugin.Response) (viewSettings, bool) {
	project, view := req.PathParam("projectId"), req.PathParam("viewId")
	if !uuidPattern.MatchString(project) || !uuidPattern.MatchString(view) {
		res.Error(400, "Invalid project or view")
		return viewSettings{}, false
	}
	rows, err := p.db.Query(`SELECT COALESCE(s.initiative_id::text,''), COALESCE(s.work_project_id::text,''),
	    COALESCE(s.show_progress,true), COALESCE(s.show_work,true)
		FROM public.sprint_views v JOIN initiative_projects ip ON ip.project_id=v.project_id
		LEFT JOIN initiative_view_settings s ON s.view_id=v.id
		WHERE v.id=$1 AND v.project_id=$2 AND v.view_type='plugin'
		  AND v.config->>'plugin_id'='com.nkmakes.initiatives'
		  AND v.config->>'plugin_component' IN ('InitiativeDashboard','InitiativeGantt')`, view, project)
	if err != nil {
		p.fail(res, err)
		return viewSettings{}, false
	}
	if len(rows.Rows) == 0 {
		res.Error(404, "This view needs an initiative project")
		return viewSettings{}, false
	}
	row := rows.Rows[0]
	return viewSettings{fmt.Sprint(row[0]), fmt.Sprint(row[1]), fmt.Sprint(row[2]) == "true", fmt.Sprint(row[3]) == "true"}, true
}

func (p *initiativesPlugin) getView(req *plugin.Request, res *plugin.Response) {
	settings, ok := p.viewSettings(req, res)
	if !ok {
		return
	}
	items, err := p.listInitiatives(req.PathParam("projectId"))
	if err != nil {
		p.fail(res, err)
		return
	}
	respond(res, 200, map[string]any{"settings": settings, "initiatives": items})
}

func (p *initiativesPlugin) saveView(req *plugin.Request, res *plugin.Response) {
	if _, ok := p.viewSettings(req, res); !ok {
		return
	}
	settings, err := plugin.JSONBody[viewSettings](req)
	if err != nil ||
		(settings.InitiativeID != "" && !uuidPattern.MatchString(settings.InitiativeID)) ||
		(settings.WorkProjectID != "" && !uuidPattern.MatchString(settings.WorkProjectID)) {
		res.Error(400, "Invalid view settings")
		return
	}
	project := req.PathParam("projectId")
	n, err := p.db.Exec(`INSERT INTO initiative_view_settings
	   (view_id,initiative_id,work_project_id,show_progress,show_work)
	   SELECT $1,NULLIF($2,'')::uuid,NULLIF($3,'')::uuid,$4,$5
	   WHERE ($2='' OR EXISTS (SELECT 1 FROM initiatives WHERE id=NULLIF($2,'')::uuid AND project_id=$6))
	     AND ($3='' OR EXISTS (
	       SELECT 1 FROM initiative_work w JOIN initiatives i ON i.id=w.initiative_id
	       JOIN public.tasks t ON t.id=w.task_id WHERE i.project_id=$6 AND t.project_id=NULLIF($3,'')::uuid))
	   ON CONFLICT (view_id) DO UPDATE SET initiative_id=excluded.initiative_id,
	     work_project_id=excluded.work_project_id,show_progress=excluded.show_progress,show_work=excluded.show_work`,
		req.PathParam("viewId"), settings.InitiativeID, settings.WorkProjectID, settings.ShowProgress, settings.ShowWork, project)
	if err != nil {
		p.fail(res, err)
		return
	}
	if n == 0 {
		res.Error(400, "Select an initiative and work project shown on this view")
		return
	}
	respond(res, 200, true)
}
