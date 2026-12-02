CREATE TABLE initiatives (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  goal TEXT NOT NULL CHECK (char_length(goal) BETWEEN 1 AND 4000),
  state TEXT NOT NULL CHECK (state IN ('draft', 'active', 'paused', 'done')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE initiative_tasks (
  initiative_id UUID NOT NULL REFERENCES initiatives(id) ON DELETE CASCADE,
  task_id UUID NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  PRIMARY KEY (initiative_id, task_id)
);
