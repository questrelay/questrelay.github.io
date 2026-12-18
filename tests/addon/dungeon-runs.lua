dofile("tests/addon/frames.lua")
dofile("addon/QuestRelay_Guide/Core.lua")
local events, create = {}, CreateFrame
CreateFrame = function(...)
  local frame = create(...)
  function frame:RegisterEvent(event) events[event] = self end
  return frame
end
dofile("addon/QuestRelay_Guide/Automation.lua")
CreateFrame = create
QuestRelay.Frame = CreateFrame("Frame")
QuestRelay.Frame:Hide()
QuestRelay:InitDB()
function QuestRelay:RefreshAll() end
function QuestRelay:InvalidateNpcMarkers() end
function QuestRelay:RefreshNpcMarkers() end
function QuestRelay:UpdateProfile() end
function QuestRelay:HideBlizzardTracker() end
local character = "Warrior"
function UnitName() return character end
function GetRealmName() return "Realm" end
local now = 100
function GetTime() return now end
time = os.time
function QuestRelay:Print() end
QuestRelay.InstanceDungeonNames = {[1176]="Zul'Farrak", [1337]="Uldaman", [719]="Blackfathom Deeps"}
QuestRelay.DungeonData = {dungeons={["Zul'Farrak"]={}, Uldaman={}, ["Blackfathom Deeps"]={}}}

local function fire(event, ...)
  assert(events[event], event):RunScript("OnEvent", event, ...)
end
local guide, state, log, flagged, rows
function QuestRelay:GetGuide() return guide end
function QuestRelay:State() return state end
C_QuestLog = {
  GetNumQuestLogEntries = function() return #log end,
  GetInfo = function(index) return log[index] end,
  IsQuestFlaggedCompleted = function(id) return flagged[id] == true end,
  GetQuestObjectives = function(id) return rows[id] end,
}
local function open(...)
  guide = {id="run-guide", steps={...}}
  state = {current=guide.steps[1].id, done={}}
  log, flagged, rows = {}, {}, {}
  QuestRelayDB.completedQuestsByCharacter = {}
end

-- Both dungeon cards occur in the same installed guide, which predates dungeonId.
local rewards = {{id=2768,name="Divino-matic Rod"}, {id=2770,name="Gahz'rilla"},
  {id=2846,name="Tiara of the Deep"}, {id=2936,name="The Spider God"}}
