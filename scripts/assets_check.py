"""Reports storage keys the database references that are missing from MinIO.

Pure logic for scripts/check-assets.sh (standard library only). It reads two
NUL-separated listings the wrapper produces:

- references: `psql -tA -z -0` rows of (table, column, key);
- objects: paths of MinIO's per-object `xl.meta` files, relative to the
  bucket directory (single-drive layout: object `<key>` is `<key>/xl.meta`).

DB keys are NFC while objects uploaded from macOS carry NFD names, and the
site asks storage for both forms, so a key counts as present when it exists
in either normalization.

Usage: python3 assets_check.py REFERENCES_FILE OBJECTS_FILE
Always exits 0 once it has produced a report (warn-only).
"""

import sys
import unicodedata
from typing import Iterable, List, NamedTuple, Optional, Set

META_FILE = "xl.meta"
# MinIO stores a "directory object" (a key ending in "/") under this suffix.
DIR_OBJECT_SUFFIX = "__XLDIR__"
MAX_LISTED = 20
ANNOTATION_PREFIX = "::warning title=Missing asset::"


class Reference(NamedTuple):
    table: str
    column: str
    key: Optional[str]


def _decode(raw: bytes) -> str:
    # Object names are raw bytes on disk; a name that is not UTF-8 can never
    # match a DB key, but it must not crash the check either.
    return raw.decode("utf-8", errors="surrogateescape")


def _split_nul(data: bytes) -> List[str]:
    fields = data.split(b"\0")
    if fields and fields[-1] == b"":
        fields.pop()
    return [_decode(field) for field in fields]


def object_key_from_meta_path(path: str) -> Optional[str]:
    """`Home/a.png/xl.meta` -> `Home/a.png`; None for anything else."""
    suffix = "/" + META_FILE
    if not path.endswith(suffix) or len(path) == len(suffix):
        return None
    key = path[: -len(suffix)]
    if key.endswith(DIR_OBJECT_SUFFIX):
        key = key[: -len(DIR_OBJECT_SUFFIX)] + "/"
    return key


def parse_references(data: bytes) -> List[Reference]:
    fields = _split_nul(data)
    if len(fields) % 3:
        raise ValueError("reference listing is truncated: %d fields is not a multiple of 3" % len(fields))
    return [Reference(*fields[i : i + 3]) for i in range(0, len(fields), 3)]


def parse_object_listing(data: bytes) -> Set[str]:
    keys = set()
    for path in _split_nul(data):
        key = object_key_from_meta_path(path)
        if key is not None:
            keys.add(key)
    return keys


def _is_present(key: str, existing: Set[str]) -> bool:
    return any(form in existing for form in (key, unicodedata.normalize("NFC", key), unicodedata.normalize("NFD", key)))


def _distinct(references: Iterable[Reference]) -> List[Reference]:
    """Non-empty references, each (table, column, key) once, in a stable order."""
    return sorted({ref for ref in references if ref.key})


def find_missing(references: Iterable[Reference], existing: Set[str]) -> List[Reference]:
    return [ref for ref in _distinct(references) if not _is_present(ref.key, existing)]


def _escape_annotation(message: str) -> str:
    # GitHub workflow-command escaping: a key can never end the line early or
    # smuggle in a second command.
    return message.replace("%", "%25").replace("\r", "%0D").replace("\n", "%0A")


def format_report(references: Iterable[Reference], missing: List[Reference], limit: int = MAX_LISTED) -> List[str]:
    lines = ["assets check: %d referenced, %d missing" % (len(_distinct(references)), len(missing))]
    for ref in missing[:limit]:
        lines.append(ANNOTATION_PREFIX + _escape_annotation("%s.%s %s" % (ref.table, ref.column, ref.key)))
    if len(missing) > limit:
        lines.append("assets check: %d more missing keys not listed" % (len(missing) - limit))
    return lines


def main(argv: List[str]) -> int:
    if len(argv) != 2:
        print("usage: assets_check.py REFERENCES_FILE OBJECTS_FILE", file=sys.stderr)
        return 2
    with open(argv[0], "rb") as handle:
        references = parse_references(handle.read())
    with open(argv[1], "rb") as handle:
        existing = parse_object_listing(handle.read())
    for line in format_report(references, find_missing(references, existing)):
        print(line)
    return 0


if __name__ == "__main__":
    # Keys are UTF-8 whatever the server locale; never crash on printing one.
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.exit(main(sys.argv[1:]))
