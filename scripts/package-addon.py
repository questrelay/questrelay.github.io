#!/usr/bin/env python3
"""Build or check the browser download or the standalone CurseForge addon."""
import argparse
import filecmp
import json
import subprocess
from pathlib import Path
from tempfile import NamedTemporaryFile
from zipfile import BadZipFile, ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
ADDONS = ROOT / "addon"
ARCHIVE = ROOT / "public/addon/QuestRelay_Addon.zip"
WAYPOINTS = ADDONS / "QuestRelay_Guide/LootWaypoints.lua"
MARKER_TARGETS = ADDONS / "QuestRelay_Guide/ObjectiveMarkerTargets.lua"


def lua_value(value):
    if isinstance(value, list):
        return "{" + ", ".join(lua_value(entry) for entry in value) + "}"
    return json.dumps(value, ensure_ascii=False)


def waypoint_source():
    sites = json.loads((ROOT / "src/core/savedLootWaypoints.json").read_bytes())
    lines = ["-- Generated from src/core/savedLootWaypoints.json by scripts/package-addon.py.", "QuestRelayLootWaypoints = {"]
    for site in sites:
        fields = ", ".join(f"{k}={lua_value(v)}" for k, v in site.items() if k != "quests")
        for quest in site["quests"]:
            key = json.dumps(f"{quest}/accept") if site.get("kind") == "accept" else quest
            lines.append(f"  [{key}] = {{{fields}}},")
    return ("\n".join([*lines, "}"]) + "\n").encode("utf-8")


def contents(path):
    data = path.read_bytes()
    is_text = path.suffix.lower() in (".lua", ".toc", ".txt") or path.name == "LICENSE"
    return data.replace(b"\r\n", b"\n") if is_text else data


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Verify the shipped archive without modifying it.")
    parser.add_argument("--curseforge", type=Path, metavar="ZIP", help="Package the guide and licenses for CurseForge.")
    args = parser.parse_args()
    target = args.curseforge or ARCHIVE
    if args.curseforge and target.resolve() == ARCHIVE.resolve():
        parser.error("Choose a separate output for the CurseForge ZIP.")
    marker_source = subprocess.check_output(["node", str(ROOT / "scripts/objective-marker-targets.mjs")], cwd=ROOT)
    for path, generated in ((WAYPOINTS, waypoint_source()), (MARKER_TARGETS, marker_source)):
        if not path.exists() or contents(path) != generated:
            if args.check:
                raise SystemExit(f"{path.name} is stale. Run npm run addon:zip.")
            path.write_bytes(generated)

    folders = ("QuestRelay_Guide",) if args.curseforge else ("QuestRelay_Data", "QuestRelay_Guide")
    files = {p.relative_to(ADDONS).as_posix(): p for name in folders
             for p in sorted((ADDONS / name).rglob("*")) if p.is_file()}
    if args.curseforge:
        files["QuestRelay_Guide/LICENSE.txt"] = ROOT / "LICENSE"
        files = dict(sorted(files.items()))
    if args.check:
        try:
            with ZipFile(target) as archive:
                if sorted(archive.namelist()) != sorted(files):
                    raise SystemExit(f"{target.name} has missing, extra or duplicate files. Rebuild the archive.")
                for name, path in files.items():
                    if archive.read(name) != contents(path):
                        raise SystemExit(f"{name} differs from {target.name}. Rebuild the archive.")
        except (OSError, BadZipFile) as error:
            raise SystemExit(f"Cannot verify the addon ZIP: {error}") from error
        print(f"Verified {len(files)} files in {target.name}.")
        return

    target.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=target.parent, delete=False) as scratch:
        temporary = Path(scratch.name)
    try:
        with ZipFile(temporary, "w") as archive:
            for name, path in files.items():
                entry = ZipInfo(name)  # The ZIP epoch keeps identical checkouts reproducible.
                entry.create_system = 3
                entry.external_attr = 0o100644 << 16
                archive.writestr(entry, contents(path), compress_type=ZIP_DEFLATED)
        if target.is_file() and filecmp.cmp(temporary, target, shallow=False):
            print(f"{target.name} is already current ({len(files)} files).")
            return
        temporary.replace(target)
    finally:
        temporary.unlink(missing_ok=True)
    print(f"Wrote {target} ({target.stat().st_size} bytes).")


if __name__ == "__main__":
    main()
