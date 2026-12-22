-- Exercise the actual tracker creation, disclosure, navigation and refresh paths.
dofile("tests/addon/frames.lua")
QuestRelayDB = { settings = { scale = 1 }, progress = { test = { done = {} } } }
QuestRelay = {}
dofile("addon/QuestRelay_Guide/Core.lua")
dofile("addon/QuestRelay_Guide/ObjectiveMarkerTargets.lua")
dofile("addon/QuestRelay_Guide/Walking.lua")
dofile("addon/QuestRelay_Guide/WalkingMaps.lua")
dofile("addon/QuestRelay_Guide/Profile.lua")
dofile("addon/QuestRelay_Guide/Trainers.lua")
dofile("addon/QuestRelay_Guide/UI.lua")
do
  local original, originalCharacter = QuestRelayDB, QuestRelayCharacterDB
  QuestRelayDB, QuestRelayCharacterDB = {}, nil
  QuestRelay:InitDB()
  assert(QuestRelayDB.settings.autoRepair == false, "fresh profiles leave repairs to the player until they opt in")
  assert(QuestRelayDB.settings.compassWidth == 460 and QuestRelayDB.settings.compassFontFace == "auto"
    and QuestRelayDB.settings.compassFontSize == 13, "fresh profiles get the default compass appearance")
  for _, case in ipairs({ { 0.85, 11 }, { 1.2, 16 } }) do
    QuestRelayDB, QuestRelayCharacterDB = { settings = { compassTextScale = case[1] } }, nil
    QuestRelay:InitDB()
    assert(QuestRelayDB.settings.compassFontSize == case[2], "upgrading preserves the previous headline size")
  end
  QuestRelayDB.settings.compassFontSize = 19
  QuestRelay:InitDB()
  assert(QuestRelay:CompassFontSize() == 19, "an existing font size takes priority over the legacy scale")
  for _, case in ipairs({ { 300, 4, 360, 9 }, { 423, 17.7, 420, 18 }, { 750, 26, 700, 22 }, { "bad", "bad", 460, 13 } }) do
    QuestRelayDB.settings.compassWidth, QuestRelayDB.settings.compassFontSize = case[1], case[2]
    assert(QuestRelay:CompassWidth() == case[3] and QuestRelay:CompassFontSize() == case[4], "renderable width and size for saved profiles")
  end
  QuestRelayDB, QuestRelayCharacterDB = original, originalCharacter
end
local guide = { id = "test", name = "Badlands route", startLevel = 42 }
local fly = { id = "s1", kind = "fly", title = "Fly to Booty Bay", detail = "From Kargath · about 6 min", zoneName = "Badlands" }
local collect = { id = "s2", kind = "collect", title = "Collect Crag Coyote Fangs ×10", quest = 1, questName = "Badlands Reagent Run", zoneName = "Badlands" }
local quests = { { questID = 1, title = collect.questName } }
local live = {
  { { text = "Crag Coyote Fangs", numFulfilled = 6, numRequired = 10 }, { text = "Rock Elemental Shard", numFulfilled = 0, numRequired = 5 } },
  { { text = "Buzzard Gizzard", numFulfilled = 2, numRequired = 5 } },
}
C_QuestLog = {
  GetNumQuestLogEntries = function() return #quests end,
  GetInfo = function(i) return quests[i] end,
  GetQuestObjectives = function(id) return live[id] end,
}
local step = fly
function QuestRelay:GetGuide() return guide end
do
  local progress, chat = QuestRelayDB.progress, DEFAULT_CHAT_FRAME
  guide.steps = { fly, collect }
  QuestRelayDB.progress = { test = { done = {} } }
  DEFAULT_CHAT_FRAME = { AddMessage = function() end }
  QuestRelay:ShowUI()
  local controls = QuestRelay.Buttons
  assert(controls.next:IsVisible() and controls.prev:IsVisible() and controls.done:IsVisible(), "route controls are always in reach")
  controls.next:RunScript("OnClick")
  assert(QuestRelay:CurrentStep() == collect and not QuestRelay:IsDone(fly.id), "Next browses without marking the skipped step")
  controls.prev:RunScript("OnClick")
  assert(QuestRelay:CurrentStep() == fly and QuestRelay:IsBrowsing(), "Previous returns to the earlier step")
  controls.done:RunScript("OnClick")
  assert(QuestRelay:CurrentStep() == collect and QuestRelay:IsDone(fly.id) and not QuestRelay:IsBrowsing(),
    "Mark done records the chosen step and resumes tracking the next unfinished one")
  local savedPlates, savedTarget, savedName = C_NamePlate, TargetFrame, UnitName
  local savedIndex = C_QuestLog.GetLogIndexForQuestID
  local giver = { id="giver", kind="accept", quest=2, questName="New task", title="Accept New task", npcName="Giver" }
  local receiver = { id="receiver", kind="turnin", quest=1, questName=collect.questName, title="Turn in the fangs", npcName="Receiver" }
  guide.steps = { giver, receiver }
  QuestRelayDB.progress = { test = { done = {} } }
  local plates = { nameplate1=CreateFrame("Frame"), nameplate2=CreateFrame("Frame") }
  C_NamePlate = { GetNamePlateForUnit=function(unit) return plates[unit] end }
  TargetFrame = CreateFrame("Frame")
  function UnitName(unit)
    if unit == "nameplate1" or unit == "target" then return "Giver" end
    if unit == "nameplate2" then return "Receiver" end
  end
  C_QuestLog.GetLogIndexForQuestID = function(id) if id == 1 then return 1 end end
  local function marked(frame) return frame.questRelayMarker and frame.questRelayMarker.diamond:IsVisible() or false end
  local function checkMarkers(giving, receiving)
    assert(marked(plates.nameplate1) == giving and marked(TargetFrame) == giving and marked(plates.nameplate2) == receiving,
      "only the currently displayed step should mark its NPC and target")
  end
  QuestRelay:RefreshAll()
  checkMarkers(true, false)
  controls.next:RunScript("OnClick"); checkMarkers(false, true)
  controls.prev:RunScript("OnClick"); checkMarkers(true, false)
  controls.done:RunScript("OnClick"); checkMarkers(false, true)
  controls.prev:RunScript("OnClick"); checkMarkers(true, false)
  assert(QuestRelay:IsDone(giver.id), "returning to a marker must leave manual completion intact")
  controls.next:RunScript("OnClick"); checkMarkers(false, true)
  controls.done:RunScript("OnClick"); checkMarkers(false, false)
  controls.prev:RunScript("OnClick")
  assert(QuestRelay:CurrentStep() == receiver and QuestRelay:IsBrowsing(), "Previous can review the final step from Guide complete")
  checkMarkers(false, true)
  controls.next:RunScript("OnClick"); checkMarkers(false, false)
  assert(not QuestRelay:CurrentStep() and QuestRelay:Progress() == 2, "Next returns to Guide complete without changing progress")
  C_QuestLog.GetLogIndexForQuestID = function(id) if id == 2 then return 1 end end
  controls.prev:RunScript("OnClick"); checkMarkers(false, false)
  controls.prev:RunScript("OnClick"); checkMarkers(false, false)
  C_NamePlate, TargetFrame, UnitName = savedPlates, savedTarget, savedName
  C_QuestLog.GetLogIndexForQuestID = savedIndex
  guide.steps, QuestRelayDB.progress, DEFAULT_CHAT_FRAME = nil, progress, chat
end
function QuestRelay:CurrentStep() return step end
function QuestRelay:Progress() return 0, 5 end
function QuestRelay:StepIndex() return 1 end
function QuestRelay:DistanceTo() return nil end
function QuestRelay:NextSteps() return step and { { id = "next", title = "Visit the auction house" } } or {} end
function QuestRelay:SetCurrent(id) self.jumped = id end

