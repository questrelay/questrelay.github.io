-- Exercise NPC and item offers from a saved guides through native events.
dofile("tests/addon/frames.lua")
dofile("addon/QuestRelay_Guide/Core.lua")
SlashCmdList={}
dofile("addon/QuestRelay_Guide/Commands.lua")
local events, create={}, CreateFrame
CreateFrame=function(...)
  local frame=create(...)
  function frame:RegisterEvent(key) events[key]=self end
  return frame
end
dofile("addon/QuestRelay_Guide/Automation.lua")
local function fire(event,...) events[event]:RunScript("OnEvent",event,...) end
time=os.time
function UnitName() return "Traveler" end
function GetRealmName() return "Forever" end
QuestRelay:InitDB()
-- Quest automation is opt-in; these checks drive it.
QuestRelayDB.settings.autoAccept,QuestRelayDB.settings.autoTurnIn,QuestRelayDB.settings.autoReward=true,true,true
QuestRelay.Frame=CreateFrame("Frame")
function QuestRelay:RefreshAll() end
function QuestRelay:RefreshUI() end
function QuestRelay:UpdateProfile() end
function QuestRelay:Print() end
function QuestRelay:RefreshNpcMarkers() end
function QuestRelay:InvalidateNpcMarkers() end
local held,shown,max=40,47,40
Constants={QuestLogConsts={MAXIMUM_NUM_QUESTS_LOG_CAN_ACCEPT=40}}
local offered,accepted,acks,selections,turnins,uses,clock=606,0,0,0,0,0,0
local availableTurnIn=false
C_QuestLog={
  GetNumQuestLogEntries=function() return shown,held end,
  GetMaxNumQuestsCanAccept=function() return max end,
  GetInfo=function() return {title="Header",isHeader=true} end,
}
function GetQuestID() return offered end
function AcceptQuest() accepted=accepted+1 end -- no QUEST_ACCEPTED when the server refuses
function AcknowledgeAutoAcceptQuest() acks=acks+1 end
C_GossipInfo={
  GetAvailableQuests=function() return {{questID=offered}} end,
  SelectAvailableQuest=function() selections=selections+1 end,
  GetActiveQuests=function() return availableTurnIn and {{questID=123,isComplete=true}} or {} end,
  SelectActiveQuest=function(id) assert(id==123);turnins=turnins+1 end
}
function GetTime() return clock end
GetContainerNumSlots=function(bag) return bag==0 and 1 or 0 end
GetContainerItemID=function() return 11818 end
UseContainerItem=function() uses=uses+1 end

-- Scaring Shaky (606) is a normal type-2 NPC offer in the Forever quest packet.
local npcPickup=[=[pickup~accept~33~Stranglethorn Vale~27.78~77.07~606~Scaring Shaky~Accept: Scaring Shaky~From "Sea Wolf" MacKinley]=]
local giblets="giblets~collect~33~Stranglethorn Vale~33.48~65.45~606~Scaring Shaky~Collect Mistvale Giblets ×5~Loot from Elder Mistvale Gorilla"
assert(QuestRelay:ImportGuideString("QR1~Mistvale~48~60\n"..npcPickup.."\n"..giblets))
for i=1,3 do fire("GOSSIP_SHOW"); fire("QUEST_DETAIL") end
assert(selections==0 and accepted==0 and not QuestRelay:IsDone("pickup"),
  "a full log must leave the NPC offer alone instead of reselecting and accepting it")
availableTurnIn=true;fire("GOSSIP_SHOW");availableTurnIn=false
assert(turnins==1,"full logs must still permit a hand-in")
QuestGetAutoAccept=function() return true end
fire("QUEST_DETAIL")
assert(acks==1 and not QuestRelay:IsDone("pickup"),"acknowledge the server's auto-accepted dialog even at capacity")
QuestGetAutoAccept=nil
held=39
fire("GOSSIP_SHOW");fire("QUEST_DETAIL");fire("QUEST_LOG_UPDATE")
assert(selections==1 and accepted==1 and QuestRelay:CurrentStep().id=="pickup",
  "headers do not fill the log, and an unanswered request cannot unlock the next objective")
fire("QUEST_ACCEPTED",13,606)
assert(QuestRelay:CurrentStep().id=="giblets","the actual acceptance event unlocks collection")

local itemFields={"key","accept","51","Searing Gorge","43.12","40.37","4451","The Key to Freedom","Loot: The Key to Freedom","Kill Dark Iron Taskmaster, loot the quest starter, then use it to accept the quest"}
for i=11,15 do itemFields[i]="" end
itemFields[16]="11818"
assert(QuestRelay:ImportGuideString("QR1~Key~48~60\n"..table.concat(itemFields,"~")))
offered,held=4451,40
for i=1,3 do clock=i*9;fire("QUEST_LOG_UPDATE") end
assert(uses==0 and not QuestRelay:IsDone("key"),"a full quest log cannot keep opening the starter from your bags")
held=39
clock=45;fire("QUEST_LOG_UPDATE");assert(uses==1 and not QuestRelay:IsDone("key"))
fire("QUEST_ACCEPTED",14,4451);assert(QuestRelay:IsDone("key"))

