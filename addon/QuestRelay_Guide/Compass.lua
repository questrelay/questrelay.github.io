-- Quest Relay guide addon: compass, waypoint and world-map pins.

local BODY_LEFT = 130

local function applyBackdrop(frame)
  if BackdropTemplateMixin then Mixin(frame, BackdropTemplateMixin) end
  if frame.SetBackdrop then
    frame:SetBackdrop({
      bgFile = "Interface\\ChatFrame\\ChatFrameBackground",
      edgeFile = "Interface\\Tooltips\\UI-Tooltip-Border",
      tile = true,
      tileSize = 16,
      edgeSize = 10,
      insets = { left = 3, right = 3, top = 3, bottom = 3 },
    })
    frame:SetBackdropColor(0.025, 0.035, 0.055, 0.94)
    frame:SetBackdropBorderColor(0.44, 0.36, 0.23, 0.7)
  end
end

QuestRelay.CompassFontChoices = {
  { key = "auto", label = "Automatic" },
  { key = "arial", label = "Arial Narrow", file = "Fonts\\ARIALN.TTF" },
  { key = "friz", label = "Friz Quadrata", file = "Fonts\\FRIZQT__.TTF" },
  { key = "morpheus", label = "Morpheus", file = "Fonts\\MORPHEUS.ttf" },
  { key = "skurri", label = "Skurri", file = "Fonts\\skurri.ttf" },
}
local fontFiles = {}
for _, choice in ipairs(QuestRelay.CompassFontChoices) do fontFiles[choice.key] = choice.file end

local function applyCompassFont(font)
  local size = math.max(8, math.floor(font.baseSize * QuestRelay.CompassMainFontSize / 13 + 0.5))
  local face = QuestRelay.CompassFacePath or font.autoFace
  if not font:SetFont(face, size, "") and face ~= font.localeFace then
    font:SetFont(font.localeFace, size, "")
  end
end

local function refreshCompassFonts(self)
  local size = self:CompassFontSize()
  local path = fontFiles[QuestRelayDB.settings.compassFontFace]
  if self.CompassMainFontSize == size and self.CompassFacePath == path then return end
  self.CompassMainFontSize, self.CompassFacePath = size, path
  for _, font in ipairs(self.CompassFonts) do applyCompassFont(font) end
end

local function compassText(parent, size, r, g, b, align)
  local font = parent:CreateFontString(nil, "OVERLAY", "ChatFontNormal")
  font.baseSize = size
  font.localeFace = (font.GetFont and font:GetFont()) or STANDARD_TEXT_FONT or "Fonts\\FRIZQT__.TTF"
  local locale = GetLocale and GetLocale()
  font.autoFace = (locale == "enUS" or locale == "enGB") and fontFiles.arial or font.localeFace
  table.insert(QuestRelay.CompassFonts, font)
  applyCompassFont(font)
  font:SetJustifyH(align or "LEFT")
  font:SetTextColor(r, g, b)
  font:SetWordWrap(true)
  return font
end

local compassActions = {
  { label = "Import route", open = function() QuestRelay:ShowImport() end },
  { label = "Settings", open = function() QuestRelay:ShowSettings() end },
}

local function openCompassMenu()
  local compass = QuestRelay.Compass
  if GameTooltip and GameTooltip:IsOwned(compass) then GameTooltip:Hide() end
  if MenuUtil and MenuUtil.CreateContextMenu then
    MenuUtil.CreateContextMenu(compass, function(_, root)
      for _, action in ipairs(compassActions) do root:CreateButton(action.label, action.open) end
    end)
  elseif UIDropDownMenu_Initialize and ToggleDropDownMenu then
    if not compass.menu then
      compass.menu = CreateFrame("Frame", "QuestRelayCompassMenu", compass, "UIDropDownMenuTemplate")
      UIDropDownMenu_Initialize(compass.menu, function(_, level)
        for _, action in ipairs(compassActions) do
          local info = UIDropDownMenu_CreateInfo()
          info.text, info.func, info.notCheckable = action.label, action.open, true
          UIDropDownMenu_AddButton(info, level)
        end
      end, "MENU")
    end
    ToggleDropDownMenu(1, nil, compass.menu, "cursor", 0, 0)
  end
end

local function navButton(frame, text, click)
  local button = CreateFrame("Button", nil, frame)
  button:SetSize(41, 22)
  local background = button:CreateTexture(nil, "BACKGROUND")
  background:SetAllPoints()
  background:SetTexture("Interface\\Buttons\\WHITE8X8")
  background:SetVertexColor(0.18, 0.22, 0.29, 0.6)
  local label = compassText(button, 11, 0.86, 0.89, 0.93, "CENTER")
  button.label = label
  label:SetPoint("CENTER")
  label:SetText(text)
  button:SetScript("OnEnter", function() background:SetVertexColor(0.35, 0.30, 0.21, 0.9) end)
  button:SetScript("OnLeave", function() background:SetVertexColor(0.18, 0.22, 0.29, 0.6) end)
  button:RegisterForClicks("LeftButtonUp", "RightButtonUp")
  button:SetScript("OnClick", function(_, button)
    if button == "RightButton" then openCompassMenu() else click() end
  end)
  return button
end

