dofile("tests/addon/frames.lua")
dofile("addon/QuestRelay_Guide/Core.lua")
local relay = QuestRelay
local events, makeFrame = {}, CreateFrame
CreateFrame = function(...)
  local f = makeFrame(...)
  function f:RegisterEvent(e) events[e] = self end
  return f
end
dofile("addon/QuestRelay_Guide/Trainers.lua")
dofile("addon/QuestRelay_Guide/Automation.lua")
local function fire(e) events[e]:RunScript("OnEvent", e) end
QuestRelayDB = {settings={}}
relay.Frame = makeFrame("Frame")
local step = { id="a",kind="talk",quest=97200,npc=7953,questName="Learning to Ride",title="Train",
  trainerLesson={trainerId=7953,spellId=33388},routePaymentCopper=900000,
  objectives={{quest=97200,index=1}} }
local char, known, done, browsing, seller, cost, funds = "Arin-Realm",false,false,false,7953,900000,900070
local nextCharge = {id="b",kind="fly",quotedFare=70,title="Take a taxi"}
local state = {current="a",done={}}
function relay:State() return state end
function relay:CurrentStep() return step end
function relay:Steps() return {step,nextCharge} end
function relay:StepIndex(id) return id == step.id and 1 or 2 end
function relay:CharacterKey() return char end
function relay:IsDone() return done end
function relay:IsBrowsing() return browsing end
function relay:QuestSpellKnown(id) return id == 33388 and known end
function relay:QuestLogEntry() return {questID=step.quest},1 end
function relay:QuestObjectives() return {{index=1,done=false}} end
function relay:QuestReadyForTurnIn() return false end
function relay:GuideKey() return "guide" end
function relay:GetGuide() return {id="guide"} end
function relay:RefreshAll() end
function relay:CheckCurrentObjectives() end
local ids = {33391,33388}
UnitGUID = function(unit)
  if unit == "player" then return char == "Arin-Realm" and "Player-1-ABC" or "Player-2-DEF" end
  if unit == "npc" then return "Creature-0-1-0-0-"..seller.."-001" end
end
Enum = {TooltipDataType={Spell=1}}
C_TooltipInfo = {GetTrainerService=function(i) return {type=1,id=ids[i]} end}
GetNumTrainerServices = function() return #ids end
local status = "available"
GetTrainerServiceInfo = function() return "Riding",status,1,40 end
GetTrainerServiceCost = function() return cost end
GetMoney = function() return funds end
local calls = 0
BuyTrainerService = function(i) assert(ids[i] == 33388); calls = calls + 1 end
fire("TRAINER_SHOW")
assert(calls == 0, "disabled by default")
local settings = relay:TrainingSettings()
assert(not settings.enabled and settings.allowance == 0)
assert(not relay:SetTrainingAllowance(-1) and not relay:SetTrainingAllowance(1.5))
settings.enabled, settings.allowance = true, 899999
fire("TRAINER_UPDATE")
assert(calls == 0, "one copper beyond budget")
settings.allowance, funds = 900000,900069
fire("TRAINER_UPDATE")
assert(calls == 0, "next taxi fare is protected")
funds, seller = 900070,3690
fire("TRAINER_UPDATE")
assert(calls == 0, "wrong trainer")
seller, ids = 7953,{33388,33388}
fire("TRAINER_UPDATE")
assert(calls == 0, "duplicate service")
ids = {}
fire("TRAINER_UPDATE")
assert(calls == 0, "service data may arrive after the window opens")
ids, status = {33388,33391},"unavailable"
fire("TRAINER_UPDATE")
assert(calls == 0, "unavailable service")
status, cost = "available",nil
fire("TRAINER_UPDATE")
assert(calls == 0, "missing price")
cost = 900000
local readTooltip = C_TooltipInfo.GetTrainerService
C_TooltipInfo.GetTrainerService = function() return {type=0,id=33388} end
fire("TRAINER_UPDATE")
assert(calls == 0, "an item ID equal to the spell ID isn't a trainer spell")
C_TooltipInfo.GetTrainerService = readTooltip
ids, known = {33391,33388},nil
fire("TRAINER_UPDATE")
assert(calls == 0, "unknown spellbook")
known, step.trainerLesson.spellId = false,33391
fire("TRAINER_UPDATE")
assert(calls == 0, "import cannot authorize another spell")
step.trainerLesson.spellId, cost = 33388,900001
fire("TRAINER_UPDATE")
assert(calls == 0, "out-of-range quote")
cost = 900000
local realCost = GetTrainerServiceCost
local quotes = 0
GetTrainerServiceCost = function()
  quotes = quotes + 1
  return quotes == 1 and 899999 or 900000
