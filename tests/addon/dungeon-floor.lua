-- Exercise the same map action the checklist uses on a Classic client without
-- a native dungeon floor, including Escape's delayed return to the checklist.
dofile("tests/addon/frames.lua")
UISpecialFrames = {}
local pending = {}
C_Timer = {After=function(_, callback) table.insert(pending,callback) end}
local function tick()
  local callbacks = pending
  pending = {}
  for _,callback in ipairs(callbacks) do callback() end
end
QuestRelay = {DungeonFloorArt={[230]={width=1002,height=668}}}
C_Map = {GetMapInfo=function() return nil end}
local checklist = CreateFrame("Frame",nil,UIParent)
QuestRelay.DungeonWindow = checklist
checklist.dungeon = "Uldaman"
checklist.openQuests = {[2240]=true}
checklist.scroll = CreateFrame("ScrollFrame",nil,checklist)
checklist.scroll:SetVerticalScroll(83)
dofile("addon/QuestRelay_Guide/DungeonMap.lua")
dofile("addon/QuestRelay_Guide/DungeonFloor.lua")

dofile("addon/QuestRelay_Guide/DungeonData.lua")
local remains = QuestRelay.DungeonData.quests[2284].finish
assert(QuestRelay:ShowDungeonContactOnMap(remains,"Necklace Recovery, Take 2","Turn-in"),
  "A verified floor with bundled art must open even without a native map")
local f = assert(QuestRelay.DungeonFloorWindow)
assert(f:IsShown() and not checklist:IsShown())
assert(f.art.texture[1] == "Interface\\AddOns\\QuestRelay_Guide\\Media\\DungeonFloors\\230")
assert(f.art.texCoord[1] == 0 and f.art.texCoord[2] == 1 and f.art.texCoord[3] == 0 and f.art.texCoord[4] == 1)
assert(f.title:GetText():find("Uldaman",1,true) and f.title:GetText():find("Floor 1",1,true))
assert(f.quest:GetText():find("Necklace Recovery, Take 2",1,true))
assert(f.contactLabel:GetText():find("Remains of a Paladin",1,true) and f.contactLabel:GetText():find("Turn-in",1,true))
assert(f.coords:GetText():find("53.3, 63.8",1,true))
assert(f.pin.icon and f.pin.icon.texture[1]=="Interface\\AddOns\\QuestRelay_Guide\\Media\\DungeonPins")
assert(f.pin.icon.texCoord[1]==1/8 and f.pin.icon.texCoord[2]==2/8)

local function checkPin()
  local width,height = f.art:GetWidth(),f.art:GetHeight()
  assert(width>0 and height>0 and math.abs(width/height-1.5)<0.00001,"Floor art stretched")
  local point,relative,anchor,x,y = f.pin:GetPoint()
  assert(point=="BOTTOM" and relative==f.art and anchor=="TOPLEFT")
  assert(math.abs(x/width-0.5326)<0.00001 and math.abs(y/height+0.6383)<0.00001,"Pin lost its floor coordinates")
  assert(f:GetWidth()*f:GetScale() <= UIParent:GetWidth() and f:GetHeight()*f:GetScale() <= UIParent:GetHeight())
end
checkPin()
local originalWidth=f.art:GetWidth()
for _,size in ipairs({{440,300},{250,180},{1400,760}}) do
  UIParent:SetSize(unpack(size))
  f:RunScript("OnEvent","DISPLAY_SIZE_CHANGED")
  checkPin()
  if size[1]<500 then assert(f.art:GetWidth()<originalWidth) end
end
local floor2={name="Other",zone="Uldaman",inside=true,map=231,floor=2,x=20,y=30}
assert(not QuestRelay:ShowDungeonFloor(floor2,"Other quest","Start") and f.contactLabel:GetText():find("Remains of a Paladin",1,true))
assert(not QuestRelay:ShowDungeonFloor({map=230,inside=true,x=80,y=102},"",""))
assert(UISpecialFrames[1]==f:GetName(),"Escape should close the floor preview")
local function closeByEscape()
  _G[UISpecialFrames[1]]:Hide()
  f:RunScript("OnHide") -- WoW invokes this automatically.
end
closeByEscape()
assert(not checklist:IsShown(),"Defer restoration until Escape finishes closing panels")
tick()
assert(checklist:IsShown() and checklist.dungeon=="Uldaman" and checklist.openQuests[2240] and checklist.scroll:GetVerticalScroll()==83)
assert(QuestRelay:ShowDungeonContactOnMap(remains,"Necklace Recovery, Take 2","Turn-in"))
f.back:RunScript("OnClick")
assert(not f:IsShown())
f:RunScript("OnHide")
-- Another contact may be opened in the same frame, while the checklist is still hidden.
assert(QuestRelay:ShowDungeonContactOnMap(remains,"Different quest","Start"))
assert(f.pin.icon.texCoord[1]==0 and f.pin.icon.texCoord[2]==1/8)
tick()
assert(not checklist:IsShown() and f.quest:GetText():find("Different quest",1,true))
closeByEscape()
tick()
assert(checklist:IsShown() and #UISpecialFrames==1)
checklist:Hide()
assert(QuestRelay:ShowDungeonContactOnMap(remains,"Different quest","Start"))
closeByEscape()
tick()
assert(not checklist:IsShown(),"A standalone floor preview reopened a previously hidden checklist")
print("Dungeon floor preview fits the artwork, marks the contact and preserves the checklist")
