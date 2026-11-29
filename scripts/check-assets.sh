#!/usr/bin/env bash
# Post-deploy asset integrity check (warn-only). Lists every storage key the
# database references, lists the objects MinIO holds, and reports the keys
# that are missing (logic and tests: scripts/assets_check.py).
#
# Output: "assets check: N referenced, M missing", then up to 20 missing keys
# as GitHub Actions annotations (::warning ...), which the deploy job streams
# into the run log so they show up as warnings on the run.
#
# Exit status: 0 whenever the check ran, however many keys are missing.
# Non-zero only when it could not run at all; scripts/deploy.sh ignores that
# too, so this can never fail or roll back a healthy deploy.
#
# Checked columns (see schemaPixelart.sql), skipping NULL/empty keys and rows
# that are intentionally hidden (is_active = false; a template or model is
# also hidden when its model or category is):
#   key columns:
#     personalized_templates.template_preview_key
#     photobook_themes.{cover_preview_key,cover_template_key,back_cover_key,cover_wrap_key}
#     demo_proposals.{output_storage_key,original_storage_key}
#     payment_proofs.storage_key, order_print_assets.storage_key
#     custom_book_renders.pdf_storage_key, photobook_renders.pdf_storage_key
#   assets.storage_key, reached through every foreign key into assets and
#   reported as that column:
#     {catalog_books,personalized_categories,personalized_models}.cover_asset_id
#     custom_photobook_requests.{front_cover,back_cover,cover_wrap}_asset_id
#     {custom_photobook_request_reference_assets,custom_photobook_request_designs,
#      demo_request_assets,photobook_project_assets,photobook_page_slots}.asset_id
# An assets row nothing points to is a dedupe cache entry, not a reference
# (an upload of the same content re-creates its object), so it is not checked.
set -Eeuo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ENV_FILE="${ENV_FILE:-$ROOT/.env.docker.local}"
POSTGRES_CONTAINER="${POSTGRES_CONTAINER:-pixelart_postgres}"
MINIO_CONTAINER="${MINIO_CONTAINER:-pixelart_minio}"
MINIO_DATA_DIR="${MINIO_DATA_DIR:-/data}"   # the minio_data volume inside the container
# Every docker call is bounded: a stuck container must not hold the deploy.
STEP_TIMEOUT="${STEP_TIMEOUT:-120}"

# Reads KEY=value from an env file without sourcing it.
env_value() {
  [[ -r "$ENV_FILE" ]] || return 0
  sed -n "s/^${1}=//p" "$ENV_FILE" | tail -n 1 | sed -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'$/\1/"
}

bounded() {
  if command -v timeout >/dev/null 2>&1; then
    timeout "$STEP_TIMEOUT" "$@"
  else
    "$@"
  fi
}

pg_user="$(env_value POSTGRES_USER)"; pg_user="${pg_user:-pixelart}"
pg_db="$(env_value POSTGRES_DB)"; pg_db="${pg_db:-pixelart}"
bucket="$(env_value MINIO_BUCKET)"; bucket="${bucket:-pixelart-assets}"

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

# One (table, column, key) row per reference; -z -0 separate fields and rows
# with NUL bytes, so no key can break the parsing.
bounded docker exec -i -e PGCLIENTENCODING=UTF8 -e PGOPTIONS="-c statement_timeout=60s" \
  "$POSTGRES_CONTAINER" psql -U "$pg_user" -d "$pg_db" -X -q -tA -z -0 -v ON_ERROR_STOP=1 \
  >"$tmp/references" <<'SQL'
SELECT DISTINCT tbl, col, key FROM (
  SELECT 'personalized_templates' AS tbl, 'template_preview_key' AS col, t.template_preview_key AS key
    FROM personalized_templates t
    JOIN personalized_models m ON m.id = t.model_id
    JOIN personalized_categories c ON c.id = m.category_id
   WHERE t.is_active AND m.is_active AND c.is_active
  UNION ALL
  SELECT 'photobook_themes', v.col, v.key
    FROM photobook_themes th
   CROSS JOIN LATERAL (VALUES
     ('cover_preview_key', th.cover_preview_key),
     ('cover_template_key', th.cover_template_key),
     ('back_cover_key', th.back_cover_key),
     ('cover_wrap_key', th.cover_wrap_key)) AS v(col, key)
   WHERE th.is_active
  UNION ALL
  SELECT 'demo_proposals', 'output_storage_key', output_storage_key FROM demo_proposals
  UNION ALL
  SELECT 'demo_proposals', 'original_storage_key', original_storage_key FROM demo_proposals
  UNION ALL
  SELECT 'payment_proofs', 'storage_key', storage_key FROM payment_proofs
  UNION ALL
  SELECT 'order_print_assets', 'storage_key', storage_key FROM order_print_assets
  UNION ALL
  SELECT 'custom_book_renders', 'pdf_storage_key', pdf_storage_key FROM custom_book_renders
  UNION ALL
  SELECT 'photobook_renders', 'pdf_storage_key', pdf_storage_key FROM photobook_renders
  UNION ALL
  SELECT r.tbl, r.col, a.storage_key
    FROM (
      SELECT 'catalog_books' AS tbl, 'cover_asset_id' AS col, cover_asset_id AS asset_id FROM catalog_books WHERE is_active
      UNION ALL
      SELECT 'personalized_categories', 'cover_asset_id', cover_asset_id FROM personalized_categories WHERE is_active
      UNION ALL
      SELECT 'personalized_models', 'cover_asset_id', m.cover_asset_id
        FROM personalized_models m JOIN personalized_categories c ON c.id = m.category_id
       WHERE m.is_active AND c.is_active
      UNION ALL
      SELECT 'custom_photobook_requests', v.col, v.asset_id
        FROM custom_photobook_requests q
       CROSS JOIN LATERAL (VALUES
         ('front_cover_asset_id', q.front_cover_asset_id),
         ('back_cover_asset_id', q.back_cover_asset_id),
         ('cover_wrap_asset_id', q.cover_wrap_asset_id)) AS v(col, asset_id)
      UNION ALL
      SELECT 'custom_photobook_request_reference_assets', 'asset_id', asset_id FROM custom_photobook_request_reference_assets WHERE is_active
      UNION ALL
      SELECT 'custom_photobook_request_designs', 'asset_id', asset_id FROM custom_photobook_request_designs
      UNION ALL
      SELECT 'demo_request_assets', 'asset_id', asset_id FROM demo_request_assets
      UNION ALL
      SELECT 'photobook_project_assets', 'asset_id', asset_id FROM photobook_project_assets
      UNION ALL
      SELECT 'photobook_page_slots', 'asset_id', asset_id FROM photobook_page_slots
    ) r
    JOIN assets a ON a.id = r.asset_id
) refs
WHERE key IS NOT NULL AND key <> ''
ORDER BY tbl, col, key;
SQL

# Single-drive MinIO keeps object <key> at <bucket dir>/<key>/xl.meta. The
# image has no find(1), so bash's globstar walks the tree, once, in-container.
# shellcheck disable=SC2016  # $1 expands inside the container's bash
bounded docker exec "$MINIO_CONTAINER" bash -c '
  set -e
  shopt -s globstar nullglob dotglob
  cd -- "$1"
  for meta in **/xl.meta; do printf "%s\0" "$meta"; done
' list-objects "$MINIO_DATA_DIR/$bucket" >"$tmp/objects"

python3 -B "$ROOT/scripts/assets_check.py" "$tmp/references" "$tmp/objects"
