-- A dungeon contact is a temporary map preview, even when no guide is active.
dofile("tests/addon/frames.lua")
QuestRelay = {}
local map = CreateFrame("Frame",nil,UIParent)
local canvas = CreateFrame("Frame",nil,map)
canvas:SetSize(1000,600)
local mapID, centered, retired = 1, 0, false
function map:GetMapID() return mapID end
function map:SetMapID(id) mapID=id end
function map:GetCanvas() return canvas end
function map:HookScript(event, callback)
  assert(not self:GetScript(event), "hooks should be registered once")
  self:SetScript(event,callback)
end
map.ScrollContainer = {
  GetCanvasScale=function() return 1.5 end,
  InstantPanAndZoom=function(_,scale,x,y) assert(scale==1.5 and x>=0 and y<=1); centered=centered+1 end,
}
WorldMapFrame=map
C_Map={
  OpenWorldMap=function(id) map:Show(); map:SetMapID(id) end,
  GetMapInfo=function(id)
    if id==230 and not retired then return {mapID=id,name="Uldaman"} end
  end,
  SetUserWaypoint=function() error("A preview replaced the player's waypoint") end,
}
QuestRelay.SetWaypoint=function() error("A preview changed guide navigation") end
QuestRelay.CurrentStep=function() error("A preview shouldn't require an active guide") end
QuestRelay.DungeonWindow=CreateFrame("Frame",nil,UIParent)
QuestRelay.DungeonWindow.dungeon="Uldaman"
local window=QuestRelay.DungeonWindow
local first={name="Rigglefuzz",zone="Badlands",map=1418,x=42.39,y=52.93}
local inside={name="Baelog",zone="Uldaman",map=230,x=33.2,y=44.5,inside=true}
map:Hide()
dofile("addon/QuestRelay_Guide/DungeonMap.lua")
local function contactFrame()
  return assert(QuestRelay.DungeonContactPin)
end
local function closeMap()
  map:Hide()
  map:RunScript("OnHide")
end
assert(not QuestRelay:CanShowDungeonContact({map=1418,x=0/0,y=40}))
assert(not QuestRelay:ShowDungeonContactOnMap({name="Giver",map=1418,x=120,y=40},"Quest") and not map:IsShown())
assert(QuestRelay:CanShowDungeonContact(first) and QuestRelay:CanShowDungeonContact(inside))
retired=true
assert(not QuestRelay:CanShowDungeonContact(inside), "Unknown dungeon floors have no map action")
retired=false
assert(QuestRelay:ShowDungeonContactOnMap(first,"Power Stones","Start"))
assert(map:IsShown() and mapID==1418 and not window:IsShown())
local pin=contactFrame()
assert(pin:IsVisible() and pin:GetParent()==canvas and pin.name:GetText():find("Rigglefuzz",1,true))
assert(pin.icon and pin.icon.texture[1]=="Interface\\AddOns\\QuestRelay_Guide\\Media\\DungeonPins")
assert(pin.icon.texCoord[1]==0 and pin.icon.texCoord[2]==1/8)
assert(pin.description:GetText():find("Power Stones",1,true) and pin.description:GetText():find("Start",1,true))
assert(centered==1)
for _,zoom in ipairs({1,2.5,1.25}) do
  canvas:SetScale(zoom)
  QuestRelay.DungeonContactWatch:RunScript("OnUpdate",0.2)
  local anchor,parent,relative,x,y=pin:GetPoint()
  assert(anchor=="BOTTOM" and parent==canvas and relative=="TOPLEFT")
  assert(math.abs(x*pin:GetScale()-423.9)<0.01 and math.abs(y*pin:GetScale()+317.58)<0.01)
  assert(math.abs(pin:GetEffectiveScale()-UIParent:GetEffectiveScale())<0.01)
end
assert(centered==1,"The pin must not fight manual panning or zoom")
mapID=947
QuestRelay.DungeonContactWatch:RunScript("OnUpdate",0.2)
assert(not pin:IsShown(),"Do not project a floor location onto an unrelated map")
mapID=1418
QuestRelay.DungeonContactWatch:RunScript("OnUpdate",0.2)
assert(pin:IsShown())
assert(QuestRelay:ShowDungeonContactOnMap(inside,"The Hidden Chamber","Turn-in") and contactFrame()==pin)
assert(mapID==230 and pin.name:GetText()=="Baelog")
assert(pin.icon.texCoord[1]==1/8 and pin.icon.texCoord[2]==2/8)
closeMap()
assert(not pin:IsShown() and window:IsShown() and window.dungeon=="Uldaman")
map:Show()
assert(not pin:IsShown(), "Stale quest preview reopened with the map")
window:Hide()
assert(QuestRelay:ShowDungeonContactOnMap(first,"Power Stones"))
closeMap()
assert(not window:IsShown(), "An unrelated preview reopened a closed checklist")
-- Classic clients can expose only the panel functions and ScrollContainer.Child.
C_Map.OpenWorldMap=nil
function ShowUIPanel(panel) panel:Show() end
map.GetCanvas=nil
map.ScrollContainer.Child=canvas
window:Show()
assert(QuestRelay:ShowDungeonContactOnMap(first,"Power Stones"))
closeMap()
map.SetMapID=function() mapID=1 end
mapID=1
assert(not QuestRelay:ShowDungeonContactOnMap(first,"Power Stones") and window:IsShown() and not pin:IsShown(),
  "A rejected map switch should keep the checklist available")
assert(not map:IsShown(),"A rejected map should not cover the checklist")
local floorViews = 0
QuestRelay.DungeonFloorArt = {[230]="QuestRelayFloor230"}
function QuestRelay:ShowDungeonFloor(contact,title,role)
  assert(contact==inside and title=="The Hidden Chamber" and role=="Turn-in")
  floorViews=floorViews+1
  return true
end
retired=true
assert(QuestRelay:CanShowDungeonContact(inside) and QuestRelay:ShowDungeonContactOnMap(inside,"The Hidden Chamber","Turn-in"))
assert(floorViews==1 and not map:IsShown(),"Missing native floor should use the included floor map")
retired=false
assert(QuestRelay:ShowDungeonContactOnMap(inside,"The Hidden Chamber","Turn-in") and floorViews==2 and not map:IsShown(),
  "An unselectable native floor should open the included map instead")
-- A second preview may be opened before the original map-close callback returns.
local deferred
C_Timer = {After=function(_,callback) deferred=callback end}
local function nextFrame()
  local callback=deferred
  deferred=nil
  if callback then callback() end
end
function map:SetMapID(id) mapID=id end
assert(QuestRelay:ShowDungeonContactOnMap(first,"Power Stones"))
closeMap()
assert(not window:IsShown())
assert(QuestRelay:ShowDungeonContactOnMap(first,"Power Stones"))
nextFrame()
closeMap()
nextFrame()
assert(window:IsShown(),"Reopening a preview lost the checklist while Escape handling was pending")
print("Dungeon contact previews preserve map landmarks, checklist state and guide navigation")
