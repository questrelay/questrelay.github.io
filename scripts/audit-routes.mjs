// Replay the emitted guide in player order, after batching, travel optimization
// and addon serialization. Run with npm run audit:routes.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { loadOfflinePlanner } from "./offline-planner.mjs";
import { catalogCases } from "./catalog-route-cases.mjs";
import starterLevels from "../src/core/questStarterLevels.json" with { type: "json" };

const server = await loadOfflinePlanner();
const originalFetch = globalThis.fetch;
try {
  globalThis.fetch = async url => new Response(await readFile(new URL("../public/data/forever/" + String(url).split("/").at(-1), import.meta.url)));
  const { loadDataset, hasClass, hasRace, defaultDungeons } = await server.ssrLoadModule("/src/core/data.ts");
  const { planRoute, inspectQuestCandidate } = await server.ssrLoadModule("/src/core/planner.ts");
  const { carriedQuestId, completedQuestHistory } = await server.ssrLoadModule("/src/core/questInventory.ts");
  const { vendorPurchaseCopper, vendorPurchaseStanding } = await server.ssrLoadModule("/src/core/combat.ts");
  const { startingReputation } = await server.ssrLoadModule("/src/core/reputationSources.ts");
  const { APPRENTICE_RIDING, openingSpells, ridingReward } = await server.ssrLoadModule("/src/core/riding.ts");
  const { defaultPreferences, emptyCharacter, formatMoney } = await server.ssrLoadModule("/src/core/guide.ts");
  const { applyPlanningOverrides } = await server.ssrLoadModule("/src/core/planningOverrides.ts");
  const { PlannerQuestIndex } = await server.ssrLoadModule("/src/core/plannerIndex.ts");
  const { decodeGuide, encodeGuide } = await server.ssrLoadModule("/src/core/addon.ts");
  const data = await loadDataset();
  const reportPath = process.argv.find(arg => arg.startsWith("--report="))?.slice("--report=".length);
  const csvPath = process.argv.find(arg => arg.startsWith("--csv="))?.slice("--csv=".length);
  const idList = process.argv.find(arg => arg.startsWith("--ids="))?.slice("--ids=".length);
  const onlyIds = idList ? new Set(idList.split(",").map(Number)) : undefined;
  let profiles = 0, steps = 0;
  const issues = [];
  const covered = new Set();
  const pendingPickups = new Map();
  const cases = data.meta.races.flatMap(race => race.classes.map(cls => ({ race: race.id, cls })));
  // --all-levels exercises every sampled level window for every playable combination.
  const starts = [1, 12, 24, 35, 46, 55];
  const broad = process.argv.includes("--all-levels");
  const scenarios = cases.flatMap((c, i) => (broad ? starts : [starts[i % starts.length]]).map(start => ({
    ...c, start, target: start + 3, dungeons: (i + (broad ? starts.indexOf(start) : 0)) % 2 === 1,
  })));
  scenarios.push({ race: 1, cls: 2, start: 1, target: 60, dungeons: true, seed: 274 },
    { race: 6, cls: 1, start: 1, target: 60, dungeons: true, seed: 14 });
  if (broad) {
    const unknown = Array.from({ length: 39 }, (_, i) => ({ title: "Unidentified quest " + (i + 1) }));
    scenarios.push(
      { race: 1, cls: 2, start: 40, target: 43, dungeons: true, profile: { zone: 3, moneyCopper: 50000,
        questLog: [...unknown, { questId: 2398, title: "The Lost Dwarves", readyForTurnIn: true }] } },
      { race: 6, cls: 1, start: 46, target: 49, dungeons: true, goals: [{ factionId: 369, target: "friendly" }],
        profile: { zone: 33, hearth: "Booty Bay", hearthCooldownSeconds: 1800, bagItems: { 6948: 1, 4306: 6 },
          questLog: [{ questId: 4449, title: "Caught!", objectives: [
            { text: "Silk Cloth: 6/15", done: false }, { text: "Dark Iron Geologist slain: 8/8", done: true }] }] } },
    );
  }
  const singleQuest = process.argv.includes("--catalog");
  let trials = 0, handIns = 0;
  const outcomes = new Map();
  const source = singleQuest ? catalogCases(data, hasRace, hasClass, applyPlanningOverrides, onlyIds) : scenarios;
  for (const { race, cls, start, target, dungeons, seed, profile, goals, quest, catalog = data, probe, side, excludedZone, excludedZones } of source) {
    const character = { ...emptyCharacter(race, cls, start), ...profile };
    character.professions = profile?.professions ?? [{ id: 185, name: "Cooking", skill: 25, max: 75 }];
    const prefs = defaultPreferences(target);
    prefs.professions = character.professions.map(p => p.id);
    if (goals) prefs.reputationGoals = goals;
    if (dungeons) prefs.dungeons = defaultDungeons(data, character);
    if (quest) {
      prefs.dungeons = prefs.mandatoryDungeons = catalog.dungeons.filter(d => !d.wingIds && d.quests.length).map(d => d.id);
      prefs.allowGroupQuests = true;
      // The isolated catalog probes every optional source. Mixed routes exercise the default.
      prefs.includeRareQuests = true;
    }
    if (excludedZones) prefs.excludedZones = excludedZones;
    else if (probe === "excluded" || excludedZone) prefs.excludedZones = [excludedZone ??
      applyPlanningOverrides(catalog, character).questById.get(quest.id).zone];
    const world = applyPlanningOverrides(catalog, character, prefs.excludedZones, prefs.includeRareQuests);
    const request = { character, preferences: prefs };
    const index = new PlannerQuestIndex(world, request);
    const row = quest && (outcomes.get(quest.id) ?? { id: quest.id, name: quest.name, probes: {}, diagnostic: {} });
    if (quest) outcomes.set(quest.id, row);
    const trace = { actions: [], branches: [], checkpoints: [], stride: 1000 };
    let finishedLeveling;
    const positive = ["fresh", "stocked", "encounter", "carried", "ready"].includes(probe);
    const generatedAt = Date.now();
    let guide;
    try {
      guide = await planRoute(catalog, request, { background: true, variation: seed ? { seed } : undefined,
        ...(positive && { trace, onLevelingComplete: state => { finishedLeveling = state; } }) });
    } catch (error) {
      if (!quest) throw error;
      (row.probes[probe] ??= {})[side] = "generation error";
      trials++;
      issues.push({ quest: quest.id, race, probe, reason: String(error) });
      continue;
    }
    const exported = decodeGuide(encodeGuide(guide)).steps;
    if (quest) {
      trials++;
      const relevant = guide.steps.filter(s => s.questId === quest.id || s.questRewards?.some(r => r.id === quest.id) ||
        s.objectiveRefs?.some(ref => ref.questId === quest.id));
      const delivered = relevant.some(s => s.questId === quest.id && (s.kind === "turnin" || s.kind === "reputation"));
      if (delivered) handIns++;
      (row.probes[probe] ??= {})[side] = delivered ? "hand-in" : relevant.length ? "steps only" : "withheld";
      if (positive && !delivered && !Object.values(row.probes).some(p => p[side] === "hand-in")) {
        const state = trace.checkpoints[0]?.state ?? finishedLeveling;
        if (state) (row.diagnostic[side] ??= {})[probe] = inspectQuestCandidate(state, quest.id);
      }
      // Multi-city trainers share a quest ID. Blocking one city can relocate
      // the whole offer; every actual action is also checked against the excluded zones below.
      const excludedQuest = probe === "excluded" && prefs.excludedZones.includes(world.questById.get(quest.id).zone);
      if ((excludedQuest || ["excluded all offers", "failed", "completed", "wrong race", "wrong class"].includes(probe)) && relevant.length) {
        issues.push({ quest: quest.id, race, probe, reason: "quest scheduled despite explicit block" });
      }
      if (probe === "lost parcel" && delivered) issues.push({ quest: quest.id, race, probe, reason: "delivered a missing courier item" });
      if ((probe === "missing timer" || probe === "expired timer") && delivered)
        issues.push({ quest: quest.id, race, probe, reason: "delivered without a usable countdown" });
    } else {
      assert.ok(guide.steps.length > 0, `Empty guide for race ${race}, class ${cls}, level ${start}`);
      if (target === 60) assert.equal(guide.summary.reachedLevel, 60);
    }
    assert.equal(exported.length, guide.steps.length);
    const completed = completedQuestHistory(world, character), held = new Map(), deadlines = new Map();
    for (const entry of character.questLog) {
      const id = carriedQuestId(world, entry, character);
      if (id && !entry.failed) {
        held.set(id, 0);
        if (entry.timeLeftSeconds != null && character.updatedAt) {
          const age = Math.max(0, (generatedAt - Date.parse(character.updatedAt)) / 1000);
          deadlines.set(id, Math.max(0, entry.timeLeftSeconds - age) / 60);
        }
      }
    }
    const openingLog = new Set(held.keys());
    const unknownSlots = character.questLog.length - held.size;
    const spells = openingSpells(world, character, completed);
    // The isolated catalog has no mob reputation sources. Its ordinary payouts
    // can be replayed exactly; a compressed batch can contain several hand-ins.
    const standing = quest ? startingReputation(world, character) : undefined;
    const uncertainAwards = new Set();
    let copper = character.moneyCopper ?? 0;
    let favor = character.merchantsFavor ?? 0;
    const ids = new Set();
    for (const [i, card] of guide.steps.entries()) {
      if (card.ridingFee != null) {
        copper -= card.ridingFee;
        spells.add(APPRENTICE_RIDING);
      }
      const q = world.questById.get(card.questId);
      const report = reason => issues.push({ race, class: cls, start, target, probe, trialQuest: quest?.id, step: i + 1, quest: q?.id, reason });
      if (ids.has(card.id)) report("duplicate step ID");
      ids.add(card.id);
      const addonStep = exported[i];
      if (card.kind === "fly" && card.fareCopper != null && !addonStep.detail?.includes(
        card.fareCopper === 0 ? "Free flight" : `${card.observedFare ? "Quoted fare" : "Base fare"} ${formatMoney(card.fareCopper)}`)) report("addon export lost the flight fare");
      if (card.vendorCopper != null) {
        const purchase = card.shoppingItem;
        const item = purchase && world.items[purchase.id];
        const faction = world.npcs[card.npcId]?.reputationFaction;
        if (!purchase?.quantity || vendorPurchaseCopper(item, purchase.quantity, card.npcId, card.vendorStanding) !== card.vendorCopper)
          report("vendor purchase does not match the merchant's recorded lot price");
        if (card.vendorStanding != null && (!item?.vendorStandingLots?.[card.npcId]?.[card.vendorStanding] ||
            !character.reputations?.some(r => r.id === faction)))
          report("discount lacks an observed merchant price or known character reputation");
        if (standing && !uncertainAwards.has(faction) && card.vendorStanding !== vendorPurchaseStanding(item, card.npcId, faction, character, standing))
          report("vendor price uses a different rank than the player has at this step");
        if (!addonStep.detail?.includes(`Budget ${formatMoney(card.vendorCopper)}`))
          report("addon export lost the vendor purchase amount");
      }
      if (character.moneyCopper != null) {
        copper -= (card.vendorCopper ?? 0) + (card.fareCeilingCopper ?? card.fareCopper ?? 0) + Number(card.auctionPurchase === true);
        if (copper < 0) report("bookings, purchases or training exceeded the purse at this step");
      } else if (card.vendorCopper != null) {
        copper = Math.max(0, copper - card.vendorCopper);
      }
      if (card.id !== addonStep.id || card.kind !== addonStep.kind || card.questId !== addonStep.questId) report("export changed the step identity");
      if (addonStep.zone !== card.zone || addonStep.npcId !== (card.npcId || undefined) ||
          addonStep.sourceItem !== (card.sourceItem || undefined)) report("addon export changed the map, NPC or quest item");
      for (const axis of ["x", "y"]) {
        const value = card[axis];
        const expected = Number.isFinite(value) && value >= 0 && value <= 100 ? value : undefined;
        if (addonStep[axis] !== expected) report(`addon export changed the waypoint's ${axis} coordinate`);
      }
      if (card.kind === "transport" && card.arrival) {
        const landing = addonStep.arrival;
        const mapID = world.zoneById.get(card.arrival.zone)?.map?.id;
        if (mapID && (!landing || landing.mapID !== mapID || landing.zone !== card.arrival.zone ||
          landing.x !== card.arrival.x || landing.y !== card.arrival.y)) report("addon export lost or changed the destination dock");
      }
      const expectedRefs = card.objectiveRefs ?? (card.questId && card.objectiveIndex && !card.group
        ? [{ questId: card.questId, index: card.objectiveIndex }] : []);
      const keys = refs => refs.map(r => [r.questId, r.index, r.name ?? ""]);
      if (JSON.stringify(keys(expectedRefs)) !== JSON.stringify(keys(addonStep.objectiveRefs ?? [])))
        report("addon export changed tracked quest objectives");
      if (card.questRewards?.length && JSON.stringify(card.questRewards.map(r => r.id)) !==
        JSON.stringify((addonStep.questRewards ?? []).map(r => r.id))) report("addon export changed the dungeon quest list");
      if (card.minCombatLevel > card.level) report("combat scheduled below its minimum level");
      if (card.kind === "accept" && card.sourceItem) {
        const item = world.items[card.sourceItem];
        const offer = item?.vendorRequirements;
        if (offer && item.sources.some(s => s.type === "vendor" && s.id === card.npcId)) {
          if (standing && !uncertainAwards.has(offer.faction) && (standing.get(offer.faction) ?? 0) < offer.points)
            report("bought a quest starter below the vendor's required standing");
          favor -= offer.merchantsFavor ?? 0;
          if (favor < 0) report("bought a quest starter without enough Merchant's Favor");
        }
        const starter = starterLevels[card.sourceItem];
        const required = starter?.[1] ?? world.items[card.sourceItem]?.requiredLevel ?? 0;
        if (card.level < required) report("used a quest-starting item below its required level");
        if (starter && starter[0] !== card.questId) report("used an item that starts another quest");
        const restrictions = starter?.[2];
        if (restrictions?.races && !restrictions.races.includes(race)) report("race cannot use this quest starter");
        if (restrictions?.classes && !(restrictions.classes & (1 << (cls - 1)))) report("class cannot use this quest starter");
        if (restrictions?.skill) {
          const [skill, rank] = restrictions.skill;
          if (!character.professions.some(p => p.id === skill && p.skill >= rank)) report("insufficient profession rank for quest starter");
        }
        if (standing && restrictions?.standing) {
          const [faction, minimum] = restrictions.standing;
          if (!uncertainAwards.has(faction) && (standing.get(faction) ?? -Infinity) < minimum) report("insufficient standing for quest starter");
        }
      }
      if (!Number.isFinite(card.time) || card.time + 1e-6 < (guide.steps[i - 1]?.time ?? 0)) report("invalid elapsed time");
      for (const reward of card.questRewards ?? []) {
        const quest = world.questById.get(reward.id);
        if (!held.has(reward.id) && !quest?.instantTurnIn) report("dungeon credit before pickup of " + reward.id);
      }
      for (const ref of addonStep.objectiveRefs ?? []) {
        if (!world.questById.has(ref.questId)) report("unknown quest on exported objective " + ref.questId);
        if (!held.has(ref.questId) && !world.questById.get(ref.questId)?.instantTurnIn &&
            !(card.kind === "collect" && card.shoppingItem && ref.questId === card.questId)) report("objective before pickup of " + ref.questId);
      }
      if ((q || card.questRewards?.length) && ["accept", "turnin", "reputation", "kill", "use", "talk", "explore", "collect", "dungeon"].includes(card.kind) &&
        prefs.excludedZones.includes(card.zone)) report("quest action in excluded zone " + card.zone);
      if (!q) continue;
      covered.add(q.id);
      const record = world.repeatables.find(r => r.id === q.id);
      const inline = card.kind === "reputation" && !!record;
      if (q.liveTurnIn && (card.kind === "accept" || card.kind === "turnin" || inline)) report("unverified live hand-in contact");
      if (standing && (card.kind === "accept" || card.kind === "turnin" || inline)) {
        for (const [gate, upper] of [[q.minRepGate, false], [q.maxRepGate, true],
          ...((q.repObjectives ?? []).map(g => [g, false])), [record?.minRepGate, false], [record?.maxRepGate, true]]) {
          if (!gate || uncertainAwards.has(gate[0])) continue;
          const value = standing.get(gate[0]);
          if (value == null || gate[1] == null || (upper ? value >= gate[1] : value < gate[1])) report("outside standing gate for faction " + gate[0]);
        }
      }
      if (card.kind === "accept" || ((inline || (q.instantTurnIn && card.kind === "turnin")) && !held.has(q.id))) {
        if (!hasRace(q, race) || !hasClass(q, cls)) report("ineligible race or class");
        if (card.level < q.minLevel || (q.maxLevel != null && card.level > q.maxLevel)) report("ineligible pickup level");
        if (q.requiredSkill && !character.professions.some(p => p.id === q.requiredSkill && p.skill >= (q.requiredSkillValue || 1))) report("insufficient profession skill");
        if (q.requiredSpell && (q.requiredSpell > 0 ? !spells.has(q.requiredSpell) : spells.has(-q.requiredSpell))) report("spell gate not satisfied");
        if (q.unavailableSpells?.some(id => spells.has(id) || !character.checkedSpells?.includes(id))) report("unverified or incompatible specialization");
        if (q.unavailableWhileActive && held.has(q.unavailableWhileActive)) report("offer blocked by another active quest");
        if (!q.preAll.every(id => completed.has(id)) || (q.preAny.length &&
          q.preAny.filter(id => completed.has(id)).length < (q.preCount ?? 1))) report("missing prerequisite turn-in");
        if ((q.activeParent && !held.has(q.activeParent)) || (q.pickupWhileActive && !held.has(q.pickupWhileActive))) report("parent missing from log");
        if (q.availableAfterStarting && !held.has(q.availableAfterStarting) && !completed.has(q.availableAfterStarting)) report("parent never started");
        if (q.unavailableAfter && completed.has(q.unavailableAfter)) report("offer already closed");
        for (const other of index.heldConflicts.get(q.id) ?? []) {
          if (held.has(other)) report("incompatible active quest " + other);
        }
        for (const other of index.exclusiveWith.get(q.id) ?? []) {
          if (completed.has(other)) report("closed by previous quest " + other);
        }
      }
      if (card.kind === "accept") {
        if (held.has(q.id)) report("duplicate acceptance");
        if (q.timeLimit && [...deadlines.values()].some(end => end > card.time)) report("overlapping timed quests");
        held.set(q.id, card.time);
        if (q.timeLimit) deadlines.set(q.id, card.time + q.timeLimit / 60);
        if (held.size + unknownSlots > 40) report("quest log exceeds 40");
      }
      if (card.kind === "turnin" || inline) {
        const count = inline ? card.deliveryCount ?? 1 : 1;
        if (!Number.isSafeInteger(count) || count < 1) report("invalid delivery count");
        if (card.handInCopper !== q.rewardMoney) report("saved hand-in amount differs from the catalog payout");
        copper += (q.rewardMoney ?? 0) * count;
        if (copper < 0) report("quest hand-in fees exceed available quest income and starting money");
        if (!inline && !q.instantTurnIn && !held.has(q.id)) report("hand-in before acceptance");
        if (card.time > (deadlines.get(q.id) ?? Infinity) + 1e-6) report("timed quest expired");
        held.delete(q.id);
        deadlines.delete(q.id);
        if (q.rewardSpell) spells.add(q.rewardSpell);
        const riding = ridingReward(q);
        if (riding) spells.add(riding).add(APPRENTICE_RIDING);
        for (const r of record?.rewards ?? q.reputationRewards) {
          if (inline) uncertainAwards.add(r.faction);
          else if (standing && (!r.races || hasRace({ races: r.races }, race)) &&
            (r.standingBelow == null || (standing.get(r.faction) ?? Infinity) < r.standingBelow)) {
            const payout = r.diplomat && r.amount > 0 ? r.amount * (50 + (character.diplomatRank ?? 0)) / 50 : r.amount;
            standing.set(r.faction, Math.max(-42000, Math.min(42999, (standing.get(r.faction) ?? 0) + payout)));
          }
        }
        completed.add(q.id);
      }
    }
    // A short leveling window can legitimately end with a quest in progress.
    // Keep that visible separately from failures and from imported log entries.
    if (!singleQuest) for (const id of held.keys()) {
      if (!openingLog.has(id)) pendingPickups.set(id, (pendingPickups.get(id) ?? 0) + 1);
    }
    profiles++;
    steps += guide.steps.length;
  }
  if (singleQuest) assert.equal(outcomes.size, onlyIds?.size ?? data.quests.length, "Every catalog ID needs a recorded outcome");
  const assessments = new Map();
  const ledger = [];
  const emittedHandIns = new Set();
  const probeNames = [...new Set([...outcomes.values()].flatMap(row => Object.keys(row.probes)))];
  for (const row of outcomes.values()) {
    for (const side of Object.keys(row.probes.fresh)) {
      const tests = Object.fromEntries(probeNames.map(p => [p, row.probes[p]?.[side] ?? ""]));
      const positive = ["fresh", "stocked", "encounter", "carried", "ready"].find(p => tests[p] === "hand-in");
      if (positive) emittedHandIns.add(row.id);
      const label = { fresh: "Planned from pickup", stocked: "Planned with materials", carried: "Planned from active quest",
        encounter: "Planned with parent or dungeon", ready: "Already-ready hand-in only" }[positive] ?? "No hand-in produced";
      const facts = row.diagnostic[side] ?? {};
      const notes = [...new Set([...(facts.fresh ?? []), ...(!positive ? Object.values(facts).flat() : [])])];
      if (!positive && !notes.length) issues.push({ quest: row.id, side, reason: "Withheld quest has no reviewed candidate outcome" });
      assessments.set(label, (assessments.get(label) ?? 0) + 1);
      ledger.push([row.id, row.name, side, label, notes.join(" | "), ...probeNames.map(probe => tests[probe])]);
    }
  }
  if (csvPath) {
    const quote = value => '"' + String(value).replaceAll('"', '""') + '"';
    const header = ["quest_id", "quest_name", "side", "assessment", "candidate_checks", ...probeNames];
    await writeFile(csvPath, [header, ...ledger].map(row => row.map(quote).join(",")).join("\n") + "\n", "utf8");
  }
  if (reportPath) await writeFile(reportPath, JSON.stringify({ outcomes: [...outcomes.values()], issues }), "utf8");
  console.log(JSON.stringify({ profiles, steps, distinctQuests: covered.size,
    ...(!singleQuest && { pendingPickups: Object.fromEntries(pendingPickups) }),
    ...(singleQuest && { catalogQuests: data.quests.length, examined: outcomes.size, trials, handIns, questSides: ledger.length,
      questsWithHandIn: emittedHandIns.size, questsWithoutHandIn: outcomes.size - emittedHandIns.size,
      assessments: Object.fromEntries(assessments) }),
    violations: issues.length, examples: issues.slice(0, 25) }, null, 2));
  if (issues.length) process.exitCode = 1;
} finally {
  globalThis.fetch = originalFetch;
  await server.close();
}
