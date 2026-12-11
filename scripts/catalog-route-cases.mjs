import starterLevels from "../src/core/questStarterLevels.json" with { type: "json" };

// Controlled snapshots test one quest without competing leveling work. Keep the actual
// NPCs, terrain, vendors and dungeon assignments. Parent and supplier quests remain available.
function questScope(data, quest) {
  const relatives = new Map([[quest.id, quest]]);
  for (const q of relatives.values()) {
    const ids = [q.activeParent, q.pickupWhileActive, q.offeredAtTurnIn, q.replacesStarterFor, q.summonsLootFor, ...(q.pickupChoice ?? []), ...(q.turnInHelpers ?? [])];
    if (!q.xp && !q.objectives.length && !q.activeParent) {
      for (const child of data.children.get(q.id) ?? []) {
        const next = data.questById.get(child);
        if (next && (next.xp > 0 || next.summonsLootFor)) ids.push(child);
      }
    }
    for (const o of q.objectives) ids.push(o.supplierQuest, o.summonQuest);
    for (const id of ids) {
      const relative = data.questById.get(id);
      if (relative && !relatives.has(id)) relatives.set(id, relative);
    }
  }
  const dungeons = data.dungeons.map(d => ({ ...d, quests: d.quests.filter(id => relatives.has(id)) }));
  return { ...data, quests: [...relatives.values()], questById: relatives, dungeons,
    dungeonById: new Map(dungeons.map(d => [d.id, d])),
    repeatables: data.repeatables.filter(r => relatives.has(r.id)), mobReputation: [] };
}

// A shared offer can be usable by a particular class on the other faction, e.g. a disguised rogue.
export function catalogSides(data, hasRace, hasClass, applyOverrides, onlyIds) {
  const representatives = new Map();
  for (const race of data.meta.races) {
    for (const cls of race.classes) {
      const world = applyOverrides(data, { race: race.id, class: cls });
      for (const q of world.quests) {
        if (onlyIds && !onlyIds.has(q.id)) continue;
        if (!hasRace(q, race.id) || !hasClass(q, cls)) continue;
        if (!representatives.has(q.id)) representatives.set(q.id, new Map());
        const sides = representatives.get(q.id);
        if (!sides.has(race.faction)) sides.set(race.faction, { race: race.id, cls, side: race.faction });
      }
    }
  }
  return representatives;
}

function suggestedStandings(data, quest, record) {
  const standings = new Map();
  for (const contact of [quest.start, quest.end, ...quest.objectives.filter(o => o.type === "talk").map(o => ({ type: "npc", id: o.target }))]) {
    const faction = contact?.type === "npc" && data.npcs[contact.id]?.reputationFaction;
    if (faction) standings.set(faction, 0);
  }
  for (const gate of [quest.minRepGate, record?.minRepGate, ...(quest.repObjectives ?? [])]) {
    if (gate && gate[1] != null) standings.set(gate[0], Math.max(standings.get(gate[0]) ?? -42000, gate[1]));
  }
  const offer = data.items[quest.sourceItem]?.vendorRequirements;
  if (offer) standings.set(offer.faction, Math.max(standings.get(offer.faction) ?? -42000, offer.points));
  for (const gate of [quest.maxRepGate, record?.maxRepGate]) {
    if (gate?.[1] != null && !standings.has(gate[0])) standings.set(gate[0], Math.min(0, gate[1] - 1));
  }
  return [...standings].map(([id, value]) => ({ id, value, min: 0, max: 3000, standing: 4,
    name: data.factionById.get(id)?.name ?? String(id) }));
}

