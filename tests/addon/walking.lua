-- Exercise both clipboard formats and the movement that drives the live guide.
dofile("addon/QuestRelay_Guide/LootWaypoints.lua")
dofile("addon/QuestRelay_Guide/Core.lua")
SlashCmdList = {}
dofile("addon/QuestRelay_Guide/Commands.lua")
dofile("addon/QuestRelay_Guide/Walking.lua")
time = os.time
function UnitGUID(unit) if unit == "player" then return "Player-1-ABCD" end end
QuestRelay:InitDB()
function QuestRelay:Print() end
function QuestRelay:RefreshAll() end

-- A 1,000 by 2,000 yard continent. Increasing map X moves east,
-- increasing map Y moves south. World map 0 is distinct from UI map 1415.
local pc, pn, pw, riding = 0, 0, 0, false
function QuestRelay:WorldPos(map, x, y)
  if map == 1415 then return 0, -2000*y, -1000*x end
  if map == 1414 then return 1, -2000*y, -1000*x end
  if map == 2521 then return 2991, -2000*y, -1000*x end
end
function QuestRelay:PlayerWorldPos() return pc, pn, pw end
function QuestRelay:MapForZone(name) return name == "West" and 1414 or 1415 end
function UnitOnTaxi() return riding end
local function stand(map, x, y) pc, pn, pw = QuestRelay:WorldPos(map, x, y) end

local path = "1415:10000,10000;10000,25000;40000,25000;40000,50000"
local arrival = "1414:10000,50000;30000,50000;30000,70000"
local step = { id = "walk", kind = "travel", x = 40, y = 50, zoneName = "East", walkPath = path }
local boat = { id = "boat", kind = "transport", x = 40, y = 50, zoneName = "East", walkPath = path, arrivalPath = arrival }
local stop = { id = "stop", kind = "accept", x = 30, y = 70, zoneName = "West" }
local guide = { name = "Terrain", steps = { step, boat, stop } }
local plain = QuestRelay:EncodeGuideText(guide)
assert(QuestRelay:ImportGuideString(plain))
local copied = QuestRelay:GetGuide()
assert(copied.steps[2].walkPath == path and copied.steps[2].arrivalPath == arrival,
  "the boarding and landing walks must survive the desktop-compatible row format")
