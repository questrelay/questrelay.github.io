"""Exercise the ZIP installed by the CurseForge client."""
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parents[1]


class CurseForgePackageTests(unittest.TestCase):
    def test_only_the_guide_and_its_licenses_are_shipped(self):
        guide = ROOT / "addon/QuestRelay_Guide"
        with tempfile.TemporaryDirectory() as directory:
            archive = Path(directory) / "addon.zip"
            command = [sys.executable, "scripts/package-addon.py", "--curseforge", str(archive)]
            subprocess.run(command, cwd=ROOT, check=True)
            with ZipFile(archive) as package:
                expected = {path.relative_to(guide.parent).as_posix() for path in guide.rglob("*") if path.is_file()}
                expected.add("QuestRelay_Guide/LICENSE.txt")
                self.assertCountEqual(package.namelist(), expected)
                self.assertEqual(package.read("QuestRelay_Guide/LICENSE.txt"),
                                 (ROOT / "LICENSE").read_bytes().replace(b"\r\n", b"\n"))
            subprocess.run([*command, "--check"], cwd=ROOT, check=True)
            with ZipFile(archive, "a") as package:
                package.writestr("QuestRelay_Data/Guides.lua", "player guides")
            invalid = subprocess.run([*command, "--check"], cwd=ROOT, capture_output=True, text=True)
            self.assertNotEqual(invalid.returncode, 0)
            self.assertIn("extra", invalid.stderr)


if __name__ == "__main__":
    unittest.main()