export function* catalogCases(data, hasRace, hasClass, applyOverrides, onlyIds) {
  const representatives = catalogSides(data, hasRace, hasClass, applyOverrides, onlyIds);
  for (const original of data.quests) {
    if (onlyIds && !onlyIds.has(original.id)) continue;
    const catalog = questScope(data, original);
    const sides = [...(representatives.get(original.id)?.values() ?? [])];
    if (!sides.length) throw new Error(`No playable race/class found for quest ${original.id}`);
    for (const {race, cls, side} of sides) {
      const quest = applyOverrides(catalog, { race, class: cls }).questById.get(original.id);
      const record = catalog.repeatables.find(r => r.id === quest.id);
      const start = Math.max(1, Math.min(60, quest.maxLevel ?? 60, Math.max(quest.level >= 60 ? 59 : quest.level, quest.minLevel, record?.minLevel ?? 0)));
      const parents = new Set([quest.activeParent, quest.pickupWhileActive, quest.offeredAtTurnIn].filter(Boolean));
      const parentLog = [...parents].map(id => ({ questId: id, title: data.questById.get(id)?.name ?? "" }));
      const done = new Set();
      function assumePredecessors(q, delivery) {
        const options = ids => [...new Set(ids)].filter(id => {
          const parent = data.questById.get(id);
          return parent && hasRace(parent, race) && hasClass(parent, cls) && !parents.has(id) &&
            !q.exclusive.includes(id) && !parent.exclusive.some(other => done.has(other));
        });
        for (const id of [...q.preAll, ...(delivery?.preAll ?? []), ...options(q.preAny).slice(0, q.preCount ?? 1),
          ...options(delivery?.preAny ?? []).slice(0, 1)]) done.add(id);
        if (q.availableAfterStarting && !parents.has(q.availableAfterStarting)) done.add(q.availableAfterStarting);
      }
      for (const id of parents) { const p = data.questById.get(id); if (p) assumePredecessors(p); }
      assumePredecessors(quest, record);
      for (const id of done) { const p = data.questById.get(id); if (p) assumePredecessors(p); }
      const professions = quest.requiredSkill ? [{ id: quest.requiredSkill, skill: 300, max: 300, name: "Profession" }] : [];
      const reputations = suggestedStandings(data, quest, record);
      const goals = [...new Set([...quest.reputationRewards, ...(record?.rewards ?? [])].filter(r => r.amount > 0).map(r => r.faction))]
        .map(factionId => ({ factionId, target: "exalted" }));
      const knownSpells = quest.requiredSpell > 0 ? [quest.requiredSpell] : [];
      const kitCost = quest.dungeonVendorKit?.items.reduce((sum, id) => sum + (data.items[id]?.vendorLotCopper ?? 0), 0) ?? 0;
      const profile = { zone: quest.start?.zone ?? quest.zone, x: quest.start?.x, y: quest.start?.y,
        moneyCopper: Math.max(2_000_000, -quest.rewardMoney, kitCost),
        questsDone: [...done], questLog: parentLog, professions, reputations, knownSpells,
        checkedSpells: [...knownSpells, ...(quest.unavailableSpells ?? [])] };
      const price = data.items[quest.sourceItem]?.vendorRequirements?.merchantsFavor;
      if (price) profile.merchantsFavor = price;
      const context = { race, cls, side, start, target: Math.min(60, start + 1), quest, catalog, goals };
      yield { ...context, probe: "fresh", profile };
      if (price) yield { ...context, probe: "below starter price", profile: { ...profile, merchantsFavor: price - 1 } };
      // Instant exchanges cannot be held in the log. Test them with their materials in hand.
      const bagItems = Object.fromEntries((quest.dungeonVendorKit?.items ?? []).map(id => [id, 1]));
      for (const o of quest.objectives) {
        if (o.type === "item" && o.target) bagItems[o.target] = (bagItems[o.target] ?? 0) + o.amount;
        const actionItem = o.actionItems?.[0];
        if (actionItem) bagItems[actionItem] = (bagItems[actionItem] ?? 0) + 1;
        if (o.requiredTool) bagItems[o.requiredTool] = Math.max(1, bagItems[o.requiredTool] ?? 0);
      }
      for (const input of record?.requiredItems ?? []) bagItems[input.id] = Math.max(input.amount, bagItems[input.id] ?? 0);
      if (quest.sourceItem) bagItems[quest.sourceItem] = Math.max(1, bagItems[quest.sourceItem] ?? 0);
      if (quest.requiredWrit) bagItems[quest.requiredWrit] = 1;
      if (quest.requiredContactItem) bagItems[quest.requiredContactItem] = 1;
      if (quest.requiredParcel) bagItems[quest.requiredParcel] = Math.max(1, bagItems[quest.requiredParcel] ?? 0);
      if (quest.instantTurnIn || Object.keys(bagItems).length) yield { ...context, probe: "stocked", profile: { ...profile, bagItems } };
      const starter = [quest.sourceItem, ...(quest.alternateStarterItems ?? [])].find(id =>
        id && (starterLevels[id]?.[1] ?? catalog.items[id]?.requiredLevel ?? 0) > quest.minLevel);
      if (starter) {
        const required = starterLevels[starter]?.[1] ?? catalog.items[starter].requiredLevel;
        yield { ...context, probe: "below starter level", start: required - 1, target: required,
          profile: { ...profile, bagItems: { ...bagItems, [starter]: 1 } } };
      }
      const instanceMin = catalog.dungeons.filter(d => d.quests.includes(quest.id)).map(d => d.levelMin);
      const parent = data.questById.get(quest.activeParent);
      const encounter = parent && (parent.turnInHelpers?.includes(quest.id) ||
        parent.objectives.some(o => o.summonQuest === quest.id || o.supplierQuest === quest.id));
      if (encounter || (instanceMin.length && Math.min(...instanceMin) > start + 1)) {
        // Internal exchanges can have a nominal level of one. Exercise the real
        // encounter at the instance or parent's level with any required offering.
        const boss = parent?.objectives.flatMap(o => o.locations.filter(p => p.source === "fight").map(p => data.npcs[p.sourceId]?.maxLevel ?? 0)) ?? [];
        const higher = Math.min(quest.maxLevel ?? 60, 60, Math.max(start, parent?.level ?? 0, ...boss,
          instanceMin.length ? Math.min(...instanceMin) : 0));
        yield { ...context, probe: "encounter", start: higher, target: Math.min(60, higher + 1), profile: { ...profile, bagItems } };
      }
      if (!quest.instantTurnIn) {
        const active = { questId: quest.id, title: quest.name };
        const log = quest.timeLimit ? { ...active, timeLeftSeconds: quest.timeLimit } : active;
        const captured = quest.timeLimit ? { ...profile, updatedAt: new Date().toISOString() } : profile;
        yield { ...context, probe: "carried", profile: { ...captured, questLog: [...parentLog, { ...log, readyForTurnIn: false }] } };
        const atRecipient = { ...captured, bagItems, zone: quest.end?.zone ?? profile.zone, x: quest.end?.x, y: quest.end?.y };
        const ready = { ...atRecipient, questLog: [...parentLog, { ...log, readyForTurnIn: true }] };
        yield { ...context, probe: "ready", profile: ready };
        if (quest.timeLimit) {
          yield { ...context, probe: "missing timer", profile: { ...atRecipient,
            questLog: [...parentLog, { ...active, readyForTurnIn: true }] } };
          yield { ...context, probe: "expired timer", profile: { ...ready,
            updatedAt: new Date(Date.now() - (quest.timeLimit + 1) * 1000).toISOString() } };
        }
        yield { ...context, probe: "failed", profile: { ...profile, questLog: [...parentLog, { ...log, failed: true, readyForTurnIn: true }] } };
        if (quest.requiredParcel) yield { ...context, probe: "lost parcel", profile: { ...profile,
          bagItems: {}, questLog: [...parentLog, { ...log, readyForTurnIn: false }] } };
        yield { ...context, probe: "full", profile: { ...profile,
          questLog: Array.from({ length: 40 }, (_, i) => ({ title: "Reserved log slot " + i })) } };
      }
      if (parents.size || done.size) yield { ...context, probe: "no prerequisites",
        profile: { ...profile, questsDone: [], questLog: [] } };
      const closed = quest.unavailableAfter ?? quest.exclusive.find(id => id !== quest.id &&
        id !== quest.activeParent && id !== quest.replacesStarterFor && data.questById.has(id));
      if (closed) yield { ...context, probe: "closed choice", profile: { ...profile, questsDone: [...done, closed] } };
      if (quest.requiredSkill) yield { ...context, probe: "below skill",
        profile: { ...profile, professions: [{ ...professions[0], skill: Math.max(0, (quest.requiredSkillValue ?? 1) - 1) }] } };
      if (quest.rewardMoney < 0 || kitCost) yield { ...context, probe: "below fee",
        profile: { ...profile, moneyCopper: Math.max(kitCost, -quest.rewardMoney) - 1 } };
      if (quest.requiredSpell || quest.unavailableSpells?.length) yield { ...context, probe: "wrong spell",
        profile: { ...profile, knownSpells: quest.requiredSpell > 0 ? [] :
          [quest.requiredSpell < 0 ? -quest.requiredSpell : quest.unavailableSpells[0]] } };
      const lowGate = [quest.minRepGate, record?.minRepGate, ...(quest.repObjectives ?? [])].find(g => g?.[1] != null);
      const highGate = [quest.maxRepGate, record?.maxRepGate].find(g => g?.[1] != null);
      if (lowGate || highGate) {
        const [id, value] = lowGate ?? highGate;
        yield { ...context, probe: "outside standing", profile: { ...profile,
          reputations: [...reputations.filter(r => r.id !== id), { id, value: lowGate ? value - 1 : value }] } };
      }
      const unfit = data.meta.races.find(r => !hasRace(quest, r.id));
      if (unfit) yield { ...context, race: unfit.id, cls: unfit.classes[0], probe: "wrong race", profile };
      const untrained = data.meta.races.find(r => r.id === race).classes.find(id => !hasClass(quest, id));
      if (untrained) yield { ...context, cls: untrained, probe: "wrong class", profile };
      const repeatableSummonSupply = quest.repeatableExchange && parent?.objectives.some(o => o.summonQuest && o.supplierQuest === quest.id);
      if (repeatableSummonSupply) {
        // The crate can restore a spent candle while Proving Allegiance is active.
        // Once the parent has been turned in, the exchange really is closed.
        yield { ...context, probe: "completed", profile: { ...profile, questLog: [], questsDone: [...done, quest.id, parent.id] } };
      } else if ((!record || record.schedule === "once") && !quest.replacesStarterFor &&
        !catalog.quests.some(q => q.turnInHelpers?.includes(quest.id) || q.objectives.some(o => o.summonQuest === quest.id)))
        yield { ...context, probe: "completed", profile: { ...profile, questsDone: [...done, quest.id] } };
      yield { ...context, probe: "excluded", profile };
      if (quest.alternateOfferNpcs?.length) {
        const zones = new Set(quest.alternateOfferNpcs.flatMap(id => data.npcs[id]?.locations.map(p => p.zone) ?? []));
        yield { ...context, probe: "excluded all offers", profile, excludedZones: [...zones] };
      }
      for (const [name, zone] of [["excluded pickup", quest.start?.zone], ["excluded hand-in", quest.end?.zone]]) {
        if (zone && zone !== quest.zone) yield { ...context, probe: name, profile, excludedZone: zone };
      }
    }
  }
}
