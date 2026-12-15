-- A guide can ask for an NPC conversation while the same NPC offers its parent quest.
dofile("tests/addon/frames.lua")
dofile("addon/QuestRelay_Guide/Core.lua")
local events, create = {}, CreateFrame
CreateFrame = function(...)
  local frame = create(...)
  function frame:RegisterEvent(e) events[e] = self end
  return frame
end
dofile("addon/QuestRelay_Guide/Automation.lua")
CreateFrame = create
QuestRelay:InitDB()
QuestRelay.Frame = CreateFrame("Frame")
local settings = QuestRelayDB.settings
settings.autoAccept, settings.autoTurnIn = true, true
local step, npc, options, count, shift, full, browsing, reward, actions
local function fire(event) events[event]:RunScript("OnEvent",event) end
local function record(action) actions[#actions+1] = action end
local function expect(expected, event)
  actions = {}
  fire(event or "GOSSIP_SHOW")
  assert(table.concat(actions,",") == expected, "quest "..step.quest..": expected ["..expected.."], got ["..table.concat(actions,",").."]")
  fire("GOSSIP_CLOSED")
end
function QuestRelay:CurrentStep() return step end
function QuestRelay:IsBrowsing() return browsing end
function QuestRelay:QuestLogFull() return full end
function QuestRelay:BagItemCount(item) assert(item==step.shoppingItem.id); return count end
function UnitGUID(unit)
  if unit=="player" then return "Player-1-ABCD" end
  if unit=="npc" and npc then return "Creature-0-1-2-3-"..npc.."-0000012345" end
end
function IsShiftKeyDown() return shift end
function GetQuestID() return step.quest end
function AcceptQuest() record("accepted") end
C_GossipInfo = {
  GetOptions=function() return options end,
  GetAvailableQuests=function() return {{questID=step.quest}} end,
  SelectAvailableQuest=function(id) record("offer "..id) end,
  GetActiveQuests=function() return reward and {{questID=reward,isComplete=true}} or {} end,
  SelectActiveQuest=function(id) record("reward "..id) end,
  SelectOption=function(id) record("dialogue "..id) end,
  SelectOptionByIndex=function(index) record("index "..index) end,
}
local function menu(text)
  options = {{name="A different option",gossipOptionID=777,orderIndex=0},{name=text,gossipOptionID=963,orderIndex=4}}
end
-- Existing tool pickups identify the item and quest, without an NPC field.
for _,case in ipairs({
  {4103,9528,11511,"I need a Cenarion beacon."},
  {4108,9529,11511,"I need a Cenarion Beacon."},
  {5890,9529,11511,"I need a Cenarion beacon."},
  {4802,10307,12384,"I lost the Cache of Mau'ari. What can I do?"},
  {4806,10307,12384,"I lost the Cache of Mau'ari. What can I do?"},
  {5218,11056,13370,"I need a vitreous focuser."},
  {5227,11057,13370,"I need a vitreous focuser."},
  {5402,10857,12846,"I need another Argent Dawn Commission."},
  {5406,10856,12846,"I need another Argent Dawn Commission."},
  {5508,11536,12846,"I need another Argent Dawn Commission."},
}) do
  step = {kind="collect",quest=case[1],shoppingItem={id=case[3],bagTarget=1}}
  npc, count = case[2], 0
  menu(case[4])
  expect("index 4")
  full, reward = true, 123
  expect("index 4")
  full, reward = false, nil
  expect("", "QUEST_DETAIL")
  count=1; expect("")
  count=nil; expect("")
  count=0; shift=true; expect(""); shift=false
  browsing=true; expect(""); browsing=false
  settings.autoAccept=false; expect(""); settings.autoAccept=true
  options[2].name="Tell me about "..case[4]
  expect("")
end
step={kind="collect",quest=4108,shoppingItem={id=11511,bagTarget=1}}
npc=9529
menu("I need a Cenarion beacon.")
actions={}; fire("GOSSIP_SHOW"); fire("GOSSIP_SHOW")
assert(table.concat(actions,",")=="index 4", "a menu refresh must not issue a second beacon request")
fire("GOSSIP_CLOSED")
options[2].orderIndex=0
expect("index 0")
expect("", "QUEST_GREETING")
Enum = Enum or {}
Enum.GossipOptionStatus = {Available=0,Locked=1}
options[2].status=1; expect("")
options[2].status=0
options[2].orderIndex=nil
expect("dialogue 963")
options[3]={name=options[2].name,gossipOptionID=999}
expect("")
options[3]=nil
local secret={}
function issecretvalue(value) return value==secret end
options[2].name=secret; expect("")
options=secret; expect("")
options=nil; expect("")
local read=C_GossipInfo.GetOptions
C_GossipInfo.GetOptions=function() error("unavailable") end
expect("")
C_GossipInfo.GetOptions=read
menu("I need a Cenarion beacon.")
npc=nil; expect("")
npc=9529; step.kind="turnin"; expect("offer 4108")
reward=4108; expect("reward 4108"); reward=nil
step.kind="accept"; expect("accepted","QUEST_DETAIL")
for _,case in ipairs({
  {"collect",8534,15610,"I'm here to retrieve your report."},
  {"collect",8738,15609,"I'm here to retrieve your report."},
  {"collect",8739,15611,"I'm here to retrieve your report."},
  {"collect",94897,259013,"Retrieve the heirloom."},
  {"collect",99141,1496,"I need a report for Executor Zygand."},
  {"collect",99141,251001,"I need a report for Executor Zygand."},
  {"collect",99141,10666,"I need a report for Executor Zygand."},
  {"use",4921,10668,"I inspect the body further."},
  {"use",2078,6669,"Turn the key to start the machine."},
  {"use",6002,12144,"You have fought well, spirit.  I ask you to grant me the strength of your body and the stength of your heart."},
  {"talk",2954,7918,"What function do you serve?"},
  {"talk",1950,6626,"Please tell me the Phrase.."},
  {"talk",4022,9459,"I present you with proof of my deeds, Cyrus."},
  {"talk",4866,9563,"Milk me, John."},
  {"talk",3377,8436,"Please continue, Zamael."},
  {"talk",5929,11956,"What do you represent, spirit?"},
  {"talk",5930,11956,"I seek to understand the importance of strength of the heart."},
  {"talk",8304,15170,"Natalia?"},
  {"talk",8304,15171,"Then what?"},
  {"talk",9165,16254,"Yes, sir! Thank you, sir!"},
}) do
  step={kind=case[1],quest=case[2],npc=case[3]}
  npc=case[3]; menu(case[4]); expect("index 4")
  menu("Tell me something else."); expect("")
end
step={kind="talk",quest=4022,npc=9459}
npc=9459; menu("I do not possess any proof, Cyrus."); expect("")
step={kind="talk",quest=91209,npc=246152}
npc=246152; menu("An unknown conversation"); expect("")
step={kind="collect",quest=99141,npc=1496}
npc=1496; expect("")
-- Other interactions still need ordinary quest handling.
step={kind="collect",quest=8732,npc=15612}
npc=15612; expect("offer 8732")
step={kind="talk",quest=3377,npc=8436}
npc=8436
actions={}
for _,line in ipairs({"I wish to hear your tale.", "Please continue, Zamael.", "Let me think about it, Zamael."}) do
  menu(line); fire("GOSSIP_SHOW")
end
assert(#actions==3, "each page of the conversation should use its own live selection")
fire("GOSSIP_CLOSED")
-- When the game replaces a menu without closing it first, the same line
-- can be valid at a different NPC.
actions={}
for _,id in ipairs({1496,251001}) do
  step={kind="collect",quest=99141,npc=id}
  npc=id; menu("I need a report for Executor Zygand."); fire("GOSSIP_SHOW")
end
assert(#actions==2, "a new NPC must not inherit the previous menu's click")
fire("GOSSIP_CLOSED")
step={kind="collect",quest=4108,shoppingItem={id=11511,bagTarget=1}}
npc=9529
C_GossipInfo=nil
function GetGossipOptions() return "Other","gossip","I need a Cenarion beacon.","gossip" end
function SelectGossipOption(index) record("legacy "..index) end
expect("legacy 2")
print("Guide dialogue, collection priority, protected menus and ordinary quest offers passed")
