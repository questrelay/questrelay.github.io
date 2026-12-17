import type { TrainingAction, TrainingClass, TrainingLocation, TrainingProfession, TrainingTier, TrainingTrainer } from "./trainingCatalog";
import type { ProfessionState } from "./types";

export interface TrainingCard {
  kind: "train" | "profession" | "note";
  title: string;
  detail: string;
  location?: TrainingLocation;
  npcId?: number;
  professionProgress?: { id: number; skill?: number; cap?: number };
  /** Reviewed quest hand-ins the player makes at this training stop. */
  questHandIns?: number[];
}

export interface RecipeExchange {
  contact: TrainingLocation & { id: number; name: string };
  instructions: string;
  quests: number[];
}

export interface TrainingRoute {
  level: number;
  factionMask: number;
  knownSpells: ReadonlySet<number>;
  bags: ReadonlyMap<number, number>;
  minutesTo: (point: TrainingLocation) => number;
  dungeonEntrance: (id: number) => TrainingLocation | undefined;
  recipeExchange?: (questId: number, itemId: number, profession: TrainingProfession, skill: number) => RecipeExchange | undefined;
  itemName: (id: number) => string | undefined;
  questNames: (ids: number[], trainer?: TrainingTrainer) => string[];
  add: (card: TrainingCard) => void;
}

function nearest<T extends TrainingLocation>(points: readonly T[], run: TrainingRoute, limit = Infinity) {
  let best: { point: T; minutes: number } | undefined;
  for (const point of points) {
    if (!((point.factionMask ?? 3) & run.factionMask)) continue;
    const minutes = run.minutesTo(point);
    if (Number.isFinite(minutes) && minutes <= limit && (!best || minutes < best.minutes)) best = { point, minutes };
  }
  return best;
}

/** Record scheduled reviews separately from spells the player has actually learned. */
export function classTrainingVisit(cls: TrainingClass, lastLevel: number, run: TrainingRoute, nearby: boolean,
  reviewed: Set<number> = new Set()): boolean {
  if (run.level < 2 || (nearby && lastLevel && run.level < lastLevel + 4)) return false;
  const due = cls.lessons.filter(s => s.level <= run.level && !reviewed.has(s.spellId) && !run.knownSpells.has(s.spellId));
  if (!due.length) return false;
  const friendly = cls.trainers.filter(t => t.factionMask & run.factionMask);
  const documented = friendly.some(t => t.spells?.length);
  const limit = nearby ? 1.5 : Infinity;
  let best: { trainer: TrainingTrainer; lessons: typeof due; minutes: number } | undefined;
  for (const trainer of friendly) {
    const lessons = documented ? due.filter(s => trainer.spells?.includes(s.spellId)) : due;
    if (!lessons.length || (best && best.lessons.length > lessons.length)) continue;
    const minutes = run.minutesTo(trainer);
    if (Number.isFinite(minutes) && minutes <= limit &&
        (!best || lessons.length > best.lessons.length || minutes < best.minutes)) best = { trainer, lessons, minutes };
  }
  if (!best) {
    if (!nearby && (!documented || friendly.some(t => due.some(s => t.spells?.includes(s.spellId))))) {
      run.add({ kind: "note", title: `Review ${cls.name} lessons`,
        detail: "No friendly trainer offering the outstanding lessons has a mapped route from here within the selected zones." });
    }
    return false;
  }
  const { trainer, lessons } = best;
  const names = documented ? lessons.map(s => s.name + (s.rank > 0 ? ` (Rank ${s.rank})` : "")) : [];
  const detail = names.length ? `Lessons recorded here include ${names.join(", ")}. ` : "";
  run.add({ kind: "train", title: `Review ${cls.name} training with ${trainer.name}`, npcId: trainer.id, location: trainer,
    detail: `${detail}Check the trainer window for available lessons and prices. Keep enough coin for upcoming fares and quest fees. Close the trainer window to continue.` });
  for (const lesson of lessons) reviewed.add(lesson.spellId);
  return true;
}

function rankName(cap: number): string {
  return ({ 75: "Apprentice", 150: "Journeyman", 225: "Expert", 300: "Artisan" } as Record<number, string>)[cap] ?? `Cap ${cap}`;
}