function QuestRelay:CreateCompass()
  if self.Compass then return end
  local frame = CreateFrame("Button", "QuestRelayCompass", UIParent)
  self.Compass = frame
  frame:SetSize(self:CompassWidth(), 78)
  self.CompassFonts = {}
  refreshCompassFonts(self)
  frame:SetFrameStrata("MEDIUM")
  frame:SetClampedToScreen(true)
  frame:SetMovable(true)
  frame:EnableMouse(true)
  frame:RegisterForClicks("LeftButtonUp", "RightButtonUp")
  frame:RegisterForDrag("LeftButton")
  applyBackdrop(frame)
  local route = CreateFrame("Frame", nil, frame)
  route:SetAllPoints(frame)
  frame.route = route
  local empty = CreateFrame("Frame", nil, frame)
  empty:SetAllPoints(frame)
  empty.title = compassText(empty, 13, 0.98, 0.96, 0.91)
  empty.hint = compassText(empty, 12, 0.79, 0.83, 0.89)
  empty:Hide()
  frame.empty = empty
  local divider = route:CreateTexture(nil, "ARTWORK")
  divider:SetTexture("Interface\\Buttons\\WHITE8X8")
  divider:SetVertexColor(0.55, 0.50, 0.40, 0.35)
  divider:SetWidth(1)
  frame.divider = divider
  self:RestorePosition(frame, "compassPoint")
  frame:SetScale(QuestRelayDB.settings.compassScale or 1)
  frame:SetScript("OnClick", function(self, button)
    if button == "RightButton" then
      openCompassMenu()
    elseif button == "LeftButton" and not self.empty:IsShown() then
      QuestRelay:RestoreStepWaypoint()
    end
  end)
  frame:SetScript("OnEnter", function(self)
    GameTooltip:SetOwner(self, "ANCHOR_BOTTOM")
    if self.displayedStep then GameTooltip:AddLine("Click to track the current guide step.", 1, 0.82, 0.3) end
    GameTooltip:AddLine("Right-click for Import route and Settings.", 0.8, 0.85, 0.95)
    if not QuestRelayDB.settings.locked then GameTooltip:AddLine("Drag to move the compass.", 0.8, 0.85, 0.95) end
    GameTooltip:Show()
  end)
  frame:SetScript("OnLeave", function(self)
    if GameTooltip:IsOwned(self) then GameTooltip:Hide() end
  end)
  frame:SetScript("OnDragStart", function(self)
    if QuestRelayDB.settings.locked then return end
    self.moving = true
    self:StartMoving()
  end)
  frame:SetScript("OnDragStop", function(self)
    if QuestRelayDB.settings.locked and not self.moving then return end
    self.moving = nil
    self:StopMovingOrSizing()
    QuestRelay:RememberPosition(self, "compassPoint")
  end)

  -- A round dark disc with the player arrow on it, turned towards the target.
  local disc = route:CreateTexture(nil, "BACKGROUND")
  disc:SetTexture("Interface\\AddOns\\QuestRelay_Guide\\Media\\Disc")
  self.CompassDisc = disc

  local arrow = route:CreateTexture(nil, "ARTWORK")
  arrow:SetTexture("Interface\\AddOns\\QuestRelay_Guide\\Media\\Arrow")
  arrow:SetPoint("CENTER", disc, "CENTER", 0, 0)
  self.CompassArrow = arrow

  local distance = compassText(route, 13, 0.96, 0.91, 0.80)
  self.CompassDistance = distance

  local direction = compassText(route, 11, 0.69, 0.75, 0.83)
  direction:SetPoint("TOPLEFT", distance, "BOTTOMLEFT", 0, -1)
  self.CompassDirection = direction

  self.CompassContext = compassText(route, 11, 0.83, 0.75, 0.59)
  local count = compassText(route, 11, 0.69, 0.75, 0.83, "RIGHT")
  count:SetWordWrap(false)
  self.CompassCount = count

  self.CompassPrev = navButton(route, "Prev", function() QuestRelay:Prev() end)
  self.CompassNext = navButton(route, "Next", function() QuestRelay:Next() end)
  self.CompassNext:SetPoint("TOPRIGHT", frame, "TOPRIGHT", -10, -5)
  self.CompassPrev:SetPoint("RIGHT", self.CompassNext, "LEFT", -3, 0)
  count:SetPoint("RIGHT", self.CompassPrev, "LEFT", -10, 0)

  local scroll = CreateFrame("ScrollFrame", "QuestRelayCompassScroll", route, "UIPanelScrollFrameTemplate")
  local body = CreateFrame("Frame", nil, scroll)
  scroll:SetScrollChild(body)
  scroll:EnableMouse(false) -- Let clicks and drags on the objective text reach the compass.
  scroll:EnableMouseWheel(true)
  scroll:SetScript("OnMouseWheel", function(view, delta)
    view:SetVerticalScroll(math.max(0, math.min(view:GetVerticalScrollRange(), view:GetVerticalScroll() - delta * 32)))
  end)
  self.CompassScroll, self.CompassBody = scroll, body
  self.CompassMain = compassText(body, 13, 0.98, 0.96, 0.91)
  self.CompassFocusCount = compassText(body, 13, 0.96, 0.80, 0.49, "RIGHT")
  self.CompassHeadline = { label = self.CompassMain, count = self.CompassFocusCount }
  self.CompassSub = compassText(body, 12, 0.79, 0.83, 0.89)
  self.CompassFarmHeader = {
    label = compassText(body, 11, 0.69, 0.75, 0.83),
    killed = compassText(body, 11, 0.69, 0.75, 0.83, "RIGHT"),
    count = compassText(body, 11, 0.69, 0.75, 0.83, "RIGHT"),
  }
  self.CompassRows = {}

  frame:SetScript("OnUpdate", function(self, elapsed)
    self.elapsed = (self.elapsed or 0) + elapsed
    if self.elapsed >= 0.15 then
      self.elapsed = 0
      if self.navigationStep then QuestRelay:UpdateCompassBearing(self.navigationStep) end
    end
  end)

  if not QuestRelayDB.settings.compass then frame:Hide() end
end

-- Guide coordinates are percentages. The map and world-position APIs use fractions.
local function stepCoordinates(step)
  if not step or (step.item and QuestRelay:IsBagPickupStep(step)) then return nil end
  local x, y = tonumber(step.x), tonumber(step.y)
  if x and y and x >= 0 and x <= 100 and y >= 0 and y <= 100 then
    return x / 100, y / 100
  end
end

