-- Exercise the same packed Forever quest catalog that WoW loads.
dofile("tests/addon/frames.lua")
QuestRelay = {}
dofile("addon/QuestRelay_Guide/DungeonData.lua")
dofile("addon/QuestRelay_Guide/DungeonFloorArt.lua")
dofile("addon/QuestRelay_Guide/Dungeons.lua")
dofile("addon/QuestRelay_Guide/DungeonMap.lua")
dofile("addon/QuestRelay_Guide/DungeonPreviewArt.lua")
dofile("addon/QuestRelay_Guide/DungeonPreviewSelection.lua")
dofile("addon/QuestRelay_Guide/DungeonPreview.lua")
dofile("addon/QuestRelay_Guide/DungeonWindow.lua")
for _,records in ipairs({QuestRelay.DungeonData.quests,QuestRelay.DungeonData.horde}) do
  for _,q in pairs(records) do
    for _,role in ipairs({"start","finish"}) do
      local contact=q[role]
      if contact and contact.map then
        assert(type(contact.name)=="string" and QuestRelay:CanShowDungeonContact(contact))
        if contact.inside then
          assert(contact.floor and QuestRelay.DungeonFloorArt[contact.map],"a verified interior pin needs its floor map")
        end
      end
    end
  end
end
local c = {race=6, class=1, side="Horde", level=47, zone="Badlands", done={}, held={[2418]=true}, skills={}, rep={}}
local function rows(name)
  local byId = {}
  for _, row in ipairs(QuestRelay:DungeonChecklist(name, c)) do byId[row.id] = row end
  return byId
end
do
  local shaman = {race=6, class=7, side="Horde", level=38, done={}, held={}, skills={}, rep={}, bags={}}
  local function aid()
    for _, row in ipairs(QuestRelay:DungeonChecklist("Razorfen Kraul", shaman)) do
      if row.id==79360 then return row end
    end
  end
  local locked = assert(aid())
  assert(locked.detail=="Complete Call of Air", "alternative versions of the same rite need one readable name")
  shaman.done[1532] = true
  local ready = assert(aid())
  assert(ready.status=="Pick up" and table.concat(ready.instructions," "):find("Charlga Razorflank",1,true))
  assert(ready.start.name=="Rau Cliffrunner" and not ready.finish.inside)
  local quests=QuestRelay.DungeonData.quests
  assert(table.concat(quests[96394].instructions," "):find("15 Enraged Apparitions, 10 Tormented Souls",1,true))
  assert(not table.concat(quests[6981].instructions," "):find("$B",1,true))
  assert(quests[2952].instructions[1]:find("Sparklematic-Wrapped Box",1,true))
end
do
  c.race, c.side = 1, "Alliance"
  local truman = assert(rows("Ruins of Lordaeron")[95250])
  assert(truman.start.kind == "npc" and truman.start.id == 265701 and truman.start.inside)
  assert(truman.finish.id == truman.start.id and truman.start.instruction:find("entrance", 1, true))
  assert(table.concat(truman.instructions, " "):find("Head of the Baron", 1, true))
  c.race, c.side = 6, "Horde"
  local rexxie = assert(rows("City of Dalaran")[96987])
  assert(rexxie.start.kind == "npc" and rexxie.start.id == 268743 and rexxie.start.inside)
  assert(rexxie.finish.id == rexxie.start.id and rexxie.start.instruction:find("sewer entrance", 1, true))
  assert(table.concat(rexxie.instructions, " "):find("Dalaran Tome", 1, true))
end
local u = rows("Uldaman")
do
  local sample = QuestRelay.DungeonData.horde[2283] or QuestRelay.DungeonData.quests[2283]
  sample.parent = 91801
  assert(rows("Uldaman")[2283].status == "Locked")
  c.held[91801] = true
  sample.afterStarting = 91802
  assert(rows("Uldaman")[2283].status == "Locked")
  c.done[91802] = true
  sample.quota = {count=2, ids={91803,91804,91805}}
  c.done[91804] = true
  assert(rows("Uldaman")[2283].status == "Locked")
  c.done[91805] = true
  assert(rows("Uldaman")[2283].status == "Pick up")
  sample.untilCompleted = 91806
  c.held[91806] = true
  assert(rows("Uldaman")[2283].status == "Pick up")
  c.done[91806] = true
  assert(rows("Uldaman")[2283].status == "Locked")
  sample.parent, sample.afterStarting, sample.untilCompleted, sample.quota = nil, nil, nil, nil