function rankTraining(profession: TrainingProfession, tier: TrainingTier, run: TrainingRoute): string | undefined {
  if (run.level < tier.minLevel) return `${rankName(tier.cap)} requires character level ${tier.minLevel}.`;
  const title = `Learn ${rankName(tier.cap)} ${profession.name}`;
  const professionProgress = { id: profession.id, cap: tier.cap };
  if (tier.kind === "dungeon") {
    const entrance = tier.dungeonId && run.dungeonEntrance(tier.dungeonId);
    if (!entrance) return `${tier.detail} This visit requires a selected dungeon with a reachable entrance at your planned level.`;
    run.add({ kind: "train", title, location: entrance, professionProgress,
      detail: `Enter at the marked dungeon entrance. ${tier.detail} Check that your base skill cap is ${tier.cap} before continuing.` });
    return;
  }
  const hasBook = tier.kind === "book" && tier.itemId && (run.bags.get(tier.itemId) ?? 0) > 0;
  const trainer = hasBook ? undefined : nearest(tier.trainers, run)?.point;
  if (!trainer && !hasBook) {
    const friendly = tier.trainers.filter(t => t.factionMask & run.factionMask);
    const names = [...new Set(friendly.map(t => t.name))];
    return `No reachable ${rankName(tier.cap)} rank source is verified in the selected zones.` +
      (names.length ? ` Known contacts include ${names.slice(0, 3).join(", ")}.` : "") +
      (friendly.length === 1 && friendly[0].directions ? ` ${friendly[0].directions}` : "");
  }
  let instruction = trainer ? `Ask ${trainer.name} for the rank and check the fee before buying.` : "";
  if (tier.kind === "book" && tier.itemId) {
    const name = tier.itemName ?? run.itemName(tier.itemId) ?? `item ${tier.itemId}`;
    instruction = hasBook ? `Read ${name} from your bags.` : `Buy ${name} from ${trainer!.name} if available and read it.`;
  } else if (tier.kind === "quest") {
    const contact = tier.questContacts?.find(c => c.npcId === trainer?.id);
    const quests = run.questNames(contact ? [contact.questId] : tier.questIds ?? [], trainer);
    if (!quests.length && contact) quests.push(`quest ${contact.questId}`);
    instruction = `Speak to ${trainer!.name} and complete ${quests.length ? quests.join(" or ") : "the profession rank quest"}.`;
  }
  run.add({ kind: "train", title, location: trainer, npcId: trainer?.id,
    detail: [trainer?.directions, instruction, tier.kind === "trainer" ? tier.detail : undefined,
      `Check that your base skill cap is ${tier.cap} before continuing.`].filter(Boolean).join(" "),
    professionProgress });
  return;
}

interface ActionOffer {
  action: TrainingAction;
  trainer?: TrainingTrainer;
  vendor?: TrainingTrainer;
  exchange?: RecipeExchange;
  site?: TrainingLocation;
  minutes: number;
  end: number;
}

function chooseAction(profession: TrainingProfession, skill: number, limit: number, learned: Set<number>, run: TrainingRoute): ActionOffer | undefined {
  let best: ActionOffer | undefined;
  for (const action of profession.actions) {
    if (action.minSkill > skill || action.greySkill <= skill || (action.minLevel ?? 0) > run.level) continue;
    let trainer: TrainingTrainer | undefined;
    let vendor: TrainingTrainer | undefined;
    let exchange: RecipeExchange | undefined;
    let site: TrainingLocation | undefined;
    let minutes = 0;
    if (action.kind !== "craft") {
      const nearestSite = nearest(action.locations ?? [], run);
      if (!nearestSite) continue;
      site = nearestSite.point;
      minutes = nearestSite.minutes;
    } else if (!action.spellId || (!run.knownSpells.has(action.spellId) && !learned.has(action.spellId))) {
      if (action.recipeItem && !(run.bags.get(action.recipeItem.id) ?? 0)) {
        const offer = nearest(action.recipeItem.vendors ?? [], run);
        if (offer) {
          vendor = offer.point;
          minutes = offer.minutes;
        } else {
          const book = action.recipeItem;
          if (book.questId) exchange = run.recipeExchange?.(book.questId, book.id, profession, skill);
          if (!exchange) continue;
          minutes = run.minutesTo(exchange.contact);
          if (!Number.isFinite(minutes)) continue;
        }
      } else if (action.trainers?.length) {
        const offer = nearest(profession.trainers.filter(t => action.trainers!.includes(t.id)), run);
        if (!offer) continue;
        trainer = offer.point;
        minutes = offer.minutes;
      }
    }
    // Reconsider recipes when they turn yellow. Use green or yellow work if
    // that is all the character can reach, without promising a gain per craft.
    const end = Math.min(limit, (action.yellowSkill ?? 0) > skill ? action.yellowSkill! : action.greySkill);
    if (!best || minutes < best.minutes || (minutes === best.minutes && end > best.end)) {
      best = { action, trainer, vendor, exchange, site, minutes, end };
    }
  }
  return best;
}

