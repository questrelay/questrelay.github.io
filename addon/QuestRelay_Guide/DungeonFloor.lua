-- Some Classic clients have no world-map view for a dungeon floor. The
-- checklist bundles the surveyed floor artwork for those quest contacts.
local function label(frame, font, r, g, b)
  local text = frame:CreateFontString(nil,"OVERLAY",font)
  text:SetJustifyH("LEFT")
  text:SetTextColor(r,g,b)
  return text
end

local function layout(f)
  local availableW = math.max(1, UIParent:GetWidth()-16)
  local availableH = math.max(1, UIParent:GetHeight()-16)
  local scale = math.min(1,availableW/340,availableH/275)
  f:SetScale(scale)
  local width = math.min(820,availableW/scale)
  f.title:SetWidth(width-119)
  f.quest:SetWidth(width-30)
  f.contactLabel:SetWidth(width-46-f.coords:GetStringWidth())
  f.quest:ClearAllPoints()
  f.quest:SetPoint("TOPLEFT",15,-17-f.title:GetStringHeight())
  local header = math.max(40,27+f.title:GetStringHeight()+f.quest:GetStringHeight())
  local footer = math.max(f.contactLabel:GetStringHeight(),f.coords:GetStringHeight())+22
  local ratio = f.source.width/f.source.height
  local artWidth = math.min(width-22,math.max(1,availableH/scale-header-footer)*ratio)
  local artHeight = artWidth/ratio
  f:SetSize(width,header+artHeight+footer)
  f.art:ClearAllPoints()
  f.art:SetPoint("TOP",f,"TOP",0,-header)
  f.art:SetSize(artWidth,artHeight)
  -- Anchor the tip to the artwork after fitting the floor to the window.
  f.pin:ClearAllPoints()
  f.pin:SetPoint("BOTTOM",f.art,"TOPLEFT",artWidth*f.contact.x/100,-artHeight*f.contact.y/100)
end

local function makeWindow(self)
  local f = CreateFrame("Frame","QuestRelayDungeonFloorMap",UIParent,BackdropTemplateMixin and "BackdropTemplate")
  self.DungeonFloorWindow = f
  f:SetPoint("CENTER")
  f:SetFrameStrata("DIALOG")
  f:SetClampedToScreen(true)
  f:EnableMouse(true)
  local bg = f:CreateTexture(nil,"BACKGROUND")
  bg:SetTexture("Interface\\Buttons\\WHITE8X8")
  bg:SetVertexColor(0.028,0.042,0.07,0.98)
  bg:SetAllPoints()
  if f.SetBackdrop then
    f:SetBackdrop({edgeFile="Interface\\Tooltips\\UI-Tooltip-Border",edgeSize=13})
    f:SetBackdropBorderColor(0.60,0.48,0.28,1)
  end
  f.back = CreateFrame("Button",nil,f,"UIPanelButtonTemplate")
  f.back:SetSize(85,23)
  f.back:SetPoint("TOPRIGHT",-11,-10)
  f.back:SetScript("OnClick",function() f:Hide() end)
  f.title = label(f,"GameFontNormalLarge",1,0.88,0.63)
  f.title:SetPoint("TOPLEFT",15,-12)
  f.quest = label(f,"GameFontHighlight",0.82,0.86,0.91)
  f.art = f:CreateTexture(nil,"ARTWORK")
  f.pin = CreateFrame("Frame",nil,f)
  f.contactLabel = label(f,"GameFontNormal",0.61,0.95,0.91)
  f.contactLabel:SetPoint("BOTTOMLEFT",15,11)
  f.coords = label(f,"GameFontHighlight",0.85,0.88,0.92)
  f.coords:SetPoint("BOTTOMRIGHT",-15,11)
  f:RegisterEvent("DISPLAY_SIZE_CHANGED")
  f:RegisterEvent("UI_SCALE_CHANGED")
  f:SetScript("OnEvent",function()
    if f:IsShown() and f.contact then layout(f) end
  end)
  f:SetScript("OnHide",function()
    local function restore()
      if f:IsShown() then return end
      local checklist = f.checklist
      f.checklist = nil
      if checklist and checklist == self.DungeonWindow then
        checklist:Show()
        if self.DrawDungeonChecklist then self:DrawDungeonChecklist() end
        if checklist.Raise then checklist:Raise() end
      end
    end
    if C_Timer and C_Timer.After then C_Timer.After(0,restore) else restore() end
  end)
  if UISpecialFrames then table.insert(UISpecialFrames,f:GetName()) end
  return f
end

function QuestRelay:ShowDungeonFloor(contact,questName,role)
  if not self:CanShowDungeonContact(contact) or not contact.inside then return false end
  local source = self.DungeonFloorArt and self.DungeonFloorArt[contact.map]
  if not source then return false end
  local f = self.DungeonFloorWindow or makeWindow(self)
  f.contact,f.source = contact,source
  self:StyleDungeonPin(f.pin,role,true)
  local title = contact.zone or "Dungeon"
  local floor = contact.floor and ("Floor " .. tostring(contact.floor))
  if floor then title = title .. "  /  " .. floor end
  if contact.floorName and contact.floorName ~= floor and contact.floorName ~= contact.zone then
    title = title .. "  /  " .. contact.floorName
  end
  f.title:SetText(title)
  f.quest:SetText(questName or "")
  f.contactLabel:SetText((role and role .. "  -  " or "") .. (contact.name or "Quest contact"))
  f.coords:SetText(string.format("%.1f, %.1f",contact.x,contact.y))
  f.art:SetTexture("Interface\\AddOns\\QuestRelay_Guide\\Media\\DungeonFloors\\" .. contact.map)
  f.art:SetTexCoord(0,1,0,1)
  if self.DungeonWindow and self.DungeonWindow:IsShown() then
    f.checklist = self.DungeonWindow
    f.checklist:Hide()
  end
  f.back:SetText(f.checklist and "Back" or "Close")
  f:Show()
  layout(f)
  if f.Raise then f:Raise() end
  return true
end
