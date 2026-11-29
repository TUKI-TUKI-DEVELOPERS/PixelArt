-- The "Bodas" photobook theme never got its artwork: themes/bodas/preview.jpg
-- and themes/bodas/template.psd do not exist in storage, so the catalogue
-- showed a broken card and the theme could not produce a print. Hide it.
-- Nothing is deleted (no project ever used it), so it can come back once it
-- has artwork. Matched by name and key, never by id: ids differ per database.
UPDATE photobook_themes
SET is_active = false
WHERE name = 'Bodas'
  AND cover_preview_key = 'themes/bodas/preview.jpg'
  AND is_active;
