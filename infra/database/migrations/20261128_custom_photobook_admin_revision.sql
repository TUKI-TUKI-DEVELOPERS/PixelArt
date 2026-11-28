-- Internal admin revision of a finalized custom photobook.
-- An admin-issued access code (never emailed to the customer) opens the editor
-- after finalization; sessions created from it inherit the flag.
BEGIN;

ALTER TABLE custom_photobook_editor_access_codes
  ADD COLUMN IF NOT EXISTS is_admin_revision BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE custom_photobook_editor_sessions
  ADD COLUMN IF NOT EXISTS is_admin_revision BOOLEAN NOT NULL DEFAULT false;

COMMIT;