LibDeflate = dofile("addon/QuestRelay_Guide/Libs/LibDeflate/LibDeflate.lua")
local packed = QuestRelay:EncodeGuide()
assert(packed:sub(1, 5) == "QRZ1:" and QuestRelay:ImportGuideString(packed))
assert(QuestRelay:GetGuide().steps[2].arrivalPath == arrival)
local prefix = "WAY1~Old~1~60\na~travel~1~East~20~20~0~~Walk~"
assert(QuestRelay:ImportGuideString(prefix) and not QuestRelay:GetGuide().steps[1].walkPath)
local archived = LibDeflate:EncodeForPrint(LibDeflate:CompressDeflate(prefix))
assert(QuestRelay:ImportGuideString("WAYZ1:" .. archived))
assert(QuestRelay:EncodeGuideText(QuestRelay:GetGuide()):match("^QR1~"))
assert(not QuestRelay:ImportGuideString(prefix:gsub("^WAY1", "OTHER1")))
local header, row = plain:match("([^\n]+)\n([^\n]+)")
header = header:gsub("~%d+$", "~1") -- Each malformed-field fixture contains only its first step.
row = row:sub(1, #row - #path)
for _, bad in ipairs({ "1416:0,0;1,1", "1415:1,2", "1415:1,2;", "1415:1,2;;3,4", "1415:1,2;3,-4",
    "1415:1,2;100001,0", "1415:1e2,2;1,4", "1415:" .. string.rep("0,0;", 2048) .. "0,0" }) do
  assert(QuestRelay:ImportGuideString(header .. "\n" .. row .. bad .. "~" .. arrival))
  local imported = QuestRelay:GetGuide().steps[1]
  assert(imported.walkPath == nil and imported.arrivalPath == arrival, "one malformed field invalidated a usable landing")
end
local map, edge = QuestRelay:DecodeWalk("1415:0,0;100000,100000")
assert(map == 1415 and edge[1].x == 0 and edge[2].y == 1 and edge[2].mapID == 1415)

function QuestRelay:Steps() return guide.steps end
local function target(s, x, y)
  local point, index, points = QuestRelay:WalkingTarget(s)
  assert(point and point.x == x and point.y == y and points[index] == point, "unexpected walking turn")
  local id, route, nextTurn = QuestRelay:ActiveWalk(s)
  assert(id == point.mapID and route == points and nextTurn == index, "map and compass disagree about the active turn")
end
stand(1415, .1, .1)
target(step, .1, .25)
-- The map needs progress between vertices, including when standing a few
-- yards to one side. An off-route detour cannot undo a completed stretch.
stand(1415, .109, .175)
local _, walkPoints, turn, _, phase, fraction = QuestRelay:ActiveWalk(step)
assert(phase == "approach" and turn == 2 and fraction and math.abs(fraction - .5) < .00001,
  "the live line should start halfway along the segment when the player has walked halfway")
stand(1415, .11, .13)
local _, _, _, _, _, earlier = QuestRelay:ActiveWalk(step)
assert(earlier == fraction, "doubling back should not restore trail that has already been walked")
stand(1415, .85, .99)
assert(not QuestRelay:ActiveWalk(step))
local lastPoints, lastTurn, lastFraction, lastPhase, lastSlot = QuestRelay:LastWalkProgress(step)
assert(lastPoints == walkPoints and lastTurn == turn and lastFraction == fraction and lastPhase == phase and lastSlot == "approach",
  "walking off the trail should preserve the last confirmed point")
stand(1415, .1, .249)
target(step, .4, .25)
local _, _, nextTurn, _, _, atCorner = QuestRelay:ActiveWalk(step)
assert(nextTurn == 3 and atCorner == 0, "a turn advanced by proximity must clip on its outgoing segment")
stand(1415, .4, .29)
target(step, .4, .5)
-- A new step object represents changing guides or reloading midway, even
-- when both guide authors used the same step ID.
local reload = { id = step.id, kind = "travel", walkPath = path }
target(reload, .4, .5)
stand(1415, .85, .99)
assert(not QuestRelay:WalkingTarget(reload), "an unrelated route cannot steer an off-path player")
local preview = {id = "preview", walkPath = path}
stand(1415, .49, .4)
assert(not QuestRelay:WalkingTarget(preview), "the player is 90 yards off the path")
local _, trail, i, _, _, previewFraction = QuestRelay:ActiveWalk(preview, 150)
assert(trail and trail[i].y == .5 and previewFraction == nil and not QuestRelay:LastWalkProgress(preview),
  "the nearby route should stay visible without treating a viewport preview as progress")
stand(1415, .1, .1)
target(preview, .1, .25)
stand(1415, .4, .499)
local _, _, final, _, _, complete = QuestRelay:ActiveWalk(preview)
assert(final == #trail and complete == 1, "arriving within turn tolerance finishes the approach")
stand(1415, .4, .42)
QuestRelay:ActiveWalk(preview)
local _, last, done = QuestRelay:LastWalkProgress(preview)
assert(last == #trail and done == 1, "walking around the farm should not reopen the finished approach")
assert(not QuestRelay:LastWalkProgress(step), "a different card inherited this farm's arrival")
local diagonal = {walkPath = "1415:10000,10000;30000,30000"}
stand(1415, .2, .225)
local _, _, _, _, _, inYards = QuestRelay:ActiveWalk(diagonal)
assert(inYards and math.abs(inYards - .6) < .00001, "diagonal projection must account for unequal map axes")
stand(1414, .4, .29)
assert(not QuestRelay:WalkingTarget(reload), "the same XY on another continent cannot match this walk")
stand(1415, .1, .2)
target(boat, .1, .25)
riding = true
local p, _, _, reason = QuestRelay:WalkingTarget(boat)
assert(not p and reason == "In transit", "walking arrows must pause while riding")
stand(1414, .1, .5)
riding = false
target(boat, .3, .5)
local _, _, _, _, ownArrival = QuestRelay:LastWalkProgress(boat)
assert(ownArrival == "arrival", "a transport card on its own landing must trim the arrival slot")
-- The boat (or taxi) step normally completes at boarding. The next
-- action should keep steering from landing until the player reaches it.
target(stop, .3, .5)
stand(1414, .3, .58)
target(stop, .3, .7)
local _, landing = QuestRelay:DecodeWalk(arrival)
local arrivedPoints, arrivedTurn, arrivedFraction, arrivedPhase, arrivedSlot = QuestRelay:LastWalkProgress(stop)
assert(arrivedPoints == landing and arrivedTurn == 3 and math.abs(arrivedFraction - .4) < .00001
  and arrivedPhase == "arrival" and arrivedSlot == "previousArrival", "tracking after the boat advances should trim its landing leg")
local skipped = { id = stop.id, kind = "kill", zoneName = "West", x = 90, y = 80 }
guide.steps[3] = skipped
assert(not QuestRelay:WalkingTarget(skipped), "a skipped or reordered step inherited an unrelated landing walk")
local onward = {id = "onward", kind = "travel", walkPath = "1414:30000,70000;50000,70000;50000,80000"}
guide.steps[3] = onward
stand(1414, .1, .5)
target(onward, .3, .5)
-- Combat, a reload or a long frame can carry the player past the junction
-- without ever sampling its exact location.
stand(1414, .32, .7)
target(onward, .5, .7)
-- A ramp can reach a different floor at its starting XY. The player at
-- its foot must first follow the ramp instead of skipping to the end.
local ramp = { id = "ramp", walkPath = "1414:30000,50000;50000,50000;50000,60000;30000,50000" }
stand(1414, .3, .5)
target(ramp, .5, .5)
-- AutoFly advances the guide as soon as the flight takes off. A second
-- flight's boarding approach must still be usable after the first lands.
local connection = {id = "connection", kind = "fly", zoneName = "East", x = 40, y = 50, walkPath = path}
riding = true
assert(not QuestRelay:WalkingTarget(connection))
riding = false
stand(1415, .1, .11)
target(connection, .1, .25)
-- A horizontal crossing can also be a bridge over a lower trail. A player
-- reversing from the flight master remains on the known segment through it.
local crossing = {id="crossing", kind="fly", zoneName="East", x=50, y=10,
  walkPath="1415:10000,20000;90000,20000;90000,50000;50000,50000;50000,10000"}
stand(1415, .5, .1)
target(crossing, .5, .1)
stand(1415, .5, .2)
target(crossing, .5, .1)
-- A teleport onto a genuinely earlier section can reacquire that section.
stand(1415, .25, .2)
target(crossing, .9, .2)
-- Boats do not set UnitOnTaxi. Once the player leaves the boarding point
-- aboard the ship the guide should never send them back to the dock.
stand(1415, .4, .5)
target(boat, .4, .5)
stand(1415, .55, .6)
p, _, _, reason = QuestRelay:WalkingTarget(boat)
assert(not p and reason == "In transit", "a departing boat directed the player back to its dock")
stand(1414, .1, .5)
target(boat, .3, .5)
stand(1414, .9, .99)
p, _, _, reason = QuestRelay:WalkingTarget(boat)
assert(not p and reason == "Off ground path", "the player who left the landing walk was reported as still riding")
local island = {id = "isle", kind = "travel", walkPath = "2521:10000,10000;10000,25000;40000,25000"}
stand(2521, .1, .1)
target(island, .1, .25)
IsInInstance = function() return true, "party" end
p, _, _, reason = QuestRelay:WalkingTarget(island)
assert(not p and reason, "an outdoor walking turn was displayed inside a dungeon")
IsInInstance = function() return false, "none" end
target(island, .1, .25)
-- Imported copies take precedence over a disk guide of the same name. Keep
-- their original identity for progress, but allow matching old copies to gain paths.
local oldCopy = {name="Saved", steps={{id="s1",kind="travel",x=12,y=34,title="Reach the bridge"}}}
local diskCopy = {name="Saved",id="desktop-id",steps={{id="s1",kind="travel",x=12,y=34,title="Reach the bridge",walkPath=path}}}
QuestRelayDB.imported.Saved, QuestRelayGuides, QuestRelayActive = oldCopy, {Saved=diskCopy}, "Saved"
QuestRelayDB.activeByCharacter[QuestRelay:GuidePlayerKey()] = "Saved"
assert(QuestRelay:GetGuide() == oldCopy and oldCopy.steps[1].walkPath == path and not oldCopy.id,
  "an old import should retain its progress identity and receive the matching terrain")
oldCopy = {name="Saved", steps={{id="s1",kind="travel",x=12,y=34,title="Reach the bridge",walkPath=arrival}}}
QuestRelayDB.imported.Saved = oldCopy
diskCopy.steps[1].farmInfo = "123/21/100/200,100/"
assert(QuestRelay:GetGuide().steps[1].farmInfo == diskCopy.steps[1].farmInfo and oldCopy.steps[1].walkPath == arrival,
  "a matching guide with walking paths should still get newly available farm data")
oldCopy = {name="Saved", steps={{id="s1",kind="travel",x=12,y=35,title="Reach the bridge"}}}
QuestRelayDB.imported.Saved = oldCopy
assert(QuestRelay:GetGuide() == oldCopy and not oldCopy.steps[1].walkPath, "a different route with the same name cannot inherit a walk")
local legacy = {name="Saved",steps={{kind="dungeon",id="d1",title="Run Uldaman"}}}
local rewards = {{id=2418,name="Power Stones",xp=2450,money=550}}
QuestRelayDB.imported.Saved = legacy
QuestRelayGuides.Saved = {name="Saved",steps={{kind="dungeon",id="d1",title="Run Uldaman",rewards=rewards}}}
assert(QuestRelay:GetGuide() == legacy and legacy.steps[1].rewards == rewards, "a matching desktop guide supplies old clipboard dungeon cards")
local newerRewards = {{id=2278,name="The Platinum Discs",xp=250,money=0}}
QuestRelayDB.imported.Saved = {name="Saved",steps={{kind="dungeon",id="d1",title="Run Uldaman",rewards=newerRewards}}}
assert(QuestRelay:GetGuide().steps[1].rewards == newerRewards, "the imported planned quest list takes precedence")
QuestRelayDB.imported.Saved = {name="Saved",steps={{kind="dungeon",id="d1",title="Run Dire Maul"}}}
assert(not QuestRelay:GetGuide().steps[1].rewards, "a different run with the same guide name cannot inherit a quest list")

-- The originally exported crystal waypoint pointed at a rare named goblin.
-- Imported guides shadow their desktop copies and progress uses the original step IDs.
local function oldCrystalGuide()
  return {name="Mining", steps={
    {id="s82",kind="fly",walkPath=path,arrivalPath=arrival},
    {id="s83",kind="collect",zone=33,x=36.41,y=55.94,quest=600,npc=14492,npcName="Verifonix",
      detail="Loot from Verifonix · Quest: Venture Company Mining",walkPath=path,
      objectives={{quest=600,index=1,name="Singing Blue Crystal"}}},
    {id="s84",kind="turnin",quest=600,x=27.12,y=77.21,walkPath=path},
    {id="s85",kind="fly",walkPath=path,arrivalPath=arrival},
  }}
end
local copiedGuide, writtenGuide = oldCrystalGuide(), oldCrystalGuide()
QuestRelayDB.imported.Mining, QuestRelayGuides.Mining, QuestRelayActive = copiedGuide, writtenGuide, "Mining"
QuestRelayDB.activeByCharacter[QuestRelay:GuidePlayerKey()] = "Mining"
local progress = {current=2,done={s82=true},browsing=true}
QuestRelayDB.progress.Mining = progress
local function checkCrystalGuide(guide)
  local steps = guide.steps
  assert(steps[2].npc == 674 and steps[2].npcName == "Venture Co. Strip Miner", "old crystal guides must target the miner")
  assert(steps[2].id == "s83" and steps[2].x == 41.55 and steps[2].y == 43.48, "the crystal waypoint should point at Crystalvein's mining camp")
  assert(steps[2].detail:find("Venture Co. Strip Miner", 1, true) and not steps[2].detail:find("Verifonix", 1, true))
  assert(steps[2].objectives[1].quest == 600 and steps[2].objectives[1].index == 1)
  assert(not steps[1].arrivalPath and not steps[2].walkPath and not steps[3].walkPath, "old trails into and out of the rare spawn must disappear")
  assert(steps[1].walkPath == path and steps[4].walkPath == path and steps[4].arrivalPath == arrival)
end
checkCrystalGuide(QuestRelay:GetGuide())
assert(QuestRelay:GetGuide() == copiedGuide and QuestRelay:State().current == progress.current and QuestRelay:State().done.s82)
QuestRelayDB.imported.Mining = nil
checkCrystalGuide(QuestRelay:GetGuide())
local currentGuide = oldCrystalGuide()
local current = currentGuide.steps[2]
current.x, current.y, current.detail = 41.55, 43.48, "Loot from Venture Co. Strip Miner · Quest: Venture Company Mining"
QuestRelayGuides.Mining = currentGuide
assert(QuestRelay:GetGuide().steps[2].walkPath == path and currentGuide.steps[3].walkPath == path, "a corrected route keeps its terrain walks")
assert(current.npc == 674 and current.npcName == "Venture Co. Strip Miner", "an already moved waypoint still needs the matching NPC")
local customGuide = oldCrystalGuide()
customGuide.steps[2].y = 56.25
QuestRelayGuides.Mining = customGuide
assert(QuestRelay:GetGuide().steps[2].y == 56.25 and customGuide.steps[2].walkPath == path, "customized crystal waypoints survive")
local travelGuide = oldCrystalGuide()
local travel = travelGuide.steps[1]
travel.kind, travel.zone, travel.x, travel.y = "travel", 33, 36.41, 55.94
QuestRelayGuides.Mining = travelGuide
assert(QuestRelay:GetGuide().steps[1].x == 41.55 and travel.y == 43.48 and not travel.walkPath, "the preceding travel card must use the corrected destination")
print("Walking turns, transit handoff and guide clipboard compatibility passed")

local boneSteps = {}
for i, count in ipairs({30,5}) do
  boneSteps[i] = {id="b"..i,kind="collect",quest=9127,zone=139,x=21.95,y=25.76,
    title="Collect Bone Fragments ×"..count,detail="Loot from Lord Darkscythe · Quest: Bone Fragments"}
end
boneSteps[3] = {id="yeti",kind="collect",quest=7734,zone=357,x=55.29,y=53.76,
  title="Collect Rage Scar Yeti Hide ×10",detail="Loot from Lurking Feral Scar · Quest: Improved Quality"}
QuestRelayGuides.Mining = {name="Mining",steps=boneSteps}
local repaired = QuestRelay:GetGuide().steps
assert(repaired[1].x == 14.28 and repaired[1].detail == "Loot from Scourge Soldier · Quest: Bone Fragments")
assert(repaired[2].x == 21.95 and repaired[2].detail:find("Lord Darkscythe", 1, true))
assert(repaired[3].x == 53.28 and repaired[3].y == 31.85 and repaired[3].minCombatLevel == 45)

-- The old addon saved the new coordinates and instructions on clipboard
-- guides while leaving the exported NPC fields empty (0 and "").
for quest, site in pairs(QuestRelayLootWaypoints) do
  if site.oldNpcId then
    local fixed = {id="farm",kind="collect",quest=quest,zone=site.zone,x=site.x,y=site.y,walkPath=path,
      npc=0,npcName="",detail="Loot from "..site.npc.." · Quest: Farm",objectives={{quest=quest,index=1}}}
    QuestRelayDB.imported.Mining = {name="Mining",steps={fixed}}
    assert(QuestRelay:GetGuide().steps[1].npc == site.npcId and fixed.npcName == site.npc,
      "a previously moved clipboard pin must identify the actual loot NPC for quest "..quest)
    assert(fixed.walkPath == path and fixed.objectives[1].quest == quest)
  end
end
QuestRelayDB.imported.Mining = nil

local function blackhand()
  return {name="Mining",steps={
    {id="a",kind="travel",zone=33,zoneName="Stranglethorn Vale",x=54.6,y=3.6,
      title="Travel to Stranglethorn Vale",detail="From Searing Gorge · about 15 min",walkPath=path,arrivalPath=arrival},
    {id="b",kind="accept",quest=7761,zone=33,zoneName="Stranglethorn Vale",x=54.6,y=3.6,
      item=18987,npc=9046,title="Loot: Blackhand's Command",walkPath=path,
      detail="For Blackrock Spire · Kill Scarshield Quartermaster, loot the quest starter, then use it to accept the quest"},
    {id="c",kind="travel",zone=51,title="Travel to Searing Gorge",detail="From Stranglethorn Vale · about 15 min",walkPath=path},
  }}
end

do
  local function oldHunt()
    return { name="Mining", steps={
      {id="s99",kind="accept",quest=92707,item=253711,npc=218032,npcName="Witherbark Goliath",zone=45,x=67.8,y=79.4,
        title="Loot: The Giant in the Den",detail="Kill Witherbark Goliath, loot the quest starter, then use it to accept the quest",walkPath=path},
      {id="s100",kind="collect",quest=92707,npc=0,npcName="",zone=45,x=69.2,y=81.4,
        title="Collect Goliath's Wristguards",detail="Loot from Witherbark Goliath · Quest: The Giant in the Den",walkPath=path,
        objectives={{quest=92707,index=1,name="Goliath's Wristguards"}}},
      {id="s101",kind="turnin",quest=92707,npc=2771,zone=45,x=74.24,y=33.92,title="Turn in: The Giant in the Den",walkPath=path},
    }}
  end
  for _,pin in ipairs({{67.8,79.4},{68.4,80.4},{68.4,80.6},{69.2,81.4},{69.2,82.6},{69.4,81.6},{69.6,81.4},{69.6,81.6}}) do
    local g=oldHunt()
    g.steps[1].x,g.steps[1].y=unpack(pin)
    QuestRelayDB.imported.Mining=nil
    QuestRelayGuides.Mining=g
    assert(QuestRelay:GetGuide().steps[1].x==68 and g.steps[1].y==74, "every old generated Goliath starter pin must move")
  end
  local a,b=oldHunt(),oldHunt()
  b.steps[2].npc,b.steps[2].npcName=218032,"Witherbark Goliath"
  QuestRelayDB.imported.Mining,QuestRelayGuides.Mining=a,b
  assert(QuestRelay:GetGuide()==a)
  for _,g in ipairs({a,b}) do
    local hunt,recovery,turnin=unpack(g.steps)
    assert(hunt.id=="s99" and hunt.item==253711 and hunt.detail:find("Witherbark Mallet",1,true)
      and hunt.detail:find("southeastern chamber",1,true) and hunt.detail:find("gong",1,true), "old starter hunts must explain how to summon the Goliath")
    for _,card in ipairs({hunt,recovery}) do
      assert(card.zone==45 and card.x==68 and card.y==74 and card.detail:find("cave entrance",1,true))
    end
    assert(recovery.id=="s100" and recovery.detail:find("Witherbark Mallet",1,true) and recovery.objectives[1].index==1)
    assert(not hunt.walkPath and not recovery.walkPath and not turnin.walkPath and turnin.x==74.24)
  end
  local custom=oldHunt()
  custom.steps[1].item=999
  custom.steps[2].objectives[1].quest=92706
  QuestRelayDB.imported.Mining,QuestRelayGuides.Mining=nil,custom
  assert(QuestRelay:GetGuide().steps[1].walkPath==path and custom.steps[2].walkPath==path, "customized sources and combined objectives survive")
end
local function read(guide)
  QuestRelayGuides.Mining = guide
  return QuestRelay:GetGuide().steps
end
local moved = read(blackhand())
assert(moved[2].zone == 46 and moved[2].zoneName == "Burning Steppes" and moved[2].x == 34.94 and moved[2].y == 27.86)
assert(moved[2].detail:find("For Blackrock Spire",1,true) and moved[2].detail:find("right-hand hallway",1,true))
assert(moved[1].title == "Travel to Blackrock Mountain" and moved[1].zone == 46 and moved[1].detail == "From Searing Gorge")
assert(moved[3].detail == "From Blackrock Mountain" and not moved[1].walkPath and not moved[2].walkPath and not moved[3].walkPath)
local oldText = blackhand()
oldText.steps[2].npc,oldText.steps[2].item = 0,nil
oldText.steps[1].kind,oldText.steps[1].title = "transport","Board at Booty Bay"
local transported = read(oldText)
assert(transported[2].zone == 46 and transported[1].zone == 33 and transported[1].walkPath and not transported[1].arrivalPath)
assert(transported[1].title == "Board at Booty Bay")
local custom = blackhand()
custom.steps[2].npc = 1
assert(read(custom)[2].zone == 33)
custom = blackhand()
custom.steps[2].detail = "My custom directions"
assert(read(custom)[2].zone == 33)
custom = blackhand()
custom.steps[1].title, custom.steps[3].detail = "Meet my friends", "Leave when ready"
local kept = read(custom)
assert(kept[2].zone == 46 and kept[1].zone == 33 and kept[3].detail == "Leave when ready")

local function keyCard()
  return {id="s5",kind="collect",quest=2478,zone=17,x=54.8,y=5.97,xp=130,minCombatLevel=20,walkPath=path,
    title="Collect Silixiz's Tower Key",detail="Loot from Foreman Silixiz · Quest: Mission: Possible But Not Probable",
    objectives={{quest=2478,index=5}}}
end
local oldKey, customKey, mergedKey = keyCard(), keyCard(), keyCard()
customKey.detail = customKey.detail.." · ask a friend"
mergedKey.objectives[2] = {quest=2478,index=4}
local keySteps = read({name="Mining",steps={oldKey,customKey,mergedKey}})
assert(keySteps[1].title == "Pickpocket Silixiz's Tower Key" and keySteps[1].npc == 7287)
assert(keySteps[1].detail:find("Use Stealth",1,true) and not keySteps[1].xp and not keySteps[1].minCombatLevel)
assert(keySteps[1].walkPath == path and customKey.title == "Collect Silixiz's Tower Key" and mergedKey.title == customKey.title)
