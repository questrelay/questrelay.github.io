#!/usr/bin/env python3
"""Build Quest Relay's Forever dataset from Factoruide's quest database.

The database itself is not copied. We extract the quests, NPCs, objects, items,
zones, dungeons, maps and class requirements we need into compact JSON files that
both the browser app and the desktop app can read. Node.js 22.15 or newer
packs the directed terrain graph alongside them.

Usage:
    python scripts/extract-data.py [--source PATH] [--out PATH]

The source defaults to ../factoruide/data/forever.sqlite relative to this repo,
or FG_DATA_DIR/forever.sqlite.
"""
from __future__ import annotations

import argparse
import csv
import json
import math
import os
import re
import shutil
import sqlite3
import statistics
import subprocess
import sys
from itertools import groupby, pairwise
from collections import Counter, defaultdict
from collections.abc import Callable
from datetime import datetime, timezone
from pathlib import Path

from reviewed_loot import TITAN_RELIC_DELIVERIES, TITAN_RELIC_STARTERS, apply_reviewed_loot, apply_runecloth_drops
from loot_reference_aliases import is_reference_alias
import friendly_loot
from object_loot import variable_loot_objects, salve_tool, apply_reference_yields
import reviewed_local_loot
import recorded_ground_pickups
from forever_bag_stacks import GENERAL_STACKS
import reviewed_vendor_offers

import forever_quest_requirements as reviewed
import reviewed_events
import reviewed_contact_approaches
import passenger_transit
import reviewed_instance_doors
import forever_dungeons
import forever_hyjal
import forever_azshara
import forever_chain_quests
import forever_reputation_quests
import reviewed_regional_contacts
import forever_regional_windows
import forever_riding
import forever_riverglades_rewards
import forever_cartel_quests
import forever_diplomat
import observed_quest_rewards
import reviewed_focus_items
import reviewed_interactions
import reviewed_instance_objectives
import reviewed_recipient_names
import reviewed_spell_actions
import reviewed_source_materials
import reviewed_summoned_loot
import reviewed_instance_caches
import reviewed_creature_actions
import reviewed_triggered_objects
import reviewed_object_keys
import reviewed_faction_contacts
import reviewed_quest_starters
import reviewed_text_objectives
import reviewed_paladin
import reviewed_pickpockets
import reviewed_escorts
import forever_direct_exchanges
import forever_contact_handins
import forever_quest_xp
import forever_quest_money
import forever_chain_gates
import forever_couriers
import forever_client_starters
import reviewed_prerequisites
import reviewed_class_actions
import reviewed_combat_camps
import recorded_clan_farms
import negolash
from forever_item_actions import apply_item_action

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
# Each unique Egg-O-Matic result can be redeemed again when that exact item is carried.
# Forever quest packets (70938–71139) list both capital slots. For #2749 the 70959 and 71139
# Horde hand-in receipts pay Thunder Bluff. The opposing capital is locked by client_faction.
# https://github.com/JIVESCORP/eg-link-output-wowf/tree/a76050122d3e8cbec7bf0d24653c14d1fcdc0233/data/wowf/1.60.1.71139
APPRAISED_EGGS = {2747: 8643, 2748: 8644, 2749: 8645, 2750: 8646}

DEFAULT_SOURCE = Path(os.environ.get("FG_DATA_DIR", ROOT.parent / "factoruide" / "data"))
DEFAULT_OUT = ROOT / "public" / "data" / "forever"

# Observed on a Friendly level-47 Tauren: all eight paid 5 Booty Bay per kill.
# Payouts at Honored have not been observed.
OBSERVED_BLOODSAIL_CREW = (1561, 1562, 1563, 1564, 1565, 1653, 4505, 4506)

# Build 70938 recorded 47 Eastsea kills at +5 Powderfuse, with +2/+3 for
# all five other recipients. A Forever player reports farming toward Honored.
# Use Friendly as the last payable rank until higher-standing kills are measured.
# https://github.com/JIVESCORP/eg-link-output-wowf/blob/58ca87ef508e58bdf2b548f69d5609b75dd4bab7/data/wowf/1.60.1.70938/creatures.json
# https://www.reddit.com/r/wowforever/comments/1y0ucai/how_do_i_get_reputation_with_powderfuse/
EASTSEA_CREW = (257901, 257910, 257915, 257916)

# Original Classic: regular Lost Rigger Cove and Ratchet pirates paid the local
# town through 11,999/12,000 Honored. Other original towns still gained after
# that local cap. The Forever beta reproduced the direct cutoff for Ratchet.
# https://www.reddit.com/r/classicwow/comments/p2zqrd/comment/h8p51jm/
# https://www.reddit.com/r/wowforever/comments/1wojcfx/revered_with_ratchet/
CLASSIC_SOUTHSEA_CREW = {3381, 3382, 3383, 3384, 7855, 7856, 7857, 7858}
CLASSIC_CARTEL_TOWNS = {21, 369, 470, 577}

# Zorbin's shrinker transforms each outdoor giant into the form that drops residue.
SHRUNKEN_GIANTS = {5357: 14604, 5358: 14640, 5359: 14603, 5360: 14639, 5361: 14638}

# For Tanaris Field Sampling, mobs drop untested samples. Using those items
# with the testing kit can produce the acceptable sample tracked by the log.
TANARIS_UNTESTED_SAMPLES = {9440: 9437, 9441: 9439, 9438: 9442}

# These objects have item-source rows but no m_object entry in the source snapshot.
# Names verified with https://nether.wowhead.com/forever/tooltip/object/<id>.
MISSING_OBJECT_NAMES = {
    424002: "Kurzen Supply Crate", 553757: "Fel Plant", 676051: "Ancient Heirloom",
    629065: "Enchanted Silver Ingot", 656681: "Dalaran Tome", 670338: "Stolen Freewind Supplies",
    670427: "Warden's Footlocker", 671892: "Razormaw Eggs", 671931: "Razormaw Egg",
    673206: "Stolen Explosives", 673431: "Kurothel's Knapsack", 678585: "Essene's Waterskin",
    678590: "Essene's Spellbook", 687845: "Essene's Necklace",
    423569: "Dropped Pouch", 418855: "Illari's Loot Cache", 670348: "Homebrew Hops",
}

# Outdoor positions recorded while opening the matching quest container, used only
# when the source has no mapped spawn. EG Link 58ca87e, loot.json builds 70862
# and 71037. The two Wetlands nests were independently mapped by Forever Scout:
# https://guide.wow4ever.se/en/objects/671892 and /objects/671931.
OBSERVED_OBJECT_LOCATIONS = {
    424002: [(33, 49.56, 7.76)],
    670338: [(400, 28.0, 49.86)],
    673206: [(11, 62.28, 28.07), (11, 62.30, 26.99)],
    # Both the western Saltspray nests and the eastern Raptor Ridge nests drop
    # Perfect Razormaw Eggs. The two object IDs have separate recorded openings.
    # https://www.foreverdb.app/en/forever/objects/671892/razormaw-eggs
    # https://www.foreverdb.app/en/forever/objects/671931/razormaw-egg
    671892: [(11, 35, 20), (11, 66.7, 37.7), (11, 66.0, 33.9)],
    671931: [(11, 35, 20), (11, 67.3, 37.1), (11, 65.9, 31.7)],
    # Published Forever object map pins. The quest supplies the floor and action.
    418855: [(45, 94, 69.6)], 423569: [(45, 93.8, 71.4)], 670348: [(267, 72, 80.5)],
}

# Checked the binding section of the Forever item tooltip for every quest
# objective item matching a spell name (197 items in this snapshot). These
# are pickup-bound or quest-bound even though the name resembles a recipe.
# https://nether.wowhead.com/forever/tooltip/item/<id>
AUCTION_RESTRICTED_ITEMS = {
    265821, 266424, 266427,  # Twilight Key, Twilight Page and the soulbound Field Marshal's Log.
    3616, 7308, 9189, 10725, 11243, 11562, 11563, 11564, 11567, 11951, 11952,
    13180, 16581, 18329, 18330, 18331, 18706, 18775, 21984, 22047, 23250,
    253595, 267454, 275706, 280331, 286204,
}

# These one-sided exclusions refer to a later stage of the same questline.
# Completing the introduction or getting a replacement allows the later stage.
# The other cities' class chains and competing specialisations remain exclusive.
LATER_QUEST_LOCKS = {
    282: 287, 420: 287,       # Senir's Observations -> Frostmane Hold
    854: 844, 861: 844,       # Barrens introductions -> Plainstrider Menace
    1505: 1502, 1818: 1502,   # Both Horde warrior paths converge on Thun'grim
    1638: 1639, 1684: 1683,   # Bartleby and Vorlus warrior introductions
    1641: 1787, 1645: 1646, 2998: 1787, 3681: 1787,  # Tome of Divinity
    1715: 1688, 1717: 1716,   # Stormwind warlock introductions
    1789: 1784, 1790: 1787,   # Replacement Symbols of Life
}

# Direct rewards from Forever NPC entries and observed kills. Read "stops at Honored"
# conservatively: model rewards through Friendly, until Honored is reached.
# The model stores the last eligible rank (3 = Neutral, 4 = Friendly).
FOREVER_KILL_REWARDS = {
    (npc, faction): (amount, max_rank)
    for faction, amount, max_rank, creatures in [
        (21, 5, 4, (674, 675, 676, 677, 921, 1094, 1095, 1096, 1097, 4260, 4723)),  # Venture Co. including Cozzle
        (21, 25, 4, (2545, 2546, 2547, 2548, 2549, 2550, 2551)),  # Bloodsail named crew
        (21, 5, 4, OBSERVED_BLOODSAIL_CREW),
        (369, 5, 4, (7855, 7856, 7857, 7858, 15685)),  # Tanaris Southsea pirates
        (369, 5, 3, (5615, 5616, 5617, 5618, 5623, 7805)),  # Wastewander
        (369, 15, 4, (7847,)),  # Caliph Scorpidsting
        (369, 25, 4, (7883,)),  # Andre Firebeard
        (470, 5, 4, (3381, 3382, 3383, 3384)),  # Barrens Southsea pirates
        (470, 25, 4, (3467,)),  # Baron Longshore
    ]
    for npc in creatures
}
# Whole-point gain messages from the same non-Human race alternate between
# 2 and 3 per 5 direct rep (12 and 13 per 25). Preserve the fraction per kill.
# These Wastewander records have a separate Classic team award to the cartel.
# Keep that fallback when the estimated direct-town or incoming gate closes.
OBSERVED_WASTEWANDER = {5615, 5616, 5617, 5618, 5623}
FOREVER_CARTEL_SPILLOVER = {
    3381, 3382, 3383, 3384, *OBSERVED_WASTEWANDER,
    674, 921, 1094, 1096, 1097, 3467, 4723, 7855, 7856, 7857, 7858, 7883,
    *OBSERVED_BLOODSAIL_CREW, *EASTSEA_CREW,
}

# Classic 1-60 XP required to reach the next level (index 1 = level 1).
XP_TABLE = [
    0, 400, 900, 1400, 2100, 2800, 3600, 4500, 5400, 6500,
    7600, 8800, 10100, 11400, 12900, 14400, 16000, 17700, 19400, 21300,
    23200, 25200, 27300, 29400, 31700, 34000, 36400, 38900, 41400, 44300,
    47400, 50800, 54500, 58600, 62800, 67100, 71600, 76100, 80800, 85700,
    90700, 95800, 101000, 106300, 111800, 117500, 123200, 129100, 135100, 141200,
    147500, 153900, 160400, 167100, 173900, 180800, 187900, 195000, 202300, 209800,
    0,
]

RACES = {
    1: ("Human", "Alliance", 12),
    2: ("Orc", "Horde", 14),
    3: ("Dwarf", "Alliance", 1),
    4: ("Night Elf", "Alliance", 141),
    5: ("Undead", "Horde", 85),
    6: ("Tauren", "Horde", 215),
    7: ("Gnome", "Alliance", 1),
    8: ("Troll", "Horde", 14),
    95: ("High Order Skyborne", "Alliance", 16593),
    96: ("Windshaper Skyborne", "Horde", 16593),
}

CLASSES = {
    1: ("Warrior", "#C79C6E"),
    2: ("Paladin", "#F58CBA"),
    3: ("Hunter", "#ABD473"),
    4: ("Rogue", "#FFF569"),
    5: ("Priest", "#FFFFFF"),
    7: ("Shaman", "#0070DE"),
    8: ("Mage", "#69CCF0"),
    9: ("Warlock", "#9482C9"),
    11: ("Druid", "#FF7D0A"),
}

# The quest log can file an approach, delivery, or attunement under the
# destination instance. Route these by the actual objective and endpoints.
# The exterior kills and objects below have recorded outdoor spawns.
QUEST_ACTIVITY_AREAS = {
    167: 40, 168: 40,  # Deadmines approach in Westfall
    959: 17,  # Mad Magglish outside the Wailing Caverns portal
    2843: 33, 2922: 1,  # Scooty in Booty Bay; Techbot before the Gnomeregan portal
    7068: 405, 7070: 405,  # Shadowshard mobs in the Maraudon approach
    6563: 331,  # Blackfathom entrance caverns
    6626: 17, 6521: 17,  # Razorfen approaches in the Barrens
    704: 3, 709: 3, 721: 3, 722: 3, 1360: 3, 2342: 3,  # Uldaman outer halls
    2199: 1537, 2361: 1537, 3375: 1537,  # Talvash's Ironforge hand-ins
    4121: 46, 4122: 46,  # Grark and his escort in Burning Steppes
    7848: 1584,  # The Core Fragment is inside Blackrock Depths
    8464: 618, 8469: 618,  # Salfa and the Winterfall camps are in Winterspring.
    7629: 2057,  # Release the imp at the Scholomance alchemy lab.
    7463: 10027,  # Class-sorted Arcane Refreshment sends the mage to Hydrospawn in Dire Maul East.
}

PROFESSIONS = {
    171: "Alchemy",
    164: "Blacksmithing",
    333: "Enchanting",
    202: "Engineering",
    182: "Herbalism",
    773: "Inscription",
    755: "Jewelcrafting",
    165: "Leatherworking",
    186: "Mining",
    393: "Skinning",
    197: "Tailoring",
    185: "Cooking",
    356: "Fishing",
    129: "First Aid",
}

# Areas used for the starting zones above, and a few well-known cities.
CITY_ZONES = {1519, 1537, 1657, 1637, 1638, 1497}

# Battlegrounds and PvP instances are not leveling dungeons.
BATTLEGROUND_AREAS = {2597, 3277, 3358}

# Quest flags that make a quest unsuitable for a normal leveling route.
# 0x40 (64) is often a "raid" flag; hidden quests are filtered by `hidden`.
SKIP_FLAGS = 0


# Forever 1.60.1.71139 SpellEffect SEND_TAXI, keyed by its TaxiPath ID.
# The Nighthaven NPCs offer druid gossip (VMaNGOS menus 4041/4042). William
# Kielar offers tower gossip (7379) only while his faction controls Plaguewood.
# Path 10552 duplicates all 17 nodes of 494, with the same NPC and terminals.
SCRIPTED_TAXI_PATHS = {
    315: "druid", 316: "druid",  # spells 27998, 28001
    494: "native", 495: "native", 496: "native", 10552: "native",  # 29931, 29934, 29994
    472: "native", 9571: "native", 9574: "native", 9620: "native",
    11512: "native", 11515: "native", 11517: "native",
}


def taxi_links(con: sqlite3.Connection, station_ids: set[int]) -> list[list]:
    """Pack fares and estimated ride minutes from the ordered 3-D taxi paths."""
    paths = con.execute("""
        SELECT p.ID, p.FromTaxiNode, p.ToTaxiNode, p.Cost,
               n.ContinentID, n.Loc_0, n.Loc_1, n.Loc_2, n.Delay
        FROM client_taxipath p LEFT JOIN client_taxipathnode n ON n.PathID = p.ID
        ORDER BY p.ID, n.NodeIndex
    """)
    links = []
    for path_id, path in groupby(paths, key=lambda row: row[0]):
        points = list(path)
        departure, arrival, fare = points[0][1:4]
        if departure not in station_ids or arrival not in station_ids:
            continue
        link = [departure, arrival, fare or 0]
        if len(points) > 1 and all(None not in row[4:8] for row in points):
            # World coordinates restart on map changes. Only measure motion on
            # the same map. Node delays are seconds; the fare is copper.
            yards = sum(math.dist(a[5:8], b[5:8]) for a, b in pairwise(points) if a[4] == b[4])
            # Factoruide's 30 yd/s also agrees with timed Forever taxi rides.
            seconds = yards / 30 + sum(row[8] or 0 for row in points)
            if seconds > 0:
                link.append(round(seconds / 60, 3))
        if access := SCRIPTED_TAXI_PATHS.get(path_id):
            if len(link) < 4:
                link.append(None)
            link.append(access)
        links.append(link)
    return links


def transit_tracks(con: sqlite3.Connection, flight: dict) -> dict:
    """Map replay uses the same directed client nodes as taxi fares and passenger stops.
    Store rounded world yards and each incoming 3-D segment length for pacing.
    Zero-length map changes break the line at the loading screen.
    """
    tracks = {}
    def record(a, b, nodes):
        track = []
        for i, (map_id, north, west, height) in enumerate(nodes):
            prev = nodes[i - 1]
            yards = math.dist(prev[1:], (north, west, height)) if i and prev[0] == map_id else 0
            track.append([map_id, round(north), round(west), round(yards, 1)])
        if any(p[3] for p in track):
            tracks[f"{a}/{b}"] = track

    links = {tuple(link[:2]) for link in flight["links"]}
    rides = {(e["from"], e["to"]) for e in flight["transports"] if e["kind"] in ("boat", "zeppelin", "skycutter")}
    routes = con.execute("""
        SELECT p.ID, p.FromTaxiNode, p.ToTaxiNode, n.ID, n.Delay, n.ContinentID, n.Loc_0, n.Loc_1, n.Loc_2
        FROM client_taxipath p JOIN client_taxipathnode n ON n.PathID = p.ID
        ORDER BY p.ID, n.NodeIndex
    """)
    docks = {passenger_transit.dock_id(node) for node, *_ in passenger_transit.DOCKS}
    for _, rows_for_path in groupby(routes, key=lambda row: row[0]):
        path = list(rows_for_path)
        a, b = path[0][1:3]
        stops = [(i, passenger_transit.dock_id(row[3])) for i, row in enumerate(path)
                 if passenger_transit.dock_id(row[3]) in docks]
        points = [row[5:] for row in path]
        if stops:
            for (start, dock), (end, landing) in pairwise(stops + stops[:1]):
                if (dock, landing) in rides:
                    record(dock, landing, (points + points)[start:(end if end > start else end + len(path)) + 1])
        elif (a, b) in links and a != b and not any(row[4] for row in path):
            record(a, b, points)
    if missing := [(a, b) for a, b in rides if f"{a}/{b}" not in tracks]:
        raise ValueError(f"Missing passenger tracks: {missing}")
    return tracks


def open_db(path: Path) -> sqlite3.Connection:
    if not path.is_file():
        sys.exit(f"Quest database not found: {path}")
    con = sqlite3.connect(path)
    con.row_factory = sqlite3.Row
    return con


def rows(con: sqlite3.Connection, sql: str, args: tuple = ()) -> list[sqlite3.Row]:
    return list(con.execute(sql, args))


def median(values: list[float]) -> float:
    if not values:
        return 50.0
    return float(statistics.median(values))


