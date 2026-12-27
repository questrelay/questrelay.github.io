-- Quest Relay receives the WoW event first. Spoken reads the same live dialog
-- after it; its Read After Accepting mode cannot enqueue before acceptance.
dofile("tests/addon/frames.lua")
dofile("addon/QuestRelay_Guide/Core.lua")
dofile("addon/QuestRelay_Guide/DungeonData.lua")
local eventFrames, create = {}, CreateFrame
CreateFrame=function(...)
  local frame=create(...)
  function frame:RegisterEvent(event) eventFrames[event]=self end
  return frame
end
dofile("addon/QuestRelay_Guide/Automation.lua")
CreateFrame=create
QuestRelay.Frame={}
QuestRelay:InitDB()
local currentID, npc, text, heldShift = 600, "giver", "The quest offer", false
local spokenPart, autoplay, timers, actions, marks = true, true, {}, {}, {}
function GetQuestID() return currentID end
function UnitGUID() return npc end
function GetQuestText() return text end
GetRewardText,GetProgressText=GetQuestText,GetQuestText
function IsShiftKeyDown() return heldShift end
function QuestRelay:WantedQuest(id) return id==600 end
function QuestRelay:HideRewardMarks() end
function QuestRelay:RefreshRewardMarks() end
function QuestRelay:OnQuestAccepted(id) marks[#marks+1]=id end
function QuestRelay:OnQuestTurnedIn(id) marks[#marks+1]=id end
function IsQuestCompletable() return true end
function GetNumQuestChoices() return 0 end
function AcceptQuest() actions[#actions+1]="accept"; currentID,text=0,"" end
function AcknowledgeAutoAcceptQuest() actions[#actions+1]="ack"; currentID,text=0,"" end
function CompleteQuest() actions[#actions+1]="progress" end
function GetQuestReward(i) assert(i==0); actions[#actions+1]="reward"; currentID,text=0,"" end
C_GossipInfo={GetAvailableQuests=function() return {{questID=600}} end,
  SelectAvailableQuest=function(id) assert(id==600); actions[#actions+1]="select" end}
local function fire(event,...)
  local frame=eventFrames[event]
  if frame then frame:RunScript("OnEvent",event,...) end
end
C_Timer={After=function(delay,fn) timers[#timers+1]={delay=delay,fn=fn} end}
local function flush()
  local batch=timers;timers={}
  for _,timer in ipairs(batch) do timer.fn() end
end
Spoken={GetSource=function() return true end, IsPartOn=function() return spokenPart end}
VoiceOver={Addon={ReadsItself=function() return autoplay end}}
local function reset()
  actions,timers={},{}
  currentID,npc,text,heldShift=600,"giver","The quest offer",false
  QuestRelayDB.settings.autoAccept,QuestRelayDB.settings.autoTurnIn=true,true
end

for _,event in ipairs({"GOSSIP_SHOW","QUEST_GREETING","QUEST_DETAIL","QUEST_PROGRESS","QUEST_COMPLETE"}) do
  reset()
  fire(event)
  assert(#actions==0 and text=="The quest offer", event.." closed the page before Spoken could capture it")
  fire(event) -- several clients report the same page more than once
  flush()
  assert(#actions==1, event.." did not take exactly one automatic action")
end
reset()
npc=nil -- item starter
fire("QUEST_DETAIL")
assert(GetQuestID()==600 and GetQuestText()=="The quest offer")
flush()
assert(actions[1]=="accept" and currentID==0)
fire("QUEST_ACCEPTED",9,600)
assert(marks[#marks]==600, "a Classic log index is not the quest ID")
fire("QUEST_ACCEPTED",600)
assert(marks[#marks]==600)

for _,closedBy in ipairs({"QUEST_FINISHED","QUEST_ACCEPTED","QUEST_TURNED_IN","QUEST_DETAIL","giver","id","settings","shift"}) do
  reset();fire("QUEST_DETAIL")
  if closedBy=="giver" then npc="someone else"
  elseif closedBy=="id" then currentID=601
  elseif closedBy=="settings" then QuestRelayDB.settings.autoAccept=false
  elseif closedBy=="shift" then heldShift=true
  elseif closedBy=="QUEST_DETAIL" then currentID=601;fire("QUEST_DETAIL");fire("QUEST_FINISHED")
  else fire(closedBy,600) end
  flush();assert(#actions==0,"stale action after "..closedBy)
end
reset(); heldShift=true;fire("QUEST_DETAIL");heldShift=false;flush()
assert(#actions==0,"releasing Shift after opening must keep the page manual")
for _,event in ipairs({"GOSSIP_SHOW","QUEST_GREETING","QUEST_DETAIL","QUEST_PROGRESS","QUEST_COMPLETE"}) do
  for _,during in ipairs({false,true}) do
    reset()
    fire("QUEST_FINISHED")
    fire("GOSSIP_CLOSED")
    -- Both cases use the same quest ID. Start a new copy after the
    -- previous case successfully claimed its reward.
    if event=="QUEST_COMPLETE" and during then fire("QUEST_ACCEPTED",currentID) end
    if during then fire(event) end
    heldShift=true
    if during then flush() else fire(event) end
    heldShift=false
    fire(event)
    flush()
    assert(#actions==0,event.." must keep a Shift override through a redraw")
    fire("QUEST_FINISHED")
    fire("GOSSIP_CLOSED")
    fire(event)
    flush()
    assert(#actions==1,event.." can run again on the next visit")
  end
end
reset();heldShift=true;fire("QUEST_DETAIL");heldShift=false;npc="another";fire("QUEST_DETAIL");flush()
assert(actions[1]=="accept","Shift must not suppress another giver")
reset();fire("QUEST_DETAIL")
heldShift=true;fire("MODIFIER_STATE_CHANGED","LSHIFT",1)
heldShift=false;fire("MODIFIER_STATE_CHANGED","LSHIFT",0)
flush()
assert(#actions==0,"observe Shift between narration checks")
fire("QUEST_FINISHED")
reset();fire("GOSSIP_SHOW");fire("GOSSIP_CLOSED");flush()
assert(#actions==0, "moving away must not select from a closed NPC menu")
reset();fire("GOSSIP_SHOW");fire("QUEST_DETAIL");fire("GOSSIP_CLOSED");flush()
assert(#actions==1 and actions[1]=="accept", "closing an old gossip menu must not cancel the newer offer")
-- Spoken 3.13.2 reads GOSSIP_SHOW and QUEST_GREETING 100 ms after the event;
-- its real close handler cancels that read when selecting a quest changes pages.
for _,event in ipairs({"GOSSIP_SHOW","QUEST_GREETING"}) do
  reset();fire(event)
  assert(timers[1].delay>0.1, "selecting the next quest cancelled Spoken's greeting")
  flush();assert(#actions==1 and actions[1]=="select")
end
-- The accepted quest may populate much later than its first event. Spoken
-- requires four stable 100-ms ticks once it can identify the offer or reward.
for _,event in ipairs({"QUEST_DETAIL","QUEST_PROGRESS","QUEST_COMPLETE"}) do
  reset();currentID,text=0,"";fire(event)
  for _=1,8 do flush() end
  assert(#actions==0)
  currentID,text=600,"The quest offer"
  for _=1,4 do flush() end
  assert(#actions==0, "action closed a late "..event.." before it could be recorded")
  for _=1,3 do flush() end
  assert(#actions==1, "the late "..event.." was left open")
  -- A new acceptance distinguishes this visit from the earlier turn-in
  -- with the same fixture ID.
  if event=="QUEST_DETAIL" then fire("QUEST_ACCEPTED",600) end
end
-- A repeatable hand-in can reopen before its progress text and ID load.
-- The new progress page must let the same quest pay out again.
local savedTitle = GetTitleText
GetTitleText = GetQuestText
for _,order in ipairs({"before","after"}) do
  reset()
  for visit=1,3 do
    currentID,text=0,""
    fire("QUEST_PROGRESS")
    flush()
    currentID,text=7796,"Additional Runecloth"
    for _=1,7 do flush() end
    assert(actions[2*visit-1]=="progress")
    if visit==2 then currentID,text=0,"" end
    if visit==3 then text="" end
    if visit==3 and order=="after" then
      function GetRewardText() return "Thank you for the cloth!" end
    end
    fire("QUEST_COMPLETE")
    flush()
    if visit==3 then fire("QUEST_COMPLETE"); flush() end
    if visit>=2 then
      assert(not actions[2*visit],"wait until the repeated reward ID and title arrive")
      currentID,text=7796,"Additional Runecloth"
      for _=1,7 do flush() end
    end
    assert(actions[2*visit]=="reward","repeatable turn-in with confirmation "..order.." close")
    GetRewardText=GetQuestText
    if order=="before" then fire("QUEST_TURNED_IN",7796) end
    fire("QUEST_FINISHED")
    if order=="after" then fire("QUEST_TURNED_IN",7796) end
  end
end
currentID,text=7796,"Additional Runecloth"
fire("QUEST_PROGRESS")
flush()
text=""
fire("QUEST_COMPLETE")
flush()
text="An unrelated exchange"
for _=1,7 do flush() end
assert(actions[7]=="progress" and not actions[8],"late conflicting title cancels the repeat")
fire("QUEST_FINISHED")
for _,delayed in ipairs({"progress","reward"}) do
  reset()
  currentID,text=7796,"Additional Runecloth"
  fire("QUEST_PROGRESS");flush()
  fire("QUEST_COMPLETE");flush()
  assert(actions[2]=="reward")
  fire("QUEST_FINISHED")
  currentID,text=7796,"Additional Runecloth"
  fire("QUEST_PROGRESS")
  if delayed=="progress" then fire("QUEST_TURNED_IN",7796) end
  flush()
  assert(actions[3]=="progress","a late confirmation cannot cancel the next cloth exchange")
  fire("QUEST_COMPLETE")
  if delayed=="reward" then fire("QUEST_TURNED_IN",7796) end
  flush()
  assert(actions[4]=="reward" and #actions==4,"the new reward must still run once")
  fire("QUEST_TURNED_IN",7796)
  fire("QUEST_FINISHED")
end
GetTitleText=savedTitle
reset();currentID,text=0,"";fire("QUEST_DETAIL")
currentID,text=600,"The quest offer";flush()
currentID=601;flush();currentID=600
for _=1,35 do flush() end
assert(#actions==0,"an arriving ID must lock the action to that page")
reset();currentID=0;fire("QUEST_DETAIL")
for _=1,40 do flush() end
assert(#actions==0 and #timers==0,"an unknown quest must stop retrying")
reset();text="";fire("QUEST_DETAIL")
for _=1,40 do flush() end
assert(actions[1]=="accept","a real quest with no prose must remain usable")
reset();function QuestRelay:UpdateProfile() end
fire("QUEST_DETAIL");fire("PLAYER_LOGOUT");flush()
assert(#actions==0,"leaving the session must cancel pending dialogue")
reset();QuestGetAutoAccept=function() return true end;fire("QUEST_DETAIL");flush()
assert(actions[1]=="ack");QuestGetAutoAccept=nil

for _,off in ipairs({"module","part","autoplay"}) do
  reset();local main=Spoken
  if off=="module" then Spoken=nil elseif off=="part" then spokenPart=false else autoplay=false end
  fire("QUEST_DETAIL");assert(actions[1]=="accept" and #timers==0, off.." should preserve immediate automation")
  Spoken,spokenPart,autoplay=main,true,true
end
reset(); local key="protected quest ID"
function issecretvalue(value) return value==key end
currentID=key;fire("QUEST_DETAIL");flush()
assert(#actions==0,"a protected ID cannot identify a page")
local oldMarks=#marks;fire("QUEST_ACCEPTED",9,key)
assert(#marks==oldMarks,"a hidden Classic quest ID cannot fall back to the log index")
print("Spoken captures quest pages before automatic actions; stale and manual dialogs are protected")
