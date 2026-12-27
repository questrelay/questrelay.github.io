-- Quest Relay guide addon: the in-game window and minimap button.

local FRAME_WIDTH = 430
local CARD_PADDING = 10

local function applyBackdrop(frame, alpha)
  if BackdropTemplateMixin then
    Mixin(frame, BackdropTemplateMixin)
  end
  if frame.SetBackdrop then
    frame:SetBackdrop({
      bgFile = "Interface\\ChatFrame\\ChatFrameBackground",
      edgeFile = "Interface\\Tooltips\\UI-Tooltip-Border",
      tile = true,
      tileSize = 16,
      edgeSize = 12,
      insets = { left = 3, right = 3, top = 3, bottom = 3 },
    })
    frame:SetBackdropColor(0.025, 0.04, 0.075, alpha or 0.94)
    frame:SetBackdropBorderColor(0.55, 0.42, 0.18, 0.9)
  end
end

local buttonStyles = {
  primary = { border = { 0.96, 0.80, 0.49 }, fill = { 0.85, 0.68, 0.39 }, text = { 0.10, 0.08, 0.05 } },
  secondary = { border = { 0.27, 0.32, 0.40 }, fill = { 0.10, 0.13, 0.18 }, text = { 0.90, 0.92, 0.96 } },
  quiet = { border = { 0.19, 0.23, 0.29 }, fill = { 0.06, 0.08, 0.11 }, text = { 0.77, 0.81, 0.87 } },
}

local function makeButton(parent, text, width, onClick, variant, tooltip)
  local button = CreateFrame("Button", nil, parent)
  button:SetSize(width, 22)
  local style = buttonStyles[variant or "secondary"]
  local border = button:CreateTexture(nil, "BACKGROUND", nil, -2)
  border:SetAllPoints()
  border:SetTexture("Interface\\Buttons\\WHITE8X8")
  border:SetVertexColor(unpack(style.border))
  local fill = button:CreateTexture(nil, "BACKGROUND", nil, -1)
  fill:SetPoint("TOPLEFT", 1, -1)
  fill:SetPoint("BOTTOMRIGHT", -1, 1)
  fill:SetTexture("Interface\\Buttons\\WHITE8X8")
  fill:SetVertexColor(unpack(style.fill))

  local hover = button:CreateTexture(nil, "HIGHLIGHT")
  hover:SetAllPoints(fill)
  hover:SetTexture("Interface\\Buttons\\WHITE8X8")
  hover:SetVertexColor(1, 1, 1, 0.12)
  local pressed = button:CreateTexture(nil, "ARTWORK")
  pressed:SetAllPoints(fill)
  pressed:SetTexture("Interface\\Buttons\\WHITE8X8")
  pressed:SetVertexColor(0, 0, 0, 0.18)
  button:SetPushedTexture(pressed)

  local label = button:CreateFontString(nil, "OVERLAY", "GameFontHighlightSmall")
  button:SetFontString(label)
  label:SetPoint("CENTER")
  label:SetTextColor(unpack(style.text))
  if variant == "primary" then label:SetShadowOffset(0, 0) end
  button:SetText(text)
  button:SetScript("OnClick", onClick)
  button:SetScript("OnEnable", function(self) self:SetAlpha(1) end)
  button:SetScript("OnDisable", function(self) self:SetAlpha(0.45) end)
  if tooltip then
    button:SetScript("OnEnter", function(self)
      GameTooltip:SetOwner(self, "ANCHOR_TOP")
      GameTooltip:AddLine(tooltip, 0.92, 0.90, 0.83, true)
      GameTooltip:Show()
    end)
    button:SetScript("OnLeave", function() GameTooltip:Hide() end)
  end
  return button
end

local function trackerText(parent, template, size, r, g, b)
  local text = parent:CreateFontString(nil, "OVERLAY", template)
  if size then text:SetFont("Fonts\\FRIZQT__.TTF", size, "") end
  text:SetJustifyH("LEFT")
  text:SetJustifyV("TOP")
  text:SetWordWrap(true)
  if text.SetNonSpaceWrap then text:SetNonSpaceWrap(true) end
  text:SetTextColor(r, g, b)
  return text
end

local function trackerCount(parent)
  local count = trackerText(parent, "GameFontNormalSmall", nil, 0.93, 0.78, 0.44)
  count:SetJustifyH("RIGHT")
  return count
end

local function comma(value)
  local text = tostring(math.floor(tonumber(value) or 0))
  local grouped = text:reverse():gsub("(%d%d%d)", "%1,")
  return (grouped:reverse():gsub("^,", ""))
end

local standingStarts = { -42000, -6000, -3000, 0, 3000, 9000, 21000, 42000 }
local standingNames = { "Hated", "Hostile", "Unfriendly", "Neutral", "Friendly", "Honored", "Revered", "Exalted" }

local function standingParts(points)
  for rank = #standingStarts, 1, -1 do
    if points >= standingStarts[rank] or rank == 1 then
      return _G["FACTION_STANDING_LABEL" .. rank] or standingNames[rank], points - standingStarts[rank]
    end
  end
end

function QuestRelay:FarmStandingText(step)
  if not step.reputationTarget then return nil end
  local current, target, faction = self:ReputationFarmProgress(step)
  if target == nil then return nil end
  local targetRank, targetPoints = standingParts(target)
  local destination = targetPoints == 0 and targetRank or targetRank .. " " .. comma(targetPoints)
  local prefix = (faction or "Reputation") .. " · "
  if current == nil then return prefix .. "Goal " .. destination end
  local rank, points = standingParts(current)
  local remaining = math.max(0, target - current)
  local live = prefix .. comma(remaining) .. " rep left · " .. rank .. " " .. comma(points)
  if current >= target then return live .. " · Goal met (" .. destination .. ")" end
  if rank == targetRank then destination = comma(targetPoints) end
  return live .. " to " .. destination
end

