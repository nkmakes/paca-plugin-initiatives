ALTER TABLE initiatives ADD COLUMN initiative_number BIGINT CHECK (initiative_number > 0);
ALTER TABLE initiative_projects ADD COLUMN last_initiative_number BIGINT NOT NULL DEFAULT 0;

WITH numbered AS (
    SELECT id, row_number() OVER (PARTITION BY project_id ORDER BY updated_at, id) AS number
    FROM initiatives WHERE project_id IS NOT NULL
)
UPDATE initiatives i SET initiative_number = n.number FROM numbered n WHERE i.id = n.id;

UPDATE initiative_projects p SET last_initiative_number = n.last_number
FROM (
    SELECT project_id, max(initiative_number) AS last_number FROM initiatives GROUP BY project_id
) n WHERE n.project_id = p.project_id;

ALTER TABLE initiatives ADD CONSTRAINT initiatives_project_number_unique UNIQUE (project_id, initiative_number);
ALTER TABLE initiatives ADD CONSTRAINT initiatives_attached_number CHECK (project_id IS NULL OR initiative_number IS NOT NULL);

CREATE FUNCTION assign_initiative_number() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
    IF NEW.project_id IS NOT NULL AND NEW.initiative_number IS NULL THEN
        UPDATE initiative_projects
        SET last_initiative_number = last_initiative_number + 1
        WHERE project_id = NEW.project_id
        RETURNING last_initiative_number INTO NEW.initiative_number;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER initiative_assign_number
BEFORE INSERT OR UPDATE OF project_id ON initiatives
FOR EACH ROW EXECUTE FUNCTION assign_initiative_number();
