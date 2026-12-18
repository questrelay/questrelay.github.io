"""Quest approach waypoints for contacts the outdoor mesh cannot reach on their real floor."""

# The Tower's lower Servant of Azora stands at the foot of the ramps (Forever
# m_spawn 1949). Auberdine's inn and pier share the approach past the inn's
# east door (VMaNGOS creature_movement 38996, point 33, z7.49). No safe edge
# leads from the beach onto the pier. Actual NPC elevations stay in npcs.json.
TOWER = (12, 64.78, 69.93, 65)
AUBERDINE = (148, 37.30, 44.29, 7.49)
# Arko'narin actually walks here from the cave mouth and returns by the same
# tunnel: VMaNGOS script_waypoint 11016, points 0-42 and 43-104. The inner
# rooms past the equipment chest have a false 95-yard drop in the terrain.
SHADOW_HOLD = (361, 37.805, 52.779, 296.68)

CONTACTS = {
    ("npc", 313): (TOWER, "Enter the Tower of Azora and follow the wooden ramps to the top floor (65.2, 69.7)."),
    ("npc", 11072): (TOWER, "Enter the Tower of Azora and follow the wooden ramps to the top floor (64.9, 70.7)."),
    ("npc", 3666): (AUBERDINE, "Take the stairs to the upper floor of the Auberdine inn (37.0, 44.1)."),
    ("npc", 4200): (AUBERDINE, "Find Laird on the ground floor of the Auberdine inn (36.8, 44.3)."),
    ("npc", 3644): (AUBERDINE, "Take the raised dock west from the Auberdine inn to Cerellean (35.7, 43.7)."),
    ("object", 175320): (AUBERDINE, "Read the wanted poster outside the Auberdine inn (37.2, 44.2)."),
    ("npc", 11020): (SHADOW_HOLD, "Enter Shadow Hold at 35.4, 58.9. Continue past the equipment room to the remains beside Rakaiah (38.5, 50.4)."),
    ("npc", 9516): (SHADOW_HOLD, "Enter Shadow Hold at 35.4, 58.9. Continue through the inner tunnels to Lord Banehollow (35.9, 44.4)."),
}

def waypoint(stored):
    zone, x, y, z = stored
    return {"zone": zone, "area": zone, "x": x, "y": y, "z": z, "source": "approach"}

def apply_contact(ref):
    key = ref["type"], ref["id"]
    if key not in CONTACTS:
        return
    position, instruction = CONTACTS[key]
    point = waypoint(position)
    ref.update(zone=point["zone"], area=point["area"], x=point["x"], y=point["y"],
               locations=[point], instruction=instruction)

def apply_quest(q):
    if q["id"] == 1202:
        for objective in q["objectives"]:
            if objective["target"] == 5882:
                for point in objective["locations"]:
                    if point.get("source") == "object" and point.get("sourceId") == 20925:
                        point["instruction"] = "Swim underwater beneath Theramore's eastern docks to find the footlocker."
    elif q["id"] == 5202:
        # The representative inner-room medoids could all be reached only by
        # dropping through a cave ceiling. This recorded Darkweaver spawn is on
        # Arko'narin's outer tunnel and still drops the same key.
        ref = q["start"]
        source = next((p for p in ref["locations"] if p.get("sourceId") == 7118), None)
        if source:
            outer = {**source, "x": 36.07, "y": 56.46, "z": 325, "count": 1}
            inner = next((p for p in ref["locations"] if p.get("sourceId") == 14523), None)
            alternatives = [outer]
            if inner:
                # Ulathek's room lies across the bridge beyond the remains.
                # Higher-level common spawns are excluded by combat preferences
                # on some profiles, so retain his legitimate approach as well.
                alternatives.append({**inner, **waypoint(SHADOW_HOLD), "source": "npc",
                                     "instruction": "Continue past the remains of Trey Lightforge, cross the bridge, then take the ramp to Ulathek (40.8, 48.4)."})
            ref.update(x=outer["x"], y=outer["y"], locations=[*alternatives, *ref["locations"]],
                       instruction="Enter Shadow Hold at 35.4, 58.9.")
    elif q["id"] == 5204:
        for objective in q["objectives"]:
            if objective["type"] == "creature" and objective["target"] == 9518:
                objective.update(locations=[waypoint(SHADOW_HOLD)],
                                 instruction="Enter Shadow Hold at 35.4, 58.9. Continue past the equipment room to Rakaiah (38.3, 50.5).")
    elif q["id"] == 5242:
        # Moora, Salia and Fel'dan share the room below the broken mesh.
        # Keep the original targets and drop data for combat and nameplates.
        for objective in q["objectives"]:
            objective["instruction"] = ("Enter Shadow Hold at 35.4, 58.9. Follow the tunnel past the equipment "
                                        "room to the bottom (38.8, 46.8).")
            for point in objective["locations"]:
                point.update({k: v for k, v in waypoint(SHADOW_HOLD).items() if k != "source"})
    elif q["id"] in (7624, 7625):
        # The same interior mesh gap blocks both Ulathek and Ur'dan. Keep the
        # real NPC in the objective and direct the player from the last mapped tunnel.
        npc = 14523 if q["id"] == 7624 else 14522
        for objective in q["objectives"]:
            for point in objective["locations"]:
                if point.get("sourceId") == npc:
                    point.update({k: v for k, v in waypoint(SHADOW_HOLD).items() if k != "source"})
    elif q["id"] == 7761:
        q["start"]["instruction"] = "Take the right-hand hallway as you face the Blackrock Spire entrance inside Blackrock Mountain."

def add_mazthoril_runes(points, connect):
    # VMaNGOS gameobjects 176164/176165 cast reciprocal spells 17159/17160.
    # The positions in gameobject and spell_target_position are world XYZ.
    # Factoruide attributes these classic spawns to overlapping Mount Hyjal
    # (616); project them on Winterspring (618). Walking never crosses the cliff.
    points.extend([
        {"id": -176164, "name": "Cobalt rune at the back of Mazthoril cave", "zone": 618,
         "x": 52.65, "y": 55.78, "z": 596.31, "factionMask": 3},
        {"id": -176165, "name": "Haleh's rune on the summit", "zone": 618,
         "x": 54.44, "y": 51.25, "z": 852.32, "factionMask": 3},
    ])
    connect(-176164, -176165, "portal", 5 / 60)
    for station in points:
        if station["id"] > 0 and station["zone"] == 618 and station["factionMask"]:
            connect(station["id"], -176164, "walk")
