-- Exercise the Forever kill event and the Classic combat-log fallback.
dofile("tests/addon/frames.lua")
dofile("addon/QuestRelay_Guide/Core.lua")
local createFrame = CreateFrame
local function loadAutomation(direct)
  local frames = {}
  CreateFrame = function(...)
    local frame = createFrame(...)
    function frame:RegisterEvent(event)
      if event == "PARTY_KILL" and not direct then error("unknown event") end
      frames[event] = self
    end
    return frame
  end
  dofile("addon/QuestRelay_Guide/Automation.lua")
  CreateFrame = createFrame
  return frames
end

local events = loadAutomation(true)
local function fire(event, ...)
  assert(events[event], event .. " must be registered")
  events[event]:RunScript("OnEvent", event, ...)
end

local step = { id = "s2", kind = "reputation", npc = 4723, npcName = "Foreman Cozzle", title = "Grind 660 Foreman Cozzle" }
local after = { id = "s3", kind = "note", title = "Next" }
QuestRelayGuides = { Test = { id = "route", name = "Test", steps = {step, after} } }
QuestRelayActive = "Test"
QuestRelay:InitDB()
QuestRelay.Frame = createFrame("Frame")
QuestRelay.RefreshAll = function() end
QuestRelay.Print = function() end
local player, now = "Newby", 10
local group = {pet = "Pet-1", party1 = "Player-1-QA", partypet1 = "Pet-2"}
time = function() return 100 end
GetTime = function() return now end
GetRealmName = function() return "Realm" end
UnitName = function(unit) return unit == "player" and player end
local ids = {Newby="Player-1-A1", Alt="Player-1-B2"}
UnitGUID = function(unit) return unit == "player" and ids[player] or group[unit] end
for _, id in pairs(ids) do QuestRelayDB.activeByCharacter[id] = QuestRelayActive end
GetNumSubgroupMembers = function() return 1 end
local function mob(id, spawn) return "Creature-0-1-0-1-" .. id .. "-" .. spawn end
local function count(n, required)
  local have, need, name = QuestRelay:GrindKillProgress(step)
  assert(have == n and need == (required or 660) and name == "Foreman Cozzle",
    "bad grind progress: " .. tostring(have) .. "/" .. tostring(need))
end
count(0)
local target = mob(4723, "001")
fire("PARTY_KILL", UnitGUID("player"), target)
count(1)
fire("PARTY_KILL", group.pet, mob(4723, "002"))
fire("PARTY_KILL", UnitGUID("player"), target)
fire("PARTY_KILL", "Player-1-stranger", mob(4723, "003"))
fire("PARTY_KILL", group.party1, mob(100, "004"))
fire("UNIT_DIED", mob(4723, "005"))
count(2)
fire("PARTY_KILL", group.party1, mob(4723, "006"))
count(3)
issecretvalue = function(value) return value == "restricted" end
fire("PARTY_KILL", "restricted", mob(4723, "007"))
fire("PARTY_KILL", group.party1, "restricted")
count(3)

QuestRelay:InitDB()
count(3)
QuestRelay:SetCurrent(after.id)
fire("PARTY_KILL", group.party1, mob(4723, "008"))
QuestRelay:SetCurrent(step.id)
count(3)
QuestRelay:SetCurrent(step.id, true)
fire("PARTY_KILL", group.party1, mob(4723, "browsed-active"))
count(4)
player = "Alt"
count(0)
player = "Newby"
count(4)
QuestRelay:MarkDone(step.id, true)
QuestRelay:Prev()
fire("PARTY_KILL", group.party1, mob(4723, "009"))
count(4)
QuestRelay:Unmark(step.id)
QuestRelay:ResetProgress()
count(0)

step.title = "Grind 1,200 Foreman Cozzle"
count(0, 1200)
local punctuated = { kind = "reputation", npcName = "O’Malley", title = "Grind 1’200 O’Malley" }
local h, n, targetName = QuestRelay:GrindKillProgress(punctuated)
assert(h == 0 and n == 1200 and targetName == "O’Malley", "preserve the exact mob name")
step.title = "Farm the mining camp"
step.killTarget = 2
events = loadAutomation(false)
assert(not events.PARTY_KILL and events.COMBAT_LOG_EVENT_UNFILTERED)
local eventType = "PARTY_KILL"
local targetId = 1
CombatLogGetCurrentEventInfo = function()
  return now, eventType, false, group.party1, "Friend", 0, 0, mob(4723, "combat"..targetId), "Foreman Cozzle"
