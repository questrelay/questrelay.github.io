"""Build the hand-in reward sprite sheet directly from Forever client textures.

Use the Forge commands in docs/ground-mount-travel.md to export Item and
ManifestInterfaceData with their matching -hotfixes.csv files, then run:

    python scripts/reward-item-icons.py --tables PATH --game WOW_ROOT --casclib LIBRARY

Requires Pillow and the same ANSI CascLib as the terrain extractor. For rewards
whose active Item record has no IconFileDataID, forever-reward-icon-names.csv
records the explicit icon field from https://nether.wowhead.com/forever/tooltip/item/ID.
The game's own ManifestInterfaceData maps those filenames to the actual textures.
"""

import argparse
import csv
from io import BytesIO
import json
from pathlib import Path
from runpy import run_path

from PIL import Image

from forever_client_tables import table


ROOT = Path(__file__).resolve().parents[1]
COLUMNS, TILE = 32, 32


def reward_files(tables, quests):
    items = table(tables, "Item")
    textures = {r["FileName"].casefold(): file_id for file_id, r in table(tables, "ManifestInterfaceData").items()
                if r["FilePath"].casefold() == "interface\\icons\\"}
    with Path(__file__).with_name("forever-reward-icon-names.csv").open(encoding="utf-8") as source:
        tooltip_icons = {int(r["item"]): r["tooltipIcon"] for r in csv.DictReader(source)}

    files = {}
    for item in sorted({reward["id"] for q in quests for reward in q["rewardItems"]}):
        file_id = int(items.get(item, {}).get("IconFileDataID") or 0)
        if not file_id:
            file_id = textures.get(f"{tooltip_icons.get(item, '')}.blp")
        if not file_id:
            raise ValueError(f"No identified Forever icon for reward item {item}. Check its Forever tooltip.")
        files[item] = file_id
    return files


def equipment_files(listfile):
    """The original inventory textures form a contiguous block in the Classic icon range."""
    files = {}
    with listfile.open(encoding="utf-8-sig") as stream:
        for line in stream:
            raw, _, path = line.strip().partition(";")
            if raw.isdigit() and 132000 <= int(raw) < 136000 and path.casefold().startswith("interface/icons/inv_") and path.endswith(".blp"):
                files[int(raw)] = int(raw)
    if not files:
        raise ValueError("No inventory icons in the community listfile")
    return files


def build(tables, game, library, equipment_listfile=None):
    if equipment_listfile:
        files = equipment_files(equipment_listfile)
        name = "equipment"
    else:
        quests = json.loads((ROOT / "public/data/forever/quests.json").read_bytes())
        files = reward_files(tables, quests)
        name = "reward"
    tiles = {file_id: index for index, file_id in enumerate(sorted(set(files.values())))}
    rows = (len(tiles) + COLUMNS - 1) // COLUMNS
    atlas = Image.new("RGBA", (COLUMNS * TILE, rows * TILE))
    # Reuse the terrain extractor's read-only game archive access.
    client = run_path(str(Path(__file__).with_name("mount-terrain.py")))["Client"](library, game)
    try:
        for file_id, index in tiles.items():
            with Image.open(BytesIO(client.read(file_id))) as picture:
                tile = picture.convert("RGBA").resize((TILE, TILE), Image.Resampling.LANCZOS)
            atlas.paste(tile, ((index % COLUMNS) * TILE, (index // COLUMNS) * TILE))
    finally:
        client.dll.CascCloseStorage(client.storage)

    directory = ROOT / "src/data"
    directory.mkdir(parents=True, exist_ok=True)
    art = directory / f"{name}-items.webp"
    atlas.save(art, quality=92, method=6)
    items = {item: tiles[file_id] for item, file_id in files.items()}
    data = {"columns": COLUMNS, "rows": rows, "tileSize": TILE, "items": items}
    (directory / f"{name}-item-icons.json").write_bytes((json.dumps(data, separators=(",", ":")) + "\n").encode("utf-8"))
    print(f"{len(items)} {name} entries, {len(tiles)} Forever client textures, {art.stat().st_size:,} bytes.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--tables", type=Path, help="Exported Forever DB2 and hotfix CSVs")
    source.add_argument("--equipment-listfile", type=Path, help="wowdev community-listfile.csv for equipped item icon IDs")
    parser.add_argument("--game", type=Path, required=True, help="World of Warcraft installation root")
    parser.add_argument("--casclib", type=Path, required=True, help="ANSI CascLib shared library")
    args = parser.parse_args()
    build(args.tables, args.game, args.casclib, args.equipment_listfile)