def load_maps(con: sqlite3.Connection, maps_dir: Path) -> list[dict]:
    meta = dict(rows(con, "SELECT key, value FROM app_meta"))
    raw = json.loads(meta.get("map_index", "[]"))
    files = {p.name for p in maps_dir.glob("*.webp")} if maps_dir.is_dir() else set()
    maps = []
    for entry in raw:
        file = entry.get("file")
        if not file or (files and file not in files):
            continue
        bounds = entry.get("bounds")
        if not bounds:
            continue
        maps.append(
            {
                "id": entry.get("id"),
                "name": entry.get("name"),
                "file": file,
                "kind": entry.get("kind"),
                "parent": entry.get("parent") or 0,
                "area": entry.get("area"),
                "width": entry.get("width", 1002),
                "height": entry.get("height", 668),
                "bounds": {
                    "map": bounds.get("map", 0),
                    "minX": bounds.get("min_x"),
                    "maxX": bounds.get("max_x"),
                    "minY": bounds.get("min_y"),
                    "maxY": bounds.get("max_y"),
                },
                "shape": entry.get("shape"),
                "highlight": entry.get("highlight"),
            }
        )
    return maps


# Questie represents Nat Pagle's four fishing waters with synthetic object IDs.
# Stonescale Eel Swarm is a real type-25 fishing hole with loot table 17539.
FISHING_MARKERS = {400006, 400007, 400008, 400009}
EEL_SWARM = 180712


def fishing_points(source: dict, points: list[dict]) -> list[dict]:
    if source["type"] != "fishing" or source["id"] != EEL_SWARM:
        return points
    # These four coasts have both a mapped swarm and Forever catches. The
    # fifth projection lands on the far edge of the Thousand Needles map.
    # VMaNGOS skill_fishing_base_level supplies their ordinary zone minima.
    ranks = {33: 130, 16: 205, 357: 205, 440: 205}
    return [{**p, "fishingSkill": ranks[p["zone"]]} for p in points if p["zone"] in ranks]


def load_spawns(con: sqlite3.Connection) -> tuple[dict, dict]:
    """Return representative {entity_type: {id: [locations]}} and zone centers."""
    spawn_rows = rows(con, "SELECT entity_type, entity_id, zone_id, x, y, z, sources FROM m_spawn")
    grouped: dict[tuple[str, int], dict[int, list[tuple[float, float]]]] = defaultdict(lambda: defaultdict(list))
    zone_points: dict[int, list[tuple[float, float]]] = defaultdict(list)
    heights = defaultdict(set)
    local_points = defaultdict(list)
    for r in spawn_rows:
        z = r["zone_id"]
        if z is None or r["x"] is None or r["y"] is None:
            continue
        x, y = float(r["x"]), float(r["y"])
        if not (0 <= x <= 100 and 0 <= y <= 100):
            continue
        if (r["entity_type"], r["entity_id"], z, r["sources"]) == ("npc", 12474, 1637, "wowhead"):
            # Players report kiting Emeraldon Boughguard into Orgrimmar.
            # All 21 reference spawns and all eight Questie spawns are at Bough Shadow.
            continue
        if (r["entity_type"], r["entity_id"], z, x, y, r["sources"]) == ("npc", 15341, 1377, 29.06, 93.59, "vmangos"):
            # General Rajaxx: GUID 112998 requires opening event 65. The
            # independent raid spawn (90871) still supplies the Ruins quests.
            continue
        if r["entity_type"] == "npc" and r["entity_id"] == 9046:
            if (z, x, y, r["sources"]) == (33, 54.6, 3.6, "wowhead"):
                continue  # Players kited the Scarshield Quartermaster to Stranglethorn.
            if (z, x, y, r["sources"]) == (10074, 49.12, 64.1, "questie"):
                # Questie's Blackrock Mountain map has no matching client map.
                # VMaNGOS GUID 1885 (patch 9+) gives the hallway's world XYZ,
                # which projects here on the Burning Steppes map.
                z, x, y = 46, 34.94, 27.86
                heights[("npc", 9046, z, x, y)].add(278.26)
        if r["entity_type"] == "npc" and r["sources"] == "pfquest":
            # These two Purgation Isle spawns were removed in original patch 1.10.
            # Neither has a mapped Forever sighting. Keep any newer evidence.
            source_pin = (r["entity_id"], z, x, y)
            if source_pin in {(7073, 267, 16., 81.1), (7074, 267, 16., 80.6)}:
                continue
            if source_pin == (10819, 139, 39.4, 27.):
                # Baron Bloodbane and his two escorts share this Forever patrol
                # sighting. The original world spawn projects to 33.83, 20.49.
                x, y = 33.6, 20.4
        grouped[(r["entity_type"], r["entity_id"])][int(z)].append((x, y))
        # A web map can use a different edition's city layout. Prefer the
        # Forever addon and client positions when they exist on this area map.
        if {"questie", "collector", "collector_seen", "manual", "player_cache"}.intersection((r["sources"] or "").split(",")):
            local_points[(r["entity_type"], r["entity_id"], int(z))].append((x, y))
        if r["z"] is not None:
            heights[(r["entity_type"], r["entity_id"], int(z), round(x, 2), round(y, 2))].add(r["z"])
        zone_points[int(z)].append((x, y))

    def locations(key: tuple[str, int]) -> list[dict]:
        by_zone = grouped.get(key, {})
        out = []
        for z, pts in sorted(by_zone.items(), key=lambda kv: -len(kv[1])):
            # Each doll part can be in either house. A midpoint can be outside both.
            if key[0] == "object" and key[1] in (176116, 176142, 176143):
                out.extend({"zone": z, "x": x, "y": y, "count": 1} for x, y in sorted(set(pts)))
                continue
            candidates = local_points.get((*key, z), pts)
            camps = [candidates]
            if key == ("npc", 4668) and z == 405:
                # Burning Blade Summoners drop the Infernal Orb at Mannoroc
                # Coven and Shadowbreak Ravine. Questie has six western and
                # seven eastern sightings with a 24-point gap between camps.
                camps = [[p for p in candidates if p[0] < 65], [p for p in candidates if p[0] >= 65]]
            for camp in filter(None, camps):
                mx, my = (median(axis) for axis in zip(*camp))
                x, y = min(camp, key=lambda p: ((p[0] - mx) ** 2 + (p[1] - my) ** 2, p))
                out.append({"zone": z, "x": round(x, 2), "y": round(y, 2),
                            "count": len(camp) if len(camps) > 1 else len(pts)})
        for point in out:
            # Some floors share XY. Keep a height only for an unambiguous floor.
            observed = heights.get((*key, point["zone"], round(point["x"], 2), round(point["y"], 2)))
            if observed and max(observed) - min(observed) <= 3:
                point["z"] = round(statistics.median(observed), 1)
        return out

    entities = {key: locations(key) for key in grouped}
    centers = {}
    for z, pts in zone_points.items():
        centers[z] = {
            "x": round(median([p[0] for p in pts]), 2),
            "y": round(median([p[1] for p in pts]), 2),
            "count": len(pts),
        }
    return entities, centers


def loc(locations: list[dict], prefer_zone: int | None = None) -> dict | None:
    if not locations:
        return None
    if prefer_zone is not None:
        for entry in locations:
            if entry["zone"] == prefer_zone:
                return entry
    return locations[0]


def farm_spawn_points(con: sqlite3.Connection, map_zone: Callable[[int | None], int | None]):
    # m_spawn also contains player sightings and Wowhead map samples. One
    # patrolling NPC can generate many such points. Use the Questie spawn
    # records and only slots attributable to an individual NPC species.
    slots = defaultdict(set)
    for npc, area, x, y, z in con.execute("""
        SELECT entity_id, zone_id, x, y, z FROM m_spawn
        WHERE entity_type = 'npc' AND instr(',' || sources || ',', ',questie,') > 0
          AND x BETWEEN 0 AND 100 AND y BETWEEN 0 AND 100
    """):
        zone = map_zone(area)
        # Raw percentages belong to the recorded map. A parent-zone lookup
        # identifies the region, but cannot transform an interior's coordinates.
        if zone and zone == area:
            slots[(zone, round(x, 2), round(y, 2))].add((npc, area, z))
    points, by_area, giant_slots = defaultdict(list), defaultdict(list), defaultdict(list)
    giant_forms = set(SHRUNKEN_GIANTS.values())
    giant_ids = SHRUNKEN_GIANTS.keys() | giant_forms
    for (zone, x, y), rows_at_slot in sorted(slots.items()):
        occupants = {row[0] for row in rows_at_slot}
        if len(occupants) == 1:
            npc, = occupants
            points[npc].append({"zone": zone, "x": x, "y": y})
            if len(rows_at_slot) == 1:
                _, area, z = next(iter(rows_at_slot))
                by_area[npc, area].append({"zone": zone, "area": area, "x": x, "y": y,
                                           **({"z": z} if z is not None else {})})
        if zone == 357 and occupants.intersection(SHRUNKEN_GIANTS) and occupants <= giant_ids:
            # Questie labels the *same* physical slot with the original and its
            # transformed form. Some slots allow either original giant. Count a
            # single pull, even if several forms share its recorded position.
            forms = occupants & giant_forms
            if not forms:
                forms = {SHRUNKEN_GIANTS[npc] for npc in occupants}
            elevations = {z for _, _, z in rows_at_slot if z is not None}
            if len(forms) == 1 and len(elevations) <= 1 and all(area == zone for _, area, _ in rows_at_slot):
                giant_slots[next(iter(forms))].append({"zone": zone, "area": zone, "x": x, "y": y,
                                                       **({"z": next(iter(elevations))} if elevations else {})})
    return points, by_area, giant_slots


def make_ref(kind: str, entity_id: int, names: dict, spawns: dict, prefer_zone: int | None = None) -> dict:
    key = (kind, entity_id)
    locations = forever_regional_windows.contact_locations(kind, entity_id, spawns.get(key, []))
    if key in reviewed_regional_contacts.CONTACT_ZONES:
        locations = [p for p in locations if p["zone"] == reviewed_regional_contacts.CONTACT_ZONES[key]]
    chosen = loc(locations, prefer_zone)
    ref = {
        "type": kind,
        "id": entity_id,
        "name": names.get(entity_id, f"{kind} {entity_id}"),
        "zone": chosen["zone"] if chosen else None,
        "area": chosen.get("area") if chosen else None,
        "x": chosen["x"] if chosen else None,
        "y": chosen["y"] if chosen else None,
        "locations": locations[:8],
    }
    reviewed_contact_approaches.apply_contact(ref)
    return ref


def calculate_loot_camps(terrain, zones, groups):
    result = subprocess.run(["node", str(HERE / "loot-camps.mjs"), str(terrain)],
                            input=json.dumps({"zones": zones, "groups": groups}).encode(),
                            stdout=subprocess.PIPE, check=True)
    return json.loads(result.stdout)


def cartel_farm_pulls(quests, slots, giant_slots, respawns, terrain, zones):
    farms = [(7725, 18956, SHRUNKEN_GIANTS), (7726, 18958, {5461: 5461, 5462: 5462}),
             # The Scofflaw only appears in the OOX-17/TN escort ambush.
             (1878, 8483, {npc: npc for npc in (5615, 5616, 5617, 5618, 5623, 7883)})]
    keys, groups = [], []
    for quest, item, forms in farms:
        if quest not in quests or not quests[quest]["end"]:
            continue
        giver = quests[quest]["end"]
        for original, dropper in forms.items():
            points = giant_slots[dropper] if item == 18956 else slots[original, giver["zone"]]
            if points:
                keys.append((item, dropper, respawns.get(original)))
                groups.append({"origin": giver, "slots": points, "delivery": True})
    pulls = defaultdict(list)
    for (item, dropper, timer), camps in zip(keys, calculate_loot_camps(terrain, zones, groups), strict=True):
        pulls[item].extend({**point, "sourceId": dropper, **({"respawnSeconds": timer} if timer else {})} for point in camps)
    return pulls


def add_cartel_deliveries(records, quest_by_id, pulls):
    # Reward amounts and required items come from Classic quest templates. The four
    # original town factions share cartel turn-ins (169); the water bounty is local.
    # Repeated water pouches are reported through Honored; higher returns are unverified.
    # https://www.wowhead.com/classic/quest=1878/water-pouch-bounty
    # https://www.wowhead.com/classic/quest=7429/free-knot
    catalog = {
        1878: (8483, "Collect Wastewander Water Pouches in Tanaris.", None),
        5525: (18250, "With a group in Dire Maul North, obtain a Gordok Shackle Key and free Knot.", 10022),
        7429: (18250, "With a group in Dire Maul North, obtain a Gordok Shackle Key and free Knot.", 10022),
        5518: (18240, "Bring the cloth, leather and thread to Dire Maul North. Loot the Ogre Tannin Basket upstairs and deliver the suit materials before freeing Knot.", 10022),
        5519: (18240, "Bring the cloth, leather and thread to Dire Maul North. Loot the Ogre Tannin Basket upstairs and deliver the suit materials before freeing Knot.", 10022),
        7003: (18956, "Use Zorbin's Ultra-Shrinker on the Feralas shore giants, then collect Miniaturization Residue.", None),
        7725: (18956, "Use Zorbin's Ultra-Shrinker on the Feralas shore giants, then collect Miniaturization Residue.", None),
        7721: (18958, "Collect Water Elemental Cores from the elementals on the Feralas shore.", None),
        7726: (18958, "Collect Water Elemental Cores from the elementals on the Feralas shore.", None),
    }
    records[:] = [r for r in records if r["id"] not in catalog]
    for qid, (item, instruction, dungeon) in catalog.items():
        quest = quest_by_id.get(qid)
        if not quest or not quest["end"] or not quest["start"]:
            continue
        rewards = []
        for reward in quest["reputationRewards"]:
            factions = (169, 21, 369, 470, 577) if reward["faction"] == 169 else (reward["faction"],)
            rewards.extend({"faction": faction, "amount": reward["amount"]} for faction in factions)
        if qid in (7003, 7721, 7726):
            # Build 71139 turn_ins.json, withLegacy: the three rank-five hand-ins
            # gave all six factions 165, 165 and 27 respectively. Packets for
            # 70938 and 71139 list the parent at tier 6 (150) or tier 2 (25).
            # https://github.com/JIVESCORP/eg-link-output-wowf/tree/a76050122d3e8cbec7bf0d24653c14d1fcdc0233/data/wowf/1.60.1.71139
            amount = 25 if qid == 7726 else 150
            if quest["reputationRewards"] != [{"faction": 169, "amount": amount}]:
                raise ValueError(f"Review the changed Zorbin reputation for quest {qid}")
            rewards.append({"faction": 2827, "amount": amount, "standingBelow": 21000})
            for reward in rewards:
                reward["diplomat"] = True
                if qid == 7726:
                    reward["diplomatRank5Amount"] = 27
            quest["reputationRewards"] = rewards
        once = qid in (5518, 5525, 7003, 7721)
        records.append({
            "id": qid, "name": quest["name"], "minLevel": quest["minLevel"],
            "schedule": "once" if once else "repeatable", "maxTurnInsPerReset": 1 if once else None,
            "preAll": quest["preAll"], "preAny": quest["preAny"],
            "requiredItems": [{"id": o["target"], "name": o["name"], "amount": o["amount"]}
                              for o in quest["objectives"] if o["type"] == "item"],
            "rewards": rewards, "start": quest["start"], "end": quest["end"],
            "farm": {"item": item, "ceiling": 20999 if qid == 1878 else 42000, "instruction": instruction,
                     **({"pulls": pulls[item]} if not dungeon else {}),
                     # https://www.wowhead.com/classic/item=18904/zorbins-ultra-shrinker
                     **({"cooldownSeconds": 30} if item == 18956 else {}),
                     **({"dungeonId": dungeon} if dungeon else {})},
        })


def instance_area_ids(con, dungeons):
    """Match GetInstanceInfo's physical map ID to an area accepted by the planner."""
    names = {area: d["name"] for d in dungeons for area in d["areas"]}
    areas = defaultdict(set)
    for area, world in con.execute("SELECT ID, ContinentID FROM client_areatable"):
        if area in names:
            areas[world].add(area)
    result = {}
    for world, area, kind, name in con.execute("SELECT ID, AreaTableID, InstanceType, MapName_lang FROM client_map ORDER BY ID"):
        if kind not in (1, 2):
            # The Deeprun Tram is its own world map but is classified as outdoor.
            if area not in areas[world] or names[area] != name:
                continue
        if area in names:
            result[world] = area
        elif len(areas[world]) == 1:
            result[world] = next(iter(areas[world]))
    for area, world, *_ in forever_dungeons.FOREVER:
        if area in names:
            result[world] = area
    return result


def dungeon_contact_data(con, dungeons, quests, items, maps_dir, quest_relations):
    """Preserve quest roles separately from routing fallbacks and entrance coordinates."""
    ids = {qid for d in dungeons if d.get("instanceType") == 1 for qid in d["quests"]}
    entities, relations = {}, {}
    # Additional starter sources supplied by the audited Forever quest overrides
    # for The Heart of the Void and Opportunistic Education.
    needed = {("npc", 4829), ("object", 656681)}
    for q in quests:
        if q["id"] not in ids:
            continue
        roles = defaultdict(list)
        for role in ("start", "end"):
            for kind, eid in sorted(quest_relations[q["id"]].get(role, [])):
                if kind in ("npc", "object", "item"):
                    roles[role].append(f"{kind}/{eid}")
                    needed.add((kind, eid))
        relations[q["id"]] = roles
        for ref in (q["start"], q["end"]):
            if ref:
                needed.add((ref["type"], ref["id"]))
        if q["sourceItem"]:
            needed.add(("item", q["sourceItem"]))

    for kind, eid in list(needed):
        if kind == "item":
            item = items.get(eid) or items.get(str(eid)) or {}
            for source in item.get("sources", []):
                if source["type"] in ("npc", "object", "vendor"):
                    needed.add(("npc" if source["type"] == "vendor" else source["type"], source["id"]))

    for kind, eid in sorted(needed):
        if kind == "item":
            row = con.execute("SELECT name FROM m_item WHERE id=?", (eid,)).fetchone()
            if row and row[0]:
                entities[f"{kind}/{eid}"] = {"name": row[0]}
            elif eid in (209693, 211452):
                # Forever lists these quest source IDs without item records.
                # Their Classic item tooltips identify the quest they start.
                # https://nether.wowhead.com/classic/tooltip/item/211452
                entities[f"{kind}/{eid}"] = {"name": "Perfect Blackfathom Pearl"}
            continue
        sql = ("SELECT name, zone_id, friendly_to FROM m_npc WHERE id=?" if kind == "npc"
               else "SELECT name, zone_id, NULL FROM m_object WHERE id=?")
        row = con.execute(sql, (eid,)).fetchone()
        if not row or not row[0]:
            continue
        name, home_area, side = row
        record = {"name": name}
        if side:
            record["side"] = side
        # An interior zone XY without a floor has a different coordinate
        # system. Keep a separate point per verified area/floor instead.
        candidates = defaultdict(list)
        for area, ui_map, floor, x, y in con.execute("""
            SELECT s.area, s.ui_map, f.floor, s.x, s.y FROM dungeon_spawn s
            JOIN dungeon_floor f ON f.area=s.area AND f.ui_map=s.ui_map
            WHERE s.entity_type=? AND s.entity_id=? AND s.x BETWEEN 0 AND 100 AND s.y BETWEEN 0 AND 100
        """, (kind, eid)):
            candidates[(area, ui_map, floor)].append((x, y))
        observed_areas = set()
        for area, x, y in con.execute("""
            SELECT zone_id, x, y FROM m_spawn WHERE entity_type=? AND entity_id=? AND zone_id IS NOT NULL
        """, (kind, eid)):
            observed_areas.add(area)
            if x is not None and y is not None and 0 <= x <= 100 and 0 <= y <= 100:
                candidates[(area, 0, 0)].append((x, y))
        if home_area:
            observed_areas.add(home_area)
        allowed_area = reviewed_regional_contacts.DUNGEON_CONTACTS.get((kind, eid))
        if allowed_area is not None:
            candidates = {key: value for key, value in candidates.items() if key[0] == allowed_area}
            observed_areas.intersection_update({allowed_area})
        if (kind, eid) == ("npc", 14566):
            # The Ancient Equine Spirit appears where Tendris Warpwood dies
            # in Dire Maul West. Discard the unrelated capital sighting.
            candidates.clear()
            observed_areas = {10023}
            for area, ui_map, floor, x, y in con.execute("""
                SELECT s.area, s.ui_map, f.floor, s.x, s.y FROM dungeon_spawn s
                JOIN dungeon_floor f ON f.area=s.area AND f.ui_map=s.ui_map
                WHERE s.entity_type='npc' AND s.entity_id=11489 AND s.area=10023
            """):
                candidates[(area, ui_map, floor)].append((x, y))
        points = []
        for (area, ui_map, floor), positions in sorted(candidates.items(), key=lambda kv: (-len(kv[1]), kv[0])):
            # Choose an observed spawn near the middle, never a midpoint between spawns.
            mx, my = (median(values) for values in zip(*positions))
            x, y = min(positions, key=lambda p: ((p[0]-mx)**2 + (p[1]-my)**2, p))
            point = {"area": 189000 + ui_map if area == 796 and ui_map in (302, 303, 304, 305) else area, "x": x, "y": y}
            if ui_map:
                point.update(map=ui_map, floor=floor)
            points.append(point)
        if points:
            record["points"] = points
        if observed_areas:
            record["areas"] = sorted(observed_areas, key=lambda area: (area != home_area, area))
        if kind == "npc" and eid == 262465 and not observed_areas:
            record["areas"] = [16732]  # Daewyn's body inside Excavation Site: Wetlands.
        if kind == "npc" and eid == 16033 and home_area == 10074:
            record["zoneName"] = "Blackrock Mountain"  # Explicit in quest 8966; unmapped interior.
        if kind == "object" and eid == 112877:
            # Back to Uldaman supplies the phial; Find the Gems calls for its use.
            item = con.execute("""
                SELECT i.id, i.name FROM m_quest q JOIN m_item i ON i.id=q.source_item_id
                WHERE q.id=2200 AND i.id=7667
            """).fetchone()
            if item:
                record.update(useItemId=item[0], useItem=item[1])
        entities[f"{kind}/{eid}"] = record
    # An instance can have artwork even when its quests only have outdoor
    # contacts. Choose the first actual floor with an available texture.
    area_names = {area: d["name"] for d in dungeons if d.get("instanceType") == 1 for area in d["areas"]}
    previews = {}
    for area, map_id, floor in con.execute("SELECT area, ui_map, floor FROM dungeon_floor ORDER BY floor, ui_map"):
        name = area_names.get(area)
        if name and name not in previews and (maps_dir / f"{map_id}.webp").is_file():
            previews[name] = {"map": map_id, "floor": floor}
    for parent, wings in forever_dungeons.WINGS.items():
        for wid, _, _, _, ui_map, *_ in wings:
            floor = con.execute("SELECT floor FROM dungeon_floor WHERE area=? AND ui_map=?", (parent, ui_map)).fetchone()
            if floor and (maps_dir / f"{ui_map}.webp").is_file():
                previews[area_names[wid]] = {"map": ui_map, "floor": floor[0]}
    return {"relations": relations, "entities": entities, "previews": previews, "instanceAreas": instance_area_ids(con, dungeons),
            "floorWings": forever_dungeons.FLOOR_WINGS}


