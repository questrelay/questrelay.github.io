"""Build the offline name fallback for profiles that only contain equipped item IDs."""
import argparse
import json
from pathlib import Path


def build(source):
    records = json.loads(source.read_bytes())["items"]
    names = {int(key): record["name"] for key, record in records.items()
             if record.get("status") == "valid" and record.get("name")}
    target = Path(__file__).resolve().parents[1] / "src/data/equipment-item-names.json"
    target.write_bytes((json.dumps(names, sort_keys=True, ensure_ascii=False, separators=(",", ":")) + "\n").encode())
    print(f"Wrote {len(names):,} item names.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="Forever item_hotfixes.enUS.json from Efficient Games (see NOTICE.md)")
    build(parser.parse_args().source)
