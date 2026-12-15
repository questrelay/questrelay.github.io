import { standingPoints } from "./guide";

// Player guidance includes activities whose completion only a new sync can
// confirm. Only the planner's priced actions contribute to projected standing.
// Source notes and limits are in docs/reputation-methods.md.
const city = "Finish local quests, then donate wool, silk, mageweave and runecloth to the cloth quartermaster. Additional Runecloth takes 20 per turn-in.";
const side = "Complete quests for several capital cities. Check the parent faction after syncing before spending cloth on a particular city.";
const profession = "This standing tracks a profession specialization. Learn the profession and follow its specialization quests. There is no verified repeatable grind.";
const cartel = "Combine port quests with pirate camps and Feralas turn-ins. Watch Bloodsail losses. If your group runs Dire Maul North, look for the key to free Knot.";
const shipments = "Prioritize the first supply delivery, You're Hired! and Special Deliveries. Fill Waylaid Supplies and complete affordable craftsman's writs, then sync your rewards.";
const marks = " At level 51, save 3 Marks of Honor from each of the four battlegrounds for the combined turn-in. Sync after matches.";
const valley = "Take the Alterac Valley quests, secure objectives and loot enemy players for base turn-ins." + marks;
const gulch = "Queue for Warsong Gulch and coordinate flag captures." + marks;
const basin = "Hold connected Arathi Basin bases for resources." + marks;
const islands = "From level 30, take the Darkspear Islands battleground quests and play for objectives." + marks;

function moteAdvice(faction: 2740 | 2787, points: number): string {
  const honored = standingPoints("honored");
  if (points >= honored) return "More Unstable Magic stops at Honored. Check for unfinished quests. No repeatable route to Exalted is verified.";
  const kirin = faction === 2740;
  const start = kirin ? "Archmage Celindra in Dalaran" : "Nuara Tremorhoof on Skywatcher Plateau in Mulgore";
  const tool = kirin ? "Arcane Censer" : "Elemental Attractor";
  const dungeon = kirin && points < honored - 1 ? "City of Dalaran kills pay through 5,999/6,000 Friendly. " : "";
  return dungeon + `At level 48, take Unstable Magic from ${start}. Use the ${tool} before fighting high-level casters and bosses. Reapply after death. Sync your bags. Turn in 10 motes for 500 reputation, then 5 for 150 until Honored.`;
}

const advice = new Map<number, string>([
  [21, "Hunt Bloodsail pirates along the Stranglethorn coast. " + cartel],
  [47, city], [54, city], [67, side], [68, city], [69, city], [72, city], [76, city], [81, city],
  [59, "Do the Thorium Point quests. Supply Incendosaur Scales and flux materials to Friendly, then Dark Iron Residue to Honored. Bring ore or cores to Lokhtos in Blackrock Depths."],
  [83, profession], [86, profession],
  [87, "Defeat Booty Bay guards in a group. This makes goblin towns hostile and can close quests and travel routes. Check your cartel standings first."],
  [92, "In Desolace, complete Buying Friendship or fight Magram centaurs to open Gelkis quests. Progress costs Magram reputation."],
  [93, "In Desolace, complete Buying Friendship or fight Gelkis centaurs to open Magram quests. Progress costs Gelkis reputation."],
  [169, cartel],
  [270, "When Zul'Gurub is available, save coin sets and bijous during clears. Bring them to Yojamba Isle and use the honor tokens. Check the raid lockout."],
  [349, "Fight Syndicate members in the foothills and Alterac Mountains. Save unopened Heavy Junkboxes for Fahrad, five at a time. Rogues can pickpocket them."],
  [369, "Farm Southsea pirates in Lost Rigger Cove while they still pay. " + cartel],
  [469, side], [470, "Start with pirates south of Ratchet. " + cartel],
  [471, "Quest at Aerie Peak. Save Troll Tribal Necklaces from Hinterlands trolls and bring sets of five to Fraggar Thundermantle."],
  [509, basin], [510, basin],
  [529, "Wear the Argent Dawn Commission for Scourgestones. Clear Scholomance or undead Stratholme. Save stones for later ranks. Bosses still pay at Revered."],
  [530, city], [549, profession], [550, profession], [551, profession],
  [576, "Blackmaw Hold bosses pay until Friendly. Check Ursolan at Neutral. Hunt Deadwood or Winterfall furbolgs to Revered. Save feathers, beads and pouches, then sync to count the sets of five."],
  [577, cartel],
  [589, "Repeat Frostsaber Provisions at Frostsaber Rock. Add Winterfall Intrusion at 1,500/3,000 Neutral and group for Rampaging Giants at Honored."],
  [609, "Complete Cenarion Hold quests in Silithus and hunt eligible Twilight cultists. Forever disables the repeatable Encrypted Twilight Texts reputation turn-in."],
  [729, valley], [730, valley],
  [749, "Start with Duke Hydraxis in Azshara. If Molten Core is available, clear trash before Revered and prioritize bosses after that. Verify gains and your raid lockout."],
  [809, "Save librams and their matching materials for Lorekeeper Lydros in the Dire Maul library. Bring the key or arrange a lockpicker. Each libram is unique."],
  [889, gulch], [890, gulch],
  [909, "While the Faire is open, use low-cost trade goods until the vendor stops offering reputation. Save complete Darkmoon decks for higher standings."],
  [910, "If the Temple of Ahn'Qiraj is available, clear trash first. Save Qiraji Lord's Insignias and Ancient Qiraji Artifacts until kills stop paying. Check the raid lockout."],
  [2586, shipments], [2587, shipments],
  [2747, "Start with Balance Through Strength at Brerufa north of Barkskin Burrow. Follow Of Friend and Fur into the burrow. Save Deadwood Tribal Beads for Brerufa in sets of eight."],
  [2758, "Check that you can take the Zephras Isle quests. Finish Mercy Falls on Deaf Ears, then farm Al'Aketh cultists at the Shrine of Akir. Bring five ears to Vayn Moongaze for 200 reputation per repeat."],
  [2765, "Follow The Staff of the Mountain to Tiala Whitemane for Paying Back the Pact. In Hyjal Summit, clear trash before Friendly and focus on raid bosses after that. Check your lockout."],
  [2778, "Complete Zephras Isle and Horde follow-ups. Check the Windshaper cloth quartermaster in Mulgore for unlocked donations."],
  [2779, "Complete Zephras Isle and Alliance follow-ups. Check the High Order cloth quartermaster in the Alterac Mountains for unlocked donations."],
  [2782, "Follow the Horde quest chains in Riverglades, including Digging for Answers and Twilight No More! Higher ranks have no verified repeatable source."],
  [2798, islands], [2799, islands],
  [2826, "Complete the Alliance chains in Riverglades. Group for the elites around Twilight's Shroud. Known quests alone may leave you at Friendly."],
  [2827, "Start at Powderfuse Port in Riverglades. Check Lost Rigger Cove pirates and Feralas deliveries for shared gains. Sync before continuing at Revered."],
]);

export function reputationAdvice(faction: number, points = 0): string | undefined {
  if (faction === 2740 || faction === 2787) return moteAdvice(faction, points);
  return advice.get(faction);
}
