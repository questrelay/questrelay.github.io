-- A checklist preview lives only while its world map is open. It has no effect
-- on the active step, the player's waypoint, or any other addon's map pins.
local function percent(value)
  return type(value) == "number" and value >= 0 and value <= 100
end

local function nativeFloor(id)
  if not (C_Map and C_Map.GetMapInfo) then return false end
  local ok, info = pcall(C_Map.GetMapInfo, id)
  return ok and type(info) == "table" and (info.mapID == nil or info.mapID == id)
end

function QuestRelay:CanShowDungeonContact(contact)
  if type(contact) ~= "table" or type(contact.map) ~= "number" or not (contact.map >= 1 and contact.map < math.huge)
      or contact.map ~= math.floor(contact.map) or not percent(contact.x) or not percent(contact.y) then return false end
  return not contact.inside or (self.DungeonFloorArt and self.DungeonFloorArt[contact.map] ~= nil) or nativeFloor(contact.map)
end

local function openMap(id)
  local before = WorldMapFrame
  local wasShown = before and before:IsShown()
  local beforeID = wasShown and before.GetMapID and before:GetMapID()
  if C_Map and C_Map.OpenWorldMap then pcall(C_Map.OpenWorldMap, id) end
  local map = WorldMapFrame
  if not map or not map.GetMapID then return end
  if not map:IsShown() then
    if ShowUIPanel then ShowUIPanel(map) else map:Show() end
  end
  if map:GetMapID() ~= id and map.SetMapID then pcall(map.SetMapID, map, id) end
  if map:IsShown() and map:GetMapID() == id then return map end
  if map:IsShown() and not wasShown then
    if HideUIPanel then HideUIPanel(map) else map:Hide() end
  elseif beforeID and map:GetMapID() ~= beforeID and map.SetMapID then
    pcall(map.SetMapID,map,beforeID)
  end
end

local pinTiles = { Start=0, ["Turn in"]=1, ["Turn-in"]=1, ["Start and turn in"]=2, Entrance=3, ["Item source"]=4 }

-- Shared by the checklist, the world map and the bundled dungeon floors.
-- The artwork comes to a point at BOTTOM, which is anchored on the NPC.
function QuestRelay:StyleDungeonPin(pin, role, selected)
  if not pin.icon then
    pin.icon = pin:CreateTexture(nil,"ARTWORK")
    pin.icon:SetTexture("Interface\\AddOns\\QuestRelay_Guide\\Media\\DungeonPins")
    pin.icon:SetAllPoints(pin)
  end
  local tile = pinTiles[role] or pinTiles.Start
  pin.icon:SetTexCoord(tile/8,(tile+1)/8,0,1)
  if selected then pin:SetSize(22,26) else pin:SetSize(18,21) end
end

local function makePin(canvas)
  local pin = CreateFrame("Frame", nil, canvas)
  pin:SetFrameLevel(10002)
  local plate = CreateFrame("Frame", nil, pin)
  pin.plate = plate
  local bg = plate:CreateTexture(nil, "BACKGROUND")
  bg:SetTexture("Interface\\Buttons\\WHITE8X8")
  bg:SetVertexColor(0.035,0.055,0.075,0.90)
  bg:SetAllPoints()
  pin.name = plate:CreateFontString(nil,"OVERLAY","GameFontNormal")
  pin.name:SetPoint("TOPLEFT",6,-4)
  pin.name:SetJustifyH("LEFT")
  pin.description = plate:CreateFontString(nil,"OVERLAY","GameFontHighlightSmall")
  pin.description:SetPoint("TOPLEFT",pin.name,"BOTTOMLEFT",0,-2)
  pin.description:SetJustifyH("LEFT")
  return pin
end