end
assert(u[2418].status == "In quest log")
c.failed = {[2418] = true}
assert(rows("Uldaman")[2418].status == "Locked" and rows("Uldaman")[2418].detail:find("Quest failed", 1, true))
c.failed = nil
assert(u[2418].start and u[2418].finish and u[2418].finish.name=="Rigglefuzz",
  "held quests need both contacts, including the return point")
assert(u[2202].status == "Locked" and u[2202].detail:find("Badlands Reagent Run",1,true))
assert(u[2283].status == "Pick up" and u[2283].detail:find("Dran Droffers",1,true))
assert(u[2278].detail:find("Uldaman",1,true) and not u[2240], "inside pickups and faction filtering")
c.race = 96
assert(rows("Uldaman")[2202] and not rows("Uldaman")[2240], "Windshaper Skyborne see Horde quests")
c.race, c.side = 95, "Alliance"
assert(rows("Uldaman")[2240] and not rows("Uldaman")[2202], "High Order Skyborne see Alliance quests")
c.race, c.side = 6, "Horde"
c.done[2258], c.done[2283] = true, true
u = rows("Uldaman")
assert(u[2202].status == "Pick up" and u[2202].detail:find("Badlands",1,true))
assert(u[2283].status == "Turned in" and u[2284].status == "Pick up")
assert(u[2283].start and u[2283].finish and u[2284].start.name=="Dran Droffers" and
  u[2284].finish.name=="Remains of a Paladin" and u[2284].finish.zone=="Uldaman")
