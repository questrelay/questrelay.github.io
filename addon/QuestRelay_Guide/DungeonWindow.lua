-- A searchable dungeon list and a live checklist. Each pane scrolls independently.
local catalog = QuestRelay.DungeonData.dungeons
local sections = {
  {name="In quest log", color={0.51, 0.82, 0.68}},
  {name="Pick up", color={0.96, 0.78, 0.42}},
  {name="Locked", color={0.69, 0.75, 0.86}},
  {name="Turned in", color={0.62, 0.74, 0.71}},
}

local function fill(parent, layer, r, g, b, alpha)
  local texture = parent:CreateTexture(nil, layer)
  texture:SetTexture("Interface\\Buttons\\WHITE8X8")
  texture:SetVertexColor(r, g, b, alpha)
  return texture
end

local function label(parent, font, r, g, b)
  local text = parent:CreateFontString(nil, "OVERLAY", font)
  text:SetJustifyH("LEFT")
  text:SetTextColor(r, g, b)
  return text
end

local function range(name)
  local d = catalog[name]
  if d.maxLevel and d.maxLevel > d.level then return d.level .. "-" .. d.maxLevel end
  return tostring(d.level)
end

local function scrollPane(parent, top)
  local scroll = CreateFrame("ScrollFrame", nil, parent, "UIPanelScrollFrameTemplate")
  scroll:SetPoint("TOPLEFT", 8, -top)
  scroll:SetPoint("BOTTOMRIGHT", -27, 10)
  local body = CreateFrame("Frame", nil, scroll)
  body:SetSize(1, 1)
  scroll:SetScrollChild(body)
  return scroll, body
end

local function place(row, y, width, height)
  row:ClearAllPoints()
  row:SetPoint("TOPLEFT", 0, -y)
  row:SetSize(width, height)
  row:Show()
end

local function finish(rows, used, scroll, body, height)
  for i=used+1,#rows do rows[i]:Hide() end
  body:SetHeight(math.max(1, height))
  scroll:UpdateScrollChildRect()
  local offset = scroll:GetVerticalScroll()
  local limit = scroll:GetVerticalScrollRange()
  if offset > limit then scroll:SetVerticalScroll(limit) end
end

local function clearFocus(f)
  if f.search.ClearFocus then f.search:ClearFocus() end
end

local function showPanes(f)
  f.sidebar:SetShown(not f.compact or f.picking)
  f.content:SetShown(not f.compact or not f.picking)
  f.back:SetShown(f.compact and not f.picking)
  f.divider:SetShown(not f.compact)
end

local function layout(f)
  local availableW = math.max(1, UIParent:GetWidth()-16)
  local availableH = math.max(1, UIParent:GetHeight()-16)
  local scale = math.min(1,availableW/336,availableH/368)
  local width,height = math.min(1170,availableW/scale),math.min(516,availableH/scale)
  f.compact = width < 910
  f.stacked = width < 612
  f:SetScale(scale)
  f:SetSize(width,height)
  local bodyHeight = height-49
  local gutter = 6
  local mapWidth = f.stacked and width-12 or math.floor(width*(f.compact and 0.46 or 0.37))
  local mapHeight = f.stacked and math.floor(bodyHeight*0.44) or bodyHeight
  local contentHeight = f.stacked and bodyHeight-mapHeight-gutter or bodyHeight
  local listWidth = f.stacked and width-12 or width-mapWidth-12-gutter
  local side = f.compact and listWidth or math.floor(width*0.19)
  local content = f.compact and listWidth or listWidth-side-gutter
  local listTop = f.stacked and 43+mapHeight+gutter or 43
  f.sidebar:ClearAllPoints()
  f.sidebar:SetPoint("TOPLEFT",6,-listTop)
  f.sidebar:SetSize(side,contentHeight)
  f.content:ClearAllPoints()
  f.content:SetPoint("TOPLEFT",f.compact and 6 or side+6+gutter,-listTop)
  f.content:SetSize(content,contentHeight)
  f.divider:ClearAllPoints()
  f.divider:SetPoint("TOPLEFT",side+6,-43)
  f.divider:SetSize(1,bodyHeight)
  f.mapPane:ClearAllPoints()
  f.mapPane:SetPoint("TOPLEFT",f.stacked and 6 or width-6-mapWidth,-43)
  f.mapPane:SetSize(mapWidth,mapHeight)
  f.pickerBody:SetWidth(side-35)
  f.body:SetWidth(content-35)
  f.title:SetWidth(content-28)
  showPanes(f)