local function relativeBearing(dn, dw)
  local bearing = math.atan2(dw, dn) -- counter-clockwise from north, west positive
  local turn
  if GetPlayerFacing then
    local ok, facing = pcall(GetPlayerFacing)
    if ok and type(facing) == "number" and not (issecretvalue and issecretvalue(facing)) then
      turn = (bearing - facing) % (2 * math.pi)
    end
  end
  local distance = math.sqrt(dn * dn + dw * dw)
  return turn, distance, (-math.deg(bearing)) % 360
end

local function bearingToMapPoint(self, map, x, y)
  if not map or not x or not y then return nil end
  local pc, pn, pw = self:PlayerWorldPos()
  if not pc or not pn or not pw then return nil end
  local tc, tn, tw = self:WorldPos(map, x, y)
  if not tc or not tn or not tw then return nil end
  if tc ~= pc then return nil, nil, nil, "Other continent" end
  local dn, dw = tn - pn, tw - pw
  return relativeBearing(dn, dw)
end

-- Quest proximity and automation always measure the objective itself.
function QuestRelay:BearingTo(step)
  local x, y = stepCoordinates(step)
  if not x then return nil end
  -- Some dungeon maps retain the outdoor entrance position. It cannot be used
  -- for either a compass bearing or automatic progress on an outdoor step.
  if IsInInstance and IsInInstance() and self:IsOutdoorNavigationStep(step) then
    return nil, nil, nil, "Inside instance"
  end
  return bearingToMapPoint(self, step.mapID or self:MapForZone(step.zoneName, step.zone), x, y)
end

local DIRECTIONS = {
  "north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west",
}

local function directionName(angle)
  if not angle then return "" end
  return DIRECTIONS[math.floor(((angle + 22.5) % 360) / 45) + 1]
end

-- Center the visible icon and text together in the space up to the divider.
local function placeBearing(self)
  local frame = self.Compass
  if not frame.bodyTop then return end
  local arrow, disc = self.CompassArrow, self.CompassDisc
  local distance, direction = self.CompassDistance, self.CompassDirection
  local columnWidth = frame.bodyLeft - 12
  local available = columnWidth - 16
  local naturalWidth = distance.GetUnboundedStringWidth or distance.GetStringWidth
  local labelWidth = math.max(naturalWidth(distance), naturalWidth(direction))
  local hasArrow = arrow:IsShown()
  local gap = hasArrow and 5 or 0
  local iconSize = hasArrow and math.max(26, math.min(40, available - gap - math.ceil(labelWidth) - 2)) or 0
  if frame.navIconSize ~= iconSize then
    frame.navIconSize = iconSize
    disc:SetShown(hasArrow)
    local align = hasArrow and "LEFT" or "CENTER"
    distance:SetJustifyH(align)
    direction:SetJustifyH(align)
    if hasArrow then
      disc:SetSize(iconSize, iconSize)
      local arrowSize = math.floor(iconSize * 0.65 + 0.5)
      arrow:SetSize(arrowSize, arrowSize)
    end
  end

  local textWidth = math.min(math.ceil(labelWidth) + 2, available - iconSize - gap)
  if frame.navTextWidth ~= textWidth then
    frame.navTextWidth = textWidth
    distance:SetWidth(textWidth)
    direction:SetWidth(textWidth)
    if distance.SetNonSpaceWrap then
      distance:SetNonSpaceWrap(true)
      direction:SetNonSpaceWrap(true)
    end
  end
  local drawnWidth = textWidth
  if hasArrow then
    drawnWidth = distance.GetWrappedWidth and math.max(distance:GetWrappedWidth(), direction:GetWrappedWidth())
      or math.min(labelWidth, textWidth)
  end
  local directionHeight = direction:GetStringHeight()
  local textHeight = distance:GetStringHeight() + directionHeight + (directionHeight > 0 and 1 or 0)
  local inset = frame.bearingInset or 0
  local height = math.max(78, frame.bodyTop + frame.visibleBody + 10, inset + math.max(iconSize, math.ceil(textHeight)) + 18)
  local center = (height + inset) / 2
  local iconLeft = (columnWidth - iconSize - gap - drawnWidth) / 2
  local textLeft, textTop = iconLeft + iconSize + gap, center - textHeight / 2
  if frame.navTextLeft ~= textLeft or frame.navTextTop ~= textTop then
    frame.navTextLeft, frame.navTextTop = textLeft, textTop
    distance:ClearAllPoints()
    distance:SetPoint("TOPLEFT", frame, "TOPLEFT", textLeft, -textTop)
  end
  if hasArrow and (frame.navIconLeft ~= iconLeft or frame.navCenter ~= center) then
    frame.navIconLeft, frame.navCenter = iconLeft, center
    disc:ClearAllPoints()
    disc:SetPoint("LEFT", frame, "TOPLEFT", iconLeft, -center)
  end
  if frame:GetHeight() ~= height then frame:SetHeight(height) end
end

local function needsOutdoorContact(self, step)
  if not self:IsOutdoorNavigationStep(step) then return false end
  if step.kind == "fly" or step.kind == "transport" then return true end
  if step.kind ~= "accept" and step.kind ~= "turnin" then return false end
  -- Indoor quest contacts can use the entrance as their outdoor approach pin.
  if (step.detail or ""):match("^Inside ") then return false end
  local quest = self.DungeonData and self.DungeonData.quests[step.quest]
  local contact = quest and quest[step.kind == "accept" and "start" or "finish"]
  return not (contact and contact.inside)
end

