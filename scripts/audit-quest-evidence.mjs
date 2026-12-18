// Classify the acquisition evidence available to each eligible faction at
// every contact and objective in the shipped catalog. Does not assume bags,
// gold, a particular standing, or that the player selected a dungeon.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { loadOfflinePlanner } from "./offline-planner.mjs";
import { catalogSides } from "./catalog-route-cases.mjs";

const server = await loadOfflinePlanner();
const originalFetch = globalThis.fetch;
try {
  globalThis.fetch = async url => new Response(await readFile(new URL("../public/data/forever/" + String(url).split("/").at(-1), import.meta.url)));
  const { loadDataset, hasRace, hasClass, raceInfo, raceMaskIncludes } = await server.ssrLoadModule("/src/core/data.ts");
  const { emptyCharacter } = await server.ssrLoadModule("/src/core/guide.ts");
  const { applyPlanningOverrides } = await server.ssrLoadModule("/src/core/planningOverrides.ts");
  const { canShopForQuestItem, ENGINEERING_SUMMONS } = await server.ssrLoadModule("/src/core/foreverData.ts");
  const { canDoUnmappedInstanceObjective, hasLootEvidence } = await server.ssrLoadModule("/src/core/combat.ts");
  const catalog = await loadDataset();
  const rows = [], evidenceCounts = new Map(), covered = new Set();
  const mapped = p => p && p.zone > 0 && [p.x, p.y].every(v => typeof v === "number" && v >= 0 && v <= 100);
  const targets = new Map();
  for (const q of catalog.quests) {
    for (const item of q.rewardItems.filter(i => !i.choice)) {
      if (!targets.has(item.id)) targets.set(item.id, []);
      targets.get(item.id).push(q.id);
    }
  }
  function contact(q, role) {
    const r = q[role];
    if (role === "start" && mapped(q.starterEncounter?.location)) return "summon-with-item-" + q.starterEncounter.toolItem;
    if (role === "start" && r?.requiresAnyItem?.length && (mapped(r) || r.locations.some(mapped)))
      return "starter-in-bags-or-show-one-of-" + r.requiresAnyItem.join("+");
    if (mapped(r) || r?.locations.some(mapped)) return r?.type === "item" ? "mapped-starter" : "mapped";
    if (role === "start" && (q.sourceItem || r?.type === "item")) return "starter-in-bags-or-quest-already-held";
    if (r?.instruction) return "unmapped-contact-with-directions";
    return role === "start" ? "needs-held-quest-or-reviewed-starter" : "missing-hand-in";
  }
  function vendorConditions(item) {
    const offer = item?.vendorRequirements;
    if (!offer) return [];
    const tags = [`vendor-standing-${offer.faction}-${offer.points}`];
    if (offer.merchantsFavor) tags.push("vendor-merchants-favor-" + offer.merchantsFavor);
    return tags;
  }
  function objectiveEvidence(world, q, o, race) {
    if (o.manualAction) return ["manual-source-sequence", o.type === "item" ? "requires-stock-or-log-credit" : "requires-log-credit"];
    if (q.starterEncounter && o.type === "item" && o.target === q.sourceItem) return ["loot-after-summon-" + q.starterEncounter.npc];
    if (o.type === "reputation") return ["standing"];
    if (o.instanceArea != null) return ["documented-instance-" + o.instanceArea];
    if (o.bagContainer) return ["supplied-container-" + o.bagContainer];
    if (o.supplierQuest) return ["supplier-quest-" + o.supplierQuest];
    if (o.assemblyParts?.length) return ["assembly-" + o.assemblyParts.join("+")];
    if (o.summonQuest) return ["summon-quest-" + o.summonQuest];
    if (o.followNpc) return ["follow-escort"];
    const notes = new Set();
    if (o.type === "item") {
      if (q.itemOnAccept === o.target) notes.add("supplied-at-accept");
      const item = world.items[o.target];
      const locations = [...o.locations.filter(mapped)];
      const sources = o.itemAction ? [] : item?.sources ?? [];
      for (const s of sources) {
        const point = s.locations?.find(mapped);
        if (point) locations.push({ ...point, ...s, source: s.type, sourceId: s.id, catalogSource: true });
      }
      for (const p of locations) {
        if (p.source === "object" && !p.catalogSource && !o.itemAction && item?.objectLootScope) {
          const current = sources.find(s => s.type === "object" && s.id === p.sourceId);
          if (!current?.locations?.some(point => point.zone === p.zone &&
              (item.objectLootScope === "source" || (point.x === p.x && point.y === p.y)))) {
            notes.add("unused-object-placement");
            continue;
          }
        }
        if (p.source === "npc" && !o.itemAction) {
          const entry = sources.find(s => s.type === "npc" && s.id === p.sourceId);
          const npc = world.npcs[p.sourceId];
          const peace = npc?.forcedPeace ?? npc?.ambientPeace;
          if (ENGINEERING_SUMMONS.has(p.sourceId)) notes.add("unused-engineering-summon");
          else if (npc?.eventControlledRespawn || npc?.requiresSummon) notes.add("unused-event-or-summon");
          else if (!hasLootEvidence(p) && !hasLootEvidence(entry ?? {})) notes.add("unused-unconfirmed-npc");
          else if (peace && raceMaskIncludes(peace[1], race)) notes.add(peace[0] ? "npc-requires-hostile-standing" : "unused-friendly-npc");
          else if (p.skinningSkill || entry?.skinningSkill) notes.add("skinning-rank-" + (p.skinningSkill || entry.skinningSkill));
          else notes.add("confirmed-npc");
        } else if (p.randomLoot && !hasLootEvidence(p)) notes.add("unused-unconfirmed-chest");
        else if (p.source === "object" && world.objects[p.sourceId]?.requiresActivation)
          notes.add(o.itemAction ? "scripted-object" : "unused-triggered-object");
        else if (p.source === "object" && world.objects[p.sourceId]?.gathering) notes.add("gathering-skill");
        else if (p.source === "vendor") {
          if (q.jaedenarDisguise && o.disguisedVendor === p.sourceId && p.sourceId != null) {
            notes.add("vendor-while-disguised-" + p.sourceId);
          } else if (world.npcs[p.sourceId]?.friendly?.includes(raceInfo(world, race)?.faction[0])) {
            notes.add("vendor");
            for (const condition of vendorConditions(item)) notes.add(condition);
          } else notes.add("unused-inaccessible-vendor");
        }
        else if (p.source === "dialogue") notes.add(world.npcs[p.sourceId]?.friendly?.includes(raceInfo(world, race)?.faction[0]) ?
          "item-from-dialogue" : "unused-inaccessible-dialogue");
        else if (p.source === "object") notes.add("mapped-object");
        else if (p.source === "pickpocket") notes.add("rogue-pickpocket");
        else if (["fishing", "interact", "fight", "search"].includes(p.source) || o.itemAction) notes.add("mapped-action");
      }
      if (!o.itemAction && canShopForQuestItem(world, o.target, false)) notes.add("auction-if-accessible");
    } else if (o.locations.some(mapped)) notes.add("mapped-action");
    if (![...notes].some(n => !n.startsWith("unused"))) {
      const instances = world.dungeons.filter(d => !d.wingIds && d.quests.includes(q.id) &&
        canDoUnmappedInstanceObjective(world, d, o, 60, q.level, race));
      if (instances.length) notes.add("instance-entity-" + instances.map(d => d.id).join("+"));
      else if (o.type === "item" && targets.has(o.target)) notes.add("requires-stock-reward-" + targets.get(o.target).join("+"));
      else notes.add(o.type === "item" ? "requires-stock-or-log-credit" : "requires-log-credit");
    }
    return [...notes].sort();
  }
  function add(q, side, world, race) {
    const flags = [];
    for (const id of [q.sourceItem, ...(q.alternateStarterItems ?? [])]) {
      for (const condition of vendorConditions(world.items[id])) flags.push("starter-" + condition);
    }
    if (q.routeRestriction) flags.push("restricted");
    if (q.unresolvedRequirements?.length) flags.push("unresolved-requirement");
    if (q.liveOffer) flags.push("live-offer");
    if (q.liveTurnIn) flags.push("live-hand-in");
    if (q.offeredAtTurnIn) flags.push("temporary-offer-at-hand-in-" + q.offeredAtTurnIn);
    if (q.turnInHelpers?.length) flags.push("hand-in-helpers-" + q.turnInHelpers.join("+"));
    if (q.rewardMoney < 0) flags.push("turn-in-fee");
    if (q.requiredSkill) flags.push("profession");
    if (q.requiredSpell || q.unavailableSpells?.length) flags.push("spell-gate");
    if (q.requiredWrit) flags.push("carried-writ");
    if (q.requiredContactItem) flags.push("contact-disguise-" + q.requiredContactItem);
    if (q.jaedenarDisguise) flags.push("shadow-hold-disguise");
    if (q.dungeonVendorKit) flags.push("reusable-ritual-kit-vendor-" + q.dungeonVendorKit.vendor);
    if (q.requiredParcel) flags.push("supplied-courier-item-" + q.requiredParcel);
    if (q.minRepGate || q.maxRepGate || q.repObjectives?.length) flags.push("reputation-gate");
    if (q.timeLimit) flags.push("time-limit");
    if (q.preAll?.some(id => !world.questById.has(id)) || q.preAny?.some(id => !world.questById.has(id))) flags.push("prerequisite-outside-catalog");
    if (side === "none") flags.push("no-eligible-character");
    const lines = q.objectives.map(o => {
      const evidence = objectiveEvidence(world, q, o, race);
      if (o.unmappedLootNpcs?.length) evidence.push("confirmed-drop-without-waypoint-" + o.unmappedLootNpcs.join("+"));
      if (o.requiredTool) evidence.push("requires-tool-" + o.requiredTool);
      if (o.actionItems?.length) evidence.push("action-items-" + o.actionItems.join("+"));
      if (o.exchangeInput) evidence.push("exchange-input-" + o.exchangeInput.id);
      if (o.exchangeInput?.instanceArea) evidence.push("ingredient-instance-" + o.exchangeInput.instanceArea);
      if (o.farmTool) evidence.push((o.farmTool.equip ? "equip-to-loot-" : "carry-to-loot-") + o.farmTool.items.join("+"));
      if (o.requiredSkillValue) evidence.push("requires-skill-rank-" + o.requiredSkillValue);
      if (o.requiresNonGrey) evidence.push("requires-non-grey-target");
      if (o.groupRecommended) evidence.push("group-encounter");
      if (o.eventCombatLevel) evidence.push("event-combat-level-" + o.eventCombatLevel);
      for (const label of evidence) {
        const group = label.replace(/-\d[\d+]*$/, "");
        if (!evidenceCounts.has(group)) evidenceCounts.set(group, new Set());
        evidenceCounts.get(group).add(q.id);
      }
      return o.i + "/" + o.type + "/" + (o.target ?? "") + "=" + evidence.join("|");
    });
    rows.push([q.id, side, q.name, contact(q, "start"), contact(q, "end"), flags.join("|"), lines.join(";") || "no-structured-objectives"]);
    covered.add(q.id);
  }
  const representatives = catalogSides(catalog, hasRace, hasClass, applyPlanningOverrides);
  const worlds = new Map();
  for (const [id, sides] of representatives) {
    for (const { side, race, cls } of sides.values()) {
      const key = race + "/" + cls;
      if (!worlds.has(key)) worlds.set(key, applyPlanningOverrides(catalog, emptyCharacter(race, cls, 60)));
      const world = worlds.get(key);
      add(world.questById.get(id), side, world, race);
    }
  }
  for (const q of catalog.quests) if (!covered.has(q.id)) add(q, "none", catalog, 1);
  assert.equal(covered.size, catalog.quests.length);
  assert.equal(new Set(rows.map(([id, side]) => id + "/" + side)).size, rows.length);
  rows.sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1]));
  const output = process.argv.indexOf("--out");
  if (output >= 0) {
    const csv = v => '"' + String(v).replaceAll('"', '""') + '"';
    const header = ["quest_id", "faction", "name", "pickup", "hand_in", "flags", "objectives"];
    await writeFile(process.argv[output + 1], [header, ...rows].map(row => row.map(csv).join(",")).join("\n") + "\n");
  }
  console.log(JSON.stringify({ quests: covered.size, factionVariants: rows.length,
    objectiveEvidenceQuests: Object.fromEntries([...evidenceCounts].sort().map(([k, ids]) => [k, ids.size])) }, null, 2));
} finally {
  globalThis.fetch = originalFetch;
  await server.close();
}
