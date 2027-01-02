"""Render the Rust DOCX fixture received on stdin and check the resulting pages."""

import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from pypdf import PdfReader

MODE = sys.argv.pop(1)


class RenderDocx(unittest.TestCase):
    def test_manuscript(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory).resolve()
            source = root / "sample.docx"
            source.write_bytes(sys.stdin.buffer.read())
            subprocess.run(
                [
                    "soffice",
                    f"-env:UserInstallation={(root / 'profile').as_uri()}",
                    "--headless",
                    "--convert-to",
                    "pdf",
                    "--outdir",
                    str(root),
                    str(source),
                ],
                check=True,
                timeout=90,
            )
            # LibreOffice can exit successfully even when conversion fails.
            pdf = PdfReader(source.with_suffix(".pdf"))
            pages = [" ".join(page.extract_text().split()) for page in pdf.pages]
            cover = MODE == "reading"
            self.assertEqual(len(pages), 3 if cover else 2)
            if cover:
                self.assertEqual(pages[0], "Last Ferry A <story> A & B")
            first, second = pages[-2:]
            for number, page in enumerate((first, second), 1):
                self.assertIn(f"A & B / Last Ferry / {number}", page)
            first = first.replace("A & B / Last Ferry / 1", "").strip()
            second = second.replace("A & B / Last Ferry / 2", "").strip()
            self.assertTrue(first.startswith("Fog & <static> Arrival"), first)
            self.assertIn("Last sailing — midnight", first)
            self.assertRegex(
                first, r"3\.\s*Duck under the chain\.\s+4\.\s*Flash your torch\.\s+•\s*Twice for home"
            )
            self.assertIn("* * *" if cover else "#", first)
            self.assertIn("a < b & c", first)
            self.assertIn("Éva folded the tide chart.", first)
            self.assertIn("¿Dónde está el faro?", first)
            self.assertIn("Follow the gulls, said Mara.", first)
            self.assertIn("a lamp blinked twice.", first)
            self.assertTrue(
                second.startswith("The Return Mara waved from the quay. “Bienvenue à bord !”"), second
            )
            self.assertIn("Nolan dialed Adrian again.", second)
            self.assertNotIn("private", first)
            links = [
                annotation.get_object().get("/A", {}).get("/URI")
                for annotation in pdf.pages[-2].get("/Annots", [])
            ]
            self.assertIn("https://example.org/?a=1&b=2", links)


if __name__ == "__main__":
    unittest.main()
