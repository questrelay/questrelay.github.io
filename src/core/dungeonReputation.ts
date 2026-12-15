/** Conservative, explicitly requested boss paths. No assumed trash count,
 * loot, optional spawns, quest rewards or quest-only reputation bonuses.
 * See docs/reputation-methods.md for the sources and cutoffs. */
export interface DungeonReputation {
  faction: number;
  ceiling: number;
  bosses: number;
  route: string;
  extra: string;
}

export const dungeonReputation = new Map<number, DungeonReputation>([
  [16554, {
    faction: 576, ceiling: 3000, bosses: 7 * 100,
    route: "Defeat all seven regular bosses for 100 Timbermaw reputation each, up to Friendly.",
    extra: "Blackmaw furbolgs give another 5 each until Friendly. Save Blackmaw Pouches for Ekkal in Azshara.",
  }],
  [2057, {
    faction: 529, ceiling: 42000, bosses: 7 * 25 + 50,
    route: "Kill Rattlegore and the six room bosses for 25 Argent Dawn reputation each, plus Ras Frostwhisper for 50.",
    extra: "Wear your Argent Dawn Commission for Scourgestones. Eligible undead give another 5 each up to Honored.",
  }],
  [2017, {
    faction: 529, ceiling: 42000, bosses: 3 * 25 + 50,
    route: "Clear the undead side. Kill the three ziggurat bosses for 25 Argent Dawn reputation each and Baron Rivendare for 50.",
    extra: "Wear your Argent Dawn Commission for Scourgestones. Eligible undead give another 5 each up to Honored.",
  }],
]);