local function updateBearing(self, step)
  local destination = self:NavigationStep(step)
  local point, index, points, status, phase
  local turn, distance, bearing, reason, exitPortal
  if step.kind == "dungeon" and self:InsidePlannedDungeon(step) then
    status = "Inside dungeon"
  elseif self:IsBagPickupStep(step) then
    status, reason = "Use item", "In your bags"
  elseif self.WalkingTarget then
    point, index, points, status, phase = self:WalkingTarget(step)
  end
  if point then
    turn, distance, bearing, reason = bearingToMapPoint(self, point.mapID, point.x, point.y)
  elseif status == "Inside instance" and needsOutdoorContact(self, step)
      and self.NearbyInstanceDoor and not (UnitIsDeadOrGhost and UnitIsDeadOrGhost("player")) then
    local id, _, dn, dw = self:NearbyInstanceDoor()
    if id then
      turn, distance, bearing = relativeBearing(dn, dw)
      exitPortal = true
    end
  elseif not status then
    turn, distance, bearing, reason = self:BearingTo(destination)
  end
  self.CompassDistance:SetText(distance and self:FormatDistance(distance) or status or "Position unavailable")
  if exitPortal then
    self.CompassDirection:SetText("Exit portal")
  elseif not distance then
    self.CompassDirection:SetText(reason or "")
  elseif point and phase == "rejoin" then
    self.CompassDirection:SetText(destination ~= step and "Flight master" or "Rejoin route")
  elseif point and index < #points and turn then
    self.CompassDirection:SetText("Next turn")
  elseif distance <= 5 then
    local boarding = phase ~= "arrival" and (destination.kind == "fly" or destination.kind == "transport")
    self.CompassDirection:SetText(boarding and "At boarding point" or "Arrived")
  else
    self.CompassDirection:SetText(directionName(bearing))
  end
  if turn and distance > 5 and self.CompassArrow.SetRotation then
    self.CompassArrow:SetRotation(turn)
    self.CompassArrow:Show()
  else
    self.CompassArrow:Hide()
  end
  self:SetWaypoint(step, point, status, true)
end

function QuestRelay:UpdateCompassBearing(step)
  updateBearing(self, step)
  placeBearing(self)
end

local function textWidth(font, value)
  if not value or value == "" then return 0 end
  font:SetWidth(0)
  font:SetText(value)
  return math.ceil(font:GetStringWidth()) + 2
end

local function measureRow(row, name, quota)
  row.name, row.quota = name, quota
  row.nameWidth = textWidth(row.label, name)
  row.countWidth = textWidth(row.count, quota)
  row.width = row.nameWidth + (quota and 6 or 0) + row.countWidth
end

local function prepareCompassRows(self, focused, other, multiple, headlineCount)
  local body = self.CompassBody
  local header = self.CompassFarmHeader
  local columns
  for _, entry in ipairs(focused) do
    if entry.objective.farmKillsLeft ~= nil then
      columns = header
      break
    end
  end
  if columns then
    columns.labelWidth = textWidth(header.label, "Kill any mix")
    columns.killedWidth = textWidth(header.killed, "Killed")
    columns.leftWidth = textWidth(header.count, "Est. kills left")
  else
    header.label:Hide()
    header.killed:Hide()
    header.count:Hide()
  end
  local used = 0
  local function prepare(entry)
    if entry.duplicateItem then return end
    used = used + 1
    local row = self.CompassRows[used]
    if not row then
      row = { label = compassText(body, 12, 0.83, 0.86, 0.91), count = compassText(body, 12, 0.91, 0.80, 0.57, "RIGHT") }
      self.CompassRows[used] = row
    end
    local objective = entry.objective
    local label = objective.label ~= "" and objective.label or objective.text
    if multiple and not entry.sharedItem then label = entry.quest.name .. " · " .. label end
    if objective.done then row.count:SetTextColor(0.65, 0.92, 0.69) else row.count:SetTextColor(0.91, 0.80, 0.57) end
    if columns then
      row.killed = row.killed or compassText(body, 12, 0.79, 0.83, 0.89, "RIGHT")
      local remaining = objective.farmKillsLeft
      row.killedText = remaining ~= nil and tostring(objective.have) or nil
      if remaining == nil then
        local quota = self:ObjectiveCountText(objective)
        if quota then label = label .. "  " .. quota end
      end
      measureRow(row, label, remaining ~= nil and tostring(remaining) or nil)
      columns.labelWidth = math.max(columns.labelWidth, row.nameWidth)
      columns.killedWidth = math.max(columns.killedWidth, textWidth(row.killed, row.killedText))
      columns.leftWidth = math.max(columns.leftWidth, row.countWidth)
    else
      if row.killed then row.killed:Hide() end
      measureRow(row, label, self:ObjectiveCountText(objective))
    end
  end
  if not headlineCount then
    for _, entry in ipairs(focused) do prepare(entry) end
  end
  for _, entry in ipairs(other) do prepare(entry) end
  for i = used + 1, #self.CompassRows do
    self.CompassRows[i].label:Hide()
    self.CompassRows[i].count:Hide()
    if self.CompassRows[i].killed then self.CompassRows[i].killed:Hide() end
  end
  return used, columns
end

local function placeRow(self, row, x, y, width, alignCount)
  local gap = row.quota and 6 or 0
  local labelWidth = math.min(row.nameWidth, math.max(1, width - gap - row.countWidth))
  local countX = alignCount and width - row.countWidth or labelWidth + gap
  local lh = self.PlaceText(row.label, self.CompassBody, x, y, labelWidth, row.name)
  local rh = self.PlaceText(row.count, self.CompassBody, x + countX, y, row.countWidth, row.quota)
  return math.max(lh, rh)
end