end
fire("COMBAT_LOG_EVENT_UNFILTERED")
count(1, 2)
eventType, targetId = "UNIT_DIED", 2
fire("COMBAT_LOG_EVENT_UNFILTERED")
count(1, 2)
eventType = "PARTY_KILL"
fire("COMBAT_LOG_EVENT_UNFILTERED")
targetId = 3
fire("COMBAT_LOG_EVENT_UNFILTERED")
count(2, 2)
assert(QuestRelay:CurrentStep() == step and not QuestRelay:IsDone(step.id), "leave completion to the player")
step.killTarget = 4
count(0, 4)
step.killTarget, step.npc = 2, 1234
count(0, 2)
assert(QuestRelay:GrindKillProgress(after) == nil)
assert(QuestRelay:GrindKillProgress({kind="reputation", title="Turn in Armaments", npc=4723}) == nil)
step.npc, step.npcName, step.killTarget = nil, nil, nil
step.killTargets = { { npc = 4723, name = "Foreman Cozzle", count = 1 }, { npc = 674, name = "Miner", count = 3 } }
events = loadAutomation(true)
local function campCounts(cozzle, miner)
  local rows = QuestRelay:CompassObjectives(step)
  assert(#rows == 2, "both species have a visible counter")
  assert(rows[1].objective.label == "Foreman Cozzle" and rows[1].objective.have == cozzle and rows[1].objective.need == 1)
  assert(rows[2].objective.label == "Miner" and rows[2].objective.have == miner and rows[2].objective.need == 3)
end
fire("PARTY_KILL", group.party1, mob(674, "mixed01"))
fire("PARTY_KILL", group.pet, mob(4723, "mixed02"))
fire("PARTY_KILL", group.pet, mob(4723, "mixed03"))
fire("PARTY_KILL", group.pet, mob(675, "mixed04"))
campCounts(1, 1)
QuestRelay:InitDB()
QuestRelay:SetCurrent(after.id)
fire("PARTY_KILL", group.pet, mob(674, "mixed05"))
QuestRelay:SetCurrent(step.id)
campCounts(1, 1)
fire("PARTY_KILL", group.pet, mob(674, "mixed06"))
campCounts(1, 2)
player = "Alt"
campCounts(0, 0)
player = "Newby"
campCounts(1, 2)
-- The faction's cumulative points can change even when no listed mob is killed.
local secondFarm = {id="s4", kind="reputation", reputationTarget={faction=470, points=-2500, name="Ratchet"}}
local laterFarm = {id="s5", kind="reputation", reputationTarget={faction=21, points=9000, name="Booty Bay"}}
QuestRelayGuides.Test.steps = {step, secondFarm, after, laterFarm}
step.reputationTarget = {faction=21, points=9000, name="Booty Bay"}
local live = {
  [21] = {factionID=21, name="Bahía del Botín", currentStanding=8998, currentReactionThreshold=3000},
  [470] = {factionID=470, name="Ratchet", currentStanding=-2400, currentReactionThreshold=-3000},
}
C_Reputation = {GetFactionDataByID = function(id) return live[id] end}
fire("UPDATE_FACTION")
assert(not QuestRelay:IsDone(step.id) and QuestRelay:CurrentStep() == step, "below the absolute target")
local current, goal, localized = QuestRelay:ReputationFarmProgress(step)
assert(current == 8998 and goal == 9000 and localized == "Bahía del Botín", "show live cumulative standing and planned finish")
QuestRelay:SetCurrent(step.id, true)
live[21].currentStanding, live[21].currentReactionThreshold = 9003, 9000
fire("UPDATE_FACTION")
assert(QuestRelay:IsBrowsing() and not QuestRelay:IsDone(step.id), "keep a deliberately browsed farm in view")
QuestRelay:ResumeProgress()
fire("UPDATE_FACTION")
assert(QuestRelay:IsDone(step.id) and QuestRelay:IsDone(secondFarm.id), "a faction gain completes adjacent met targets with partial or zero kill credit")
assert(QuestRelay:CurrentStep() == after and not QuestRelay:IsDone(laterFarm.id), "stop at the next unrelated action")
QuestRelay:MarkDone(after.id, true)
QuestRelay:CheckCurrentObjectives()
assert(QuestRelay:IsDone(laterFarm.id), "recognize a target already met when an earlier action finishes")

-- An unknown or unreadable live value must never stand in for a real zero.
QuestRelay:ResetProgress()
step.reputationTarget.points = 0
C_Reputation.GetFactionDataByID = function() return nil end
fire("UPDATE_FACTION")
local unknown, zero, fallback = QuestRelay:ReputationFarmProgress(step)
assert(unknown == nil and zero == 0 and fallback == "Booty Bay" and not QuestRelay:IsDone(step.id))
C_Reputation.GetFactionDataByID = function() return { name="Booty Bay", currentStanding="restricted" } end
fire("UPDATE_FACTION")
assert(not QuestRelay:IsDone(step.id))
C_Reputation = nil
GetFactionInfoByID = function(id)
  if id == 21 then return "Booty Bay", "", 4, 0, 3000, 0, false, true, false, false, false, false, true, 21 end
end
fire("UPDATE_FACTION")
assert(QuestRelay:IsDone(step.id) and QuestRelay:CurrentStep() == secondFarm, "legacy faction API reports a real zero at Neutral")
assert(QuestRelay:ReputationFarmProgress(after) == nil)

-- An existing single-species guide can credit verified alternatives without reimport.
local pirates = {id="pirates", kind="reputation", npc=4505, npcName="Bloodsail Deckhand", killTarget=5,
  reputationTarget={faction=21, points=10000, name="Booty Bay"}}
QuestRelayGuides.Test.steps = {pirates, after}
QuestRelay:ResetProgress()
live[21].currentStanding = 4500
C_Reputation = {GetFactionDataByID = function(id) return live[id] end}
local level = 47
UnitLevel = function(unit) return unit == "player" and level end
local function kill(id, spawn, source)
  fire("PARTY_KILL", source or group.party1, mob(id, spawn))
end
kill(1562, "mage")
kill(1565, "dog")
kill(1565, "dog")
kill(1565, "stranger", "Player-1-stranger")
kill(2547, "named")
kill(4723, "cozzle")
fire("UPDATE_FACTION")
local pirateHave, pirateNeed, pirateLabel = QuestRelay:GrindKillProgress(pirates)
assert(pirateHave == 2 and pirateNeed == 5, "either a Mage or Sea Dog credits one regular kill on a Deckhand guide")
assert(pirateLabel:find("Bloodsail") and pirateLabel ~= pirates.npcName, "the instruction identifies interchangeable crew")
QuestRelay:InitDB()
assert(QuestRelay:GrindKillProgress(pirates) == 2, "previous kill credit survives a reload")

-- Outside the verified standing, keep the explicit guide instruction and prior credit.
live[21].currentStanding = 9000
kill(1562, "honoredmage")
kill(4505, "honoreddeck")
local honoredHave, _, honoredLabel = QuestRelay:GrindKillProgress(pirates)
assert(honoredHave == 3 and honoredLabel == "Bloodsail Deckhand", "unlisted alternatives stop at Honored")
live[21].currentStanding = nil
kill(1562, "unknownstanding")
assert(QuestRelay:GrindKillProgress(pirates) == 3, "unreadable standing cannot unlock alternative kills")
live[21].currentStanding = 4500
pirates.reputationTarget.faction = 72
kill(1565, "otherfaction")
assert(QuestRelay:GrindKillProgress(pirates) == 3, "an unrelated reputation goal cannot unlock Booty Bay alternatives")
for _, faction in ipairs({369, 470, 577}) do
  pirates.reputationTarget.faction = faction
  live[faction] = {factionID=faction, currentStanding=4500}
  QuestRelay:ResetProgress()
  kill(1565, "spillover" .. faction)
  assert(QuestRelay:GrindKillProgress(pirates) == 1, "a Sea Dog pays the same spillover on cartel town " .. faction)
  live[21].currentStanding = 9000
  kill(1565, "capped" .. faction)
  assert(QuestRelay:GrindKillProgress(pirates) == 1, "the Booty Bay cap gates the unlisted kill even with a Friendly recipient")
  live[21].currentStanding = 4500
end
level = 53 -- A level 40 Mage is gray. A level 43 Deckhand and level 44 Sea Dog still pay full reputation.
kill(1562, "graymage")
assert(QuestRelay:GrindKillProgress(pirates) == 1, "a gray pirate cannot substitute for a full-payout pirate")
kill(1565, "notgraydog")
assert(QuestRelay:GrindKillProgress(pirates) == 2, "a full-payout alternative still counts")
level = 47
pirates.reputationTarget.faction = 21

-- Preserve previously saved per-species progress and combine like quotas on a mixed guide.
pirates.killTargets = {
  {npc=4505, name="Bloodsail Deckhand", count=2}, {npc=2547, name="Ironpatch", count=1},
  {npc=1565, name="Bloodsail Sea Dog", count=3}, {npc=2549, name="Garr Salthoof", count=2},
}
QuestRelay:ResetProgress()
live[21].currentStanding = 9000
kill(4505, "olddeck1")
kill(4505, "olddeck2")
kill(1565, "olddog")
kill(2547, "oldnamed")
QuestRelay:InitDB()
live[21].currentStanding = 4500
local function poolCounts(common, named)
  local rows = QuestRelay:CompassObjectives(pirates)
  assert(#rows == 2, "one shared objective per reward amount")
  local first, second = rows[1].objective, rows[2].objective
  assert(first.label:find("Bloodsail") and first.have == common and first.need == 5, "sum all regular crew quotas and existing credits")
  assert(second.label:find("Bloodsail") and second.label ~= first.label and second.have == named and second.need == 3,
    "named pirates have a separate shared quota")
end
poolCounts(3, 1)
kill(4505, "deckfull")
kill(1562, "mixedmage")
kill(2551, "brutus")
kill(2547, "ironpatchagain")
kill(4723, "named-but-unrelated")
poolCounts(5, 3)
assert(not QuestRelay:IsDone(pirates.id), "meeting the estimated kill quotas cannot complete an unmet standing goal")
live[21].currentStanding = 10005
fire("UPDATE_FACTION")
assert(QuestRelay:IsDone(pirates.id), "the live faction goal remains authoritative regardless of kill source")

-- Match the legacy suggested mix by target name and distinguish each payout even if its order changes.
local oldFarm = {id="oldmix", kind="reputation", reputationTarget={faction=369, points=6260, name="Gadgetzan"},
  killTargets={
    {npc=4505, name="Bloodsail Deckhand", count=1}, {npc=1564, name="Bloodsail Warlock", count=1},
    {npc=1563, name="Bloodsail Swashbuckler", count=2},
  },
  detail="Bloodsail Swashbuckler ×2 (0.5 rep/kill), Bloodsail Deckhand ×1 (2.5 rep/kill), Bloodsail Warlock ×1 (0.5 rep/kill). Estimated Gadgetzan +4 rep.",
}
QuestRelayGuides.Test.steps = {oldFarm, after}
QuestRelay:ResetProgress()
level = 53
live[21].currentStanding, live[369].currentStanding = nil, nil
kill(1564, "startwarlock")
kill(1564, "secondwarlock")
kill(1562, "unknownstandingmage")
local function oldCounts(full, gray)
  local rows = QuestRelay:CompassObjectives(oldFarm)
  assert(#rows == 2, "the legacy mix keeps its two different payouts, including with unreadable standing")
  assert(rows[1].objective.have == full and rows[1].objective.need == 1, "only the higher payout advances the Deckhand quota")
  assert(rows[2].objective.have == gray and rows[2].objective.need == 3, "either listed gray target advances the lower payout")
end
oldCounts(0, 2)
QuestRelay:InitDB()
oldCounts(0, 2)
live[21].currentStanding, live[369].currentStanding = 4000, 5150
kill(1562, "graymagespillover")
oldCounts(0, 3)
kill(1562, "graymageoverflow")
oldCounts(0, 4)
kill(1565, "fullseadog")
oldCounts(1, 4)

-- A legacy non-pirate camp can group explicit payouts, including names which overlap.
local camp = {id="legacycamp", kind="reputation", reputationTarget=oldFarm.reputationTarget,
  killTargets={
    {npc=801, name="Guard", count=1}, {npc=802, name="Veteran Guard", count=1},
    {npc=803, name="Skirmisher", count=2}, {npc=804, name="Patrol", count=1},
  },
  detail="Veteran Guard ×1 (12 rep/kill), Skirmisher ×2 (2.5 rep/kill), Guard ×1 (2.5 rep/kill).",
}
QuestRelayGuides.Test.steps = {camp, after}
QuestRelay:ResetProgress()
kill(801, "guardpatrol1")
kill(801, "guardpatrol2")
local campRows = QuestRelay:CompassObjectives(camp)
assert(#campRows == 3 and campRows[1].objective.have == 2 and campRows[1].objective.need == 3
  and campRows[1].objective.label:find("Skirmisher"), "the Guard shares the explicit Skirmisher rate")
assert(campRows[2].objective.have == 0 and campRows[2].objective.need == 1 and campRows[3].objective.have == 0,
  "a longer name ending in Guard and a target with no payout stay separate")

-- New exports identify equal payouts for other camps without relying on display text.
local grouped = {id="newmix", kind="reputation", reputationTarget={faction=369, points=6260, name="Gadgetzan"},
  killTargets={{npc=701, name="Guard", count=1}, {npc=702, name="Scout", count=2}, {npc=703, name="Captain", count=1}},
  killGroups={{repPerKill=2.5, npcs={701, 702}}, {repPerKill=12, npcs={703}}},
}
QuestRelayGuides.Test.steps = {grouped, after}
QuestRelay:ResetProgress()
kill(701, "guard1")
kill(701, "guard1")
kill(701, "guard2")
kill(703, "captain")
kill(703, "anothercaptain")
kill(704, "unrelated")
local rows = QuestRelay:CompassObjectives(grouped)
local same, higher = rows[1].objective, rows[2].objective
assert(#rows == 2 and same.have == 2 and same.need == 3 and same.label:find("Guard") and same.label:find("Scout")
  and same.label:find(" or "), "repeated Guard kills advance either Guard or Scout and each GUID counts once")
assert(higher.have == 2 and higher.need == 1, "additional Captain kills still count toward live standing without advancing the lower-rate quota")
QuestRelay:InitDB()
assert(QuestRelay:CompassObjectives(grouped)[1].objective.have == 2, "the generic shared count survives reload")
live[369].currentStanding = 6260
fire("UPDATE_FACTION")
assert(QuestRelay:IsDone(grouped.id) and QuestRelay:CurrentStep() == after, "another source can complete the faction target with kills still pending")

grouped = {id="newsingle", kind="reputation", npc=701, npcName="Guard", killTarget=5,
  reputationTarget=grouped.reputationTarget, killGroups={{repPerKill=2.5, npcs={701, 702}}}}
QuestRelayGuides.Test.steps = {grouped, after}
live[369].currentStanding = 5100
QuestRelay:ResetProgress()
kill(702, "singlealternatescout")
kill(703, "singlecaptain")
local total, quota = QuestRelay:GrindKillProgress(grouped)
assert(total == 1 and quota == 5, "single-target guides accept only explicitly grouped alternatives")
-- A saved farm generated at 47 has two full-rate groups. By level 53 the
-- Mage and Warlock are gray, while Deckhands still give full credit.
grouped.id, grouped.level = "leveled", 47
grouped.npc, grouped.killTarget = nil, nil
grouped.killTargets = {{npc=4505, name="Bloodsail Deckhand", count=2}, {npc=1564, name="Bloodsail Warlock", count=2}}
grouped.killGroups = {{repPerKill=2.5, npcs={4505, 1564, 1562}}}
level = 53
QuestRelay:ResetProgress()
kill(1562, "leveledmage")
local leveled = QuestRelay:CompassObjectives(grouped)
assert(#leveled == 2 and leveled[1].objective.have == 0 and leveled[2].objective.have == 1
  and leveled[1].objective.farmKillsLeft < leveled[2].objective.farmKillsLeft,
  "after a level change only pirates still paying the same amount share credit")

-- A manual completion followed by Previous must not silence a still-needed farm.
local deadwood = {id="felwood", kind="reputation", title="Farm Timbermaw Hold reputation in Felwood",
  reputationTarget={faction=576, name="Timbermaw Hold", points=1865},
  killTargets={{npc=7154, name="Deadwood Gardener", count=84}, {npc=7153, name="Deadwood Warrior", count=153},
    {npc=7155, name="Deadwood Pathfinder", count=56}},
  killGroups={{repPerKill=5, npcs={7154, 7153, 7155}}},
}
QuestRelayGuides.Test.steps = {deadwood, after}
live[576] = {factionID=576, currentStanding=1790}
QuestRelay:ResetProgress()
QuestRelay:MarkDone(deadwood.id, true)
kill(7153, "offstep")
QuestRelay:Prev()
local function deadwoodCounts(have, left)
  local row = QuestRelay:CompassObjectives(deadwood)[1].objective
  assert(row.have == have and row.need == 293, "record only observed Deadwood kills on the selected farm")
  assert(row.farmKillsLeft == left, "estimate remaining Deadwood from live Timbermaw standing")
  assert(QuestRelay:IsDone(deadwood.id) and QuestRelay:IsBrowsing() and QuestRelay:CurrentStep() == deadwood,
    "tracking must not undo the manual mark or move the player out of browse mode")
end
kill(7153, "warrior", UnitGUID("player"))
kill(7153, "warrior")
kill(7155, "stranger", "Player-1-stranger")
kill(701, "othercamp")
live[576].currentStanding = 1795
fire("UPDATE_FACTION")
deadwoodCounts(1, 14)
QuestRelay:InitDB()
kill(7154, "gardener")
kill(7155, "pathfinder")
live[576].currentStanding = 1806
fire("FACTION_STANDING_CHANGED")
deadwoodCounts(3, 12)
live[576].currentStanding = nil
kill(7153, "unknown")
deadwoodCounts(3, nil)
live[576].currentStanding = 1865
fire("UPDATE_FACTION")
kill(7153, "met")
deadwoodCounts(3, 0)

-- The planned number can also be too low. Keep counting until the live goal.
live[576].currentStanding = 1800
deadwood.killTargets = {{npc=7153, name="Deadwood Warrior", count=1}}
QuestRelay:ResetProgress()
kill(7153, "first")
kill(7153, "extra")
local over = QuestRelay:CompassObjectives(deadwood)[1].objective
assert(over.have == 2 and over.farmKillsLeft == 13 and not over.done, "a single payout does not cap live progress")
deadwood.killTargets = nil
deadwood.npc, deadwood.npcName, deadwood.killTarget = 7153, "Deadwood Warrior", 1
QuestRelay:ResetProgress()
QuestRelay:MarkDone(deadwood.id, true)
QuestRelay:Prev()
kill(7153, "single")
kill(7154, "singleextra")
assert(QuestRelay:GrindKillProgress(deadwood) == 2, "a single-target export can resume and exceed the planned quota too")
print("Reputation farm live completion, kill credit, persistence and legacy guides passed")

dofile("addon/QuestRelay_Guide/Profile.lua")
local parent = {factionID=169, name="Steamwheedle Cartel", isHeader=true, reaction=5,
  currentStanding=8646, currentReactionThreshold=3000, nextReactionThreshold=9000}
local town = {factionID=2827, name="Powderfuse", reaction=5,
  currentStanding=8648, currentReactionThreshold=3000, nextReactionThreshold=9000}
local category = {factionID=999, name="Category", isHeader=true, reaction=4,
  currentStanding=0, currentReactionThreshold=0, nextReactionThreshold=3000}
local flagged = {factionID=67, name="Horde", isHeader=true, isHeaderWithRep=true, reaction=4,
  currentStanding=0, currentReactionThreshold=0, nextReactionThreshold=3000}
local rows = {parent, category, town}
C_Reputation = {
  GetNumFactions=function() return #rows end,
  GetFactionDataByIndex=function(i) return rows[i] end,
  GetFactionDataByID=function(id) return id == 169 and parent or id == 999 and category or nil end,
}
GetFactionInfoByID = nil
local function checkCartel()
  local seen = {}
  for _, row in ipairs(QuestRelay:Reputations()) do
    assert(not seen[row.id], "a faction can appear only once in the profile")
    seen[row.id] = row
  end
  assert(seen[169] and seen[169].value == 8646 and seen[169].standing == 5,
    "capture the actual standing of a reputation-bearing header")
  assert(seen[2827] and not seen[999], "retain towns, omit decorative headers")
  assert(QuestRelay:LiveFactionStanding(169) == 8646 and QuestRelay:LiveFactionStanding(999) == nil,
    "use the same header standing to track farm progress")
end
checkCartel()
rows = {town, category, town}
checkCartel() -- the pane can omit a collapsed header
local function legacy(row)
  if row then return row.name, "", row.reaction, row.currentReactionThreshold, row.nextReactionThreshold,
    row.currentStanding, false, true, row.isHeader, false, false, false, true, row.factionID end
end
C_Reputation = nil
GetNumFactions = function() return #rows end
GetFactionInfo = function(i) return legacy(rows[i]) end
GetFactionInfoByID = function(id) return legacy(id == 169 and parent or id == 999 and category) end
checkCartel()
rows = {parent, town, category}
checkCartel()
parent.reaction = nil
assert(#QuestRelay:Reputations() == 1, "never invent a rank for a header with missing native data")
parent.reaction, parent.currentStanding = 5, nil
assert(#QuestRelay:Reputations() == 1 and QuestRelay:LiveFactionStanding(169) == nil,
  "never report zero when the native API omits the standing")
local placeholder = {factionID=169, name=parent.name, isHeader=true, reaction=4,
  currentStanding=0, currentReactionThreshold=0, nextReactionThreshold=0}
parent.currentStanding = 8646
rows = {placeholder, town, category}
checkCartel()
C_Reputation = {
  GetNumFactions=function() return 3 end,
  GetFactionDataByIndex=function(i) return ({placeholder, category, flagged})[i] end,
  GetFactionDataByID=function() return nil end,
}
GetFactionInfoByID = nil
local onlyFlagged = QuestRelay:Reputations()
assert(#onlyFlagged == 1 and onlyFlagged[1].id == 67 and onlyFlagged[1].value == 0,
  "export a real neutral header, omit categories and empty cartel placeholders")
print("Modern and legacy reputation header sync and tracking passed")

-- Reading a collapsed pane must never change reputationsCollapsed during login.
local toggles = 0
local function toggle() toggles = toggles + 1 end
local hidden = {factionID=576, name="Timbermaw Hold", reaction=3,
  currentStanding=-350, currentReactionThreshold=-3000, nextReactionThreshold=0}
local function checkHidden()
  local list = QuestRelay:Reputations()
  assert(toggles == 0, "profile sync changed a reputation header")
  assert(#list == 2, "one visible and one hidden faction should be exported")
  assert(list[2].id == 576 and list[2].value == -350 and list[2].standing == 3)
end
QuestRelay.DungeonData = {factions={[576]="Timbermaw Hold",[2827]="Powderfuse"}}
category.isCollapsed = true
rows = {category, town}
C_Reputation = {
  GetNumFactions=function() return #rows end, GetFactionDataByIndex=function(i) return rows[i] end,
  GetFactionDataByID=function(id) if id == 576 then return hidden end end,
  ExpandFactionHeader=toggle, CollapseFactionHeader=toggle,
}
checkHidden()
C_Reputation = nil
ExpandFactionHeader, CollapseFactionHeader = toggle, toggle
GetFactionInfoByID = function(id) return legacy(id == 576 and hidden or nil) end
checkHidden()

local message, finished, active
function QuestRelay:Print(text) message=text end
function QuestRelay:MarkDone(id) finished=id end
function QuestRelay:CurrentStep() return active end
function QuestRelay:IsBrowsing() return false end
for _, title in ipairs({"Level 60 reputation: Timbermaw Hold to Exalted","No reliable Timbermaw Hold source left",
    "Thunder Bluff repeatable estimate reached","Reputation farming deferred","First Aid goal of 300 needs follow-up"}) do
  active = {id="info", kind=title:match("follow%-up") and "note" or "reputation",title=title,detail="More reputation."}
  message, finished = nil,nil
  QuestRelay:CheckCurrentObjectives()
  assert(finished=="info" and message:find(title,1,true) and message:find(active.detail,1,true),
    "route notices should appear once without holding up progress: "..title)
end
finished=nil
active = {id="real",kind="reputation",title="Turn in Additional Runecloth",quest=7796,deliveryCount=12}
QuestRelay:CheckCurrentObjectives()
assert(not finished, "real exchanges must still wait for receipts")
