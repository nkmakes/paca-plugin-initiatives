ALTER TABLE initiatives
  ADD COLUMN project_id UUID UNIQUE REFERENCES public.projects(id) ON DELETE SET NULL;