local function layoutCompassBody(self, width, detail, detailWidth, used, farmList, columns)
  local body, rows = self.CompassBody, self.CompassRows
  local y = placeRow(self, self.CompassHeadline, 0, 0, width)
  local widest = math.max(self.CompassHeadline.width, detailWidth)
  local detailsHeight = self.PlaceText(self.CompassSub, body, 0, y + 2, math.min(width, detailWidth), detail)
  if detailsHeight > 0 then y = y + 2 + detailsHeight end
  if columns then
    y = y + 5
    y = y + self.PlaceFarmColumns(body, columns, y, width, columns.killedWidth, columns.leftWidth,
      "Kill any mix", "Killed", "Est. kills left")
    for i = 1, used do
      local row = rows[i]
      y = y + 2
      y = y + self.PlaceFarmColumns(body, row, y, width, columns.killedWidth, columns.leftWidth,
        row.name, row.killedText, row.quota)
    end
    body:SetHeight(y)
    return y, math.max(widest, columns.labelWidth + columns.killedWidth + columns.leftWidth + 20)
  end

  -- Read down each column in guide order. Measure both halves so long names can
  -- use more of the width without squeezing the shorter names on the other side.
  local split = farmList and math.ceil(used / 2) or used
  local left, right, gutter = 0, 0, 16
  for i = 1, split do left = math.max(left, rows[i].width) end
  for i = split + 1, used do right = math.max(right, rows[i].width) end
  local gridWidth = left + gutter + right
  local paired = right > 0 and gridWidth <= width
  widest = math.max(widest, paired and gridWidth or math.max(left, right))
  local leftWidth = paired and left + math.floor((width - gridWidth) / 2) or width
  for i = 1, paired and split or used do
    y = y + 5
    local height = placeRow(self, rows[i], 0, y, leftWidth, farmList)
    if paired and i + split <= used then
      height = math.max(height, placeRow(self, rows[i + split], leftWidth + gutter, y, width - leftWidth - gutter, true))
    end
    y = y + height
  end
  body:SetHeight(y)
  return y, widest
end

-- Generated details mix directions with estimates and planning notes, separated by middots.
-- Keep a useful action or source on the compass. The guide panel keeps the full text.
local directionWords = { From = true, To = true, Walk = true, Ride = true, Follow = true, Loot = true,
  Gather = true, Use = true, Buy = true, Kill = true, Craft = true, Speak = true }

local function compassHint(step)
  local lift = QuestRelay:LiftConnection(step)
  if lift then
    return lift[8] > lift[7] and "Ride up and walk toward the city" or "Ride down and walk out toward Mulgore"
  end
  if QuestRelay:IsHearthBindStep(step) then
    local _, name = QuestRelay:StepNpc(step)
    if name and name ~= "" then return "Speak to " .. name end
  end
  if step.kind == "reputation" then
    if step.npcName and step.npcName ~= "" and (step.title or ""):match("^Turn in ") then
      return "To " .. step.npcName
    end
    return nil
  end
  if step.kind == "note" or not step.detail then return nil end
  for part in (step.detail .. " · "):gmatch("(.-) · ") do
    if directionWords[part:match("^(%a+) ")] then return part end
  end
end

local function showImportPrompt(self, widthLimit)
  local frame, empty = self.Compass, self.Compass.empty
  local title, hint = "No route imported", "Right-click here and choose Import route."
  frame.route:Hide()
  empty:Show()
  local width = math.min(widthLimit, 24 + math.max(textWidth(empty.title, title), textWidth(empty.hint, hint)))
  local inner = math.max(1, width - 24)
  local y = 9 + self.PlaceText(empty.title, empty, 12, 9, inner, title) + 3
  local height = y + self.PlaceText(empty.hint, empty, 12, y, inner, hint) + 9
  frame:SetSize(width, height)
end

