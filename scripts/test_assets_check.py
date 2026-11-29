"""Unit tests for assets_check (run: python3 -m unittest discover -s scripts -p 'test_*.py')."""

import io
import os
import tempfile
import unicodedata
import unittest
from contextlib import redirect_stdout

import assets_check
from assets_check import Reference

NFC_KEY = unicodedata.normalize("NFC", "IA_Books/Mamá mi heroína/1.png")
NFD_KEY = unicodedata.normalize("NFD", NFC_KEY)


def references_blob(*rows):
    """psql -tA -z -0 output: every field and every record ends in a NUL byte."""
    return b"".join(field.encode("utf-8") + b"\0" for row in rows for field in row)


class ObjectKeyFromMetaPathTest(unittest.TestCase):
    def test_strips_the_xl_meta_file_name(self):
        self.assertEqual(assets_check.object_key_from_meta_path("Home/a.png/xl.meta"), "Home/a.png")

    def test_maps_a_directory_object_back_to_its_trailing_slash(self):
        self.assertEqual(assets_check.object_key_from_meta_path("uploads/empty__XLDIR__/xl.meta"), "uploads/empty/")

    def test_ignores_paths_that_are_not_object_metadata(self):
        self.assertIsNone(assets_check.object_key_from_meta_path("Home/a.png/part.1"))
        self.assertIsNone(assets_check.object_key_from_meta_path("xl.meta"))


class ParseTest(unittest.TestCase):
    def test_parses_nul_separated_reference_rows(self):
        blob = references_blob(
            ("photobook_themes", "cover_preview_key", "themes/bodas/preview.jpg"),
            ("assets", "storage_key", NFC_KEY),
        )
        self.assertEqual(
            assets_check.parse_references(blob),
            [
                Reference("photobook_themes", "cover_preview_key", "themes/bodas/preview.jpg"),
                Reference("assets", "storage_key", NFC_KEY),
            ],
        )

    def test_rejects_a_truncated_reference_listing(self):
        with self.assertRaises(ValueError):
            assets_check.parse_references(b"assets\0storage_key\0")

    def test_parses_the_object_listing(self):
        blob = b"Home/a.png/xl.meta\0" + NFD_KEY.encode("utf-8") + b"/xl.meta\0"
        self.assertEqual(assets_check.parse_object_listing(blob), {"Home/a.png", NFD_KEY})

    def test_survives_object_names_that_are_not_utf8(self):
        keys = assets_check.parse_object_listing(b"Home/\xff.png/xl.meta\0Home/a.png/xl.meta\0")
        self.assertIn("Home/a.png", keys)
        self.assertEqual(len(keys), 2)


class FindMissingTest(unittest.TestCase):
    def test_reports_keys_that_do_not_exist(self):
        refs = [Reference("photobook_themes", "cover_preview_key", "themes/bodas/preview.jpg")]
        self.assertEqual(assets_check.find_missing(refs, {"Home/a.png"}), refs)

    def test_a_key_stored_nfc_in_the_db_is_present_when_the_object_is_nfd(self):
        refs = [Reference("personalized_templates", "template_preview_key", NFC_KEY)]
        self.assertEqual(assets_check.find_missing(refs, {NFD_KEY}), [])

    def test_a_key_stored_nfd_is_present_when_the_object_is_nfc(self):
        refs = [Reference("assets", "storage_key", NFD_KEY)]
        self.assertEqual(assets_check.find_missing(refs, {NFC_KEY}), [])

    def test_skips_empty_keys(self):
        refs = [Reference("photobook_themes", "back_cover_key", ""), Reference("photobook_themes", "cover_wrap_key", None)]
        self.assertEqual(assets_check.find_missing(refs, set()), [])

    def test_reports_each_missing_reference_once_in_a_stable_order(self):
        missing = Reference("photobook_themes", "cover_template_key", "themes/bodas/template.psd")
        other = Reference("assets", "storage_key", "uploads/customers/x.png")
        self.assertEqual(assets_check.find_missing([missing, other, missing], set()), [other, missing])


class FormatReportTest(unittest.TestCase):
    def test_summarises_and_annotates_each_missing_key(self):
        refs = [
            Reference("photobook_themes", "cover_preview_key", "themes/bodas/preview.jpg"),
            Reference("photobook_themes", "cover_template_key", "themes/bodas/template.psd"),
            Reference("assets", "storage_key", "Home/a.png"),
        ]
        lines = assets_check.format_report(refs, refs[:2])
        self.assertEqual(
            lines,
            [
                "assets check: 3 referenced, 2 missing",
                "::warning title=Missing asset::photobook_themes.cover_preview_key themes/bodas/preview.jpg",
                "::warning title=Missing asset::photobook_themes.cover_template_key themes/bodas/template.psd",
            ],
        )

    def test_counts_distinct_non_empty_references(self):
        ref = Reference("assets", "storage_key", "Home/a.png")
        lines = assets_check.format_report([ref, ref, Reference("assets", "storage_key", "")], [])
        self.assertEqual(lines, ["assets check: 1 referenced, 0 missing"])

    def test_lists_at_most_twenty_missing_keys(self):
        refs = [Reference("assets", "storage_key", "uploads/customers/%02d.png" % i) for i in range(25)]
        lines = assets_check.format_report(refs, refs)
        self.assertEqual(lines[0], "assets check: 25 referenced, 25 missing")
        self.assertEqual(sum(line.startswith("::warning ") for line in lines), 20)
        self.assertEqual(lines[-1], "assets check: 5 more missing keys not listed")

    def test_escapes_workflow_command_characters_in_keys(self):
        ref = Reference("assets", "storage_key", "uploads/100%\n::error::x.png")
        lines = assets_check.format_report([ref], [ref])
        self.assertEqual(lines[1], "::warning title=Missing asset::assets.storage_key uploads/100%25%0A::error::x.png")


class MainTest(unittest.TestCase):
    def run_main(self, references, objects):
        with tempfile.TemporaryDirectory() as tmp:
            refs_path = os.path.join(tmp, "refs")
            objs_path = os.path.join(tmp, "objs")
            with open(refs_path, "wb") as handle:
                handle.write(references)
            with open(objs_path, "wb") as handle:
                handle.write(objects)
            out = io.StringIO()
            with redirect_stdout(out):
                code = assets_check.main([refs_path, objs_path])
        return code, out.getvalue()

    def test_exits_zero_even_when_keys_are_missing(self):
        code, out = self.run_main(
            references_blob(("photobook_themes", "cover_preview_key", "themes/bodas/preview.jpg"), ("assets", "storage_key", NFC_KEY)),
            NFD_KEY.encode("utf-8") + b"/xl.meta\0",
        )
        self.assertEqual(code, 0)
        self.assertEqual(
            out.splitlines(),
            [
                "assets check: 2 referenced, 1 missing",
                "::warning title=Missing asset::photobook_themes.cover_preview_key themes/bodas/preview.jpg",
            ],
        )


if __name__ == "__main__":
    unittest.main()
