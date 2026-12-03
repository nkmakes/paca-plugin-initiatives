ALTER TABLE initiatives
    ADD COLUMN IF NOT EXISTS importance INTEGER NOT NULL DEFAULT 0 CHECK (importance >= 0);
