-- The persistent checklist map uses its own artwork and never opens the player's map.
dofile("tests/addon/frames.lua")
QuestRelay = {}
dofile("addon/QuestRelay_Guide/DungeonData.lua")
dofile("addon/QuestRelay_Guide/DungeonMap.lua")
dofile("addon/QuestRelay_Guide/DungeonFloorArt.lua")
dofile("addon/QuestRelay_Guide/DungeonPreviewArt.lua")
dofile("addon/QuestRelay_Guide/DungeonPreviewSelection.lua")
dofile("addon/QuestRelay_Guide/DungeonPreview.lua")

-- A dark, filled texture can still pass every frame and coordinate check.
-- The space around each glyph must let the terrain show through.
local file=assert(io.open("addon/QuestRelay_Guide/Media/DungeonPins.tga","rb"))
local atlas=file:read("*a")
file:close()
assert(atlas:byte(3)==2 and atlas:byte(13)==0 and atlas:byte(14)==1 and atlas:byte(15)==32
  and atlas:byte(17)==32 and atlas:byte(18)==40,"Expected a top-down 256x32 RGBA contact atlas")
local function alpha(x,y) return atlas:byte(18+4*(y*256+x)+4) end
for tile=0,4 do
  local open=0
  for y=6,18 do
    for x=9,22 do
      if alpha(tile*32+x,y)<70 then open=open+1 end
    end
  end
  assert(open>=20 and alpha(tile*32+16,31)>100,"Contact glyph needs an open interior and a visible tip")
end

WorldMapFrame=CreateFrame("Frame",nil,UIParent)
WorldMapFrame:Hide()
local checklist=CreateFrame("Frame",nil,UIParent)
local preview=QuestRelay:CreateDungeonPreview(checklist)
preview:SetSize(355,330)
local quest={title="Necklace Recovery, Take 2",zone="Orgrimmar",map=1454,
  pins={{name="Dran Droffers",role="Start",x=59.49,y=36.57},
        {name="Return contact",role="Turn in",x=33,y=78}},focus=1}
QuestRelay:DrawDungeonPreview(preview,quest)
assert(checklist:IsShown() and preview:IsVisible() and not WorldMapFrame:IsShown())
assert(preview.art.texture[1]=="Interface\\AddOns\\QuestRelay_Guide\\Media\\DungeonPreview\\1454")
assert(preview.header:GetText()=="Orgrimmar" and preview.quest:GetText()==quest.title)
assert(preview.contact:GetText()=="Dran Droffers" and preview.role:GetText()=="Start")
assert(preview.coords:GetText()=="59.5, 36.6")
assert(preview.pins[1]:IsVisible() and preview.pins[2]:IsVisible())
local function checkStyle(pin,slot)
  local icon=assert(pin.icon,"Dungeon contacts must display their role marker")
  for _,child in ipairs(pin.children) do
    assert(child.kind~="Texture" or child==icon,"A second texture can obscure the transparent contact pin")
  end
  assert(icon.texture[1]=="Interface\\AddOns\\QuestRelay_Guide\\Media\\DungeonPins")
  assert(icon.texCoord[1]==slot/8 and icon.texCoord[2]==(slot+1)/8)
  assert(icon.texCoord[3]==0 and icon.texCoord[4]==1)
end
checkStyle(preview.pins[1],0)
checkStyle(preview.pins[2],1)
assert(preview.pins[1]:GetHeight()>preview.pins[2]:GetHeight(),"The selected contact should stand out")
local pin=preview.pins[1]
local function checkPin(x,y)
  local point,art,corner,dx,dy=pin:GetPoint()
  assert(point=="BOTTOM" and art==preview.art and corner=="TOPLEFT","The pin tip must mark the contact")
  assert(math.abs(dx/art:GetWidth()-x/100)<1e-6 and math.abs(dy/art:GetHeight()+y/100)<1e-6)
  assert(math.abs(art:GetWidth()/art:GetHeight()-1.5)<1e-6)