-- A late quest-log update is equally valid proof if QUEST_ACCEPTED was missed.
assert(QuestRelay:ImportGuideString("QR1~Early login~48~60\n"..table.concat(itemFields,"~")))
held=40
C_QuestLog.GetInfo=function(slot) return slot==1 and {title="The Key to Freedom",questID=4451} or {title="Header",isHeader=true} end
fire("QUEST_LOG_UPDATE")
assert(QuestRelay:IsDone("key") and uses==1,"an existing quest is recognized even in a full log")

-- Older clients report a different capacity, or just a count of visible rows.
Constants=nil
C_QuestLog.GetNumQuestLogEntries=function() return 29 end
C_QuestLog.GetMaxNumQuestsCanAccept=nil
GetNumQuestLogEntries=function() return 29,20 end
MAX_QUESTS=20
assert(QuestRelay:QuestLogFull(),"a populated legacy count can fill gaps in the modern API")
GetNumQuestLogEntries=function() return 29,19 end
assert(not QuestRelay:QuestLogFull(),"visible rows and headings never consume an extra slot")
GetNumQuestLogEntries=function() return 29 end
assert(not QuestRelay:QuestLogFull(),"a missing actual count must leave the decision to the client")
MAX_QUESTS=nil
GetNumQuestLogEntries=function() return 45,40 end
assert(not QuestRelay:QuestLogFull(),"an unavailable log limit must not be guessed")


-- Drive the visible tracker and compass through the native log event.
dofile("addon/QuestRelay_Guide/Walking.lua")
dofile("addon/QuestRelay_Guide/WalkingMaps.lua")
dofile("addon/QuestRelay_Guide/UI.lua")
dofile("addon/QuestRelay_Guide/Compass.lua")
QuestRelay.Frame=nil
function GetLocale() return "enUS" end
QuestRelayDB.settings.compass=true
QuestRelay:CreateUI()
QuestRelay:CreateCompass()
C_QuestLog.GetInfo=function() return {title="Header",isHeader=true} end
local reads=0
C_QuestLog.GetNumQuestLogEntries=function() reads=reads+1;return shown,held end
MAX_QUESTS=40
held=40
for _, row in ipairs({
  {npcPickup, 'From "Sea Wolf" MacKinley'},
  {table.concat(itemFields,"~"), "Kill Dark Iron Taskmaster"},
}) do
  assert(QuestRelay:ImportGuideString("QR1~Pickup notice~48~60\n"..row[1]))
  QuestRelay:ShowUI()
  QuestRelay:RefreshCompass()
  fire("QUEST_LOG_UPDATE")
  assert(QuestRelay.StepKind:GetText():find("Quest log full (40/40)",1,true),
    "the pickup card must say why the quest cannot be accepted")
  assert(QuestRelay.StepDetail:GetText():find(row[2],1,true),
    "the tracker keeps the actual contact or item source")
  assert(QuestRelay.CompassSub:GetText():find(row[2],1,true)
    and QuestRelay.CompassSub:GetText():find("Quest log full (40/40)",1,true)
    and QuestRelay.Compass.navigationStep==QuestRelay:CurrentStep(),
    "the compass keeps the contact or source and waypoint beside the slot count")
  local beforeMovement=reads
  QuestRelay.Compass:RunScript("OnUpdate",0.2)
  assert(reads==beforeMovement,"compass bearing updates must not poll quest slots")
  QuestRelay:HideUI()
  held=39
  fire("QUEST_LOG_UPDATE")
  assert(not QuestRelay.CompassSub:GetText():find("Quest log full",1,true),"a free slot clears the compass while the panel is closed")
  QuestRelay:ShowUI()
  assert(not QuestRelay.StepKind:GetText():find("Quest log full",1,true),"a free slot clears the tracker")
  held=40
  MAX_QUESTS=nil
  fire("QUEST_LOG_UPDATE")
  assert(not QuestRelay.StepKind:GetText():find("Quest log full",1,true),"an unknown client limit cannot produce a notice")
  MAX_QUESTS=40
  local state=QuestRelay:State()
  state.browsing=true
  fire("QUEST_LOG_UPDATE")
  assert(not QuestRelay.CompassSub:GetText():find("Quest log full",1,true),"browsing another pickup does not claim it blocks the route")
  state.browsing=false
end