end
fire("TRAINER_UPDATE")
assert(calls == 0, "a changing price requires another stable scan")
GetTrainerServiceCost = realCost
cost,browsing = 900000,true
fire("TRAINER_UPDATE")
assert(calls == 0, "no purchase while browsing another step")
browsing = false
fire("TRAINER_UPDATE")
assert(calls == 1 and settings.pending and settings.allowance == 0, "reserve exact quote before buying")
fire("TRAINER_UPDATE")
fire("TRAINER_CLOSED")
step.id = "another-guide-step"
fire("TRAINER_SHOW")
assert(calls == 1 and settings.pending, "pending purchase survives a visit and guide change")
known = true
fire("SPELLS_CHANGED")
assert(calls == 1 and settings.allowance == 0 and settings.pending, "later manual learning cannot settle an interrupted transaction")
fire("TRAINER_CLOSED")
known = false
if settings.pending then relay:ResolveTrainingPayment(true) end
assert(relay:SetTrainingAllowance(900000))
local savedBuy = BuyTrainerService
ClassTrainerFrame = makeFrame("Frame")
BuyTrainerService = function() error("blocked by client") end
fire("TRAINER_SHOW")
assert(not settings.pending and settings.allowance == 900000, "a failed call releases the reservation")
BuyTrainerService = savedBuy
fire("TRAINER_UPDATE")
assert(calls == 1, "a failed transaction cannot loop")
assert(relay.TrainLessonButton:IsVisible(), "blocked automatic training offers a single click")
relay.TrainLessonButton:RunScript("OnClick")
assert(settings.pending and calls == 2 and not relay.TrainLessonButton:IsVisible())
relay:ResolveTrainingPayment(false)
assert(not settings.pending and settings.allowance == 900000, "manual release restores the reserved amount")
fire("TRAINER_CLOSED")
fire("TRAINER_SHOW")
assert(settings.pending and calls == 3)
known = true
fire("SPELLS_CHANGED")
assert(not settings.pending and settings.allowance == 0, "the spell learned during this visit settles exactly once")
fire("SPELLS_CHANGED")
assert(calls == 3 and settings.allowance == 0)
fire("TRAINER_CLOSED")
known, seller = false,3690
step.trainerLesson.trainerId, step.npc, step.quest, step.objectives[1].quest = seller,seller,97204,97204
assert(relay:SetTrainingAllowance(1000000))
fire("TRAINER_SHOW")
assert(calls == 3 and relay:TrainerText(step):find("trainer window",1,true), "unrecorded stables stay manual")
char = "Alt-Realm"
assert(not relay:TrainingSettings().enabled and relay:TrainingSettings().allowance == 0)
print("trainer guidance and spending passed")
fire("TRAINER_CLOSED")
local reviewed
function relay:MarkDone(id) reviewed = id end
step = {id="class",kind="train",npc=101,title="Review Mage training with Teacher",
  detail="Check the trainer window. Mark this visit done after choosing your lessons."}
known,done,browsing = false,false,false
fire("TRAINER_SHOW")
fire("TRAINER_CLOSED")
assert(not reviewed, "visiting a different trainer cannot complete the review")
seller = 101
fire("TRAINER_SHOW")
assert(not reviewed, "allow the player to review lessons before closing")
seller = 102 -- the NPC unit can disappear or change before the window closes
fire("TRAINER_CLOSED")
assert(reviewed=="class" and calls==3, "the correct review closes without buying anything or pressing Done")
assert(not relay:DisplayStepDetail(step):find("Mark this visit",1,true))
reviewed, seller, browsing = nil, 101, true
fire("TRAINER_SHOW")
fire("TRAINER_CLOSED")
assert(not reviewed, "browsing must not finish a visit")
browsing = false
step = {id="recipe",kind="train",npc=101,title="Learn Linen Bandage from Teacher"}
fire("TRAINER_SHOW")
fire("TRAINER_CLOSED")
assert(not reviewed, "viewing a trainer cannot prove a required spell was learned")
