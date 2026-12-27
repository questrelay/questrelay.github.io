// Build the addon's readiness catalog from the same faction-corrected data as the planner.
import { readFile, writeFile } from "node:fs/promises";
import { loadOfflinePlanner } from "./offline-planner.mjs";

const server = await loadOfflinePlanner();
const originalFetch = globalThis.fetch;
globalThis.fetch = async url => new Response(await readFile(new URL("../public/data/forever/" + String(url).split("/").at(-1), import.meta.url)));

function lua(value) {
  if (value == null) return "nil";
  if (typeof value === "string") return JSON.stringify(value).replace(/\\u00([0-1][0-9a-f])/gi, (_, hex) => "\\" + parseInt(hex, 16).toString().padStart(3, "0"));
  if (typeof value !== "object") return String(value);
  if (Array.isArray(value)) return "{" + value.map(lua).join(",") + "}";
  return "{" + Object.entries(value).filter(([, v]) => v != null && (!Array.isArray(v) || v.length))
    .map(([k, v]) => (/^\d+$/.test(k) ? "[" + k + "]" : "[" + lua(k) + "]") + "=" + lua(v)).join(",") + "}";
}

function dungeonInstructions(quest, items) {
  const directions = [...new Set(quest.objectives.map(o => o.instruction).filter(Boolean))];
  if (directions.length) return directions;
  if (!quest.objectivesText) {
    // Some contact-only steps, such as collecting the Sparklematic's box,
    // have completion dialogue and a reward but no objective text.
    const [reward] = quest.rewardItems;
    const name = reward && items[reward.id]?.name;
    return !quest.objectives.length && quest.rewardItems.length === 1 && !reward.choice && name && quest.end?.name
      ? [`Claim ${name} from ${quest.end.name}.`] : [];
  }
  const summary = quest.objectivesText.replace(/\$B|\r\n?/gi, "\n").replace(/\$(\d+)oa\b/g, (token, index) =>
    quest.objectives.find(o => o.i === Number(index))?.amount?.toString() ?? token).trim();
  return summary && !summary.includes("$") ? [summary] : [];
}