do
  local savedGuid, savedName, savedSplit = UnitGUID, UnitName, strsplit
  local guid = "Creature-0-1-2-3-255898-ABC"
  function UnitGUID() return guid end
  function UnitName() return "Murloc Oracle" end
  function strsplit(_, value)
    local parts = {}
    for field in value:gmatch("[^-]+") do parts[#parts+1] = field end
    return unpack(parts)
  end
  step = {id="hunter",kind="kill",npc=517,npcName="Murloc Oracle"}
  assert(not QuestRelay:NpcMarkerKind("target"), "a different Murloc Oracle entry cannot earn this kill credit")
  guid = "Creature-0-1-2-3-517-ABC"
  assert(QuestRelay:NpcMarkerKind("target") == "kill")
  guid = "Player-1-ABC"
  assert(not QuestRelay:NpcMarkerKind("target"), "a player's name cannot identify a quest NPC")
  guid = nil
  assert(QuestRelay:NpcMarkerKind("target") == "kill", "old clients can identify NPCs by name")
  step = {id="legacy-hunter",kind="kill",npcName="Murloc Oracle"}
  guid = "Creature-0-1-2-3-517-ABC"
  assert(QuestRelay:NpcMarkerKind("target") == "kill", "old guides can still match a name-only target")
  guid = "Creature-0-1-2-3-674-ABC"
  step = {id="s83",kind="collect",npc=674,npcName="Venture Co. Strip Miner",
    detail="Loot from Venture Co. Strip Miner · Quest: Venture Company Mining"}
  assert(QuestRelay:NpcMarkerKind("target") == "collect", "show the mob that drops the tracked quest item")
  guid = "Creature-0-1-2-3-14492-ABC"
  assert(not QuestRelay:NpcMarkerKind("target"), "the superseded rare mob is not the marked loot target")
  guid = "Creature-0-1-2-3-674-ABC"
  for _, detail in ipairs({"For Quest A and Quest B · Loot from Venture Co. Strip Miner",
                           "For Quest A and Quest B · Use the pick · Loot from Venture Co. Strip Miner · Drop rate estimated"}) do
    step = {id=detail,kind="collect",npc=674,npcName="Venture Co. Strip Miner",detail=detail}
    assert(QuestRelay:NpcMarkerKind("target") == "collect", "a batched loot step can share one marked mob")
  end
  for _, detail in ipairs({"Use the quest item", "Buy from a vendor", "Loot from another mob or Venture Co. Strip Miner · Quest: Farm",
                           "For two quests · Loot from Venture Co. Strip Miner or another mob", "For two quests · Skin Venture Co. Strip Miner"}) do
    step = {id=detail,kind="collect",npc=674,npcName="Venture Co. Strip Miner",detail=detail}
    assert(not QuestRelay:NpcMarkerKind("target"), "without an objective ID, only the explicit single-creature loot source gets marked")
  end
  -- The combined Dizzy's Eye/Snuff stop survives handing in Keep An Eye Out first.
  local oldCompleted = C_QuestLog.IsQuestFlaggedCompleted
  C_QuestLog.IsQuestFlaggedCompleted = function(id) return id == 576 end
  quests[2] = {questID=587, title="Up to Snuff"}
  live[587] = {{text="Snuff", numFulfilled=7, numRequired=15}}
  step = {id="shared-raider", kind="collect", npc=1561, npcName="Bloodsail Raider",
    title="Collect Dizzy's Eye ×1 and Snuff ×15", quest=576, questName="Keep An Eye Out",
    detail="For Keep An Eye Out and Up to Snuff · Loot from Bloodsail Raider",
    objectives={{quest=576,index=1,name="Dizzy's Eye"}, {quest=587,index=1,name="Snuff"}}}
  guid = "Creature-0-1-2-3-1561-ABC"
  assert(QuestRelay:NpcMarkerKind("target") == "collect", "keep the shared loot source marked while Snuff is still needed")
  guid = "Creature-0-1-2-3-1562-ABC"
  assert(not QuestRelay:NpcMarkerKind("target"), "changing target must not transfer the shared farm's marker")
  guid = "Creature-0-1-2-3-1561-DEF"
  live[587][1].numFulfilled = 15
  QuestRelay:InvalidateNpcMarkers()
  assert(not QuestRelay:NpcMarkerKind("target"), "stop highlighting the mob once the remaining loot has actual credit")
  quests[2], live[587], C_QuestLog.IsQuestFlaggedCompleted = nil, nil, oldCompleted

  -- Installed guides have quest/index/name refs, and no single NPC for this stop.
  step = {id="s120", kind="kill", quest=1690, questName="Wastewander Justice", npc=0, npcName="",
    title="Kill Wastewander Bandit and Thief ×10 · collect Wastewander Water Pouch ×5",
    detail="For Slake That Thirst and Wastewander Justice · collect Wastewander Water Pouch ×5 while here",
    objectives={{quest=1690,index=1,name="Wastewander Bandit"}, {quest=1690,index=2,name="Wastewander Thief"},
                {quest=379,index=1,name="Wastewander Water Pouch"}}}
  quests[2], quests[3] = {questID=1690, title="Wastewander Justice"}, {questID=379, title="Slake That Thirst"}
  live[1690] = {{text="Wastewander Bandit slain", type="monster", numFulfilled=3, numRequired=10},
                {text="Wastewander Thief slain", type="monster", numFulfilled=4, numRequired=10}}
  live[379] = {{text="Wastewander Water Pouch", type="item", numFulfilled=4, numRequired=5}}
  local savedPlates, savedTarget = C_NamePlate, TargetFrame
  local bandit, thief, basilisk = {5618, "Wastewander Bandit"}, {5616, "Wastewander Thief"}, {5419, "Glasshide Basilisk"}
  local units = {nameplate1=bandit, nameplate2=thief, nameplate3=basilisk, target=thief}
  local plates = {nameplate1=CreateFrame("Frame"), nameplate2=CreateFrame("Frame"), nameplate3=CreateFrame("Frame")}
  C_NamePlate = { GetNamePlateForUnit = function(unit) return plates[unit] end }
  TargetFrame = CreateFrame("Frame")
  function UnitName(unit) return units[unit][2] end
  function UnitGUID(unit) return "Creature-0-1-2-3-" .. units[unit][1] .. "-ABC" end
  local function marked(frame) return frame.questRelayMarker and frame.questRelayMarker.diamond:IsVisible() end
  local function updateQuestCredit()
    QuestRelay:InvalidateNpcMarkers()
    QuestRelay:RefreshNpcMarkers()
  end
  QuestRelay:UpdateNpcMarker("nameplate1")
  assert(marked(plates.nameplate1), "show the blue diamond when an unfinished Bandit's nameplate appears")
  QuestRelay:RefreshNpcMarkers()
  assert(marked(plates.nameplate2) and marked(TargetFrame), "also mark the Thief nameplate and target frame")
  assert(not marked(plates.nameplate3), "nearby unrelated creatures get no quest diamond")
  units.target = {999, "Wastewander Water Pouch"}
  QuestRelay:RefreshNpcMarkers()
  assert(not marked(TargetFrame), "a named item objective is never itself a creature to mark")
  units.target = {999, "Wastewander Bandit"}
  QuestRelay:RefreshNpcMarkers()
  assert(not marked(TargetFrame), "a different creature entry with the same name cannot earn this credit")
  units.target = bandit
  live[1690][1].numFulfilled, live[1690][2].numFulfilled = 10, 10
  updateQuestCredit()
  assert(marked(plates.nameplate1) and marked(plates.nameplate2) and marked(TargetFrame),
    "both creatures also drop the pouch and stay marked after their kill objectives finish")
  quests[2], quests[3] = quests[3], nil
  C_QuestLog.IsQuestFlaggedCompleted = function(id) return id == 1690 end
  updateQuestCredit()
  assert(marked(plates.nameplate1) and marked(plates.nameplate2),
    "handing in Wastewander Justice first still leaves both pouch sources marked")
  live[379][1].numFulfilled = 5
  updateQuestCredit()
  assert(not marked(plates.nameplate1) and not marked(plates.nameplate2) and not marked(TargetFrame),
    "credit for the final pouch clears both diamonds")
  -- A player who finished the pouches first still needs the remaining Thieves.
  quests[3] = {questID=1690, title="Wastewander Justice"}
  C_QuestLog.IsQuestFlaggedCompleted = oldCompleted
  live[1690][2].numFulfilled = 4
  live[1690][1], live[1690][2] = live[1690][2], live[1690][1]
  updateQuestCredit()
  assert(not marked(plates.nameplate1) and not marked(TargetFrame) and marked(plates.nameplate2),
    "only unfinished Thieves stay marked even when live and saved objective order differ")
  step = fly
  QuestRelay:RefreshNpcMarkers()
  assert(not marked(plates.nameplate2), "switching to the next step clears the old Thief marker")
  quests[2], quests[3], live[1690], live[379] = nil, nil, nil, nil

  local function expectMarker(id, name, kind)
    units.target = {id, name}
    local actual = QuestRelay:NpcMarkerKind("target")
    assert(actual == kind, ("%s (%d) on %s: expected %s, got %s"):format(name, id, step.title, tostring(kind), tostring(actual)))
  end

  -- The Ranger Lord's Behest has separate route steps in the same camp.
  step = {id="s66", kind="kill", zone=139, quest=6133, questName="The Ranger Lord's Behest",
    npc=8565, npcName="Pathstrider", title="Kill Pathstrider ×8",
    objectives={{quest=6133, index=1, name="Pathstrider"}}}
  quests[2] = {questID=6133, title=step.questName}
  live[6133] = {
    {text="Pathstrider slain", type="monster", numFulfilled=1, numRequired=8},
    {text="Ranger slain", type="monster", numFulfilled=4, numRequired=8},
    {text="Woodsman slain", type="monster", numFulfilled=6, numRequired=8},
    {text="Quel'Thalas Registry", type="item", numFulfilled=0, numRequired=1},
  }
  units.nameplate1, units.nameplate2, units.nameplate3 = {8565,"Pathstrider"}, {8564,"Ranger"}, {8563,"Woodsman"}
  units.target = units.nameplate3
  updateQuestCredit()
  assert(marked(plates.nameplate3) and marked(TargetFrame), "Woodsman at 6/8 needs a diamond during the Pathstrider step")
  assert(marked(plates.nameplate1) and marked(plates.nameplate2), "all unfinished kills on the same quest should be marked")
  expectMarker(999, "Woodsman", nil)
  expectMarker(999, "Quel'Thalas Registry", nil)
  expectMarker(5618, "Wastewander Bandit", nil)
  local focused, other = QuestRelay:CompassObjectives(step)
  assert(#focused == 1 and focused[1].ref.index == 1 and #other == 3, "extra diamonds must not change step completion")
  live[6133][2], live[6133][3] = live[6133][3], live[6133][2]
  live[6133][2].numFulfilled, live[6133][2].finished = 8, false
  units.target = units.nameplate3
  updateQuestCredit()
  assert(not marked(plates.nameplate3) and not marked(TargetFrame) and marked(plates.nameplate2),
    "8/8 removes only Woodsman, even after live objectives change order")
  live[6133][2].numFulfilled, live[6133][3].finished = 6, true
  live[6133][1].numFulfilled = 8
  updateQuestCredit()
  assert(not marked(plates.nameplate1) and not marked(plates.nameplate2) and marked(plates.nameplate3),
    "the remaining Woodsman must not inherit the primary NPC or its progress")
  live[6133][2].type = "item"
  updateQuestCredit()
  assert(not marked(plates.nameplate3), "a similarly named item is not a kill target")
  live[6133][2].type = "monster"
  C_QuestLog.IsQuestFlaggedCompleted = function(id) return id == 6133 end
  updateQuestCredit()
  assert(not marked(plates.nameplate3), "turned-in quests cannot keep other markers")
  C_QuestLog.IsQuestFlaggedCompleted = oldCompleted
  step = {id="s69", kind="collect", zone=139, quest=6133, questName=step.questName,
    title="Collect Quel'Thalas Registry", detail="Gather from Quel'Thalas Registry",
    objectives={{quest=6133, index=4, name="Quel'Thalas Registry"}}}
  QuestRelay:UpdateNpcMarker("nameplate3")
  assert(marked(plates.nameplate3), "a newly visible Woodsman still counts while collecting the registry")
  step = fly
  QuestRelay:RefreshNpcMarkers()
  assert(not marked(plates.nameplate3), "leaving the quest clears secondary diamonds")
  quests[2], live[6133] = nil, nil
  units.nameplate1, units.nameplate2, units.nameplate3 = bandit, thief, basilisk

  dofile("addon/QuestRelay_Guide/DungeonData.lua")
  -- The compass also shows pending kills while exploring, using an item or talking.
  for _, case in ipairs({
    {"explore", 287, "Frostmane Hold", 2, nil, 1123, "Frostmane Headhunter"},
    {"use", 98386, "Alther's Mill", 2, "Tarantula Egg destroyed", 505, "Greater Tarantula"},
    {"talk", 92693, "Standing Our Ground", 1, "Aamelia Windfield", 252863, "Ferauu the Bludgeon", 252800},
  }) do
    local kind, quest, title, index, name, id, mob, npc = unpack(case, 1, 8)
    step = {id=kind, kind=kind, quest=quest, questName=title, title=title, npc=npc, npcName=name,
      objectives={{quest=quest,index=index,name=name}}}
    quests[2] = {questID=quest,title=title}
    live[quest] = {{text=mob.." slain",type="monster",numFulfilled=0,numRequired=1},
                   {text=name or "Fully explore Frostmane Hold",type=kind}}
    expectMarker(id, mob, "kill")
    live[quest][1].finished = true
    QuestRelay:InvalidateNpcMarkers()
    expectMarker(id, mob, nil)
    if npc then expectMarker(npc, name, "talk") end
    quests[2], live[quest] = nil, nil
  end

  step = {id="bluegill", kind="kill", zone=11, quest=279, questName="Claws from the Deep",
    npc=1024, npcName="Bluegill Murloc", title="Kill Bluegill Murloc ×12",
    objectives={{quest=279,index=1,name="Bluegill Murloc"}}}
  quests[2] = {questID=279,title=step.questName}
  live[279] = {{text="Gobbler's Head",type="item",numFulfilled=0,numRequired=1},
               {text="Bluegill Murloc slain",type="monster",numFulfilled=8,numRequired=12}}
  expectMarker(1259, "Gobbler", "collect")
  expectMarker(1024, "Bluegill Murloc", "kill")
  assert(QuestRelay:NpcMarkerIndex().watchesBags)
  step.zone = 40
  QuestRelay:InvalidateNpcMarkers()
  expectMarker(1259, "Gobbler", nil)
  step.zone, live[279][1].numFulfilled = 11, 1
  QuestRelay:InvalidateNpcMarkers()
  expectMarker(1259, "Gobbler", nil)
  expectMarker(1024, "Bluegill Murloc", "kill")
  quests[2], live[279] = nil, nil

  -- Activating and then killing the robot can share the same label. When
  -- neither row is focused, the explicit step NPC must not outlive its kill.
  step = {id="robot", kind="kill", quest=2078, questName="Gyromast's Revenge", npc=6669,
    npcName="The Threshwackonator 4100", title="Defeat the hostile Threshwackonator at Gelkak",
    objectives={{quest=2078,index=1,name="The Threshwackonator 4100"}}}
  quests[2] = {questID=2078,title=step.questName}
  live[2078] = {{text=step.npcName,type="use"}, {text=step.npcName.." slain",type="monster",finished=true}}
  expectMarker(6669, step.npcName, nil)
  quests[2], live[2078] = nil, nil

  local binding = {kind="item", label="Bindings of the Windseeker"}
  assert(not QuestRelay:LiveObjectiveMarkerTarget(7786, binding), "an ambiguous item name cannot identify a drop")
  binding.identity = QuestRelay.ObjectiveIdentities[7786][3]
  assert(QuestRelay:LiveObjectiveMarkerTarget(7786, binding).item == 18563)

  -- Only objectives due in this wing appear on the dungeon compass.
  units.player = {0,"Test"}
  step = {id="cathedral", kind="dungeon", title="Run Scarlet Monastery Cathedral", dungeonId=189305, zone=85,
    rewards={{id=1048}}, objectives={{quest=1048,index=1,name="High Inquisitor Whitemane"},
                                   {quest=1048,index=2,name="Scarlet Commander Mograine"}}}
  quests[2] = {questID=1048,title="Into The Scarlet Monastery"}
  live[1048] = {{text="Herod slain",type="monster",finished=false},
                {text="Scarlet Commander Mograine slain",type="monster",finished=false},
                {text="High Inquisitor Whitemane slain",type="monster",finished=false}}
  expectMarker(3977, "High Inquisitor Whitemane", "kill")
  expectMarker(3976, "Scarlet Commander Mograine", "kill")
  expectMarker(3975, "Herod", nil)
  live[1048][2].finished = true
  QuestRelay:InvalidateNpcMarkers()
  expectMarker(3976, "Scarlet Commander Mograine", nil)
  expectMarker(3977, "High Inquisitor Whitemane", "kill")
  step = {id="temple", kind="dungeon", title="Run The Temple of Atal'Hakkar", dungeonId=1477, zone=8,
    rewards={{id=1446}}}
  quests[2] = {questID=1446,title="Jammal'an the Prophet"}
  live[1446] = {{text="Head of Jammal'an",type="item",numFulfilled=0,numRequired=1}}
  expectMarker(5710, "Jammal'an the Prophet", "collect")
  step = {id="naxx", kind="dungeon", title="Run Naxxramas", dungeonId=3456, zone=139,
    rewards={{id=9036}}, objectives={{quest=9036,index=1,name="Desecrated Legplates"},
                                    {quest=9036,index=2,name="Wartorn Plate Scrap"}}}
  quests[2] = {questID=9036,title="Dreadnaught Legplates"}
  live[9036] = {{text="Desecrated Legplates",type="item",numFulfilled=0,numRequired=1},
                {text="Wartorn Plate Scrap",type="item",numFulfilled=20,numRequired=20}}
  expectMarker(16011, "Loatheb", "collect")
  expectMarker(15976, "Venom Stalker", nil)
  assert(not QuestRelay:DungeonRunQuestsComplete(step), "raid markers cannot certify a raid clear")
  quests[2], live[1048], live[1446], live[9036], units.player = nil, nil, nil, nil, nil

  local bind = {id="s2239", kind="hearth", zone=1497, zoneName="Undercity", x=67.74, y=37.89,
    title="Set hearthstone: Undercity", detail="Bind at the inn in Tirisfal Glades, then return to the route",
    npc=0, npcName=""}
  step = bind
  units.nameplate1 = {6741, "Innkeeper Norman"}
  expectMarker(6741, "Innkeeper Norman", "talk")
  QuestRelay:RefreshNpcMarkers()
  assert(marked(plates.nameplate1) and marked(TargetFrame) and not marked(plates.nameplate2))
  expectMarker(999, "Innkeeper Norman", nil)
  assert(QuestRelay:DisplayStepDetail(bind) == "Speak to Innkeeper Norman in Undercity, then return to the route")
  for _, title in ipairs({"Hearth to Undercity", "Wait for your Hearthstone"}) do
    step = {id=title, kind="hearth", zone=1497, x=bind.x, y=bind.y, title=title}
    QuestRelay:RefreshNpcMarkers()
    assert(not marked(plates.nameplate1), "using or waiting for a stone never marks an innkeeper")
  end
  step = bind
  QuestRelay:RefreshNpcMarkers()
  assert(marked(plates.nameplate1), "returning to the bind step restores the marker")
  step = {id="unknown", kind="hearth", zone=1497, x=66, y=38, title=bind.title}
  expectMarker(6741, "Innkeeper Norman", nil)
  step.detail = "Bind with a visiting innkeeper in Undercity, then return to the route"
  assert(QuestRelay:DisplayStepDetail(step) == step.detail, "keep existing directions when the inn is unknown")
  step = {id="explicit", kind="hearth", title="Set hearthstone: Cenarion Hold", npc=15174, npcName="Calandrath"}
  expectMarker(15174, "Calandrath", "talk")
  assert(QuestRelay:DisplayStepDetail(step):find("Speak to Calandrath", 1, true))
  step.detail = "My own instructions"
  assert(QuestRelay:DisplayStepDetail(step) == step.detail)
  units.nameplate1 = bandit
  -- A saved Hinterlands stop names the Skylord even though other gryphons
  -- drop the feathers still needed after the owlbeasts and plume are done.
  step = {id="s94", kind="kill", zone=47, quest=7829, questName="Hunt the Savages", npc=0,
    title="Kill Savage Owlbeast ×20 · Collect Long Elegant Feather ×10 and Skylord Plume ×1",
    detail="For Another Message to the Wildhammer and Hunt the Savages and Avenging the Fallen · Loot from Razorbeak Skylord",
    objectives={{quest=7829,index=1,name="Savage Owlbeast"}, {quest=7842,index=1,name="Long Elegant Feather"},
                {quest=7830,index=1,name="Skylord Plume"}}}
  quests[2], quests[3], quests[4] = {questID=7829,title=step.questName},
    {questID=7842,title="Another Message to the Wildhammer"}, {questID=7830,title="Avenging the Fallen"}
  live[7829] = {{text="Savage Owlbeast slain",type="monster",numFulfilled=20,numRequired=20}}
  live[7842] = {{text="Long Elegant Feather",type="item",numFulfilled=7,numRequired=10}}
  live[7830] = {{text="Skylord Plume",type="item",numFulfilled=1,numRequired=1}}
  units.nameplate1, units.nameplate2, units.nameplate3 = {2658,"Razorbeak Gryphon"}, {2659,"Razorbeak Skylord"}, {2929,"Savage Owlbeast"}
  units.target = units.nameplate1
  updateQuestCredit()
  assert(marked(plates.nameplate1) and marked(TargetFrame), "the alternative Razorbeak Gryphon gets a feather diamond at 7/10")
  assert(marked(plates.nameplate2) and not marked(plates.nameplate3), "the Skylord also drops feathers; the finished owlbeast does not")
  expectMarker(999, "Razorbeak Gryphon", nil)
  expectMarker(2474, "Kurdros", nil) -- a feather source in Hillsbrad
  local canAttack = UnitCanAttack
  UnitCanAttack = function() return false end
  expectMarker(2657, "Trained Razorbeak", nil)
  UnitCanAttack = canAttack
  live[7842][1].numFulfilled, live[7830][1].numFulfilled = 10, 0
  updateQuestCredit()
  assert(not marked(plates.nameplate1) and marked(plates.nameplate2), "only the Skylord remains for the missing plume")
  live[7830][1].numFulfilled = 1
  updateQuestCredit()
  assert(not marked(plates.nameplate2), "all loot diamonds clear when both items are complete")
  quests[2], quests[3], quests[4], live[7829], live[7842], live[7830] = nil, nil, nil, nil, nil, nil

  -- At this stop the head drops from a third creature with no kill counter.
  step = {id="s17", kind="kill", quest=679, questName="Call to Arms", npc=0,
    title="Kill Boulderfist Shaman ×15 and Lord ×10 · Collect Or'Kalar's Head ×1",
    detail="For Call to Arms and The Real Threat · Loot from Or'Kalar",
    objectives={{quest=679,index=1,name="Boulderfist Shaman"}, {quest=679,index=2,name="Boulderfist Lord"},
                {quest=680,index=1,name="Or'Kalar's Head"}}}
  quests[2], quests[3] = {questID=679,title="Call to Arms"}, {questID=680,title="The Real Threat"}
  live[679] = {{text="Boulderfist Shaman slain",type="monster",numFulfilled=15,numRequired=15},
               {text="Boulderfist Lord slain",type="monster",numFulfilled=8,numRequired=10}}
  live[680] = {{text="Or'Kalar's Head",type="item",numFulfilled=0,numRequired=1}}
  expectMarker(2570, "Boulderfist Shaman", nil)
  expectMarker(2571, "Boulderfist Lord", "kill")
  expectMarker(2773, "Or'Kalar", "collect")
  live[680][1].numFulfilled = 1
  QuestRelay:InvalidateNpcMarkers()
  expectMarker(2773, "Or'Kalar", nil)
  expectMarker(2571, "Boulderfist Lord", "kill")
  quests[3], live[679], live[680] = nil, nil, nil

  step = {id="s317",kind="collect",quest=8365,questName="Pirate Hats Ahoy!",npc=0,
    title="Collect Southsea Pirate Hat ×20",detail="Loot from Southsea Freebooter or Southsea Pirate · Quest: Pirate Hats Ahoy!",
    objectives={{quest=8365,index=1,name="Southsea Pirate Hat"}}}
  quests[2] = {questID=8365,title=step.questName}
  live[8365] = {{text="Southsea Pirate Hat",type="item",numFulfilled=12,numRequired=20}}
  expectMarker(7856, "Southsea Freebooter", "collect")
  expectMarker(7855, "Southsea Pirate", "collect")
  expectMarker(999, "Southsea Pirate", nil)
  expectMarker(7858, "Southsea Swashbuckler", nil)
  step.zone, step.npc, step.npcName = 440, 7855, "Southsea Pirate"
  step.detail = "Loot from Southsea Pirate · Quest: Pirate Hats Ahoy!"
  QuestRelay:InvalidateNpcMarkers()
  expectMarker(7858, "Southsea Swashbuckler", "collect")
  live[8365][1].numFulfilled = 20
  QuestRelay:InvalidateNpcMarkers()
  expectMarker(7855, "Southsea Pirate", nil)
  live[8365][1].numFulfilled = 0
  for _, detail in ipairs({"Gather from Southsea Pirate", "Skin Southsea Pirate", "Possible loot from Southsea Pirate"}) do
    step.detail = detail
    QuestRelay:InvalidateNpcMarkers()
    expectMarker(7855, "Southsea Pirate", nil)
  end
  quests[2], live[8365] = nil, nil

  -- An observed quest drop can be missing from the ordinary item drop table.
  step = {id="magic-dust",kind="collect",quest=8251,questName="Magic Dust",npc=0,
    title="Collect Glittering Dust ×10",detail="Loot from Blood Elf Defender · Quest: Magic Dust",
    objectives={{quest=8251,index=1,name="Glittering Dust"}}}
  quests[2] = {questID=8251,title=step.questName}
  live[8251] = {{text="Glittering Dust",type="item",numFulfilled=3,numRequired=10}}
  expectMarker(8581, "Blood Elf Defender", "collect")
  local recorded = QuestRelay.ObjectiveMarkerTargets[8251][1]
  QuestRelay.ObjectiveMarkerTargets[8251][1] = {name=recorded.name, item=recorded.item}
  step.npc, step.npcName = 8581, "Blood Elf Defender"
  QuestRelay:InvalidateNpcMarkers()
  expectMarker(8581, "Blood Elf Defender", "collect") -- explicit source in a guide with newer loot evidence
  QuestRelay.ObjectiveMarkerTargets[8251][1] = recorded
  quests[2], live[8251] = nil, nil

  -- Repeatable batches are gathered before taking a fresh quest. They have
  -- no quest refs and use the bag target for the run, even after a past turn-in.
  local savedBagCount, bags = QuestRelay.BagItemCount, {[14047]=219, [9530]=0}
  function QuestRelay:BagItemCount(id) return bags[id] end
  C_QuestLog.IsQuestFlaggedCompleted = function(id) return id == 7837 end
  step = {id="s1087",kind="collect",quest=7837,questName="Additional Runecloth",npc=0,
    title="Collect Runecloth ×220",detail="Loot from Haunting Vision or Hungering Wraith or Wailing Death · Additional Runecloth",
    shoppingItem={id=14047,quantity=220,bagTarget=220}}
  expectMarker(4472, "Haunting Vision", "collect")
  expectMarker(1802, "Hungering Wraith", "collect")
  expectMarker(1804, "Wailing Death", "collect")
  expectMarker(7939, "Feathermoon Sentinel", nil)
  bags[14047] = 220
  QuestRelay:InvalidateNpcMarkers()
  expectMarker(1804, "Wailing Death", nil)
  C_QuestLog.IsQuestFlaggedCompleted = oldCompleted

  -- The current drop is the horn used to summon Edana. The final quest item
  -- named in the guide's objective ref comes from a different creature.
  step = {id="s532",kind="collect",quest=3062,questName="Dark Heart",npc=0,title="Collect Horn of Hatetalon",
    detail="Loot from Northspring Harpy or Northspring Roguefeather or Northspring Slayer or Northspring Windcaller · Quest: Dark Heart",
    objectives={{quest=3062,index=1,name="Edana's Dark Heart"}},shoppingItem={id=9530,bagTarget=1}}
  quests[2] = {questID=3062, title=step.questName}
  live[3062] = {{text="Edana's Dark Heart",type="item",numFulfilled=0,numRequired=1}}
  expectMarker(5362, "Northspring Harpy", "collect")
  expectMarker(8075, "Edana Hatetalon", nil)
  bags[9530] = 1
  QuestRelay:InvalidateNpcMarkers()
  expectMarker(5362, "Northspring Harpy", nil)
  quests[2], live[3062], QuestRelay.BagItemCount = nil, nil, savedBagCount

  step = {id="s6",kind="kill",quest=677,questName="Call to Arms",npc=2554,npcName="Witherbark Axe Thrower",
    title="Kill Witherbark Axe Thrower ×10",detail="Quest: Call to Arms",
    objectives={{quest=677,index=1,name="Witherbark Axe Thrower"}}}
  quests[2] = {questID=677,title=step.questName}
  live[677] = {{text="Witherbark Axe Thrower slain",type="monster",numFulfilled=9,numRequired=10},
               {text="Witherbark Witch Doctor killed: 3/10",type="monster"}}
  expectMarker(2554, "Witherbark Axe Thrower", "kill")
  expectMarker(2555, "Witherbark Witch Doctor", "kill")
  expectMarker(2556, "Witherbark Headhunter", nil)
  live[677][1].numFulfilled = 10
  QuestRelay:InvalidateNpcMarkers()
  expectMarker(2554, "Witherbark Axe Thrower", nil)
  quests[2], live[677] = nil, nil

  -- Replay every catalog kill as a separate instruction. The client may
  -- reorder its counters and report quest-specific credit text.
  for quest, targets in pairs(QuestRelay.ObjectiveMarkerTargets) do
    local counters = {}
    for _, target in pairs(targets) do
      if target.kill then
        table.insert(counters, 1, {text=target.text or target.name.." slain",type="monster",numFulfilled=0,numRequired=1})
      end
    end
    if #counters > 0 then
      local title = "Quest "..quest
      quests[2], live[quest] = {questID=quest, title=title}, counters
      for index, target in pairs(targets) do
        if target.kill then
          step = {id=quest.."-"..index, kind="kill", quest=quest, questName=title, title=title,
            npc=target.kill, npcName=target.name, objectives={{quest=quest,index=index,name=target.name}}}
          for _, mob in pairs(targets) do
            if mob.kill then expectMarker(mob.kill, mob.name, "kill") end
          end
        end
      end
      for _, counter in ipairs(counters) do counter.numFulfilled = 1 end
      QuestRelay:InvalidateNpcMarkers()
      assert(not next(QuestRelay:NpcMarkerIndex().byId), title.." kept a completed kill marker")
      quests[2], live[quest] = nil, nil
    end
  end
  step = fly
  C_NamePlate, TargetFrame = savedPlates, savedTarget
  UnitGUID, UnitName, strsplit = savedGuid, savedName, savedSplit
  QuestRelay:InvalidateNpcMarkers()
end

local function find(parent, text)
  if parent:IsVisible() then
    if parent.text == text then return parent end
    for _, child in ipairs(parent.children) do
      local match = find(child, text)
      if match then return match end
    end
  end
end
local function visible(text) return find(QuestRelay.Frame, text) end
local function click(key)
  local button = QuestRelay.Buttons[key]
  assert(button and button:IsVisible(), key .. " must be visible to click")
  button:RunScript("OnClick")
end

-- The fixed tracker regions use corner anchors. Compare their occupied rectangles
-- in tracker coordinates across scale changes, including wrapped action rows.
local function checkControls()
  local frame, regions = QuestRelay.Frame, {}
  local w, h = frame:GetWidth(), frame:GetHeight()
  assert(w * frame:GetScale() <= UIParent:GetWidth() and h * frame:GetScale() <= UIParent:GetHeight(),
    "all tracker controls fit on the screen")
  local function check(widget, key, height)
    local anchor, relative, corner, x, y = widget:GetPoint()
    assert(relative == frame and anchor == corner, key .. " anchor in the tracker")
    local ww, hh = widget:GetWidth(), height or widget:GetHeight()
    local left = anchor:find("RIGHT", 1, true) and w + x - ww or x
    local top = anchor:find("BOTTOM", 1, true) and h - y - hh or -y
    local right, bottom = left + ww, top + hh
    assert(ww > 0 and hh > 0 and left >= 0 and right <= w and top >= 0 and bottom <= h, key .. " fits inside tracker")
    for _, region in ipairs(regions) do
      assert(right <= region.left or left >= region.right or bottom <= region.top or top >= region.bottom,
        key .. " overlaps " .. region.key)
    end
    regions[#regions + 1] = { key = key, left = left, right = right, top = top, bottom = bottom }
  end
  check(QuestRelay.Card, "current step")
  for _, key in ipairs({"TitleText", "ZoneText", "CounterText"}) do
    local label = QuestRelay[key]
    if label:IsVisible() then check(label, key, label.fontSize) end
  end
  if QuestRelay.ProgressBar:IsVisible() then check(QuestRelay.ProgressBar, "route progress") end
  for key, button in pairs(QuestRelay.Buttons) do
    if button:IsVisible() then
      check(button, key)
      local label = button:GetFontString()
      assert(label and label:GetText() ~= "" and label:GetStringWidth() <= button:GetWidth(), key .. " has a readable label")
    end
  end
end

QuestRelay:CreateUI()
QuestRelay:ShowUI()
assert(not QuestRelay.Buttons.settings:IsVisible() and not QuestRelay.Buttons.profile:IsVisible(),
  "the closed tracker tools tray leaves route actions in the footer")
do
  local controls, frame = QuestRelay.Buttons, QuestRelay.Frame
  local width, height, scale = UIParent:GetWidth(), UIParent:GetHeight(), frame:GetScale()
  for _, size in ipairs({{width, height, scale}, {360, 480, 1.6}, {260, 480, 1.6}}) do
    UIParent:SetSize(size[1], size[2])
    frame:SetScale(size[3])
    QuestRelay:RefreshUI()
    for _, compact in ipairs({false, true}) do
      assert((QuestRelayDB.settings.minimal == true) == compact and controls.minimal:IsVisible() and controls.close:IsVisible(),
        "the header always exposes mode and close")
      assert(controls.prev:IsVisible() and controls.next:IsVisible() and controls.done:IsVisible(), "route actions stay visible")
      checkControls()
      click("tools")
      QuestRelay:RefreshUI()
      for _, key in ipairs({"rejoin", "dungeons", "profile", "import", "settings"}) do
        assert(controls[key]:IsVisible(), key .. " stays in the open tray during a live refresh")
      end
      checkControls()
      click("tools")
      assert(not controls.import:IsVisible() and not controls.dungeons:IsVisible(), "closing Tools hides the utilities")
      click("minimal")
    end
  end
  UIParent:SetSize(width, height)
  frame:SetScale(scale)
  click("tools")
  click("close")
  assert(not frame:IsShown(), "Close hides the tracker")
  QuestRelay.MinimapButton:RunScript("OnClick")
  assert(frame:IsShown() and not controls.settings:IsVisible(), "the minimap reopens the tracker with the tools tucked away")
end
do
  dofile("addon/QuestRelay_Guide/Rejoin.lua")
  local taxi, chat, message = UnitOnTaxi, DEFAULT_CHAT_FRAME
  UnitOnTaxi = function() return true end
  DEFAULT_CHAT_FRAME = { AddMessage = function(_, text) message = text end }
  click("tools")
  click("rejoin")
  assert(message and message:find("after landing", 1, true) and not QuestRelay.Buttons.rejoin:IsVisible(),
    "selecting Rejoin on a flight closes the tools and explains when to rejoin")
  UnitOnTaxi, DEFAULT_CHAT_FRAME = taxi, chat
end
assert(QuestRelay.Frame:GetHeight() < 215, "travel should shrink around its actual content")
assert(visible(fly.title) and visible(fly.detail), "travel instruction and boarding point")
assert(not visible("Visit the auction house"), "up next is disclosed on request")
assert(visible("Details"), "travel details control")
QuestRelay.DetailsButton:RunScript("OnClick")
assert(QuestRelay.NextLines[1]:IsVisible(), "upcoming step opens")
QuestRelay.NextLines[1]:RunScript("OnClick")
assert(QuestRelay.jumped == "next", "upcoming steps still navigate")

step = collect
QuestRelay:RefreshUI()
do
  local previous = step
  step = {id="ringo",kind="explore",quest=4491,questName="A Little Help From My Friends",title="Lead Ringo to Marshal's Refuge",
    objectives={{quest=4491,index=1,name="Lead Ringo to Marshal's Refuge"}}}
  quests[2] = {questID=4491,title=step.questName,isFailed=true}
  QuestRelay:RefreshUI()
  assert(visible("Restart A Little Help From My Friends") and not visible(step.title), "failed escort shows the recovery action")
  quests[2].isFailed = nil
  QuestRelay:RefreshUI()
  assert(visible(step.title), "retaking immediately restores the regular instruction")
  quests[2], step = nil, previous
  QuestRelay:RefreshUI()
end
local full = QuestRelay.Frame:GetHeight()
for _, minimal in ipairs({false, true}) do
  QuestRelay:SetMinimal(minimal)
  local label, count = visible("Collect Crag Coyote Fangs"), visible("6/10")
  assert(label and count, "focused label and count in both modes")
  assert(label:GetParent() == count:GetParent() and label.points[1][5] == count.points[1][5], "count aligned to its objective")
  assert(not visible("Rock Elemental Shard"), "unrelated row collapsed")
  if minimal then assert(QuestRelay.Frame:GetHeight() < full, "minimal mode keeps a smaller header") end
  QuestRelay.DetailsButton:RunScript("OnClick")
  assert(visible("Rock Elemental Shard") and visible("0/5"), "other objective remains accessible")
  live[1][1].numFulfilled = 7
  QuestRelay:RefreshUI()
  assert(visible("7/10") and visible("Rock Elemental Shard"), "live progress preserves open disclosure")
  live[1][1].numFulfilled = 6
  QuestRelay.DetailsButton:RunScript("OnClick")
end

collect.title = "Collect fangs and gizzards"
collect.objectives = { { quest = 1, index = 1, name = "Crag Coyote Fangs" }, { quest = 2, index = 1, name = "Buzzard Gizzard" } }
QuestRelay:RefreshUI()
assert(visible("Crag Coyote Fangs") and visible("6/10"), "a partial batch count labels the known objective, not the whole batch")
quests[2] = { questID = 2, title = "Other errand" }
QuestRelay:RefreshUI()
assert(visible("Badlands Reagent Run · Crag Coyote Fangs") and visible("Other errand · Buzzard Gizzard"), "batch rows identify their quests")
assert(visible("6/10") and visible("2/5"), "each batch objective keeps its own total")
quests[2] = nil
live[1][1].numFulfilled = nil
QuestRelay:RefreshUI()
assert(not visible("0/10") and not QuestRelay.ObjectiveBar:IsShown(), "unknown counts never become zero-filled progress")

do
  local before = QuestRelayDB.progress
  QuestRelayDB.progress = {test = {done = {}}}
  step = { id = "camp", kind = "reputation", title = "Farm the camp", killTargets = {} }
  for i = 1, 10 do step.killTargets[i] = {npc = 1000 + i, name = "Camp mob " .. i, count = i} end
  UIParent:SetHeight(480)
  QuestRelay.Frame:SetScale(1.6)
  QuestRelay:RefreshUI()
  local range = QuestRelay.TrackerScroll:GetVerticalScrollRange()
  assert(range > 0 and QuestRelay.Frame:GetHeight() * QuestRelay.Frame:GetScale() <= UIParent:GetHeight(), "ten species fit a small tracker viewport")
  QuestRelay.TrackerScroll:SetVerticalScroll(range)
  local last = QuestRelay.TrackerRows[10]
  assert(last.label.text == "Camp mob 10" and last.count.text == "0/10", "each camp species keeps its own tracker row")
  local bottom = -select(5, last.label:GetPoint()) + last.label:GetHeight()
  assert(bottom - range <= QuestRelay.TrackerScroll:GetHeight() + 1, "the full final target remains reachable")
  local liveFarm, current = QuestRelay.ReputationFarmProgress, -1
  step.reputationTarget = { faction = 87, name = "Bloodsail Buccaneers", points = 0 }
  function QuestRelay:ReputationFarmProgress(s)
    if s.reputationTarget then return current, s.reputationTarget.points, s.reputationTarget.name end
  end
  QuestRelay:RefreshUI()
  assert(visible("Bloodsail Buccaneers · 1 rep left · Unfriendly 2,999 to Neutral") and visible("Camp mob 1"),
    "tracker shows live standing and the exact farm goal above the kill rows, including a target of zero")
  current = nil
  QuestRelay:RefreshUI()
  assert(visible("Bloodsail Buccaneers · Goal Neutral"), "no live reading still shows the saved target")
  step.killTargets = {
    {npc=701, name="Guard", count=1}, {npc=702, name="Scout", count=2}, {npc=703, name="Captain", count=1},
  }
  step.killGroups = {{repPerKill=2.5, npcs={701, 702}}, {repPerKill=12, npcs={703}}}
  step.detail = "Guard ×1 (2.5 rep/kill), Scout ×2 (2.5 rep/kill), Captain ×1 (12 rep/kill)."
  current = -220
  QuestRelay.TrackerExpanded = false
  QuestRelay:RefreshUI()
  assert(visible("Kill any mix") and visible("Killed") and visible("Est. kills left"),
    "mixed-rate farms label the mob, recorded kills, and estimated kills left columns")
  local oldName, oldTime = UnitName, GetTime
  UnitName, GetTime = function() return "Farmer" end, function() return 1 end
  for i = 1, 3 do QuestRelay:RecordGrindKill("Creature-0-0-0-0-701-tracker" .. i) end
  local originalWidth = UIParent:GetWidth()
  for _, screenWidth in ipairs({originalWidth, 260}) do
    UIParent:SetWidth(screenWidth)
    QuestRelay:RefreshUI()
    local previousBottom = 0
    for _, cells in ipairs({
      {"Kill any mix", "Killed", "Est. kills left"},
      {"Guard or Scout", "3", "88"},
      {"Captain", "0", "19"},
    }) do
      local label, killed, left = visible(cells[1]), visible(cells[2]), visible(cells[3])
      assert(label and killed and left, "each alternative shows its recorded kills and its own estimate")
      local lx, ly = select(4, label:GetPoint())
      local kx, ky = select(4, killed:GetPoint())
      local ex, ey = select(4, left:GetPoint())
      assert(ly == ky and ky == ey and -ly >= previousBottom, "wrapped farm rows stay below the previous row")
      assert(lx + label:GetWidth() < kx and kx + killed:GetWidth() < ex and ex + left:GetWidth() <= QuestRelay.TrackerBody:GetWidth() + 0.01,
        "the label and two counters occupy separate columns within the tracker")
      assert(kx == select(4, visible("Killed"):GetPoint()) and ex == select(4, visible("Est. kills left"):GetPoint())
        and killed:GetJustifyH() == "RIGHT" and left:GetJustifyH() == "RIGHT", "numeric columns align with their headings")
      previousBottom = -ly + math.max(label:GetStringHeight(), killed:GetStringHeight(), left:GetStringHeight())
    end
  end
  UIParent:SetWidth(originalWidth)
  QuestRelay:RefreshUI()
  assert(visible("Killed"):GetWidth() >= visible("Killed"):GetStringWidth()
    and visible("Est. kills left"):GetWidth() >= visible("Est. kills left"):GetStringWidth(),
    "headings fit on one line when the tracker has room")
  assert(not visible("0/3"), "suggested quotas stay out of the estimated counts")
  assert(not QuestRelay.StepDetail:IsShown() and QuestRelay.DetailsButton:IsShown(), "optional farm mix stays behind Details")
  QuestRelay.DetailsButton:RunScript("OnClick")
  assert(visible("Suggested mix · " .. step.detail), "the full suggested mix remains available")
  QuestRelay.DetailsButton:RunScript("OnClick")
  local firstEstimate, secondEstimate = visible("88"), visible("19")
  current = 0
  QuestRelay:RefreshUI()
  assert(firstEstimate:GetText() == "0" and secondEstimate:GetText() == "0", "a reached standing shows zero for both estimates")
  step.killTargets[4] = {npc=704, name="Patrol", count=2}
  QuestRelay:RefreshUI()
  assert(visible("Patrol (0/2)") and not visible("0/2"), "an unrated target keeps its quota out of the estimated kills column")
  UnitName, GetTime = oldName, oldTime
  step = { id="single-rate", kind="reputation", title="Farm the camp", reputationTarget=step.reputationTarget,
    killTargets={step.killTargets[1], step.killTargets[2]}, killGroups={step.killGroups[1]} }
  current = -36
  QuestRelay:RefreshUI()
  assert(visible("Guard or Scout") and visible("Killed") and visible("Est. kills left") and visible("0") and visible("15")
    and not visible("0/3"), "equal-rate targets share one live estimate and one recorded count")
  current = nil
  QuestRelay:RefreshUI()
  assert(visible("0/3") and not visible("Kill any mix") and not visible("Killed") and not visible("Est. kills left")
    and not visible("0") and not visible("3"), "unreadable standing falls back to the original shared quota")
  step.killTargets = nil
  step.npcName, step.npc, step.killTarget = "Camp mob", 1234, 5
  step.killGroups = {{repPerKill=5, npcs={1234}}}
  current = -75
  QuestRelay:RefreshUI()
  assert(visible("Kill Camp mob") and visible("0 killed · estimated 15 left"),
    "single-mob farms with a known payout show the same live estimate")
  step.killGroups = nil
  current = 15
  QuestRelay:RefreshUI()
  assert(visible("Kill Camp mob") and visible("0/5") and visible("Bloodsail Buccaneers · 0 rep left · Neutral 15 · Goal met (Neutral)"),
    "a single-mob farm retains its optional count while showing the attained target when browsing")
  QuestRelay.ReputationFarmProgress = liveFarm
  QuestRelayDB.progress = before
end

local dungeon = { id = "s3", kind = "dungeon", title = "Run Uldaman", rewards = {}, xp = 300 }
for i = 1, 40 do dungeon.rewards[i] = { id = i + 100, name = "Dungeon quest " .. i, xp = 100, money = 550 } end
step = dungeon
function QuestRelay:ShowDungeonChecklist(name) self.openedDungeon = name end
quests[2] = { questID=102, title="Dungeon quest 2" }
quests[3] = { questID=999, title="Dungeon quest 3" } -- A different quest has the same name.
QuestRelay:RefreshUI()
assert(visible("1/40 planned quests in your log"), "match the planned dungeon quests by ID")
click("tools")
assert(visible("Checklist"), "the tools tray links to this run's quest checklist")
click("dungeons")
assert(QuestRelay.openedDungeon == "Uldaman" and step == dungeon and not QuestRelay.Buttons.dungeons:IsVisible(),
  "opening this run closes the tray and keeps the active step")
quests[2], quests[3] = nil, nil
C_QuestLog.IsOnQuest = function(id) return id == 108 or id == 109 end -- Entries under a collapsed header.
QuestRelay:RefreshUI()
assert(visible("2/40 planned quests in your log"), "refresh log membership when the character's quests change")
C_QuestLog.IsOnQuest = nil
QuestRelay:SetMinimal(false)
UIParent:SetHeight(480)
QuestRelay.Frame:SetScale(1.6)
QuestRelay:RefreshUI()
QuestRelay.DetailsButton:RunScript("OnClick")
assert(QuestRelay.Frame:GetHeight() * QuestRelay.Frame:GetScale() <= UIParent:GetHeight(), "scaled tracker stays on screen")
assert(QuestRelay.TrackerScroll:GetVerticalScrollRange() > 0, "long details are scrollable")
assert(visible("Dungeon quest 40"), "last reward remains in scroll content")
quests[2] = { questID=102, title="Dungeon quest 2", isComplete=true }
quests[3] = { questID=999, title="Dungeon quest 3", isComplete=true }
QuestRelay:RefreshUI()
assert(visible("Dungeon quest 2 (done)") and visible("Dungeon quest 3"),
  "expanded dungeon details identify the finished quest by ID")
quests[2], quests[3] = nil, nil

do
  local savedLevel, savedXP, savedMax = UnitLevel, UnitXP, UnitXPMax
  local before, isDone = QuestRelay.IsDone, false
  function QuestRelay:IsDone(id) return isDone and id == step.id end
  UnitLevel = function() return 60 end
  dungeon.level = 59
  QuestRelay:RefreshUI()
  assert(visible("Dungeon quest 40") and visible("2g 20s") and visible("5s 50c") and not visible("+100 XP · 5s 50c")
    and not visible("+300 XP  ·  2g 20s"), "a live level-60 run keeps its currency but cannot earn stale summary or checklist XP")
  isDone = true
  QuestRelay:RefreshUI()
  assert(visible("+100 XP · 5s 50c"), "a completed lower-level run retains its planned payout when browsed at level 60")
  dungeon.level = 60
  QuestRelay:RefreshUI()
  assert(not visible("+100 XP · 5s 50c"), "a completed max-level run also paid zero XP")
  isDone = false
  dungeon.level = 59
  UnitLevel, UnitXP, UnitXPMax = function() return 59 end, function() return 998 end, function() return 1000 end
  QuestRelay:RefreshUI()
  assert(visible("+2 XP  ·  2g 20s") and visible("5s 50c"), "after this last dungeon combat there is no more XP to distribute")
  step = {id="wool", kind="turnin", title="Turn in: A Donation of Wool", xp=650, level=59, detail="Reward: 650 XP · Pay 3s"}
  QuestRelay:RefreshUI()
  assert(visible("+2 XP") and visible("Pay 3s"), "only two XP remain before 60; the older generated detail must preserve the fee")
  UnitLevel = function() return 60 end
  QuestRelay:RefreshUI()
  assert(not visible("+650 XP") and not visible("+2 XP") and visible("Pay 3s"), "old single hand-in loses fictitious XP only")
  dungeon.level, step, QuestRelay.IsDone = nil, dungeon, before
  UnitLevel, UnitXP, UnitXPMax = savedLevel, savedXP, savedMax
  QuestRelay:RefreshUI()
  QuestRelay.DetailsButton:RunScript("OnClick")
end

QuestRelay.TrackerScroll:RunScript("OnMouseWheel", -1)
assert(QuestRelay.TrackerScroll:GetVerticalScroll() > 0, "scroll wheel moves through reward rows")
do
  local offset = QuestRelay.TrackerScroll:GetVerticalScroll()
  click("tools")
  assert(QuestRelay.Buttons.done:IsVisible() and QuestRelay.Buttons.settings:IsVisible() and QuestRelay.TrackerExpanded,
    "opening the tray from a scrolled checklist preserves Details and exposes both action groups")
  checkControls()
  click("tools")
  assert(QuestRelay.TrackerScroll:GetVerticalScroll() == offset and visible("Dungeon quest 40"), "Tools retains the scrolled checklist")
end
local vaultDirections = "The Heart of the Mountain: Open the twelve coffer doors, defeat Doomgrip and loot the safe."
step = { id = "vault", kind = "dungeon", title = "Run Blackrock Depths",
  rewards = {{id = 4123, name = "The Heart of the Mountain"}}, detail = "1 quest: The Heart of the Mountain · " .. vaultDirections }
QuestRelay:RefreshUI()
assert(visible(vaultDirections), "instructions for an outside pickup remain visible inside the dungeon")
step.detail = "1 quest: The Heart of the Mountain"
QuestRelay:RefreshUI()
assert(not visible(step.detail), "duplicate dungeon quest list is omitted")
step = { id = "legacy-run", kind = "dungeon", title = "Run Uldaman", xp = 360 }
QuestRelay:RefreshUI()
click("tools")
assert(visible("Checklist") and visible("+360 XP") and not QuestRelay.QuestLabel:IsShown(), "an older run without rewards still opens its checklist and never claims zero planned quests")
step = { id = "s4", kind = "grind", title = "Grind to level 43", detail = "Defeat the remaining coyotes", xp = 800 }
QuestRelay:RefreshUI()
assert(visible("Dungeons") and not visible("Checklist"), "the normal dungeon picker returns on other steps")
click("dungeons")
assert(QuestRelay.openedDungeon == nil, "the general picker opens without carrying over the previous dungeon")
assert(visible(step.detail) and visible("+800 XP"), "grind guidance and XP survive the layout change")
assert(QuestRelay.TrackerScroll:GetVerticalScroll() == 0 and not visible("Dungeon quest 40"), "changing steps clears old scroll and rows")
step = nil
QuestRelay:RefreshUI()
assert(not QuestRelay.DetailsButton:IsVisible(), "guide completion clears disclosure")
click("tools")
guide = nil
QuestRelay:RefreshUI()
assert(QuestRelay.Buttons.import:IsVisible() and not QuestRelay.Buttons.profile:IsVisible() and not QuestRelay.Buttons.done:IsVisible(),
  "clearing the guide closes its tray, offers Import immediately and hides route actions")
do
  SlashCmdList = {}
  LibDeflate = dofile("addon/QuestRelay_Guide/Libs/LibDeflate/LibDeflate.lua")
  dofile("addon/QuestRelay_Guide/Commands.lua")
  click("import")
  assert(QuestRelay.ImportFrame:IsVisible(), "Import opens the paste window from the empty tracker")
  local dialog = QuestRelay.ImportFrame
  local function dialogButton(label)
    for _, child in ipairs(dialog.children) do
      if child.kind == "Button" and child:GetText() == label then return child end
    end
  end
  local function pressImport()
    dialogButton("Import"):RunScript("OnClick")
    dialog:RunScript("OnUpdate",0)
  end
  local importGuide = QuestRelay.ImportGuideString
  local received, shouldAccept
  function QuestRelay:ImportGuideString(text) received = text; return shouldAccept end
  local function paste(text)
    local edit = dialog.edit
    edit:SetText(edit:GetText() .. text)
    edit:RunScript("OnTextChanged", true)
  end
  local large = "QRZ1:" .. string.rep("aB09", 40000)
  paste(large)
  assert(#dialog.edit:GetText() < 1024, "a bulk paste must not keep thousands of glyphs in the native edit box")
  paste("tail")
  large = large .. "tail"
  pressImport()
  assert(received == large and dialog:IsVisible(), "a failed import keeps the complete paste available for retry")
  pressImport()
  assert(received == large, "retrying a paste must not duplicate its final partial chunk")
  local controlKey = IsControlKeyDown
  IsControlKeyDown = function() return true end
  dialog.edit:RunScript("OnKeyDown", "V")
  IsControlKeyDown = controlKey
  paste("replacement guide")
  pressImport()
  assert(received == "replacement guide", "pasting again must not append a new guide to a hidden previous guide")
  dialogButton("Clear"):RunScript("OnClick")
  local rawGuide = "QR1~Repeated rows~1~60\r\n" .. string.rep("s~travel~1~Zone~1~2~3~Waypoint\n", 4000)
  for index = 1, #rawGuide, 37 do
    paste(rawGuide:sub(index, index + 36))
    assert(#dialog.edit:GetText() < 1024, "incremental pastes must bound edit box layout")
  end
  shouldAccept = true
  pressImport()
  assert(received == rawGuide and not dialog:IsVisible(), "incremental paste preserves the complete original text including newlines")
  click("import")
  paste(large)
  dialog.edit:RunScript("OnEscapePressed")
  click("import")
  paste("second guide")
  pressImport()
  assert(received == "second guide", "a successful import releases the previous pasted guide")
  -- The native box may only report OnTextChanged at the end of Ctrl+V.
  -- Simulate a tiny display buffer and the full stream of OnChar events.
  click("import")
  local function nativePaste(text)
    local edit = dialog.edit
    assert(edit.maxBytes and edit.maxBytes <= 4, "the native edit box must not lay out a whole paste")
    edit:SetText(text:sub(1, edit.maxBytes))
    for i=1,#text do
      edit:RunScript("OnChar",text:sub(i,i))
      if i % 15000 == 0 then edit:RunScript("OnUpdate",0) end
    end
    edit:RunScript("OnTextChanged",true)
    edit:RunScript("OnUpdate",0)
    edit:RunScript("OnUpdate",0)
  end
  shouldAccept, received = false, nil
  nativePaste(large)
  assert(dialog.status:GetText():find(tostring(#large),1,true), "show how many characters arrived")
  pressImport()
  assert(received == large and dialog:IsVisible(), "a capped display must preserve all characters")
  received = nil
  pressImport()
  assert(received == large, "an unsuccessful import must remain available")
  dialogButton("Clear"):RunScript("OnClick")
  local function sum(s) return ("%08x"):format(LibDeflate:Adler32(s)) end
  local function part(text,i,body)
    return "QRC1:"..sum(text)..":"..i..":2:"..sum(body)..":"..body
  end
  local a,b = "QRZ1:abcdefgh", "ijklmnop"
  local first,second = part(a..b,1,a),part(a..b,2,b)
  received, shouldAccept = nil, true
  nativePaste(first)
  nativePaste(first)
  nativePaste(second:sub(1,-2))
  nativePaste(part("other",2,"fromanotherguide"))
  pressImport()
  assert(not received and dialog:IsVisible(), "incomplete or mixed parts cannot replace a guide")
  nativePaste(second:sub(1,10).."\r\n"..second:sub(11))
  pressImport()
  assert(received == a..b and not dialog:IsVisible(), "a valid retry completes the previously captured parts")
  click("import")
  received = nil
  a, b = "QRZ3:"..string.rep("a", 14000), "XYZ"
  paste(part(a..b,1,a))
  dialog.edit:RunScript("OnUpdate",0)
  dialog.edit:RunScript("OnUpdate",0)
  assert(dialog.status:GetText():find("1 of 2"), "recognize a numbered part delivered in bulk")
  paste(part(a..b,2,b))
  pressImport()
  assert(received == a..b and not dialog:IsVisible(), "accept a short final part even before the next frame")
  QuestRelay.ImportGuideString = importGuide
  click("tools")
  assert(QuestRelay.Buttons.settings:IsVisible() and not QuestRelay.Buttons.rejoin:IsVisible(),
    "empty-state tools retain setup without offering to rejoin a missing route")
  checkControls()
  local original = QuestRelay.ProfileJSON
  function QuestRelay:ProfileJSON() return '{"name":"Tracker test"}' end
  click("profile")
  assert(QuestRelay.TextWindow:IsVisible() and QuestRelay.TextWindow.edit:GetText():match("^QRPZ1:")
    and not QuestRelay.Buttons.profile:IsVisible(), "Profile opens the character export and closes the tools")
  QuestRelay.TextWindow:Hide()
  QuestRelay.ProfileJSON = original
end

-- Deliver the actual game event. Gathering quest items can update progress
-- without giving XP or otherwise refreshing the tracker.
local eventFrame, createFrame = nil, CreateFrame
CreateFrame = function(...)
  eventFrame = createFrame(...)
  return eventFrame
end
dofile("addon/QuestRelay_Guide/Automation.lua")
CreateFrame = createFrame
local browsing = false
function QuestRelay:IsBrowsing() return browsing end
guide = { id = "live", name = "Badlands route" }
QuestRelayDB.progress = { live = { done = {} } }
step = collect
collect.title = "Collect Crag Coyote Fangs ×10"
collect.objectives = { { quest = 1, index = 1, name = "Crag Coyote Fangs" } }
live[1][1].numFulfilled = 6
for i = 3, 30 do live[1][i] = { text = "Another objective " .. i, numFulfilled = 0, numRequired = 5 } end
live[1][30].text = "Recover the expedition's missing crate of survey equipment from the abandoned camp in the Badlands"
QuestRelay:RefreshUI()
QuestRelay.DetailsButton:RunScript("OnClick")
QuestRelay.TrackerScroll:SetVerticalScroll(16)
for _, value in ipairs({ 7, 8 }) do
  browsing = value == 8
  live[1][1].numFulfilled = value
  eventFrame:RunScript("OnEvent", "QUEST_LOG_UPDATE")
  assert(visible(value .. "/10"), "quest log event must refresh partial progress while following or browsing")
  assert(QuestRelay.TrackerExpanded and QuestRelay.TrackerScroll:GetVerticalScroll() == 16, "partial progress preserves open, scrolled Details")
end
dofile("addon/QuestRelay_Guide/Compass.lua")
dofile("addon/QuestRelay_Guide/Gear.lua")
QuestRelayDB.settings.compass = true
GetLocale = function() return "enUS" end
UnitClass = function() return "Warrior", "WARRIOR" end
function QuestRelay:Print() end
function QuestRelay:Steps() return { collect } end
QuestRelayDB.settings.compassPoint = { "TOPLEFT", "UIParent", "TOPLEFT", 75, -130 }
QuestRelay:CreateCompass()
QuestRelay:RefreshCompass()
QuestRelayDB.settings.compassScale = 1.15
click("tools")
click("settings")
local tabs, pages = QuestRelay.SettingsTabs, QuestRelay.SettingsPages
assert(tabs and pages, "Setup exposes settings tabs and their content pages")
local categories = { "general", "compass", "map", "automation", "gear", "weights" }
local checksByCategory = {
  general = { "autoShow", "minimal", "locked", "hideTracker" },
  compass = { "compass" },
  map = { "showMinimap", "mapPins", "mapRoute", "minimapRoute", "worldFarmAreas", "minimapFarmAreas" },
  automation = { "autoFly", "autoAccept", "autoTurnIn", "autoReward", "autoUpgrade", "autoSellJunk", "autoRepair" },
  gear = { "gearTooltips", "gearAttributes", "gearHitCap", "gearOffHandFirst" },
}
local function expectPage(selected)
  for _, key in ipairs(categories) do
    assert(tabs[key] and tabs[key]:IsVisible(), key .. " tab remains accessible from " .. selected)
    assert(pages[key] and pages[key]:IsVisible() == (key == selected), key .. " page visibility on " .. selected)
    for _, setting in ipairs(checksByCategory[key] or {}) do
      local check = QuestRelay.SettingsChecks[setting]
      assert(check and check:IsVisible() == (key == selected), setting .. " belongs on " .. key)
    end
  end
  assert(QuestRelay.SettingsSlider:IsVisible() == (selected == "general"), "tracker scale belongs on General")
  assert(QuestRelay.SettingsCompassSlider:IsVisible() == (selected == "compass"), "compass scale belongs on Compass")
  assert(QuestRelay.SpecButton:IsVisible() == (selected == "gear"), "the active spec can be changed on Gear")
  if selected == "weights" or QuestRelay.WeightsLabel then
    assert(QuestRelay.WeightsLabel and QuestRelay.WeightsLabel:IsVisible() == (selected == "weights"), "Stat table belongs on Gear weights")
  end
end
expectPage("general")
do
  local icon, settings = QuestRelay.MinimapButton, QuestRelay.SettingsFrame
  assert(icon.clicks.LeftButtonUp and icon.clicks.RightButtonUp, "the minimap button accepts both mouse buttons")
  settings:Hide()
  QuestRelay:HideUI()
  icon:RunScript("OnClick", "RightButton")
  expectPage("general")
  assert(not QuestRelay.Frame:IsShown(), "opening settings leaves a hidden guide hidden")
  icon:RunScript("OnClick", "LeftButton")
  assert(QuestRelay.Frame:IsShown(), "left-click still toggles the guide")
  tabs.map:RunScript("OnClick")
  settings:Hide()
  local originalTime, originalTooltip = GetTime, GameTooltip
  GetTime = function() return 42 end
  icon:RunScript("OnDragStart")
  icon:RunScript("OnDragStop")
  icon:RunScript("OnClick", "LeftButton")
  assert(QuestRelay.Frame:IsShown() and not settings:IsShown(), "moving the icon does not toggle either window")
  icon:RunScript("OnClick", "RightButton")
  expectPage("map")
  assert(QuestRelay.Frame:IsShown(), "right-click restores the last settings page without hiding the guide")
  local lines = {}
  GameTooltip = { SetOwner=function() end, Show=function() end, AddLine=function(_, line) lines[#lines+1] = line end }
  icon:RunScript("OnEnter")
  assert(table.concat(lines, "\n"):find("Right%-click.-settings"), "the tooltip explains the shortcut during a guide")
  GetTime, GameTooltip = originalTime, originalTooltip

  local world = assert(find(pages.map, "World map"), "world map heading")
  local mini = assert(find(pages.map, "Minimap"), "minimap heading")
  local wx, wy = select(4, world:GetPoint())
  local mx, my = select(4, mini:GetPoint())
  assert(wx < mx and wy == my, "map headings sit side by side")
  local checks = QuestRelay.SettingsChecks
  for _, pair in ipairs({{"mapPins", "showMinimap"}, {"mapRoute", "minimapRoute"}, {"worldFarmAreas", "minimapFarmAreas"}}) do
    local left, right = checks[pair[1]], checks[pair[2]]
    local lx, ly = select(2, left:GetPoint())
    local rx, ry = select(2, right:GetPoint())
    assert(lx == wx and rx == mx and ly == ry, "map controls line up under their headings")
    assert(lx + left:GetWidth() + left.children[1]:GetStringWidth() + 10 < rx, "world map labels clear minimap controls")
  end
  checks.showMinimap:SetChecked(false)
  checks.showMinimap:RunScript("OnClick")
  assert(not icon:IsShown() and settings:IsShown(), "the button can be hidden with settings still open")
  checks.showMinimap:SetChecked(true)
  checks.showMinimap:RunScript("OnClick")
  assert(icon:IsShown(), "the minimap setting restores the button")
  tabs.general:RunScript("OnClick")
end
do
  local originalWidth, originalHeight = UIParent:GetWidth(), UIParent:GetHeight()
  for _, size in ipairs({ { 480, 320 }, { 360, 480 } }) do
    UIParent:SetSize(size[1], size[2])
    QuestRelay:ShowSettings()
    local frame = QuestRelay.SettingsFrame
    assert(frame:GetWidth() * frame:GetScale() <= size[1] and frame:GetHeight() * frame:GetScale() <= size[2],
      "settings fit the available screen at " .. size[1] .. "x" .. size[2])
  end
  UIParent:SetSize(originalWidth, originalHeight)
  QuestRelay:ShowSettings()
end
QuestRelay.SettingsSlider:SetValue(0.85)
for _, key in ipairs(categories) do
  tabs[key]:RunScript("OnClick")
  expectPage(key)
end
do
  local priorGuid, guid = UnitGUID, "Player-1-AA"
  UnitGUID = function(unit) if unit == "player" then return guid end end
  QuestRelay:ShowSettings("automation")
  assert(QuestRelay.TrainingCheck:GetChecked() == false and QuestRelay.TrainingEdit:GetText() == "0")
  QuestRelay.TrainingCheck:SetChecked(true)
  QuestRelay.TrainingCheck:RunScript("OnClick")
  QuestRelay.TrainingEdit:SetText("900000")
  QuestRelay.TrainingEdit:RunScript("OnEnterPressed")
  assert(QuestRelay:TrainingSettings().allowance == 900000 and QuestRelay:TrainingSettings().enabled)
  guid = "Player-2-AA"
  QuestRelay:ShowSettings("automation")
  assert(QuestRelay.TrainingEdit:GetText() == "0" and not QuestRelay.TrainingCheck:GetChecked())
  guid = "Player-1-AA"
  QuestRelay:ShowSettings("automation")
  assert(QuestRelay.TrainingEdit:GetText() == "900000" and QuestRelay.TrainingCheck:GetChecked())
  local settings = QuestRelay:TrainingSettings()
  settings.pending, settings.allowance = {spellId=33388,amount=900000},0
  QuestRelay:RefreshTrainingControls(true)
  assert(QuestRelay.TrainingSpent:IsVisible() and QuestRelay.TrainingRefund:IsVisible())
  QuestRelay.TrainingRefund:RunScript("OnClick")
  assert(QuestRelay.TrainingEdit:GetText() == "900000" and not QuestRelay.TrainingRefund:IsVisible())
  UnitGUID = priorGuid
  QuestRelay:ShowSettings("weights")
end
QuestRelay.SettingsFrame:Hide()
QuestRelay:ShowSettings()
expectPage("weights")
local activeWeightSpec = QuestRelay:ActiveSpec()
assert(QuestRelay.WeightsLabel:GetText():find(QuestRelay:ActiveSpecLabel(),1,true))
assert(#QuestRelay.WeightRows > 0)
local previewSpec = QuestRelay:ClassSpecs()[2]
assert(find(pages.weights,previewSpec.label)):RunScript("OnClick")
assert(QuestRelay.WeightsLabel:GetText():find(previewSpec.label,1,true))
assert(QuestRelay:ActiveSpec() == activeWeightSpec, "previewing weights must not change reward selection")
tabs.general:RunScript("OnClick")
QuestRelay.SettingsFrame:Hide()
QuestRelay:ShowWeights()
expectPage("weights")
QuestRelay:ShowSettings("compass")
expectPage("compass")
do
  local frame = QuestRelay.Compass
  local function expectAnchor(point, relativePoint, x, y, message)
    local p, parent, rp, dx, dy = frame:GetPoint()
    assert(p == point and parent == UIParent and rp == relativePoint and dx == x and dy == y, message)
  end
  expectAnchor("TOP", "TOP", 0, -130, "an old profile starts centered at its saved height")
  local toggle = assert(find(pages.compass, "Center panel on screen")):GetParent()
  local function setCentered(on)
    toggle:SetChecked(on)
    toggle:RunScript("OnClick")
  end
  assert(toggle:GetChecked(), "screen centering is enabled by default")
  setCentered(false)
  expectAnchor("TOPLEFT", "TOPLEFT", 75, -130, "disabling centering restores the saved horizontal position")
  frame.StopMovingOrSizing = function() end
  frame:ClearAllPoints()
  frame:SetPoint("RIGHT", UIParent, "RIGHT", -60, 14)
  frame:RunScript("OnDragStop")
  setCentered(true)
  expectAnchor("CENTER", "CENTER", 0, 14, "enabling centering immediately retains the manual height")
  frame:ClearAllPoints()
  frame:SetPoint("BOTTOMLEFT", UIParent, "BOTTOMLEFT", 120, 57)
  frame:RunScript("OnDragStop")
  expectAnchor("BOTTOM", "BOTTOM", 0, 57, "dragging a centered compass chooses a new height")
  setCentered(false)
  expectAnchor("BOTTOMRIGHT", "BOTTOMRIGHT", -60, 57, "a centered drag preserves the previous manual horizontal placement")
  QuestRelay:ShowSettings("general")
  assert(find(pages.general, "Reset window positions")):RunScript("OnClick")
  expectAnchor("TOP", "TOP", 0, -24, "reset restores the default compass anchor and height")
  QuestRelay:ShowSettings("compass")
  setCentered(true)
end
local compassSlider = QuestRelay.SettingsCompassSlider
assert(compassSlider and compassSlider:GetValue() == 1.15, "settings expose the saved compass size")
assert(compassSlider.min == 0.7 and compassSlider.max == 1.6, "compass size offers 70% through 160%")
QuestRelay.CompassMain:SetText("")
compassSlider:SetValue(1.6)
assert(QuestRelayDB.settings.compassScale == 1.6 and QuestRelay.Compass:GetScale() == 1.6, "resizing the compass saves and applies its size")
assert(find(QuestRelay.SettingsFrame, "Compass size  160%"), "the compass size control shows its current percentage")
assert(QuestRelay.CompassMain:GetText():find("Crag Coyote Fangs", 1, true), "the compass refreshes at its new size")
assert(QuestRelayDB.settings.scale == 0.85 and QuestRelay.Frame:GetScale() == 0.85, "compass sizing leaves the tracker at its own size")
QuestRelayDB.settings.compassScale = 0.7
QuestRelay.SettingsFrame:Hide()
QuestRelay:ShowSettings()
expectPage("compass")
assert(compassSlider:GetValue() == 0.7 and QuestRelay.Compass:GetScale() == 0.7, "reopening settings reflects the stored compass size")
QuestRelay:InitDB()
QuestRelay:ShowSettings("compass")
local widthSlider, fontSlider = QuestRelay.SettingsCompassWidthSlider, QuestRelay.SettingsCompassFontSizeSlider
assert(widthSlider:IsVisible() and fontSlider:IsVisible(), "Compass exposes width and font size alongside scale")
assert(widthSlider:GetValue() == 460 and widthSlider.min == 360 and widthSlider.max == 700)
assert(fontSlider:GetValue() == 13 and fontSlider.min == 9 and fontSlider.max == 22)
local compassScale = QuestRelay.Compass:GetScale()
widthSlider:SetValue(523)
assert(QuestRelayDB.settings.compassWidth == 520 and QuestRelay.Compass:GetWidth() <= 520, "width limit snaps to tens and applies immediately")
fontSlider:SetValue(18)
assert(QuestRelayDB.settings.compassFontSize == 18 and QuestRelay.CompassMain.fontSize == 18, "font size previews immediately")
assert(find(pages.compass, "Maximum width  520") and find(pages.compass, "Font size  18"), "sliders expose their current values")
local friz = assert(find(pages.compass, "Friz Quadrata")):GetParent()
local automatic = assert(find(pages.compass, "Automatic")):GetParent()
assert(automatic:GetChecked() and not friz:GetChecked(), "font choices show the saved selection")
friz:RunScript("OnClick")
assert(QuestRelayDB.settings.compassFontFace == "friz" and QuestRelay.CompassMain.fontFace == "Fonts\\FRIZQT__.TTF", "selecting a font previews it on the compass")
assert(friz:GetChecked() and not automatic:GetChecked(), "exactly the selected font is marked")
assert(QuestRelay.Compass:GetScale() == compassScale and QuestRelay.Frame:GetScale() == 0.85, "appearance choices preserve both frame scales")
tabs.automation:RunScript("OnClick")
expectPage("automation")
local autoRepair = QuestRelay.SettingsChecks.autoRepair
assert(QuestRelayDB.settings.autoRepair == false and not autoRepair:GetChecked(), "repairs start unchecked until the player opts in")
for _, enabled in ipairs({ false, true }) do
  autoRepair:SetChecked(enabled)
  autoRepair:RunScript("OnClick")
  QuestRelay:InitDB()
  QuestRelay.SettingsFrame:Hide()
  QuestRelay:ShowSettings("automation")
  assert(QuestRelayDB.settings.autoRepair == enabled and autoRepair:GetChecked() == enabled, "reopening Setup preserves the repair choice")
end
local autoFly = QuestRelay.SettingsChecks.autoFly
for _, enabled in ipairs({ false, true }) do
  autoFly:SetChecked(enabled)
  autoFly:RunScript("OnClick")
  assert(QuestRelayDB.settings.autoFly == enabled, "flight automation saves the checked state")
  tabs.general:RunScript("OnClick")
  tabs.automation:RunScript("OnClick")
  assert(autoFly:GetChecked() == enabled, "flight automation keeps its checked state across tabs")
end
QuestRelayDB.settings.compassWidth, QuestRelayDB.settings.compassFontSize, QuestRelayDB.settings.compassFontFace = 703, 8, "missing"
tabs.compass:RunScript("OnClick")
assert(widthSlider:GetValue() == 700 and fontSlider:GetValue() == 9 and automatic:GetChecked(), "reopening shows usable values for unsupported settings")
assert(QuestRelayDB.settings.compassWidth == 703 and QuestRelayDB.settings.compassFontSize == 8 and QuestRelayDB.settings.compassFontFace == "missing",
  "viewing the controls leaves the saved preferences untouched")
widthSlider:SetValue(460)
fontSlider:SetValue(13)
automatic:RunScript("OnClick")
QuestRelay.SettingsFrame:Hide()
QuestRelay:HideUI()
assert(QuestRelay.Compass:IsVisible() and QuestRelay.CompassFocusCount:GetText() == "8/10")
do
  local originalWidth, originalHeight = UIParent:GetWidth(), UIParent:GetHeight()
  local originalScale = QuestRelayDB.settings.compassScale
  compassSlider:SetValue(1.6)
  local fullBodyHeight = QuestRelay.CompassScroll:GetHeight()
  UIParent:SetSize(600, 320)
  QuestRelay.Frame:RunScript("OnEvent", "DISPLAY_SIZE_CHANGED")
  assert(QuestRelay.Compass:GetWidth() * QuestRelay.Compass:GetScale() <= 600, "display changes fit the compass while the tracker is closed")
  assert(QuestRelay.CompassScroll:GetHeight() < fullBodyHeight, "the objective viewport shrinks with the display height")
  assert(QuestRelay.Compass:GetScale() == 1.6 and QuestRelayDB.settings.compassWidth == 460 and QuestRelayDB.settings.compassScale == 1.6,
    "fitting the display preserves the selected zoom and width limit")
  UIParent:SetSize(originalWidth, originalHeight)
  QuestRelay.Frame:RunScript("OnEvent", "UI_SCALE_CHANGED")
  assert(QuestRelay.Compass:GetWidth() == 460 and QuestRelay.CompassScroll:GetHeight() == fullBodyHeight, "a larger UI viewport restores the configured compass layout")
  assert(QuestRelay.Compass:IsVisible() and not QuestRelay.Frame:IsShown(), "display events preserve compass-only visibility")
  compassSlider:SetValue(originalScale)
end
live[1][1].numFulfilled = 9
eventFrame:RunScript("OnEvent", "QUEST_LOG_UPDATE")
assert(QuestRelay.CompassFocusCount:GetText() == "9/10", "visible compass progress must update with the tracker closed")
local playerLevel = 48
UnitLevel = function() return playerLevel end
collect.level, collect.minCombatLevel = 54, 50
browsing = false
QuestRelay:ShowUI()
QuestRelay:SetMinimal(false)
QuestRelay:RefreshUI()
QuestRelay:RefreshCompass()
assert(QuestRelay.ZoneText:GetText():find("planned level 54", 1, true))
assert(QuestRelay.StepKind:GetText():find("Level 50 needed", 1, true))
assert(QuestRelay.CompassDirection:GetText():find("You are level 48", 1, true))
assert(QuestRelay.Compass.navigationStep == nil and not QuestRelay.CompassArrow:IsShown())
assert(QuestRelay:CurrentStep() == collect, "an underlevel fight stays open")
collect.objectives[2] = { quest = 2, index = 1, name = "Buzzard Gizzard" }
quests[2] = { questID = 2, title = "Other errand" }
live[1] = { { text = "Crag Coyote Fangs", finished = true } }
local state = { done = {} }
function QuestRelay:State() return state end
do
  local second = table.remove(collect.objectives)
  quests[1].isComplete = false
  live[1][2] = { text = "Rock Elemental Shard", finished = false }
  QuestRelay:CheckCurrentObjectives()
  assert(state.done[collect.id], "finished fangs advance a single-objective stop while the shards are outstanding")
  state.done = {}
  quests[1].isComplete = nil
  live[1] = { { text = "Rock Elemental Shard", finished = true } }
  QuestRelay:CheckCurrentObjectives()
  assert(not state.done[collect.id], "a client that omits the fang line cannot credit it from the completed shard")
  live[1] = { { text = "Crag Coyote Fangs", finished = true } }
  collect.objectives[2], quests[1].isComplete, live[1][2] = second, nil, nil
end
QuestRelay:CheckCurrentObjectives()
assert(not state.done[collect.id], "a partly finished shared fight stays open after a quest log update")
QuestRelay:CompleteQuestSteps(1)
assert(not state.done[collect.id], "turning in one quest cannot complete a whole shared fight")
live[2][1].finished = true
quests[1] = { isHeader = true }
QuestRelay:CheckCurrentObjectives()
assert(state.done[collect.id], "after the primary turn-in the remaining real objective credit still counts")
state.done = {}
live[2][1].finished = false
QuestRelay:CompleteQuestSteps(2)
assert(state.done[collect.id], "real turn-ins for all participating quests are sufficient at any level")
playerLevel = 50
QuestRelay:RefreshUI()
QuestRelay:RefreshCompass()
assert(not QuestRelay.StepKind:GetText():find("needed", 1, true))
assert(QuestRelay.Compass.navigationStep == collect, "the exported minimum unlocks guidance even below the planned level")
state.done, state.turnedIn = {}, nil
collect.shoppingItem = { id = 4389, bagTarget = 4 }
local bagCount = 2
-- The total-item API includes two equipped pieces that cannot be handed in.
GetItemCount = function() return bagCount + 2 end
NUM_BAG_SLOTS = 0
GetContainerNumSlots = function(bag) assert(bag == 0); return 1 end
GetContainerItemInfo = function() return 111, bagCount, nil, nil, nil, nil, "|Hitem:4389:0|h[Gyrochronatom]|h" end
live[2][1].finished = true
quests[1] = { questID = 1, title = collect.questName }
QuestRelay:CheckCurrentObjectives()
QuestRelay:CompleteQuestSteps(1)
QuestRelay:CompleteQuestSteps(2)
assert(not state.done[collect.id], "separate fulfilled quest counters do not prove the combined purchase is in bags")
QuestRelay:RefreshUI()
assert(QuestRelay.StepKind:GetText():find("2/4 in bags", 1, true))
assert(QuestRelay.StepKind:GetText():find("COLLECT", 1, true), "a bag-tracked quest ingredient retains its current action")
playerLevel = 49
QuestRelay:RefreshUI()
assert(QuestRelay.StepKind:GetText():find("Level 50 needed", 1, true), "an item counter must preserve the fight-level warning")
playerLevel = 50
GetContainerNumSlots = nil
eventFrame:RunScript("OnEvent", "BAG_UPDATE")
assert(not state.done[collect.id] and QuestRelay.StepKind:GetText():find("Done", 1, true), "missing bag API allows manual confirmation")
C_Container = {
  GetContainerNumSlots = function() return 1 end,
  GetContainerItemInfo = function() return { itemID = 4389, stackCount = 4 } end,
}
eventFrame:RunScript("OnEvent", "BAG_UPDATE")
assert(state.done[collect.id], "buying enough for both deliveries completes the shopping step")
do
  local oldStep, oldQuest, oldBags = step, quests[1], C_Container
  local quest, id, name = 94888, 265821, "Farholde Scouts rescued"
  local keys = 1
  C_Container = { GetContainerNumSlots = function() return 1 end,
    GetContainerItemInfo = function() return { itemID = id, stackCount = keys } end }
  quests[1] = { questID = quest, title = "No Soldier Left Behind" }
  live[quest] = { { text = "Farholde Scouts rescued: 3/5", numFulfilled = 3, numRequired = 5 },
    { text = "Unrelated objective: 5/5", finished = true } }
  step = { id = "twilight-keys", kind = "collect", title = "Loot Twilight Keys", quest = quest,
    questName = quests[1].title, shoppingItem = { id = id, bagTarget = 5 },
    objectives = { { quest = quest, index = 1, name = name } } }
  assert(QuestRelay:ShoppingProgressText(step) == "1/2 in bags", "existing guides deduct the three already rescued")
  QuestRelay:CheckCurrentObjectives()
  assert(not state.done[step.id], "one key is insufficient to rescue two more scouts")
  keys = 0
  live[quest][1] = { text = name .. ": 5/5", finished = true }
  QuestRelay:CheckCurrentObjectives()
  assert(state.done["twilight-keys"], "spending all five keys finishes the earlier collection step")
  step.shoppingItem = { id = id + 1, bagTarget = 10, perObjectiveCredit = 2 }
  live[quest][1] = { text = name .. ": 3/5", numFulfilled = 3, numRequired = 5 }
  local _, target = QuestRelay:ShoppingProgress(step)
  assert(target == 4, "an explicit two-material exchange needs four for the two outstanding credits")
  step.objectives[1].name = "Another action"
  _, target = QuestRelay:ShoppingProgress(step)
  assert(target == 10, "unmatched live objectives preserve the saved supply target")
  step, quests[1], C_Container, live[quest] = oldStep, oldQuest, oldBags, nil
end
state.done, state.turnedIn = {}, nil
collect.shoppingItem, collect.kind, collect.quest, collect.questName = nil, "explore", 94963, "Biting the Hand"
collect.objectives = { { quest = 94963, index = 2, name = "Help Fuzzle escape Sunnyglade." } }
quests[1], quests[2] = { questID = 94963, title = "Biting the Hand", isComplete = false }, nil
live[94963] = { { text = "Fuzzle slain", finished = false }, { text = "Help Fuzzle escape Sunnyglade.", finished = false } }
QuestRelay:CheckCurrentObjectives()
assert(not state.done[collect.id], "accepting an escort gives no event credit")
live[94963][2].finished = true
QuestRelay:CheckCurrentObjectives()
assert(state.done[collect.id], "actual escort credit advances to the ambush even before Fuzzle is slain")
state.done = {}
live[94963] = {}
quests[1].isComplete = true
assert(QuestRelay:QuestLog()[1].readyForTurnIn, "an event-only quest exports explicit turn-in readiness")
state.done, state.turnedIn = {}, nil
collect.quest, collect.questName, collect.title = 97331, "Zimmix's Great Escape", "Escort Zimmix Sputterspark to safety"
collect.x, collect.y = nil, nil
collect.objectives = { { quest = collect.quest, index = 1, name = collect.title } }
quests[1], live[97331] = { questID = collect.quest, title = collect.questName }, {}
function QuestRelay:DistanceTo() return 0 end
QuestRelay:MarkAccept(97331)
QuestRelay:CheckTravel()
QuestRelay:CheckCurrentObjectives()
assert(not state.done[collect.id], "pickup and proximity cannot finish a hidden escort")
live[97331] = { { text = "An unrelated task", finished = true } }
QuestRelay:CheckCurrentObjectives()
assert(not state.done[collect.id], "a different completed objective in the same slot is not escort credit")
live[97331] = {}
quests[1].isComplete = true
QuestRelay:CheckCurrentObjectives()
assert(state.done[collect.id], "the live quest completion flag finishes an escort with no visible counter")
do
  dofile("addon/QuestRelay_Guide/DungeonData.lua")
  local supplies = { id = "wings", kind = "collect", quest = 619, shoppingItem = { id = 4457, bagTarget = 10 } }
  local mixed = { id = "shared", kind = "collect", quest = 619, shoppingItem = { id = 4457, bagTarget = 20 },
    objectives = { { quest = 619, index = 1 }, { quest = 299, index = 1 } } }
  local offering = { id = "boat", kind = "turnin", quest = 619 }
  local cutlass = { id = "cutlass", kind = "collect", quest = 8554 }
  function QuestRelay:Steps() return { supplies, mixed, offering, cutlass } end
  function QuestRelay:RefreshAll() end
  state.done, state.turnedIn = {}, nil
  QuestRelayDB.completedQuestIds = { [619] = true }
  eventFrame:RunScript("OnEvent", "QUEST_TURNED_IN", 8553)
  assert(not state.done.wings and not state.done.boat, "an old offering flag is not current summon credit")
  eventFrame:RunScript("OnEvent", "QUEST_TURNED_IN", 619)
  assert(state.done.wings and state.done.boat and not state.done.cutlass and not state.done.shared,
    "paying the boat credits its spent supplies but not other purchases or the giant")
  state.done, state.turnedIn = {}, nil
  eventFrame:RunScript("OnEvent", "QUEST_TURNED_IN", 8554)
  assert(state.done.wings and state.done.boat and state.done.cutlass and not state.done.shared,
    "a completed parent no longer needs its own offering")
end
do
  local distraction = { id="diversion", kind="turnin", quest=1191 }
  local plans = { id="plans", kind="turnin", quest=1190 }
  function QuestRelay:Steps() return { distraction, plans } end
  QuestRelayDB.completedQuestIds = { [1191]=true }
  state.done, state.turnedIn = {}, nil
  eventFrame:RunScript("OnEvent", "QUEST_TURNED_IN", 1137)
  assert(not state.done.diversion and not state.done.plans)
  eventFrame:RunScript("OnEvent", "QUEST_TURNED_IN", 1191)
  assert(state.done.diversion and not state.done.plans, "only the current diversion has occurred")
  state.done, state.turnedIn = {}, nil
  eventFrame:RunScript("OnEvent", "QUEST_TURNED_IN", 1190)
  assert(state.done.diversion and state.done.plans, "reaching the plans also proves that the diversion is no longer needed")
end
print("tracker layout tests passed")
-- A single real hand-in must never clear all later deliveries of a repeatable quest.
do
  dofile("addon/QuestRelay_Guide/DungeonData.lua")
  local schedule = {
    { id="first", kind="accept", quest=822, questName="Chen's Empty Keg" },
    { id="delivery", kind="reputation", quest=822, questName="Chen's Empty Keg" },
    { id="next", kind="accept", quest=822, questName="Chen's Empty Keg" },
  }
  local progress = { done = {first=true}, current="delivery" }
  function QuestRelay:Steps() return schedule end
  function QuestRelay:State() return progress end
  function QuestRelay:CurrentStep() return schedule[2] end
  function QuestRelay:RefreshAll() end
  QuestRelay:CompleteQuestSteps(822)
  QuestRelay:MarkAccept(822)
  assert(not progress.done.delivery and not progress.done.next, "one turn-in or a log update must not consume future keg deliveries")
end

-- A real mixed Hinterlands step. The only feathers are in the equipped reagent bag.
do
  step = {id="s94", kind="kill", quest=7829, questName="Hunt the Savages", title="Kill Savage Owlbeast ×20 · Collect Long Elegant Feather ×10 and Skylord Plume ×1",
    objectives={{quest=7829,index=1,name="Savage Owlbeast"}, {quest=7842,index=1,name="Long Elegant Feather"}, {quest=7830,index=1,name="Skylord Plume"}}}
  quests = {{questID=7829,title=step.questName}, {questID=7842,title="Another Message to the Wildhammer"}, {questID=7830,title="Avenging the Fallen"}}
  live = {
    [7829]={{text="Savage Owlbeast slain",type="monster",numFulfilled=20,numRequired=20,finished=true}},
    [7842]={{text="Long Elegant Feather",type="item",numFulfilled=4,numRequired=10}},
    [7830]={{text="Skylord Plume",type="item",numFulfilled=1,numRequired=1}},
  }
  state = {done={}}
  function QuestRelay:CurrentStep() return step end
  function QuestRelay:Steps() return {step} end
  function QuestRelay:State() return state end
  local feathers = 4
  NUM_BAG_SLOTS, NUM_TOTAL_EQUIPPED_BAG_SLOTS = 4, 5
  C_Container = {
    GetContainerNumSlots=function(bag) return (bag == 0 or bag == 5) and 1 or 0 end,
    GetContainerItemInfo=function(bag)
      return bag == 5 and {itemID=4589,stackCount=feathers} or {itemID=19025,stackCount=1}
    end,
  }
  eventFrame:RunScript("OnEvent", "QUEST_LOG_UPDATE")
  assert(visible("4/10") and find(QuestRelay.Compass, "4/10"), "both trackers show feathers already in the reagent bag")
  feathers = 8
  eventFrame:RunScript("OnEvent", "BAG_UPDATE_DELAYED")
  assert(visible("8/10") and find(QuestRelay.Compass, "8/10"), "looting updates both trackers on the bag event alone")
  assert(not state.done[step.id], "completed owlbeasts and plume do not complete the missing feathers")
  feathers = 10
  live[7829][1].numFulfilled, live[7829][1].finished = 19, false
  eventFrame:RunScript("OnEvent", "BAG_UPDATE_DELAYED")
  assert(not state.done[step.id], "ten feathers do not substitute for a missing owlbeast")
  live[7829][1].numFulfilled, live[7829][1].finished = 20, true
  feathers = 9
  eventFrame:RunScript("OnEvent", "BAG_UPDATE_DELAYED")
  assert(visible("9/10") and not state.done[step.id], "removing a feather updates the remaining requirement")
  feathers = 10
  eventFrame:RunScript("OnEvent", "BAG_UPDATE_DELAYED")
  assert(state.done[step.id], "the last feather advances the mixed step when all three objectives are covered")
end

-- Each of these quests shows the entire stack in the Blizzard log. Each hand-in spends its own share.
do
  local item, name = 8392, "Blasted Boar Lung"
  local lungs = 3
  step = {id="lungs", kind="collect", quest=2583, questName="A Boar's Vitality", title="Collect Blasted Boar Lung ×5",
    objectives={{quest=2583,index=1,name=name}, {quest=2581,index=2,name=name}}}
  quests = {{questID=2583,title=step.questName,isComplete=true}, {questID=2581,title="Snickerfang Jowls",isComplete=true}}
  local function complete(amount) return {{text=name,type="item",numRequired=amount,numFulfilled=amount,finished=true}} end
  live = {[2583]=complete(3), [2581]=complete(2)}
  state = {done={}}
  local stock = {}
  function QuestRelay:BagItemCount(id)
    if id == item then return lungs end
    return stock[id] or 20
  end
  local function update(count)
    lungs = count
    eventFrame:RunScript("OnEvent", "BAG_UPDATE_DELAYED")
  end
  update(3)
  assert(not state.done.lungs, "three lungs cannot cover both deliveries, even when the primary quest reports ready")
  assert(visible("3/5") and find(QuestRelay.Compass, "3/5"), "both trackers show the physical stack against the combined cost")
  update(nil)
  assert(not state.done.lungs, "individually complete log rows cannot prove a shared stack when bags are unreadable")
  update(5)
  assert(state.done.lungs, "all five lungs complete the step")

  state = {done={}}
  step.objectives[3] = {quest=2585,index=3,name=name}
  quests[3], live[2585] = {questID=2585,title="The Decisive Striker"}, complete(1)
  update(5)
  assert(not state.done.lungs and visible("5/6"), "a third hand-in costs another lung")
  update(6)
  assert(state.done.lungs)

  state = {done={}}
  update(3)
  QuestRelay:CompleteQuestSteps(2583)
  assert(not state.done.lungs, "an early hand-in cannot lend its just-spent stack to the other quests")
  quests[1] = {isHeader=true}
  update(2)
  assert(not state.done.lungs and visible("2/3"), "only outstanding deliveries count after a hand-in")
  update(3)
  assert(state.done.lungs)

  -- The Helboar stop also includes two unrelated drops. Existing guides can
  -- refer to the older sphere quest, which has the same named log objective.
  quests[1] = {questID=2583,title="A Boar's Vitality"}
  step.quest, step.questName = 3501, "Everything Counts In Large Amounts"
  step.title = "Collect Imperfect Draenethyst Fragment ×1 and Flawless Draenethyst Sphere ×1 and Blasted Boar Lung ×6"
  quests[4] = {questID=3501,title=step.questName,isComplete=true}
  live[3501] = {{text="Imperfect Draenethyst Fragment: 1/1",type="item",finished=true}}
  table.insert(step.objectives, 1, {quest=3501,index=1,name="Imperfect Draenethyst Fragment"})
  table.insert(step.objectives, 2, {quest=2521,index=1,name="Flawless Draenethyst Sphere"})
  for _, id in ipairs({2521, 93685}) do
    state = {done={}}
    step.objectives[2].quest = id
    quests[5] = {questID=id,title="To Serve Kum'isha"}
    local sphere = {text="Flawless Draenethyst Sphere",type="item",numRequired=1,numFulfilled=1,finished=true}
    live[id] = {sphere}
    stock[8244] = 1
    update(3)
    assert(not state.done.lungs and visible("3/6"), "the primary fragment does not pay for the three lung deliveries")
    stock[8244], sphere.finished, sphere.numFulfilled = 0, false, 0
    update(6)
    assert(not state.done.lungs, "the whole stack still cannot substitute for the sphere")
    stock[8244], sphere.finished, sphere.numFulfilled = 1, true, 1
    update(6)
    assert(state.done.lungs, "advance after all five objectives have credit")
  end
end
