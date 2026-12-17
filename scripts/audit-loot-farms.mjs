// Replay a submitted quest with its other objectives already satisfied. Start on
// each vulnerable outdoor source so the trip to a better camp has to earn its cost.
// node scripts/audit-loot-farms.mjs [--ids=600,151] [--report=path.json] [--review-csv=path.csv]
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { loadOfflinePlanner } from "./offline-planner.mjs";
import { catalogCases } from "./catalog-route-cases.mjs";

const arg = name => process.argv.find(value => value.startsWith("--" + name + "="))?.split("=").slice(1).join("=");
const ids = arg("ids") ? new Set(arg("ids").split(",").map(Number)) : undefined;
const specialists = process.argv.includes("--specialist-farms");
const unitDrops = JSON.parse(await readFile(new URL("../src/core/questUnitDrops.json", import.meta.url)));
const waitBands = new Map();

// Independent check of E[waits] = sum over k >= 1 of P(the first k camps didn't
// supply enough items). Bound any unsummed tail by its chance times the mean
// wait for a fresh target. This uses binomial tails, independent of the planner's
// per-wave recursion. The mean alone bounds the first drop for unknown stacks.
function waitBand(amount, yieldPerKill, slots, single) {
  const key = [amount, yieldPerKill, slots, single].join("/");
  if (waitBands.has(key)) return waitBands.get(key);
  const mean = amount / yieldPerKill;
  let lower = Math.max(0, mean / slots - 1), upper = Infinity;
  if (single && yieldPerKill === 1) lower = upper = Math.floor((amount - 1) / slots);
  else if (0 < yieldPerKill && yieldPerKill < 1) {
    const logMiss = Math.log1p(-yieldPerKill), misses = Math.exp(slots * logMiss);
    const first = misses / -Math.expm1(slots * logMiss);
    lower = Math.max(lower, first);
    if (single && amount === 1) lower = upper = first;
    else if (single && slots === 1) lower = upper = mean - 1;
    else if (single) {
      upper = (mean - 1) / slots;
      let sum = 0;
      for (let wave = 1; wave <= 40; wave++) {
        const pulls = wave * slots;
        let tail = 1;
        if (pulls >= amount) {
          let log = pulls * logMiss;
          tail = Math.exp(log);
          for (let j = 1; j < amount; j++) {
            log += Math.log((pulls - j + 1) / j) + Math.log(yieldPerKill) - logMiss;
            tail += Math.exp(log);
          }
          tail = Math.min(1, tail);
        }
        sum += tail;
        if (tail < 1e-10 || wave === 40) {
          lower = Math.max(lower, sum);
          upper = Math.min(upper, sum + tail * upper);
          break;
        }
      }
    }
  }
  const band = { lower, upper };
  waitBands.set(key, band);
  return band;
}
const server = await loadOfflinePlanner();
const originalFetch = globalThis.fetch;
try {
  globalThis.fetch = async url => new Response(await readFile(new URL("../public/data/forever/" + String(url).split("/").at(-1), import.meta.url)));
  const { loadDataset, hasClass, hasRace } = await server.ssrLoadModule("/src/core/data.ts");
  const { planRoute } = await server.ssrLoadModule("/src/core/planner.ts");
  const { applyPlanningOverrides } = await server.ssrLoadModule("/src/core/planningOverrides.ts");
  const { defaultPreferences, emptyCharacter } = await server.ssrLoadModule("/src/core/guide.ts");
  const { eligibleItemLocations, combatNpcLevel, questStarterObjective } = await server.ssrLoadModule("/src/core/combat.ts");
  const { encodeGuide, decodeGuide } = await server.ssrLoadModule("/src/core/addon.ts");
  const data = await loadDataset();
  const cases = catalogCases(data, hasRace, hasClass, applyPlanningOverrides, ids);
  const keys = new Set(), itemObjectives = new Set(), starters = new Set(), withNpc = new Set(), replayed = new Set();
  const outcomes = {}, reviews = new Map(), objectReviews = new Map(), violations = [], ledger = new Map();
  const samePoint = (a, b) => a.zone === b.zone && a.x === b.x && a.y === b.y;
  const summary = { routes: 0, changedSource: 0, routesByFaction: {}, outcomes };
  function farm(point, item) {
    const npc = data.npcs[point.sourceId];
    const waypoint = npc?.locations.find(p => samePoint(p, point));
    const rare = npc?.rank >= 2 && npc.rank <= 4;
    const pocket = point.source === "pickpocket";
    const shared = waypoint?.sharedCamp;
    return { point, name: npc?.name, rare, shared, slots: rare ? 1 : waypoint?.lootSpawns, timer: pocket ? 600 : npc?.respawnSeconds,
      yield: point.chance || undefined, single: pocket || (!point.skinningSkill && (unitDrops[item]?.includes(point.sourceId) ?? false)) };
  }
  function scarce(f, farms, amount) {
    if (f.shared && f.point.source === "npc") return true;
    if (amount <= (f.yield ?? 0)) return false;
    if (f.rare || !f.slots || f.slots === 1) return true;
    // Two different NPCs can supply the same item in the same zone. Probe the
    // weaker initial wave even if the mean quantity appears to fit in it.
    if (f.yield > 0 && f.yield < 1 && farms.some(other => other.point.zone === f.point.zone &&
      other.point.sourceId !== f.point.sourceId && other.slots * other.yield > f.slots * f.yield)) return true;
    const canExhaust = amount > f.slots * (f.yield ?? 0.35) || (f.yield > 0 && f.yield < 1);
    return canExhaust && farms.some(other =>
      other.point.sourceId === f.point.sourceId && other.point.zone === f.point.zone && other.slots >= f.slots * 2);
  }

  // Give the selected mob its first wave instantly and ignore travel to it. Charge the
  // alternative for a terrain walk, every fight plus time to find the next mob, and a
  // full respawn after each wave. Only flag improvements with a measured yield and
  // enough population/timer evidence on both sides, at an actual route decision.
  function castForSkinner(profile) {
    const cap = profile.professions.find(p => p.id === 393)?.max;
    return cap === 75 ? 2 : cap === 150 ? 2.5 : 3;
  }
  function fasterCamp(origin, selected, farms, amount, level, questLevel, skinSeconds) {
    const waitLowerBound = waitBand(amount, selected.yield, selected.slots, selected.single).lower * selected.timer / 60;
    let better = null;
    for (const alt of farms) {
      if (alt.point.zone !== origin.zone || !alt.slots || !alt.yield || alt.rare || alt.shared || samePoint(alt.point, selected.point)) continue;
      const attempts = Math.ceil(amount / alt.yield), waves = waitBand(amount, alt.yield, alt.slots, alt.single).upper;
      if (!Number.isFinite(waves) || (waves && !alt.timer)) continue;
      const fight = alt.point.source === "pickpocket" ? 21 : 8 + Math.max(0, combatNpcLevel(data, alt.point.sourceId, questLevel) - level);
      const work = attempts * (fight + (alt.point.skinningSkill ? skinSeconds : 0) + 12) / 60 + waves * (alt.timer ?? 0) / 60;
      if (work >= (better?.minutes ?? waitLowerBound)) continue;
      const distance = data.terrain?.distance(origin, alt.point);
      if (!Number.isFinite(distance)) continue;
      const minutes = distance / 420 + 0.3 + work;
      if (minutes < (better?.minutes ?? waitLowerBound)) better = { npc: alt.point.sourceId, minutes, waitLowerBound };
    }
    return better;
  }

  async function replay(scenario, objective, starter, level, group, farms, origin) {
    const { catalog, quest, profile, race, cls, side, goals } = scenario;
    const count = outcome => {
      outcomes[outcome] = (outcomes[outcome] ?? 0) + 1;
      const row = ledger.get(quest.id).outcomes;
      row[outcome] = (row[outcome] ?? 0) + 1;
    };
    // Carry this quest with only this item outstanding. Item-started quests must
    // still be picked up. Keep faction access, actual terrain, fees and professions.
    const bags = {};
    for (const o of quest.objectives) {
      if (o.type === "item" && o.target !== objective.target) bags[o.target] = (bags[o.target] ?? 0) + o.amount;
      if (o.requiredTool) bags[o.requiredTool] = Math.max(1, bags[o.requiredTool] ?? 0);
      if (o.actionItems?.length) bags[o.actionItems[0]] = Math.max(1, bags[o.actionItems[0]] ?? 0);
    }
    delete bags[objective.target];
    const log = [...profile.questLog];
    if (!starter && !quest.instantTurnIn) log.push({ title: quest.name, questId: quest.id, readyForTurnIn: false,
      objectives: quest.objectives.map(o => ({ text: o.name ?? o.text ?? "", done: o.i !== objective.i })) });
    const { zone, x, y } = origin.point;
    const character = { ...emptyCharacter(race, cls, level), ...profile, source: "addon", zone, x, y, questLog: log, bagItems: bags };
    const prefs = { ...defaultPreferences(Math.min(60, level + 1)), allowGroupQuests: group,
      professions: profile.professions.map(p => p.id), reputationGoals: goals,
      dungeons: catalog.dungeons.filter(d => d.quests.length).map(d => d.id) };
    const guide = await planRoute(catalog, { character, preferences: prefs }, { background: true });
    const steps = decodeGuide(encodeGuide(guide)).steps;
    const index = steps.findIndex(s => starter ? s.kind === "accept" && s.questId === quest.id :
      s.objectiveRefs?.some(r => r.questId === quest.id && r.index === objective.i) && ["collect","kill","use"].includes(s.kind));
    const action = steps[index];
    summary.routes++;
    summary.routesByFaction[side] = (summary.routesByFaction[side] ?? 0) + 1;
    if (!action) { count("no separate outdoor step emitted"); return; }
    const selected = farms.find(f => samePoint(f.point, action) && (starter
      ? action.npcId === f.point.sourceId : f.point.source === "pickpocket" ? action.detail?.includes("Pick Pocket on " + f.name) :
        action.detail?.includes("Loot from " + f.name) || action.detail?.includes("Skin " + f.name)));
    if (!selected) {
      const object = catalog.items[objective.target]?.sources.find(s => {
        if (s.type !== "object" || !s.locations?.some(p => samePoint(p, action))) return false;
        const name = catalog.objects[s.id]?.name;
        return name && (action.detail?.includes("Gather from " + name) || action.detail?.includes("Possible loot from " + name));
      });
      if (object && !object.chance) {
        const evidence = { quest: quest.id, item: objective.target, role: starter ? "pickup" : "objective", object: object.id };
        objectReviews.set(JSON.stringify(evidence), evidence);
        if (object.randomLoot && !object.documentedLoot && !object.observedLoot) {
          count("unverified incidental object promoted to direct pickup");
          violations.push({ ...evidence, level, group });
          return;
        }
      }
      count(object ? "gather from an object" : "other procurement or combined action");
      return;
    }
    if (origin.point.sourceId !== selected.point.sourceId || !samePoint(origin.point, action)) summary.changedSource++;
    // Fixed-species population bounds do not apply when the GUID rerolls
    // its occupant. Test an optimistic physical-capacity bound separately.
    if (selected.shared && selected.yield) {
      if (selected.point.source === "pickpocket" || steps.slice(0, index).some(s => s.questId != null)) {
        count("reference shared camp with pocket refill or intervening work"); return;
      }
      const camp = selected.shared;
      const possible = new Set([selected.point.sourceId, ...(selected.point.sharedLootNpcs ?? [])]);
      const mean = camp.entries.reduce((sum, id) => possible.has(id) ?
        sum + Math.max(selected.yield, ...farms.filter(f => f.point.sourceId === id &&
          f.point.zone === selected.point.zone).map(f => f.yield ?? 0)) : sum, 0) / camp.entries.length;
      const wait = Math.max(0, objective.amount / mean / camp.slots - 1) * camp.seconds / 60;
      if (guide.steps[index].time + 0.51 < wait) {
        count("shared camp elapsed below physical supply bound");
        violations.push({ quest: quest.id, item: objective.target, source: selected.point.sourceId, wait, elapsed: guide.steps[index].time });
      } else count("reference shared spawn camp");
      return;
    }
    if (!scarce(selected, farms, objective.amount)) { count("populated camp or single kill"); return; }
    const evidence = { quest: quest.id, item: objective.target, role: starter ? "pickup" : "objective",
      side, source: selected.point.sourceId, zone: selected.point.zone, x: selected.point.x, y: selected.point.y,
      population: selected.slots ?? null, respawn: selected.timer ?? null, yield: selected.yield ?? null };
    if (!selected.slots || !selected.timer || !selected.yield) {
      count("sparse source with incomplete evidence");
      reviews.set(JSON.stringify(evidence), evidence);
      return;
    }
    if (steps.slice(0, index).some(s => s.questId != null)) {
      count("sparse source after intervening quest work"); return;
    }
    // This timestamp also includes travel, so completing even sooner than the
    // minimum respawn budget would reveal an omitted wait in the emitted route.
    const wait = waitBand(objective.amount, selected.yield, selected.slots, selected.single).lower * selected.timer / 60;
    const skinSeconds = castForSkinner(profile);
    const skinWork = selected.point.skinningSkill ? Math.max(1, objective.amount / selected.yield) *
      (8 + Math.max(0, combatNpcLevel(data, selected.point.sourceId, quest.level) - level) + skinSeconds) / 60 : 0;
    if (guide.steps[index].time + 0.51 < Math.max(wait, skinWork)) {
      count("recorded wait missing from step time");
      violations.push({ ...evidence, level, group, wait, skinWork, elapsed: guide.steps[index].time });
      return;
    }
    const better = fasterCamp(origin.point, selected, farms, objective.amount, level, quest.level, skinSeconds);
    if (better) {
      count("measured faster camp overlooked");
      violations.push({ ...evidence, level, group, start: origin.point.sourceId, better });
    } else count("sparse source without a demonstrably faster measured camp");
  }

  for (const base of cases) {
    if (base.probe !== "fresh") continue;
    const { catalog, quest, start } = base;
    keys.add(quest.id);
    if (!ledger.has(quest.id)) ledger.set(quest.id, { quest: quest.id, name: quest.name, outcomes: {} });
    const pickup = questStarterObjective(quest);
    if (pickup) starters.add(quest.id);
    const objectives = quest.objectives.filter(o => o.type === "item");
    for (const o of objectives) itemObjectives.add(quest.id + "/" + o.i);
    if (pickup) objectives.push(pickup);
    for (const objective of objectives) {
      if (objective.itemAction || objective.target == null) continue;
      const starter = objective === pickup;
      const key = quest.id + "/" + (starter ? "pickup" : objective.i);
      const sources = catalog.items[objective.target]?.sources ?? [];
      const skins = specialists && sources.some(s => s.skinningSkill) && !base.profile.professions.some(p => p.id === 393);
      const needsRogue = specialists && base.cls !== 4 && sources.some(s => s.type === "pickpocket") && hasClass(quest, 4);
      const rogue = needsRogue && data.meta.races.find(r => r.faction === base.side && r.classes.includes(4) && hasRace(quest, r.id));
      if (specialists && !skins && !rogue) continue;
      // Quest-level and late-level solo characters face different eligible sources.
      // The second run also covers level-60 quests when their minimum requires it.
      for (const level of new Set([start, Math.max(quest.minLevel, Math.min(quest.maxLevel ?? 59, 59))])) {
        const skinner = skins && level >= 5;
        const profile = skinner ? { ...base.profile, professions: [...base.profile.professions,
          { id: 393, skill: Math.min(300, level * 5), max: Math.min(300, Math.ceil(level * 5 / 75) * 75), name: "Skinning" }] } : base.profile;
        const scenario = specialists ? { ...base, profile, race: rogue ? rogue.id : base.race, cls: rogue ? 4 : base.cls } : base;
        let solo;
        for (const group of [false, true]) {
          const options = eligibleItemLocations(catalog, objective, level, group ? "group" : "solo", quest.level, scenario.race, [], undefined,
            profile.reputations, profile.professions, { ...profile, class: scenario.cls });
          // A group changes the combat level threshold, never removes a permitted
          // outdoor source. Reuse the solo probe when it has identical alternatives.
          if (group && solo === options.length) continue;
          solo = options.length;
          const farms = options.filter(p => p.source === "npc" || p.source === "pickpocket").map(p => farm(p, objective.target));
          if (!farms.length) continue;
          withNpc.add(key);
          for (const origin of farms) {
            if (specialists && !(rogue && origin.point.source === "pickpocket") && !(skinner && origin.point.skinningSkill)) continue;
            if (!scarce(origin, farms, objective.amount)) continue;
            replayed.add(key);
            await replay(scenario, objective, starter, level, group, farms, origin);
          }
        }
      }
    }
  }
  Object.assign(summary, { quests: keys.size, itemObjectives: itemObjectives.size, questStarters: starters.size,
    eligibleOutdoorNpcObjectivesAndStarters: withNpc.size, replayedObjectivesAndStarters: replayed.size,
    replayedQuests: new Set([...replayed].map(key => key.split("/")[0])).size,
    replayedQuestStarters: [...replayed].filter(key => key.endsWith("/pickup")).length,
    incompleteEvidenceCombinations: reviews.size, unratedObjectPicks: objectReviews.size, violations: violations.length });
  assert.equal(keys.size, ids?.size ?? data.quests.length);
  if (arg("report")) await writeFile(arg("report"), JSON.stringify({ summary, violations,
    reviews: [...reviews.values()], unratedObjectPicks: [...objectReviews.values()], quests: [...ledger.values()] }, null, 2));
  if (arg("review-csv")) {
    const rows = [["quest_id", "quest", "role", "faction", "item_id", "item", "npc_id", "npc",
      "zone_id", "zone", "x", "y", "spawn_slots", "items_per_attempt", "reset_seconds"]];
    for (const r of [...reviews.values()].sort((a, b) => a.quest - b.quest || a.item - b.item ||
      a.side.localeCompare(b.side) || a.source - b.source || a.zone - b.zone || a.x - b.x || a.y - b.y)) {
      rows.push([r.quest, ledger.get(r.quest).name, r.role, r.side, r.item, data.items[r.item]?.name,
        r.source, data.npcs[r.source]?.name, r.zone, data.zoneById.get(r.zone)?.name, r.x, r.y,
        r.population, r.yield, r.respawn]);
    }
    const escape = value => {
      const cell = String(value ?? "");
      return /[",\r\n]/.test(cell) ? '"' + cell.replaceAll('"', '""') + '"' : cell;
    };
    await writeFile(arg("review-csv"), rows.map(row => row.map(escape).join(",")).join("\n") + "\n");
  }
  console.log(JSON.stringify({ ...summary, examples: violations.slice(0, 10) }, null, 2));
  if (violations.length) process.exitCode = 1;
} finally {
  globalThis.fetch = originalFetch;
  await server.close();
}
