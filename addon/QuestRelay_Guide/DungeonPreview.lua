-- The checklist owns this map. Pins use percentages of the fitted artwork.
local media = "Interface\\AddOns\\QuestRelay_Guide\\Media\\"
local roleColors = {
  ["Start"]={1,0.80,0.34}, ["Turn in"]={0.42,0.91,0.80},
  ["Start and turn in"]={1,0.89,0.62}, ["Entrance"]={0.60,0.78,1},
  ["Item source"]={0.85,0.70,1},
}

local function label(parent,font,r,g,b)
  local text=parent:CreateFontString(nil,"OVERLAY",font)
  text:SetJustifyH("LEFT")
  text:SetJustifyV("MIDDLE")
  text:SetWordWrap(false)
  text:SetTextColor(r,g,b)
  return text
end

local function valid(pin)
  return pin and type(pin.x)=="number" and type(pin.y)=="number" and
    pin.x>=0 and pin.x<=100 and pin.y>=0 and pin.y<=100
end

local function createPin(parent)
  local pin=CreateFrame("Frame",nil,parent)
  pin:EnableMouse(true)
  pin:SetScript("OnEnter",function(p)
    if GameTooltip and p.data then
      GameTooltip:SetOwner(p,"ANCHOR_RIGHT")
      GameTooltip:SetText(p.data.name or p.data.role)
      GameTooltip:AddLine(string.format("%s  %.1f, %.1f",p.data.role,p.data.x,p.data.y),1,1,1)
      GameTooltip:Show()
    end
  end)
  pin:SetScript("OnLeave",function() if GameTooltip then GameTooltip:Hide() end end)
  return pin
end

local function line(f,text,x,y,w,maxH,wrap)
  text:ClearAllPoints()
  text:SetPoint("TOPLEFT",f,"TOPLEFT",x,-y)
  text:SetWidth(math.max(1,w))
  text:SetWordWrap(wrap or false)
  text:SetHeight(0)
  local h=math.min(maxH,math.max(12,text:GetStringHeight()))
  text:SetHeight(h)
  return h
end

