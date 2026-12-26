-- Use the real kill dispatcher, marker index and logout profile for a cloth run.
dofile("tests/addon/frames.lua")
date, time = os.date, os.time
local base = "addon/QuestRelay_Guide/"
for _,file in ipairs({"Core", "ObjectiveMarkerTargets", "Farms", "UI", "Profile"}) do
  dofile(base..file..".lua")
end
local create, events = CreateFrame, {}
CreateFrame = function(...)
  local f = create(...)
  function f:RegisterEvent(event) events[event] = self end
  return f
end
dofile(base.."Automation.lua")
CreateFrame = create
local now, group, instance, afk, level = 0, false, false, false, 58
GetTime = function() return now end
UnitLevel = function() return level end
UnitName = function() return "Farmer" end
UnitGUID = function(unit) return ({player="Player-1-AA",pet="Pet-1",party1="Player-1-BB"})[unit] end
UnitRace = function() return "Tauren", "Tauren", 6 end
UnitClass = function() return "Warrior", "WARRIOR", 1 end
IsInGroup = function() return group end
GetNumSubgroupMembers = function() return group and 1 or 0 end
IsInInstance = function() return instance end
UnitIsAFK = function() return afk end
GetRealmName = function() return "Test" end
local zone = 28
function QuestRelay:PlayerPos() return "Western Plaguelands",62,58,zone end
function QuestRelay:PlayerReady() return true end
function QuestRelay:BagItemCount() return 0 end
for _,method in ipairs({"CompletedQuestIds","Professions","QuestLog","Reputations","EquippedGear","EquippedTrinkets"}) do
  QuestRelay[method] = function() return {} end
end
local step = {id="s1",kind="collect",zone=28,quest=7818,title="Collect Runecloth ×60",
  detail="Loot from Haunting Vision or Hungering Wraith or Wailing Death · Quest: A Donation of Runecloth",
  shoppingItem={id=14047,bagTarget=60}}
local grind = {id="s2",kind="reputation",zone=28,npc=1804,npcName="Wailing Death",title="Grind 20 Wailing Death"}
local hunt = {id="s3",kind="kill",zone=28,npc=1804,npcName="Wailing Death",title="Kill Wailing Death"}
QuestRelayGuides = { Test={id="route",name="Test",steps={step,grind,hunt}} }
QuestRelayActive = "Test"
QuestRelay:InitDB()
QuestRelayDB.activeByCharacter[UnitGUID("player")] = QuestRelayActive
QuestRelay.Frame = create("Frame")
QuestRelay.Frame:Hide()
QuestRelay.RefreshAll = function() end
local function fire(event, ...)
  events[event]:RunScript("OnEvent", event, ...)
end
local function kill(t,id,source,spawn)
  now = t
  fire("PARTY_KILL", UnitGUID(source or "player"), "Creature-0-1-0-1-"..id.."-"..(spawn or t))
end
local function samples() return QuestRelayCharacterDB.farmSamples or {} end
kill(10,4472)
kill(11,4472,"player",10)
kill(30,1802,"pet")
assert(#samples()==1 and samples()[1].ms==20000 and samples()[1].npcId==1802,
  "time a complete solo kill and loot cycle, even across the three ghost types")
kill(140,1804)
kill(150,999)
kill(170,1802)
assert(#samples()==1,"breaks and off-target kills must break the chain")
group=true
kill(190,1804,"party1")
group=false
kill(210,4472)
instance=true
kill(230,1804)
instance=false
kill(250,4472)
afk=true
kill(270,1804)
afk=false
kill(290,4472)
zone=139
kill(310,4472)
zone=28
kill(330,1802)
fire("PLAYER_DEAD")
kill(350,1802)
QuestRelay:SetCurrent("s2")
QuestRelay:SetCurrent("s1")
kill(370,1804)
assert(#samples()==1,"group play, instances, AFK, wrong zones, death and navigation reset timing")
for i=1,55 do kill(370+i*20,1804) end
assert(#samples()==40,"keep only recent intervals")
fire("PLAYER_LOGOUT")
assert(QuestRelayProfileJSON:find('"farmSamples":[',1,true) and QuestRelayProfileJSON:find('"ms":20000',1,true))
assert(not QuestRelayProfileJSON:find("Creature-",1,true),"do not export victim GUIDs")
SlashCmdList, strmatch = {}, string.match
dofile(base.."Libs/LibStub/LibStub.lua")
dofile(base.."Libs/LibDeflate/LibDeflate.lua")
dofile(base.."Commands.lua")
local copy
function QuestRelay:ShowTextWindow(_, text) copy = text end
QuestRelay:ShowProfileWindow()
assert(copy and copy:match("^QRPZ1:"), "the website export must also work with a full history")
if arg and arg[1]=="profile" then
  print(QuestRelayProfileJSON)
  print((copy:gsub("%s","")))
end
QuestRelayCharacterDB={}
QuestRelay:InitDB()
kill(now+20,1802)
fire("PLAYER_LOGOUT")
assert(#samples()==0 and not QuestRelayProfileJSON:find("farmSamples"),"never transfer a farm pace to an alt")
QuestRelay:SetCurrent("s2")
kill(now+10,1804)
kill(now+14,1804)
assert(#samples()==1 and samples()[1].ms==14000 and QuestRelay:GrindKillProgress(grind)==2,
  "time reputation farming without changing the kill counter")
QuestRelay:SetCurrent("s3")
kill(now+10,1804)
kill(now+13,1804)
assert(#samples()==2 and samples()[2].ms==13000,"measure a regular kill step independently")

-- LuaJIT has no secret values. Mark a false AFK result as restricted so
-- treating it as an ordinary false would incorrectly join two intervals.
local function restricted(value) return value == false end
issecretvalue = restricted
fire("PLAYER_FLAGS_CHANGED", "player")
issecretvalue = nil
kill(now+10,1804)
assert(#samples()==2, "unreadable player flags must break the previous kill interval")
fire("PLAYER_FLAGS_CHANGED", "player")
kill(now+12,1804)
assert(#samples()==3 and samples()[3].ms==12000, "ordinary non-AFK flag changes preserve timing")

local readAFK = UnitIsAFK
UnitIsAFK = function() error("AFK unavailable during instance exit") end
fire("PLAYER_FLAGS_CHANGED", "player")
fire("GROUP_ROSTER_UPDATE")
fire("PLAYER_FLAGS_CHANGED", "player")
UnitIsAFK = readAFK
QuestRelay:SetCurrent("s2")
kill(now+10,1804)
issecretvalue = restricted
kill(now+10,1804)
issecretvalue = nil
kill(now+10,1804)
assert(#samples()==3 and QuestRelay:GrindKillProgress(grind)==5,
  "restricted AFK status stops solo timing without losing reputation kill credit")
print("Personal solo farm timing and profile export passed")
