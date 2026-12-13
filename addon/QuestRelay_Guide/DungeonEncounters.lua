-- Native DungeonEncounter IDs, paired with the route area of the physical instance.
-- Sources: https://theforeverera.com/en/dungeons/ (Forever build 1.60.1.71139)
-- https://github.com/DeadlyBossMods/DBM-Dungeons/tree/49ccf48ebbf681afd19e0a09ce13d7831c66c4dd
-- Forever bosses: https://github.com/Checkov23/ForeverDungeonRoutes/blob/main/ForeverDungeonRoutes/Data/Encounters.lua
-- Character run records also confirm 600 on map 209, 554 on 70, and 2785 on 129.
local finalEncounterAreas = {
  [600]  = 1176,  -- Chief Ukorz Sandscalp, Zul'Farrak
  [554]  = 1337,  -- Archaedas, Uldaman
  [2785] = 722,   -- Amnennar the Coldbringer, Razorfen Downs
  [2778] = 491,   -- Charlga Razorflank, Razorfen Kraul
  [2772] = 721,   -- Mekgineer Thermaplugg, Gnomeregan
  [382]  = 721,   -- Mekgineer Thermaplugg, original encounter
  [2910] = 719,   -- Aku'mai, Blackfathom Deeps
  [2755] = 209,   -- Archmage Arugal, Shadowfang Keep
  [2747] = 1581,  -- Edwin VanCleef, The Deadmines
  [2760] = 717,   -- Bazil Thredd, The Stockade
  [592]  = 718,   -- Mutanus the Devourer, Wailing Caverns
  [2735] = 2437,  -- Bazzalan, Ragefire Chasm
  [429]  = 2100,  -- Princess Theradras, Maraudon
  [493]  = 1477,  -- Shade of Eranikus, Temple of Atal'Hakkar
  [3584] = 1477,  -- Shade of Eranikus, Forever variant (party instances only)
  [2790] = 1584,  -- Emperor Dagran Thaurissan, Blackrock Depths
  [2801] = 2057,  -- Darkmaster Gandling, Scholomance
  [3496] = 16919, -- Durgen Dirgehammer, The Hall of Thanes
  [3354] = 16611, -- Rath'mael, Ruins of Lordaeron
  [3482] = 16732, -- Relic Guardian, Excavation Site: Wetlands
  [3303] = 16544, -- Shade of the Archmage, City of Dalaran
  [3479] = 16550, -- Min'loth the Serpent
  [3451] = 16842, -- Overseer Mugg
  [3409] = 16620, -- Blazeroar
  [3334] = 16554, -- Varrox Bleakhoof
  [3502] = 16667, -- Nanaya
  [3490] = 16871, -- Sonya Darkhallow
  [3349] = 16597, -- The Wild King
  [2779] = 796,   -- Bloodmage Thalnos
  [447] = 796,    -- Arcanist Doan
  [448] = 796,    -- Herod
  [450] = 796,    -- High Inquisitor Whitemane
  [346]  = 2557,  -- Alzzin the Wildshaper, Dire Maul East
  [361]  = 2557,  -- Prince Tortheldrin, Dire Maul West
  [368]  = 2557,  -- King Gordok, Dire Maul North
}

local wingFinals = { [10022]=368, [10023]=361, [10025]=361, [10026]=346, [10027]=346,
  [189302]=2779, [189303]=447, [189304]=448, [189305]=450 }
local raids = { [16871]=true, [16597]=true }

function QuestRelay:CurrentDungeonEncounterStep(encounterId)
  if (issecretvalue and issecretvalue(encounterId)) or type(encounterId) ~= "number" then return end
  local area = finalEncounterAreas[encounterId]
  if not area or not GetInstanceInfo then return end
  local ok, _, instanceType, _, _, _, _, _, world = pcall(GetInstanceInfo)
  if not ok or (issecretvalue and (issecretvalue(world) or issecretvalue(instanceType)))
    or instanceType ~= (raids[area] and "raid" or "party") or not self.InstanceAreas or self.InstanceAreas[world] ~= area then return end

  -- CurrentStep() can advance a stale cursor. An encounter belongs only to
  -- the card the player was actually following when the event arrived.
  local state = self:State()
  if not state or state.browsing or not state.current or state.done[state.current] then return end
  local step = self:StepById(state.current)
  local names = self.InstanceDungeonNames
  if not step or step.kind ~= "dungeon" or not names or not names[area] then return end
  if area == 2557 or area == 796 then
    if wingFinals[step.dungeonId] ~= encounterId then return end
    -- Older guides exported a shared Dire Maul title alongside a precise wing ID.
    if step.title == "Run " .. names[step.dungeonId] or step.title == "Run " .. names[area] then return step end
  elseif (not step.dungeonId or step.dungeonId == area) and step.title == "Run " .. names[area] then return step end
end
