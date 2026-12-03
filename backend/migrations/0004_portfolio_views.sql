CREATE TABLE initiative_view_settings (
  view_id UUID PRIMARY KEY REFERENCES public.sprint_views(id) ON DELETE CASCADE,
  initiative_id UUID REFERENCES initiatives(id) ON DELETE SET NULL,
  work_project_id UUID REFERENCES public.projects(id) ON DELETE SET NULL,
  show_progress BOOLEAN NOT NULL DEFAULT true,
  show_work BOOLEAN NOT NULL DEFAULT true
);
