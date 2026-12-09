-- Replay the exit from Sunken Temple with the three quests in the saved run.
dofile("tests/addon/frames.lua")
local events, makeFrame = {}, CreateFrame
function CreateFrame(...)
  local frame = makeFrame(...)
  function frame:RegisterEvent(event) events[event] = self end
  return frame
end
for _, file in ipairs({"Core", "Walking", "WalkingMaps", "DungeonData", "UI", "Compass", "Automation"}) do
  dofile("addon/QuestRelay_Guide/" .. file .. ".lua")
end
time = os.time
function GetTime() return 500 end
function UnitName() return "Test warrior" end
function GetRealmName() return "Forever" end
function UnitLevel() return 53 end
DEFAULT_CHAT_FRAME = { AddMessage = function() end }
function QuestRelay:UpdateProfile() end
local temple, essence, prophet = "The Temple of Atal'Hakkar", "The Essence of Eranikus", "Jammal'an the Prophet"
local run = {id="s81", kind="dungeon", title="Run " .. temple, zone=8, zoneName="Swamp of Sorrows",
  rewards={{id=3373,name=essence}, {id=1445,name=temple}, {id=1446,name=prophet}},
  detail="3 quests: " .. essence .. ", " .. temple .. ", " .. prophet .. " · pick up inside: " .. essence}
local handin = {id="s83", kind="turnin", title="Turn in: " .. temple, quest=1445, questName=temple}
QuestRelayGuides = {Test={id="run", name="Test", character={name="Test warrior",realm="Forever"}, steps={run,handin}}}
QuestRelayActive = "Test"
local fetishes, collapsed, hasHead = 9, false, true
local function fetishRow()
  return {text=fetishes .. "/20 Fetish of Hakkar", type="item", finished=fetishes == 20}
end
C_QuestLog = {
  GetNumQuestLogEntries = function() return collapsed and 0 or 2 end,
  GetInfo = function(index)
    if index == 1 then return {questID=1445, title=temple, isComplete=fetishes == 20} end
    return {questID=1446, title=prophet, isComplete=hasHead}
  end,
  IsOnQuest = function(id) return id == 1445 or id == 1446 end,
  IsFailed = function() return false end,
  ReadyForTurnIn = function(id) return id == 1445 and fetishes == 20 or id == 1446 and hasHead end,
  IsQuestFlaggedCompleted = function(id) return id == 3373 end,
  GetQuestObjectives = function(id)
    if id == 1445 then return {fetishRow()} end
    if id == 1446 then return {{text=(hasHead and "1" or "0") .. "/1 Head of Jammal'an", type="item", finished=hasHead}} end
  end,
}
function QuestRelay:BagItemCount(item)
  if item == 6181 then return fetishes elseif item == 6212 then return hasHead and 1 or 0 end
end
local function fire(event)
  assert(events[event], event):RunScript("OnEvent", event)
end
local function checkAction(count)
  assert(QuestRelay.CompassMain:GetText() == "Collect Fetish of Hakkar" and QuestRelay.CompassFocusCount:GetText() == count,
    "the compass must show the remaining item and its live count after leaving the dungeon")
  assert(QuestRelay.StepTitle:GetText() == "Collect Fetish of Hakkar" and QuestRelay.FocusCount:GetText() == count,
    "the tracker must show the same remaining objective without opening Details")
end

QuestRelay:InitDB()
QuestRelay:CreateUI()
QuestRelay.Frame:Show()
QuestRelay:CreateCompass()
fire("PLAYER_ENTERING_WORLD")
assert(QuestRelay:CurrentStep() == run, "teleporting out cannot complete an unfinished quest")
checkAction("9/20")
assert(not QuestRelay.StepDetail:IsVisible() or not QuestRelay.StepDetail:GetText():find(essence,1,true),
  "a completed in-instance pickup is no longer an instruction")
run.dungeonId, collapsed, fetishes = 1477, true, 12
fire("BAG_UPDATE_DELAYED")
checkAction("12/20")

table.insert(run.rewards, {id=99999,name=temple})
fire("QUEST_LOG_UPDATE")
assert(QuestRelay.CompassMain:GetText() == run.title, "a missing quest with the same name cannot be treated as finished")
assert(QuestRelay.CompassRows[1].count:GetText() == "12/20", "known progress remains visible alongside a missing quest")
table.remove(run.rewards)
hasHead = false
fire("QUEST_LOG_UPDATE")
assert(QuestRelay.CompassMain:GetText() ~= "Collect Fetish of Hakkar", "two unfinished quests need separate rows")
assert(QuestRelay.CompassRows[1].label:GetText():find("Fetish of Hakkar",1,true) and QuestRelay.CompassRows[1].count:GetText()=="12/20")
assert(QuestRelay.CompassRows[2].label:GetText():find("Head of Jammal'an",1,true) and QuestRelay.CompassRows[2].count:GetText()=="0/1")
hasHead, fetishes = true, 20
fire("QUEST_LOG_UPDATE")
assert(QuestRelay:IsDone(run.id) and QuestRelay:CurrentStep() == handin, "finishing the items outside advances the original guide")
assert(run.title == "Run " .. temple and run.detail:find("pick up inside: " .. essence,1,true), "live directions preserve the saved itinerary")
print("Dungeon exit shows the unfinished quests and their counts in the compass and tracker")