local function draw(f)
  local m=f.model
  local width,height=f:GetWidth(),f:GetHeight()
  if width<1 or height<1 then return end
  local compact=height<175
  local inset=compact and 6 or 10
  local inner=math.max(1,width-2*inset)
  local zone=m.zone or "Map"
  local heading=m.floor and (zone.."  /  Floor "..m.floor) or zone
  f.header:SetText(heading)
  f.quest:SetText(m.title or "")
  f.quest:SetShown(not compact and m.title~=nil and m.title~=zone)

  local pins=m.pins or {}
  local focus=m.focus or (#pins==1 and 1)
  local active=pins[focus]
  if not valid(active) then active=nil end
  f.contact:SetShown(active~=nil)
  f.coords:SetShown(active~=nil)
  f.role:SetShown(active~=nil)
  if active then
    f.contact:SetText(active.name)
    f.coords:SetText(string.format("%.1f, %.1f",active.x,active.y))
    f.role:SetText(active.role)
    f.role:SetTextColor(unpack(roleColors[active.role] or roleColors.Start))
  end

  local source=QuestRelay.DungeonFloorArt and QuestRelay.DungeonFloorArt[m.map]
  local folder="DungeonFloors"
  if not source then
    source=QuestRelay.DungeonPreviewArt and QuestRelay.DungeonPreviewArt[m.map]
    folder="DungeonPreview"
  end
  local note=m.note
  local empty="Map unavailable"
  if not source and not active and note then
    empty,note=note,nil
  end
  if source and m.selectedEnd and not note and #pins==0 then note="No recorded contact position." end
  f.note:SetShown(note~=nil)
  if note then f.note:SetText(note) end
  local top,space
  if compact and width>=235 then
    -- A map stacked above the quest list is wide and shallow. Put captions
    -- alongside the artwork to leave its entire height available.
    local textW=math.min(176,math.max(94,math.floor(inner*0.40)))
    inner=inner-textW-10
    local x=inset+inner+10
    local short=note and active and height<130
    local y=inset+line(f,f.header,x,inset,textW,short and 15 or 30,not short)+5
    if active then
      y=y+line(f,f.role,x,y,textW,15)+2
      y=y+line(f,f.contact,x,y,textW,short and 16 or 30,not short)+2
      y=y+line(f,f.coords,x,y,textW,14)+3
    end
    if note then line(f,f.note,x,y,textW,math.max(12,height-y-inset),true) end
    top,space=inset,math.max(1,height-2*inset)
  else
    top=inset+line(f,f.header,inset,inset,inner,18)+5
    if f.quest:IsShown() then top=top+line(f,f.quest,inset,top,inner,15)+4 end
    local bottom=height-inset
    if active then
      bottom=bottom-14
      f.coords:SetWidth(0)
      local coordsW=math.ceil(f.coords:GetStringWidth())+2
      line(f,f.coords,width-inset-coordsW,bottom,coordsW,14)
      line(f,f.role,inset,bottom,inner-coordsW-7,14)
      bottom=bottom-19
      line(f,f.contact,inset,bottom,inner,17)
      bottom=bottom-3
    end
    if note then
      local h=line(f,f.note,inset,0,inner,compact and 24 or 40,true)
      bottom=bottom-h
      f.note:ClearAllPoints()
      f.note:SetPoint("TOPLEFT",f,"TOPLEFT",inset,-bottom)
      bottom=bottom-4
    end
    space=math.max(1,bottom-top)
  end
  f.art:SetShown(source~=nil)
  f.empty:SetShown(source==nil)
  local artW,artH
  if source then
    local file=media..folder.."\\"..m.map
    if f.file~=file then
      f.file=file
      f.art:SetTexture(file)
      f.art:SetTexCoord(0,1,0,1)
    end
    artW=math.min(inner,space*source.width/source.height)
    artH=artW*source.height/source.width
    f.art:SetSize(artW,artH)
    f.art:ClearAllPoints()
    f.art:SetPoint("TOPLEFT",f,"TOPLEFT",inset+(inner-artW)/2,-top-(space-artH)/2)
  else
    f.empty:SetSize(inner,space)
    f.empty:SetText(empty)
    f.empty:ClearAllPoints()
    f.empty:SetPoint("CENTER",f,"TOPLEFT",inset+inner/2,-top-space/2)
  end
  for i,data in ipairs(pins) do
    if source and valid(data) then
      local pin=f.pins[i] or createPin(f)
      f.pins[i]=pin
      pin.data=data
      local selected=i==focus
      pin:SetFrameLevel(f:GetFrameLevel()+(selected and 2 or 1))
      QuestRelay:StyleDungeonPin(pin,data.role,selected)
      pin:ClearAllPoints()
      pin:SetPoint("BOTTOM",f.art,"TOPLEFT",artW*data.x/100,-artH*data.y/100)
      pin:Show()
    end
  end
  for i,pin in pairs(f.pins) do
    if not source or not valid(pins[i]) then
      pin.data=nil
      pin:Hide()
    end
  end
end

function QuestRelay:CreateDungeonPreview(parent)
  local f=CreateFrame("Frame",nil,parent)
  f.model,f.pins={},{}
  local bg=f:CreateTexture(nil,"BACKGROUND")
  bg:SetTexture("Interface\\Buttons\\WHITE8X8")
  bg:SetVertexColor(0.06,0.08,0.12,0.94)
  bg:SetAllPoints()
  f.header=label(f,"GameFontNormal",1,0.86,0.59)
  f.quest=label(f,"GameFontHighlightSmall",0.76,0.81,0.88)
  f.art=f:CreateTexture(nil,"ARTWORK")
  f.empty=label(f,"GameFontHighlightSmall",0.72,0.77,0.83)
  f.empty:SetJustifyH("CENTER")
  f.empty:SetWordWrap(true)
  f.note=label(f,"GameFontHighlightSmall",0.79,0.84,0.91)
  f.note:SetWordWrap(true)
  f.contact=label(f,"GameFontHighlight",0.94,0.95,0.97)
  f.role=label(f,"GameFontHighlightSmall",0.84,0.87,0.91)
  f.coords=label(f,"GameFontHighlightSmall",0.78,0.84,0.90)
  f:SetScript("OnSizeChanged",draw)
  return f
end

function QuestRelay:DrawDungeonPreview(frame,model)
  frame.model=model or {}
  draw(frame)
end