def main() -> None:
    courier_parcels = forever_couriers.load()
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    args = parser.parse_args()

    db_path = args.source / "forever.sqlite"
    maps_dir = args.source / "maps" / "forever"
    out: Path = args.out
    out.mkdir(parents=True, exist_ok=True)
    (out / "maps").mkdir(parents=True, exist_ok=True)

    source = open_db(db_path)
    try:
        con, hyjal = forever_hyjal.include(source)
    finally:
        source.close()
    forever_chain_quests.include(con)
    forever_azshara.include(con)
    subprocess.run(["node", str(HERE / "terrain.mjs"), str(db_path), str(out / "terrain.bin")], check=True)
    maps = load_maps(con, maps_dir)
    map_by_area = {m["area"]: m for m in maps if m["area"] and m["kind"] == 3}
    tram = passenger_transit.tram_points(con, map_by_area)
    instance_doors = reviewed_instance_doors.exit_doors(con, map_by_area)
    continent_maps = {m["id"]: m for m in maps if m["kind"] == 2}
    world_map = next((m for m in maps if m["kind"] == 1), None)

    zone_rows = rows(
        con,
        'SELECT "ID", "AreaName_lang", "ZoneName", "ContinentID", "ParentAreaID", "ExplorationLevel" '
        'FROM client_areatable',
    )
    zones_raw = {r["ID"]: dict(r) for r in zone_rows}
    parent_of = {r["ID"]: int(r["ParentAreaID"] or 0) for r in zone_rows}

    def map_zone(area: int | None) -> int | None:
        """Walk up from a sub-zone (Northshire) to the zone that has a map (Elwynn)."""
        seen = set()
        z = area
        while z and z not in seen:
            seen.add(z)
            if z in map_by_area:
                return z
            z = parent_of.get(z, 0)
        return area if area in zones_raw else None

    spawns, zone_centers = load_spawns(con)
    # Sergeant Ulka offered the Alcaz quests at this camp in the 71139 NPC recordings.
    if not spawns.get(("npc", 260383)):
        spawns["npc", 260383] = [dict(zone=15, area=15, x=70.30, y=18.96, source="quest-window")]
    # Sully's later quests use his graveyard spawn, after the tavern introduction.
    if not spawns.get(("npc", 260271)):
        spawns["npc", 260271] = [dict(zone=15, area=15, x=63.5, y=42.4)]
    instance_floor_ids = {r[0] for r in con.execute("SELECT area FROM dungeon")}
    # m_spawn supplies percentages in the recorded area. Only place them on
    # that map (or keep a known instance frame for its dungeon). It takes a
    # separate, verified world transform to map an interior onto an outdoor map.
    normalized_centers: dict[int, list[tuple[float, float]]] = defaultdict(list)
    for locs in spawns.values():
        for entry in locs:
            entry["area"] = entry["zone"]
            if entry["area"] not in map_by_area and entry["area"] not in instance_floor_ids:
                entry["zone"] = 0
            if entry["zone"]:
                normalized_centers[entry["zone"]].append((entry["x"], entry["y"]))
        # Coordinates on an unknown map cannot be plotted on the parent zone.
        # Dungeon/contact data still preserves the source area and the entity.
        locs[:] = [entry for entry in locs if entry["zone"]]
    if normalized_centers:
        zone_centers = {
            z: {"x": round(median([p[0] for p in pts]), 2), "y": round(median([p[1] for p in pts]), 2), "count": len(pts)}
            for z, pts in normalized_centers.items()
        }

    faction_names = {
        int(r["ID"]): str(r["Name_lang"])
        for r in rows(con, 'SELECT "ID","Name_lang" FROM client_faction')
        if r["Name_lang"]
    }

    # Which playable races can ever gain reputation with a faction. The client stores
    # four reputation groups per faction, each with a 64-bit race mask plus the base and
    # maximum standing for those races. A race whose maximum equals its base (the enemy
    # capitals sit at -42000/-42000) can never move, so it is not worth offering.
    race_bits = {rid: 1 << bit for rid, bit in con.execute("SELECT ID, PlayableRaceBit FROM client_chrraces")
                 if rid in RACES}
    playable_mask = sum(race_bits.values())
    playable_classes = set(map(tuple, con.execute("SELECT RaceID, ClassID FROM client_charbaseinfo")))

    def rep_group_races(row, group: int) -> int:
        low = int(row[f"ReputationRaceMasks{group}_0"]) & 0xFFFFFFFF
        high = int(row[f"ReputationRaceMasks{group}_1"]) & 0xFFFFFFFF
        return ((high << 32) | low) & playable_mask

    def faction_race_mask(row: dict) -> int:
        groups = []
        for group in range(4):
            mask = rep_group_races(row, group)
            groups.append((mask, int(row[f"ReputationBase_{group}"]), int(row[f"ReputationMax_{group}"])))
        mask = 0
        for bit in race_bits.values():
            found = next(((base, top) for group_mask, base, top in groups if group_mask & bit), None)
            if found is None or found[1] > found[0]:
                mask |= bit
        return mask

    faction_rows = rows(con, "SELECT * FROM client_faction")
    faction_races = {int(r["ID"]): faction_race_mask(dict(r)) for r in faction_rows}
    reputation_bases = {
        int(r["ID"]): [
            {"races": mask,
             "classes": int(r[f"ReputationClassMask_{k}"]), "points": int(r[f"ReputationBase_{k}"])}
            for k in range(4) if (mask := rep_group_races(r, k))
        ] for r in faction_rows if r["ReputationIndex"] >= 0
    }
    faction_parents = {
        int(r["ID"]): int(r["ParentFactionID"] or 0)
        for r in rows(con, 'SELECT "ID","ParentFactionID" FROM client_faction')
    }

    # A same-side capital guard cannot be farmed when the client's racial
    # reputation entry has FACTION_FLAG_PEACE_FORCED (0x10). The friendly_to
    # label alone also covers attackable neutral wildlife and trading factions.
    city_peace = {}
    for faction in faction_rows:
        parent = faction["ParentFactionID"]
        if parent not in (67, 469) or faction["ReputationIndex"] < 0:
            continue
        side = "Horde" if parent == 67 else "Alliance"
        protected = 0
        for race, bit in race_bits.items():
            if RACES[race][1] != side:
                continue
            group = next((k for k in range(4) if rep_group_races(faction, k) & bit), None)
            if group is not None and not faction[f"ReputationClassMask_{group}"] and faction[f"ReputationFlags_{group}"] & 0x10:
                protected |= bit
        if protected:
            city_peace[faction["ID"]] = (side, protected)
    peace_templates = {}
    reputation_templates = {}
    for template, faction_id, friend_group in con.execute("SELECT ID, Faction, FriendGroup FROM client_factiontemplate"):
        if faction_id in reputation_bases:
            reputation_templates[template] = faction_id
        if faction_id in city_peace:
            side, protected = city_peace[faction_id]
            if friend_group & (4 if side == "Horde" else 2):
                peace_templates[template] = (side[0], [faction_id, protected])

    npc_rows = rows(con, "SELECT id, name, subname, min_level, max_level, rank, zone_id, faction_id, friendly_to, npc_flags FROM m_npc")
    npcs = {r["id"]: dict(r) for r in npc_rows}
    # The Forever tooltips for this Eastern Plaguelands patrol show level 60
    # rare elites. The merged templates still carry levels 43 and 45.
    # https://nether.wowhead.com/forever/tooltip/npc/10819
    for nid in (10818, 10819, 10820):
        if nid in npcs:
            npcs[nid].update(min_level=60, max_level=60, rank=2)
    reviewed_instance_objectives.correct_dalaran_spawns(npcs, spawns)
    if (guard := npcs.get(12474)) and guard["zone_id"] == 1637:
        if {p["zone"] for p in spawns.get(("npc", 12474), [])} == {331}:
            guard["zone_id"] = 331
    reviewed_combat_camps.apply_levels(npcs)
    npc_names = {r["id"]: r["name"] for r in npc_rows}

    object_rows = rows(con, "SELECT id, name, zone_id FROM m_object")
    objects = {r["id"]: dict(r) for r in object_rows}
    for oid, name in MISSING_OBJECT_NAMES.items():
        objects.setdefault(oid, {"id": oid, "name": name, "zone_id": None})
    for oid, points in OBSERVED_OBJECT_LOCATIONS.items():
        if not spawns.get(("object", oid)):
            spawns["object", oid] = [{"zone": zone, "area": zone, "x": x, "y": y} for zone, x, y in points]
    # Each of these five separate Sunnyglade pickups yielded a Twilight Page.
    objects[623246] = {"id": 623246, "name": "Twilight Page", "zone_id": 16591}
    spawns["object", 623246] = [{"zone": 16591, "area": 16591, "x": x, "y": y}
                               for x, y in ((45.43, 55.91), (46.44, 52.78), (46.25, 52.24),
                                            (45.02, 51.89), (44.26, 50.38))]
    object_names = {oid: row["name"] for oid, row in objects.items()}
    contact_evidence = json.loads((HERE / "forever-quest-contacts.json").read_text(encoding="utf-8"))
    for kind, eid, name in contact_evidence["names"]:
        if kind == "npc" and eid not in npcs:
            npcs[eid] = dict.fromkeys(("subname", "min_level", "max_level", "rank", "zone_id", "friendly_to", "faction_id"))
            npcs[eid].update(id=eid, name=name)
            npc_names[eid] = name
        elif kind == "object" and eid not in objects:
            objects[eid] = {"id": eid, "name": name, "zone_id": None}
            object_names[eid] = name
    for kind, eid, area, x, y in contact_evidence["locations"]:
        points = spawns.setdefault((kind, eid), [])
        if area in map_by_area and not any(p["zone"] == area for p in points):
            points.append({"zone": area, "area": area, "x": x, "y": y})

    item_rows = rows(con, "SELECT id, name, item_level, required_level, class, subclass, start_quest FROM m_item")
    items = {r["id"]: dict(r) for r in item_rows}
    item_names = {r["id"]: r["name"] for r in item_rows}
    forever_client_starters.add_missing_items(items, item_names)
    # Forever tooltips for these same IDs retain the recipes under updated names.
    item_names.update({3388: "Lesser Troll's Blood Elixir", 2454: "Elixir of Minor Strength",
                       7928: "Ornate Mithril Shoulders", 3825: "Elixir of Lesser Fortitude",
                       13890: "Raw Plated Armorfish", 3391: "Elixir of Ogre Strength",
                       8951: "Elixir of Defense", 5996: "Draught of Water Breathing"})
    # A recorded kill/loot link does not imply that the local snapshot includes
    # its entity definition. Fill the missing definitions from reviewed tooltips.
    for key, fields in reviewed.ENTITIES.items():
        kind, identity = key.split("/")
        eid = int(identity)
        if kind == "object":
            objects.setdefault(eid, {"id": eid, "name": fields["name"], "zone_id": None})
            object_names.setdefault(eid, fields["name"])
        elif kind == "item":
            items.setdefault(eid, {"id": eid, "name": fields["name"], "item_level": fields.get("itemLevel"),
                                   "required_level": fields.get("requiredLevel"), "start_quest": None})
            item_names.setdefault(eid, fields["name"])
        else:
            npc_names.setdefault(eid, fields["name"])
            if eid not in npcs and "level" in fields:
                npcs[eid] = dict(id=eid, name=fields["name"], min_level=fields["level"], max_level=fields["level"],
                                 rank=fields["rank"], subname=None, zone_id=None, faction_id=None, friendly_to=None, npc_flags=0)
    # The base row has an elite rank but no levels or zone.
    npcs[270451].update(min_level=62, max_level=62, zone_id=46)
    for key, (zone, x, y) in reviewed.ENTITY_PINS.items():
        kind, identity = key.split("/")
        points = spawns.setdefault((kind, int(identity)), [])
        if zone in map_by_area and not any(p["zone"] == zone for p in points):
            points.append({"zone": zone, "area": zone, "x": x, "y": y})
    # Profession create-item spells usually carry the crafted item's exact name.
    # That is the only craftability signal in the client-derived data.
    spell_names = dict(con.execute("SELECT ID, Name_lang FROM client_spellname WHERE Name_lang IS NOT NULL"))
    craft_names = {name.strip().lower() for name in spell_names.values() if name}

    quest_rewards: dict[int, list[dict]] = defaultdict(list)
    for r in rows(con, "SELECT quest_id, item_id, count, choice FROM m_quest_reward"):
        quest_rewards[int(r["quest_id"])].append(
            {"id": int(r["item_id"]), "count": int(r["count"] or 1), "choice": bool(r["choice"])}
        )

    with (HERE / "forever-skinning.csv").open(encoding="utf-8", newline="") as evidence:
        skin_yields = {(int(r["item"]), int(r["npc"]), r["sources"]):
                       float(r["mean_per_skin"]) if r["mean_per_skin"] else None for r in csv.DictReader(evidence)}
    unconfirmed_drops, ambient_peace = friendly_loot.load_rules()
    item_sources_raw = [r for r in rows(con, "SELECT item_id, from_type, from_id, chance, sources FROM m_item_source")
                        if not is_reference_alias(r) and not friendly_loot.is_unconfirmed(r, unconfirmed_drops)
                        and not reviewed_local_loot.false_alias(r)]
    observed_npcs = {r["from_id"] for r in item_sources_raw if r["from_type"] == "npc" and
                     friendly_loot.LIVE.intersection((r["sources"] or "").split(","))}
    variable_objects = variable_loot_objects(item_sources_raw, object_names, item_names)
    pocket_rates = json.loads(reviewed_pickpockets.DATA.read_text(encoding="utf-8"))
    item_sources: dict[int, list[dict]] = defaultdict(list)
    for r in item_sources_raw:
        # Observations of a player-created camp vendor are not returnable shops.
        if r["from_type"] == "vendor" and r["from_id"] in reviewed_vendor_offers.CAMP_BOTS:
            continue
        # Questie's northern Brinescale pin contradicts observed Akiris Reed drops.
        # Keep the trident from this mob and any future corroborated reed record.
        # https://www.wowhead.com/forever/item=4029/akiris-reed#comments
        if (r["item_id"], r["from_type"], r["from_id"], r["chance"], r["sources"]) == (4029, "npc", 262397, None, "questie"):
            continue
        # Windsor's two documents have the same name, but each bears its
        # own boss's signature. Argelmach drops 11465, not Angerforge's 11464.
        if (r["item_id"], r["from_type"], r["from_id"], r["sources"]) == (11464, "npc", 8983, "questie_drops"):
            continue
        # Gathering Fel Creep requires a Felwood herb. Mishellena is an
        # Alliance flight master with neither a corpse nor a skinning table.
        if (r["item_id"], r["from_type"], r["from_id"], r["sources"]) == (11514, "npc", 12578, "questie_drops"):
            continue
        # All 54 School of Tastyfish locations belong to tournament event 15.
        # Ordinary routes have other eel swarms.
        if (r["from_type"], r["item_id"], r["from_id"]) == ("object", 13422, 180248):
            continue
        contributors = (r["sources"] or "").split(",")
        rate = float(r["chance"] or 0)
        # Contributor measurements count actual item quantities. Other sources
        # supply probabilities, and a value above 100% has no usable meaning
        # (e.g. 13.0 for Worn Dragonscale on Onyxia's Elite Guard).
        if rate > 1 and "contrib_measure" not in contributors:
            rate = 0
        kind = r["from_type"]
        if kind == "object" and (r["from_id"] in FISHING_MARKERS or r["from_id"] == EEL_SWARM):
            kind = "fishing"
        source = {"type": kind, "id": r["from_id"], "chance": rate}
        skin_key = (r["item_id"], r["from_id"], r["sources"])
        if kind == "npc" and skin_key in skin_yields:
            level = npcs[r["from_id"]]["max_level"]
            if level:
                source["skinningSkill"] = max(1, (level - 10) * 10 if level < 20 else level * 5)
                # Price repetitions per successful skin. An item per corpse
                # observation can include players who killed but did not skin.
                if skin_yields[skin_key] is not None:
                    source["chance"] = skin_yields[skin_key]
        if not source["chance"]:
            if source["type"] == "npc" and "collector" in contributors:
                # The collector records item IDs against looted corpse GUIDs.
                source["observedLoot"] = True
            if source["type"] == "object" and source["id"] in variable_objects:
                source["randomLoot"] = True
        reviewed_pickpockets.apply_pickpocket_source(item_sources[r["item_id"]], r, source, pocket_rates)

    observed_quest_drops: dict[tuple[int, int], set[int]] = defaultdict(set)
    corpse_loot_sites = {}
    with (HERE / "forever-loot-observations.csv").open(encoding="utf-8", newline="") as evidence:
        for row in csv.DictReader(evidence):
            quest, item, npc = (int(row[key]) for key in ("quest", "item", "npc"))
            observed_npcs.add(npc)
            if row["locations"]:
                # Validated outdoor loot positions identify a real camp even when
                # the imported NPC has no spawn rows. They do not measure density.
                sites = [{"zone": zone, "area": zone, "x": x, "y": y}
                         for zone, x, y in json.loads(row["locations"]) if zone in map_by_area]
                if sites:
                    corpse_loot_sites[quest, item, npc] = sites
            if quest:
                observed_quest_drops[quest, item].add(npc)
                continue
            existing = next((s for s in item_sources[item] if s["type"] == "npc" and s["id"] == npc), None)
            if existing is None:
                item_sources[item].append({"type": "npc", "id": npc, "chance": 0, "observedLoot": True})
            elif not existing["chance"]:
                existing["observedLoot"] = True

    for item, name in ((266424, "Twilight Page"), (265821, "Twilight Key"), (18802, "Shadowy Potion"),
                       (211816, "Warsong Battle Drum"), (forever_reputation_quests.MOTE, forever_reputation_quests.MOTE_NAME),
                       *forever_reputation_quests.TOOLS.items()):
        items[item] = {"id": item, "name": name, "item_level": 1, "required_level": None, "start_quest": None}
        item_names[item] = name
    item_sources[266424].append({"type": "object", "id": 623246, "chance": 1.0, "observedLoot": True})
    item_sources[265821].append({"type": "npc", "id": 256799, "chance": 0.4358, "observedLoot": True})
    item_sources[18802].append({"type": "vendor", "id": 14437, "chance": 0})
    item_sources[19016] = [s for s in item_sources[19016] if (s["type"], s["id"]) != ("npc", 14347)]
    # Both a recorded loot window and an independent player identify this
    # Neophyte. The small sample cannot establish an eligible player's rate.
    item_sources[266427].append({"type": "npc", "id": 256798, "chance": 0, "observedLoot": True})
    # https://www.wowhead.com/forever/npc=270451/executor-asharell
    item_sources[279415] = [{"type": "npc", "id": 270451, "chance": round(167 / 228, 6), "observedLoot": True}]
    apply_reviewed_loot(item_sources, items, item_names)
    reviewed_class_actions.confirm_fire_totem_loot(item_sources)
    forever_azshara.confirm_loot(item_sources)
    apply_runecloth_drops(item_sources, npcs)
    # Measured Forever drops.
    # https://wowfwiki.com/wiki/Al%27Aketh_Cultist%27s_Ear
    for source in item_sources[258771]:
        if source["type"] == "npc" and source["id"] == 252664 and not source["chance"]:
            source.update(chance=round(34 / 137, 6), observedLoot=True)
    apply_reference_yields(item_sources, npcs)
    for npc in negolash.SUMMONED_NPCS:
        spawns.pop(("npc", npc), None)

    book_links = "SELECT other_id FROM m_quest_link WHERE quest_id = 97286 AND kind = 'pre_any'"
    books = {r["other_id"] for r in rows(con, book_links)}
    quest_rows = rows(
        con,
        f"SELECT * FROM m_quest WHERE (COALESCE(hidden, 0) = 0 OR id IN ({book_links})) "
        # Blizzard's Forever hotfix 24315281 excludes the repeatable Encrypted Twilight Texts.
        "AND id != 8319 AND COALESCE(status, 'available') != 'removed' ORDER BY id",
    )
    dungeon_packets = forever_dungeons.quest_packets()
    quest_rows = forever_dungeons.merge_quest_rows(quest_rows, dungeon_packets)
    forever_reputation_quests.add_quests(quest_rows)
    quest_ids = {r["id"] for r in quest_rows}
    # An old quest can remain in an imported completion history after it is retired.
    historical_quest_ids = {r["id"] for r in rows(con, "SELECT id FROM m_quest")}
    leads_to = {r["id"]: r["breadcrumb_for"] for r in quest_rows if r["breadcrumb_for"] in quest_ids}

    # XP fallback: the game's quest XP table at "same level" difficulty.
    questxp = {
        r["ID"]: [r[f"Difficulty_{i}"] for i in range(10)]
        for r in rows(con, "SELECT * FROM client_questxp")
    }

    links: dict[int, dict[str, list[int]]] = defaultdict(lambda: defaultdict(list))
    for r in rows(con, "SELECT quest_id, kind, other_id, sources FROM m_quest_link"):
        if r["quest_id"] in quest_ids and r["other_id"] is not None:
            kind = r["kind"]
            # The Forever run on the quest page shows both tasks offered directly by
            # Stoutfist. The series header alone misclassifies the optional introduction.
            # https://www.wowhead.com/forever/quest=98221/from-the-ashes
            if (r["quest_id"], kind, r["other_id"], r["sources"]) == (98221, "pre_all", 473, "wowhead_series"):
                kind = "breadcrumb"
            links[r["quest_id"]][kind].append(int(r["other_id"]))
    for lead, target in leads_to.items():
        if lead not in links[target]["breadcrumb"]:
            links[target]["breadcrumb"].append(lead)

    relations: dict[int, dict[str, list[tuple[str, int]]]] = defaultdict(lambda: defaultdict(list))
    for r in rows(con, "SELECT quest_id, role, entity_type, entity_id FROM m_quest_relation"):
        if r["quest_id"] in quest_ids:
            relations[r["quest_id"]][r["role"]].append((r["entity_type"], int(r["entity_id"])))
    for qid, role, kind, eid in contact_evidence["contacts"]:
        if qid in quest_ids and not relations[qid][role]:
            relations[qid][role].append((kind, eid))
    forever_reputation_quests.add_contacts(relations)
    forever_regional_windows.apply_relations(relations, links)
    forever_riding.apply_relations(relations, links)
    # Forever accepts all volumes at the two librarians. Some late volumes
    # still list the Season of Discovery mage trainers in the upstream tables.
    for qid in books & quest_ids:
        for role in ("start", "end"):
            relations[qid][role] = [("npc", npc) for npc in forever_chain_gates.LIBRARIANS]
    # The Alliance Magram delivery uses the same captain and quartermaster
    # recorded on the corresponding Gelkis and Horde delivery variants.
    relations[93226]["start"] = [("npc", 5396)]
    relations[93226]["end"] = [("npc", 253139)]

    objectives: dict[int, list[dict]] = defaultdict(list)
    for r in rows(
        con,
        "SELECT quest_id, idx, type, target_id, amount, text, extra FROM m_quest_objective ORDER BY quest_id, idx",
    ):
        if r["quest_id"] in quest_ids:
            objectives[r["quest_id"]].append(dict(r))
    # Three Kings of Flame, Forever 1.60.1.71346. The third item now drops in Burning Steppes.
    for objective in objectives.get(8961, []):
        if objective["type"] == "item" and objective["target_id"] == 21989:
            objective["target_id"] = 279415
    objectives[94879] = [{"quest_id": 94879, "idx": 1, "type": "item", "target_id": 266424,
                          "amount": 5, "text": None, "extra": None}]
    objectives[94888] = [{"quest_id": 94888, "idx": 1, "type": "creature", "target_id": 272737,
                          "amount": 5, "text": "Farholde Scouts rescued", "extra": None}]
    # The item-starting log is also the sole client objective. The raw
    # requirement only names the log and has no structured item relation.
    objectives[94885] = [{"quest_id": 94885, "idx": 1, "type": "item", "target_id": 266427,
                          "amount": 1, "text": None, "extra": None}]

    triggers = {
        r["ID"]: (float(r["Pos_0"]), float(r["Pos_1"]), r["ContinentID"])
        for r in rows(con, 'SELECT "ID","Pos_0","Pos_1","ContinentID" FROM client_areatrigger')
    }

    class_req_quests: dict[int, list[dict]] = defaultdict(list)
    for r in rows(con, "SELECT requirement_id, quest_id FROM m_class_requirement_quest"):
        class_req_quests[r["quest_id"]].append({"requirement": r["requirement_id"]})

    req_rows = {r["id"]: dict(r) for r in rows(con, "SELECT * FROM m_class_requirement")}
    for qid, entries in class_req_quests.items():
        for e in entries:
            req = req_rows.get(e["requirement"])
            if req:
                e["name"] = req["name"]
                e["classId"] = req["class_id"]
                e["minLevel"] = req["min_level"]
                e["spellId"] = req["spell_id"]

    # Quests that live inside a dungeon, for dungeon guides and level ranges.
    dungeon_rows = rows(con, """
        SELECT d.*, cm.MapName_lang AS client_name, cm.InstanceType AS instance_type
        FROM dungeon d
        LEFT JOIN dungeon_map dm ON dm.area = d.area
        LEFT JOIN client_areatable a ON a.ID = d.area
        LEFT JOIN client_map cm ON cm.ID = COALESCE(dm.map, a.ContinentID)
            AND cm.InstanceType IN (1, 2)
    """)
    forever_dungeons.add_source_rows(dungeon_rows)
    dungeon_areas: dict[int, set[int]] = {}
    dungeon_names_by_area = {}
    dungeon_entrance_by_area: dict[int, int | None] = {}
    instance_entrances = {}
    for r in dungeon_rows:
        areas = {int(r["area"])}
        try:
            alt = json.loads(r["alt_areas"]) if r["alt_areas"] and r["alt_areas"] != "null" else []
            areas.update(int(a) for a in alt)
        except (TypeError, ValueError):
            pass
        dungeon_areas[int(r["area"])] = areas
        entrance_zone = int(r["entrance_zone"]) if r["entrance_zone"] is not None else None
        for area in areas:
            dungeon_entrance_by_area[area] = entrance_zone
            dungeon_names_by_area[area] = r["name"]
            if r["instance_type"] in (1, 2) and entrance_zone and r["entrance_x"] is not None and r["entrance_y"] is not None:
                instance_entrances[area] = {"area": area, "zone": entrance_zone, "x": r["entrance_x"], "y": r["entrance_y"]}

    # Some bosses are known to inhabit an instance but have no floor coordinates.
    # The dungeon card names the encounter and navigates to the instance entrance.
    # Keep these markers out of outdoor item farming and real NPC spawn records.
    encounter_entrances = {
        r["entity_id"]: instance_entrances[r["zone_id"]] for r in rows(con, """
            SELECT DISTINCT s.entity_id, s.zone_id FROM m_spawn s
            JOIN m_npc n ON n.id = s.entity_id AND n.zone_id = s.zone_id
            WHERE s.entity_type = 'npc' AND s.x = -1 AND s.y = -1
        """) if r["zone_id"] in instance_entrances
    }
    # Some summoned quest contacts have only an instance ID. For these the
    # dungeon planner can navigate to the entrance and name the contact inside.
    # Keep this distinct from actual floor coordinates and outdoor spawns.
    contact_areas = defaultdict(set)
    for kind, eid, area in con.execute("SELECT DISTINCT entity_type, entity_id, zone_id FROM m_spawn"):
        if area:
            contact_areas[(kind, eid)].add(area)
    # Daewyn's body starts Fallen in the Fen, inside Excavation Site: Wetlands.
    contact_areas[("npc", 262465)].add(16732)

    def item_locations(item_id: int, prefer_zone: int | None, starter: bool = False, quest_id: int | None = None) -> list[dict]:
        found = []
        sources = item_sources.get(item_id, [])
        observed = observed_quest_drops.get((quest_id, item_id)) if quest_id else None
        if observed:
            # These windows belonged to this exact quest. Keep a faction or class
            # variant from inheriting evidence collected on the other variant.
            existing = {s["id"] for s in sources if s["type"] == "npc"}
            sources = [dict(s, observedLoot=True) if s["type"] == "npc" and s["id"] in observed and not s["chance"]
                       else s for s in sources]
            sources.extend({"type": "npc", "id": npc, "chance": 0, "observedLoot": True}
                           for npc in sorted(observed - existing))
        for src in sorted(sources, key=lambda s: (-s["chance"], not s.get("observedLoot"), not s.get("documentedLoot"))):
            kind = src["type"]
            if kind in ("npc", "pickpocket"):
                locs = spawns.get(("npc", src["id"]), [])
                if kind == "npc":
                    locs = corpse_loot_sites.get((quest_id, item_id, src["id"]),
                                                 corpse_loot_sites.get((0, item_id, src["id"]), locs))
                encounter_area = npcs.get(src["id"], {}).get("zone_id")
                if not locs and src.get("documentedLoot") and encounter_area in instance_entrances:
                    locs = [{**instance_entrances[encounter_area], "instanceEntrance": True}]
                elif starter and not locs and src["chance"] > 0 and src["id"] in encounter_entrances:
                    locs = [encounter_entrances[src["id"]]]
            elif kind in ("object", "fishing"):
                locs = fishing_points(src, spawns.get(("object", src["id"]), []))
            elif kind == "vendor":
                locs = spawns.get(("npc", src["id"]), [])
            else:
                continue
            locs = reviewed_instance_objectives.loot_locations(item_id, src, locs, instance_entrances)
            for entry in reviewed_local_loot.loot_locations(item_id, src, locs):
                point = {**entry, "source": kind, "sourceId": src["id"], "chance": src["chance"]}
                if "dropQuantity" in src:
                    point.update(dropQuantity=src["dropQuantity"], reportedChance=src["reportedChance"])
                for flag in ("observedLoot", "documentedLoot", "randomLoot", "skinningSkill"):
                    if src.get(flag):
                        point[flag] = src[flag]
                found.append(point)
        if prefer_zone is not None:
            preferred = [e for e in found if e["zone"] == prefer_zone]
            if preferred:
                found = preferred + [e for e in found if e["zone"] != prefer_zone]
        # De-duplicate by zone/position, keep the best few.
        seen = set()
        unique = []
        for e in found:
            key = (e["zone"], round(e["x"] / 3), round(e["y"] / 3))
            if key in seen:
                continue
            seen.add(key)
            unique.append(e)
            if len(unique) >= 8:
                break
        if observed:
            # Keep one real waypoint per witnessed quest-specific mob. The
            # global item catalog cannot carry this evidence to other quests.
            missing = observed - {p["sourceId"] for p in unique if p["source"] == "npc"}
            for point in found:
                if point["source"] == "npc" and point["sourceId"] in missing:
                    unique.append(point)
                    missing.remove(point["sourceId"])
        return unique

    def visit_locations(obj: dict, quest_extra: str | None, prefer_zone: int | None) -> list[dict]:
        # An escort/event endpoint alone does not explain how to complete it.
        # For visits, confirm the wording and map percentages independently
        # in the objective record and in the quest's trigger_end field.
        text = obj["text"] or ""
        if not text.lower().startswith(("traverse ", "scout ", "locate ", "explore ", "fully explore ", "survey ", "visit ",
                                        "enter ", "find a corrupt furbolg camp", "find the source of the strange blue aura",
                                        "find where ", "find magus rimtori's camp", "search for the temple ", "search the altar ",
                                        "discover darkwhisper gorge", "investigate cave ", "investigate a circle", "find a way into ")):
            return []
        extras = json.loads(quest_extra or "{}")
        end = extras.get("trigger_end") if isinstance(extras, dict) else None
        observed = json.loads(obj["extra"] or "{}")
        if not isinstance(end, list) or len(end) < 2 or end[0] != text or not isinstance(observed, dict):
            return []
        landmarks_by_zone = end[1]
        # Zone 1 has also been serialized as a one-element Lua array. Accept
        # that form only when the objective and the quest agree on its zone.
        if isinstance(landmarks_by_zone, list) and len(landmarks_by_zone) == 1 and prefer_zone == 1 and set(observed) == {"1"}:
            landmarks_by_zone = {"1": landmarks_by_zone[0]}
        if not isinstance(landmarks_by_zone, dict):
            return []
        found = []
        for key, landmarks in landmarks_by_zone.items():
            points = observed.get(key)
            if not key.isdecimal() or int(key) not in map_by_area or not isinstance(landmarks, list) or not isinstance(points, list):
                continue
            for xy in landmarks:
                if (isinstance(xy, list) and len(xy) == 2
                        and all(type(n) in (float, int) and 0 <= n <= 100 for n in xy)
                        and any(isinstance(point, list) and point[:2] == xy for point in points)):
                    found.append({"zone": int(key), "area": int(key), "x": xy[0], "y": xy[1], "source": "trigger"})
        return found

    def fishing_locations(item_id: int, quest_extra: str | None) -> list[dict]:
        name = item_names.get(item_id)
        if not name or not quest_extra or "extra_objectives" not in quest_extra:
            return []
        labels = {f"Fish for {name}", f"Fish for {name}s"}
        fishing = []
        for hint in json.loads(quest_extra).get("extra_objectives", []):
            if not isinstance(hint, list) or len(hint) < 3 or not isinstance(hint[2], str) or hint[2] not in labels or not isinstance(hint[0], dict):
                continue
            for zid, points in hint[0].items():
                if not zid.isdecimal() or int(zid) not in map_by_area or not isinstance(points, list):
                    continue
                for xy in points:
                    if isinstance(xy, list) and len(xy) >= 2 and all(type(v) in (int, float) and 0 <= v <= 100 for v in xy[:2]):
                        fishing.append({"zone": int(zid), "area": int(zid), "x": xy[0], "y": xy[1], "source": "fishing"})
        return fishing

    def objective_locations(obj: dict, prefer_zone: int | None, quest_extra: str | None) -> list[dict]:
        kind = obj["type"]
        target = obj["target_id"]
        qid = obj["quest_id"]
        if qid in reviewed.QUESTS and reviewed.QUESTS[qid].get("work"):
            work_zone = reviewed.WORK_ZONES.get(qid, prefer_zone)
            if kind == "trigger":
                return reviewed.action_locations(obj, spawns, work_zone)
            if kind in ("creature", "talk", "object"):
                entity = "object" if kind == "object" else "npc"
                if qid == 95682:  # The named Dragonmaw are inside Excavation Site: Wetlands.
                    return [p for p in spawns.get((entity, target), []) if p["area"] == 16732]
                return [p for p in spawns.get((entity, target), []) if p["zone"] == work_zone]
        if kind == "trigger" and (visited := visit_locations(obj, quest_extra, prefer_zone)):
            return visited
        if target is None:
            return []
        # A summoned demon can share one NPC ID across several cities, but
        # each Binding quest specifies the particular circle used by its item.
        if kind == "creature" and (name := npc_names.get(target, "")) and name.startswith("Summoned ") and quest_extra:
            action = "Summon the " + name.removeprefix("Summoned ")
            for hint in json.loads(quest_extra).get("extra_objectives", []):
                if isinstance(hint, dict) and hint.get("3") == action:
                    circles = [ref[1] for ref in hint.get("5", []) if isinstance(ref, list)
                               and len(ref) == 2 and ref[0] == "object"]
                    if circles:
                        return [point for circle in circles for point in spawns.get(("object", circle), [])]
        if kind in ("creature", "killcredit", "talk"):
            return spawns.get(("npc", int(target)), [])[:8]
        if kind == "object":
            return spawns.get(("object", int(target)), [])[:8]
        if kind == "item":
            return fishing_locations(int(target), quest_extra) + item_locations(int(target), prefer_zone, quest_id=obj["quest_id"])
        if kind == "trigger":
            t = triggers.get(int(target))
            if t:
                return [{"zone": None, "x": t[0], "y": t[1], "source": "trigger"}]
        return []

    def choose_entity(entries: list[tuple[str, int]], prefer_zone: int | None) -> dict | None:
        refs = []
        for kind, eid in entries:
            if kind == "npc":
                ref = make_ref("npc", eid, npc_names, spawns, prefer_zone)
            elif kind == "object":
                ref = make_ref("object", eid, object_names, spawns, prefer_zone)
            elif kind == "item":
                locs = item_locations(eid, prefer_zone, starter=True)
                chosen = loc(locs, prefer_zone)
                ref = {
                    "type": "item",
                    "id": eid,
                    "name": item_names.get(eid, f"item {eid}"),
                    "zone": chosen["zone"] if chosen else None,
                    "area": chosen.get("area") if chosen else None,
                    "x": chosen["x"] if chosen else None,
                    "y": chosen["y"] if chosen else None,
                    "locations": locs,
                }
            else:
                continue
            if kind == "npc" and eid == 16033 and 1583 in instance_entrances:
                approach = {**instance_entrances[1583], "area": 25, "source": "approach"}
                ref.update(approach, locations=[approach], instruction="Enter Blackrock Mountain and use the Extra-Dimensional Ghost Revealer on the balcony outside Blackrock Spire.")
            if kind == "object" and eid == 180652:
                # Questie area 10089 means the Azeroth world map (UiMap 947).
                # Both its point and VMaNGOS GUID 50475 fall south of Tanaris.
                ref["instruction"] = (
                    "Find the southernmost island on the Azeroth world map (29.99, 89.15), beyond the Tanaris map. "
                    "Before the fatigue crossing, find Meridith the Mermaiden underwater in Tanaris (59.43, 96.05). "
                    "While Draconic for Dummies is active, you can take the optional Love Song for Narain, "
                    "deliver her letter and return to her for the swim-speed buff. "
                    "Swim south from the crashed gyrocopter on Land's End Beach to the second island, "
                    "past the metal framework. Turn in Draconic for Dummies at the dirt and pick up rAnS0m there.")
            if kind == "npc" and ref["name"] == "Caretaker Alaric":
                ref["instruction"] = "Enter the crypt in Stromgarde Keep."
            if not ref["locations"] and kind in ("npc", "object"):
                known_areas = contact_areas[(kind, eid)]
                if len(known_areas) == 1:
                    ref["area"] = next(iter(known_areas))
                    entrance = instance_entrances.get(ref["area"])
                    if entrance is not None:
                        ref.update(entrance, locations=[{**entrance, "source": "entrance"}])
            refs.append(ref)
        if not refs:
            return None
        # Retain the recorded contact's identity even when its position is unknown.
        refs.sort(key=lambda r: (not r["locations"], r["zone"] != prefer_zone))
        return refs[0]

    # Some Forever quests have client log labels but no structured objective IDs.
    # Labels can also include a reputation line, an event or a reference to a
    # different entity. Recover only a unique target supported by the quest text.
    requirement_ids = defaultdict(lambda: defaultdict(list))
    for kind, names in (("creature", npc_names), ("item", item_names)):
        for identity, name in names.items():
            if name:
                requirement_ids[name.casefold()][kind].append(identity)
    faction_names = {row["ID"]: row["Name_lang"] for row in faction_rows}

    def recover_requirements(row, structured, end):
        if row["id"] in reviewed.QUESTS:
            return reviewed.reviewed_work(row["id"], structured)
        if not row["requirements"] or any(o["type"] != "reputation" for o in structured):
            return structured, []
        result = list(structured)
        unresolved = []
        prose = (row["objectives_text"] or "").casefold()
        known_rep = {faction_names.get(o["target_id"]) for o in structured if o["amount"] is not None}
        for bound in ("min", "max"):
            if row[f"required_{bound}_rep_value"] is not None:
                known_rep.add(faction_names.get(row[f"required_{bound}_rep_faction"]))
        for index, label in enumerate(json.loads(row["requirements"]), 1):
            if re.fullmatch(r"Money:\d+", label):
                continue
            if label.endswith(":") and label[:-1] in known_rep:
                continue
            if end and end["name"] and re.match(r"(?:speak (?:with|to)|talk to|report to) " +
                    re.escape(end["name"]) + r"(?:\.|$| (?:at|in|near|on)\b)", label, re.I):
                continue
            match = re.fullmatch(r"(.+?)(?: x (\d+))?", label)
            name = match[1].casefold()
            count = int(match[2] or 1)
            ids = requirement_ids.get(name, {})
            # The log can contain non-objective links (including reward items).
            # Require either the named material or an explicit material hand-in.
            named = re.search(r"\b" + re.escape(name) + r"(?:s|es)?\b", prose)
            supplies = re.search(r"\b(?:bring|gather|collect) (?:the )?(?:requested )?(?:materials|ingredients)\b", prose)
            if len(ids.get("item", [])) == 1 and (supplies or (named and not ids.get("creature"))):
                kind = "item"
            elif len(ids.get("creature", [])) == 1 and named and re.search(
                    r"\b(?:slay|kill|defeat)\b[^.!?;]*\b" + re.escape(name) + r"(?:s|es)?\b", prose):
                kind = "creature"
            else:
                unresolved.append(label)
                continue
            result.append({"quest_id": row["id"], "idx": index, "type": kind, "target_id": ids[kind][0],
                           "amount": count, "text": label, "extra": None})
        return result, unresolved

    quests = []
    class_sorts = {-row["ID"]: 1 << (class_id - 1)
                   for row in rows(con, "SELECT ID, SortName_lang FROM client_questsort")
                   for class_id, (name, _) in CLASSES.items() if row["SortName_lang"] == name}
    reputation_dir = args.source / "reputation"
    forever_rep = reputation_dir / "forever.json"
    rep_catalog = json.loads(forever_rep.read_text(encoding="utf-8")) if forever_rep.is_file() else {}
    corrections = {entry["quest"]: entry["reward"] for entry in rep_catalog.get("source_corrections", [])}
    riverglades_rewards = forever_riverglades_rewards.reviewed_rewards()
    cartel_quest_rewards = forever_cartel_quests.load()
    diplomat_quests = forever_diplomat.load()
    cartel_members = forever_cartel_quests.family(faction_rows)
    with (HERE / "forever-loot-quest-levels.csv").open(encoding="utf-8", newline="") as source:
        packet_levels = {(int(row["quest"]), int(row["minimum"])): int(row["level"]) for row in csv.DictReader(source)}
    direct_exchanges = forever_direct_exchanges.load()
    contact_handins = forever_contact_handins.load()
    recorded_xp = forever_quest_xp.load()
    recorded_money = forever_quest_money.load()
    zone_levels: dict[int, list[int]] = defaultdict(list)
    zone_quest_count: Counter[int] = Counter()

    for r in quest_rows:
        r = forever_regional_windows.packet_fields(r, questxp)
        r = forever_riding.packet_fields(r, questxp)
        qid = int(r["id"])
        if qid == 95986:
            # Watcher Cornelius offers and receives the Alliance hunt. The old
            # upstream row lacks both contacts. EG Link records both interactions,
            # the supplied whistle and the quest reward. The Alliance race mask
            # matches the two preceding quests offered to the same character.
            # https://efficient.games/wowf/quests/id95986
            r = {**r, "zone_or_sort": 16591, "min_level": 36, "races_mask": 4294967373, "xp": 3300,
                 "source_item_id": 271779}
            relations[qid]["start"] = relations[qid]["end"] = [("npc", 259352)]
        if r["name"] is None or not str(r["name"]).strip():
            continue
        raw_zone = r["zone_or_sort"]
        area = int(raw_zone) if raw_zone is not None and int(raw_zone) > 0 else None
        area = QUEST_ACTIVITY_AREAS.get(qid, area)
        if area in BATTLEGROUND_AREAS:
            continue
        zone = map_zone(area)
        start_refs = relations.get(qid, {}).get("start", [])
        end_refs = relations.get(qid, {}).get("end", [])
        if qid in dungeon_packets:
            giver, collector = dungeon_packets[qid]["contacts"]
            if giver:
                relations[qid]["start"] = start_refs = [("npc", giver)]
            relations[qid]["end"] = end_refs = [("npc", collector)]
        if qid == 93045:
            # Uthek gives her crystal in Gelkis Village. The ritual is in Desolace,
            # but Nerlokh receives the staff across the border in the Valley of Bones.
            # https://www.wowhead.com/forever/quest=93045/test-your-theory
            relations[qid]["start"] = start_refs = [("npc", 5397)]
        if qid == 79242:
            # The key opens Illari's Loot Cache at the end of the dock.
            relations[qid]["end"] = end_refs = [("object", 418855)]
        if qid == 97328 and end_refs == [("object", 661516)]:
            # Three Forever builds record Wharfmaster Lozgil taking the Stolen Shipments in Booty Bay.
            relations[qid]["end"] = end_refs = [("npc", 4631)]
        # The Gelkis contacts offer and receive these four quests. The database
        # only has the end relations. The Forever quest and NPC listings confirm both.
        # https://foreverquestlog.com/npcs/253096/ and /253177/
        # https://wowfah.com/npc/uthek-the-wise-5397
        gelkis_giver = {92755: 253096, 93044: 5397, 93058: 253177, 93062: 253177}.get(qid)
        if not start_refs and gelkis_giver and ("npc", gelkis_giver) in end_refs:
            relations[qid]["start"] = start_refs = [("npc", gelkis_giver)]
        # Songblade Search leads to the brother, whose body starts Fallen in the Fen.
        # https://www.wowhead.com/forever/quest=95772/songblade-search
        if qid == 95772 and "Daewyn" in (r["objectives_text"] or ""):
            relations[qid]["end"] = end_refs = [("npc", 262465)]
        # These two Forever Pearl quests explicitly name the recipient and city.
        pearl_recipient = {78916: (4783, "Dawnwatcher Selgorm in Darnassus"),
                          78917: (9087, "Bashana Runetotem in Thunder Bluff")}.get(qid)
        if not end_refs and pearl_recipient and pearl_recipient[1] in (r["objectives_text"] or ""):
            relations[qid]["end"] = end_refs = [("npc", pearl_recipient[0])]
        if not end_refs:
            end_refs = reviewed_recipient_names.hand_in(qid, r["objectives_text"], spawns)
        if qid == 92850 and ("npc", 253285) in end_refs and "to Fillion Flamebreeze" in (r["objectives_text"] or ""):
            # An older relation names the nearby magister. The current Forever
            # instructions and the second recorded recipient both identify Fillion in Valanaar.
            end_refs = [("npc", 253285)]
        # Vindael gives the spectral pickaxe and then the blade. Both the
        # Forever quest dialogue and provided-item slots identify the offer.
        if qid in (93546, 96060) and end_refs == [("npc", 254717)] and not start_refs:
            start_refs = end_refs
        start = choose_entity(start_refs, zone)
        end = choose_entity(end_refs, 16651 if qid == 93045 else zone)
        start, end = reviewed_escorts.contacts(qid, start, end)
        if qid == 93045 and end and end["zone"] == 16651:
            end["locations"] = [p for p in end["locations"] if p["zone"] == 16651]
        starter_items = sorted({eid for kind, eid in start_refs if kind == "item"})
        item_only = bool(start_refs) and all(kind == "item" for kind, _ in start_refs)
        # source_item_id can be a delivery item given after acceptance. The
        # explicit start relation identifies an item that opens the quest.
        source_item = start["id"] if start and start["type"] == "item" else (
            starter_items[0] if item_only else r["source_item_id"] if not start_refs else None)
        provided = reviewed.QUESTS.get(qid, {}).get("providedItem")
        if qid in reviewed_escorts.FOLLOWER_TOOLS and r["source_item_id"] == reviewed_escorts.FOLLOWER_TOOLS[qid]:
            provided = r["source_item_id"]
        if qid in TITAN_RELIC_STARTERS:
            provided = TITAN_RELIC_STARTERS[qid]
        elif qid in TITAN_RELIC_DELIVERIES:
            provided = TITAN_RELIC_DELIVERIES[qid]
        if provided and source_item == provided and source_item not in starter_items:
            source_item = None
        other_starters = [item for item in starter_items if item != source_item]
        # Both donation texts explicitly say that the speaker accepts the silk.
        # https://www.wowhead.com/forever/quest=99192 /quest=99197
        if qid in (99192, 99197) and end is None and start and r["name"] == "A Donation of Silk":
            end = start
        if zone is None:
            zone = (start or end or {}).get("zone")
        if zone is None or zone not in map_by_area:
            # Dungeon quests can live in an area with no own map; route them
            # from the dungeon entrance zone instead of calling them unknown.
            zone = map_zone(dungeon_entrance_by_area.get(area))
        if zone is None or zone not in map_by_area:
            for contact in (start, end):
                if contact:
                    for candidate in (contact.get("zone"), dungeon_entrance_by_area.get(contact.get("area"))):
                        if candidate in map_by_area:
                            zone = candidate
                            break
                if zone in map_by_area:
                    break
        if zone is None or zone not in map_by_area:
            # A quest with no drawable zone cannot be routed. Keep it out of
            # the dataset instead of showing an "Unknown zone" step.
            continue

        qlevel = reviewed_escorts.LEVELS.get(qid, r["level"])
        if qlevel is None:
            qlevel = packet_levels.get((qid, r["min_level"]))
        if qlevel is None or int(qlevel) <= 0:
            qlevel = r["min_level"] or 1
        qlevel = int(qlevel)
        min_level = int(r["min_level"] or 1)
        max_level = int(r["max_level"]) if r["max_level"] is not None else None
        xp = int(r["xp"] or 0)
        # These reviewed trade/help quests pay in items. Three have explicit
        # zero-XP observations; Wowhead's Forever reward lists for the other
        # three show the item only. Do not assign level-based XP to the trade.
        if xp <= 0 and qid not in {593, 813, 4041, 4785, 5421, 6581} and qid not in forever_riding.STABLES:
            table = questxp.get(qlevel)
            if table:
                xp = int(table[5] or table[6] or 0)

        xp = reviewed_instance_objectives.packet_reward(qid, qlevel, xp, r["xp_observed"], questxp.get(qlevel))
        race_mask = int(r["races_mask"] or 0)
        if qid == observed_quest_rewards.SKYBORNE_MOUNT_QUEST:
            race_mask = observed_quest_rewards.SKYBORNE_RACES
        class_mask = int(r["classes_mask"] or 0)
        flags = int(r["quest_flags"] or 0)
        if flags & SKIP_FLAGS:
            continue

        objs = []
        rep_objectives = []
        quest_work, unresolved = recover_requirements(r, objectives.get(qid, []), end)
        restriction = reviewed.quest_route_restriction(qid)
        if qid == 94559 and r["name"] == "UNUSED":
            restriction = "The Forever quest record is marked UNUSED."
        if 98903 <= qid <= 98908:
            restriction = "Requires winning a Darkspear Islands battleground."
        if qid == 93450:
            restriction = "Requires dying and releasing spirit with the unfinished sword. The route does not assume this character can resurrect."
        if qid in TITAN_RELIC_DELIVERIES:
            quest_work = [{"quest_id": qid, "idx": 1, "type": "item", "target_id": provided, "amount": 1, "text": None}]
            unresolved = []
        for o in quest_work:
            if o["type"] == "reputation":
                if o["target_id"]:
                    rep_objectives.append([o["target_id"], o["amount"]])
                continue
            log_label = o["text"] or ""
            locs = objective_locations(o, zone, r["extra"])
            if qid == 92872 and o["type"] == "trigger":
                # Player-observed use of the pouch on the ledge behind Stromgarde.
                # https://www.wowhead.com/forever/quest=92872/dutiful-steps#comments
                locs = [{"zone": 45, "area": 45, "x": 17.6, "y": 71.9, "source": "quest-report"}]
            if qid == 98071 and o["type"] == "trigger" and o["target_id"] == 270426:
                # The wine and the hops are on the same lower floor at Dun Garok.
                locs = [{**p, "source": "search"} for p in spawns.get(("object", 670348), []) if p["zone"] == 267]
            if not restriction and qid in reviewed.QUESTS and o["type"] == "trigger" and not locs:
                label = log_label + (f" x {o['amount']}" if o["amount"] > 1 else "") if log_label else o["text"]
                if label and label not in unresolved:
                    unresolved.append(label)
            untested = TANARIS_UNTESTED_SAMPLES.get(o["target_id"]) if qid == 654 and o["type"] == "item" else None
            if untested:
                # The raw loot probability does not tell us the chance of passing the test.
                # Omit it so route timing uses the planner's unknown-yield estimate.
                locs = [{k: v for k, v in p.items() if k != "chance"}
                        for p in item_locations(untested, zone) if p["zone"] == zone]
            objs.append(
                {
                    "i": int(o["idx"] or 0),
                    "type": o["type"],
                    "target": int(o["target_id"]) if o["target_id"] is not None else None,
                    "name": (
                        npc_names.get(int(o["target_id"]))
                        if o["type"] in ("creature", "killcredit", "talk") and o["target_id"] is not None
                        else spell_names.get(o["target_id"])
                        if o["type"] == "spell"
                        else object_names.get(int(o["target_id"]))
                        if o["type"] == "object" and o["target_id"] is not None
                        else item_names.get(int(o["target_id"]))
                        if o["type"] == "item" and o["target_id"] is not None
                        else None
                    ),
                    "amount": int(o["amount"] or 1),
                    "text": o["text"],
                    **({"instruction": f"Use each {item_names[untested]} with the Field Testing Kit. "
                                       "Collection time is estimated because some samples fail the test."} if untested else {}),
                    "locations": locs[:8],
                }
            )
            apply_item_action(qid, objs[-1], spawns, encounter_entrances, item_locations)
            if (not objs[-1].get("instruction") and locs and all(p.get("instanceEntrance") and p.get("source") == "npc" for p in locs)):
                encounters = dict.fromkeys(f"{npc_names[p['sourceId']]} inside {dungeon_names_by_area[p['area']]}" for p in locs)
                objs[-1]["instruction"] = "Loot " + " or ".join(encounters) + ". The marker shows the instance entrance."
            if qid == 98071:
                if o["target_id"] == 270426 and locs:
                    objs[-1].update(type="use", target=279390, name="Case of Fallrook Varietal",
                                    instruction="Go downstairs in Dun Garok and place the Case of Fallrook Varietal near the fireplace.")
                    unresolved = [label for label in unresolved if "fallrook varietal" not in label.casefold()]
                elif o["target_id"] == 279389:
                    objs[-1]["instruction"] = "Collect the sack between the two staircases on the bottom floor of Dun Garok."
            if qid == 92872 and o["type"] == "trigger":
                objs[-1]["instruction"] = "Use the Pouch of Tomb Dust on the ledge above the sea behind Stromgarde Keep."
            if qid == 5214 and o["target_id"] == 13172:
                objs[-1].update(itemAction="Recover Grimm's Premium Tobacco", instruction="Find Ezra Grimm's smoke shop inside Stratholme. Defeat Ezra Grimm and collect the tobacco.",
                                locations=[{**instance_entrances[2017], "source": "fight", "sourceId": 11058}])
            if qid == 7629 and o["target_id"] == 14500:
                objs[-1].update(type="use", target=18688, name="Imp in a Jar",
                                instruction="Open the Imp in a Jar in the Scholomance alchemy lab and wait for the parchment.",
                                locations=[{**instance_entrances[2057], "source": "entrance"}])
            if qid == 96785 and o["target_id"] == 275709:
                objs[-1]["instruction"] = "Open Anastasia's Stash upstairs in the house in Stromgarde Keep."
            if qid == 98293 and o["target_id"] == 280369:
                objs[-1]["instruction"] = "Open the armament crates inside Dragonmaw Retreat. Some crates have elite guards."
                objs[-1]["locations"] = [{**p, "source": "object", "sourceId": oid}
                                         for oid in (672334, 672336, 672337) for p in spawns.get(("object", oid), []) if p["zone"] == 11]
            if qid == 8481 and o["target_id"] == 21145:
                cave = [p for p in spawns.get(("npc", 10738), []) if p["zone"] == 618]
                objs[-1].update(itemAction="Summon and defeat Xandivious", instruction="Plant the Demon Summoning Torch at the mouth of High Chief Winterfall's cave. Defeat Xandivious and open the bag he leaves.",
                                locations=[{**p, "source": "fight", "sourceId": 15623} for p in cave])
            if (qid == 8309 and o["target_id"] in (20454, 20455, 20456)) or (qid == 8306 and o["target_id"] == 15215):
                # Route to the tunnel entrance. Outdoor projections of underground
                # crystals can lie beyond the map. Natalia (VMaNGOS GUID 43097)
                # stands beside the Hive'Regal crystal (49430), both past 101% Y.
                crystal = 20456 if qid == 8306 else o["target_id"]
                hive, x, y = {20454: ("Hive'Zora", 27, 66), 20455: ("Hive'Ashi", 48, 25), 20456: ("Hive'Regal", 55, 87)}[crystal]
                point = {"zone": 1377, "area": 1377, "x": x, "y": y}
                if qid == 8306:
                    objs[-1].update(instruction="Enter the southwestern Hive'Regal tunnel. Find Mistress Natalia Mar'alith beside the glyphed crystal in the final chamber.",
                                    locations=[{**point, "source": "approach"}])
                else:
                    objs[-1].update(itemAction=f"Take the {hive} rubbing",
                                    instruction=f"Enter the {hive} tunnel and use the Geologist's Transcription Kit at the glyphed crystal.",
                                    locations=[{**point, "source": "search"}])
            if qid in reviewed.QUESTS:
                reviewed.add_guidance(qid, objs[-1], spawns)
            # The log counts the finished doll. Collect three pieces and use the head to assemble them.
            if qid == 5149 and o["type"] == "item" and o["target_id"] == 12885:
                parts = json.loads(r["extra"] or "{}").get("required_source_items", [])
                if sorted(parts) == [12886, 12887, 12888]:
                    objs[-1]["assemblyParts"] = parts
                    objs[-1]["instruction"] = "Use Pamela's Doll's Head in your bags to combine all three pieces."
            if qid in (28, 29, 30, 272) and o["target_id"] == 15885:
                parts = json.loads(r["extra"] or "{}").get("required_source_items", [])
                if qid in (28, 29) and o["type"] == "object" and parts == [15877]:
                    objs[-1]["assemblyParts"] = parts
                    objs[-1]["instruction"] = "Use the Shrine Bauble at the Shrine of Remulos."
                if qid in (30, 272) and o["type"] == "item" and sorted(parts) == [15882, 15883]:
                    objs[-1]["assemblyParts"] = parts
                    # The guides in Nighthaven identify different lockboxes for each faction.
                    # https://www.wowhead.com/classic/quest=30/trial-of-the-sea-lion#comments
                    objs[-1]["componentObjects"] = [177794, 177844] if qid == 30 else [177792, 177790]
                    objs[-1]["instruction"] = "Combine the two pendant halves at the Shrine of Remulos."
        reviewed_events.apply(qid, objs, unresolved, start, end, spawns)
        reviewed_escorts.apply(qid, objs, unresolved, start, end, spawns)

        rep_rewards = []
        raw_reputation = r["reputation_reward"]
        if raw_reputation or qid in corrections:
            try:
                vector = corrections[qid] if qid in corrections else json.loads(raw_reputation)
                for faction_id, amount in vector:
                    if amount:
                        rep_rewards.append({"faction": int(faction_id), "amount": float(amount)})
            except (TypeError, ValueError, json.JSONDecodeError):
                pass

        forever_riverglades_rewards.merge_rewards(rep_rewards, qid, riverglades_rewards)
        observed_quest_rewards.apply(qid, rep_rewards)
        forever_cartel_quests.apply(qid, rep_rewards, cartel_quest_rewards, cartel_members)
        forever_diplomat.apply(qid, rep_rewards, diplomat_quests)
        if qid in APPRAISED_EGGS:
            for reward in rep_rewards:
                reward["races"] = faction_races[reward["faction"]]
            if qid == 2749:
                # 70959 and 71139 both pay +10 Thunder Bluff and +2 or +3 to each
                # of these four recipients. A unique egg buys one roll, so credit
                # the guaranteed whole points of the client's 25% share.
                town = next(r for r in faction_rows if r["ID"] == 81)
                for recipient in (67, 68, 76, 530):
                    row = next(r for r in faction_rows if r["ID"] == recipient)
                    cap = 5 if recipient == 67 else 7
                    if (town["ParentFactionMod_1"], row["ParentFactionMod_0"], row["ParentFactionCap_0"]) != (0.25, 1.0, cap):
                        raise ValueError(f"Review Ordinary Egg spillover for faction {recipient}")
                    rep_rewards.append({"faction": recipient, "amount": 2, "races": faction_races[81],
                                        **({"standingBelow": 21000} if recipient == 67 else {})})
        link = links.get(qid, {})
        cls_reqs = class_req_quests.get(qid, [])
        q = {
            "id": qid,
            "name": "The Great Ezra Grimm" if qid == 5214 else str(r["name"]),
            "level": qlevel,
            "minLevel": min_level,
            "maxLevel": max_level,
            "races": race_mask,
            "classes": class_mask,
            "zone": zone,
            "area": area,
            "xp": xp,
            "flags": flags,
            "objectives": objs,
            **({"orderedObjectives": True} if qid in reviewed.ORDERED or qid in reviewed_escorts.ORDERED else {}),
            **({"unresolvedRequirements": unresolved} if unresolved else {}),
            **({"routeRestriction": restriction} if restriction else {}),
            "start": start,
            "end": end,
            "preAll": [int(x) for x in link.get("pre_all", []) if int(x) in historical_quest_ids],
            "preAny": [int(x) for x in link.get("pre_any", []) if int(x) in historical_quest_ids],
            "exclusive": [int(x) for x in link.get("exclusive", []) if int(x) in historical_quest_ids],
            "inGroup": [int(x) for x in link.get("in_group", []) if int(x) in quest_ids],
            "breadcrumb": [int(x) for x in link.get("breadcrumb", []) if int(x) in quest_ids],
            "classReqs": cls_reqs,
            **({"classQuest": True} if class_mask and class_sorts.get(raw_zone) == class_mask and not cls_reqs else {}),
            "requiredSkill": int(r["required_skill_id"]) if r["required_skill_id"] else None,
            "requiredSkillValue": int(r["required_skill_value"]) if r["required_skill_value"] else None,
            "requiredSpell": int(r["required_spell"]) if r["required_spell"] else None,
            "timeLimit": int(r["time_limit"]) if r["time_limit"] else None,
            "rewardSpell": int(r["reward_spell"]) if r["reward_spell"] else None,
            "rewardMoney": int(r["reward_money"] or 0),
            "rewardItems": quest_rewards.get(qid, []),
            "sourceItem": source_item,
            # This scrip is granted on accepting 578; quest 579 consumes it.
            # Other rows repeat an objective's target in source_item_id even
            # when the player must kill for it, so equality alone is insufficient.
            # https://www.wowhead.com/forever/quest=578/the-stone-of-the-tides#comments
            **({"itemOnAccept": 3898} if qid == 578 and r["source_item_id"] == 3898 else {}),
            **({"itemOnAccept": 11107} if qid == 3845 and r["source_item_id"] == 11107 else {}),
            **({"itemOnAccept": provided} if provided else {}),
            **({"alternateStarterItems": other_starters} if other_starters else {}),
            "objectivesText": (r["objectives_text"] or "").replace("Fras Siabi", "Ezra Grimm").replace("Siabi's", "Grimm's") if qid == 5214 else r["objectives_text"],
            "reputationRewards": rep_rewards,
        }
        if qid in dungeon_packets:
            forever_dungeons.apply_packet(q, dungeon_packets[qid])
        if qid in (7652, 7655) and q["requiredSkill"] == 164 and q["requiredSkillValue"] == 265:
            # Forever players report the introduction by 240–245, and the leveling guide
            # gets the bracer plans at 245. Both are available by 245 in Forever.
            # https://www.wowhead.com/forever/quest=7652/a-blue-light-bargain#comments
            # https://www.wow-professions.com/forever/blacksmithing-leveling-guide
            q["requiredSkillValue"] = 245
        if qid == 7905:
            # The Forever quest response pays currency 515. Classic used bag item 19182.
            # https://github.com/JIVESCORP/eg-link-output-wowf/blob/a76050122d3e8cbec7bf0d24653c14d1fcdc0233/data/wowf/1.60.1.71139/quests.enUS.json
            q["rewardItems"] = [item for item in q["rewardItems"] if item["id"] != 19182]
            q["rewardCurrencies"] = [{"id": 515, "name": "Darkmoon Prize Ticket", "count": 5}]
        later = LATER_QUEST_LOCKS.get(qid)
        reviewed_interactions.apply(q, spawns)
        reviewed_class_actions.apply(q, r, items, npcs, spawns)
        if qid == 1719:
            reviewed_class_actions.affray(q, triggers[522], map_by_area[17]["bounds"])
        if qid == 78270:
            # Veenix exchanges a work order while C's solo job is active.
            # The shared description describes the parent quest, not a second horn.
            # https://www.wowhead.com/forever/quest=78270/goblin-lockpicks
            # https://polestar.guide/guides/class/rogue/the-horn-of-xelthos
            q.update(classes=8, classQuest=True, activeParent=78261, instantTurnIn=True,
                     xp=r["xp"], rewardItems=[{"id": 210186, "count": 1, "choice": False}],
                     objectivesText="Bring a pickpocketed Venture Co. Work Order to Veenix for a Breaching Charge.")
        if later in q["exclusive"]:
            q["unavailableAfter"] = later
        if r["parent_quest"] in q["exclusive"] or (qid, r["parent_quest"]) in {
            (593, 592), (813, 812), (1442, 1654), (1655, 1654), (4041, 3909), (6581, 6571)
        }:
            # Valik and Zamek's Distraction help finish the active parent.
            q["activeParent"] = r["parent_quest"]
        if qid == 8259:
            # A More Fitting Reward compensates owners of the old Darkreaver
            # reward. Accepting it on a fresh shaman would close the current quest.
            q["preAll"].append(7668)
        if (r["special_flags"] or 0) & 1:
            for reward in q["rewardItems"]:
                target = items.get(reward["id"], {}).get("start_quest")
                if target and not reward["choice"] and (target == r["next_in_chain"] or target in q["exclusive"]):
                    q["replacesStarterFor"] = target
        for bound, field in (("min", "minRepGate"), ("max", "maxRepGate")):
            faction = r[f"required_{bound}_rep_faction"]
            if faction:
                q[field] = [faction, r[f"required_{bound}_rep_value"]]
        if rep_objectives:
            q["repObjectives"] = rep_objectives
        if q["preAny"] and not q["preAll"]:
            # A chain branch: mark quests that are alternatives so the planner can
            # keep the sibling closed once one is taken.
            pass
        reviewed_events.apply_quest(q, spawns)
        reviewed_instance_objectives.apply(q)
        reviewed_paladin.apply_quest(q, spawns)
        if qid in reviewed_escorts.ACTIVE_PICKUPS:
            q["pickupWhileActive"] = reviewed_escorts.ACTIVE_PICKUPS[qid]
        escort_prerequisite = reviewed_escorts.PREREQUISITES.get(qid)
        if escort_prerequisite and escort_prerequisite not in q["preAll"]:
            q["preAll"].append(escort_prerequisite)
        forever_chain_gates.apply(q, books)
        forever_chain_quests.apply(q)
        reviewed_prerequisites.apply(q, r)
        negolash.apply_quest(q, spawns)
        # Regional contacts can also supply the location of a scripted objective.
        reviewed_regional_contacts.apply(q, start_refs, end_refs, choose_entity)
        reviewed_text_objectives.apply(q, r, spawns, choose_entity, starter_items)
        forever_couriers.apply(q, r["source_item_id"], starter_items, courier_parcels)
        reviewed_spell_actions.apply(q, r)
        reviewed_source_materials.apply(q, r, spawns)
        reviewed_summoned_loot.apply(q, r, spawns)
        if qid == 4291:
            reviewed_summoned_loot.ravasaur_nests(q, triggers, map_by_area[490]["bounds"])
        reviewed_instance_caches.apply(q, r)
        reviewed_creature_actions.apply(q, r, spawns)
        reviewed_triggered_objects.apply(q, r, spawns)
        reviewed_object_keys.apply(q, r, spawns)
        reviewed_faction_contacts.apply(q)
        reviewed_quest_starters.apply(q, choose_entity, instance_entrances)
        if qid == 8961:
            q["objectivesText"] = q["objectivesText"].replace("Cinder of Cynders", "Ash of Asharell")
        forever_client_starters.apply(q, r["source_item_id"], start_refs, item_names)
        forever_regional_windows.apply_quest(q, spawns)
        forever_riding.apply_quest(q, npc_names, spawns)
        reviewed_contact_approaches.apply_quest(q)
        passenger_transit.apply_tram_quest(q, tram)
        if qid in (93546, 96060) and q["objectives"] and r["source_item_id"] == {93546: 259229, 96060: 271992}[qid]:
            q["objectives"][0]["requiredTool"] = q["itemOnAccept"] = r["source_item_id"]
        salve_tool(q)
        reviewed_local_loot.apply_quest(q, r["source_item_id"])
        recorded_ground_pickups.apply_quest(q)
        reviewed_focus_items.apply(q, r)
        reviewed_vendor_offers.apply_quest(q)
        forever_direct_exchanges.apply(q, direct_exchanges)
        forever_quest_xp.apply(q, r["xp_observed"], questxp, recorded_xp)
        forever_quest_money.apply(q, recorded_money)
        forever_reputation_quests.apply(q)
        if qid in hyjal:
            forever_hyjal.apply(q, hyjal[qid])
        forever_azshara.apply(q, spawns)
        for variant in reviewed_pickpockets.quest_variants(q, quest_ids):
            forever_contact_handins.apply(variant, contact_handins)
            if variant.get("instantTurnIn") and (r["special_flags"] or 0) & 1:
                variant["repeatableExchange"] = True
            quests.append(variant)
            zone = variant["zone"]
            if zone and zone in zones_raw and min_level <= qlevel <= 62:
                zone_levels[zone].append(qlevel)
                zone_quest_count[zone] += 1

    quests.sort(key=lambda q: q["id"])
    quest_by_id = {q["id"]: q for q in quests}
    reviewed_prerequisites.apply_item_exchanges(quest_by_id)

    # Build the zone list from the map index plus any zone that has quests.
    used_zones = {z for z in map_by_area if z in zones_raw}
    used_zones.update(q["zone"] for q in quests if q["zone"] in zones_raw)
    used_zones.update({z for z in zone_levels if z in zones_raw})
    zones = []
    for zid in sorted(used_zones):
        raw = zones_raw[zid]
        levels = sorted(zone_levels.get(zid, []))
        if zid == 616:
            # The zone starts at 55 even though the first quest is below the 8th percentile.
            # https://raiddex.com/en/wow-forever/guides/mount-hyjal-guide
            lo, hi = 55, 60
        elif levels:
            lo = levels[max(0, int(len(levels) * 0.08))]
            hi = levels[min(len(levels) - 1, int(len(levels) * 0.92))]
        elif zid == 41:
            # No quest is owned by Deadwind Pass and the client exploration
            # level is zero. Wowhead's Forever world map lists the zone as 50–60.
            lo, hi = 50, 60
        else:
            lo = hi = int(raw.get("ExplorationLevel") or 0)
        map_entry = map_by_area.get(zid)
        center = zone_centers.get(zid)
        center = center or {"x": 50.0, "y": 50.0}
        zones.append(
            {
                "id": zid,
                "name": raw["AreaName_lang"],
                "internal": raw["ZoneName"],
                "continent": int(raw["ContinentID"] or 0),
                "parent": int(raw["ParentAreaID"] or 0),
                "levelMin": max(1, int(lo)),
                "levelMax": max(1, int(hi)),
                "quests": zone_quest_count.get(zid, 0),
                "centerX": center["x"],
                "centerY": center["y"],
                "map": (
                    {
                        "file": map_entry["file"],
                        "width": map_entry["width"],
                        "height": map_entry["height"],
                        "bounds": map_entry["bounds"],
                        "shape": map_entry["shape"],
                        "parent": map_entry["parent"],
                        "id": map_entry["id"],
                    }
                    if map_entry
                    else None
                ),
            }
        )
    zone_by_id = {z["id"]: z for z in zones}

    # Flight masters: the client's taxi network. Each point is placed in the smallest zone
    # whose map bounds contain it, then converted to that zone's map percentages so the
    # planner can treat "fly to the next zone" as a normal step.
    def zone_by_label(label: str) -> dict | None:
        label = (label or "").strip().lower()
        if not label:
            return None
        for z in zones:
            if z["name"].lower() == label:
                return z
        for z in zones:
            n = z["name"].lower()
            if n.startswith(label) or label.startswith(n):
                return z
        for z in zones:
            if label in z["name"].lower():
                return z
        return None

    def zone_for_world(north: float, west: float, continent: int) -> dict | None:
        best, best_area = None, None
        for z in zones:
            if z["continent"] != continent:
                continue
            m = z.get("map")
            if not m:
                continue
            b = m["bounds"]
            if b["minX"] <= north <= b["maxX"] and b["minY"] <= west <= b["maxY"]:
                area = (b["maxX"] - b["minX"]) * (b["maxY"] - b["minY"])
                if best_area is None or area < best_area:
                    best, best_area = z, area
        return best

    flight_points = []
    flight_ids = set()
    for r in rows(con, "SELECT ID, Name_lang, Pos_0, Pos_1, Pos_2, ContinentID, Flags FROM client_taxinodes"):
        name = r["Name_lang"]
        if not name or "Programmer" in name or name.startswith("Test"):
            continue
        north, west = float(r["Pos_0"] or 0), float(r["Pos_1"] or 0)
        continent = int(r["ContinentID"] or 0)
        # "Thunder Bluff, Mulgore" names the zone after the comma; that is far more
        # reliable than map bounds, which overlap between neighbouring zones.
        label = name.split(",", 1)[1] if "," in name else name
        zone = zone_by_label(label) or zone_for_world(north, west, continent)
        if not zone:
            continue
        b = zone["map"]["bounds"]
        width = b["maxY"] - b["minY"]
        height = b["maxX"] - b["minX"]
        if not width or not height:
            continue
        x = (b["maxY"] - west) / width * 100
        y = (b["maxX"] - north) / height * 100
        if not (0 <= x <= 100 and 0 <= y <= 100):
            continue
        flight_ids.add(int(r["ID"]))
        flight_points.append(
            {
                "id": int(r["ID"]),
                "name": name,
                "factionMask": int(r["Flags"] or 0) & 3,
                "zone": zone["id"],
                "x": round(x, 2),
                "y": round(y, 2),
                **({"z": round(r["Pos_2"], 2)} if r["Pos_2"] is not None else {}),
            }
        )

    flight_links = taxi_links(con, flight_ids)
    ordinary_stops = {stop for link in flight_links if len(link) < 5 for stop in link[:2]}
    scripted_stops = {stop for link in flight_links if len(link) == 5 for stop in link[:2]} - ordinary_stops
    for point in flight_points:
        if point["id"] in scripted_stops:
            point["scriptedStop"] = True

    transports = []

    # The village lies below Teldrassil. The two client area triggers are the
    # paired village/city portal in Factoruide's overrides/travel.toml. Keep
    # their own positions: the village flight master/boat stop is a walk away.
    portal_zones = {527: (1657, "Darnassus portal"), 542: (141, "Rut'theran Village portal")}
    portal_points = []
    for r in rows(con, "SELECT ID, ContinentID, Pos_0, Pos_1, Pos_2 FROM client_areatrigger WHERE ID IN (527, 542) ORDER BY ID"):
        trigger = int(r["ID"])
        zone_id, name = portal_zones[trigger]
        bounds = zone_by_id[zone_id]["map"]["bounds"]
        if r["ContinentID"] != bounds["map"]:
            raise ValueError(f"Invalid continent for portal trigger {trigger}")
        x = 100 * (bounds["maxY"] - r["Pos_1"]) / (bounds["maxY"] - bounds["minY"])
        y = 100 * (bounds["maxX"] - r["Pos_0"]) / (bounds["maxX"] - bounds["minX"])
        portal_points.append({"id": -trigger, "name": name, "factionMask": 1, "zone": zone_id,
                              "x": round(x, 2), "y": round(y, 2), "z": round(r["Pos_2"], 2)})
    def connect_stations(a: int, b: int, kind: str, minutes: float | None = None) -> None:
        for frm, to in [(a, b), (b, a)]:
            transports.append({"from": frm, "to": to, "kind": kind,
                               **({"minutes": minutes} if minutes is not None else {})})

    if len(portal_points) == 2:
        flight_points.extend(portal_points)
        connect_stations(-527, -542, "portal", 5 / 60)
        if 27 in flight_ids:
            connect_stations(-542, 27, "walk")

    # VMaNGOS records the pairs of counter-moving Mesa Elevator platforms at
    # opposite ends of each tower. Their XY and elevation locate the landing.
    # A half-minute wait and ride is an estimate; the floors supply the walks.
    platforms = {r["entity_id"]: r for r in rows(con, """
        SELECT entity_id, x, y, z FROM m_spawn WHERE entity_type='object' AND zone_id=1638
        AND entity_id IN (4170, 4171, 47296, 47297) AND z IS NOT NULL
        AND instr(',' || sources || ',', ',vmangos,') > 0 ORDER BY entity_id, x, y, z
    """)}
    for tower, top, foot in [("West", 4170, 4171), ("North", 47297, 47296)]:
        if top not in platforms or foot not in platforms:
            continue
        for entry, side in [(top, "upper"), (foot, "lower")]:
            p = platforms[entry]
            flight_points.append({"id": -entry, "name": f"{tower} lift {side} landing, Thunder Bluff",
                                  "factionMask": 3, "zone": 1638, "x": p["x"], "y": p["y"], "z": p["z"]})
        connect_stations(-foot, -top, "lift", 0.5)
        if 22 in flight_ids:
            connect_stations(-top, 22, "walk")

    passenger_transit.add_passenger_routes(con, map_by_area, flight_points, transports, tram)
    reviewed_contact_approaches.add_mazthoril_runes(flight_points, connect_stations)
    flight = {"points": flight_points, "links": flight_links, "transports": transports}
    flight["tracks"] = transit_tracks(con, flight)

    # Assistants can stand in the same building without offering a hearthstone bind.
    inns = []
    for r in rows(con, """
            SELECT id, name, friendly_to FROM m_npc
            WHERE subname LIKE '%Innkeeper%'
              AND (npc_flags & 128 != 0 OR (npc_flags IS NULL AND lower(subname) = 'innkeeper'))
            """):
        nid = int(r["id"])
        locations = spawns.get(("npc", nid)) or []
        if not locations:
            continue
        entry = locations[0]
        zone = zone_by_id.get(entry["zone"])
        if not zone:
            continue
        inns.append(
            {
                "id": nid,
                "name": r["name"].replace("Innkeeper ", "").strip() or r["name"],
                "friendly": r["friendly_to"],
                "zone": entry["zone"],
                "x": entry["x"],
                "y": entry["y"],
                **({"z": entry["z"]} if "z" in entry else {}),
            }
        )

    # Dungeons that have quests in this database and are relevant to Forever.
    dungeons = []
    for r in dungeon_rows:
        area = int(r["area"])
        if area in BATTLEGROUND_AREAS:
            continue
        areas = dungeon_areas.get(area, {area})
        outdoor_quests = reviewed_instance_objectives.OUTDOOR_DUNGEON_QUESTS.get(area, ())
        dq = []
        for q in quests:
            if q.get("area") in areas or q["id"] in outdoor_quests:
                dq.append(q)
            elif q["start"] and q["start"].get("area") in areas:
                dq.append(q)
            elif q["end"] and q["end"].get("area") in areas:
                dq.append(q)
            elif any(o.get("exchangeInput", {}).get("instanceArea") in areas for o in q["objectives"]):
                # An outdoor giver can accept a carried ingredient or send the
                # party into this instance for it. Keep both routes available.
                dq.append(q)
        if not dq:
            continue
        # Outdoor class turn-ins can cluster at one level. Keep the entry and
        # timing estimates anchored to quests originally filed in the instance.
        levels = sorted(q["level"] for q in dq if q["id"] not in outdoor_quests)
        if not levels or min(levels) > 60:
            continue
        if len(levels) >= 5:
            lo = levels[max(0, int(len(levels) * 0.1))]
            hi = levels[min(len(levels) - 1, int(len(levels) * 0.9))]
        else:
            lo, hi = levels[0], levels[-1]
        entrance = {
            "zone": int(r["entrance_zone"]) if r["entrance_zone"] is not None else None,
            "x": float(r["entrance_x"]) if r["entrance_x"] is not None else None,
            "y": float(r["entrance_y"]) if r["entrance_y"] is not None else None,
        }
        dungeon = {
            "id": area,
            "name": r["name"],
            "areas": sorted(areas),
            "levelMin": max(1, int(lo)),
            "levelMax": min(60, int(hi)),
            "quests": sorted({q["id"] for q in dq}),
            "entrance": entrance,
            "map": map_by_area.get(area),
        }
        # The entrance is a destination for an arriving party. The interior map
        # alone cannot prove which exit the player will take on departure.
        # VMaNGOS areatrigger_teleport: distinct interior triggers with outdoor targets.
        if area in {
            209,   # Shadowfang Keep: gate 194 and courtyard jump exits 2406-2411
            1581,  # Deadmines: front 119 / back 121
            1337,  # Uldaman: front 288 / back 882, both in Badlands
            721,   # Gnomeregan: front 322 / workshop 525
            796,   # Scarlet Monastery: four wings 602 / 604 / 606 / 608
            2057,  # Scholomance: stairs 2568 / balcony 2547-2549
            2100,  # Maraudon: Purple 3126 / Orange 3131
            2557,  # Dire Maul: multiple portals 3190-3197
        }:
            dungeon["multipleExitPoints"] = True
        if area in instance_doors:
            dungeon["exitDoors"] = instance_doors[area]
        client_name = (r["client_name"] or "").strip()
        if r["instance_type"] is not None:
            dungeon["instanceType"] = r["instance_type"]
        if client_name and client_name.casefold() != r["name"].strip().casefold():
            dungeon["aliases"] = [client_name]
        dungeons.append(dungeon)
    forever_dungeons.wing_quests(con, quests)
    dungeons = forever_dungeons.playable_runs(dungeons, quests)

    # Class requirements as a map for the app.
    class_reqs = []
    for req in req_rows.values():
        qids = [qid for qid, entries in class_req_quests.items() if any(e["requirement"] == req["id"] for e in entries)]
        if not qids:
            continue
        class_reqs.append(
            {
                "id": req["id"],
                "classId": req["class_id"],
                "name": req["name"],
                "spellId": req["spell_id"],
                "minLevel": req["min_level"],
                "maxLevel": req["max_level"],
                "byDefault": bool(req["by_default"]),
                "quests": sorted(qids),
            }
        )
    class_reqs.sort(key=lambda r: (r["classId"], r["minLevel"] or 0, r["name"]))

    faction_ids = set()
    for q in quests:
        for reward in q["reputationRewards"]:
            if reward["amount"] > 0:
                faction_ids.add(reward["faction"])

    # Reputation pairs/specs a character cannot pursue together. Some are hard-coded
    # game hostility (centaur clans, Bloodsail vs. Steamwheedle, battlegrounds); the
    # profession specialisations are one-choice-per-character.
    #
    # The Steamwheedle ports are one allied group, not rivals: Bloodsail opposes each
    # of them, but Booty Bay and Gadgetzan can be raised together.
    steamwheedle = [
        fid
        for fid in [169, *[fid for fid, parent in faction_parents.items() if parent == 169]]
        if fid in faction_ids
    ]
    faction_exclusive: dict[int, set[int]] = defaultdict(set)
    if 87 in faction_ids:
        faction_exclusive[87].update(steamwheedle)
    for fid in steamwheedle:
        if 87 in faction_ids:
            faction_exclusive[fid].add(87)

    exclusive_groups = [
        [92, 93],  # Gelkis / Magram
        [729, 730],  # Frostwolf / Stormpike
        [889, 890],  # Warsong / Silverwing
        [510, 509],  # Defilers / League of Arathor
        [2798, 2799],  # Darkspear Raiders / Theramore
        [2586, 2587],  # Azeroth Commerce Authority / Durotar Supply
        [550, 551],  # Goblin / Gnomish engineering
        [83, 86, 549],  # Elemental / Dragonscale / Tribal leatherworking
    ]
    for group in exclusive_groups:
        present = [fid for fid in group if fid in faction_ids]
        for fid in present:
            faction_exclusive[fid].update(other for other in present if other != fid)

    factions = [
        {
            "id": fid,
            "name": faction_names.get(fid, f"Faction {fid}"),
            "races": faction_races.get(fid, playable_mask) or playable_mask,
            "exclusiveWith": sorted(faction_exclusive.get(fid, [])),
        }
        for fid in sorted(faction_ids)
    ]

    # Repeatable/daily reputation turn-ins, and mob-kill reputation rules from
    # Factoruide's reputation catalogs. These are only used by the optional
    # post-60 reputation phase.
    repeatables = []
    if rep_catalog:
        seen_repeatables = set()
        for group, default_schedule, default_turns in (
            ("daily_records", "daily", 1),
            ("imported_repeatables", "repeatable", None),
            ("one_time_records", "once", 1),
        ):
            for record in rep_catalog.get(group, []):
                qid = int(record.get("quest") or 0)
                if not qid or qid in seen_repeatables:
                    continue
                quest = quest_by_id.get(qid)
                if not quest:
                    continue
                rewards = [
                    {"faction": int(faction_id), "amount": float(amount)}
                    for faction_id, amount in record.get("reward") or [] if amount
                ]
                if group == "imported_repeatables" and quest["reputationRewards"]:
                    rewards = quest["reputationRewards"]
                if not rewards:
                    continue
                seen_repeatables.add(qid)
                required_items = [
                    {
                        "id": int(item["item"]),
                        "name": item_names.get(int(item["item"]), f"Item {item['item']}"),
                        "amount": int(item.get("amount") or 1),
                    }
                    for item in record.get("required_items") or []
                ]
                repeatables.append(
                    {
                        "id": qid,
                        "name": quest["name"],
                        "minLevel": int(record.get("min_level") or quest["minLevel"] or 1),
                        "schedule": record.get("schedule") or default_schedule,
                        "maxTurnInsPerReset": record.get("max_turn_ins_per_reset", default_turns),
                        **({"minRepGate": record["min_rep_gate"]} if record.get("min_rep_gate") else {}),
                        **({"maxRepGate": record["max_rep_gate"]} if record.get("max_rep_gate") else {}),
                        "preAll": record.get("prerequisites", {}).get("all", []),
                        "preAny": record.get("prerequisites", {}).get("any", []),
                        "readyOnly": bool(record.get("acquisition_conditions")) or not required_items,
                        "requiredItems": required_items,
                        "rewards": rewards,
                        "start": quest["start"],
                        # A generic quest can fall back to its giver when no end is recorded.
                        # Reputation farming requires an actual current-edition ender.
                        "end": choose_entity(relations.get(qid, {}).get("end", []), quest["zone"]),
                    }
                )
    # December 8 Forever hotfix 24315281. Only supply faction writs changed.
    # A maximum cash payout is not a guaranteed travel budget.
    for record in repeatables:
        quest = quest_by_id[record["id"]]
        if not quest.get("requiredWrit") or {r["faction"] for r in record["rewards"]} != {2586, 2587}:
            continue
        for reward in quest["reputationRewards"]:
            reward["amount"] = {75: 175, 125: 225, 200: 300}.get(reward["amount"], reward["amount"])
        minimum = {175: 1, 225: 20, 300: 35}[quest["reputationRewards"][0]["amount"]]
        quest["minLevel"] = max(quest["minLevel"], minimum)
        record.update(schedule="once", maxTurnInsPerReset=1, minLevel=quest["minLevel"], rewards=quest["reputationRewards"])
    # The catalog describes one side or giver for these Classic turn-in families.
    # Counterparts have their own faction, prerequisite, material cost and ender.
    # Mirror the catalog's acquisition policy only for the same material.
    other_givers = {
        7796: 7819, 7801: 7819, 7806: 7819, 7812: 7819,  # Additional Runecloth
        3792: 3804, 3803: 3804,  # Morrowgrain
        5406: 5404, 5508: 5404, 5407: 5403, 5509: 5403, 5408: 5402, 5510: 5402,  # Scourgestones
    }
    # These outdoor recipients also accept additional complete sets. Keep the
    # ordinary quest route for acquiring the first set, including ZG's raid.
    # Reviewed outdoor sets can also be farmed after the first delivery.
    # Drop prerequisites are independent of the giver. See docs/reputation-methods.md.
    outdoor_sets = {86747: (235256, "Legashi satyrs in Azshara"),
                    8466: (21377, "Deadwood furbolgs in Felwood"),
                    8467: (21377, "Deadwood furbolgs in Felwood"),
                    8469: (21383, "Winterfall furbolgs in Winterspring"),
                    93459: (258771, "Al'Aketh Stormchasers on Zephras Isle")}
    carried_turnins = {*APPRAISED_EGGS, *reviewed_instance_objectives.LIBRARY_BOOKS, *outdoor_sets,
                       2881, 8195, 8238, 8239, 8249, 7736, 7737, 8241, 8242, 96246,
                       *forever_reputation_quests.REPEATS}
    # Repeat a complete local quest, including a new pickup each trip.
    circuits = {
        4970: "Hunt Shardtooths and Chillwinds in Winterspring for five meats of each kind.",
        5201: "At Winterfall Village, defeat five Winterfall Shaman and five Winterfall Ursa.",
    }
    by_id = {record["id"]: record for record in repeatables}
    repeatable_flags = {r["id"] for r in quest_rows if int(r["special_flags"] or 0) & 1}
    for qid in sorted(set(other_givers) | carried_turnins | set(circuits)):
        quest, reference = quest_by_id.get(qid), by_id.get(other_givers.get(qid))
        if not quest or qid in by_id or qid not in repeatable_flags:
            continue
        inputs = [{"id": o["target"], "name": o["name"], "amount": o["amount"]}
                  for o in quest["objectives"] if o["type"] == "item"]
        if qid in APPRAISED_EGGS and [(i["id"], i["amount"]) for i in inputs] != [(APPRAISED_EGGS[qid], 1)]:
            raise ValueError(f"Review the changed egg exchange for quest {qid}: {inputs}")
        if (not inputs and qid not in circuits) or (qid in other_givers and (not reference or
                {i["id"] for i in inputs} != {i["id"] for i in reference["requiredItems"]})):
            continue
        farm = None
        if qid in outdoor_sets:
            item, camp = outdoor_sets[qid]
            if [(i["id"], i["amount"]) for i in inputs] != [(item, 5)]:
                raise ValueError(f"Review the changed outdoor exchange for quest {qid}: {inputs}")
            farm = {"item": item, "ceiling": 42000,
                    "instruction": f"Loot {inputs[0]['name']} from {camp}. Save sets of five for {quest['end']['name']}."}
        repeatables.append({
            "id": qid, "name": quest["name"], "minLevel": quest["minLevel"],
            "schedule": "repeatable", "maxTurnInsPerReset": None,
            "readyOnly": reference["readyOnly"] if reference else not farm and qid not in circuits,
            **({"questCircuit": circuits[qid]} if qid in circuits else {}),
            **({"farm": farm} if farm else {}),
            **({"carriedAlternative": True} if qid in carried_turnins else {}),
            **({"libraryBook": reviewed_instance_objectives.LIBRARY_BOOKS[qid]} if qid in reviewed_instance_objectives.LIBRARY_BOOKS else {}),
            "preAll": quest["preAll"], "preAny": quest["preAny"],
            "requiredItems": inputs, "rewards": quest["reputationRewards"], "start": quest["start"],
            "end": choose_entity(relations.get(qid, {}).get("end", []), quest["zone"]),
        })
    farm_points, loot_slots, giant_slots = farm_spawn_points(con, map_zone)
    respawns = dict(con.execute(
        "SELECT entity_id, seconds FROM m_respawn WHERE entity_type = 'npc' AND seconds > 0"
    ))
    with (HERE / "forever-triggered-loot.csv").open(encoding="utf-8", newline="") as source:
        triggers = {int(row["npc"]): row["kind"] for row in csv.DictReader(source)}
    triggers.update(dict.fromkeys(reviewed_summoned_loot.SCRIPTED_NPCS, "summon"))
    event_respawns = {npc for npc, kind in triggers.items() if kind == "event"}
    with (HERE / "forever-world-event-farms.csv").open(encoding="utf-8", newline="") as source:
        event_respawns.update(int(row["npc"]) for row in csv.DictReader(source))
    for npc in event_respawns:
        respawns.pop(npc, None)
    pulls = cartel_farm_pulls(quest_by_id, loot_slots, giant_slots, respawns, out / "terrain.bin", zones)
    add_cartel_deliveries(repeatables, quest_by_id, pulls)
    repeatables.sort(key=lambda r: (r["name"], r["id"]))
    mob_reputation = []
    classic_rep = reputation_dir / "classic.json"
    if classic_rep.is_file():
        classic_catalog = json.loads(classic_rep.read_text(encoding="utf-8"))
        spillovers = {t["faction"]: [
            {"faction": e["faction"], "rate": e["rate"], "maxRank": e["max_standing_rank_inclusive"]}
            for e in t["effects"]
        ] for t in classic_catalog.get("spillover_templates", [])}
        # The corresponding live kills show one direct town award and a single
        # gain for each other town and the cartel itself. Use the Forever
        # client's outgoing and incoming modifiers and incoming rank limit.
        # Emit each recipient once, without recursively paying its children.
        cartel_recipients = {r["ID"]: r for r in faction_rows if r["ID"] in (21, 169, 369, 470, 577, 2827)}
        cartel_spillovers = {
            source_id: [
                {"faction": recipient_id, "rate": source["ParentFactionMod_1"] * recipient["ParentFactionMod_0"],
                 "maxRank": recipient["ParentFactionCap_0"], "fractional": True}
                for recipient_id, recipient in sorted(cartel_recipients.items()) if recipient_id != source_id
            ]
            for source_id, source in cartel_recipients.items() if source["ParentFactionID"] == 169
        }
        parents = {f["faction"]: f["parent"] for f in classic_catalog.get("faction_metadata", [])}
        records = list(recorded_clan_farms.with_recorded_farms(classic_catalog.get("kill_records", []), npcs, farm_points))
        for creature_id in EASTSEA_CREW:
            # These enemies first appeared in Forever and have no Classic award row.
            record = {"creature_id": creature_id, "recorded_amounts": True, "outdoor_farming_candidate": True,
                      "awards": [{"faction": 2827, "base_value": 5, "max_standing_rank_inclusive": 4}]}
            if creature_id == 257916 and not farm_points[creature_id]:
                # Multiple sightings could be the same pirate. Count one corroborated camp.
                point = {"zone": 16591, **reviewed_creature_actions.EASTSEA_BOMBARDIER_COORDINATES}
                record["fixed_spawns"] = [point]
                record["locations"] = [dict(point, count=1, area=point["zone"])]
            records.append(record)
        for record in records:
            creature_id = int(record.get("creature_id") or 0)
            if not creature_id:
                continue
            locations = record.get("locations") or spawns.get(("npc", creature_id), [])
            if not locations:
                continue
            awards = []
            for award in record.get("awards") or []:
                amount = int(award.get("base_value") or 0)
                if amount:
                    faction = int(award["faction"])
                    rule = {"faction": faction, "amount": amount, "maxRank": award["max_standing_rank_inclusive"]}
                    if record.get("recorded_amounts"):
                        rule["source"] = "forever"
                    if (creature_id, faction) in FOREVER_KILL_REWARDS:
                        rule["amount"], rule["maxRank"] = FOREVER_KILL_REWARDS[creature_id, faction]
                        rule["source"] = "forever"
                    side = award.get("side")
                    if record.get("team_dependent"):
                        side = "Alliance" if award["slot"] == 1 else "Horde"
                    if side:
                        rule["side"] = side
                    if creature_id in FOREVER_CARTEL_SPILLOVER and faction in cartel_spillovers:
                        rule["spillover"] = cartel_spillovers[faction]
                    elif faction in spillovers:
                        rule["spillover"] = spillovers[faction]
                    if creature_id in CLASSIC_SOUTHSEA_CREW and faction in (369, 470):
                        rule["classicStandingCap"] = 20999
                        rule["spillover"] = [
                            {**effect, "fractional": True, "continuesAfterCap": True}
                            if effect["faction"] in CLASSIC_CARTEL_TOWNS else effect
                            for effect in rule["spillover"]
                        ]
                    parent = parents.get(faction)
                    if award.get("is_team_award") and parent and (creature_id in OBSERVED_WASTEWANDER or
                            all(e["faction"] != parent for e in rule.get("spillover", []))):
                        rule["teamParent"] = parent
                    awards.append(rule)
            if not awards:
                continue
            npc = npcs.get(creature_id, {})
            outdoor = bool(record.get("outdoor_farming_candidate") and creature_id not in event_respawns and npc.get("rank") == 0
                           and not npc.get("npc_flags") and not npc.get("friendly_to"))
            mob_reputation.append(
                {
                    "creatureId": creature_id,
                    "name": npc.get("name") or f"Creature {creature_id}",
                    "minLevel": npc.get("min_level"),
                    "locations": locations[:8],
                    "awards": awards,
                    "outdoor": outdoor,
                    **({"spawnPoints": record.get("fixed_spawns", farm_points[creature_id])} if outdoor else {}),
                    **({"respawnSeconds": respawns[creature_id]} if outdoor and creature_id in respawns else {}),
                }
            )
    mob_reputation.sort(key=lambda r: (r["name"], r["creatureId"]))

    # These introductory quests close for good once their target is rewarded.
    # A missing template flag cannot establish whether a quest resets.
    resetting = {record["id"] for record in repeatables if record["schedule"] != "once"}
    one_time = {
        r["id"] for r in quest_rows if r["id"] in quest_by_id
        and r["special_flags"] in (0, 2) and r["quest_flags"] is not None
        and not (r["quest_flags"] & (0x1000 | 0x8000)) and r["id"] not in resetting
    }
    def title_key(quest):
        return " ".join(quest["name"].lower().split())

    title_counts = Counter(title_key(q) for q in quests)
    meta = {
        # The direct Forever field distinguishes offer closures from inferred guide ordering.
        "recordedBreadcrumbTargets": {lead: target for lead, target in sorted(leads_to.items())
                                      if target in quest_by_id and lead in quest_by_id[target]["breadcrumb"]},
        "permanentBreadcrumbTargets": sorted(i for i in one_time if quest_by_id[i].get("breadcrumb")),
        "oneTimeSharedTitleIds": sorted(i for i in one_time if title_counts[title_key(quest_by_id[i])] > 1),
        "reputationBases": reputation_bases,
        "edition": "forever",
        "editionName": "WoW Forever",
        "builtAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "dataVersion": "forever-1",
        "source": "Factoruide quest data (GPL-3.0). See NOTICE.md.",
        "xpTable": XP_TABLE,
        "races": [
            {
                "id": rid,
                "name": name,
                "faction": faction,
                "startZone": start,
                "classes": [cid for cid in CLASSES if (rid, cid) in playable_classes],
            }
            for rid, (name, faction, start) in RACES.items()
        ],
        "classes": [{"id": cid, "name": name, "color": color} for cid, (name, color) in CLASSES.items()],
        "professions": [{"id": pid, "name": name} for pid, name in PROFESSIONS.items()],
        "generalBagStacks": GENERAL_STACKS,
        "startZones": {str(rid): start for rid, (_, _, start) in RACES.items()},
        "classRequirements": class_reqs,
        "continents": [
            {
                "id": cid,
                "name": m["name"],
                "file": m["file"],
                "width": m["width"],
                "height": m["height"],
                "bounds": m["bounds"],
            }
            for cid, m in continent_maps.items()
        ],
        "worldMap": (
            {
                "id": world_map["id"],
                "name": world_map["name"],
                "file": world_map["file"],
                "width": world_map["width"],
                "height": world_map["height"],
                "bounds": world_map["bounds"],
            }
            if world_map
            else None
        ),
        "counts": {
            "quests": len(quests),
            "zones": len(zones),
            "dungeons": sum(1 for d in dungeons if not d.get("wingIds")),
            "factions": len(factions),
            "repeatables": len(repeatables),
            "mobReputation": len(mob_reputation),
            "flightPoints": len(flight_ids),
        },
    }

    # Include the entities referenced by the route and its item catalog.
    # Mirage Mirror's starter is restored by the Forever quest overrides.
    npc_ids = {269756, *forever_chain_gates.LIBRARIANS}
    starter_encounter_npcs = set()
    object_ids = set()
    item_ids = set()
    for q in quests:
        encounter = q.get("starterEncounter")
        if encounter:
            item_ids.add(encounter["toolItem"])
            starter_encounter_npcs.add(encounter["npc"])
            starter_encounter_npcs.update(add["id"] for add in encounter["adds"])
        npc_ids.update(q.get("alternateOfferNpcs", []))
        for ref in (q["start"], q["end"]):
            if ref and ref["type"] == "npc":
                npc_ids.add(ref["id"])
            elif ref and ref["type"] == "object":
                object_ids.add(ref["id"])
            elif ref and ref["type"] == "item":
                item_ids.add(ref["id"])
                npc_ids.update(p["sourceId"] for p in ref["locations"] if p.get("source") in ("npc", "pickpocket", "dialogue"))
        for o in q["objectives"]:
            if o["target"] is None:
                continue
            if o["type"] in ("creature", "killcredit", "talk"):
                npc_ids.add(o["target"])
            elif o["type"] == "use":
                npc_ids.update(p["sourceId"] for p in o["locations"] if p.get("source") == "interact" and p.get("sourceId"))
            elif o["type"] == "object":
                object_ids.add(o["target"])
            elif o["type"] == "item":
                item_ids.add(o["target"])
                item_ids.update(o.get("assemblyParts", []))
                npc_ids.update(p["sourceId"] for p in o["locations"] if p.get("sourceId") and p.get("source") in ("npc", "interact", "fight", "pickpocket"))
                # Keep the observed source available for data review even when
                # there is no reliable point at which to send the player.
                seen_drops = observed_quest_drops.get((q["id"], o["target"]), set())
                unlocated = sorted(npc for npc in seen_drops if not spawns.get(("npc", npc))
                                   and not any(p.get("sourceId") == npc for p in o["locations"]))
                if unlocated:
                    o["unmappedLootNpcs"] = unlocated
                    npc_ids.update(unlocated)
                if o.get("bagContainer"):
                    item_ids.add(o["bagContainer"])
            if o.get("exchangeInput"):
                item_ids.add(o["exchangeInput"]["id"])
                if o["exchangeInput"].get("resultBox"):
                    item_ids.add(o["exchangeInput"]["resultBox"])
                npc_ids.update(p["sourceId"] for p in o["exchangeInput"].get("locations", []) if p.get("source") == "interact")
            item_ids.update(o.get("actionItems", []))
            if o.get("farmTool"):
                item_ids.update(o["farmTool"]["items"])
                npc_ids.update(provider[0] for provider in o["farmTool"].get("providers", []))
            item_ids.update(o.get("summonReagents", []))
            if o.get("toolPickup") and o.get("requiredTool"):
                item_ids.add(o["requiredTool"])
        if kit := q.get("dungeonVendorKit"):
            item_ids.update(kit["items"])
        if q.get("requiredContactItem"):
            item_ids.add(q["requiredContactItem"])
        if q.get("itemOnAccept"):
            item_ids.add(q["itemOnAccept"])
        if q["sourceItem"]:
            item_ids.add(q["sourceItem"])
        for alternate in q.get("alternateStarterItems", []):
            item_ids.add(alternate)
        for reward in q["rewardItems"]:
            item_ids.add(reward["id"])

    for record in repeatables:
        item_ids.update(item["id"] for item in record["requiredItems"])
    # A global drop-rate cutoff excluded whole zones and lower-level mobs. Which
    # sources are usable depends on the player's level, faction and itinerary.
    loot_npc_ids = {npc for group in observed_quest_drops.values() for npc in group}
    for iid in item_ids:
        for source in item_sources.get(iid, []):
            if source["type"] in ("npc", "vendor", "pickpocket"):
                npc_ids.add(source["id"])
                if source["type"] in ("npc", "pickpocket"):
                    loot_npc_ids.add(source["id"])
            elif source["type"] in ("object", "fishing"):
                object_ids.add(source["id"])
    npc_ids.update(mob["creatureId"] for mob in mob_reputation)
    npc_ids.update(starter_encounter_npcs)
    npc_ids.update(inn["id"] for inn in inns)
    # Native taxi quotes use the reputation of the NPC who sold the ticket.
    npc_ids.update(nid for nid, npc in npcs.items() if (npc.get("npc_flags") or 0) & 8)
    limited_stock = {
        (r["item_id"], r["npc_id"]): r["max_count"]
        for r in rows(con, "SELECT item_id, npc_id, max_count FROM m_vendor_stock WHERE max_count > 0")
        if r["item_id"] in item_ids
    }

    npc_out = {}
    camp_keys, camp_groups = [], []
    for nid in sorted(npc_ids):
        n = npcs.get(nid)
        if not n:
            continue
        npc_out[str(nid)] = {
            "id": nid,
            "name": n["name"],
            "subname": n["subname"],
            "level": n["min_level"],
            "maxLevel": n["max_level"],
            "rank": n["rank"],
            "zone": n["zone_id"],
            "friendly": n["friendly_to"],
            "locations": spawns.get(("npc", nid), []) if nid in loot_npc_ids else spawns.get(("npc", nid), [])[:8],
        }
        if nid in event_respawns:
            npc_out[str(nid)]["eventControlledRespawn"] = True
        if triggers.get(nid) == "summon" and (nid in loot_npc_ids or nid in starter_encounter_npcs):
            npc_out[str(nid)]["requiresSummon"] = True
        if nid in loot_npc_ids:
            if nid in respawns:
                npc_out[str(nid)]["respawnSeconds"] = respawns[nid]
            if not npc_out[str(nid)].get("requiresSummon"):
                # Keep quest contacts and reported loot positions intact. The
                # runtime only compares additional verified camps as loot sources.
                npc_out[str(nid)]["locations"] = npc_out[str(nid)]["locations"].copy()
                for i, point in enumerate(npc_out[str(nid)]["locations"]):
                    slots = loot_slots.get((nid, point["area"]))
                    if slots and point["zone"] in map_by_area and point["area"] not in instance_floor_ids:
                        camp_keys.append((nid, i))
                        # Isha Awak (3476) is ranked normal but has one creature
                        # GUID (15085) swimming a 109-waypoint Northwatch patrol.
                        # Brashann Grimdark (260440) is the named target of 95379.
                        # His Hyjal map positions do not establish 18 simultaneous kills.
                        single = n["rank"] in (2, 3, 4) or nid in (3476, 260440)
                        camp_groups.append({"origin": point, "slots": slots, "single": single})
        peace = peace_templates.get(n["faction_id"])
        ambient = ambient_peace.get(nid)
        if ambient and (n["faction_id"], n["friendly_to"]) == ambient[:2] and nid not in observed_npcs:
            npc_out[str(nid)]["ambientPeace"] = ambient[2:]
        if peace and n["friendly_to"] == peace[0]:
            npc_out[str(nid)]["forcedPeace"] = peace[1]
        if n["faction_id"] in reputation_templates:
            npc_out[str(nid)]["reputationFaction"] = reputation_templates[n["faction_id"]]
        elif nid in reviewed_faction_contacts.PORT_REPUTATION:
            npc_out[str(nid)]["reputationFaction"] = reviewed_faction_contacts.PORT_REPUTATION[nid]
    # Object skill ranks from https://nether.wowhead.com/forever/tooltip/object/<id>.
    # Only confirmed gathering nodes are included. Some "Herbalism (1)" quest
    # plants, such as Serpentbloom, can be picked by anyone on the quest.
    with Path(__file__).with_name("forever-gathering-nodes.csv").open(encoding="utf-8", newline="") as file:
        gathering_nodes = {int(row["object_id"]): [int(row["profession_id"]), int(row["rank"])] for row in csv.DictReader(file)}
    calculated = calculate_loot_camps(out / "terrain.bin", zones, camp_groups)
    loot_alternatives = defaultdict(list)
    for (nid, i), camp in zip(camp_keys, calculated, strict=True):
        locations = npc_out[str(nid)]["locations"]
        if camp["initial"]:
            locations[i] = {**locations[i], "lootSpawns": camp["initial"]}
        if "alternative" in camp:
            alt = camp["alternative"]
            locations.append(alt)
            loot_alternatives[nid].append({k: v for k, v in alt.items() if k != "lootSpawns"})

    # Witnessed corpse positions are alternatives, never input spawn slots.
    for (_, npc_id), record in reviewed_local_loot.CORPSE_WAYPOINTS.items():
        npc = npc_out.get(str(npc_id))
        if npc:
            npc["locations"] = [*npc["locations"], *reviewed_local_loot.corpse_locations(record)]

    # Reference spawn mixtures are local to corroborated Forever waypoints.
    # Keep ordinary imported timers separate from this Classic camp estimate.
    with (HERE / "forever-creature-camps.csv").open(encoding="utf-8", newline="") as source:
        shared_by_npc = defaultdict(dict)
        for row in csv.DictReader(source):
            entries = [int(e) for e in row["entries"].split("|")]
            seconds = float(row["seconds"])
            if respawns.get(entries[0]) == seconds and respawns.get(int(row["npc"]), seconds) == seconds:
                key = (int(row["zone"]), float(row["x"]), float(row["y"]))
                shared_by_npc[int(row["npc"])][key] = {"slots": int(row["slots"]), "seconds": seconds, "entries": entries}
        for nid, camps in shared_by_npc.items():
            npc = npc_out.get(str(nid))
            if not npc or npc.get("requiresSummon") or npc.get("eventControlledRespawn"):
                continue
            for i, point in enumerate(npc["locations"]):
                camp = camps.get((point["zone"], point["x"], point["y"]))
                if camp:
                    local = {k: v for k, v in point.items() if k != "lootSpawns"}
                    npc["locations"][i] = {**local, "sharedCamp": camp}

    # A respawn is usable only at the same catalog waypoint, with a timer
    # independently present in the Forever input. Other pins are left alone.
    object_timers = dict(con.execute("SELECT entity_id,seconds FROM m_respawn WHERE entity_type='object' AND seconds>0"))
    chest_camps = {}
    with (HERE / "forever-object-camps.csv").open(encoding="utf-8", newline="") as source:
        for camp in csv.DictReader(source):
            oid, seconds = int(camp["object"]), float(camp["seconds"])
            if object_timers.get(oid) == seconds:
                key = (oid, int(camp["zone"]), float(camp["x"]), float(camp["y"]))
                chest_camps[key] = {"slots": int(camp["slots"]), "seconds": seconds,
                                    **({"pooled": True} if camp["pooled"] == "1" else {})}
    object_out = {}
    for oid in sorted(object_ids):
        o = objects.get(oid)
        if not o:
            continue
        object_out[str(oid)] = {
            "id": oid,
            "name": o["name"],
            "zone": o["zone_id"],
            "locations": spawns.get(("object", oid), [])[:8],
        }
        if oid in reviewed_triggered_objects.OBJECTS or oid in reviewed_object_keys.INCIDENTAL_CHESTS:
            object_out[str(oid)]["requiresActivation"] = True
        if oid in gathering_nodes:
            object_out[str(oid)]["gathering"] = gathering_nodes[oid]
        else:
            for index, point in enumerate(object_out[str(oid)]["locations"]):
                camp = chest_camps.get((oid, point["zone"], point["x"], point["y"]))
                if camp:
                    object_out[str(oid)]["locations"][index] = {**point, "chestRespawn": camp}
    recorded_ground_pickups.add_objects(object_out)
    reviewed_events.add_spectral_deposits(object_out)
    item_out = {}
    for iid in sorted(item_ids):
        it = items.get(iid)
        if not it:
            continue
        sources = sorted(item_sources.get(iid, []), key=lambda s: -s["chance"])
        exported_sources = []
        for source in sources:
            kind, source_id = source["type"], source["id"]
            if kind == "object" and not spawns.get(("object", source_id)):
                template = objects.get(source_id)
                if template is None or (template.get("name") or "").casefold().startswith("test "):
                    continue
            # A container item and a world object can share the same numeric ID.
            spawn_type = {"vendor": "npc", "fishing": "object", "pickpocket": "npc"}.get(kind, kind)
            entry = {**source, "locations": fishing_points(source, spawns.get((spawn_type, source_id), []))}
            if kind == "npc" and (0, iid, source_id) in corpse_loot_sites:
                entry["locations"] = corpse_loot_sites[0, iid, source_id]
            if kind in ("npc", "pickpocket") and source_id in loot_alternatives:
                entry["locations"] = entry["locations"] + loot_alternatives[source_id]
            entry["locations"] = reviewed_local_loot.loot_locations(iid, source, entry["locations"])
            entry["locations"] = reviewed_instance_objectives.loot_locations(iid, source, entry["locations"], instance_entrances)
            if kind == "vendor" and (iid, source_id) in limited_stock:
                entry["maxCount"] = limited_stock[(iid, source_id)]
            exported_sources.append(entry)
        item_out[str(iid)] = {
            "id": iid,
            "name": item_names.get(iid, it["name"]),
            "itemLevel": it["item_level"],
            "requiredLevel": it["required_level"],
            "crafted": str(it["name"]).strip().lower() in craft_names,
            **({"objectLootScope": reviewed_local_loot.SOURCE_SCOPE[iid]} if iid in reviewed_local_loot.SOURCE_SCOPE else {}),
            **({"auctionRestricted": True} if iid in AUCTION_RESTRICTED_ITEMS or
               reviewed.ENTITIES.get(f"item/{iid}", {}).get("auctionRestricted") else {}),
            "sources": exported_sources,
        }
        reviewed_vendor_offers.apply_item(item_out[str(iid)], npc_out)

    # Thorius hands out the cartographer's kit with Mapping the Way Forward.
    item_out.setdefault("271770", dict(id=271770, name="Explorers' League Cartographer's Kit", itemLevel=1,
                                       requiredLevel=None, crafted=False, auctionRestricted=True, sources=[]))
    reviewed_local_loot.add_recorded_quest_camps(quests, npc_out)
    meta["counts"].update(npcs=len(npc_out), objects=len(object_out))
    write_json(out / "meta.json", meta)
    write_json(out / "zones.json", zones)
    write_json(out / "quests.json", quests)
    write_json(out / "dungeons.json", dungeons)
    write_json(out / "dungeonContacts.json", dungeon_contact_data(con, dungeons, quests, item_out, maps_dir, relations))
    write_json(out / "factions.json", factions)
    write_json(out / "repeatables.json", repeatables)
    write_json(out / "mobReputation.json", mob_reputation)
    write_json(out / "npcs.json", npc_out)
    write_json(out / "objects.json", object_out)
    write_json(out / "items.json", item_out)
    write_json(out / "maps.json", maps)
    write_json(out / "flight.json", flight)
    write_json(out / "inns.json", inns)
    subprocess.run(["node", str(HERE / "mount-stations.mjs"), str(HERE / "forever-ground-mount-cells.bin"), str(out)], check=True)

    # Copy the map images once. They are static art shipped with the data.
    copied = 0
    if maps_dir.is_dir():
        for f in maps_dir.glob("*.webp"):
            target = out / "maps" / f.name
            if not target.exists() or target.stat().st_mtime < f.stat().st_mtime:
                shutil.copy2(f, target)
                copied += 1

    # Attribution/license travels with the data.
    source_license = args.source / "LICENSE"
    if source_license.is_file():
        shutil.copy2(source_license, out / "LICENSE")

    print(f"Wrote {out}")
    print(
        f"  {len(quests)} quests, {len(zones)} zones, {len(dungeons)} dungeons, "
        f"{len(npc_out)} NPCs, {len(object_out)} objects, {len(item_out)} items, {len(maps)} maps"
    )
    print(f"  {copied} map images copied")


def write_json(path: Path, value) -> None:
    path.write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


if __name__ == "__main__":
    main()
