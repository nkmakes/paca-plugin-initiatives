-- Deleting an initiative must not silently widen a saved view filtered by it:
-- with SET NULL the view would fall back to every initiative.
ALTER TABLE initiative_view_settings
  DROP CONSTRAINT initiative_view_settings_initiative_id_fkey,
  ADD CONSTRAINT initiative_view_settings_initiative_id_fkey
    FOREIGN KEY (initiative_id) REFERENCES initiatives(id) ON DELETE RESTRICT;