try {
  const { loadDataset, worldDistance, isClassQuest } = await server.ssrLoadModule("/src/core/data.ts");
  const { QUEST_OVERRIDES } = await server.ssrLoadModule("/src/core/foreverData.ts");
  const { applyPlanningOverrides } = await server.ssrLoadModule("/src/core/planningOverrides.ts");
  const { PlannerQuestIndex } = await server.ssrLoadModule("/src/core/plannerIndex.ts");
  const { defaultPreferences, summonQuestParents } = await server.ssrLoadModule("/src/core/guide.ts");
  const base = await loadDataset();
  const { trainingCatalog } = await server.ssrLoadModule("/src/core/trainingCatalog.ts");
  const { completeHandins } = await server.ssrLoadModule("/src/core/questItems.ts");
  const handins = Object.entries(completeHandins(base)).map(([id, requirements]) => `  [${id}]=${lua(requirements)},`);
  // Requiring confirmation for a fee is independent of proving that
  // an optional item hand-in can be completed from the player's bags.
  const paidQuests = base.quests.filter(q => q.rewardMoney < 0);
  const fees = paidQuests.map(q => `  [${q.id}]=${-q.rewardMoney},`);
  const directRows = base.quests.filter(q => q.instantTurnIn && q.end && !q.activeParent && !q.liveOffer &&
    (!q.start || (q.start.type === q.end.type && q.start.id === q.end.id))).map(q => {
    const items = Object.fromEntries(q.objectives.filter(o => o.type === "item" && o.target && o.name)
      .map(o => [o.i, [o.target, o.amount, o.name]]));
    return `  [${q.id}]=${lua({ giver: q.end.name, items: Object.keys(items).length ? items : undefined,
      zeroXP: q.xp === 0 || undefined, title: q.end.actionTitle })},`;
  });
  // Zero means a known quest without choices. An absent ID is unrecorded.
  const rewardStacks = {};
  const choices = Object.fromEntries(base.quests.map(q => {
    const items = q.rewardItems.filter(r => r.choice);
    if (items.length > 1 && items.some(r => r.count > 1)) {
      rewardStacks[q.id] = Object.fromEntries(items.map(r => [r.id, r.count]));
    }
    return [q.id, items.length ? items.map(r => r.id) : 0];
  }));
  // A class quest's reward choice is the player's own pick.
  const classRewards = base.quests.filter(q => isClassQuest(q) && choices[q.id].length > 1);
  const classRewardRows = classRewards.map(q => `  [${q.id}]=true,`);
  // A title can precede the correct quest ID even when neither quest has
  // buttons. Only shared choice or fee titles need extra giver checks.
  const manual = new Set([...classRewards, ...paidQuests]);
  const rewardTitles = new Set(base.quests.filter(q => choices[q.id] || manual.has(q)).map(q => q.name));
  const titleIds = {}, variants = {};
  for (const quest of base.quests) {
    // Keep the common single-ID case compact in the addon.
    const ids = titleIds[quest.name];
    if (ids === undefined) titleIds[quest.name] = quest.id;
    else if (typeof ids === "number") titleIds[quest.name] = { [ids]: true, [quest.id]: true };
    else ids[quest.id] = true;
  }
  for (const quest of base.quests) {
    const ids = titleIds[quest.name];
    if (typeof ids === "object" && rewardTitles.has(quest.name) && !manual.has(quest)) {
      variants[quest.id] = { type: quest.end?.type, id: quest.end?.id };
    }
  }
  const contacts = JSON.parse(await readFile(new URL("../public/data/forever/dungeonContacts.json", import.meta.url), "utf8"));
  const dungeons = {}, aliases = {}, areas = new Map(), entrances = {}, floorMaps = new Set();
  const entranceOptions = new Map();
  for (const d of base.dungeons) {
    for (const area of d.areas) areas.set(area, d.name);
    const options = entranceOptions.get(d.name) ?? new Map();
    entranceOptions.set(d.name, options);
    const e = d.entrance;
    const zone = base.zoneById.get(e?.zone);
    if (zone?.map && validPoint(e)) {
      options.set([e.zone, e.x, e.y].join("/"), { name: d.name, zone: zone.name, map: zone.map.id, x: e.x, y: e.y });
    }
  }
  for (const [name, options] of entranceOptions) {
    if (options.size === 1) entrances[name] = options.values().next().value;
  }
  for (const d of base.dungeons.filter(d => d.instanceType === 1 && !d.wingIds)) {
    const group = dungeons[d.name] ??= { level: d.levelMin, maxLevel: d.levelMax, quests: [] };
    group.level = Math.min(group.level, d.levelMin);
    group.maxLevel = Math.max(group.maxLevel, d.levelMax);
    group.quests = [...new Set([...group.quests, ...d.quests])].filter(id => base.questById.has(id));
    for (const alias of d.aliases ?? []) aliases[alias.toLowerCase()] = d.name;
  }
  const previewMaps = new Set(Object.values(entrances).map(entrance => entrance.map));
  for (const [zone, dungeon] of Object.entries(dungeons)) {
    const floor = contacts.previews[zone];
    if (floor) {
      dungeon.preview = { zone, map: floor.map, floor: floor.floor };
      previewMaps.add(floor.map);
    }
  }
  const outdoorMaps = new Map(base.zones.filter(z => z.map).map(z => [z.name, z.map.id]));
  const previewZones = {};
  const ids = [...new Set(Object.values(dungeons).flatMap(d => d.quests))].sort((a,b) => a-b);
  const names = {}, bySide = {}, closures = {};
  for (const [side, race] of [["Alliance", 1], ["Horde", 2]]) {
    const character = { race, class: 1, level: 1, questLog: [], questsDone: [], professions: [] };
    const data = applyPlanningOverrides(base, character);
    const index = new PlannerQuestIndex(data, { character, preferences: defaultPreferences() });
    const sideClosures = closures[side] = {};
    for (const quest of data.quests) {
      // A pickup or hand-in at the destination can permanently close a planned
      // introduction. Preserve the direction of the planner's completed-quest locks.
      for (const closer of index.exclusiveWith.get(quest.id) ?? []) {
        const breadcrumb = data.meta.recordedBreadcrumbTargets?.[quest.id] === closer && data.questById.get(closer)?.breadcrumb.includes(quest.id);
        (sideClosures[closer] ??= {})[quest.id] = breadcrumb ? "breadcrumb" : "exclusive";
      }
      if (quest.activeParent) (sideClosures[quest.activeParent] ??= {})[quest.id] ??= "active";
      for (const closer of [quest.pickupWhileActive, quest.unavailableAfter]) {
        if (closer) (sideClosures[closer] ??= {})[quest.id] ??= "pickup";
      }
    }
    const rows = bySide[side] = {};
    for (const id of ids) {
      const q = data.questById.get(id);
      const override = QUEST_OVERRIDES[q.id];
      const patch = { ...override?.common, ...override?.[side.toLowerCase()] };
      const start = contactFor(q, "start", patch, side, data);
      const finish = contactFor(q, "end", patch, side, data);
      for (const contact of [start, finish]) {
        if (contact?.inside) {
          if (contact.map) floorMaps.add(contact.map);
        } else if (contact?.zone) {
          const map = contact.map ?? outdoorMaps.get(contact.zone);
          if (map) {
            previewMaps.add(map);
            previewZones[contact.zone] = map;
          }
        }
      }
      const record = data.repeatables.find(r => r.id === id);
      const all = [...new Set([...q.preAll, ...(record?.preAll ?? [])])];
      const quota = q.preCount > 1 ? { count: q.preCount, ids: [...new Set(q.preAny)] } : undefined;
      const any = quota ? [] : [q.preAny].filter(a => a?.length);
      if (record?.preAny?.length && !any.some(group =>
        group.length === record.preAny.length && group.every(prereq => record.preAny.includes(prereq)))) any.push(record.preAny);
      const conflicts = [...(index.exclusiveWith.get(id) ?? [])], held = [...(index.heldConflicts.get(id) ?? [])];
      for (const other of [id, q.activeParent, q.pickupWhileActive, q.availableAfterStarting, q.unavailableAfter, q.unavailableWhileActive,
        ...all, ...any.flat(), ...conflicts, ...held]) {
        if (other != null) names[other] = data.questById.get(other)?.name ?? ("Quest " + other);
      }
      rows[id] = { races: q.races || undefined, classes: q.classes || undefined, min: Math.max(q.minLevel, record?.minLevel ?? 0), max: q.maxLevel,
        all, any, quota, conflicts, held, parent: q.activeParent ?? q.pickupWhileActive,
        afterStarting: q.availableAfterStarting, untilCompleted: q.unavailableAfter,
        whileHeld: q.unavailableWhileActive, unavailableSpells: q.unavailableSpells, excludedArtisanSkills: q.excludedArtisanSkills,
        liveOffer: q.liveOffer, liveTurnIn: q.liveTurnIn,
        minRep: [q.minRepGate, record?.minRepGate].filter(g => g?.[1] != null),
        maxRep: [q.maxRepGate, record?.maxRepGate].filter(g => g?.[1] != null),
        skill: q.requiredSkill, skillValue: q.requiredSkillValue, spell: q.requiredSpell,
        repeatable: record?.schedule === "repeatable" || undefined,
        instructions: dungeonInstructions(q, data.items),
        start, finish };
    }
  }
  const closureRows = Object.entries(closures.Alliance).map(([id, links]) => `  [${id}]=${lua(links)},`);
  const hordeClosures = {};
  for (const id of new Set([...Object.keys(closures.Alliance), ...Object.keys(closures.Horde)])) {
    if (lua(closures.Alliance[id]) !== lua(closures.Horde[id])) hordeClosures[id] = closures.Horde[id] ?? {};
  }
  await writeFile(new URL("../addon/QuestRelay_Guide/Handins.lua", import.meta.url),
    ["-- Generated from the Forever quest catalog by scripts/dungeon-checklist.mjs.", "QuestRelayCompleteHandins = {", ...handins, "}",
      "QuestRelayQuestFees = {", ...fees, "}",
      "QuestRelayDirectHandins = {", ...directRows, "}",
      "QuestRelayRewardChoices = " + lua(choices),
      "QuestRelayRewardStacks = " + lua(rewardStacks),
      "QuestRelayClassQuestRewards = {", ...classRewardRows, "}",
      "QuestRelayProtectedTitleIds = " + lua(titleIds),
      "QuestRelaySharedRewardVariants = " + lua(variants),
      "QuestRelayQuestClosures = {", ...closureRows, "}", "QuestRelayHordeQuestClosures = " + lua(hordeClosures), ""].join("\n"));
  const horde = Object.fromEntries(Object.entries(bySide.Horde)
    .filter(([id, row]) => lua(row) !== lua(bySide.Alliance[id])));
  // Item farms can require Pick Pocket independently of the quest's own gates.
  const gateSpells = new Set([921, 33388, 33391]); // Pick Pocket, Apprentice and Journeyman Riding.
  const { questMaterialCosts, wornQuestMaterials } = await server.ssrLoadModule("/src/core/questInventory.ts");
  const repeats = new Map(base.repeatables.map(q => [q.id, q]));
  const identities = {}, additionalMaterials = {};
  for (const quest of base.quests) {
    if (quest.requiredSpell) gateSpells.add(Math.abs(quest.requiredSpell));
    for (const spell of quest.unavailableSpells ?? []) gateSpells.add(spell);
    const costs = questMaterialCosts(quest, repeats.get(quest.id));
    const worn = new Set(wornQuestMaterials(quest, new Map(), new Set(costs.keys())));
    for (const objective of quest.objectives) {
      // Older imports give text-only events a catalog index but no label.
      // Recover the log line so that a different peak, well or pylon cannot count.
      if (!objective.name && objective.text && quest.objectives.length > 1) {
        (identities[quest.id] ??= {})[objective.i] = { text: objective.text };
        continue;
      }
      const shared = quest.objectives.some(o => o.i !== objective.i && o.name === objective.name);
      if (!objective.name || (!shared && objective.type !== "item")) continue;
      const row = { name: objective.name, text: objective.text };
      if (objective.type === "item" && objective.target) {
        row.item = objective.target;
        row.amount = objective.amount;
        row.worn = worn.has(objective.target) || undefined;
        row.shared = shared || undefined;
        if (costs.get(row.item) === row.amount) costs.delete(row.item);
      }
      if (row.item && shared) {
        const farms = new Set(objective.locations.filter(p => p.source === "npc").map(p => p.sourceId).filter(Boolean));
        const zones = new Set(objective.locations.map(p => p.zone).filter(Boolean));
        if (farms.size === 1) row.source = base.npcs[[...farms][0]]?.name;
        else if (zones.size === 1) row.source = base.zoneById.get([...zones][0])?.name;
      }
      (identities[quest.id] ??= {})[objective.i] = row;
    }
    if (costs.size) additionalMaterials[quest.id] = [...costs].map(([item, amount]) => ({
      item, amount, worn: worn.has(item) || undefined,
    }));
  }
  const lifts = [...base.flightTransports.values()].flat().filter(leg => leg.kind === "lift").map(leg => {
    const from = base.flightById.get(leg.from), to = base.flightById.get(leg.to);
    return [from.zone, from.x, from.y, to.zone, to.x, to.y, from.z, to.z];
  });
  // Saved guides can predate NPC fields on bind steps. Both readers need the
  // exact pin and the nameplate name, even before the planner dataset loads.
  const innkeepers = base.inns.map(({ id, zone, x, y }) => ({ id, name: base.npcs[id].name, zone, x, y }));
  if (new Set(innkeepers.map(p => [p.zone, p.x, p.y].join("/"))).size !== innkeepers.length) {
    throw new Error("Multiple innkeepers share a guide pin");
  }
  await writeFile(new URL("../src/core/savedInnkeepers.json", import.meta.url),
    "[\n  " + innkeepers.map(p => JSON.stringify(p)).join(",\n  ") + "\n]\n");
  const flightStations = new Set(base.flightLinks.flatMap(([from, to]) => [from, to]));
  const masters = Object.values(base.npcs).filter(npc =>
    /(?:Flight Master|Gryphon Master|Hippogryph Master|Wind Rider Master|Bat Handler)$/i.test(npc.subname ?? ""));
  const scriptedFlights = {};
  for (const [from, to, , , access] of base.flightLinks) {
    if (access && from !== to) (scriptedFlights[from] ??= {})[to] = true;
  }
  const flightLandings = Object.fromEntries([...flightStations].flatMap(id => {
    const p = base.flightById.get(id);
    const mapID = p && base.zoneById.get(p.zone)?.map?.id;
    if (!p || !mapID) return [];
    const side = p.factionMask === 1 ? "A" : p.factionMask === 2 ? "H" : "AH";
    const nearby = masters.filter(npc => [...side].every(faction => npc.friendly?.includes(faction)) &&
      npc.locations.some(loc => loc.zone === p.zone && Math.abs(loc.z - p.z) <= 12 &&
        worldDistance(base, loc, p) <= 25));
    return [[id, { zone: p.zone, mapID, x: p.x, y: p.y, name: p.name, faction: p.factionMask,
      npcName: nearby.length === 1 ? nearby[0].name : undefined }]];
  }));
  // Only advertise an ordinary, same-world ticket with a known fare and a measured taxi path.
  const directFlights = {};
  for (const [from, to, fare, minutes, access] of base.flightLinks) {
    const a = base.flightById.get(from), b = base.flightById.get(to);
    if (access || from === to || !flightLandings[from] || !flightLandings[to] || !a.factionMask || !b.factionMask ||
        a.scriptedStop || b.scriptedStop || !(a.factionMask & b.factionMask) || worldDistance(base, a, b) == null ||
        !Number.isSafeInteger(fare) || fare < 0 || !(minutes > 0)) continue;
    const seconds = base.taxiRideSeconds[[from, to].join("/")];
    (directFlights[from] ??= {})[to] = { minutes: seconds === undefined ? minutes : seconds / 60, fare };
  }
  const flightShortcutRestrictions = {};
  for (const quest of base.quests) {
    if (quest.timeLimit > 0) flightShortcutRestrictions[quest.id] = "timed";
    else if (quest.objectives.some(o => o.followNpc || o.leadFollower || o.locations.some(p => p.walkOnly || p.source === "escort"))) {
      flightShortcutRestrictions[quest.id] = "escort";
    }
  }
  const repeatable = [
    ...base.repeatables.filter(r => r.schedule !== "once"),
    ...base.quests.filter(q => q.repeatableExchange),
  ];
  // The same generated titles are present on old clipboard routes. Match the
  // book as well as the recipe when a quest exchange supplies the plans.
  const recipeSpells = {};
  for (const profession of trainingCatalog.professions) for (const action of profession.actions) {
    if (action.kind !== "craft" || !action.spellId) continue;
    const names = ["Learn " + action.name];
    if (action.recipeItem?.questId) names.push("Get " + action.recipeItem.name);
    for (const name of names) {
      if (recipeSpells[name] && recipeSpells[name] !== action.spellId) throw new Error("Ambiguous recipe " + name);
      recipeSpells[name] = action.spellId;
    }
  }
  const out = ["-- Generated by scripts/dungeon-checklist.mjs from Quest Relay's Forever data.",
    "QuestRelay.LiftConnections = " + lua(lifts),
    "QuestRelay.Innkeepers = " + lua(innkeepers),
    "QuestRelay.FlightLandings = " + lua(flightLandings),
    "QuestRelay.DirectFlights = " + lua(directFlights),
    "QuestRelay.FlightShortcutRestrictions = " + lua(flightShortcutRestrictions),
    "QuestRelay.ScriptedFlights = " + lua(scriptedFlights),
    "QuestRelay.ZoneMaps = " + lua(Object.fromEntries(base.zones.filter(z => z.map).map(z => [z.id, z.map.id]))),
    "QuestRelay.InstanceAreas = " + lua(contacts.instanceAreas),
    "QuestRelay.InstanceFloorWings = " + lua(contacts.floorWings),
    "QuestRelay.InstanceDungeonNames = " + lua(Object.fromEntries(base.dungeons.filter(d => d.instanceType)
      .flatMap(d => d.areas.map(area => [area, d.name])))),
    "QuestRelay.InstanceDoors = " + lua(Object.fromEntries(base.dungeons.filter(d => d.exitDoors).map(d => [
      d.exitDoors.world, { area: d.id, build: d.exitDoors.build, doors: d.exitDoors.doors.map(({ id, trigger, entry }) => ({ id, trigger, entry })) },
    ]))),
    "QuestRelay.FollowerQuests = " + lua(Object.fromEntries(base.quests.filter(q => q.objectives.some(o => o.leadFollower)).map(q => [q.id, true]))),
    "QuestRelay.SummonParents = " + lua(Object.fromEntries(summonQuestParents(base.quests))),
    "QuestRelay.RepeatableQuests = " + lua(Object.fromEntries(repeatable.map(r => [r.id, true]))),
    "QuestRelay.QuestGateSpells = " + lua([...gateSpells].sort((a, b) => a - b)),
    "QuestRelay.ClassTrainingSpells = " + lua(Object.fromEntries(trainingCatalog.classes.map(c => [c.id, c.lessons.map(s => s.spellId)]))),
    "QuestRelay.RecipeSpells = " + lua(recipeSpells),
    "QuestRelay.ProfessionTrainingSpells = " + lua(Object.fromEntries(trainingCatalog.professions.map(p => [p.id,
      [...new Set(p.actions.flatMap(a => a.spellId ? [a.spellId] : []))]]))),
    "QuestRelay.AdditionalHandinMaterials = " + lua(additionalMaterials),
    "QuestRelay.ObjectiveIdentities = {",
    ...Object.entries(identities).map(([id, rows]) => `  [${id}]=${lua(rows)},`),
    "}",
    "QuestRelay.DungeonData = {", "  dungeons=" + lua(dungeons) + ",", "  aliases=" + lua(aliases) + ",",
    "  entrances=" + lua(entrances) + ",", "  floorMaps=" + lua([...floorMaps].sort((a,b) => a-b)) + ",",
    "  previewMaps=" + lua([...previewMaps].filter(id => !floorMaps.has(id)).sort((a,b) => a-b)) + ",",
    "  previewZones=" + lua(previewZones) + ",",
    "  names=" + lua(names) + ",", "  professions=" + lua(Object.fromEntries(base.meta.professions.map(p => [p.id,p.name]))) + ",",
    "  factions=" + lua(Object.fromEntries(base.factions.map(f => [f.id,f.name]))) + ","];
  for (const [key, records] of [["quests", bySide.Alliance], ["horde", horde]]) {
    out.push("  " + key + "={");
    for (const [id, row] of Object.entries(records)) out.push("    [" + id + "]=" + lua(row) + ",");
    out.push("  },");
  }
  await writeFile(new URL("../addon/QuestRelay_Guide/DungeonData.lua", import.meta.url), out.join("\n") + "\n}\n");
  console.log("Packed " + ids.length + " quests across " + Object.keys(dungeons).length + " dungeon checklists.");

  function validPoint(p) {
    return p && Number.isFinite(p.x) && p.x >= 0 && p.x <= 100 && Number.isFinite(p.y) && p.y >= 0 && p.y <= 100;
  }

  function place(entity, hint, corrected = false) {
    const points = entity?.points ?? [];
    if (hint?.source === "approach") return { zone: entity?.zoneName ?? base.zoneById.get(hint.area)?.name };
    const area = hint?.area ?? hint?.zone ?? entity?.areas?.[0] ?? points[0]?.area;
    const inside = areas.get(area);
    if (inside) {
      const p = points.find(p => p.map && p.area === area) ?? points.find(p => p.map && areas.get(p.area) === inside);
      return { zone: inside, inside: true, ...(p && { map: p.map, floor: p.floor, x: p.x, y: p.y }) };
    }
    const zone = base.zoneById.get(hint?.zone ?? area);
    const p = corrected && validPoint(hint) ? hint : points.find(p => !p.map && p.area === area)
      ?? (hint?.source !== "entrance" && validPoint(hint) ? hint : undefined);
    return { zone: zone?.name ?? entity?.zoneName, ...(zone?.map && p && { map: zone.map.id, x: p.x, y: p.y }) };
  }

  function contactFor(quest, role, patch, side, data) {
    const ref = quest[role];
    const refKey = ref && ref.type + "/" + ref.id;
    const relations = contacts.relations[quest.id]?.[role] ?? [];
    const friendly = key => (contacts.entities[key]?.side ?? "AH").includes(side[0]);
    // Routing substitutes the other endpoint when a giver has no spawn.
    // Prefer its actual relation; only an explicit Forever correction overrides it.
    const corrected = Object.hasOwn(patch, role);
    let key = refKey;
    if (!corrected && (!relations.includes(key) || !friendly(key))) {
      key = relations.find(friendly) ?? relations[0];
    }
    const [kind, idText] = key?.split("/") ?? [];
    const id = Number(idText);
    const entity = contacts.entities[key];
    const matchedRef = key && key === refKey ? ref : null;
    const hint = matchedRef && (matchedRef.locations?.find(p => p.zone === ref.zone && p.x === ref.x && p.y === ref.y) ?? matchedRef);
    const starterItem = kind === "item" ? id : quest.sourceItem;
    const itemId = role === "start" && (kind === "item" || !key || corrected) && starterItem;
    if (itemId) {
      const item = data.items[itemId];
      const contact = { kind: "item", id: itemId, name: item?.name ?? contacts.entities["item/" + itemId]?.name };
      let source = hint?.sourceId ? { type: hint.source, id: hint.sourceId } : undefined;
      if (!source && matchedRef && kind !== "item") source = { type: kind, id };
      if (!source) source = item?.sources.find(s => ["npc", "object", "vendor"].includes(s.type) && contacts.entities[(s.type === "vendor" ? "npc" : s.type) + "/" + s.id]);
      if (source) {
        const sourceType = source.type === "vendor" ? "npc" : source.type;
        const sourceKey = sourceType + "/" + source.id;
        const catalog = contacts.entities[sourceKey];
        const name = catalog?.name ?? (sourceType === "npc" ? data.npcs : data.objects)[source.id]?.name
          ?? (ref?.id === source.id && ref.type === sourceType ? ref.name : undefined);
        if (name) Object.assign(contact, { sourceName: name, sourceKind: source.type });
        Object.assign(contact, place(catalog, hint, corrected));
      } else if (corrected && hint) {
        Object.assign(contact, place(null, hint, true));
      }
      return contact.name ? contact : undefined;
    }
    if (!key) return undefined;
    const name = matchedRef?.name ?? entity?.name;
    if (!name) return undefined;
    return { kind, id, name, ...place(entity, hint, corrected), instruction: matchedRef?.instruction,
      useItem: entity?.useItem, useItemId: entity?.useItemId };
  }
} finally {
  globalThis.fetch = originalFetch;
  await server.close();
}