local function moneyText(copper)
  copper = math.floor(tonumber(copper) or 0)
  if copper <= 0 then return "0c" end
  local gold = math.floor(copper / 10000)
  local silver = math.floor((copper % 10000) / 100)
  local rest = copper % 100
  local parts = {}
  if gold > 0 then parts[#parts + 1] = gold .. "g" end
  if silver > 0 then parts[#parts + 1] = silver .. "s" end
  if rest > 0 or #parts == 0 then parts[#parts + 1] = rest .. "c" end
  return table.concat(parts, " ")
end

function QuestRelay:CreateUI()
  if self.Frame then return end
  local frame = CreateFrame("Frame", "QuestRelayFrame", UIParent)
  self.Frame = frame
  frame:SetSize(FRAME_WIDTH, 190)
  frame:SetFrameStrata("MEDIUM")
  frame:SetClampedToScreen(true)
  frame:SetMovable(true)
  frame:EnableMouse(true)
  frame:RegisterForDrag("LeftButton")
  applyBackdrop(frame, 0.95)
  self:RestorePosition(frame, "point")
  frame:SetScale(QuestRelayDB.settings.scale or 1)

  frame:SetScript("OnDragStart", function(self)
    if not QuestRelayDB.settings.locked then self:StartMoving() end
  end)
  frame:SetScript("OnDragStop", function(self)
    self:StopMovingOrSizing()
    QuestRelay:RememberPosition(self, "point")
  end)

  -- Header band and its gold rule.
  local header = frame:CreateTexture(nil, "BACKGROUND")
  header:SetPoint("TOPLEFT", 4, -4)
  header:SetPoint("TOPRIGHT", -4, -4)
  header:SetTexture("Interface\\ChatFrame\\ChatFrameBackground")
  header:SetVertexColor(0.075, 0.085, 0.11, 0.95)

  self.HeaderBand = header
  local rule = frame:CreateTexture(nil, "ARTWORK")
  rule:SetHeight(1)
  rule:SetTexture("Interface\\Buttons\\WHITE8X8")
  rule:SetVertexColor(0.71, 0.56, 0.25, 0.55)

  self.HeaderRule = rule
  local title = frame:CreateFontString(nil, "OVERLAY")
  if title.SetFont then pcall(title.SetFont, title, "Fonts\\FRIZQT__.TTF", 15, "") end
  title:SetJustifyH("LEFT")
  title:SetWordWrap(false)
  title:SetTextColor(0.93, 0.78, 0.44)
  self.TitleText = title

  local zone = frame:CreateFontString(nil, "OVERLAY", "GameFontNormalSmall")
  zone:SetJustifyH("LEFT")
  zone:SetWordWrap(false)
  zone:SetTextColor(0.62, 0.68, 0.8)
  self.ZoneText = zone

  local counter = frame:CreateFontString(nil, "OVERLAY", "GameFontNormalSmall")
  counter:SetJustifyH("RIGHT")
  counter:SetWordWrap(false)
  counter:SetTextColor(0.7, 0.76, 0.86)
  self.CounterText = counter
  self.ProgressText = counter

  local bar = CreateFrame("StatusBar", nil, frame)
  bar:SetHeight(4)
  bar:SetStatusBarTexture("Interface\\TargetingFrame\\UI-StatusBar")
  bar:SetStatusBarColor(0.89, 0.73, 0.39)
  bar:SetMinMaxValues(0, 1)
  bar:SetValue(0)
  local barBg = bar:CreateTexture(nil, "BACKGROUND")
  barBg:SetAllPoints()
  barBg:SetTexture("Interface\\Buttons\\WHITE8X8")
  barBg:SetVertexColor(0.12, 0.15, 0.20, 1)
  self.ProgressBar = bar

  -- The card grows to its measured content. Only its body scrolls when the
  -- available screen height is reached; guide controls stay outside the scroll.
  local card = CreateFrame("Frame", nil, frame)
  applyBackdrop(card, 0.6)
  card:SetBackdropColor(0.04, 0.06, 0.10, 0.78)
  card:SetBackdropBorderColor(0.45, 0.35, 0.16, 0.7)
  self.Card = card
  local scroll = CreateFrame("ScrollFrame", "QuestRelayTrackerScroll", card, "UIPanelScrollFrameTemplate")
  scroll:SetPoint("TOPLEFT", card, "TOPLEFT", CARD_PADDING, -CARD_PADDING)
  local body = CreateFrame("Frame", nil, scroll)
  scroll:SetScrollChild(body)
  self.TrackerScroll = scroll
  self.TrackerBody = body
  local scrollbar = scroll.ScrollBar or _G.QuestRelayTrackerScrollScrollBar
  if scrollbar then
    scrollbar:ClearAllPoints()
    scrollbar:SetPoint("TOPRIGHT", card, "TOPRIGHT", -5, -21)
    scrollbar:SetPoint("BOTTOMRIGHT", card, "BOTTOMRIGHT", -5, 21)
  end
  scroll:EnableMouseWheel(true)
  scroll:SetScript("OnMouseWheel", function(view, delta)
    local value = view:GetVerticalScroll() - delta * 32
    view:SetVerticalScroll(math.max(0, math.min(view:GetVerticalScrollRange(), value)))
  end)

  self.StepKind = trackerText(body, "GameFontNormalSmall", nil, 0.89, 0.73, 0.39)
  self.StepTitle = trackerText(body, "GameFontNormal", 15, 0.95, 0.92, 0.85)
  self.FarmStanding = trackerText(body, "GameFontNormalSmall", nil, 0.91, 0.80, 0.57)
  self.FarmHeadings = {
    label = trackerText(body, "GameFontNormalSmall", nil, 0.89, 0.73, 0.39),
    killed = trackerCount(body),
    count = trackerCount(body),
  }
  self.FocusCount = trackerText(body, "GameFontNormal", 15, 0.93, 0.78, 0.44)
  self.FocusCount:SetJustifyH("RIGHT")
  self.StepDetail = trackerText(body, "GameFontNormalSmall", nil, 0.75, 0.8, 0.9)
  self.QuestLabel = trackerText(body, "GameFontNormalSmall", nil, 0.85, 0.77, 0.60)
  self.RewardText = trackerText(body, "GameFontNormalSmall", nil, 0.5, 0.85, 0.55)

  local objectiveBar = CreateFrame("StatusBar", nil, body)
  objectiveBar:SetStatusBarTexture("Interface\\TargetingFrame\\UI-StatusBar")
  objectiveBar:SetStatusBarColor(0.89, 0.73, 0.39)
  local background = objectiveBar:CreateTexture(nil, "BACKGROUND")
  background:SetAllPoints()
  background:SetTexture("Interface\\Buttons\\WHITE8X8")
  background:SetVertexColor(0.19, 0.20, 0.23)
  self.ObjectiveBar = objectiveBar

  self.DetailsButton = makeButton(body, "Details", 80, function()
    QuestRelay.TrackerExpanded = not QuestRelay.TrackerExpanded
    QuestRelay.TrackerScroll:SetVerticalScroll(0)
    QuestRelay:RefreshUI()
  end, "quiet")
  self.ExtraHeading = trackerText(body, "GameFontNormalSmall", nil, 0.89, 0.73, 0.39)
  self.NextLabel = trackerText(body, "GameFontNormalSmall", nil, 0.89, 0.73, 0.39)
  self.TrackerRows = {}
  self.NextLines = {}
  for i = 1, 5 do
    local row = CreateFrame("Button", nil, body)
    row.text = trackerText(row, "GameFontNormalSmall", nil, 0.75, 0.8, 0.9)
    row.text:SetPoint("TOPLEFT", 0, 0)
    local highlight = row:CreateTexture(nil, "HIGHLIGHT")
    highlight:SetAllPoints()
    highlight:SetTexture("Interface\\QuestFrame\\UI-QuestTitleHighlight")
    highlight:SetBlendMode("ADD")
    row:SetScript("OnClick", function(button)
      if button.stepId then QuestRelay:SetCurrent(button.stepId) end
    end)
    self.NextLines[i] = row
  end

  local function toolButton(text, action, tooltip)
    return makeButton(frame, text, 72, function()
      if self.TrackerToolsOpen then
        self.TrackerToolsOpen = false
        self:RefreshUI()
      end
      action()
    end, nil, tooltip)
  end
  self.Buttons = {
    prev = makeButton(frame, "Previous", 72, function() self:Prev() end, nil, "Previous step"),
    next = makeButton(frame, "Next", 54, function() self:Next() end, nil, "Next step"),
    done = makeButton(frame, "Mark done", 88, function() self:MarkDone() end, "primary", "Mark this step done"),
    tools = makeButton(frame, "Tools", 72, function()
      self.TrackerToolsOpen = not self.TrackerToolsOpen
      self:RefreshUI()
    end, "quiet", "Show or hide guide tools"),
    rejoin = toolButton("Rejoin", function() self:RejoinRoute() end, "Rejoin the route"),
    dungeons = toolButton("Dungeons", function()
      local step = self:CurrentStep()
      local name = step and step.kind == "dungeon" and step.title
      self:ShowDungeonChecklist(name and name:gsub("^Run ", "") or nil)
    end, "Open the dungeon checklist"),
    profile = toolButton("Profile", function() self:ShowProfileWindow() end, "Export your character profile"),
    import = toolButton("Import", function() self:ShowImport() end, "Import a guide"),
    settings = toolButton("Settings", function() self:ShowSettings() end, "Open settings"),
    minimal = makeButton(frame, "Compact", 65, function() self:SetMinimal(not QuestRelayDB.settings.minimal) end,
      "quiet", "Switch between full and compact tracker"),
    close = makeButton(frame, "X", 22, function() self:HideUI() end, "quiet", "Close tracker"),
  }
  local toolsRule = frame:CreateTexture(nil, "ARTWORK")
  toolsRule:SetHeight(1)
  toolsRule:SetTexture("Interface\\Buttons\\WHITE8X8")
  toolsRule:SetVertexColor(0.30, 0.34, 0.40, 0.8)
  self.ToolsRule = toolsRule

  frame:Hide()
  self:CreateMinimapButton()
  frame:RegisterEvent("DISPLAY_SIZE_CHANGED")
  frame:RegisterEvent("UI_SCALE_CHANGED")
  frame:SetScript("OnEvent", function()
    QuestRelay:RefreshUI()
    QuestRelay:RefreshCompass()
  end)
  self:RefreshUI()
end

function QuestRelay:PositionMinimapButton(angle)
  local button = self.MinimapButton
  if not button then return end
  angle = angle or QuestRelayDB.settings.minimapAngle or 45
  button.angle = angle
  local radius = ((Minimap:GetWidth() or 140) / 2) + 5
  local radians = math.rad(angle)
  button:ClearAllPoints()
  button:SetPoint("CENTER", Minimap, "CENTER", math.cos(radians) * radius, math.sin(radians) * radius)
end

function QuestRelay:ResetMinimapButton()
  QuestRelayDB.settings.minimapAngle = 45
  self:PositionMinimapButton(45)
  self:Print("Minimap button moved to its default position.")
end

-- Built exactly like the standard minimap buttons (the layout LibDBIcon uses, which the
-- other addons here use too): a 31x31 button, the gold tracking ring, a dark disc behind
-- it and a small cropped icon on top.
function QuestRelay:CreateMinimapButton()
  if self.MinimapButton then return end
  local button = CreateFrame("Button", "QuestRelayMinimapButton", Minimap)
  button:SetSize(31, 31)
  button:SetFrameStrata("MEDIUM")
  button:SetFrameLevel(8)
  if button.SetFixedFrameStrata then button:SetFixedFrameStrata(true) end
  if button.SetFixedFrameLevel then button:SetFixedFrameLevel(true) end
  button:RegisterForClicks("LeftButtonUp", "RightButtonUp")
  button:RegisterForDrag("LeftButton")
  button:SetHighlightTexture("Interface\\Minimap\\UI-Minimap-ZoomButton-Highlight")

  local border = button:CreateTexture(nil, "OVERLAY")
  border:SetTexture("Interface\\Minimap\\MiniMap-TrackingBorder")
  border:SetSize(53, 53)
  border:SetPoint("TOPLEFT")

  local background = button:CreateTexture(nil, "BACKGROUND")
  background:SetTexture("Interface\\Minimap\\UI-Minimap-Background")
  background:SetSize(20, 20)
  background:SetPoint("TOPLEFT", 7, -5)

  local icon = button:CreateTexture(nil, "ARTWORK")
  icon:SetTexture("Interface\\Icons\\INV_Misc_Map_01")
  icon:SetSize(17, 17)
  icon:SetPoint("TOPLEFT", 7, -6)
  icon:SetTexCoord(0.05, 0.95, 0.05, 0.95)

  button:SetScript("OnDragStart", function(self)
    self.dragging = true
    self.dragStarted = GetTime()
    self:SetScript("OnUpdate", function()
      local centerX, centerY = Minimap:GetCenter()
      if not centerX then return end
      local scale = 1
      if Minimap.GetEffectiveScale then scale = Minimap:GetEffectiveScale() end
      local cursorX, cursorY = GetCursorPosition()
      cursorX, cursorY = cursorX / scale, cursorY / scale
      local angle = math.deg(math.atan2(cursorY - centerY, cursorX - centerX))
      if angle < 0 then angle = angle + 360 end
      QuestRelay:PositionMinimapButton(angle)
    end)
  end)
  button:SetScript("OnDragStop", function(self)
    self.dragging = false
    self:SetScript("OnUpdate", nil)
    QuestRelayDB.settings.minimapAngle = self.angle or 45
    QuestRelay:PositionMinimapButton(self.angle)
  end)
  button:SetScript("OnClick", function(self, mouseButton)
    if mouseButton == "RightButton" then return QuestRelay:ShowSettings() end
    if self.dragStarted and (GetTime() - self.dragStarted) < 0.7 then
      self.dragStarted = nil
      return
    end
    if QuestRelay.Frame and QuestRelay.Frame:IsShown() then QuestRelay:HideUI() else QuestRelay:ShowUI() end
  end)
  button:SetScript("OnEnter", function(self)
    GameTooltip:SetOwner(self, "ANCHOR_LEFT")
    GameTooltip:AddLine("Quest Relay", 0.89, 0.73, 0.39)
    local step = QuestRelay:CurrentStep()
    if step then
      GameTooltip:AddLine(QuestRelay:DisplayStepTitle(step, "Current step"), 1, 1, 1, true)
      GameTooltip:AddLine(QuestRelay:NavigationStep(step).zoneName or "", 0.7, 0.76, 0.86)
    end
    GameTooltip:AddLine("Left-click to toggle the guide", 0.7, 0.76, 0.86)
    GameTooltip:AddLine("Right-click to open settings", 0.7, 0.76, 0.86)
    GameTooltip:AddLine("Drag around the minimap to move", 0.5, 0.6, 0.7)
    GameTooltip:Show()
  end)
  button:SetScript("OnLeave", function() GameTooltip:Hide() end)
  self.MinimapButton = button
  self:PositionMinimapButton()
  self:UpdateMinimapButton()
end

function QuestRelay:UpdateMinimapButton()
  if not self.MinimapButton then self:CreateMinimapButton() end
  local button = self.MinimapButton
  if button then button:SetShown(QuestRelayDB.settings.showMinimap ~= false) end
end

function QuestRelay:SetMinimal(minimal)
  QuestRelayDB.settings.minimal = minimal and true or false
  self:RefreshUI()
end

function QuestRelay:ShowUI()
  if not self.Frame then self:CreateUI() end
  self.Frame:Show()
  self:RefreshUI()
end

function QuestRelay:HideUI()
  self.TrackerToolsOpen = false
  if self.Frame then self.Frame:Hide() end
end

function QuestRelay:ToggleUI()
  if self.Frame and self.Frame:IsShown() then self:HideUI() else self:ShowUI() end
end

-- Measured widths and heights are in frame units. FontStrings need their
-- wrapping width before GetStringHeight can report the number of lines.
local function place(widget, parent, x, y)
  widget:ClearAllPoints()
  widget:SetPoint("TOPLEFT", parent, "TOPLEFT", x, -y)
end

local function putText(font, parent, x, y, width, value)
  if not value or value == "" then
    font:SetText("")
    font:Hide()
    return 0
  end
  place(font, parent, x, y)
  font:SetWidth(math.max(1, width))
  font:SetHeight(0)
  font:SetText(value)
  font:Show()
  local height = math.max(12, math.ceil(font:GetStringHeight()))
  font:SetHeight(height + 1)
  return height + 1
end

local function countWidth(font, value)
  font:SetWidth(0)
  font:SetText(value)
  return math.ceil(font:GetStringWidth()) + 4
end

local function countedRow(body, label, counter, y, width, name, count)
  local right = 0
  if count then
    right = math.min(width / 2, countWidth(counter, count))
  end
  local lh = putText(label, body, 0, y, width - (count and right + 8 or 0), name)
  local rh = putText(counter, body, width - right, y, right, count)
  return math.max(lh, rh)
end

-- Both the tracker and compass measure wrapped text at its final display width.
QuestRelay.PlaceText = putText

function QuestRelay.PlaceFarmColumns(parent, widgets, y, width, killedWidth, leftWidth, label, killed, left)
  local gap = math.min(8, width / 16)
  -- On a narrow display, wrap the headings and keep room for the mob name.
  local numericSpace = width - 2 * gap - math.min(72, width * 0.35)
  local fit = math.min(1, numericSpace / (killedWidth + leftWidth))
  killedWidth, leftWidth = killedWidth * fit, leftWidth * fit
  local leftX = width - leftWidth
  local killedX = leftX - gap - killedWidth
  local labelHeight = putText(widgets.label, parent, 0, y, killedX - gap, label)
  local killedHeight = putText(widgets.killed, parent, killedX, y, killedWidth, killed)
  local leftHeight = putText(widgets.count, parent, leftX, y, leftWidth, left)
  return math.max(labelHeight, killedHeight, leftHeight)
end

-- Query only quests planned for this run. Older clients may only expose log
-- rows, so scan them once per tracker refresh and use titles for missing IDs.
local function plannedQuestsHeld(self, rewards, finished)
  local byId, byName, titlesWithoutId
  local count, allAcquired = 0, true
  for _, reward in ipairs(rewards) do
    local held
    if reward.id and reward.id > 0 and C_QuestLog and C_QuestLog.IsOnQuest then
      held = C_QuestLog.IsOnQuest(reward.id)
    end
    if held == nil then
      if not byId then
        byId, byName, titlesWithoutId = {}, {}, {}
        for i = 1, self:QuestLogCount() do
          local info = self:QuestLogInfo(i)
          if info and not info.isHeader then
            byName[info.title] = true
            if info.questID then byId[info.questID] = true else titlesWithoutId[info.title] = true end
          end
        end
      end
      if reward.id and reward.id > 0 then held = byId[reward.id] or titlesWithoutId[reward.name]
      else held = byName[reward.name] end
    end
    if held then count = count + 1
    elseif not finished[reward.id] then allAcquired = false end
  end
  return count, allAcquired
end

local function trackerData(self, guide, step)
  local data = { focused = {}, others = {}, next = {}, rewards = {} }
  if not guide then
    data.kind, data.title = "GET STARTED", "No guide loaded"
    data.detail = "Paste a guide from the app, or open Tools to export your character profile."
    return data
  end
  if not step then
    data.kind, data.title = "DONE", "Guide complete"
    return data
  end
  data.kind = string.upper(self:NavigationStep(step).kind or "step") .. (step.optional and "  ·  optional" or "")
  local needed, actual = self:CombatLevelWait(step)
  if needed then data.kind = string.format("Level %d needed  ·  You are level %d", needed, actual) end
  local logNotice = self:PickupLogNotice(step)
  if logNotice then data.kind = data.kind .. "  ·  " .. logNotice .. ". Turn in a quest to free a slot." end
  if step.professionProgress then data.kind = data.kind .. "  ·  " .. self:ProfessionProgressText(step) end
  if step.shoppingItem then data.kind = data.kind .. "  ·  " .. self:ShoppingProgressText(step) end
  data.title = self:DisplayStepTitle(step, "Next step")
  data.personalNote = step.personalNote
  data.standing = self:FarmStandingText(step)
  if data.standing and self.FarmRateText then
    local pace, breakdown = self:FarmRateText(step)
    if pace then data.standing = data.standing .. "\n" .. pace end
    if breakdown and breakdown ~= "" then data.farmBreakdown = breakdown end
  end
  data.xpLimit = self:StepXpAllowance(step)
  data.detail = self:DisplayStepDetail(step, data.xpLimit)
  data.next = self:NextSteps(5)
  if self:TracksDungeonQuests(step) then
    data.rewards = step.rewards or {}
    local progress = self:DungeonRunProgress(step)
    data.focused, data.finishedQuests = progress.rows, progress.finished
    data.multipleQuests, data.combined = #progress.quests > 1, not progress.title
    data.title = progress.title or data.title
    local money, questXp = 0, 0
    for _, reward in ipairs(data.rewards) do
      money = money + (reward.money or 0)
      questXp = questXp + (reward.xp or 0)
    end
    -- With insufficient room on the last XP bar, the order of future hand-ins
    -- determines their individual payouts. The live turn-in card can show each.
    data.showDungeonQuestXp = not data.xpLimit or questXp <= math.max(0, data.xpLimit - (step.xp or 0))
    local held, allAcquired = plannedQuestsHeld(self, data.rewards, data.finishedQuests)
    if #data.rewards > 0 then
      data.quest = string.format("%d/%d planned %s in your log", held, #data.rewards, #data.rewards == 1 and "quest" or "quests")
    elseif #progress.quests == 1 then
      data.quest = progress.quests[1].name
    end
    -- The planner also lists these names in detail; the expanded reward rows
    -- supply them individually, with their XP and money.
    if data.detail:match("^%d+ quests?:") then
      local names = {}
      for i, reward in ipairs(data.rewards) do names[i] = reward.name or "" end
      local summary = string.format("%d %s: %s", #names, #names == 1 and "quest" or "quests", table.concat(names, ", "))
      local prefix = summary .. " · "
      if data.detail == summary then data.detail = ""
      elseif data.detail:sub(1, #prefix) == prefix then data.detail = data.detail:sub(#prefix + 1) end
    end
    if allAcquired and data.detail:match("^pick up inside: ") then
      data.detail = data.detail:match("^pick up inside: .- · (.*)$") or ""
    end
    if money > 0 then data.money = moneyText(money) end
  elseif self:DeliveryCount(step) then
    data.focused = self:StepObjectives(step)
  elseif step.kind == "reputation" and step.killTargets then
    data.focused = self:StepObjectives(step)
    data.combined = true
    if step.reputationTarget and data.detail:find(" rep/kill)", 1, true) then
      data.detail = "Suggested mix · " .. data.detail
      data.detailOnExpand = true
    end
  elseif data.standing then
    local killTitle, killCount = self:GrindKillHeadline(step)
    if killTitle then data.title, data.killCount = killTitle, killCount end
  elseif (step.quest and step.quest ~= 0) or (step.questName and step.questName ~= "") or step.objectives then
    local focused, others, quests = self:StepObjectives(step)
    local status, action, hint = self:QuestAttemptNotice(step, quests)
    if status then
      data.kind, data.title, data.detail = status:upper(), action, hint
      return data
    end
    data.focused, data.others = focused, others
    local names = {}
    for _, quest in ipairs(quests) do names[#names + 1] = quest.name end
    data.multipleQuests = #names > 1
    data.combined = data.multipleQuests or (step.objectives and #step.objectives > 1)
      or data.title:find(" · ", 1, true) or data.title:find(" and ", 1, true)
    data.quest = table.concat(names, ", ")
    if data.detail == "Quest: " .. data.quest or data.detail == "For " .. table.concat(names, " and ") then
      data.detail = ""
    end
  end
  local xp = math.min(step.xp or 0, data.xpLimit or math.huge)
  local instruction = self.TrainerText and step.trainerLesson and self:TrainerText(step)
    or self.MerchantShoppingText and step.vendorPurchase and self:MerchantShoppingText(step)
  if instruction then data.detail = instruction .. (data.detail ~= "" and ("\n" .. data.detail) or "") end
  if xp > 0 then data.reward = "+" .. comma(xp) .. " XP" end
  if data.money then data.reward = (data.reward and data.reward .. "  ·  " or "") .. data.money end
  if QuestRelayDB.settings.compass == false then
    local distance = self:DistanceTo(step)
    if distance then data.detail = (data.detail ~= "" and data.detail .. "  ·  " or "") .. self:FormatDistance(distance) end
  end
  return data
end

local function layoutCard(self, data, width)
  local body = self.TrackerBody
  body:SetWidth(width)
  local y = putText(self.StepKind, body, 0, 0, width, data.kind) + 3
  local single = not data.combined and #data.focused == 1 and data.focused[1].objective
  local count = data.killCount or self:ObjectiveCountText(single)
  local title = count and data.title:gsub("%s*×%s*%d+%s*$", "") or data.title
  y = y + countedRow(body, self.StepTitle, self.FocusCount, y, width, title, count) + 3
  local standingHeight = putText(self.FarmStanding, body, 0, y, width, data.standing)
  if standingHeight > 0 then y = y + standingHeight + 3 end

  local bar = self.ObjectiveBar
  if single and single.have ~= nil and single.need and single.need > 0 then
    place(bar, body, 0, y)
    bar:SetSize(width, 3)
    bar:SetMinMaxValues(0, single.need)
    bar:SetValue(math.max(0, math.min(single.need, single.have)))
    bar:Show()
    y = y + 7
  else
    bar:Hide()
  end

  local rows = 0
  local headings = self.FarmHeadings
  local killedWidth, leftWidth = 0, 0
  for _, entry in ipairs(data.focused) do
    local objective = entry.objective
    if objective.farmKillsLeft ~= nil then
      killedWidth = math.max(killedWidth, countWidth(headings.killed, tostring(objective.have)))
      leftWidth = math.max(leftWidth, countWidth(headings.count, tostring(objective.farmKillsLeft)))
    end
  end
  if leftWidth > 0 then
    killedWidth = math.max(killedWidth, countWidth(headings.killed, "Killed"))
    leftWidth = math.max(leftWidth, countWidth(headings.count, "Est. kills left"))
    y = y + QuestRelay.PlaceFarmColumns(body, headings, y, width, killedWidth, leftWidth, "Kill any mix", "Killed", "Est. kills left") + 3
  else
    headings.label:Hide()
    headings.killed:Hide()
    headings.count:Hide()
  end

  local function row(name, value, killed)
    rows = rows + 1
    local widgets = self.TrackerRows[rows]
    if not widgets then
      widgets = {
        label = trackerText(body, "GameFontNormalSmall", nil, 0.80, 0.83, 0.88),
        count = trackerCount(body),
      }
      self.TrackerRows[rows] = widgets
    end
    if leftWidth > 0 then
      if not widgets.killed then widgets.killed = trackerCount(body) end
      y = y + QuestRelay.PlaceFarmColumns(body, widgets, y, width, killedWidth, leftWidth, name, killed, value) + 3
    else
      if widgets.killed then widgets.killed:Hide() end
      y = y + countedRow(body, widgets.label, widgets.count, y, width, name, value) + 3
    end
  end
  local function objectiveRow(entry)
    if entry.duplicateItem then return end
    local objective = entry.objective
    local label = objective.label or objective.text
    if data.multipleQuests and not entry.sharedItem then label = entry.quest.name .. " · " .. label end
    if objective.farmKillsLeft ~= nil then
      row(label, tostring(objective.farmKillsLeft), tostring(objective.have))
    else
      local count = self:ObjectiveCountText(objective)
      if leftWidth > 0 and count then
        -- Some older camps include mobs with a quota but no known reputation rate.
        label, count = label .. " (" .. count .. ")", nil
      end
      row(label, count)
    end
  end
  if not single then
    for _, entry in ipairs(data.focused) do objectiveRow(entry) end
  end

  local hasExtra = data.personalNote or data.farmBreakdown or data.detailOnExpand or #data.others > 0 or #data.rewards > 0 or #data.next > 0
  local button = self.DetailsButton
  local inlineButton = hasExtra and width >= 180
  button:SetWidth(math.min(width, 84))
  local contextWidth = width - (inlineButton and button:GetWidth() + 6 or 0)
  local inlineDetail = not data.reward and (not data.quest or data.quest == "")
  local detail = (not data.detailOnExpand or self.TrackerExpanded) and data.detail
  if self.TrackerExpanded and data.farmBreakdown then
    detail = data.farmBreakdown .. (detail and detail ~= "" and ("\n" .. detail) or "")
  end
  if self.TrackerExpanded and data.personalNote then
    detail = (detail and detail ~= "" and detail .. "\n" or "") .. "My note: " .. data.personalNote:gsub("|", "||")
  end
  local detailHeight = putText(self.StepDetail, body, 0, y, inlineDetail and contextWidth or width, detail)
  if not inlineDetail and detailHeight > 0 then y = y + detailHeight + 3 end
  local questHeight = putText(self.QuestLabel, body, 0, y, contextWidth, data.quest)
  -- Keep rewards on the main card in both modes, including single turn-ins and grind XP.
  local rewardHeight = putText(self.RewardText, body, 0, y + questHeight, contextWidth, data.reward)
  local footerHeight = inlineDetail and detailHeight or questHeight + rewardHeight
  if hasExtra then
    if not inlineButton then
      y = y + footerHeight + (footerHeight > 0 and 4 or 0)
      footerHeight = 0
    end
    place(button, body, width - button:GetWidth(), y)
    button:SetText(self.TrackerExpanded and (width < 80 and "Hide" or "Hide details") or "Details")
    button:Show()
    footerHeight = math.max(footerHeight, button:GetHeight())
  else
    button:Hide()
  end
  y = y + footerHeight

  local expanded = hasExtra and self.TrackerExpanded
  self.ExtraHeading:Hide()
  if expanded and (#data.others > 0 or #data.rewards > 0) then
    y = y + 7
    y = y + putText(self.ExtraHeading, body, 0, y, width, #data.rewards > 0 and "DUNGEON QUESTS" or "OTHER OBJECTIVES") + 4
    for _, entry in ipairs(data.others) do objectiveRow(entry) end
    for _, reward in ipairs(data.rewards) do
      local xp = data.showDungeonQuestXp and (reward.xp or 0) or 0
      local value = xp > 0 and ("+" .. comma(xp) .. " XP") or nil
      if (reward.money or 0) > 0 then value = (value and value .. " · " or "") .. moneyText(reward.money) end
      local name = reward.name
      if data.finishedQuests[reward.id] then name = name .. " (done)" end
      row(name, value)
    end
  end
  for i = rows + 1, #self.TrackerRows do
    self.TrackerRows[i].label:Hide()
    self.TrackerRows[i].count:Hide()
    if self.TrackerRows[i].killed then self.TrackerRows[i].killed:Hide() end
  end

  self.NextLabel:Hide()
  if expanded and #data.next > 0 then
    y = y + 7
    y = y + putText(self.NextLabel, body, 0, y, width, "UP NEXT  ·  click a step to jump") + 4
  end
  for i, buttonRow in ipairs(self.NextLines) do
    local nextStep = expanded and data.next[i]
    if nextStep then
      buttonRow.stepId = nextStep.id
      local lineHeight = putText(buttonRow.text, buttonRow, 0, 0, width, i .. ".  " .. self:DisplayStepTitle(nextStep, "Next step"))
      place(buttonRow, body, 0, y)
      buttonRow:SetSize(width, math.max(16, lineHeight))
      buttonRow:Show()
      y = y + buttonRow:GetHeight() + 2
    else
      buttonRow.stepId = nil
      buttonRow:Hide()
    end
  end
  body:SetHeight(y)
  return y
end

local function layoutHeader(self, width, guide, minimal)
  local frame, buttons = self.Frame, self.Buttons
  local inset, right = 12, width - 10
  local stacked = width < 210 and guide
  local buttonY = stacked and not minimal and 29 or 7
  local closeX = right - buttons.close:GetWidth()
  place(buttons.close, frame, closeX, buttonY)
  local controlsX = closeX
  buttons.minimal:SetShown(guide ~= nil)
  if guide then
    buttons.minimal:SetText(minimal and "Full" or width < 240 and "Min" or "Compact")
    buttons.minimal:SetWidth((minimal or width < 240) and 40 or 65)
    controlsX = closeX - 4 - buttons.minimal:GetWidth()
    place(buttons.minimal, frame, controlsX, buttonY)
  end
  self.TitleText:SetShown(not minimal)
  self.TitleText:SetWidth((stacked and right or controlsX - 6) - inset)
  place(self.TitleText, frame, inset, 9)

  self.ZoneText:SetShown(guide ~= nil)
  self.CounterText:SetShown(guide ~= nil)
  self.ProgressBar:SetShown(guide ~= nil and not minimal)
  local ruleY = 34
  if guide then
    -- Compact trackers have one header line when the metadata fits beside the
    -- window controls. At narrower widths the zone gets its own line.
    local separateZone = stacked or (minimal and width < 320)
    local zoneY = minimal and 12 or 35
    local counterRight = minimal and controlsX - 6 or right
    local counterY = zoneY
    if separateZone then
      counterRight, counterY = controlsX - 6, buttonY + 5
      zoneY = buttonY + 28
    end
    local counter = self.CounterText
    counter:SetWidth(0)
    local counterWidth = math.min(counterRight - inset, math.ceil(counter:GetStringWidth()) + 2)
    counter:SetWidth(counterWidth)
    place(counter, frame, counterRight - counterWidth, counterY)
    local zoneRight = separateZone and right or counterRight - counterWidth - 7
    self.ZoneText:SetWidth(math.max(1, zoneRight - inset))
    place(self.ZoneText, frame, inset, zoneY)
    if minimal then
      ruleY = math.max(34, zoneY + 19)
    else
      place(self.ProgressBar, frame, inset, zoneY + 19)
      self.ProgressBar:SetWidth(width - 2 * inset)
      ruleY = zoneY + 29
    end
  end
  self.HeaderBand:SetHeight(ruleY - 4)
  place(self.HeaderRule, frame, 6, ruleY)
  self.HeaderRule:SetWidth(width - 12)
  return ruleY + 6
end

local function footerButton(frame, button, x, bottom, width, height)
  button:ClearAllPoints()
  button:SetPoint("BOTTOMLEFT", frame, "BOTTOMLEFT", x, bottom)
  button:SetSize(width, height)
end

local guideTools = { "rejoin", "dungeons", "profile", "import", "settings" }
local emptyTools = { "dungeons", "profile", "settings" }

local function layoutButtons(self, width, guide, dungeon)
  local frame, buttons = self.Frame, self.Buttons
  local inset, gap, bottom, height = 10, 4, 9, 26
  local available = width - 2 * inset
  local large = available >= 306
  local toolWidth = large and 74 or 48
  local footerTop = bottom + height
  local toolsOpen = self.TrackerToolsOpen == true
  buttons.rejoin:SetShown(guide ~= nil and toolsOpen)
  buttons.dungeons:SetShown(toolsOpen)
  buttons.profile:SetShown(toolsOpen)
  buttons.import:SetShown(not guide or toolsOpen)
  buttons.settings:SetShown(toolsOpen)
  buttons.prev:SetShown(guide ~= nil)
  buttons.next:SetShown(guide ~= nil)
  buttons.done:SetShown(guide ~= nil)
  if not guide then
    toolWidth = math.min(74, math.floor((available - gap) / 2))
    local importWidth = math.min(112, available - toolWidth - gap)
    buttons.import:SetText(importWidth >= 86 and "Import guide" or "Import")
    footerButton(frame, buttons.import, inset, bottom, importWidth, height)
  else
    buttons.prev:SetText(large and "Previous" or "Prev")
    buttons.done:SetText(large and "Mark done" or "Done")
    buttons.import:SetText("Import")
    if available >= 210 then
      local prevWidth, nextWidth, doneWidth = large and 72 or 48, large and 54 or 44, large and 88 or 52
      footerButton(frame, buttons.prev, inset, bottom, prevWidth, height)
      footerButton(frame, buttons.next, inset + prevWidth + gap, bottom, nextWidth, height)
      footerButton(frame, buttons.done, width - inset - toolWidth - gap - doneWidth, bottom, doneWidth, height)
    else
      toolWidth = math.floor((available - gap) / 2)
      local leftWidth = available - gap - toolWidth
      footerButton(frame, buttons.prev, inset, footerTop + gap, leftWidth, height)
      footerButton(frame, buttons.next, inset + leftWidth + gap, footerTop + gap, toolWidth, height)
      footerButton(frame, buttons.done, inset, bottom, leftWidth, height)
      footerTop = footerTop + gap + height
    end
  end
  buttons.tools:SetText(toolsOpen and (toolWidth >= 68 and "Hide tools" or "Hide") or "Tools")
  footerButton(frame, buttons.tools, width - inset - toolWidth, bottom, toolWidth, height)
  self.ToolsRule:SetShown(toolsOpen)
  if toolsOpen then
    self.ToolsRule:ClearAllPoints()
    self.ToolsRule:SetPoint("BOTTOMLEFT", frame, "BOTTOMLEFT", inset, footerTop + 4)
    self.ToolsRule:SetWidth(available)
    local tools = guide and guideTools or emptyTools
    -- Balance partial rows (three and two tools, for example) and let each
    -- row fill the width. The footer stays anchored when the tray expands.
    local maxColumns = math.max(2, math.floor((available + gap) / (70 + gap)))
    local rows = math.ceil(#tools / maxColumns)
    local first = 1
    footerTop = footerTop + 9
    for row = 1, rows do
      local columns = math.ceil((#tools - first + 1) / (rows - row + 1))
      local cell = (available - (columns - 1) * gap) / columns
      for col = 0, columns - 1 do
        local key = tools[first + col]
        if key == "dungeons" then
          buttons.dungeons:SetText(dungeon and (cell < 62 and "List" or "Checklist") or (cell < 62 and "Runs" or "Dungeons"))
        elseif key == "settings" then
          buttons.settings:SetText(cell < 58 and "Setup" or "Settings")
        end
        footerButton(frame, buttons[key], inset + col * (cell + gap), footerTop + (rows - row) * 26, cell, 22)
      end
      first = first + columns
    end
    footerTop = footerTop + rows * 26 - gap
  end
  return footerTop + 8
end

function QuestRelay:RefreshUI()
  local frame = self.Frame
  if not frame then return end
  local guide = self:GetGuide()
  local step = guide and self:CurrentStep()
  local minimal = guide and QuestRelayDB.settings.minimal
  local data = trackerData(self, guide, step)
  local scroll = self.TrackerScroll
  local scrollY = scroll:GetVerticalScroll() or 0
  if self.TrackerGuide ~= guide or self.TrackerStep ~= (step and step.id) then
    if self.TrackerGuide ~= guide then self.TrackerToolsOpen = false end
    self.TrackerGuide, self.TrackerStep = guide, step and step.id
    self.TrackerExpanded = false
    scrollY = 0
  end

  local scale = frame:GetScale()
  local width = math.max(120, math.min(FRAME_WIDTH, UIParent:GetWidth() / scale - 12))
  frame:SetWidth(width)
  self.TitleText:SetText(guide and guide.name or "Quest Relay")
  if guide then
    local done, total = self:Progress()
    self.ProgressBar:SetMinMaxValues(0, math.max(1, total))
    self.ProgressBar:SetValue(done)
    local index = step and (self:StepIndex(step.id) or done + 1) or total
    self.CounterText:SetText(string.format(width < 210 and "%d/%d" or "step %d / %d", index, total))
    self.ZoneText:SetText(step and ((self:NavigationStep(step).zoneName or "Azeroth") .. (step.level and ("  ·  planned level " .. step.level) or "")) or "Guide complete")
  end

  local top = layoutHeader(self, width, guide, minimal)
  local footer = layoutButtons(self, width, guide, step and step.kind == "dungeon")
  local cardWidth = width - 20
  local bodyWidth = cardWidth - 2 * CARD_PADDING
  local maxBody = math.max(28, UIParent:GetHeight() / scale - 12 - top - footer - 2 * CARD_PADDING)
  local natural = layoutCard(self, data, bodyWidth)
  local overflow = natural > maxBody
  if overflow then
    bodyWidth = bodyWidth - 24
    natural = layoutCard(self, data, bodyWidth)
  end
  local visible = math.min(natural, maxBody)
  place(self.Card, frame, 10, top)
  self.Card:SetSize(cardWidth, visible + 2 * CARD_PADDING)
  scroll:SetSize(bodyWidth, visible)
  if scroll.UpdateScrollChildRect then scroll:UpdateScrollChildRect() end
  scroll:SetVerticalScroll(math.min(scrollY, math.max(0, natural - visible)))
  local scrollbar = scroll.ScrollBar or _G.QuestRelayTrackerScrollScrollBar
  if scrollbar then scrollbar:SetShown(overflow) end
  frame:SetHeight(top + visible + 2 * CARD_PADDING + footer)
end

function QuestRelay:UpdateProgressBar()
  if self.ProgressBar then
    local done, total = self:Progress()
    self.ProgressBar:SetMinMaxValues(0, math.max(1, total))
    self.ProgressBar:SetValue(done)
    if self.ProgressText then self.ProgressText:SetText(string.format("%d / %d steps", done, total)) end
  end
end

-- Settings window ------------------------------------------------------------

local function settingsWindow(name, heading, width, height)
  local frame = CreateFrame("Frame", name, UIParent)
  frame:SetSize(width, height)
  frame:SetPoint("CENTER")
  frame:SetFrameStrata("DIALOG")
  frame:SetClampedToScreen(true)
  frame:SetMovable(true)
  frame:EnableMouse(true)
  frame:RegisterForDrag("LeftButton")
  frame:SetScript("OnDragStart", function(self) self:StartMoving() end)
  frame:SetScript("OnDragStop", function(self) self:StopMovingOrSizing() end)
  applyBackdrop(frame, 0.97)

  local title = frame:CreateFontString(nil, "OVERLAY")
  if title.SetFont then pcall(title.SetFont, title, "Fonts\\FRIZQT__.TTF", 14, "") end
  title:SetPoint("TOPLEFT", 16, -12)
  title:SetText(heading)
  title:SetTextColor(0.93, 0.78, 0.44)

  local close = CreateFrame("Button", nil, frame, "UIPanelCloseButton")
  close:SetPoint("TOPRIGHT", -4, -4)
  close:SetScript("OnClick", function() frame:Hide() end)
  return frame
end

local function showSettingsFrame(frame)
  frame:SetScale(math.min(1, (UIParent:GetHeight() - 12) / frame:GetHeight(), (UIParent:GetWidth() - 12) / frame:GetWidth()))
  frame:Show()
  if frame.Raise then frame:Raise() end
end

local function percent(value)
  return string.format("%.0f%%", value * 100)
end

local function settingsSlider(frame, x, y, title, key, low, high, step, formatValue, apply)
  local label = frame:CreateFontString(nil, "OVERLAY", "GameFontNormal")
  label:SetPoint("TOPLEFT", x, y)
  local slider = CreateFrame("Slider", nil, frame, "OptionsSliderTemplate")
  slider:SetPoint("TOPLEFT", x, y - 22)
  slider:SetWidth(150)
  slider:SetMinMaxValues(low, high)
  slider:SetValueStep(step)
  if slider.SetObeyStepOnDrag then slider:SetObeyStepOnDrag(true) end
  if slider.Text then slider.Text:SetText("") end
  if slider.Low then slider.Low:SetText(formatValue(low)) end
  if slider.High then slider.High:SetText(formatValue(high)) end
  function slider:ShowSavedValue(value, previewChange)
    local changed = self:GetValue() ~= value
    self.syncing = true
    self:SetValue(value)
    self.syncing = nil
    label:SetText(title .. "  " .. formatValue(value))
    if previewChange and changed then apply(value) end
  end
  local stepsPerUnit = 1 / step
  slider:SetScript("OnValueChanged", function(self, value)
    if self.syncing then return end
    value = math.max(low, math.min(high, math.floor(value * stepsPerUnit + 0.5) / stepsPerUnit))
    self:ShowSavedValue(value)
    QuestRelayDB.settings[key] = value
    apply(value)
  end)
  return slider
end

local function refreshCompassAppearance()
  if QuestRelay.Compass then QuestRelay:RefreshCompass() end
end

local function showFontSelection(buttons)
  local selected = buttons[QuestRelayDB.settings.compassFontFace] or buttons.auto
  for _, button in pairs(buttons) do button:SetChecked(button == selected) end
end

local settingsCategories = {
  { key = "general", label = "General", heading = "Guide window" },
  { key = "compass", label = "Compass", heading = "Compass" },
  { key = "map", label = "Map", heading = "World map", rightHeading = "Minimap" },
  { key = "automation", label = "Automation", heading = "Automatic actions" },
  { key = "gear", label = "Gear", heading = "Gear comparison" },
  { key = "weights", label = "Gear weights", heading = "Gear weights" },
}

local function settingsFill(parent, layer, r, g, b, a)
  local fill = parent:CreateTexture(nil, layer)
  fill:SetTexture("Interface\\Buttons\\WHITE8X8")
  fill:SetVertexColor(r, g, b, a)
  return fill
end

local function settingsTab(frame, index, category)
  local tab = CreateFrame("Button", nil, frame)
  tab:SetPoint("TOPLEFT", 12, -51 - (index - 1) * 33)
  tab:SetSize(120, 30)
  tab.label = tab:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  tab.label:SetPoint("LEFT", 12, 0)
  tab.label:SetText(category.label)
  tab.selection = settingsFill(tab, "BACKGROUND", 0.75, 0.59, 0.29, 0.19)
  tab.selection:SetAllPoints()
  tab.accent = settingsFill(tab, "ARTWORK", 0.93, 0.76, 0.41, 1)
  tab.accent:SetPoint("TOPLEFT", 0, -3)
  tab.accent:SetPoint("BOTTOMLEFT", 0, 3)
  tab.accent:SetWidth(3)
  local hover = settingsFill(tab, "HIGHLIGHT", 0.82, 0.86, 0.94, 0.08)
  hover:SetAllPoints()
  tab:SetScript("OnClick", function() QuestRelay:ShowSettings(category.key) end)
  return tab
end

function QuestRelay:CreateSettingsWindow()
  if self.SettingsFrame then return end
  local frame = settingsWindow("QuestRelaySettingsFrame", "Quest Relay settings", 572, 456)
  self.SettingsFrame = frame
  self.SettingsTabs = {}
  self.SettingsPages = {}
  self.SettingsChecks = {}

  local sidebar = settingsFill(frame, "BACKGROUND", 0.11, 0.14, 0.20, 0.52)
  sidebar:SetPoint("TOPLEFT", 5, -40)
  sidebar:SetPoint("BOTTOMLEFT", 5, 5)
  sidebar:SetWidth(134)
  local rule = settingsFill(frame, "ARTWORK", 0.66, 0.52, 0.27, 0.5)
  rule:SetPoint("TOPLEFT", 6, -39)
  rule:SetPoint("TOPRIGHT", -6, -39)
  rule:SetHeight(1)

  local rightColumn = 195
  for i, category in ipairs(settingsCategories) do
    local page = CreateFrame("Frame", nil, frame)
    page:SetPoint("TOPLEFT", 158, -85)
    page:SetPoint("BOTTOMRIGHT", -18, 16)
    for column, title in ipairs({category.heading, category.rightHeading}) do
      local heading = page:CreateFontString(nil, "OVERLAY", "GameFontNormalLarge")
      heading:SetPoint("BOTTOMLEFT", page, "TOPLEFT", (column - 1) * rightColumn, 10)
      heading:SetText(title)
      heading:SetTextColor(0.93, 0.78, 0.44)
    end
    page:Hide()
    self.SettingsPages[category.key] = page
    self.SettingsTabs[category.key] = settingsTab(frame, i, category)
  end

  local function checkbox(page, y, label, key, apply, x)
    local check = CreateFrame("CheckButton", nil, page, "UICheckButtonTemplate")
    check:SetPoint("TOPLEFT", x or 0, y)
    check:SetSize(24, 24)
    local text = check:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
    text:SetPoint("LEFT", check, "RIGHT", 6, 0)
    text:SetText(label)
    if check.SetHitRectInsets then check:SetHitRectInsets(0, -(text:GetStringWidth() + 10), 0, 0) end
    check:SetScript("OnClick", function(self)
      QuestRelayDB.settings[key] = self:GetChecked() and true or false
      if apply then apply() end
    end)
    self.SettingsChecks[key] = check
  end

  local general = self.SettingsPages.general
  checkbox(general, 0, "Show the guide when you log in", "autoShow")
  checkbox(general, -30, "Hide Blizzard's quest tracker", "hideTracker", function() QuestRelay:HideBlizzardTracker() end)
  checkbox(general, -60, "Minimal window", "minimal", function() QuestRelay:SetMinimal(QuestRelayDB.settings.minimal) end)
  checkbox(general, -90, "Lock the windows in place", "locked")
  self.SettingsSlider = settingsSlider(general, 4, -140, "Window size", "scale", 0.7, 1.6, 0.05, percent, function(value)
    if QuestRelay.Frame then
      QuestRelay.Frame:SetScale(value)
      QuestRelay:RefreshUI()
    end
  end)
  local reset = makeButton(general, "Reset window positions", 158, function()
    QuestRelayDB.settings.point = { "TOP", "UIParent", "TOP", 425, -190 }
    QuestRelayDB.settings.compassPoint = { "TOP", "UIParent", "TOP", 0, -24 }
    QuestRelayDB.settings.minimapAngle = 45
    if QuestRelay.Frame then QuestRelay:RestorePosition(QuestRelay.Frame, "point") end
    if QuestRelay.Compass then QuestRelay:RestorePosition(QuestRelay.Compass, "compassPoint") end
    QuestRelay:PositionMinimapButton()
    QuestRelay:Print("Window positions reset.")
  end)
  reset:SetPoint("TOPLEFT", 0, -220)

  local compass = self.SettingsPages.compass
  checkbox(compass, 0, "Show the compass", "compass", function() QuestRelay:RefreshCompass() end)
  checkbox(compass, 0, "Center panel on screen", "compassCentered", function()
    if QuestRelay.Compass then QuestRelay:RestorePosition(QuestRelay.Compass, "compassPoint") end
  end, rightColumn)
  self.SettingsCompassSlider = settingsSlider(compass, 4, -50, "Compass size", "compassScale", 0.7, 1.6, 0.05, percent, function(value)
    if QuestRelay.Compass then
      QuestRelay.Compass:SetScale(value)
      QuestRelay:RefreshCompass()
    end
  end)
  self.SettingsCompassWidthSlider = settingsSlider(compass, rightColumn + 4, -50, "Maximum width", "compassWidth", 360, 700, 10, tostring, refreshCompassAppearance)
  self.SettingsCompassFontSizeSlider = settingsSlider(compass, 4, -135, "Font size", "compassFontSize", 9, 22, 1, tostring, refreshCompassAppearance)
  local fontLabel = compass:CreateFontString(nil, "OVERLAY", "GameFontNormal")
  fontLabel:SetPoint("TOPLEFT", rightColumn + 4, -135)
  fontLabel:SetText("Font")
  self.CompassFontButtons = {}
  for i, choice in ipairs(self.CompassFontChoices) do
    local key = choice.key
    local button = CreateFrame("CheckButton", nil, compass, "UIRadioButtonTemplate")
    button:SetSize(20, 20)
    button:SetPoint("TOPLEFT", rightColumn + 2, -157 - (i - 1) * 24)
    if button.SetHitRectInsets then button:SetHitRectInsets(0, -155, 0, 0) end
    local text = button:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
    text:SetPoint("LEFT", button, "RIGHT", 6, 0)
    text:SetText(choice.label)
    self.CompassFontButtons[key] = button
    button:SetScript("OnClick", function()
      QuestRelayDB.settings.compassFontFace = key
      showFontSelection(QuestRelay.CompassFontButtons)
      refreshCompassAppearance()
    end)
  end

  local map = self.SettingsPages.map
  local function refreshWorldMap() QuestRelay:RefreshMapPins() end
  local function refreshMinimap() QuestRelay:RefreshMinimapWalk() end
  checkbox(map, 0, "Numbered pins", "mapPins", refreshWorldMap)
  checkbox(map, -30, "Ground paths", "mapRoute", refreshWorldMap)
  checkbox(map, -60, "Farm areas", "worldFarmAreas", refreshWorldMap)
  checkbox(map, 0, "Show minimap button", "showMinimap", function() QuestRelay:UpdateMinimapButton() end, rightColumn)
  checkbox(map, -30, "Ground path", "minimapRoute", refreshMinimap, rightColumn)
  checkbox(map, -60, "Farm areas", "minimapFarmAreas", refreshMinimap, rightColumn)

  local automation = self.SettingsPages.automation
  checkbox(automation, 0, "Take the guide's flight automatically", "autoFly")
  checkbox(automation, -30, "Accept guide quests and select matching dialogue", "autoAccept")
  local refreshRewards = QuestRelay.RefreshOpenRewards
  checkbox(automation, -60, "Turn in completed quests automatically", "autoTurnIn", refreshRewards)
  checkbox(automation, -90, "Choose quest rewards automatically", "autoReward", refreshRewards, 24)
  checkbox(automation, -120, "Prefer gear upgrades over vendor value", "autoUpgrade", refreshRewards, 24)
  checkbox(automation, -150, "Sell junk automatically at vendors", "autoSellJunk")
  checkbox(automation, -180, "Repair equipment at vendors", "autoRepair")
  if self.TrainingSettings then
    local check = CreateFrame("CheckButton", nil, automation, "UICheckButtonTemplate")
    check:SetPoint("TOPLEFT", 0, -210)
    check:SetSize(24, 24)
    local label = check:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
    label:SetPoint("LEFT", check, "RIGHT", 6, 0)
    label:SetText("Automatically buy planned training")
    if check.SetHitRectInsets then check:SetHitRectInsets(0, -(label:GetStringWidth()+10), 0, 0) end
    check:SetScript("OnClick", function()
      local settings = self:TrainingSettings()
      if settings then settings.enabled = check:GetChecked() and true or false end
    end)
    self.TrainingCheck = check
    local amount = automation:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
    amount:SetPoint("TOPLEFT", 5, -244)
    amount:SetText("Remaining training allowance (copper)")
    local edit = CreateFrame("EditBox", nil, automation, "InputBoxTemplate")
    edit:SetSize(114,24)
    edit:SetPoint("TOPLEFT", 9, -267)
    edit:SetAutoFocus(false)
    edit:SetMaxLetters(15)
    self.TrainingEdit = edit
    local function save()
      local value = edit:GetText()
      if not value:match("^%d+$") or not self:SetTrainingAllowance(tonumber(value)) then
        self:Print("Enter a whole number of copper. Resolve any pending payment first.")
      end
      if edit.ClearFocus then edit:ClearFocus() end
      self:RefreshTrainingControls(true)
    end
    edit:SetScript("OnEnterPressed", save)
    local saveButton = makeButton(automation, "Set allowance", 110, save)
    saveButton:SetPoint("TOPLEFT", 135, -267)
    self.TrainingPending = automation:CreateFontString(nil,"OVERLAY","GameFontHighlight")
    self.TrainingPending:SetPoint("TOPLEFT", 5, -300)
    self.TrainingSpent = makeButton(automation, "Confirm spent", 115, function() self:ResolveTrainingPayment(true) end)
    self.TrainingRefund = makeButton(automation, "Return to budget", 135, function() self:ResolveTrainingPayment(false) end)
    self.TrainingSpent:SetPoint("TOPLEFT", 5, -322)
    self.TrainingRefund:SetPoint("TOPLEFT", 126, -322)
  end

  local gear = self.SettingsPages.gear
  checkbox(gear, 0, "Show upgrade % on item tooltips", "gearTooltips")
  checkbox(gear, -30, "Show stat changes on item tooltips", "gearAttributes")
  checkbox(gear, -60, self.ForeverGear and "Show Hit changes and caps on tooltips"
    or "Show hit cap warning on item tooltips", "gearHitCap")
  checkbox(gear, -90, "Show off hand first when dual-wielding", "gearOffHandFirst")
  checkbox(gear, -120, "Estimate on-use and triggered effects (~)", "gearEstimateEffects", refreshRewards)
  if #self:ClassSpecs() > 1 then
    self.SpecButton = makeButton(gear, "", 190, function()
      if QuestRelay:NextSpec() and refreshRewards then refreshRewards() end
    end)
    self.SpecButton:SetPoint("TOPLEFT", 0, -158)
  end

  local title = gear:CreateFontString(nil, "OVERLAY", "GameFontNormal")
  title:SetPoint("TOPLEFT", 4, -202)
  title:SetText(self.ForeverGear and "Gear and rewards against bosses (+3 levels)" or "Fight assumptions for gear and rewards")
  self.GearContextButtons = {}
  local function contextChoice(y, label, key, values)
    local text = gear:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
    text:SetPoint("TOPLEFT", 4, y-5)
    text:SetText(label)
    local button = makeButton(gear, "", 196, function(control, mouse)
      local settings = QuestRelayDB.settings
      local value = tonumber(settings[key]) or 0
      local step = mouse == "RightButton" and -1 or 1
      settings[key] = mouse == "MiddleButton" and 0 or (value + step) % (#values + 1)
      control:ShowSelection()
      if refreshRewards then refreshRewards() end
    end)
    button:SetPoint("TOPLEFT", 148, y)
    button:RegisterForClicks("LeftButtonUp", "RightButtonUp", "MiddleButtonUp")
    function button:ShowSelection()
      self:SetText(values[QuestRelayDB.settings[key]] or values[0])
    end
    self.GearContextButtons[key] = button
  end
  contextChoice(-227, "Enemy type", "gearTarget", {[0]="Any", "Beast", "Demon", "Dragonkin",
    "Elemental", "Giant", "Humanoid", "Mechanical", "Undead"})
  contextChoice(-258, "Environment", "gearArea", {[0]="Any", "Forest or grassland", "Mountains",
    "Snow", "Desert", "Swamp", "Wasteland", "Haunted", "Cavern", "Volcanic", "Stronghold or city",
    "Day", "Night", "Water", "Spring", "Summer", "Autumn", "Winter"})
  contextChoice(-289, "Incoming magic", "gearResistance", {[0]="None", "Arcane", "Fire", "Frost", "Nature", "Shadow"})
  local hint = gear:CreateFontString(nil, "OVERLAY", "GameFontHighlightSmall")
  hint:SetPoint("TOPLEFT", 4, -323)
  hint:SetText("Click for next, right-click for previous, middle-click to reset.")

  frame:Hide()
end

-- Gear weights settings -------------------------------------------------------

function QuestRelay:CreateWeightsWindow()
  local page = self.SettingsPages and self.SettingsPages.weights
  if not page or self.WeightsLabel then return end
  local function label(font, x, y, width, align)
    local text = page:CreateFontString(nil, "OVERLAY", font)
    text:SetPoint("TOPLEFT", x, y)
    text:SetWidth(width)
    text:SetJustifyH(align or "LEFT")
    return text
  end
  for i, spec in ipairs(self:ClassSpecs()) do
    local key = spec.key
    local button = makeButton(page, spec.label, 128, function() QuestRelay:RefreshWeightsWindow(key) end)
    button:SetPoint("TOPLEFT", (i-1)*134, 0)
  end
  self.WeightsLabel = label("GameFontNormal", 0, -40, 396)
  local help = label("GameFontHighlightSmall", 0, -67, 396)
  help:SetText("Points per stat before caps. Select a spec above to inspect it. Change your active spec on Gear.")
  self.WeightRows = {}
end

function QuestRelay:RefreshWeightsWindow(preview)
  if not self.WeightsLabel then return end
  local key = preview or self:ActiveSpec()
  for _, spec in ipairs(self:ClassSpecs()) do
    if spec.key == key then self.WeightsLabel:SetText(spec.label .. "  -  " .. self:WeightLabel(key)) end
  end
  local page = self.SettingsPages.weights
  local rows = self:GearWeightRows(key)
  local height = math.max(1, math.ceil(#rows / 2))
  -- The 396 x 355 settings page has 243 pixels below the help text.
  local spacing = math.min(25, math.floor(243 / height))
  for i, row in ipairs(rows) do
    local line = self.WeightRows[i]
    if not line then
      local name = page:CreateFontString(nil, "OVERLAY", "GameFontHighlightSmall")
      local value = page:CreateFontString(nil, "OVERLAY", "GameFontNormalSmall")
      name:SetJustifyH("LEFT")
      name:SetWidth(140)
      value:SetJustifyH("RIGHT")
      value:SetWidth(50)
      line = {name, value}
      self.WeightRows[i] = line
    end
    local x = i > height and 206 or 0
    local y = -112 - ((i-1) % height) * spacing
    for k, text in ipairs(line) do
      text:ClearAllPoints()
      text:SetPoint("TOPLEFT", x + (k == 2 and 140 or 0), y)
      text:SetText(row[k])
      text:Show()
    end
  end
  for i = #rows+1, #self.WeightRows do
    for _, text in ipairs(self.WeightRows[i]) do text:Hide() end
  end
end

function QuestRelay:ShowWeights()
  self:ShowSettings("weights")
end

function QuestRelay:RefreshTrainingControls(force)
  if not self.TrainingCheck or self.SettingsCategory ~= "automation" then return end
  local settings = self:TrainingSettings()
  if not settings then return end
  self.TrainingCheck:SetChecked(settings.enabled == true)
  if force or not (self.TrainingEdit.HasFocus and self.TrainingEdit:HasFocus()) then
    self.TrainingEdit:SetText(tostring(settings.allowance))
  end
  local pending = settings.pending
  self.TrainingPending:SetText(pending and ("Training payment pending: " .. pending.amount .. " copper") or "")
  self.TrainingSpent:SetShown(pending ~= nil)
  self.TrainingRefund:SetShown(pending ~= nil)
end

function QuestRelay:ShowSettings(category)
  self:CreateSettingsWindow()
  category = self.SettingsPages[category] and category or self.SettingsCategory or "general"
  self.SettingsCategory = category
  if category == "automation" then self:RefreshTrainingControls(true) end
  for key, tab in pairs(self.SettingsTabs) do
    local selected = key == category
    self.SettingsPages[key]:SetShown(selected)
    tab.selection:SetShown(selected)
    tab.accent:SetShown(selected)
    if selected then
      tab.label:SetTextColor(1, 0.85, 0.55)
    else
      tab.label:SetTextColor(0.73, 0.77, 0.83)
    end
  end
  for key, check in pairs(self.SettingsChecks) do
    check:SetChecked(QuestRelayDB.settings[key] ~= false)
  end
  self.SettingsSlider:ShowSavedValue(QuestRelayDB.settings.scale or 1, true)
  self.SettingsCompassSlider:ShowSavedValue(QuestRelayDB.settings.compassScale or 1, true)
  if category == "compass" then
    self.SettingsCompassWidthSlider:ShowSavedValue(self:CompassWidth())
    self.SettingsCompassFontSizeSlider:ShowSavedValue(self:CompassFontSize())
    showFontSelection(self.CompassFontButtons)
  elseif category == "gear" then
    if self.SpecButton then self.SpecButton:SetText("Gear spec: " .. self:ActiveSpecLabel()) end
    for _, button in pairs(self.GearContextButtons) do button:ShowSelection() end
  elseif category == "weights" then
    self:CreateWeightsWindow()
    self:RefreshWeightsWindow()
  end
  showSettingsFrame(self.SettingsFrame)
end

-- Every automatic action became opt-in in 0.0.91. On the first login after
-- that, the settings window opens on Automation so the player chooses them.
function QuestRelay:ShowAutomationWelcome()
  self:CreateSettingsWindow()
  local frame = self.SettingsFrame
  if not frame.WelcomeNote then
    local note = frame:CreateFontString(nil, "OVERLAY", "GameFontHighlightSmall")
    note:SetPoint("BOTTOMLEFT", 14, 14)
    note:SetWidth(116)
    note:SetJustifyH("LEFT")
    note:SetText("Everything automatic is now off. Turn on what Quest Relay may do for you here.")
    note:SetTextColor(1, 0.85, 0.55)
    frame.WelcomeNote = note
    frame:SetScript("OnHide", function() note:Hide() end)
  end
  frame.WelcomeNote:Show()
  self:ShowSettings("automation")
  self:Print("All automatic actions are now off. Choose the ones you want in the settings window, or later with /qr settings.")
end

function QuestRelay:ShowCompassAppearance()
  self:ShowSettings("compass")
end

-- Guide NPC markers ---------------------------------------------------------
-- WoW has no general "draw over this world NPC" API. The practical place is
-- the nameplate (and the target frame). Include unfinished kills and drops
-- shown alongside the current objective on the compass.

local MARKER_COLOR = { 0.42, 0.86, 1 }

local function questInLog(questId)
  if not questId or questId <= 0 then return false end
  if C_QuestLog and C_QuestLog.GetLogIndexForQuestID then
    local ok, index = pcall(C_QuestLog.GetLogIndexForQuestID, questId)
    if ok and tonumber(index) and tonumber(index) > 0 then return true end
  end
  if GetQuestLogIndexByID then
    local ok, index = pcall(GetQuestLogIndexByID, questId)
    if ok and tonumber(index) and tonumber(index) > 0 then return true end
  end
  return false
end

local function stepNpcName(step)
  if step.npcName and step.npcName ~= "" then return step.npcName end
  -- Older guides do not have npcName; read the name the step already shows.
  local detail = step.detail or ""
  local name = detail:match("^From (.+)$")
    or detail:match("· from (.+)$")
    or detail:match("^To (.+)$")
    or detail:match("· To (.+)$")
    or detail:match("^Kill (.+) and loot")
  if name then
    return (name:gsub("%s*%(quest starter item%)$", ""))
  end
  if step.kind == "talk" then
    local talk = step.title and step.title:match("^Speak with (.+)$")
    if talk then return talk end
  elseif step.kind == "kill" then
    local kill = step.title and step.title:match("^Kill (.+)$")
    if kill then return (kill:gsub("%s*×%d+$", "")) end
  end
  return nil
end

local function nameplateFor(unit)
  if not unit then return nil end
  if C_NamePlate and C_NamePlate.GetNamePlateForUnit then
    return C_NamePlate.GetNamePlateForUnit(unit)
  end
  local index = unit:match("^nameplate(%d+)$")
  if index then return _G["NamePlate" .. index] end
  return nil
end

local function npcIdFromGuid(guid)
  if type(guid) ~= "string" then return nil end
  local ok, _, _, _, _, _, id = pcall(strsplit, "-", guid)
  if ok then return tonumber(id) end
  return nil
end

local function safeUnitName(unit)
  local ok, name = pcall(UnitName, unit)
  if ok and not (issecretvalue and issecretvalue(name)) and type(name) == "string" then return name end
  return nil
end

local function safeUnitGuid(unit)
  local ok, guid = pcall(UnitGUID, unit)
  if ok and not (issecretvalue and issecretvalue(guid)) and type(guid) == "string" then return guid end
  return nil
end

function QuestRelay:InvalidateNpcMarkers()
  self.NpcMarkerGuide = nil
  self.NpcMarkerStepId = nil
  self.NpcMarkerCache = nil
end

local function addNpcMarker(byName, byId, kind, name, id)
  local entry = {kind = kind, name = name, id = id}
  if name and name ~= "" then
    local key = name:lower()
    if not byName[key] or kind == "kill" then byName[key] = entry end
  end
  if id and (not byId[id] or kind == "kill") then byId[id] = entry end
end

local function liveKillName(step, objective)
  -- The client also uses "monster" for credit granted by talking or using
  -- an item. Only use a name fallback when the log or instruction says kill.
  if objective.kind ~= "monster" then return end
  local label = objective.label
  local name = label:match("^(.+) slain$") or label:match("^(.+) killed$")
  local kill, rest = (step.title or ""):match("^Kill (.-) · (.+)$")
  kill = kill or (step.title or ""):match("^Kill (.+)$")
  if kill and kill:gsub("%s*×%d+$", "") == label then return label end
  if name and rest and rest:find(name, 1, true) and not kill:find(name, 1, true) then return end
  return name
end

local function lootNames(detail)
  local names = {}
  for clause in ((detail or "") .. " · "):gmatch("(.-) · ") do
    local sources = clause:match("^Loot from (.+)$")
    if sources then
      for name in (sources .. " or "):gmatch("(.-) or ") do names[name] = true end
    end
  end
  return names
end

local function addLootMarkers(byName, byId, ids, permitted, planned)
  local names = QuestRelay.ObjectiveMarkerNames or {}
  for _, id in ipairs(ids or {}) do
    local name = names[id]
    if name and (not permitted or permitted[name] or (planned and planned[id])) then
      addNpcMarker(byName, byId, "collect", name, id)
    end
  end
end

local function addObjectiveLoot(byName, byId, targets, sources, zone, planned)
  for area, ids in pairs(targets.drops or {}) do
    -- The text names the planned camp. Other verified sources in the same
    -- zone can advance this objective too, including on a shared kill step.
    local permitted = area ~= zone and sources or nil
    addLootMarkers(byName, byId, ids, permitted, planned)
  end
end

local function needsCredit(self, row)
  local objective = row.objective
  local filled = objective.need and objective.need > 0 and objective.have and objective.have >= objective.need
  return not objective.done and not filled and not self:QuestTurnedIn(row.quest.id)
end

-- Counters without a dedicated instruction need their own verified creature
-- or ordinary drops in this area. Never borrow the current step's NPC.
local function indexLiveObjectives(self, rows, byName, byId, zone, primaryKill)
  local watchesBags, knownKill
  for _, row in ipairs(rows) do
    local target = self:LiveObjectiveMarkerTarget(row.quest.id, row.objective)
    if target and target.kill then
      -- A completed counter must also suppress the legacy NPC fallback.
      if target.kill == primaryKill then knownKill = true end
      if needsCredit(self, row) then addNpcMarker(byName, byId, "kill", target.name, target.kill) end
    elseif target and target.drops then
      watchesBags = true
      if needsCredit(self, row) then addLootMarkers(byName, byId, target.drops[zone]) end
    end
  end
  return watchesBags, knownKill
end

local function indexQuestObjectives(self, step, byName, byId)
  if step.kind == "dungeon" then
    -- Dungeon progress already limits these rows to the current wing.
    local progress = self:DungeonRunProgress(step, true)
    return indexLiveObjectives(self, progress.rows, byName, byId, step.dungeonId)
  end
  local rows, other = self:CompassObjectives(step)
  local id = tonumber(step.npc)
  id = id and id > 0 and id or nil
  local watchesBags, knownKill = indexLiveObjectives(self, other, byName, byId,
    tonumber(step.zone), step.kind == "kill" and id)
  if step.kind ~= "kill" and step.kind ~= "collect" then return watchesBags end

  local sources = lootNames(step.detail)
  if step.kind == "collect" and not next(sources) then return watchesBags end
  local bag = step.shoppingItem
  if step.kind == "collect" and bag then
    -- Gathering can precede accepting the quest, or supply a summoning item
    -- different from the quest's final objective. Track that item's bag goal.
    local have, need = self:ShoppingProgress(step)
    if need and need > 0 and (not have or have < need) then
      local items = self.ObjectiveMarkerItemDrops
      addLootMarkers(byName, byId, items and items[bag.id], sources)
      for _, ref in ipairs(step.objectives or {}) do
        local targets = self:ObjectiveMarkerTarget(ref)
        if targets and targets.item == bag.id then addObjectiveLoot(byName, byId, targets, sources) end
      end
    end
    return true
  end

  local direct
  if step.kind == "collect" then
    -- Legacy guides may only provide the explicit single source, with no
    -- objective metadata from which to identify an alternative.
    direct = id and step.npcName and (" · " .. step.detail .. " · "):find(" · Loot from " .. step.npcName .. " · ", 1, true)
  elseif #(step.objectives or {}) <= 1 and (id or not (step.detail or ""):match("^For ")) then
    direct = true
  end

  local planned = {}
  watchesBags = watchesBags or next(sources) ~= nil
  for _, ref in ipairs(step.objectives or {}) do
    local targets = self:ObjectiveMarkerTarget(ref)
    if targets and targets.kill then
      planned[targets.kill] = targets.name
    elseif targets and targets.item then
      watchesBags = true
    end
  end
  if #rows == 0 and direct and not knownKill and not self:QuestTurnedIn(step.quest) then
    addNpcMarker(byName, byId, step.kind, stepNpcName(step), id)
  end
  for _, row in ipairs(rows) do
    local objective, ref = row.objective, row.ref
    if needsCredit(self, row) then
      local targets = self:ObjectiveMarkerTarget(ref)
      if not ref and objective.label and objective.label ~= "" then
        -- Older guides can omit refs. Check the live slot and its name together.
        local name = liveKillName(step, objective) or objective.label
        targets = self:ObjectiveMarkerTarget({quest=row.quest.id, index=objective.index, name=name})
      end
      if targets and targets.item then
        addObjectiveLoot(byName, byId, targets, sources, tonumber(step.zone), planned)
        local items = self.ObjectiveMarkerItemDrops
        addLootMarkers(byName, byId, items and items[targets.item], sources)
        if direct and id and #rows == 1 and #(step.objectives or {}) <= 1 then
          addNpcMarker(byName, byId, step.kind, stepNpcName(step), id)
        end
      elseif direct and (id or not targets or not targets.kill) then
        addNpcMarker(byName, byId, step.kind, stepNpcName(step), id)
      elseif targets and targets.kill then
        addNpcMarker(byName, byId, "kill", targets.name, targets.kill)
      elseif step.kind == "kill" then
        local name = liveKillName(step, objective)
        if name then addNpcMarker(byName, byId, "kill", name, nil) end
      end
    end
  end
  return watchesBags
end

function QuestRelay:NpcMarkerIndex()
  local guide = self:GetGuide()
  if not guide then return nil end
  local step = self:CurrentStep()
  local stepId = step and step.id
  if self.NpcMarkerGuide == guide and self.NpcMarkerStepId == stepId and self.NpcMarkerCache then
    return self.NpcMarkerCache
  end
  local byName, byId = {}, {}
  local watchesBags
  if step and (step.kind == "kill" or step.kind == "collect" or step.kind == "use"
      or step.kind == "explore" or step.kind == "talk" or self:TracksDungeonQuests(step)) then
    watchesBags = indexQuestObjectives(self, step, byName, byId)
  end
  if self:IsHearthBindStep(step) then
    local id, name = self:StepNpc(step)
    addNpcMarker(byName, byId, "talk", name, id and id > 0 and id or nil)
  elseif step and (step.kind == "accept" or step.kind == "turnin" or step.kind == "talk") then
    local kind = step.kind
    if kind == "accept" and step.title and step.title:match("^Loot:") then
      kind = "kill"
    end
    local wanted = true
    local questId = tonumber(step.quest)
    if questId and questId > 0 then
      -- A finished quest must stop pointing at its NPC. Accept steps also stop
      -- once the quest is already in the log, and turn-in steps only point
      -- while the quest is actually there to hand in.
      if self:QuestTurnedIn(questId) then
        wanted = false
      elseif kind == "accept" and questInLog(questId) then
        wanted = false
      elseif kind == "turnin" and not questInLog(questId) then
        wanted = false
      end
    end
    if wanted then
      local name = stepNpcName(step)
      local id = tonumber(step.npc)
      addNpcMarker(byName, byId, kind, name, id and id > 0 and id or nil)
    end
  end
  self.NpcMarkerGuide = guide
  self.NpcMarkerStepId = stepId
  self.NpcMarkerCache = { byName = byName, byId = byId, watchesBags = watchesBags }
  return self.NpcMarkerCache
end

function QuestRelay:NpcMarkerKind(unit)
  if not QuestRelayDB or QuestRelayDB.settings.npcMarkers == false then return nil end
  local index = self:NpcMarkerIndex()
  if not index then return nil end
  local guid = safeUnitGuid(unit)
  if guid and (guid:match("^Player%-") or guid:match("^Pet%-")) then return nil end
  local id = npcIdFromGuid(guid)
  local entry = id and index.byId[id]
  if not entry then
    local name = safeUnitName(unit)
    entry = name and index.byName[name:lower()]
    if not entry or (id and entry.id) then return nil end
  end
  if entry.kind == "collect" and UnitCanAttack and not UnitCanAttack("player", unit)
      and not (UnitIsDead and UnitIsDead(unit)) then return nil end
  return entry.kind
end

function QuestRelay:ApplyNpcMarker(frame, kind)
  if not frame then return end
  local marker = frame.questRelayMarker
  if not kind then
    if marker then
      marker.glow:Hide()
      marker.diamond:Hide()
      marker.core:Hide()
    end
    return
  end
  if not marker then
    marker = {}
    local glow = frame:CreateTexture(nil, "ARTWORK")
    glow:SetTexture("Interface\\Buttons\\WHITE8X8")
    glow:SetSize(20, 20)
    glow:SetPoint("BOTTOM", frame, "TOP", 0, 7)
    glow:SetBlendMode("ADD")
    glow:SetVertexColor(MARKER_COLOR[1], MARKER_COLOR[2], MARKER_COLOR[3], 0.3)
    if glow.SetRotation then glow:SetRotation(math.pi / 4) end

    local diamond = frame:CreateTexture(nil, "OVERLAY")
    diamond:SetTexture("Interface\\Buttons\\WHITE8X8")
    diamond:SetSize(10, 10)
    diamond:SetPoint("CENTER", glow, "CENTER")
    diamond:SetVertexColor(MARKER_COLOR[1], MARKER_COLOR[2], MARKER_COLOR[3], 1)
    if diamond.SetRotation then diamond:SetRotation(math.pi / 4) end

    local core = frame:CreateTexture(nil, "OVERLAY")
    core:SetTexture("Interface\\Buttons\\WHITE8X8")
    core:SetSize(3.5, 3.5)
    core:SetPoint("CENTER", diamond, "CENTER")
    core:SetVertexColor(1, 1, 1, 0.95)
    if core.SetRotation then core:SetRotation(math.pi / 4) end

    marker.glow, marker.diamond, marker.core = glow, diamond, core
    frame.questRelayMarker = marker
  end
  marker.glow:Show()
  marker.diamond:Show()
  marker.core:Show()
end

function QuestRelay:UpdateNpcMarker(unit)
  local plate = nameplateFor(unit)
  if not plate then return end
  self:ApplyNpcMarker(plate, self:NpcMarkerKind(unit))
end

function QuestRelay:RefreshNpcMarkers()
  if C_NamePlate and C_NamePlate.GetNamePlateForUnit then
    for index = 1, 40 do
      local unit = "nameplate" .. index
      local plate = C_NamePlate.GetNamePlateForUnit(unit)
      if plate then self:ApplyNpcMarker(plate, self:NpcMarkerKind(unit)) end
    end
  end
  if _G.TargetFrame then
    self:ApplyNpcMarker(_G.TargetFrame, self:NpcMarkerKind("target"))
  end
end
