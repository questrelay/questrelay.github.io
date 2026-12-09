-- Run from the repository root with Lua 5.1 or LuaJIT.
dofile("addon/QuestRelay_Guide/Core.lua")
dofile("addon/QuestRelay_Guide/ObjectiveMarkerTargets.lua")
SlashCmdList = {}
dofile("addon/QuestRelay_Guide/Commands.lua")

local log = {
  { title = "Badlands Reagent Run", questID = 1 },
  { title = "Shared Supplies", questID = 2 },
  { title = "Caught!", questID = 4449 },
}
local objectives = {
  [1] = {
    { text = "Buzzard Gizzard: 2/5" }, { text = "Crag Coyote Fang", numFulfilled = 6, numRequired = 10 },
    { text = "Rock Elemental Shard: 1/5" },
  },
  [2] = { { text = "2/4 Buzzard Gizzard" } },
  [4449] = {
    { text = "Dark Iron Geologist slain", numFulfilled = 0, numRequired = 8 },
    { text = "Silk Cloth: 6/15" },
  },
}
C_QuestLog = {
  GetNumQuestLogEntries = function() return #log end,
  GetInfo = function(i) return log[i] end,
  GetQuestObjectives = function(id) return objectives[id] end,
}
local caught = {
  quest = 4449, questName = "Caught!", kind = "kill", title = "Kill Dark Iron Geologist ×8",
  objectives = { { quest = 4449, index = 1, name = "Dark Iron Geologist" } },
}
assert(QuestRelay:QuestLogIndex("A different translation", 4449) == 3, "quest IDs identify a live entry even if its title differs")
assert(not QuestRelay:QuestLogIndex("Caught!", 4450), "a matching title cannot substitute for a conflicting known ID")
do
  local getGuide = QuestRelay.GetGuide
  function QuestRelay:GetGuide() return { steps = { { questName = "Caught!", quest = 4449 }, { questName = "Caught!", quest = 4450 } } } end
  log[3].questID = nil
  assert(not QuestRelay:QuestLogIndex("Caught!", 4450), "a legacy title shared by multiple guide quests cannot identify either ID")
  assert(not QuestRelay:StepQuestEntries(caught)[1].logIndex, "partial progress requires the same unambiguous quest identity")
  QuestRelay.GetGuide, log[3].questID = getGuide, 4449