-- The Forever recorder saw the Stormwind quartermaster both offer and take
-- 7791. Its type-0 page requests items without adding a quest to the log.
dofile("addon/QuestRelay_Guide/Handins.lua")
held,offered,MAX_QUESTS=40,7791,40
local cloth,requests,rewards=60,0,0
function QuestRelay:BagItemCount(id) return id==2592 and cloth or 0 end
function QuestRelay:RefreshRewardMarks() end
function IsQuestCompletable() return cloth>=60 end
function CompleteQuest() requests=requests+1 end
function GetNumQuestChoices() return 0 end
function GetQuestReward() rewards=rewards+1 end
local oldPickup="old~accept~1519~Stormwind City~53.9~81.4~7791~A Donation of Wool~Accept: A Donation of Wool~From Clavicus Knavingham~0~0~0~14722~Clavicus Knavingham~0"
local material="wool~collect~1519~Stormwind City~53.9~81.4~7791~A Donation of Wool~Collect Wool Cloth ×60~For A Donation of Wool"..string.rep("~",10).."2592:60:60"
local handin="donate~turnin~1519~Stormwind City~53.9~81.4~7791~A Donation of Wool~Turn in: A Donation of Wool~To Clavicus Knavingham"
assert(QuestRelay:ImportGuideString("QR1~Old donation~52~60\n"..oldPickup.."\n"..material.."\n"..handin))
assert(not QuestRelay:PickupLogNotice(QuestRelay:CurrentStep()),"an old direct exchange does not need a free slot")
cloth=0
fire("QUEST_LOG_UPDATE")
assert(QuestRelay:IsDone("old") and not QuestRelay:IsDone("wool") and not QuestRelay:IsDone("donate"),
  "skip only the exact obsolete pickup; the materials and payout still need real evidence")
local prevSelections,prevAccept=selections,accepted
fire("GOSSIP_SHOW")
assert(selections==prevSelections,"a full log does not select a direct exchange lacking the cloth")
cloth=60
fire("QUEST_LOG_UPDATE")
assert(QuestRelay:IsDone("wool") and not QuestRelay:IsDone("donate"), "bag proof releases collection but not the hand-in")
fire("GOSSIP_SHOW")
assert(selections==prevSelections+1,"a verified, stocked direct exchange can open from available offers at 40/40")
fire("QUEST_PROGRESS"); fire("QUEST_COMPLETE")
assert(requests==1 and rewards==1 and accepted==prevAccept and not QuestRelay:IsDone("donate"),
  "request items and claim the reward without trying to accept or claiming credit ahead of the server")
fire("QUEST_TURNED_IN",7791)
assert(QuestRelay:IsDone("donate") and not QuestRelay:CurrentStep(),"a real receipt closes the donation")
-- An immediate hand-in may consume the cloth before BAG_UPDATE and before
-- the shopping tracker ever observed the full stack. One receipt covers one visit.
local runecloth=material:gsub("7791","7796"):gsub("A Donation of Wool","Additional Runecloth"):gsub("2592:60:60","14047:20:20")
local runeHandin=handin:gsub("7791","7796"):gsub("A Donation of Wool","Additional Runecloth")
local repeatVisit=runecloth:gsub("^wool~","wool2~").."\n"..runeHandin:gsub("^donate~","donate2~")
assert(QuestRelay:ImportGuideString("QR1~Consecutive trades~52~60\n"..runecloth.."\n"..runeHandin.."\n"..repeatVisit))
QuestRelay.RepeatableQuests={[7796]=true}
cloth=0
fire("QUEST_TURNED_IN",7796)
assert(QuestRelay:IsDone("wool") and QuestRelay:IsDone("donate") and not QuestRelay:IsDone("wool2")
  and not QuestRelay:IsDone("donate2"),"only the redeemed exchange clears after its ingredients were consumed")
QuestRelay.RepeatableQuests=nil
assert(QuestRelay:ImportGuideString("QR1~Custom visit~52~60\n"..oldPickup:gsub("From Clavicus Knavingham","Ask about the Stormwind quartermaster")))
fire("QUEST_LOG_UPDATE")
assert(not QuestRelay:IsDone("old"),"keep a custom instruction for the same NPC")
QuestRelayDB.settings.autoTurnIn=false
fire("GOSSIP_SHOW")
assert(selections==prevSelections+1,"a player who disabled turn-ins keeps manual control")
QuestRelayDB.settings.autoTurnIn=true
offered=606
fire("GOSSIP_SHOW")
assert(selections==prevSelections+1,"the exchange exception cannot select a regular pickup")


-- One native exchange receipt covers one visit, even if the guide returns.
dofile("addon/QuestRelay_Guide/DungeonData.lua")
for _, entry in ipairs({{16, "Give Gerard a Drink"}, {308, "Distracting Jarven"}, {403, "Guarded Thunderbrew Barrel"}}) do
  local id, name = entry[1], entry[2]
  local visit = "turnin~1~Dun Morogh~47.6~52.58~"..id.."~"..name.."~Turn in: "..name.."~Confirm exchange"
  assert(QuestRelay:ImportGuideString("QR1~Two exchanges "..id.."~6~7\nfirst~"..visit.."\nsecond~"..visit))
  fire("QUEST_TURNED_IN", id)
  assert(QuestRelay:IsDone("first") and not QuestRelay:IsDone("second"), name.." credited a future exchange")
  assert(not QuestRelay:State().turnedIn[id], name.." stored a permanent reward")
  fire("QUEST_TURNED_IN", id)
  assert(QuestRelay:IsDone("second"), name.." did not credit the second delivery")
end

print("Full logs leave NPC and item offers manual; real acceptance alone advances the route")