end

local function choose(f, name)
  if not name then return end
  if f.dungeon ~= name then
    f.dungeon = name
    f.openQuests = {}
    f.selectedQuest,f.selectedEnd=nil,nil
    f.scroll:SetVerticalScroll(0)
  end
  f.picking = false
  clearFocus(f)
  showPanes(f)
  QuestRelay:DrawDungeonPicker(true)
  QuestRelay:DrawDungeonChecklist()
end

local function createChoice(f)
  local row = CreateFrame("Button",nil,f.pickerBody)
  row.selection = fill(row,"BACKGROUND",0.83,0.68,0.36,0.16)
  row.selection:SetAllPoints()
  row.accent = fill(row,"ARTWORK",0.94,0.76,0.4,1)
  row.accent:SetPoint("TOPLEFT",0,-2)
  row.accent:SetPoint("BOTTOMLEFT",0,2)
  row.accent:SetWidth(3)
  fill(row,"HIGHLIGHT",0.85,0.89,1,0.10):SetAllPoints()
  row.label = label(row,"GameFontHighlight",0.86,0.89,0.94)
  row.label:SetPoint("LEFT",9,0)
  row.level = label(row,"GameFontHighlightSmall",0.69,0.74,0.82)
  row.level:SetPoint("RIGHT",-5,0)
  row:SetScript("OnClick",function(button) choose(f,button.choice) end)
  return row
end