local function draw(self)
  local watch = self.DungeonContactWatch
  local contact, map = watch.contact, watch:GetParent()
  local pin = self.DungeonContactPin
  local scroll = map.ScrollContainer
  local canvas = (map.GetCanvas and map:GetCanvas()) or (scroll and scroll.Child)
  if not contact or not canvas or map:GetMapID() ~= contact.map
      or canvas:GetWidth() <= 0 or canvas:GetHeight() <= 0 then
    if pin then pin:Hide() end
    return
  end
  if not pin then
    pin = makePin(canvas)
    self.DungeonContactPin = pin
  elseif pin:GetParent() ~= canvas then pin:SetParent(canvas) end

  local scale = UIParent:GetEffectiveScale() / canvas:GetEffectiveScale()
  local w, h = canvas:GetWidth(), canvas:GetHeight()
  local x, y = contact.x / 100, contact.y / 100
  if watch.focus then
    watch.focus = false
    self:StyleDungeonPin(pin,watch.role,true)
    if scroll and scroll.InstantPanAndZoom and scroll.GetCanvasScale then
      local zoom = scroll:GetCanvasScale()
      if zoom and zoom > 0 then pcall(scroll.InstantPanAndZoom, scroll, zoom, x, y) end
    end
    pin.name:SetText(contact.name or contact.zone or "Quest contact")
    pin.description:SetText(watch.description)
    pin.name:SetWidth(0)
    pin.description:SetWidth(0)
    local width = math.min(220,math.max(pin.name:GetStringWidth(),pin.description:GetStringWidth()))
    pin.name:SetWidth(width)
    pin.description:SetWidth(width)
    pin.plate:SetSize(width+12,pin.name:GetStringHeight()+pin.description:GetStringHeight()+11)
    pin.plate:ClearAllPoints()
    if x > 0.5 then pin.plate:SetPoint("RIGHT",pin,"LEFT",-3,0)
    else pin.plate:SetPoint("LEFT",pin,"RIGHT",3,0) end
  end
  -- Parent the marker to the scrolling terrain, but keep its on-screen size
  -- constant. SetPoint offsets are expressed in the marker's own units.
  if watch.width ~= w or watch.height ~= h or watch.scale ~= scale or watch.canvas ~= canvas or watch.drawn ~= contact then
    watch.width,watch.height,watch.scale,watch.canvas,watch.drawn = w,h,scale,canvas,contact
    pin:SetScale(scale)
    pin:ClearAllPoints()
    pin:SetPoint("BOTTOM",canvas,"TOPLEFT",w*x/scale,-h*y/scale)
  end
  pin:Show()
end

local function createWatch(self, map)
  local watch = CreateFrame("Frame",nil,map)
  self.DungeonContactWatch = watch
  watch.elapsed = 0
  watch:SetScript("OnUpdate",function(frame,elapsed)
    frame.elapsed = frame.elapsed + elapsed
    if frame.elapsed >= 0.1 then frame.elapsed=0; draw(self) end
  end)
  map:HookScript("OnHide",function()
    local checklist = watch.checklist
    watch.contact,watch.drawn,watch.checklist,watch.focus = nil,nil,nil,false
    watch:Hide()
    if self.DungeonContactPin then self.DungeonContactPin:Hide() end
    if checklist then
      local function restore()
        if self.DungeonWindow ~= checklist then return end
        if map:IsShown() then
          watch.checklist = watch.checklist or checklist
          return
        end
        checklist:Show()
        if self.DrawDungeonChecklist then self:DrawDungeonChecklist() end
        if checklist.Raise then checklist:Raise() end
      end
      -- Allow Escape's panel-close pass to finish before reopening this panel.
      if C_Timer and C_Timer.After then C_Timer.After(0,restore) else restore() end
    end
  end)
  return watch
end

function QuestRelay:ShowDungeonContactOnMap(contact, questName, role)
  if not self:CanShowDungeonContact(contact) then return false end
  local map
  if not contact.inside or nativeFloor(contact.map) then map = openMap(contact.map) end
  if not map then
    if contact.inside and self.DungeonFloorArt and self.DungeonFloorArt[contact.map] and self.ShowDungeonFloor then
      return self:ShowDungeonFloor(contact,questName,role)
    end
    return false
  end
  local watch = self.DungeonContactWatch or createWatch(self,map)
  watch.contact,watch.focus = contact,true
  watch.role = role
  watch.description = role and questName and (role .. "  -  " .. questName) or questName or role or ""
  local checklist = self.DungeonWindow
  if checklist and checklist:IsShown() then
    watch.checklist = checklist
    checklist:Hide()
  end
  watch:Show()
  draw(self)
  return true
end
