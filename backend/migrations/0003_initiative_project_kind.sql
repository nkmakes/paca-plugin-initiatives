ALTER TABLE initiatives DROP CONSTRAINT initiatives_project_id_key;

CREATE TABLE initiative_projects (
  project_id UUID PRIMARY KEY REFERENCES public.projects(id) ON DELETE CASCADE
);

CREATE FUNCTION guard_initiative_project_registration() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  PERFORM 1 FROM public.projects WHERE id = NEW.project_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Initiative project does not exist' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.tasks WHERE project_id = NEW.project_id LIMIT 1) THEN
    RAISE EXCEPTION 'Initiative projects must be empty of native cards' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER initiative_project_requires_empty
BEFORE INSERT ON initiative_projects FOR EACH ROW
EXECUTE FUNCTION guard_initiative_project_registration();

INSERT INTO initiative_projects (project_id)
SELECT DISTINCT project_id FROM initiatives WHERE project_id IS NOT NULL;

CREATE FUNCTION guard_initiative_project_native_tasks() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF NEW.deleted_at IS NOT NULL THEN
    RETURN NEW;
  END IF;
  PERFORM 1 FROM public.projects WHERE id = NEW.project_id FOR KEY SHARE;
  IF EXISTS (SELECT 1 FROM initiative_projects WHERE project_id = NEW.project_id) THEN
    RAISE EXCEPTION 'This project accepts Initiative cards only' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER nkmakes_initiatives_prevent_native_cards
BEFORE INSERT OR UPDATE OF project_id, deleted_at ON public.tasks FOR EACH ROW
EXECUTE FUNCTION guard_initiative_project_native_tasks();

CREATE VIEW initiative_work AS
WITH RECURSIVE work(initiative_id, task_id, project_id) AS (
  SELECT l.initiative_id, t.id, t.project_id
  FROM initiative_tasks l
  JOIN public.tasks t ON t.id = l.task_id AND t.deleted_at IS NULL
  UNION
  SELECT w.initiative_id, t.id, t.project_id
  FROM work w
  JOIN public.tasks t ON t.parent_task_id = w.task_id
    AND t.project_id = w.project_id AND t.deleted_at IS NULL
)
SELECT w.initiative_id, w.task_id,
       EXISTS (SELECT 1 FROM initiative_tasks l
         WHERE l.initiative_id = w.initiative_id AND l.task_id = w.task_id) AS direct
FROM work w;