/** Extend a guide with conditional skill checkpoints. Local progress describes
 * the order the player must complete them in and never changes the character. */
export function professionTraining(profession: TrainingProfession, target: number, held: ProfessionState | undefined, run: TrainingRoute): void {
  let skill = held?.skill ?? 0, cap = skill > 0 ? held?.max ?? 0 : 0;
  const learned = new Set<number>();
  const blocked = (detail: string) => run.add({ kind: "note", title: `${profession.name} goal of ${target} needs follow-up`, detail });
  if (skill && !cap && skill < target) {
    blocked("Sync the current profession cap before routing the next rank.");
    return;
  }
  while (skill < target) {
    if (skill >= cap) {
      const tier = profession.tiers.find(t => t.cap > cap);
      if (!tier || tier.requiredSkill > skill) {
        blocked(`No verified rank unlock covers base skill ${skill}.`);
        return;
      }
      const reason = rankTraining(profession, tier, run);
      if (reason) { blocked(reason); return; }
      cap = tier.cap;
      skill = Math.max(1, skill);
      continue;
    }
    const offer = chooseAction(profession, skill, Math.min(cap, target), learned, run);
    if (!offer) {
      const manuals = profession.actions.filter(a => a.recipeItem && a.minSkill <= skill && a.greySkill > skill && (a.minLevel ?? 0) <= run.level);
      const tradeable = manuals.filter(a => a.recipeItem?.auction).sort((a, b) => b.greySkill - a.greySkill)[0];
      const book = tradeable?.recipeItem;
      if (tradeable && book) {
        blocked(`Check the auction house for ${book.name}. If you obtain it, learn ${tradeable.name}, sync your character and regenerate. This recipe can raise your base skill to ${Math.min(target, tradeable.greySkill)}.`);
      } else {
        const recipe = manuals[0];
        blocked(recipe?.recipeItem ? `Obtaining ${recipe.recipeItem.name} would unlock ${recipe.name}. Its acquisition is unverified for this character.`
          : `No verified, reachable skill-up action covers base skill ${skill} for this character.`);
      }
      return;
    }
    const { action, trainer, vendor, exchange, site, end } = offer;
    if (trainer) run.add({ kind: "train", title: `Learn ${action.name} from ${trainer.name}`, location: trainer, npcId: trainer.id,
      detail: [trainer.directions, "Check the live price and learn the recipe if it is missing. Continue once it appears in your profession window."].filter(Boolean).join(" ") });
    if (vendor && action.recipeItem) run.add({ kind: "train", title: `Learn ${action.name} from ${action.recipeItem.name}`,
      location: vendor, npcId: vendor.id, detail: `Check ${vendor.name}'s stock and price. Buy and read ${action.recipeItem.name} if needed. Continue once ${action.name} appears in your profession window.` });
    if (exchange && action.recipeItem) {
      run.add({ kind: "train", title: `Get ${action.recipeItem.name} from ${exchange.contact.name}`,
        location: exchange.contact, npcId: exchange.contact.id, questHandIns: exchange.quests,
        detail: `${exchange.instructions} Read ${action.recipeItem.name} before crafting.` });
    }
    const instructions: string[] = [];
    if (action.kind === "craft") {
      if (!vendor && !exchange && action.recipeItem && action.spellId && !learned.has(action.spellId) && !run.knownSpells.has(action.spellId)) {
        instructions.push(`Read ${action.recipeItem.name} from your bags.`);
      }
      instructions.push(`Craft ${action.name}. Each craft uses ${action.materials.map(m => `${m.count} ${m.name}`).join(", ")}.`);
    } else {
      const task = action.kind === "fish" ? "Fish" : `${action.kind === "skin" ? "Skin" : "Gather"} ${action.name}`;
      instructions.push(`${task}${site?.name && site.name !== action.name ? ` at ${site.name}` : ""}.`);
    }
    if (action.tools?.length) instructions.push(`Use ${action.tools.join(", ")}.`);
    instructions.push(`Repeat until your base skill reaches ${end}. The number of attempts can vary.`);
    run.add({ kind: "profession", title: action.kind === "fish" ? `Fish to ${end} base skill` : `${profession.name} to ${end} · ${action.name}`, detail: instructions.join(" "), location: site,
      professionProgress: { id: profession.id, skill: end } });
    if (action.spellId) learned.add(action.spellId);
    skill = end;
  }
}