end
local focused, other, entries = QuestRelay:CompassObjectives(caught)
do
  local ref = {quest=95122, index=1, name="Eastsea Raider"}
  local card = {quest=ref.quest, questName="Unchecked Expansion", kind="kill", objectives={ref}}
  log[4] = {questID=ref.quest, title=card.questName}
  local function row(label) return {text=label, type="monster", numFulfilled=3, numRequired=8} end
  objectives[ref.quest] = {row("Eastsea Bombardier x 8"), row("Eastsea Raider x 8")}
  local rows = QuestRelay:StepObjectives(card)
  assert(#rows == 1 and rows[1].ref == ref and rows[1].objective.index == 2,
    "a unique recorded kill-credit label identifies the mob when the client reorders objectives")
  objectives[ref.quest][1] = row("Eastsea Raider x 8")
  assert(#QuestRelay:StepObjectives(card) == 0, "two live rows with the same label cannot identify a mob")
  objectives[ref.quest] = {{text="Eastsea Raider x 8", type="item"}}
  assert(#QuestRelay:StepObjectives(card) == 0, "an item label cannot stand in for kill credit")
  log[4], objectives[ref.quest] = nil, nil
end
do
  dofile("addon/QuestRelay_Guide/DungeonData.lua")
  local ref = {quest=2078, index=1, name="The Threshwackonator 4100"}
  local card = {quest=ref.quest, questName="Gyromast's Revenge", kind="kill", objectives={ref}}
  log[4] = {questID=ref.quest, title=card.questName}
  objectives[ref.quest] = {{text="Gelkak's First Mate", type="use"}, {text="Gelkak's First Mate", type="monster"}}
  local rows = QuestRelay:StepObjectives(card)
  assert(#rows == 1 and rows[1].objective.index == 2, "the robot's kill credit is distinct from activating it")
  log[4], objectives[ref.quest] = nil, nil
end
do
  local name = "Marshal Windsor's Lost Information"
  local windsor = { quest = 4282, questName = "A Shred of Hope", kind = "collect", title = "Collect " .. name,
    objectives = {{ quest = 4282, index = 1, name = name }} }
  log[4] = { title = windsor.questName, questID = windsor.quest }
  objectives[4282] = {{ text = name .. ": 1/1", finished = true }}
  assert(#QuestRelay:StepObjectives(windsor) == 0, "one generic log row cannot identify either document without its item ID")
  local oldBag = QuestRelay.BagItemCount
  QuestRelay.BagItemCount = function(_, id) return id == 11465 and 1 or 0 end
  local rows, context = QuestRelay:StepObjectives(windsor)
  assert(#rows == 1 and not rows[1].objective.done and #context == 1 and context[1].objective.done,
    "the document from Argelmach cannot substitute for the missing copy from Angerforge")
  assert(not QuestRelay:QuestCreditCoversStep(windsor, nil, {}, windsor))
  windsor.objectives[1].index = 2
  assert(QuestRelay:QuestCreditCoversStep(windsor, nil, {}, windsor))
  QuestRelay.BagItemCount = oldBag
  local rescue = { quest = 498, questName = "The Rescue", kind = "use", title = "Use Locked ball and chain",
    objectives = {{ quest = 498, index = 2, name = "Locked ball and chain" }} }
  log[4] = { title = rescue.questName, questID = 498 }
  objectives[498] = {{ text = "Rescue Tog'thar: 1/1", finished = true }, { text = "Rescue Drull: 0/1" }}
  assert(QuestRelay:QuestCreditCoversStep(rescue, nil, {}, rescue), "a shuffled row identifies the rescued prisoner by name")
  rescue.objectives[1].index = 1
  assert(not QuestRelay:QuestCreditCoversStep(rescue, nil, {}, rescue))
  log[4] = nil
end
assert(#entries == 1 and entries[1].name == "Caught!" and #focused == 1 and #other == 1)
assert(focused[1].objective.label == "Dark Iron Geologist slain" and focused[1].objective.have == 0 and focused[1].objective.need == 8)
assert(other[1].objective.label == "Silk Cloth" and other[1].objective.have == 6 and other[1].objective.need == 15,
  "a kill step must also show the current quest's separate collection counter")
objectives[4449][2].text = "Silk Cloth: 9/15"
focused, other = QuestRelay:CompassObjectives(caught)
assert(other[1].objective.have == 9, "supplemental counters must come from the current quest log")

local step = { quest = 1, questName = log[1].title, kind = "collect", title = "Collect Crag Coyote Fang ×10" }
focused, other = QuestRelay:CompassObjectives(step)
assert(#focused == 1 and focused[1].objective.index == 2, "legacy title must select the fangs alone")
assert(#other == 2)
assert(focused[1].objective.have == 6 and focused[1].objective.need == 10)

step.title = "Collect materials"
focused, other = QuestRelay:CompassObjectives(step)
assert(#focused == 0 and #other == 3, "an ambiguous legacy instruction keeps the quest rows as context")

step.title = "Collect Buzzard Gizzard"
step.detail = "For Badlands Reagent Run and Shared Supplies"
focused, other, entries = QuestRelay:CompassObjectives(step)
assert(#entries == 2 and #focused == 2 and #other == 2, "legacy batched instructions retain each quest's progress")
assert(focused[1].quest.name == "Badlands Reagent Run" and focused[2].quest.name == "Shared Supplies")
step.detail = nil

step.objectives = { { quest = 1, index = 1, name = "Buzzard Gizzard" }, { quest = 2, index = 1, name = "Buzzard Gizzard" } }
focused, other = QuestRelay:CompassObjectives(step)
assert(#focused == 2 and #other == 2, "shared collection must retain both quests")
assert(focused[1].quest.id == 1 and focused[1].objective.have == 2 and focused[1].objective.need == 5)
assert(focused[2].quest.id == 2 and focused[2].objective.have == 2 and focused[2].objective.need == 4)
assert(focused[1].objective.label == "Buzzard Gizzard" and focused[2].objective.label == "Buzzard Gizzard")

-- The catalog ordinal is not authoritative when the client lists item and
-- monster objectives in a different order.
objectives[1] = {
  { text = "Young Black Ravager slain: 4/8", type = "monster" },
  { text = "Heavy Fang: 1/3", type = "item" },
  { text = "Black Ravager slain: 2/6", type = "monster" },
}
step.objectives = { { quest = 1, index = 1, name = "Heavy Fang" }, { quest = 1, index = 2, name = "Black Ravager" } }
focused, other = QuestRelay:StepObjectives(step)
assert(#focused == 2 and focused[1].objective.have == 1 and focused[2].objective.have == 2, "mixed client ordering")
assert(#other == 1 and other[1].objective.have == 4)
step.objectives = { { quest = 1, index = 3, name = "Absent Target" } }
assert(#QuestRelay:StepObjectives(step) == 0, "a catalog slot cannot substitute for a missing live name")
step.objectives = { { quest = 1, index = 3 } }
step.title = "Kill Young Black Ravager"
focused, other = QuestRelay:StepObjectives(step)
assert(#focused == 1 and focused[1].objective.have == 4, "an old nameless ref requires the most specific matching target")

-- Old clients expose the numbers only in the localized leaderboard string.
C_QuestLog.GetQuestObjectives = nil
GetNumQuestLeaderBoards = function() return 3 end
GetQuestLogLeaderBoard = function(index)
  return ({ "", "Crag Coyote Fang: 7/10", "Inspect: Broken Monument" })[index], "item", false
end
step.objectives = { { quest = 1, index = 2 } }
step.title = "Collect Crag Coyote Fang ×10"
focused, other = QuestRelay:CompassObjectives(step)
assert(#focused == 1 and focused[1].objective.have == 7 and focused[1].objective.label == "Crag Coyote Fang")
assert(#other == 1 and other[1].objective.label == "Inspect: Broken Monument" and other[1].objective.need == nil)
assert(QuestRelay:ObjectiveCountText(focused[1].objective) == "7/10" and QuestRelay:ObjectiveCountText(other[1].objective) == nil)
GetQuestLogLeaderBoard = function() return "Inspect: Broken Monument", "event", true end
assert(QuestRelay:ObjectiveCountText(QuestRelay:QuestObjectives(1, 1)[1]) == "Done", "a completed unnumbered objective retains its status")
GetQuestLogLeaderBoard = function() return "Crag Coyote Fang: 10/10", "item", nil end
local parsed = QuestRelay:QuestObjectives(1, 1)
assert(parsed[1].have == 10 and not parsed[1].done, "parsing display counts cannot complete a legacy quest")
step.kind = "turnin"
focused, other, entries = QuestRelay:StepObjectives(step)
assert(#focused == 0 and #entries == 1 and entries[1].id == 1)
local countCalls = 0
C_QuestLog.GetNumQuestLogEntries = function() countCalls = countCalls + 1 return #log end
for _, nonQuestAction in ipairs({
  step, { kind = "travel", quest = 1, questName = log[1].title },
  { kind = "collect", shoppingItem = { id = 4389, bagTarget = 4 }, quest = 1, questName = log[1].title },
  { kind = "kill", quest = 0, questName = "", title = "Kill nearby enemies" },
}) do
  focused, other, entries = QuestRelay:CompassObjectives(nonQuestAction)
  assert(#focused == 0 and #other == 0 and #entries == 0 and countCalls == 0,
    "shopping, non-quest and navigation instructions must skip the quest log")
end
focused, other, entries = QuestRelay:StepObjectives(nil)
assert(#focused == 0 and #other == 0 and #entries == 0)

time = function() return 0 end
QuestRelay.Print = function() end
function UnitGUID(unit) if unit == "player" then return "Player-1-ABCD" end end
QuestRelay:InitDB()
local row = "s1~collect~3~Badlands~20~10~1~Quest~Collect~For Quest~0~0~0~0~~0"
local header = "QR1~Objective test~1~60\n"
local countedHeader = "QR1~Objective test~1~60~1\n"
assert(QuestRelay:ImportGuideString(header .. row .. "~1:2,2:1:Fang%2c 100%25"))
local imported = QuestRelay:GetGuide()
assert(imported.steps[1].objectives[2].quest == 2)
assert(imported.steps[1].objectives[2].name == "Fang, 100%")
assert(QuestRelay:EncodeGuideText(imported):match("~1:2,2:1:Fang%%2c 100%%25$"))
assert(QuestRelay:ImportGuideString(header .. row))
assert(not QuestRelay:GetGuide().steps[1].objectives)
assert(not QuestRelay:GetGuide().steps[1].level)
assert(QuestRelay:ImportGuideString(header .. row .. "~~56~54"))
imported = QuestRelay:GetGuide()
assert(imported.steps[1].level == 56 and imported.steps[1].minCombatLevel == 54)
assert(QuestRelay:EncodeGuideText(imported):match("~~56~54$"))
assert(QuestRelay:ImportGuideString(header .. row .. "~~~~4389:4:3"))
imported = QuestRelay:GetGuide()
local shopping = imported.steps[1].shoppingItem
assert(shopping and shopping.id == 4389 and shopping.bagTarget == 4 and shopping.quantity == 3)
assert(QuestRelay:EncodeGuideText(imported):match("~~~~4389:4:3$"))
shopping.perObjectiveCredit = 2
local exchange = QuestRelay:EncodeGuideText(imported)
assert(QuestRelay:ImportGuideString(exchange))
assert(QuestRelay:GetGuide().steps[1].shoppingItem.perObjectiveCredit == 2)
local grind = "s2~reputation~33~Stranglethorn Vale~32~60~0~~Grind 660 Foreman Cozzle~~0~0~0~4723~Foreman Cozzle~0"
assert(QuestRelay:ImportGuideString(header .. grind .. "~~~~~660"))
imported = QuestRelay:GetGuide()
local target = imported.steps[1]
assert(target.killTarget == 660 and target.npc == 4723 and target.npcName == "Foreman Cozzle")
assert(QuestRelay:EncodeGuideText(imported):match("~~~~~660$"))
assert(QuestRelay:ImportGuideString(header .. grind))
assert(QuestRelay:GetGuide().steps[1].killTarget == nil)
local camp = "s3~reputation~33~Stranglethorn Vale~42~18~0~~Farm the camp~~0~0~0~0~~0~~~~~~4723:1:Foreman Cozzle,674:5:Miner%2c 100%25"
assert(QuestRelay:ImportGuideString(header .. camp))
imported = QuestRelay:GetGuide()
local mobs = imported.steps[1].killTargets
assert(mobs and #mobs == 2 and mobs[1].npc == 4723 and mobs[2].name == "Miner, 100%" and mobs[2].count == 5)
assert(QuestRelay:EncodeGuideText(imported) == countedHeader .. camp)
assert(not imported.steps[1].reputationTarget and not imported.steps[1].killGroups)
for _, points in ipairs({7245, -750, 0}) do
  local tracked = camp .. "~21:" .. points .. ":Booty Bay%3a 100%25%2c A%7eB"
  assert(QuestRelay:ImportGuideString(header .. tracked))
  imported = QuestRelay:GetGuide()
  local rep = imported.steps[1].reputationTarget
  assert(rep and rep.faction == 21 and rep.points == points and rep.name == "Booty Bay: 100%, A~B")
  assert(QuestRelay:EncodeGuideText(imported) == countedHeader .. tracked)
end
for _, invalid in ipairs({"21::Booty Bay", "0:10:Booty Bay", "21:42000.5:Booty Bay", "21:43000:Booty Bay"}) do
  assert(QuestRelay:ImportGuideString(header .. camp .. "~" .. invalid))
  imported = QuestRelay:GetGuide()
  assert(not imported.steps[1].reputationTarget and #imported.steps[1].killTargets == 2)
end
local trackedCamp = countedHeader .. camp .. "~21:7245:Booty Bay%3a 100%25"
local groupedCamp = trackedCamp .. "~12:4723:4724,2.5:674:675"
assert(QuestRelay:ImportGuideString(groupedCamp))
imported = QuestRelay:GetGuide()
local groups = imported.steps[1].killGroups
assert(groups and #groups == 2, "shared guides preserve the farm reward groups")
assert(groups[1].repPerKill == 12 and groups[1].npcs[2] == 4724)
assert(groups[2].repPerKill == 2.5 and groups[2].npcs[1] == 674)
assert(QuestRelay:EncodeGuideText(imported) == groupedCamp)
LibDeflate = dofile("addon/QuestRelay_Guide/Libs/LibDeflate/LibDeflate.lua")
local packed = QuestRelay:EncodeGuide()
assert(packed:sub(1, 5) == "QRZ1:" and QuestRelay:ImportGuideString(packed))
assert(QuestRelay:EncodeGuideText(QuestRelay:GetGuide()) == groupedCamp)
for _, invalid in ipairs({"0:1", "-2:1", "1e400:1", "0x10:1", "2.5:0", "2.5:9007199254740992",
    "2.5:1.5", "2.5:", "2.5:1:", "2.5:1,,12:2", "2.5:1:1", "2.5:1,12:1", "12:1,junk:2"}) do
  assert(QuestRelay:ImportGuideString(trackedCamp .. "~" .. invalid))
  imported = QuestRelay:GetGuide()
  assert(not imported.steps[1].killGroups and QuestRelay:EncodeGuideText(imported) == trackedCamp,
    "malformed groups are discarded as a whole: " .. invalid)
end
imported.steps[1].killGroups = {{repPerKill = 2.5, npcs = {1, 2}}, {repPerKill = 12, npcs = {2}}}
assert(QuestRelay:EncodeGuideText(imported) == trackedCamp, "overlapping group metadata must not be shared")
assert(QuestRelay:ImportGuideString(trackedCamp .. "~1e-7:9007199254740991"))
imported = QuestRelay:GetGuide()
assert(imported.steps[1].killGroups[1].repPerKill == 1e-7)
assert(QuestRelay:ImportGuideString(QuestRelay:EncodeGuideText(imported)))
assert(QuestRelay:GetGuide().steps[1].killGroups[1].npcs[1] == 9007199254740991)
local legacyTitle = "Level 60 reputation: Orgrimmar → Exalted"
local dungeonPrefix = header .. "d1~dungeon~3~Badlands~20~10~0~~Run Uldaman~" .. string.rep("~",18)
local planned = "2418:2450:550:Power Stones%2c 100%25%3a Ready%7eset,2278:0:-1000:The Platinum Discs"
assert(QuestRelay:ImportGuideString(dungeonPrefix .. planned))
local run = QuestRelay:GetGuide().steps[1]
assert(run.rewards and run.rewards[1].id == 2418 and run.rewards[1].name == "Power Stones, 100%: Ready~set"
  and run.rewards[1].xp == 2450 and run.rewards[1].money == 550 and run.rewards[2].money == -1000)
assert(QuestRelay:EncodeGuideText(QuestRelay:GetGuide()):match("([^~]+)$") == planned)
assert(QuestRelay:ImportGuideString(QuestRelay:EncodeGuide()))
assert(QuestRelay:GetGuide().steps[1].rewards[2].id == 2278)
for _,invalid in ipairs({"", "0:4:3:Title", "1:-2:0:Title", "1:0:garbage:Title", "1:0:0:",
  "1:0:0:Title,1:0:0:Other", "9007199254740992:0:0:Overflow", "1:0:0:One,broken"}) do
  assert(QuestRelay:ImportGuideString(dungeonPrefix .. invalid))
  run = QuestRelay:GetGuide().steps[1]
  assert(not run.rewards and run.title == "Run Uldaman")
end
local milestone = row:gsub("collect", "reputation"):gsub("~Collect~", "~" .. legacyTitle .. "~")
assert(QuestRelay:ImportGuideString(header .. milestone))
local message
QuestRelay.Print = function(_, value) message = value end
QuestRelay:MarkDone("s1")
assert(message == "Step done: Level 60 reputation: Orgrimmar to Exalted", "legacy milestone uses a supported separator")
assert(QuestRelay:IsDone("s1") and QuestRelay:GetGuide().steps[1].title == legacyTitle)

do
  local captured, refresh
  local ids = {}
  for i = 1, 400 do ids[i] = tostring(i) end
  local snapshot = '{"name":"Élan","zoneName":"Vallée de Strangleronce","questsDone":[' .. table.concat(ids, ",") .. ']}'
  function QuestRelay:ProfileJSON() return snapshot end
  function QuestRelay:ShowTextWindow(_, text, hint, onRefresh)
    captured, message, refresh = text, hint, onRefresh
  end
  local function checkCopy(text)
    assert(text:sub(1, 6) == "QRPZ1:", "profile copies must have their own compressed prefix")
    assert(text:find("\n") and #text < #snapshot, "a quest history should compress into shorter wrapped text")
    for line in text:gmatch("[^\n]+") do assert(#line <= 200) end
    local bytes = LibDeflate:DecodeForPrint((text:sub(7):gsub("%s+", "")))
    assert(LibDeflate:DecompressDeflate(bytes) == snapshot, "the complete profile must round-trip")
  end
  SlashCmdList.QUESTRELAY("profile")
  assert(message:find("Character profile", 1, true) and not message:find("→", 1, true), "profile export directions use in-game characters")
  checkCopy(captured)
  snapshot = snapshot:gsub("Élan", "Brève")
  captured = refresh()
  checkCopy(captured)

  dofile("addon/QuestRelay_Guide/Profile.lua")
  function QuestRelay:ProfileJSON() return snapshot end
  function QuestRelay:PlayerReady() return true end
  function QuestRelay:SkillDebug() return {} end
  local lines = {}
  DEFAULT_CHAT_FRAME = { AddMessage = function(_, text)
    local line = assert(text:match("^|cff9dc2ff([^\n]+)|r$"))
    lines[#lines + 1] = line
  end }
  SlashCmdList.QUESTRELAY("profile chat")
  assert(table.concat(lines, "\n") == captured, "chat must print the same wrapped copy string")
  assert(QuestRelayProfileJSON == snapshot and QuestRelayProfile.json == snapshot, "desktop sync reads the JSON snapshot")

  local library = LibDeflate
  LibDeflate, captured = nil, nil
  QuestRelay:ShowProfileWindow()
  assert(not captured and message:find("compress", 1, true), "a missing compressor should explain the failure")
  LibDeflate = library
end
do
  local function written(id, first, second)
    return { id = id, name = "Desktop route", steps = {
      { id = "s1", title = "First", done = first }, { id = "s2", title = "Second", done = second },
      { id = "s3", title = "Third", done = false },
    } }
  end
  QuestRelayActive = "Desktop route"
  QuestRelayDB.activeByCharacter[QuestRelay:GuidePlayerKey()] = QuestRelayActive
  QuestRelayGuides = { [QuestRelayActive] = written("original", true, false) }
  assert(QuestRelay:CurrentStep().id == "s2", "writing desktop progress starts the guide at the first outstanding action")
  QuestRelay:MarkDone("s3", true)
  QuestRelayGuides[QuestRelayActive] = written("original", false, true)
  assert(QuestRelay:CurrentStep().id == "s1" and QuestRelay:IsDone("s2") and QuestRelay:IsDone("s3"),
    "a new desktop snapshot updates changed marks and retains local progress")
  QuestRelay:ResetProgress()
  QuestRelayGuides[QuestRelayActive] = written("original", false, true)
  assert(not QuestRelay:IsDone("s2"), "reloading with the same desktop snapshot respects the local reset")
  QuestRelay:MarkDone("s1", true)
  QuestRelayGuides[QuestRelayActive] = written("replacement", false, false)
  assert(QuestRelay:CurrentStep().id == "s1", "regenerated routes start with their own step history")
end
print("Objective selection, progress counts and guide-string compatibility passed")