function QuestRelay:DrawDungeonPicker(reveal)
  local f = self.DungeonWindow
  local query = f.search:GetText() or ""
  local names = self:SearchDungeons(query)
  local width, y = f.pickerBody:GetWidth(), 0
  local first, last
  for i,name in ipairs(names) do
    local row = f.choices[i] or createChoice(f)
    f.choices[i], row.choice = row, name
    local selected = name == f.dungeon
    row.selection:SetShown(selected)
    row.accent:SetShown(selected)
    row.label:SetWidth(width-58)
    row.label:SetText(name)
    if selected then row.label:SetTextColor(1,0.86,0.57) else row.label:SetTextColor(0.86,0.89,0.94) end
    row.level:SetText(range(name))
    local h = math.max(27,row.label:GetStringHeight()+10)
    place(row,y,width,h)
    if selected then first,last=y,y+h end
    y=y+h+1
  end
  finish(f.choices,#names,f.pickerScroll,f.pickerBody,y)
  f.empty:SetShown(#names == 0)
  f.placeholder:SetShown(query == "")
  f.clear:SetShown(query ~= "")
  if reveal and first then
    local offset = f.pickerScroll:GetVerticalScroll()
    local viewport = f.sidebar:GetHeight()-54
    if first < offset then f.pickerScroll:SetVerticalScroll(first)
    elseif last > offset+viewport then f.pickerScroll:SetVerticalScroll(last-viewport) end
  end
end

local function createQuestRow(f)
  local row = CreateFrame("Button",nil,f.body)
  row.band = fill(row,"BACKGROUND",0.20,0.25,0.34,0.59)
  row.band:SetAllPoints()
  row.hover = fill(row,"HIGHLIGHT",0.8,0.85,1,0.08)
  row.hover:SetAllPoints()
  row.mark = label(row,"GameFontNormal",0.90,0.80,0.62)
  row.mark:SetPoint("RIGHT",-6,0)
  row.count = label(row,"GameFontHighlightSmall",0.79,0.83,0.89)
  row.count:SetPoint("RIGHT",-26,0)
  row.label = label(row,"GameFontHighlight",0.94,0.95,0.98)
  row.detail = label(row,"GameFontHighlightSmall",0.74,0.80,0.88)
  row:SetScript("OnClick",function(button)
    if button.status then
      f.groups[button.status] = not f.groups[button.status]
      if not f.groups[button.status] and f.selectedEntry and f.selectedEntry.status==button.status then
        f.selectedQuest,f.selectedEnd=nil,nil
      end
    elseif button.quest then
      local opening=not f.openQuests[button.quest] or f.selectedQuest~=button.quest
      f.openQuests[button.quest]=opening
      f.selectedQuest,f.selectedEnd=opening and button.quest or nil,nil
    elseif button.endpoint then
      f.selectedQuest,f.selectedEnd=button.entryId,button.endpoint
    else return end
    QuestRelay:DrawDungeonChecklist()
  end)
  return row
end

local function objectives(self, entry)
  local logIndex
  for i=1,self:QuestLogCount() do
    local q=self:QuestLogInfo(i)
    if q and not q.isHeader and q.questID==entry.id then logIndex=i; break end
  end
  local result = {}
  for _,q in ipairs(self:QuestObjectives(entry.id, logIndex)) do
    local text = q.text
    if q.have and q.need and q.need > 0 and not text:find("%d+%s*/%s*%d+") then
      text = text .. "  " .. q.have .. "/" .. q.need
    elseif q.done and not text:find("%d+%s*/%s*%d+") then
      text = text .. "  (done)"
    end
    result[#result+1] = text
  end
  return #result>0 and table.concat(result,"\n") or "No objective details in the quest log."
end

local contactTypes = {npc="NPC", object="Object", item="Quest item"}
local function showContact(row, width, entry, role, endpoint)
  local contact=entry[endpoint]
  row.role,row.endpoint,row.entryId=role,endpoint,entry.id
  row:EnableMouse(true)
  row.band:Hide()
  row.count:SetText("")
  row.mark:SetText("")
  local target, mapLabel=QuestRelay:DungeonContactTarget(contact,role)
  local parts={}
  if contact then
    parts[1]=contactTypes[contact.kind] or "Quest contact"
    if contact.useItem then
      parts[#parts+1]="Use " .. contact.useItem
    elseif contact.kind=="item" then
      if entry.carried then parts[#parts+1]="In your bags" end
      if contact.sourceName then parts[#parts+1]="From " .. contact.sourceName end
    end
    if not contact.useItem then
      parts[#parts+1]=QuestRelay:DungeonContactLocation(contact) or "Location unknown"
    end
    if contact.instruction then parts[#parts+1]=contact.instruction end
  end
  if target then
    if not row.mapButton then
      local button=CreateFrame("Button",nil,row,"UIPanelButtonTemplate")
      row.mapButton=button
      button:SetSize(73,21)
      button:SetPoint("TOPRIGHT",-3,-2)
      button:SetScript("OnClick",function(b)
        local parent=b:GetParent()
        local f=QuestRelay.DungeonWindow
        f.selectedQuest,f.selectedEnd=parent.entryId,parent.endpoint
        QuestRelay:DrawDungeonChecklist()
      end)
    end
    local button=row.mapButton
    button.contact=target
    button:SetText(mapLabel)
    button:Show()
  end
  local textWidth=math.max(32,width-32-(target and 78 or 0))
  row.label:SetFontObject("GameFontHighlightSmall")
  row.label:SetTextColor(0.99,0.86,0.62)
  row.label:SetPoint("TOPLEFT",23,-4)
  row.label:SetWidth(textWidth)
  row.label:SetText(role .. "  -  " .. (contact and contact.name or "Contact unknown"))
  local h=math.max(13,row.label:GetStringHeight())+5
  row.detail:SetPoint("TOPLEFT",23,-h)
  row.detail:SetWidth(textWidth)
  row.detail:SetText(table.concat(parts,"  -  "))
  return math.max(target and 25 or 1,h + (#parts>0 and row.detail:GetStringHeight()+2 or 0)+4)
end

local function drawPreview(self,f,entry)
  if not entry then f.selectedQuest,f.selectedEnd=nil,nil end
  f.selectedEntry=entry
  local model=self:DungeonPreviewModel(f.dungeon,entry,f.selectedEnd)
  f.previewModel=model
  local shared=entry and self:SameDungeonContact(entry.start,entry.finish)
  local tabs=entry and not shared
  f.startTab:SetShown(tabs)
  f.finishTab:SetShown(tabs)
  f.startTab.line:SetShown(model.selectedEnd=="start")
  f.finishTab.line:SetShown(model.selectedEnd=="finish")
  local target,role
  if entry then
    local key=model.selectedEnd
    local endpointRole=shared and "Start and turn in" or (key=="finish" and "Turn in" or "Start")
    local location,_,pinRole=self:DungeonContactTarget(entry[key],endpointRole)
    target,role=location,pinRole
  end
  f.enlarge.contact,f.enlarge.role=target,role
  f.enlarge:SetShown(target~=nil)
  local bar=(tabs or target) and 28 or 0
  f.preview:SetSize(f.mapPane:GetWidth(),math.max(1,f.mapPane:GetHeight()-bar))
  self:DrawDungeonPreview(f.preview,model)
end

function QuestRelay:DrawDungeonChecklist()
  local f = self.DungeonWindow
  local name = f.dungeon
  f.title:SetText(name or "Select a dungeon")
  f.level:SetText(name and ("Recommended level " .. range(name)) or "")
  local titleHeight = math.max(19,f.title:GetStringHeight())
  f.level:ClearAllPoints()
  f.level:SetPoint("TOPLEFT",14,-15-titleHeight)
  f.scroll:ClearAllPoints()
  f.scroll:SetPoint("TOPLEFT",8,-39-titleHeight)
  f.scroll:SetPoint("BOTTOMRIGHT",-27,10)
  local entries = name and self:DungeonChecklist(name) or {}
  local grouped,selected = {},nil
  for _,entry in ipairs(entries) do
    if entry.id==f.selectedQuest then selected=entry end
    local group = grouped[entry.status]
    if not group then group={}; grouped[entry.status]=group end
    group[#group+1]=entry
  end
  local used,y,width = 0,0,f.body:GetWidth()
  local function nextRow()
    used=used+1
    local row = f.rows[used] or createQuestRow(f)
    f.rows[used]=row
    row.label:ClearAllPoints()
    row.detail:ClearAllPoints()
    row.role,row.status,row.quest,row.endpoint,row.entryId=nil,nil,nil,nil,nil
    if row.mapButton then
      row.mapButton:Hide()
      row.mapButton.contact=nil
    end
    return row
  end
  local function addContact(entry,role,endpoint)
    local row=nextRow()
    local height=showContact(row,width,entry,role,endpoint)
    place(row,y,width,height)
    y=y+height
  end
  for _,section in ipairs(sections) do
    local list = grouped[section.name]
    if list then
      local header = nextRow()
      local expanded = f.groups[section.name]
      header.status,header.quest = section.name,nil
      header.band:Show()
      header:EnableMouse(true)
      header.label:SetPoint("LEFT",9,0)
      header.label:SetWidth(width-65)
      header.label:SetFontObject("GameFontNormal")
      header.label:SetTextColor(unpack(section.color))
      header.label:SetText(section.name)
      header.mark:SetText(expanded and "-" or "+")
      header.count:SetText(tostring(#list))
      header.detail:SetText("")
      place(header,y,width,25)
      y=y+26
      if expanded then
        for _,entry in ipairs(list) do
          local row=nextRow()
          local held=section.name=="In quest log"
          local open=f.openQuests[entry.id]
          row.quest=entry.id
          row.band:Hide()
          row:EnableMouse(true)
          row.count:SetText("")
          row.mark:SetText(open and "-" or "+")
          row.label:SetFontObject("GameFontHighlight")
          if entry==selected then row.label:SetTextColor(1,0.86,0.59)
          else row.label:SetTextColor(0.92,0.94,0.97) end
          row.label:SetWidth(width-34)
          row.label:SetPoint("TOPLEFT",11,-4)
          row.label:SetText(entry.name)
          local h=math.max(14,row.label:GetStringHeight())+5
          local detail = entry.detail
          if open then
            if held then detail=objectives(self,entry)
            elseif entry.status~="Locked" then detail=nil end
            if entry.instructions then
              local directions=table.concat(entry.instructions,"\n")
              detail=detail and (detail .. "\n" .. directions) or directions
            end
          end
          row.detail:SetText(detail or "")
          row.detail:SetWidth(width-19)
          row.detail:SetPoint("TOPLEFT",11,-h)
          if detail then h=h+math.max(12,row.detail:GetStringHeight())+1 end
          place(row,y,width,h+4)
          y=y+h+4
          if open then
            if self:SameDungeonContact(entry.start,entry.finish) then
              addContact(entry,"Start and turn in","start")
            else
              addContact(entry,"Start","start")
              addContact(entry,"Turn in","finish")
            end
          end
        end
      end
      y=y+5
    end
  end
  finish(f.rows,used,f.scroll,f.body,y)
  f.noQuests:SetShown(name ~= nil and #entries==0)
  drawPreview(self,f,selected)
end

local function createWindow(self)
  local f = CreateFrame("Frame","QuestRelayDungeonChecklist",UIParent,BackdropTemplateMixin and "BackdropTemplate")
  self.DungeonWindow = f
  f.rows,f.choices,f.openQuests = {},{},{}
  f.groups = {["In quest log"]=true,["Pick up"]=true}
  f:SetPoint("CENTER")
  f:SetFrameStrata("DIALOG")
  f:SetClampedToScreen(true)
  f:EnableMouse(true)
  f:SetMovable(true)
  f:RegisterForDrag("LeftButton")
  f:SetScript("OnDragStart",f.StartMoving)
  f:SetScript("OnDragStop",f.StopMovingOrSizing)
  fill(f,"BACKGROUND",0.028,0.042,0.07,0.98):SetAllPoints()
  if f.SetBackdrop then
    f:SetBackdrop({edgeFile="Interface\\Tooltips\\UI-Tooltip-Border",edgeSize=13})
    f:SetBackdropBorderColor(0.60,0.48,0.28,1)
  end
  local heading=label(f,"GameFontNormal",0.96,0.80,0.49)
  heading:SetText("Dungeon readiness")
  heading:SetPoint("TOPLEFT",16,-15)
  local rule=fill(f,"ARTWORK",0.62,0.51,0.32,0.5)
  rule:SetPoint("TOPLEFT",6,-42)
  rule:SetPoint("TOPRIGHT",-6,-42)
  rule:SetHeight(1)
  local close=CreateFrame("Button",nil,f,"UIPanelCloseButton")
  close:SetPoint("TOPRIGHT",-3,-5)
  close:SetScript("OnClick",function() f:Hide() end)
  f.back=CreateFrame("Button",nil,f,"UIPanelButtonTemplate")
  f.back:SetPoint("TOPRIGHT",-36,-9)
  f.back:SetSize(91,24)
  f.back:SetText("Dungeons")
  f.back:SetScript("OnClick",function() f.picking=true; showPanes(f); self:DrawDungeonPicker(true) end)
  f.sidebar=CreateFrame("Frame",nil,f)
  fill(f.sidebar,"BACKGROUND",0.10,0.13,0.19,0.80):SetAllPoints()
  f.content=CreateFrame("Frame",nil,f)
  f.mapPane=CreateFrame("Frame",nil,f)
  f.preview=self:CreateDungeonPreview(f.mapPane)
  f.preview:SetPoint("TOPLEFT")
  local function endpointTab(key,caption,x)
    local tab=CreateFrame("Button",nil,f.mapPane,"UIPanelButtonTemplate")
    tab:SetSize(61,22)
    tab:SetPoint("BOTTOMLEFT",x,2)
    tab:SetText(caption)
    tab.line=fill(tab,"OVERLAY",0.97,0.78,0.43,1)
    tab.line:SetHeight(2)
    tab.line:SetPoint("BOTTOMLEFT",4,1)
    tab.line:SetPoint("BOTTOMRIGHT",-4,1)
    tab:SetScript("OnClick",function()
      f.selectedEnd=key
      drawPreview(self,f,f.selectedEntry)
    end)
    return tab
  end
  f.startTab=endpointTab("start","Start",4)
  f.finishTab=endpointTab("finish","Turn in",68)
  f.enlarge=CreateFrame("Button",nil,f.mapPane,"UIPanelButtonTemplate")
  f.enlarge:SetPoint("BOTTOMRIGHT",-4,2)
  f.enlarge:SetSize(84,22)
  f.enlarge:SetText("Enlarge map")
  f.enlarge:SetScript("OnClick",function(b)
    if b.contact and not self:ShowDungeonContactOnMap(b.contact,f.previewModel.title,b.role) then
      self:Print("Map unavailable for " .. b.contact.name .. " - " .. self:DungeonContactLocation(b.contact))
    end
  end)
  f.divider=fill(f,"ARTWORK",0.32,0.37,0.43,0.55)
  f.search=CreateFrame("EditBox",nil,f.sidebar,"InputBoxTemplate")
  f.search:SetPoint("TOPLEFT",15,-9)
  f.search:SetPoint("TOPRIGHT",-10,-9)
  f.search:SetHeight(25)
  f.search:SetTextInsets(4,22,0,0)
  f.search:SetAutoFocus(false)
  f.search:SetMaxLetters(64)
  f.placeholder=label(f.search,"GameFontHighlightSmall",0.72,0.76,0.82)
  f.placeholder:SetPoint("LEFT",5,0)
  f.placeholder:SetText("Find a dungeon")
  f.clear=CreateFrame("Button",nil,f.search)
  f.clear:SetSize(22,22)
  f.clear:SetPoint("RIGHT",-1,0)
  local clearMark=label(f.clear,"GameFontHighlightSmall",0.86,0.89,0.96)
  clearMark:SetText("X")
  clearMark:SetPoint("CENTER")
  f.clear:SetScript("OnClick",function() f.search:SetText(""); f.search:SetFocus() end)
  f.pickerScroll,f.pickerBody=scrollPane(f.sidebar,44)
  f.empty=label(f.sidebar,"GameFontHighlightSmall",0.78,0.83,0.90)
  f.empty:SetPoint("TOPLEFT",14,-56)
  f.empty:SetText("No matching dungeons")
  f.title=label(f.content,"GameFontNormalLarge",1,0.88,0.63)
  f.title:SetPoint("TOPLEFT",14,-10)
  f.level=label(f.content,"GameFontHighlightSmall",0.73,0.79,0.86)
  f.scroll,f.body=scrollPane(f.content,58)
  f.noQuests=label(f.content,"GameFontHighlightSmall",0.78,0.83,0.90)
  f.noQuests:SetPoint("TOPLEFT",f.scroll,"TOPLEFT",5,-4)
  f.noQuests:SetText("No dungeon quests for this character.")
  f.search:SetScript("OnTextChanged",function()
    f.pickerScroll:SetVerticalScroll(0)
    self:DrawDungeonPicker()
  end)
  f.search:SetScript("OnEnterPressed",function()
    local row=f.choices[1]
    if row and row:IsShown() then choose(f,row.choice) end
  end)
  f.search:SetScript("OnEscapePressed",function() clearFocus(f) end)
  f:SetScript("OnHide",function() clearFocus(f) end)
  for _,event in ipairs({"QUEST_LOG_UPDATE","QUEST_TURNED_IN","PLAYER_LEVEL_UP","ZONE_CHANGED_NEW_AREA",
    "PLAYER_STOPPED_MOVING","UPDATE_FACTION","SKILL_LINES_CHANGED","BAG_UPDATE_DELAYED","DISPLAY_SIZE_CHANGED","UI_SCALE_CHANGED"}) do
    pcall(f.RegisterEvent,f,event)
  end
  f:SetScript("OnEvent",function(_,event)
    if not f:IsShown() then return end
    if event=="DISPLAY_SIZE_CHANGED" or event=="UI_SCALE_CHANGED" then
      layout(f)
      self:DrawDungeonPicker(true)
    end
    f.dirty=true
  end)
  f:SetScript("OnUpdate",function(_,elapsed)
    if not f.dirty then return end
    f.elapsed=(f.elapsed or 0)+elapsed
    if f.elapsed >= 0.3 then
      f.elapsed,f.dirty=0,false
      self:DrawDungeonChecklist()
    end
  end)
  if UISpecialFrames then table.insert(UISpecialFrames,"QuestRelayDungeonChecklist") end
  return f
end

function QuestRelay:ShowDungeonChecklist(query)
  local name, filter
  if query and query ~= "" then
    name=self:FindDungeon(query)
    if not name then filter=query end
  elseif query ~= false then
    local wing=self.CurrentDungeonWing and self:CurrentDungeonWing()
    name=wing and self.InstanceDungeonNames[wing] or (GetInstanceInfo and self:FindDungeon((GetInstanceInfo())))
    if not name then
      local current=self:CurrentStep()
      local steps=self:Steps()
      for i=(current and self:StepIndex(current.id)) or 1,#steps do
        local step=steps[i]
        if step.kind=="dungeon" and not self:IsDone(step.id) then
          name=self:FindDungeon(self.InstanceDungeonNames and self.InstanceDungeonNames[step.dungeonId] or
            (step.title or ""):gsub("^Run ",""))
          if name then break end
        end
      end
    end
  end
  local f=self.DungeonWindow or createWindow(self)
  if not name and query~=false and not filter then name=f.dungeon end
  f.picking=not name
  if not name then
    local names=self:SearchDungeons(filter or "")
    if filter then name=names[1] end
    name=name or f.dungeon
    if not name then
      local level=UnitLevel("player") or 1
      for _,choice in ipairs(self:SearchDungeons("")) do
        if name and catalog[choice].level>level then break end
        name=choice
      end
    end
  end
  if f.dungeon~=name then f.openQuests={}; f.selectedQuest,f.selectedEnd=nil,nil end
  f.dungeon=name
  layout(f)
  f:Show()
  f.search:SetText(filter or "")
  self:DrawDungeonPicker(true)
  self:DrawDungeonChecklist()
  f.scroll:SetVerticalScroll(0)
  if f.Raise then f:Raise() end
end