local run = {id="s150",kind="dungeon",title="Run Zul'Farrak",quest=0,questName="",rewards=rewards}
local nextCard = {id="s151",kind="turnin",quest=2768,questName="Divino-matic Rod"}
local later = {id="s911",kind="dungeon",title=run.title,rewards={{id=2865,name="Scarab Shells"}}}
open(run, nextCard, later)
for _, r in ipairs(rewards) do log[#log+1] = {questID=r.id,title=r.name,isComplete=true} end
log[4].questID = 99999
flagged[2865] = true
fire("QUEST_LOG_UPDATE")
assert(not state.done.s150 and not state.done.s911, "a same-title quest with a different ID cannot finish the run")
log[4].questID, log[4].isFailed = 2936, true
fire("QUEST_LOG_UPDATE")
assert(not state.done.s150, "a failed quest still needs a successful attempt")
log[4].isFailed, log[4].isComplete = nil, false
fire("BAG_UPDATE_DELAYED")
assert(not state.done.s150)
log[4].isComplete = true
fire("BAG_UPDATE_DELAYED")
assert(state.done.s150 and state.current == "s151" and not state.done.s911,
  "finishing all four planned quests advances the active run before hand-in")

open(run, nextCard, later)
flagged[2770] = true
QuestRelayDB.completedQuestsByCharacter[QuestRelay:CharacterKey()] = {[2846]=true}
log[1] = {questID=2936,title="The Spider God",isComplete=true}
fire("QUEST_TURNED_IN", 2768)
assert(state.done.s150 and state.done.s151 and not state.done.s911, "a direct receipt completes the run alongside other confirmed credit")

open(run, nextCard, later)
for _, r in ipairs(rewards) do flagged[r.id] = true end
state.browsing = true
fire("QUEST_LOG_UPDATE")
assert(not state.done.s150, "preview does not auto-complete")
state.browsing = false
fire("PLAYER_ENTERING_WORLD")
assert(state.done.s150 and state.current == "s151", "already completed quests reconcile on reload")

open(later)
QuestRelay.RepeatableQuests = {[2865]=true}
flagged[2865] = true
fire("QUEST_LOG_UPDATE")
assert(not state.done.s911, "an earlier repeatable turn-in does not prove a new run")
fire("QUEST_TURNED_IN", 2865)
assert(state.done.s911, "the current repeatable turn-in is evidence")
QuestRelay:ResetProgress()
fire("QUEST_LOG_UPDATE")
assert(not state.done.s911, "a reset discards a repeatable receipt specific to the old visit")
QuestRelay.RepeatableQuests = nil

open(run)
QuestRelay.RepeatableQuests = {[2768]=true}
QuestRelay:CompleteQuestSteps(2768)
QuestRelay:CompleteQuestSteps(2770)
flagged[2846], flagged[2936] = true, true
character = "Other"
fire("QUEST_LOG_UPDATE")
assert(not state.done.s150, "shared progress for another character supplies neither permanent nor repeatable receipts")
QuestRelay:CompleteQuestSteps(2770)
assert(not state.done.s150, "an alt's repeatable receipt belongs to that character")
character = "Warrior"
fire("QUEST_LOG_UPDATE")
assert(state.done.s150, "the original character keeps both receipts for the run")
-- Forever may return the same first name and no realm for both players.
local oldGuid, oldRealm = UnitGUID, GetRealmName
local guid = "Player-1-ABC"
function UnitGUID() return guid end
function GetRealmName() return "" end
open(run)
QuestRelay:CompleteQuestSteps(2768)
flagged[2770], flagged[2846], flagged[2936] = true, true, true
guid = "Player-1-DEF"
fire("QUEST_LOG_UPDATE")
assert(not state.done.s150, "a matching first name cannot claim another character's run")
guid = "Player-1-ABC"
fire("QUEST_LOG_UPDATE")
assert(state.done.s150, "the same player keeps a repeatable receipt across quest log updates")
QuestRelay:ResetProgress()
fire("QUEST_LOG_UPDATE")
assert(not state.done.s150, "reset clears the correct player's receipt when the realm is blank")
UnitGUID, GetRealmName = oldGuid, oldRealm
QuestRelay.RepeatableQuests = nil

open(later)
C_QuestLog.IsOnQuest = function(id) return id == 2865 end
C_QuestLog.ReadyForTurnIn = function(id) return id == 2865 end
C_QuestLog.IsFailed = function(id) return id == 2865 end
fire("QUEST_LOG_UPDATE")
assert(not state.done.s911, "a failed quest under a collapsed log header blocks credit")
C_QuestLog.IsFailed = function() return false end
fire("QUEST_LOG_UPDATE")
assert(state.done.s911, "an exact held and ready quest under a collapsed header earns credit")
C_QuestLog.IsOnQuest, C_QuestLog.ReadyForTurnIn, C_QuestLog.IsFailed = nil, nil, nil

-- The outdoor part of a split quest remains on its later card. Require both
-- named indoor rows by their identity, even if the live slots are reordered.
local mixed = {id="mixed",kind="dungeon",title="Run Uldaman",rewards={{id=17,name="Reagents"}},
  objectives={{quest=17,index=1,name="First Sample"},{quest=17,index=2,name="Second Sample"}}}
open(mixed, nextCard)
log[1] = {questID=17,title="Reagents",isComplete=false}
rows[17] = {{text="Outdoor Sample",finished=false},{text="Second Sample",finished=true},
  {text="First Sample",finished=false}}
fire("QUEST_LOG_UPDATE")
assert(not state.done.mixed, "one credited indoor row is insufficient")
rows[17][3].finished = true
rows[17][4] = {text="First Sample",finished=true}
fire("QUEST_LOG_UPDATE")
assert(not state.done.mixed, "ambiguous objective names require full quest readiness")
rows[17][4] = nil
fire("QUEST_LOG_UPDATE")
assert(state.done.mixed, "both indoor rows can be complete before the outdoor task")
open(mixed)
C_QuestLog.IsOnQuest = function(id) return id == 17 end
rows[17] = {{text="Outdoor Sample",finished=false},{text="Second Sample",finished=true},{text="First Sample",finished=true}}
fire("QUEST_LOG_UPDATE")
assert(not state.done.mixed, "collapsed partial objectives need an observable nonfailed attempt")
C_QuestLog.IsFailed = function() return false end
fire("QUEST_LOG_UPDATE")
assert(state.done.mixed, "quest-ID objective rows still supply the indoor work when its header is collapsed")
C_QuestLog.IsOnQuest, C_QuestLog.IsFailed = nil, nil

local armory = "Scarlet Monastery Armory"
QuestRelay.InstanceDungeonNames[189304] = armory
QuestRelay.DungeonData.dungeons[armory] = {}
local armoryStep = {id="armory",kind="dungeon",title="Run " .. armory,dungeonId=189304,
  objectives={{quest=1048,index=3,name="Herod"}}}
open(armoryStep, nextCard)
log[1] = {questID=1048,title="Into the Scarlet Monastery",isComplete=false}
rows[1048] = {{text="High Inquisitor Whitemane",finished=true},{text="Scarlet Commander Mograine",finished=false},
  {text="Herod",finished=false},{text="Houndmaster Loksey",finished=true}}
fire("QUEST_LOG_UPDATE")
local armoryProgress = QuestRelay:DungeonRunProgress(armoryStep)
assert(not state.done.armory and #armoryProgress.rows == 1 and armoryProgress.rows[1].objective.label == "Herod",
  "bosses from the Cathedral and Library cannot complete the Armory card")
assert(QuestRelay:CompassObjectives(armoryStep)[1].objective.label == "Herod" and QuestRelay:WantedQuest(1048),
  "the active wing shows its quest objective before a reward is due")
rows[1048][3].finished = true
fire("QUEST_LOG_UPDATE")
assert(state.done.armory and state.current == nextCard.id and not log[1].isComplete,
  "the last Armory objective advances its own run while the overall quest is still active")

open({id="raid",kind="dungeon",title="Run Molten Core",dungeonId=2717,rewards={{id=17,name="Reagents"}}})
flagged[17] = true
fire("QUEST_LOG_UPDATE")
assert(not state.done.raid, "dungeon quests cannot certify a raid's post-encounter starter chest")

local shared = {id="shared",kind="dungeon",title="Run Blackfathom Deeps",quest=1740,
  questName="The Orb of Soran'ruk",rewards={{id=1200,name="Blackfathom Villainy"}},
  objectives={{quest=1740,index=1,name="Soran'ruk Fragment"}}}
local fragments = {id="fragments",kind="collect",quest=1740,questName=shared.questName,
  objectives=shared.objectives,shoppingItem={id=6914,bagTarget=3}}
open(shared, fragments)
flagged[1200] = true
log[1] = {questID=1740,title=shared.questName,isComplete=false}
rows[1740] = {{text="Soran'ruk Fragment: 2/3",finished=false},{text="Large Soran'ruk Fragment",finished=false}}
fire("QUEST_LOG_UPDATE")
assert(not state.done.shared, "grouped runs retain their additional fragment requirement")
local pending = QuestRelay:DungeonRunProgress(shared)
assert(#pending.rows == 1 and pending.rows[1].objective.label == "Soran'ruk Fragment"
  and QuestRelay:ObjectiveCountText(pending.rows[1].objective) == "2/3" and not pending.title,
  "a shared fragment shows only the live objective assigned to this dungeon")
rows[1740][1] = {text="Soran'ruk Fragment: 3/3",finished=true}
fire("QUEST_LOG_UPDATE")
assert(state.done.shared and state.current == "fragments", "the separate collection card still checks the actual bags")

local clear = {id="clear", kind="dungeon",title="Run Zul'Farrak",dungeonId=1176}
open(clear, run)
fire("QUEST_LOG_UPDATE")
assert(not state.done.clear, "a clear-only card needs an encounter or manual completion")
-- Isolate the encounter matching module from the automation event contract here.
function QuestRelay:CurrentDungeonEncounterStep(id)
  if id == 100 and not self:IsBrowsing() then return self:CurrentStep() end
end
fire("ENCOUNTER_END",100,"Chief",1,5,0)
fire("BOSS_KILL",9999,"Other")
assert(not state.done.clear)
fire("ENCOUNTER_END",100,"Chief",1,5,1)
assert(state.done.clear and state.current == "s150")
fire("BOSS_KILL",100,"Chief")
assert(not state.done.s150, "a boss cannot complete missing quest items")

local repeatClear = {id="repeat-clear",kind="dungeon",title=clear.title,dungeonId=1176}
open(clear, repeatClear)
now = now + 60
fire("BOSS_KILL",100,"Chief")
fire("ENCOUNTER_END",100,"Chief",1,5,1)
assert(state.done.clear and not state.done[repeatClear.id], "paired success events may only retire one run")
now = now + 60
fire("ENCOUNTER_END",100,"Chief",1,5,true)
assert(state.done[repeatClear.id], "a new clear of the same dungeon can earn credit")

open(shared)
now = now + 60
fire("BOSS_KILL",100,"Chief")
assert(not state.done.shared, "a final boss cannot skip an unfinished fragment")
local unreadable = {id="old",kind="dungeon",quest=0,detail="3 quests: First, Second, Third"}
open(unreadable)
now = now + 60
fire("BOSS_KILL",100,"Chief")
assert(not state.done.old, "an older quest run missing its reward IDs stays manual")

print("Dungeon cards reconcile their own planned quests, hand-ins and encounter credit")