end
for _,size in ipairs({{260,150},{305,112},{380,112},{305,230},{400,460}}) do
  preview:SetSize(unpack(size))
  preview:RunScript("OnSizeChanged",unpack(size))
  checkPin(59.49,36.57)
  assert(preview.art:GetWidth()<=size[1] and preview.art:GetHeight()<=size[2])
  if size[2]==150 then assert(preview.art:GetHeight()>=75 and not preview.quest:IsShown()) end
  if size[2]==112 then
    assert(preview.art:GetHeight()>=95)
    local _,_,_,artX=preview.art:GetPoint()
    local _,_,_,labelX=preview.header:GetPoint()
    assert(artX+preview.art:GetWidth()<labelX,"Compact captions overlap the map")
  end
end
quest.pins[1].x,quest.pins[1].y=0,100
quest.focus=2
QuestRelay:DrawDungeonPreview(preview,quest)
checkPin(0,100)
assert(preview.contact:GetText()=="Return contact" and preview.pins[2]:GetFrameLevel()>pin:GetFrameLevel())
assert(preview.pins[2]:GetHeight()>pin:GetHeight())
local twisted=QuestRelay.DungeonData.quests[7028]
local model=QuestRelay:DungeonPreviewModel("Maraudon",{name="Twisted Evils",start=twisted.start,finish=twisted.finish})
QuestRelay:DrawDungeonPreview(preview,model)
assert(preview.pins[1]==pin and not preview.pins[2]:IsShown())
assert(preview.contact:GetText()=="Willow" and preview.role:GetText()=="Start and turn in")
checkStyle(pin,2)
checkPin(twisted.start.x,twisted.start.y)
GameTooltip=CreateFrame("Frame",nil,UIParent)
function GameTooltip:SetOwner(owner) self.owner=owner end
function GameTooltip:AddLine(line) self.line=line end
pin:RunScript("OnEnter")
assert(GameTooltip.owner==pin and GameTooltip:GetText()=="Willow" and GameTooltip.line:find("62.2, 39.6",1,true))
pin:RunScript("OnLeave")
assert(not GameTooltip:IsShown())
local floor={title=quest.title,zone="Uldaman",floor=1,map=230,pins={
  {name="Remains of a Paladin",role="Turn in",x=53.26,y=63.83}},focus=1}
QuestRelay:DrawDungeonPreview(preview,floor)
assert(preview.art.texture[1]=="Interface\\AddOns\\QuestRelay_Guide\\Media\\DungeonFloors\\230")
assert(preview.header:GetText():find("Floor 1",1,true) and not preview.pins[2]:IsShown())
checkPin(53.26,63.83)
assert(preview.coords:GetText()=="53.3, 63.8")
floor.note="Use Talvash's Phial of Scrying"
floor.pins={}
QuestRelay:DrawDungeonPreview(preview,floor)
assert(preview.art:IsVisible() and not pin:IsShown() and not preview.coords:IsShown())
assert(preview.note:IsVisible() and preview.note:GetText()==floor.note)
preview:SetSize(300,112)
QuestRelay:DrawDungeonPreview(preview,{zone="Orgrimmar",map=1454,selectedEnd="finish",
  pins={{name="Dungeon entrance",role="Entrance",x=31,y=55}},note="Entrance only. No recorded position for this NPC."})
local _,_,_,_,noteY=preview.note:GetPoint()
assert(-noteY+preview.note:GetHeight() <= preview:GetHeight() and preview.art:GetHeight()>=95)
checkStyle(pin,3)
QuestRelay:DrawDungeonPreview(preview,{zone="Orgrimmar",map=1454,
  pins={{name="Quest item",role="Item source",x=21,y=54}}})
checkStyle(pin,4)
QuestRelay:DrawDungeonPreview(preview,{zone="Uldaman",map=230,floor=1,pins={}})
assert(preview.art:IsVisible() and not preview.note:IsShown(),"Browsing a dungeon floor should show a clean overview")
QuestRelay:DrawDungeonPreview(preview,{zone="Unknown zone",map=999999,pins={{name="NPC",role="Start",x=1,y=2}},focus=1})
assert(not preview.art:IsShown() and not pin:IsShown() and preview.empty:IsVisible())
assert(preview.contact:IsVisible() and preview.coords:GetText()=="1.0, 2.0")
QuestRelay:DrawDungeonPreview(preview,nil)
assert(not preview.art:IsShown() and not preview.contact:IsShown() and preview.empty:IsVisible())
assert(checklist:IsShown() and not WorldMapFrame:IsShown())
print("Embedded dungeon previews keep map aspect and pins across contacts, missing locations and UI sizes")