function QuestRelay:RefreshCompass()
  local frame = self.Compass
  if not frame then return end
  if not QuestRelayDB.settings.compass then
    -- A waypoint placed via the command or by the previously visible compass
    -- survives frame:Hide(). Retire its external marker at the zone transition.
    if self.lastWaypoint and IsInInstance and IsInInstance()
        and (self.lastTurn or self:IsOutdoorNavigationStep(self.lastWaypoint)) then
      self:ClearNavigationWaypoint()
    end
    frame:Hide()
    return
  end
  local step = self:CurrentStep()
  if not step then
    frame.navigationStep, frame.displayedStep = nil, nil
    self:ClearNavigationWaypoint()
    if #self:Steps() > 0 then
      frame:Hide() -- Finished guides have no remaining destination.
      return
    end
  end
  frame:Show()

  refreshCompassFonts(self)
  local scale = frame:GetScale()
  local widthLimit = math.max(1, math.min(self:CompassWidth(), UIParent:GetWidth() / scale - 12))
  if not step then
    showImportPrompt(self, widthLimit)
    return
  end
  frame.empty:Hide()
  frame.route:Show()
  local index = self:StepIndex(step.id)
  local counter = self.CompassCount
  counter:SetWidth(0)
  counter:SetText(string.format("Step %s / %d", tostring(index or "?"), #self:Steps()))
  counter:SetWidth(math.ceil(counter:GetStringWidth()) + 3)

  local focused, other, quests, objectiveTitle = self:CompassObjectives(step)
  local multiple = #quests > 1
  local destination = self:NavigationStep(step)
  local boarding = destination.kind == "fly" or destination.kind == "transport"
  local context = destination.zoneName or ""
  if boarding and context ~= "" then context = "Board in " .. context end
  if #quests == 1 and quests[1].name then
    context = quests[1].name .. (context ~= "" and " · " .. context or "")
  end
  local prev, nextButton = self.CompassPrev, self.CompassNext
  for _, button in ipairs({prev, nextButton}) do
    button:SetSize(math.max(41, math.ceil(button.label:GetStringWidth()) + 12),
      math.max(22, math.ceil(button.label:GetStringHeight()) + 6))
  end
  local controlsWidth = 10 + nextButton:GetWidth() + 3 + prev:GetWidth() + 10 + counter:GetWidth()
  local controlsBottom = 5 + math.max(prev:GetHeight(), nextButton:GetHeight())
  local contextWidth = textWidth(self.CompassContext, context)

  local title = objectiveTitle or self:DisplayStepTitle(step, "Next step")
  local headlineCount
  local killTitle, killCount = self:GrindKillHeadline(step)
  if killTitle then
    title, headlineCount = killTitle, killCount
  elseif objectiveTitle then
    headlineCount = self:ObjectiveCountText(focused[1].objective)
  elseif #focused == 1 and focused[1].namedInTitle and not multiple and #(step.objectives or {}) <= 1
      and not title:find(" · ", 1, true) and not title:find(" and ", 1, true) then
    headlineCount = self:ObjectiveCountText(focused[1].objective)
    if headlineCount then title = title:gsub("%s*×%s*%d+%s*$", "") end
  end
  local detail = self:FarmStandingText(step)
  local needed, actual = self:CombatLevelWait(step)
  local status, action, hint = self:QuestAttemptNotice(step, quests)
  if status then
    title, headlineCount, detail = action, nil, hint
    frame.navigationStep = nil
    self:ClearNavigationWaypoint()
    self.CompassArrow:Hide()
    self.CompassDistance:SetText(status)
    self.CompassDirection:SetText("")
  elseif needed then
    frame.navigationStep = nil
    self:ClearNavigationWaypoint()
    self.CompassArrow:Hide()
    self.CompassDistance:SetText("Level " .. needed .. " needed")
    self.CompassDirection:SetText("You are level " .. actual)
  else
    frame.navigationStep = step
    updateBearing(self, step)
    if step.professionProgress then
      detail = self:ProfessionProgressText(step)
    elseif step.shoppingItem then
      detail = self:ShoppingProgressText(step)
    elseif #focused == 0 and not detail then
      detail = compassHint(destination)
    end
  end

  local logNotice = self:PickupLogNotice(step)
  if logNotice then detail = detail and (detail .. "  ·  " .. logNotice) or logNotice end

  local scroll = self.CompassScroll
  local offset = frame.displayedStep == step and scroll:GetVerticalScroll() or 0
  frame.displayedStep = step
  local maxBody = math.min(172, math.floor(UIParent:GetHeight() / scale * 0.28))
  measureRow(self.CompassHeadline, title, headlineCount)
  local detailWidth = textWidth(self.CompassSub, detail)
  local used, columns = prepareCompassRows(self, focused, other, multiple, headlineCount)
  local farmList = step.kind == "reputation" and step.killTargets and (columns or used >= 4)
  local bodyLeft = farmList and math.min(BODY_LEFT, 104 + math.max(0, self.CompassMainFontSize - 13) * 4) or BODY_LEFT
  if frame.bodyLeft ~= bodyLeft then
    frame.bodyLeft = bodyLeft
    frame.divider:ClearAllPoints()
    frame.divider:SetPoint("TOPLEFT", frame, "TOPLEFT", bodyLeft - 12, -10)
    frame.divider:SetPoint("BOTTOMLEFT", frame, "BOTTOMLEFT", bodyLeft - 12, 10)
  end
  local measuredWidth = math.max(1, widthLimit - bodyLeft - 12)
  local natural, widest = layoutCompassBody(self, measuredWidth, detail, detailWidth, used, farmList, columns)
  local headerWidth = bodyLeft + contextWidth + 8 + controlsWidth
  local contentWidth = bodyLeft + widest + 12 + (natural > maxBody and 24 or 0)
  local width = math.min(widthLimit, math.max(headerWidth, contentWidth))
  frame:SetWidth(width)
  local bodyWidth = math.max(1, width - bodyLeft - 12)

  local controlsLeft = width - controlsWidth
  frame.bearingInset = controlsLeft < bodyLeft - 12 and controlsBottom or 0
  local contextRoom = controlsLeft - bodyLeft - 8
  local contextY = 8
  if contextRoom < math.min(110, contextWidth) then
    contextY, contextRoom = controlsBottom + 4, bodyWidth
  end
  local contextHeight = self.PlaceText(self.CompassContext, frame, bodyLeft, contextY, contextRoom, context)
  local top = math.max(controlsBottom + 3, contextY + contextHeight + 6)
  maxBody = math.max(1, math.min(maxBody, math.floor(UIParent:GetHeight() / scale) - top - 22))
  local overflow = natural > maxBody
  if overflow then
    bodyWidth = math.max(1, bodyWidth - 24)
  end
  if bodyWidth ~= measuredWidth then
    natural = layoutCompassBody(self, bodyWidth, detail, detailWidth, used, farmList, columns)
  end
  self.CompassBody:SetWidth(bodyWidth)
  local visible = math.min(natural, maxBody)
  scroll:ClearAllPoints()
  scroll:SetPoint("TOPLEFT", frame, "TOPLEFT", bodyLeft, -top)
  scroll:SetSize(bodyWidth, visible)
  if scroll.UpdateScrollChildRect then scroll:UpdateScrollChildRect() end
  scroll:SetVerticalScroll(math.min(offset, natural - visible))
  scroll:EnableMouseWheel(overflow)
  local bar = scroll.ScrollBar or _G.QuestRelayCompassScrollScrollBar
  if bar then bar:SetShown(overflow) end
  frame.bodyTop, frame.visibleBody = top, visible
  placeBearing(self)
end

function QuestRelay:ClearNavigationWaypoint()
  if self.tomtomUID and TomTom and TomTom.RemoveWaypoint then
    pcall(TomTom.RemoveWaypoint, TomTom, self.tomtomUID)
  end
  local own = self.nativeWaypoint
  if own and C_Map and C_Map.GetUserWaypoint and C_Map.ClearUserWaypoint then
    pcall(function()
      local current = C_Map.GetUserWaypoint()
      if not current or current.uiMapID ~= own.map or not current.position then return end
      local x, y = current.position:GetXY()
      if math.abs(x - own.x) < 0.00001 and math.abs(y - own.y) < 0.00001 then C_Map.ClearUserWaypoint() end
    end)
  end
  self.nativeWaypoint, self.tomtomUID = nil, nil
  self.lastWaypoint, self.lastTurn, self.waypointPlaced = nil, nil, false
  self.waypointPlayerMap, self.waypointMap, self.waypointRetryAt = nil, nil, nil
end

local function turnOnPlayerMap(point, map)
  if not (C_Map and C_Map.GetWorldPosFromMapPos
      and C_Map.GetMapPosFromWorldPos and CreateVector2D) then return end
  if not map or map == point.mapID then return end
  local instance, world = C_Map.GetWorldPosFromMapPos(point.mapID, CreateVector2D(point.x, point.y))
  if not instance or not world then return end
  local mapped, pos = C_Map.GetMapPosFromWorldPos(instance, world, map)
  if mapped == map and pos then
    local x, y = pos:GetXY()
    if x >= 0 and x <= 1 and y >= 0 and y <= 1 then return map, x, y end
  end
end

function QuestRelay:SetWaypoint(step, point, status, resolved, restore)
  if step and step.kind == "dungeon" and self:InsidePlannedDungeon(step) then
    self:ClearNavigationWaypoint()
    return false
  end
  if not resolved and self.WalkingTarget then
    local target, _, _, suppressed = self:WalkingTarget(step)
    point, status = target, suppressed
  end
  if status or not step then
    self:ClearNavigationWaypoint()
    return false
  end
  local destination = self:NavigationStep(step)
  -- A player can replace the game pin without changing the guide step or turn.
  local same = not restore and self.lastWaypoint == destination and self.lastTurn == point
  local playerMap = point and C_Map and C_Map.GetBestMapForUnit and C_Map.GetBestMapForUnit("player")
  if same and self.waypointPlayerMap == playerMap then
    if self.waypointPlaced then return true end
    if resolved and self.waypointRetryAt and GetTime() < self.waypointRetryAt then return false end
  end
  local map, x, y
  if point then
    map, x, y = point.mapID, point.x, point.y
    local ok, zone, zx, zy = pcall(turnOnPlayerMap, point, playerMap)
    if ok and zone then map, x, y = zone, zx, zy end
  else
    x, y = stepCoordinates(destination)
    if x then map = self:MapForZone(destination.zoneName, destination.zone) end
  end
  -- Crossing between two zones outside the turn can leave it on the same
  -- continent map. Keep the existing pin until its actual map changes.
  if same and self.waypointPlaced and self.waypointMap == map then
    self.waypointPlayerMap = playerMap
    return true
  end
  local trackNative = restore or self.nativeWaypoint ~= nil
  self:ClearNavigationWaypoint()
  if not map then return false end
  self.lastWaypoint, self.lastTurn = destination, point
  self.waypointPlayerMap, self.waypointMap = playerMap, map
  if TomTom and TomTom.AddWaypoint then
    local opts = { title = self:DisplayStepTitle(step, "Quest Relay"), crazy = restore or nil }
    local ok, uid = pcall(TomTom.AddWaypoint, TomTom, map, x, y, opts)
    if ok and uid then
      self.tomtomUID = uid
      self.waypointPlaced = true
      if not trackNative then return true end
    end
  end
  if C_Map and C_Map.SetUserWaypoint and UiMapPoint and UiMapPoint.CreateFromCoordinates then
    local ok, result = pcall(function()
      return C_Map.SetUserWaypoint(UiMapPoint.CreateFromCoordinates(map, x, y))
    end)
    if ok and result ~= false then
      self.waypointPlaced = true
      self.nativeWaypoint = {map = map, x = x, y = y}
      if C_SuperTrack and C_SuperTrack.SetSuperTrackedUserWaypoint then
        pcall(C_SuperTrack.SetSuperTrackedUserWaypoint, true)
      end
    end
  end
  if not self.waypointPlaced and GetTime then self.waypointRetryAt = GetTime() + 2 end
  return self.waypointPlaced
end

function QuestRelay:RestoreStepWaypoint()
  local step = self:CurrentStep()
  if not step then
    self:Print("No current step.")
    return false
  end
  local _, _, quests = self:CompassObjectives(step)
  if not self:CombatLevelWait(step) and not self:QuestAttemptNotice(step, quests)
      and self:SetWaypoint(step, nil, nil, false, true) then
    self:Print("Waypoint set: " .. self:DisplayStepTitle(step, "current step"))
    return true
  end
  self:Print("Waypoint unavailable for this step.")
  return false
end

local MAP_PIN_LIMIT = 6
local MAP_PIN_LEVEL = 10000

local function mapCanvas()
  if not WorldMapFrame then return nil end
  if type(WorldMapFrame.GetCanvas) == "function" then
    local ok, canvas = pcall(WorldMapFrame.GetCanvas, WorldMapFrame)
    if ok and canvas then return canvas end
  end
  if WorldMapFrame.ScrollContainer then
    return WorldMapFrame.ScrollContainer.Child or WorldMapFrame.ScrollContainer
  end
  return nil
end

local function mapShownID()
  if not WorldMapFrame or type(WorldMapFrame.GetMapID) ~= "function" then return nil end
  local ok, id = pcall(WorldMapFrame.GetMapID, WorldMapFrame)
  if ok then return id end
  return nil
end

-- Where a step sits (0-1) on the map currently open, or nil when it is not on it.
function QuestRelay:StepPositionOnMap(step, mapID)
  step = self:NavigationStep(step)
  local x, y = stepCoordinates(step)
  if not x then return nil end
  local stepMap = self:MapForZone(step.zoneName, step.zone)
  if not stepMap or not mapID then return nil end
  if stepMap == mapID then return x, y end
  if not (C_Map and C_Map.GetWorldPosFromMapPos and C_Map.GetMapPosFromWorldPos and CreateVector2D) then
    return nil
  end
  local ok, continent, world = pcall(C_Map.GetWorldPosFromMapPos, stepMap, CreateVector2D(x, y))
  if not ok or not continent or not world then return nil end
  local ok2, mapped, pos = pcall(C_Map.GetMapPosFromWorldPos, continent, world, mapID)
  if not ok2 or mapped ~= mapID or not pos then return nil end
  local mx, my
  if pos.GetXY then mx, my = pos:GetXY() else mx, my = pos.x, pos.y end
  if not mx or not my or mx < 0 or mx > 1 or my < 0 or my > 1 then return nil end
  return mx, my
end

function QuestRelay:CreateMapPin()
  local pin = CreateFrame("Button", nil, WorldMapFrame)
  pin:SetSize(20, 20)
  local discTexture = "Interface\\AddOns\\QuestRelay_Guide\\Media\\Disc"
  pin.ring = pin:CreateTexture(nil, "BACKGROUND")
  pin.ring:SetTexture(discTexture)
  pin.ring:SetSize(28, 28)
  pin.ring:SetPoint("CENTER")
  pin.ring:Hide()
  pin.disc = pin:CreateTexture(nil, "ARTWORK")
  pin.disc:SetAllPoints()
  pin.disc:SetTexture(discTexture)
  pin.text = pin:CreateFontString(nil, "OVERLAY", "GameFontNormalSmall")
  pin.text:SetPoint("CENTER", 0, 0)
  pin:SetScript("OnEnter", function(self)
    if not self.step then return end
    GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
    GameTooltip:AddLine(QuestRelay:DisplayStepTitle(self.step, "Step"), 1, 0.82, 0.3)
    local detail = QuestRelay:DisplayStepDetail(self.step, QuestRelay:StepXpAllowance(self.step))
    if detail ~= "" then
      GameTooltip:AddLine(detail, 0.8, 0.85, 0.95, true)
    end
    local zone = QuestRelay:NavigationStep(self.step).zoneName
    if zone then GameTooltip:AddLine(zone, 0.55, 0.62, 0.74) end
    GameTooltip:Show()
  end)
  pin:SetScript("OnLeave", function() GameTooltip:Hide() end)
  return pin
end

function QuestRelay:HideMapPins()
  for _, pin in ipairs(self.Pins or {}) do pin:Hide() end
end

function QuestRelay:CreateMapPins()
  if self.MapPinsHooked or not WorldMapFrame then return end
  self.MapPinsHooked = true
  WorldMapFrame:HookScript("OnShow", function() QuestRelay:RefreshMapPins() end)
  WorldMapFrame:HookScript("OnHide", function()
    QuestRelay:HideMapPins()
    QuestRelay:HideWorldWalk()
  end)
  local ticker = CreateFrame("Frame")
  ticker.elapsed = 0
  ticker:SetScript("OnUpdate", function(self, elapsed)
    if not WorldMapFrame:IsShown() then return end
    self.elapsed = self.elapsed + elapsed
    if self.elapsed < 0.25 then return end
    self.elapsed = 0
    QuestRelay:RefreshMapPins()
  end)
  self.MapPinTicker = ticker
end

function QuestRelay:RefreshMapPins()
  if not self.Pins then self.Pins = {} end
  local pinsOn = QuestRelayDB.settings.mapPins
  local routeOn = QuestRelayDB.settings.mapRoute
  local farmsOn = QuestRelayDB.settings.worldFarmAreas
  if (not pinsOn and not routeOn and not farmsOn) or not WorldMapFrame or not WorldMapFrame:IsShown() then
    self:HideMapPins()
    self:HideWorldWalk()
    return
  end
  self:CreateMapPins()
  local canvas = mapCanvas()
  local mapID = mapShownID()
  if not canvas or not mapID then
    self:HideMapPins()
    self:HideWorldWalk()
    return
  end
  local scale = canvas:GetEffectiveScale() / UIParent:GetEffectiveScale()
  if not scale or scale <= 0 then scale = 1 end
  local width, height = canvas:GetWidth(), canvas:GetHeight()
  if not width or not height or width <= 0 or height <= 0 then
    self:HideMapPins()
    self:HideWorldWalk()
    return
  end

  if not pinsOn then
    self:HideMapPins()
  else
    local pinScale = 1 / scale
    local current = self:CurrentStep()
    local steps = self:Steps()
    local start = current and (self:StepIndex(current.id) or 1) or 1
    local drawn, seen = 0, 0
    for index = start, #steps do
      local step = steps[index]
      if step == current or not self:IsDone(step.id) then
        seen = seen + 1
        local x, y = self:StepPositionOnMap(step, mapID)
        if x then
          drawn = drawn + 1
          local pin = self.Pins[drawn]
          if not pin then
            pin = self:CreateMapPin()
            self.Pins[drawn] = pin
          end
          if pin:GetParent() ~= canvas then pin:SetParent(canvas) end
          pin.step = step
          pin:SetScale(pinScale)
          pin:ClearAllPoints()
          -- SetPoint uses the pin's own units. Keep its center on the zoomed terrain.
          pin:SetPoint("CENTER", canvas, "TOPLEFT", width * x / pinScale, -height * y / pinScale)
          pin.text:SetText(tostring(seen))
          if step == current then
            pin:SetFrameLevel(MAP_PIN_LEVEL + 1)
            pin.ring:Show()
            pin.disc:SetVertexColor(1, 0.82, 0.35)
            pin.text:SetTextColor(1, 0.95, 0.8)
          else
            pin:SetFrameLevel(MAP_PIN_LEVEL)
            pin.ring:Hide()
            pin.disc:SetVertexColor(0.55, 0.72, 1)
            pin.text:SetTextColor(0.8, 0.88, 1)
          end
          pin:Show()
        end
        if seen >= MAP_PIN_LIMIT then break end
      end
    end
    for index = drawn + 1, #self.Pins do self.Pins[index]:Hide() end
  end

  if routeOn or farmsOn then self:RefreshWorldWalk(canvas, mapID, width, height, scale)
  else self:HideWorldWalk() end
end


function QuestRelay:ToggleCompass()
  QuestRelayDB.settings.compass = not QuestRelayDB.settings.compass
  if self.Compass then
    if QuestRelayDB.settings.compass then self.Compass:Show() else self.Compass:Hide() end
  end
  self:RefreshCompass()
end
