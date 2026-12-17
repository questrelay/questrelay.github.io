import type { Dataset, Inn } from "./types";

/**
 * The settlement a hearthstone is bound to. Inn names in the dataset are the
 * innkeeper's name, but players navigate by town ("hearth to Goldshire"), so
 * keep the display names here. Unknown inns fall back to their zone name.
 */
export const INN_PLACES: Record<number, string> = {
  295: "Goldshire",
  1247: "Kharanos",
  1464: "Menethil Harbor",
  2352: "Southshore",
  2388: "Tarren Mill",
  3934: "Crossroads",
  5111: "Ironforge",
  5688: "Brill",
  5814: "Grom'gol Base Camp",
  6272: "Theramore",
  6727: "Lakeshire",
  6734: "Thelsamar",
  6735: "Darnassus",
  6736: "Dolanaar",
  6737: "Auberdine",
  6738: "Astranaar",
  6739: "The Sepulcher",
  6740: "Stormwind",
  6741: "Undercity",
  6746: "Thunder Bluff",
  6747: "Bloodhoof Village",
  6778: "Goldshire",
  6790: "Darkshire",
  6791: "Ratchet",
  6806: "Kharanos",
  6807: "Booty Bay",
  6928: "Razor Hill",
  6929: "Orgrimmar",
  6930: "Stonard",
  7714: "Camp Taurajo",
  7731: "Sun Rock Retreat",
  7733: "Gadgetzan",
  7736: "Feathermoon Stronghold",
  7737: "Camp Mojache",
  7744: "Aerie Peak",
  8931: "Sentinel Hill",
  9356: "Kargath",
  9501: "Hammerfall",
  11103: "Nijel's Point",
  11106: "Shadowprey Village",
  11116: "Freewind Post",
  11118: "Everlook",
  12196: "Zoram'gar Outpost",
  14731: "Revantusk Village",
  15174: "Cenarion Hold",
  16256: "Light's Hope Chapel",
  16458: "Malaka'jin",
  28686: "Dalaran",
  28687: "Dalaran",
  32411: "Dalaran",
  32413: "Dalaran",
  240482: "Talrendis Point",
  243815: "Nordrassil",
  244512: "Elderwild",
  255894: "Powderfuse Port",
  256675: "Rog'mar",
  257595: "Farholde Keep",
  258380: "Elderwild",
};

export function hearthBindDetail(npcName: string, place: string): string {
  return `Speak to ${npcName} in ${place}, then return to the route`;
}

function normalizePlace(value: string): string {
  return value
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(inn|innkeeper|city|the|of)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Client bind names that differ from the settlement label used in the guide. */
const HEARTH_ALIASES: Record<string, string> = {
  "cape stranglethorn": "booty bay",
};

/**
 * Match the client's GetBindLocation() string ("Kargath", "Stormwind City",
 * "Goldshire", ...) to one of the inns in the dataset.
 */
export function innForHearth(dataset: Dataset, hearth: string | null | undefined): Inn | undefined {
  let target = normalizePlace(String(hearth ?? ""));
  if (!target) return undefined;
  target = HEARTH_ALIASES[target] ?? target;
  let best: Inn | undefined;
  let bestScore = 0;
  for (const inn of dataset.inns) {
    const place = normalizePlace(INN_PLACES[inn.id] ?? "");
    const keeper = normalizePlace(inn.name ?? "");
    const score =
      place && place === target
        ? 3
        : keeper && keeper === target
          ? 2
          : place && (place.startsWith(target) || target.startsWith(place))
            ? 1
            : 0;
    if (score > bestScore) {
      bestScore = score;
      best = inn;
    }
  }
  return bestScore > 0 ? best : undefined;
}