c.side, c.race = "Alliance", 1
u = rows("Uldaman")
assert(not u[2202] and u[2240] and u[17].status == "Locked", "Alliance must see its own chain")
assert(u[2198].detail:find("Obtain Shattered Necklace",1,true))
assert(u[2198].start.kind=="item" and u[2198].finish.name=="Talvash del Kissel")
c.bags = {[7666]=1}
assert(rows("Uldaman")[2198].detail:find("in your bags",1,true))
c.done[5525],c.done[7429],c.level=true,true,60
assert(rows("Dire Maul North")[7429].status=="Pick up", "a repeatable remains available after its first turn-in")
c.level = 10
u = rows("Uldaman")
assert(u[2240].status == "Locked" and u[2240].detail:find("35",1,true))
assert(QuestRelay:FindDungeon("sunken temple") and QuestRelay:FindDungeon("ULDA") == "Uldaman")
assert(not QuestRelay:FindDungeon("definitely nowhere"))
assert(not QuestRelay:FindDungeon("the"), "ambiguous searches should offer the dungeon picker")
local all = QuestRelay:SearchDungeons("")
assert(#all == 33 and all[1] == "The Hall of Thanes" and all[#all] == "Stratholme", "browse in level and name order")
assert(QuestRelay:FindDungeon("  sFk ") == "Shadowfang Keep")
assert(QuestRelay:FindDungeon("zulfarrak") == "Zul'Farrak" and QuestRelay:FindDungeon("sunken tem") == "The Temple of Atal'Hakkar")
local dm = QuestRelay:SearchDungeons("DM")
assert(#dm == 4 and dm[1] == "The Deadmines" and not QuestRelay:FindDungeon("dm"))
assert(QuestRelay:FindDungeon("dme") == "Dire Maul East" and QuestRelay:FindDungeon("dmw") == "Dire Maul West")
assert(#QuestRelay:SearchDungeons("sm") == 4 and QuestRelay:FindDungeon("SM Cath") == "Scarlet Monastery Cathedral")
assert(#QuestRelay:SearchDungeons("zzz") == 0)
local catalog = QuestRelay.DungeonData.dungeons
assert(table.concat(QuestRelay.DungeonData.quests[7629].instructions," "):find("Scholomance alchemy lab",1,true),
  "the standalone checklist must tell warlocks where to open the jar")
assert(catalog.Uldaman.level == 40 and catalog.Uldaman.maxLevel == 47)
assert(catalog["Dire Maul East"].level == 55 and catalog["Dire Maul West"].maxLevel == 60)
-- Open the real player-facing picker and refresh it while the quest log changes.
SlashCmdList = {}
dofile("addon/QuestRelay_Guide/Commands.lua")
function QuestRelay:RaceID() return 6 end
function QuestRelay:ClassID() return 1 end
function QuestRelay:PlayerWorldPos() return 0,0,0 end
function QuestRelay:WorldPos() return 0,30,40 end
function QuestRelay:Professions() return {} end
function QuestRelay:LiveFactionStanding() return 0 end
function QuestRelay:BagItemCount() return 0 end
function UnitLevel() return 47 end
function UnitFactionGroup() return "Horde" end
function GetRealZoneText() return "Badlands" end
C_QuestLog={IsQuestFlaggedCompleted=function(id) return id==2258 end}
local hasQuest=true
function QuestRelay:QuestLogCount() return hasQuest and 1 or 0 end
function QuestRelay:QuestLogInfo() return {questID=2418} end
function QuestRelay:QuestFailed(info) return info.isFailed == true end
function QuestRelay:QuestObjectives(id, index)
  assert(id==2418 and index==1)
  return {{text="Dentrium Power Stone",have=2,need=8}}
end
SlashCmdList.QUESTRELAY("dungeon ulda")
local f=QuestRelay.DungeonWindow
assert(f:IsShown() and f.title:GetText()=="Uldaman")
local function hasText(text)
  for _,row in ipairs(f.rows) do
    if row:IsShown() and (row.label:GetText():find(text,1,true) or row.detail:GetText():find(text,1,true)) then return true end
  end
end
local function section(status)
  for _,row in ipairs(f.rows) do if row:IsShown() and row.status == status then return row end end
end
local function questRow(id)
  for _,row in ipairs(f.rows) do if row:IsShown() and row.quest==id then return row end end
end
local function contactRow(role)
  for _,row in ipairs(f.rows) do if row:IsShown() and row.role==role then return row end end
end
assert(f.sidebar:IsVisible() and f.content:IsVisible(), "select dungeons without leaving the checklist")
assert(f.preview:IsVisible() and f.previewModel.zone=="Uldaman" and f.previewModel.floor==1,
  "opening the checklist shows the dungeon map before a quest is clicked")
assert(section("In quest log") and hasText("50 yd"))
for _,row in ipairs(f.rows) do if row.quest==2418 then row:RunScript("OnClick"); break end end
assert(hasText("Dentrium Power Stone") and hasText("2/8"), "held quests expand with their live objective counts")
local same=assert(contactRow("Start and turn in"), "one shared pin when the same NPC handles both ends")
assert(same.mapButton:IsVisible() and same.mapButton.contact.name=="Rigglefuzz")
local pinned
function QuestRelay:ShowDungeonContactOnMap(contact,title,role) pinned={contact,title,role}; return true end
same.mapButton:RunScript("OnClick")
assert(not pinned and f.previewModel.map==1418 and f.previewModel.pins[f.previewModel.focus].name=="Rigglefuzz")
f.enlarge:RunScript("OnClick")
assert(pinned[1].map==1418 and pinned[2]=="Power Stones" and pinned[3]=="Start and turn in")
assert(section("Locked") and not hasText("Complete Necklace Recovery"),"locked chains start folded")
section("Locked"):RunScript("OnClick")
assert(hasText("Complete Necklace Recovery"))
questRow(2284):RunScript("OnClick")
assert(contactRow("Start") and contactRow("Turn in") and hasText("Remains of a Paladin"),
  "a locked follow-up shows both named contacts alongside its prerequisites")
assert(f.previewModel.zone=="Orgrimmar")
f.finishTab:RunScript("OnClick")
assert(f.previewModel.map==230 and f.previewModel.pins[f.previewModel.focus].name=="Remains of a Paladin" and f:IsVisible())
hasQuest=false
f:RunScript("OnEvent","QUEST_LOG_UPDATE")
f:RunScript("OnUpdate",0.31)
assert(not section("In quest log") and hasText("Rigglefuzz") and hasText("Complete Necklace Recovery"))
assert(f.previewModel.map==230,"quest-log refresh preserves a player's choice of contact")
local function search(query)
  f.search:SetText(query)
  f.search:RunScript("OnTextChanged",true)
end
search("sunken")
assert(f.choices[1].choice=="The Temple of Atal'Hakkar" and not f.choices[2]:IsShown())
f.choices[1]:RunScript("OnClick")
assert(f.dungeon=="The Temple of Atal'Hakkar")
search("zzzzzz")
assert(not f.choices[1]:IsShown() and f.empty:IsVisible())
UIParent:SetSize(400,390)
QuestRelay:ShowDungeonChecklist("Uldaman")
assert(f.compact and f.content:IsVisible() and not f.sidebar:IsVisible() and f:GetScale()==1)
assert(f.preview:IsVisible() and f.stacked and f.mapPane:GetHeight()>100 and f.content:GetHeight()>140)
f.back:RunScript("OnClick")
assert(f.sidebar:IsVisible() and not f.content:IsVisible() and f.preview:IsVisible())
search("ulda")
f.choices[1]:RunScript("OnClick")
assert(f.content:IsVisible() and f.dungeon=="Uldaman")
-- Item pickups mark their source. An indoor contact whose exact position is
-- unknown can show the outdoor entrance, explicitly labelled as such.
function QuestRelay:RaceID() return 1 end
function UnitFactionGroup() return "Alliance" end
QuestRelay:ShowDungeonChecklist("Uldaman")
questRow(2198):RunScript("OnClick")
local pickup=assert(contactRow("Start")).mapButton
assert(pickup:GetText()=="Source map" and pickup.contact.name=="Stonevault Rockchewer")
pickup:RunScript("OnClick")
assert(f.previewModel.zone=="Badlands" and f.previewModel.pins[f.previewModel.focus].role=="Item source" and hasText("Talvash del Kissel"))
questRow(2198):RunScript("OnClick")
questRow(2201):RunScript("OnClick")
local bowl=assert(contactRow("Turn in"))
assert(bowl.label:GetText():find("Scrying Bowl",1,true))
assert(bowl.detail:GetText():find("Use Talvash's Phial of Scrying",1,true))
assert(not bowl.mapButton or not bowl.mapButton:IsShown(),"a summonable contact has no fixed pin")
QuestRelay:ShowDungeonChecklist("Stratholme")
questRow(8945):RunScript("OnClick")
local entrance=assert(contactRow("Turn in")).mapButton
assert(entrance:GetText()=="Entrance" and entrance.contact.name=="Stratholme")
entrance:RunScript("OnClick")
assert(f.previewModel.zone=="Eastern Plaguelands" and f.previewModel.pins[f.previewModel.focus].role=="Entrance")
for _,size in ipairs({{640,480},{880,580},{1024,768},{1920,1080},{320,240}}) do
  UIParent:SetSize(unpack(size))
  f:RunScript("OnEvent","DISPLAY_SIZE_CHANGED")
  f:RunScript("OnUpdate",0.4)
  assert(f:IsVisible() and f.preview:IsVisible() and f.content:IsVisible())
  assert(f:GetWidth()*f:GetScale()<=size[1] and f:GetHeight()*f:GetScale()<=size[2])
  local _,mx,my=f.mapPane:GetPoint()
  local _,cx,cy=f.content:GetPoint()
  assert((f.stacked and cy<=my-f.mapPane:GetHeight()) or (not f.stacked and mx>=cx+f.content:GetWidth()),
    "the quest list and the map must occupy separate regions")
end
-- Also verify an initial open from the Dungeons button without an instance or
-- guide recommendation selects a real overview immediately.
f.dungeon=nil
function QuestRelay:CurrentStep() return nil end
function QuestRelay:Steps() return {} end
QuestRelay:ShowDungeonChecklist()
assert(f.dungeon and f.preview:IsVisible() and f.previewModel.map and #f.previewModel.pins==0)
function QuestRelay:ClassID() return 7 end
function QuestRelay:RaceID() return 6 end
function UnitFactionGroup() return "Horde" end
C_QuestLog.IsQuestFlaggedCompleted=function(id) return id==1532 end
QuestRelay:ShowDungeonChecklist("Razorfen Kraul")
if not questRow(79360) then section("Pick up"):RunScript("OnClick") end
questRow(79360):RunScript("OnClick")
assert(hasText("Defeat Charlga Razorflank") and hasText("Rau Cliffrunner"))
print("Dungeon readiness passed for both factions, live quest state, givers and level requirements")
