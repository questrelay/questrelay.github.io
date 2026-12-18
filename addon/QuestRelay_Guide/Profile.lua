-- Quest Relay guide addon: character profile export.
-- The app reads QuestRelayProfileJSON from SavedVariables.

local RACE_IDS = {
  Human = 1, Orc = 2, Dwarf = 3, ["Night Elf"] = 4, Undead = 5,
  Tauren = 6, Gnome = 7, Troll = 8,
  ["High Order Skyborne"] = 95, ["Windshaper Skyborne"] = 96,
}

local CLASS_IDS = {
  WARRIOR = 1, PALADIN = 2, HUNTER = 3, ROGUE = 4, PRIEST = 5,
  SHAMAN = 7, MAGE = 8, WARLOCK = 9, DRUID = 11,
}

local PROFESSION_IDS = {
  alchemy = 171, blacksmithing = 164, enchanting = 333, engineering = 202,
  herbalism = 182, inscription = 773, jewelcrafting = 755, leatherworking = 165,
  mining = 186, skinning = 393, tailoring = 197, cooking = 185, fishing = 356,
  ["first aid"] = 129, lockpicking = 633,
}

local function jsonString(value)
  if value == nil then return "null" end
  value = tostring(value)
  value = value:gsub("\\", "\\\\")
  value = value:gsub('"', '\\"')
  value = value:gsub("\n", "\\n")
  value = value:gsub("\r", "\\r")
  value = value:gsub("\t", "\\t")
  value = value:gsub("[%z\1-\31]", function(c)
    return string.format("\\u%04x", string.byte(c))
  end)
  return '"' .. value .. '"'
end

function QuestRelay:RaceID()
  local race, file, raceID = UnitRace("player")
  if raceID and raceID > 0 then return raceID end
  if RACE_IDS[race] then return RACE_IDS[race] end
  if file == "Skyborne" and UnitFactionGroup then
    local side = UnitFactionGroup("player")
    if side == "Alliance" then return 95 end
    if side == "Horde" then return 96 end
  end
  return 0
end

function QuestRelay:ClassID()
  local _, classFile, classID = UnitClass("player")
  return classID or CLASS_IDS[classFile] or 0
end

function QuestRelay:GuideExportProgress(guide)
  local state = self:State()
  if not state then return end
  local done = {}
  for _, step in ipairs(guide.steps or {}) do
    if state.done[step.id] == true then done[#done + 1] = jsonString(step.id) end
  end
  local fields = { '"completed":[' .. table.concat(done, ",") .. ']' }
  local capturedAt = date and date("!%Y-%m-%dT%H:%M:%SZ")
  if capturedAt then fields[#fields + 1] = '"capturedAt":' .. jsonString(capturedAt) end
  local step = self:CurrentStep()
  if step then fields[#fields + 1] = '"currentStepId":' .. jsonString(step.id) end
  if not guide.plannerSnapshot then
    local summary = {}
    if guide.minutes then summary[#summary + 1] = '"estimatedMinutes":' .. guide.minutes end
    if guide.quests then summary[#summary + 1] = '"questCount":' .. guide.quests end
    if #summary > 0 then fields[#fields + 1] = '"summary":{' .. table.concat(summary, ",") .. '}' end
  end
  local name = UnitName and UnitName("player")
  local race = UnitRace and self:RaceID()
  local class = UnitClass and self:ClassID()
  local level = UnitLevel and UnitLevel("player")
  if name and race and race > 0 and class and class > 0 and level and level > 0 then
    local identity = { '"name":' .. jsonString(name), '"race":' .. race, '"class":' .. class, '"level":' .. level }
    local guid = self:PlayerGuid()
    if guid then identity[#identity + 1] = '"playerGuid":' .. jsonString(guid) end
    local realm = GetRealmName and GetRealmName()
    local xp = UnitXP and UnitXP("player")
    if realm then identity[#identity + 1] = '"realm":' .. jsonString(realm) end
    if xp then identity[#identity + 1] = '"xp":' .. xp end
    fields[#fields + 1] = '"identity":{' .. table.concat(identity, ",") .. '}'
  end
  -- Tilde separates fields in QR1, even when it belongs to a JSON string.
  return ("{" .. table.concat(fields, ",") .. "}"):gsub("~", "\\u007e")
end

function QuestRelay:CompletedQuestIds()
  local out = {}
  local seen = {}

  local function add(id)
    id = tonumber(id)
    if id and id > 0 and not seen[id] then
      seen[id] = true
      out[#out + 1] = id
    end
  end

  -- Forever and retail expose the whole history as a list of quest IDs. This is the
  -- only way to know about quests finished before the addon was installed.
  if C_QuestLog and C_QuestLog.GetAllCompletedQuestIDs then
    local ok, ids = pcall(C_QuestLog.GetAllCompletedQuestIDs)
    if ok and type(ids) == "table" then
      for key, value in pairs(ids) do
        if type(value) == "number" then add(value)
        elseif value and type(key) == "number" then add(key) end
      end
    end
  end

  -- Classic Era fills a table keyed by quest ID; some builds return the table instead.
  if #out == 0 and GetQuestsCompleted then
    local filled = {}
    local ok = pcall(GetQuestsCompleted, filled)
    if ok then
      for id, done in pairs(filled) do
        if done then add(id) end
      end
    end
    if #out == 0 then
      local ok2, value = pcall(GetQuestsCompleted)
      if ok2 and type(value) == "table" then
        for id, done in pairs(value) do
          if done then add(id) end
        end
      end
    end
  end

  -- The old account-wide fallback has no ownership information.
  local key = self:ObservationKey()
  local observed = key and QuestRelayDB.completedQuestsByCharacter and QuestRelayDB.completedQuestsByCharacter[key]
  for id in pairs(observed or {}) do
    add(id)
  end

  table.sort(out)
  return out
end

-- Legacy GetQuestLogTimeLeft can ignore its argument and return the selected
-- quest's timer. Blizzard's Classic timer buttons map each timer to a log slot.
local function questTimers()
  local byId, bySlot = {}, {}
  if C_QuestLog and C_QuestLog.GetQuestTimers then
    local ok, timers = pcall(C_QuestLog.GetQuestTimers)
    if ok and type(timers) == "table" then
      for _, t in ipairs(timers) do
        if type(t.questID) == "number" and type(t.questTimer) == "number" and t.questTimer >= 0 then
          byId[t.questID] = math.floor(t.questTimer)
        end
      end
    end
  end
  if GetQuestTimers and GetQuestIndexForTimer then
    local ok, timers = pcall(function() return {GetQuestTimers()} end)
    if ok then
      for i, seconds in ipairs(timers) do
        local mapped, slot = pcall(GetQuestIndexForTimer, i)
        if mapped and type(slot) == "number" and slot > 0 and type(seconds) == "number" and seconds >= 0 then
          bySlot[slot] = math.floor(seconds)
        end
      end
    end
  end
  return byId, bySlot
end

local function questTimeLeft(questId, index, byId, bySlot)
  if byId[questId] ~= nil then return byId[questId] end
  if bySlot[index] ~= nil then return bySlot[index] end
  if questId and C_QuestLog and C_QuestLog.GetTimeAllowed then
    local ok, total, elapsed = pcall(C_QuestLog.GetTimeAllowed, questId)
    if ok and type(total) == "number" and total > 0 and type(elapsed) == "number" and elapsed >= 0 then
      return math.max(0, math.floor(total - elapsed))
    end
  end
  if GetQuestLogTimeLeft and GetQuestLogSelection then
    local selected, slot = pcall(GetQuestLogSelection)
    if not selected or slot ~= index then return end
    local ok, seconds = pcall(GetQuestLogTimeLeft)
    if not ok or seconds == nil then ok, seconds = pcall(GetQuestLogTimeLeft, index) end
    if ok and type(seconds) == "number" and seconds > 0 then return math.floor(seconds) end
  end
end

-- Boarding can separate an escort or spend a timed quest's remaining window.
local function activeTravelRestriction(self)
  local byId, bySlot = questTimers()
  if next(byId) or next(bySlot) then return true end
  for index = 1, self:QuestLogCount() do
    local info = self:QuestLogInfo(index)
    if info and not info.isHeader and not self:QuestFailed(info, index) then
      local id = info.questID
      if not id or id <= 0 then return true end
      if questTimeLeft(id, index, byId, bySlot) then return true end
      local restriction = self.FlightShortcutRestrictions and self.FlightShortcutRestrictions[id]
      if restriction == "timed" or (restriction == "escort" and not self:QuestReadyForTurnIn(id, info, index)) then return true end
    end
  end
  return false
end

function QuestRelay:HasActiveTravelRestriction()
  if self.flightTravelRestricted == nil then self.flightTravelRestricted = activeTravelRestriction(self) end
  return self.flightTravelRestricted
end

function QuestRelay:QuestLog()
  local out = {}
  local byId, bySlot = questTimers()
  for index = 1, self:QuestLogCount() do
    local info = self:QuestLogInfo(index)
    if info and not info.isHeader and info.title then
      local title = info.title
      local questId = info.questID
      local failed = self:QuestFailed(info, index)
      local objectives = {}
      local liveRows = self:QuestObjectives(questId, index)
      for _, objective in ipairs(liveRows) do
        objectives[#objectives + 1] = { text = objective.text, done = objective.done }
      end
      local seconds = questTimeLeft(questId, index, byId, bySlot)
      out[#out + 1] = {
        title = title,
        questId = questId,
        failed = failed or nil,
        readyForTurnIn = not failed and self:QuestReadyForTurnIn(questId, info, index, liveRows),
        timeLeftSeconds = seconds,
        timeLeftVerified = seconds ~= nil or nil,
        objectives = objectives,
      }
    end
  end
  return out
end

function QuestRelay:Professions()
  local out, byName, byID, ids = {}, {}, {}, {}
  for name, id in pairs(PROFESSION_IDS) do
    ids[name] = id
    local localized = _G[name:upper():gsub(" ", "_")]
    if type(localized) == "string" then ids[localized:lower()] = id end
  end
  -- The class skill in the Skills panel has a different localized name than
  -- the Pick Lock spell. Use the localized skill line when the API exists.
  local rogue = UnitClass and select(2, UnitClass("player")) == "ROGUE"
  if rogue and C_TradeSkillUI and C_TradeSkillUI.GetTradeSkillDisplayName then
    local ok, name = pcall(C_TradeSkillUI.GetTradeSkillDisplayName, 633)
    if ok and type(name) == "string" and name ~= "" then ids[name:lower()] = 633 end
  end
  local function add(name, rank, maxRank, id, bonus)
    if type(name) ~= "string" or name == "" then return end
    local key = name:lower()
    id = tonumber(id)
    if not id or id <= 0 then id = ids[key] end
    local row = byName[key] or (id and byID[id])
    if not row then
      row = { id = id or 0, name = name }
      out[#out + 1] = row
    end
    byName[key] = row
    if id then row.id = id; byID[id] = row end
    row.skill = row.skill or tonumber(rank)
    row.max = row.max or tonumber(maxRank)
    -- Both APIs describe the same active modifier. Prefer the profession API
    -- when it supplied a number (including zero), then fill any missing value.
    row.bonus = row.bonus or tonumber(bonus)
  end

  -- Forever returns the profession indices as several values, not a table. The
  -- table constructor keeps all of them; some clients return a table instead.
  if GetProfessions and GetProfessionInfo then
    local ok, list = pcall(function() return { GetProfessions() } end)
    if ok and type(list) == "table" then
      if #list == 1 and type(list[1]) == "table" then list = list[1] end
      for _, index in pairs(list) do
        if index ~= nil then
          local infoOk, name, _, rank, maxRank, _, _, id, bonus = pcall(GetProfessionInfo, index)
          if infoOk then add(name, rank, maxRank, id, bonus) end
        end
      end
    end
  end

  -- Some clients expose a partial profession list or omit modifiers there.
  -- Expanding from the bottom preserves the original header indices.
  if GetNumSkillLines and GetSkillLineInfo then
    local professionHeader = _G.PROFESSIONS or "Professions"
    local secondaryHeader = _G.SECONDARY_SKILLS or "Secondary Skills"
    local opened = {}
    local function count()
      local ok, n = pcall(GetNumSkillLines)
      return ok and tonumber(n) or 0
    end
    if ExpandSkillHeader and CollapseSkillHeader then
      for index = count(), 1, -1 do
        local ok, name, header, expanded = pcall(GetSkillLineInfo, index)
        if ok and header and not expanded and (rogue or name == professionHeader or name == secondaryHeader)
          and pcall(ExpandSkillHeader, index) then opened[#opened + 1] = index end
      end
    end
    local category
    for index = 1, count() do
      -- Field five is pending training points. Field six is the skill modifier.
      local infoOk, name, isHeader, _, rank, _, bonus, maxRank = pcall(GetSkillLineInfo, index)
      local key = type(name) == "string" and name:lower() or nil
      if infoOk then
        if isHeader then
          category = name
        elseif key and (category == professionHeader or category == secondaryHeader or ids[key] or byName[key]) then
          add(name, rank, maxRank, nil, bonus)
        end
      end
    end
    for index = #opened, 1, -1 do pcall(CollapseSkillHeader, opened[index]) end
  end
  return out
end

-- Saved so a failed export can be inspected from the app or the log.
function QuestRelay:SkillDebug()
  local out = { api = {}, lines = {}, professions = {} }
  if GetProfessions then
    local ok, a, b, c, d, e, f = pcall(GetProfessions)
    out.api.professionsOk = ok and true or false
    out.api.professionsValues = { tostring(a), tostring(b), tostring(c), tostring(d), tostring(e), tostring(f) }
  else
    out.api.professionsOk = false
  end
  if GetNumSkillLines and GetSkillLineInfo then
    local ok, count = pcall(GetNumSkillLines)
    count = ok and tonumber(count) or 0
    out.api.skillLineCount = count
    for index = 1, count do
      local rowOk, name, isHeader, isExpanded, rank, _, _, maxRank = pcall(GetSkillLineInfo, index)
      out.lines[#out.lines + 1] = {
        index = index,
        ok = rowOk and true or false,
        name = tostring(name),
        header = isHeader and true or false,
        expanded = isExpanded and true or false,
        rank = tostring(rank),
        max = tostring(maxRank),
      }
    end
  else
    out.api.skillLineCount = 0
  end
  out.professions = self:Professions()
  return out
end

-- Do not toggle headers. Forever can fire a CVar callback during the read,
-- including while the client is still loading the reputation pane.
function QuestRelay:Reputations()
  local out, seen = {}, {}
  local countFn, rowFn
  if C_Reputation and C_Reputation.GetNumFactions and C_Reputation.GetFactionDataByIndex then
    countFn = C_Reputation.GetNumFactions
    rowFn = function(index) return self:ReadFactionRow(C_Reputation.GetFactionDataByIndex, nil, index) end
  elseif GetNumFactions and GetFactionInfo then
    countFn = GetNumFactions
    rowFn = function(index) return self:ReadFactionRow(nil, GetFactionInfo, index) end
  end
  local function factionCount()
    if not countFn then return 0 end
    local ok, value = pcall(countFn)
    return ok and tonumber(value) or 0
  end

  local function record(row, id)
    if not id or id <= 0 or seen[id] or not self:FactionHasStanding(row, id) then return end
    local rank = row.reaction
    if type(rank) ~= "number" or (issecretvalue and issecretvalue(rank)) or rank < 1 or rank > 8 then return end
    seen[id] = true
    out[#out + 1] = {
      id = id, name = row.name or ("Faction " .. tostring(id)), standing = rank,
      value = math.floor(row.currentStanding), min = math.floor(tonumber(row.currentReactionThreshold) or 0),
      max = math.floor(tonumber(row.nextReactionThreshold) or 0), atWar = row.atWar and true or false,
    }
  end
  for index = 1, factionCount() do
    local row = rowFn(index)
    if row then record(row, row.factionID) end
  end
  -- Keep visible factions outside the planner catalog, then resolve hidden
  -- ones by ID using the same standing checks as live reputation progress.
  for id in pairs(self.DungeonData and self.DungeonData.factions or { [169] = true }) do
    if not seen[id] then record(self:FactionStandingByID(id), id) end
  end

  table.sort(out, function(a, b) return a.name < b.name end)
  return out
end

-- The player unit is not populated on the loading and logout screens: UnitLevel reports
-- 1, XP reports 0/0 and the map position is 0,0. Writing a profile then would replace a
-- good one with a level 1 character, so only build it when the unit looks real.
function QuestRelay:PlayerReady()
  if UnitExists and not UnitExists("player") then return false end
  local name = UnitName and UnitName("player")
  if not name or name == "" then return false end
  local level = UnitLevel and UnitLevel("player") or 0
  if not level or level < 1 then return false end
  if level < 60 then
    local xpMax = UnitXPMax and UnitXPMax("player") or 0
    if not xpMax or xpMax <= 0 then return false end
  end
  return true
end

-- Reagent bags and the Classic keyring travel with the character. Only regular
-- bags can supply general-purpose space. An unreadable occupied slot invalidates the snapshot.
function QuestRelay:BagItems(countsOnly)
  local slots = C_Container and C_Container.GetContainerNumSlots or GetContainerNumSlots
  local modern = C_Container and C_Container.GetContainerItemInfo
  if not slots or (not modern and not GetContainerItemInfo) then return nil end
  local items, occupied = {}, not countsOnly and {} or nil
  local getFree = C_Container and C_Container.GetContainerNumFreeSlots or GetContainerNumFreeSlots
  local freeSlots = not countsOnly and getFree and 0 or nil
  local regularBags = NUM_BAG_SLOTS or 4
  local lastBag = NUM_TOTAL_EQUIPPED_BAG_SLOTS or (regularBags + (NUM_REAGENTBAG_SLOTS or 0))
  local bagIndex = Enum and Enum.BagIndex
  local reagentBag = bagIndex and bagIndex.ReagentBag
  -- Forever's carried reagent bag comes before its first character bank tab.
  if reagentBag == regularBags + 1 and bagIndex.CharacterBankTab_1 == reagentBag + 1 then
    lastBag = math.max(lastBag, reagentBag)
  end
  local keyring = (bagIndex and bagIndex.Keyring) or KEYRING_CONTAINER or (GetKeyRingSize and -2)
  local hasKeyring = type(keyring) == "number" and keyring < 0
  for index = 0, lastBag + (hasKeyring and 1 or 0) do
    local bag = index > lastBag and keyring or index
    local count = slots(bag)
    if not count or (bag == 0 and count == 0) then return nil end
    if freeSlots and index <= regularBags and bag ~= reagentBag and count > 0 then
      local ok, free, family = pcall(getFree, bag)
      if not ok or type(free) ~= "number" or free < 0 or free > count or (bag ~= 0 and type(family) ~= "number") then
        freeSlots = nil
      elseif bag == 0 or family == 0 then
        freeSlots = freeSlots + free
      end
    end
    for slot = 1, count do
      local id, amount
      if modern then
        local info = modern(bag, slot)
        if info then
          id, amount = info.itemID or tonumber((info.hyperlink or ""):match("item:(%d+)")), info.stackCount
          if not id or not amount or amount < 1 then return nil end
        end
      else
        local texture, quantity, _, _, _, _, link = GetContainerItemInfo(bag, slot)
        if texture then
          id = GetContainerItemID and GetContainerItemID(bag, slot) or tonumber((link or ""):match("item:(%d+)"))
          amount = quantity
          if not id or not amount or amount < 1 then return nil end
        end
      end
      if id then
        items[id] = (items[id] or 0) + amount
        if occupied then occupied[id] = (occupied[id] or 0) + 1 end
      end
    end
  end
  if countsOnly then return items end
  local stackSizes, splitStacks = {}, {}
  local info = C_Item and C_Item.GetItemInfo or GetItemInfo
  if info then
    for id in pairs(items) do
      local ok, _, _, _, _, _, _, _, maxStack = pcall(info, id)
      if ok and type(maxStack) == "number" and maxStack > 0 then
        stackSizes[id] = maxStack
        if occupied[id] > math.ceil(items[id] / maxStack) then splitStacks[id] = occupied[id] end
      end
    end
  end
  return items, freeSlots, next(stackSizes) and stackSizes or nil, next(splitStacks) and splitStacks or nil
end

-- The total-item API also includes equipped gear. Only items in carried
-- container slots can complete a shopping instruction or an item hand-in.
function QuestRelay:BagItemCount(itemId)
  local now = GetTime and GetTime()
  if not now or self.bagCountTime ~= now then
    local ok, items = pcall(self.BagItems, self, true)
    self.bagCounts = ok and items or nil
    self.bagCountTime = now
  end
  if self.bagCounts then return self.bagCounts[itemId] or 0 end
end

function QuestRelay:FlightKnowledge()
  local key = self:FlightCharacterKey()
  local observed = key and QuestRelayDB and QuestRelayDB.flightPointsByCharacter and QuestRelayDB.flightPointsByCharacter[key]
  if not observed or not next(observed) then return nil end
  local known, unavailable = {}, {}
  for point, learned in pairs(observed) do
    local list = learned and known or unavailable
    list[#list + 1] = point
  end
  local function order(a, b)
    if type(a) == type(b) then return a < b end
    return type(a) == "number"
  end
  table.sort(known, order)
  table.sort(unavailable, order)
  local function pairsFrom(networks)
    local result = {}
    for from, stops in pairs(networks and networks[key] or {}) do
      for to in pairs(stops) do result[#result + 1] = { from, to } end
    end
    table.sort(result, function(a, b)
      if a[1] == b[1] then return order(a[2], b[2]) end
      return order(a[1], b[1])
    end)
    return result
  end
  return { known = known, unavailable = unavailable, unavailableFrom = pairsFrom(QuestRelayDB.flightConnectionsByCharacter),
    availableFrom = pairsFrom(QuestRelayDB.scriptedFlightsByCharacter) }
end

local function probeSpell(check, id)
  if not check then return nil end
  local ok, value = pcall(check, id)
  if ok and type(value) == "boolean" then return value end
end

function QuestRelay:QuestSpellKnown(id)
  local modern = probeSpell(C_SpellBook and C_SpellBook.IsSpellKnown, id)
  local player = probeSpell(IsPlayerSpell, id)
  local legacy = probeSpell(IsSpellKnown, id)
  if modern or player or legacy then return true end
  if modern ~= nil or player ~= nil or legacy ~= nil then return false end
end

function QuestRelay:KnownQuestSpells(class, professions)
  local spells, checked, seen = {}, {}, {}
  for _, id in ipairs(self.QuestGateSpells or {}) do
    seen[id] = true
    local known = self:QuestSpellKnown(id)
    if known then spells[#spells + 1] = id end
    if known ~= nil then checked[#checked + 1] = id end
  end
  local function includeTraining(ids)
    for _, id in ipairs(ids or {}) do
      if not seen[id] and self:QuestSpellKnown(id) then spells[#spells+1] = id end
      seen[id] = true
    end
  end
  includeTraining(self.ClassTrainingSpells and self.ClassTrainingSpells[class])
  for _, profession in ipairs(professions or {}) do
    includeTraining(self.ProfessionTrainingSpells and self.ProfessionTrainingSpells[profession.id])
  end
  return #spells > 0 and spells or nil, #checked > 0 and checked or nil
end

local function publicMountValue(value)
  return not issecretvalue or not issecretvalue(value)
end

function QuestRelay:HearthCooldownSeconds()
  local cooldown = C_Container and C_Container.GetItemCooldown or GetItemCooldown
  if not cooldown or not GetTime then return nil end
  local ok, start, duration, enabled = pcall(cooldown, 6948)
  if not ok or not publicMountValue(start) or not publicMountValue(duration) or not publicMountValue(enabled)
    or type(start) ~= "number" or type(duration) ~= "number" or start < 0 or duration < 0
    or (enabled ~= 1 and enabled ~= true) then return nil end
  local known, now = pcall(GetTime)
  if known and publicMountValue(now) and type(now) == "number" then return math.max(0, math.ceil(start + duration - now)) end
end

-- Read native tooltip data without creating a GameTooltip or running other addons' hooks.
local function equipmentText(value)
  if not publicMountValue(value) or type(value) ~= "string" then return nil end
  local text = value:gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", ""):gsub("|T.-|t", ""):gsub("|A.-|a", "")
    :gsub("|H.-|h(.-)|h", "%1"):match("^%s*(.-)%s*$")
  if text ~= "" then return text end
end

local function equipmentNumber(value)
  if publicMountValue(value) and type(value) == "number" and value >= 0 and value < 2147483648 then
    return math.floor(value)
  end
end

local function readItemInfo(item)
  local link = GetInventoryItemLink and GetInventoryItemLink("player", item.slot)
  local info = C_Item and C_Item.GetItemInfo or GetItemInfo
  if not info then return end
  -- The link identifies the actual random suffix and enchant, unlike the base item ID.
  local name, _, quality, _, level, _, subtype, _, _, icon, price = info(link or item.id)
  item.name, item.quality = item.name or equipmentText(name), equipmentNumber(quality)
  item.icon, item.sellCopper = equipmentNumber(icon), equipmentNumber(price)
  if item.lines then return end

  -- Clients without tooltip data can still report some details for the specific item link.
  local lines = {}
  local kind = equipmentText(subtype)
  if kind then lines[1] = { text = kind } end
  local stats = C_Item and C_Item.GetItemStats or GetItemStats
  if stats and link then
    local ok, values = pcall(stats, link)
    if ok and type(values) == "table" then
      local keys = {}
      for key, value in pairs(values) do
        if type(key) == "string" and equipmentText(_G[key]) and publicMountValue(value)
          and type(value) == "number" and value ~= 0 then keys[#keys + 1] = key end
      end
      table.sort(keys)
      for _, key in ipairs(keys) do
        lines[#lines + 1] = { text = string.format("%+g %s", values[key], equipmentText(_G[key])) }
      end
    end
  end
  if GetInventoryItemDurability then
    local ok, current, maximum = pcall(GetInventoryItemDurability, item.slot)
    if ok and equipmentNumber(current) and equipmentNumber(maximum) and maximum > 0 then
      lines[#lines + 1] = { text = string.format("Durability %d / %d", current, maximum) }
    end
  end
  if equipmentNumber(level) and level > 0 then lines[#lines + 1] = { text = "Requires level " .. level } end
  if #lines > 0 then item.lines = lines end
end

local function readItemTooltip(item)
  if not (C_TooltipInfo and C_TooltipInfo.GetInventoryItem) then return end
  local tooltip = C_TooltipInfo.GetInventoryItem("player", item.slot)
  if not tooltip or not tooltip.lines or (tooltip.id and tooltip.id ~= item.id) then return end
  local lines = {}
  for index, line in ipairs(tooltip.lines) do
    local text = equipmentText(line.leftText)
    if index == 1 then
      item.name = text or item.name
    elseif text then
      local color = line.leftColor
      local green = color and color.g and color.r and color.g > color.r + 0.3
      lines[#lines + 1] = { text = text, right = equipmentText(line.rightText), tone = green and "effect" or nil }
      if #lines == 32 then break end
    end
  end
  if #lines > 0 then item.lines = lines end
end

local function equippedItems(first, last, includeDetails)
  if not GetInventoryItemID then return nil end
  local items, equipment = {}, includeDetails and {} or nil
  for slot = first, last do
    local ok, item = pcall(GetInventoryItemID, "player", slot)
    if not ok or not publicMountValue(item) then return nil end
    if type(item) == "number" and item > 0 then
      items[#items + 1] = item
      if equipment then
        local row = { slot = slot, id = item }
        -- Tooltip and item cache availability are independent. Never lose the slot or the planner IDs.
        pcall(readItemTooltip, row)
        pcall(readItemInfo, row)
        equipment[#equipment + 1] = row
      end
    end
  end
  return items, equipment
end

function QuestRelay:EquippedTrinkets() return equippedItems(13, 14) end
function QuestRelay:EquippedGear(includeDetails) return equippedItems(1, 19, includeDetails) end

function QuestRelay:CharacterAttributes()
  local attributes = {}
  local function read(key, api, effective, ...)
    if not api then return end
    local ok, base, total = pcall(api, "player", ...)
    if ok then
      if effective then attributes[key] = equipmentNumber(total)
      else attributes[key] = equipmentNumber(base) end
    end
  end
  read("health", UnitHealthMax)
  read("armor", UnitArmor, true)
  for index, key in ipairs({"strength", "agility", "stamina", "intellect", "spirit"}) do
    read(key, UnitStat, true, index)
  end
  if next(attributes) then return attributes end
end

-- The two advertising license applications use Forever currency 3402.
function QuestRelay:MerchantsFavor()
  if not (C_CurrencyInfo and C_CurrencyInfo.GetCurrencyInfo) then return nil end
  local ok, info = pcall(C_CurrencyInfo.GetCurrencyInfo, 3402)
  local amount = ok and info and info.quantity
  if type(amount) == "number" and amount >= 0 and amount == math.floor(amount) then return amount end
end

local function mountCheck(api, expected, ...)
  if type(api) ~= "function" then return false end
  local ok, result = pcall(api, ...)
  return ok and publicMountValue(result) and result == expected
end

function QuestRelay:CanFinishHearthWait()
  return mountCheck(UnitAffectingCombat, false, "player") and mountCheck(UnitIsDeadOrGhost, false, "player")
    and mountCheck(UnitOnTaxi, false, "player") and mountCheck(IsInInstance, false)
    and (not UnitInVehicle or mountCheck(UnitInVehicle, false, "player")) and mountCheck(GetUnitSpeed, 0, "player")
end

-- An outdoor scan can establish ownership and usability. An indoor scan can
-- only revalidate that character's previously observed mount ID and spell.
function QuestRelay:UsableMountSpells()
  local journal = C_MountJournal
  if not (journal and journal.GetMountIDs and journal.GetMountInfoByID and journal.GetMountUsabilityByID) then return end
  if not mountCheck(IsSwimming, false) or not mountCheck(UnitOnTaxi, false, "player") or not mountCheck(IsFlying, false) then return end
  local outside = mountCheck(IsOutdoors, true) and mountCheck(IsInInstance, false)
  if not outside and not mountCheck(IsIndoors, true) and not mountCheck(IsInInstance, true) then return end
  if type(GetBuildInfo) ~= "function" then return end
  local buildRead, _, build = pcall(GetBuildInfo)
  if not buildRead or not publicMountValue(build) then return end
  build = tonumber(build)
  if not build or build <= 0 or build ~= math.floor(build) then return end
  local guid = UnitGUID and UnitGUID("player")
  if not publicMountValue(guid) or type(guid) ~= "string" or not guid:match("^Player%-.+") then guid = nil end
  local cache = QuestRelayDB and QuestRelayDB.outdoorMountsByGuid
  if type(cache) ~= "table" then cache = nil end
  local prior = guid and cache and cache[guid]
  local earlier = type(prior) == "table" and prior.build == build and prior.mounts
  if not outside and type(earlier) ~= "table" then return end

  local ok, ids = pcall(journal.GetMountIDs)
  if not ok or not publicMountValue(ids) or type(ids) ~= "table" then return end
  local spells, retained = {}, {}
  for _, id in ipairs(ids) do
    if publicMountValue(id) and type(id) == "number" then
      local read, _, spell, _, _, usable, _, _, _, _, hidden, collected = pcall(journal.GetMountInfoByID, id)
      if read and publicMountValue(spell) and type(spell) == "number" and publicMountValue(usable)
        and type(usable) == "boolean" and publicMountValue(hidden) and hidden == false
        and publicMountValue(collected) and collected == true then
        local confirmed
        if outside then
          confirmed = usable and mountCheck(journal.GetMountUsabilityByID, true, id, true)
          if confirmed then retained[id] = spell end
        elseif earlier[id] == spell then
          -- An instance may still forbid the mount when the indoor flag is
          -- ignored. Keep its earlier observation but never export a refusal.
          retained[id] = spell
          confirmed = mountCheck(journal.GetMountUsabilityByID, true, id, false)
            and (usable or mountCheck(journal.GetMountUsabilityByID, false, id, true))
        end
        if confirmed then spells[#spells + 1] = spell end
      end
    end
  end
  if guid and QuestRelayDB then
    if not cache then cache = {}; QuestRelayDB.outdoorMountsByGuid = cache end
    cache[guid] = {build=build, mounts=retained}
    if outside then self.outdoorMountsScanned = true end
  end
  if not outside and #spells == 0 then return end
  table.sort(spells)
  return spells, build
end

function QuestRelay:ObserveOutdoorMounts()
  if not self.outdoorMountsScanned and mountCheck(IsOutdoors, true) and mountCheck(IsInInstance, false) then
    self:UsableMountSpells()
  end
end

-- Map 369 has two platforms but a single area name. Forever AreaTrigger 2166
-- opens into Ironforge and 2171 into Stormwind. Use only players at the
-- city portal. The moving cars and the shared tunnel do not identify an exit.
local function tramPlatform(area)
  if area ~= 2257 or not UnitPosition then return end
  local ok, platform = pcall(function()
    local north, west, z, world = UnitPosition("player")
    if world ~= 369 or type(north) ~= "number" or type(west) ~= "number" or type(z) ~= "number"
        or (north == 0 and west == 0) or math.abs(z + 4) > 10 then return end
    if (north-76.03)^2 + (west-10.50)^2 <= 25^2 then return 1537 end
    if (north-80.16)^2 + (west-2490.88)^2 <= 25^2 then return 1519 end
  end)
  if ok then return platform end
end

-- Test the short doorway between the exit trigger and the return teleport's
-- landing in three dimensions. UnitPosition gives north, west, height, world.
function QuestRelay:NearbyInstanceDoor(area, zoneName)
  if not self.InstanceDoors or not UnitPosition or not GetBuildInfo then return end
  local ok, id, build, north, west = pcall(function()
    local n, w, z, world = UnitPosition("player")
    if issecretvalue and (issecretvalue(n) or issecretvalue(w) or issecretvalue(z) or issecretvalue(world)) then return end
    local group = self.InstanceDoors[world]
    if not group or (area and group.area ~= area) or not IsInInstance or IsInInstance() ~= true or not GetInstanceInfo then return end
    local name, kind, _, _, _, _, _, instance = GetInstanceInfo()
    if not zoneName then zoneName = GetRealZoneText and GetRealZoneText() end
    if instance ~= world or kind ~= "party" or type(name) ~= "string" or name == "" or name ~= zoneName then return end
    local _, build = GetBuildInfo()
    if tonumber(build) ~= group.build or type(n) ~= "number" or type(w) ~= "number" or type(z) ~= "number" then return end
    local found
    for _, door in ipairs(group.doors) do
      local a, b = door.trigger, door.entry
      local dn, dw, dz = b[1]-a[1], b[2]-a[2], b[3]-a[3]
      local pn, pw, pz = n-a[1], w-a[2], z-a[3]
      local t = math.max(0, math.min(1, (pn*dn + pw*dw + pz*dz) / (dn*dn + dw*dw + dz*dz)))
      if (pn-t*dn)^2 + (pw-t*dw)^2 + (pz-t*dz)^2 <= 3^2 then
        if found then return end
        found = door
      end
    end
    if found then return found.id, group.build, found.trigger[1] - n, found.trigger[2] - w end
  end)
  if ok then return id, build, north, west end
end

-- Effective Forever 71139 spells. The extra speed lasts until the form or
-- aspect ends. Learning a spell alone does not prove it can be used now.
local travelSpells = {
  [3] = {id=5118, level=20, cast=0, run=9.1},
  [7] = {id=2645, level=20, cast=3000, run=9.8},
  [11] = {id=783, level=30, cast=0, run=9.8},
}

local function travelInteger(value)
  return publicMountValue(value) and type(value) == "number" and value >= 0 and value < 2147483648 and value == math.floor(value)
end

local function classTravelSnapshot(class, level)
  local spell = travelSpells[class]
  if not spell or not travelInteger(level) or level < spell.level then return end
  local _, build = GetBuildInfo()
  if not publicMountValue(build) or tonumber(build) ~= 71139 then return end
  if not mountCheck(C_SpellBook and C_SpellBook.IsSpellKnown, true, spell.id) or
    not mountCheck(IsOutdoors, true) or not mountCheck(IsInInstance, false) or not mountCheck(IsSwimming, false) or
    not mountCheck(IsFlying, false) or not mountCheck(IsMounted, false) or not mountCheck(UnitOnTaxi, false, "player") or
    not mountCheck(UnitInVehicle, false, "player") or not mountCheck(UnitIsDeadOrGhost, false, "player") or
    not mountCheck(UnitAffectingCombat, false, "player") then return end
  -- Restrict every read to this player. A failed/secret API must not invalidate the rest of the export.
  local info = C_Spell.GetSpellInfo(spell.id)
  local costs = C_Spell.GetSpellPowerCost(spell.id)
  local mana = UnitPower("player", 0)
  if not info or info.spellID ~= spell.id or not travelInteger(info.castTime) or info.castTime > spell.cast
    or not travelInteger(mana) or not costs or #costs ~= 1 then return end
  local row = costs[1]
  if row.type ~= 0 or row.costPerSec ~= 0 or row.requiredAuraID ~= 0 or not travelInteger(row.cost) or row.cost < 1
    or row.minCost ~= row.cost then return end
  local buff = C_UnitAuras.GetPlayerAuraBySpellID(spell.id)
  if not publicMountValue(buff) then return end
  local active = buff ~= nil
  if active and (buff.spellId ~= spell.id or buff.sourceUnit ~= "player" or buff.isHelpful ~= true
    or buff.duration ~= 0 or buff.expirationTime ~= 0) then return end
  local _, run = GetUnitSpeed("player")
  -- The second result is the player's actual running speed limit, even while standing still.
  if not publicMountValue(run) or type(run) ~= "number" or not (run >= (active and spell.run or 7) - 0.001) then return end
  local canActivate = false
  if not active then
    local usable, insufficient = C_Spell.IsSpellUsable(spell.id)
    local cd = C_Spell.GetSpellCooldown(spell.id)
    if usable ~= true or insufficient ~= false or mana < row.cost or not cd or cd.isEnabled ~= true
      or cd.startTime ~= 0 or cd.duration ~= 0 then return end
    canActivate = true
  end
  return {build=71139, spellId=spell.id, level=level, active=active, canActivate=canActivate,
    mana=mana, manaCost=row.cost, castMs=info.castTime}
end

-- A MapUtils observation has no permanent layer identifier. Only use a personal
-- reading made after the last change of world, group or shard in this session.
local passengerSince, transferPending
if CreateFrame and GetServerTime then
  local watch = CreateFrame("Frame")
  local transferEvents = true
  for _, event in ipairs({"PLAYER_ENTERING_WORLD", "PLAYER_LEAVING_WORLD", "GROUP_JOINED", "GROUP_LEFT",
      "SHARD_TRANSFER_IMMINENT", "SHARD_TRANSFER_CANCELLED", "SHARD_TRANSFER"}) do
    if not pcall(watch.RegisterEvent, watch, event) then transferEvents = false end
  end
  if transferEvents then
    watch:SetScript("OnEvent", function(_, event)
      passengerSince = GetServerTime()
      transferPending = event == "SHARD_TRANSFER_IMMINENT" or event == "PLAYER_LEAVING_WORLD" or
        (transferPending and (event == "GROUP_JOINED" or event == "GROUP_LEFT"))
    end)
  end
end

function QuestRelay:PassengerSnapshot()
  if not passengerSince or transferPending or not GetBuildInfo or not UnitGUID or not GetRealmName then return end
  local info = C_AddOns and C_AddOns.GetAddOnMetadata or GetAddOnMetadata
  if not info then return end
  local ok, version = pcall(info, "MapUtils", "Version")
  if not ok or version ~= "1.10.4" then return end
  local store = type(MAUTTAB) == "table" and MAUTTAB.TRANSPORTSYNC
  store = type(store) == "table" and store.forever
  if type(store) ~= "table" then return end
  local build, now = select(2, GetBuildInfo()), GetServerTime()
  local routes = {}
  for id = 1, 32 do
    local r = store[id]
    if type(r) == "table" and r.s == "self" and tostring(r.b) == tostring(build) and type(r.t) == "number"
      and r.t >= passengerSince + 1 and r.t <= now + 1 and now - r.t < 900 and
      type(r.p) == "number" and r.p >= 0 and r.p < 3600 then
      routes[#routes + 1] = {id, r.p, r.t}
    end
  end
  if #routes > 0 then return {realm=GetRealmName(), playerGuid=UnitGUID("player"), build=tonumber(build),
    since=passengerSince, routes=routes} end
end

function QuestRelay:LearnedRecipe(step)
  if step.kind ~= "train" or step.professionProgress or (step.quest or 0) > 0 then return false end
  local lesson = (step.title or ""):match("^(.-) from .+$")
  local spell = self.RecipeSpells and self.RecipeSpells[lesson]
  return spell and self:QuestSpellKnown(spell) == true
end

function QuestRelay:ProfessionProgressText(step)
  local goal = step and step.professionProgress
  if not goal then return end
  local target = goal.skill or goal.cap
  if not target then return end
  for _, row in ipairs(self:Professions() or {}) do
    if row.id == goal.id then
      local value = (goal.skill and row.skill or row.max) or 0
      return string.format("%s %s: %d / %d", row.name, goal.skill and "skill" or "trained cap", value, target), value >= target
    end
  end
  return "Learn the profession to begin", false
end

function QuestRelay:BuildProfile()
  local zoneName, x, y, zone = self:PlayerPos()
  local onTaxi = mountCheck(UnitOnTaxi, true, "player")
  -- The zone below the taxi is observable, but the player cannot start walking there.
  if onTaxi then x, y = nil, nil end
  local level = UnitLevel("player") or 1
  local xp = UnitXP and UnitXP("player") or 0
  local xpMax = UnitXPMax and UnitXPMax("player") or 0
  local rested = GetXPExhaustion and GetXPExhaustion() or 0
  local hearth = GetBindLocation and GetBindLocation() or nil
  -- A reputation API that misbehaves must not stop the rest of the profile from being
  -- written; the app simply shows no standings until the next sync.
  local okReputations, reputations = pcall(function() return self:Reputations() end)
  if not okReputations or type(reputations) ~= "table" then reputations = {} end
  local bagsOk, bagItems, bagFreeSlots, bagStackSizes, bagSplitStacks = pcall(self.BagItems, self)
  local equippedGear, equipment = self:EquippedGear(true)
  local class = self:ClassID()
  local professions = self:Professions()
  local knownSpells, checkedSpells = self:KnownQuestSpells(class, professions)
  local mountSpells, mountBuild = self:UsableMountSpells()
  local door, doorBuild
  if zone then door, doorBuild = self:NearbyInstanceDoor(zone, zoneName) end
  local travelOk, classTravel
  if x and y then travelOk, classTravel = pcall(classTravelSnapshot, class, level) end
  local profile = {
    name = UnitName("player") or "Character",
    realm = GetRealmName and GetRealmName() or nil,
    playerGuid = UnitGUID and UnitGUID("player") or nil,
    race = self:RaceID(),
    class = class,
    level = level,
    xp = xp,
    xpMax = xpMax,
    rested = rested,
    hearth = hearth,
    merchantsFavor = self:MerchantsFavor(),
    diplomatRank = self.ProfileDiplomatRank and self:ProfileDiplomatRank(),
    frequentFlierRank = self.ProfileFrequentFlierRank and self:ProfileFrequentFlierRank(),
    moneyCopper = GetMoney and GetMoney() or nil,
    hearthCooldownSeconds = self:HearthCooldownSeconds(),
    flightPoints = self:FlightKnowledge(),
    taxiMenu = not onTaxi and self.ProfileTaxiMenu and self:ProfileTaxiMenu() or nil,
    onTaxi = onTaxi and true or nil,
    zone = zone,
    tramPlatform = tramPlatform(zone),
    passengerSnapshot = self:PassengerSnapshot(),
    instanceExit = door and {trigger = door, build = doorBuild} or nil,
    x = x,
    y = y,
    questsDone = self:CompletedQuestIds(),
    knownSpells = knownSpells,
    checkedSpells = checkedSpells,
    usableMountSpells = mountSpells, usableMountBuild = mountBuild,
    classTravel = travelOk and classTravel or nil,
    questLog = self:QuestLog(),
    professions = professions,
    bagItems = bagsOk and bagItems or nil,
    equippedTrinkets = self:EquippedTrinkets(),
    equippedGear = equippedGear, equipment = equipment, attributes = self:CharacterAttributes(),
    bagFreeSlots = bagFreeSlots,
    bagStackSizes = bagStackSizes,
    bagSplitStacks = bagSplitStacks,
    farmSamples = QuestRelayCharacterDB and QuestRelayCharacterDB.farmSamples,
    reputations = reputations,
    source = "addon",
    updatedAt = date("!%Y-%m-%dT%H:%M:%SZ"),
  }
  -- The app resolves the zone by name when it cannot map the client's zone ID.
  profile.zoneName = zoneName
  return profile
end

function QuestRelay:ProfileJSON()
  local profile = self:BuildProfile()
  local parts = {}
  parts[#parts + 1] = "{"
  parts[#parts + 1] = '"name":' .. jsonString(profile.name) .. ","
  parts[#parts + 1] = '"realm":' .. jsonString(profile.realm) .. ","
  local transit = profile.passengerSnapshot
  if transit then
    local entries = {}
    for _, r in ipairs(transit.routes) do entries[#entries+1] = string.format("[%d,%.4f,%.4f]", r[1], r[2], r[3]) end
    parts[#parts+1] = '"passengerSnapshot":{"realm":' .. jsonString(transit.realm) .. ',"playerGuid":' .. jsonString(transit.playerGuid)
      .. ',"build":' .. transit.build .. ',"since":' .. transit.since .. ',"routes":[' .. table.concat(entries, ",") .. ']},'
  end
  if profile.playerGuid then parts[#parts + 1] = '"playerGuid":' .. jsonString(profile.playerGuid) .. "," end
  parts[#parts + 1] = '"race":' .. tostring(profile.race or 0) .. ","
  parts[#parts + 1] = '"class":' .. tostring(profile.class or 0) .. ","
  parts[#parts + 1] = '"level":' .. tostring(profile.level or 1) .. ","
  parts[#parts + 1] = '"xp":' .. tostring(profile.xp or 0) .. ","
  parts[#parts + 1] = '"xpMax":' .. tostring(profile.xpMax or 0) .. ","
  parts[#parts + 1] = '"rested":' .. tostring(profile.rested or 0) .. ","
  parts[#parts + 1] = '"zone":' .. (profile.zone or "null") .. ',"zoneName":' .. jsonString(profile.zoneName) .. ","
  if profile.onTaxi then parts[#parts + 1] = '"onTaxi":true,' end
  -- Unknown positions and instance floors have no outdoor map coordinates.
  parts[#parts + 1] = '"x":' .. (profile.x and string.format("%.2f", profile.x) or "null") .. ","
  parts[#parts + 1] = '"y":' .. (profile.y and string.format("%.2f", profile.y) or "null") .. ","
  parts[#parts + 1] = '"hearth":' .. jsonString(profile.hearth) .. ","
  if profile.instanceExit then
    parts[#parts + 1] = '"instanceExit":{"trigger":' .. profile.instanceExit.trigger .. ',"build":' .. profile.instanceExit.build .. '},'
  end
  if profile.tramPlatform then parts[#parts + 1] = '"tramPlatform":' .. profile.tramPlatform .. "," end
  if profile.diplomatRank ~= nil then
    parts[#parts + 1] = '"diplomatRank":' .. profile.diplomatRank .. ","
  end
  if profile.frequentFlierRank ~= nil then
    parts[#parts + 1] = '"frequentFlierRank":' .. profile.frequentFlierRank .. ","
  end
  if profile.merchantsFavor ~= nil then
    parts[#parts + 1] = '"merchantsFavor":' .. tostring(profile.merchantsFavor) .. ","
  end
  if profile.moneyCopper ~= nil then
    parts[#parts + 1] = '"moneyCopper":' .. tostring(profile.moneyCopper) .. ","
  end
  local menu = profile.taxiMenu
  if menu then
    local fares = {}
    for i, row in ipairs(menu.fares) do fares[i] = "[" .. row[1] .. "," .. row[2] .. "]" end
    parts[#parts + 1] = string.format('"taxiMenu":{"build":%d,"playerGuid":%s,"from":%d,"master":%d,"standing":%d,"flierRank":%d,"fares":[%s]},',
      menu.build, jsonString(menu.playerGuid), menu.from, menu.master, menu.standing, menu.flierRank, table.concat(fares, ","))
  end
  if profile.hearthCooldownSeconds ~= nil then
    parts[#parts + 1] = '"hearthCooldownSeconds":' .. tostring(profile.hearthCooldownSeconds) .. ","
  end
  if profile.flightPoints then
    local function pointList(points)
      local values = {}
      for i, id in ipairs(points) do values[i] = type(id) == "number" and tostring(id) or jsonString(id) end
      return "[" .. table.concat(values, ",") .. "]"
    end
    parts[#parts + 1] = '"flightPoints":{"known":' .. pointList(profile.flightPoints.known)
      .. ',"unavailable":' .. pointList(profile.flightPoints.unavailable)
    for _, field in ipairs({ "unavailableFrom", "availableFrom" }) do
      local pairsFrom = profile.flightPoints[field]
      if pairsFrom and #pairsFrom > 0 then
        local connections = {}
        for i, pair in ipairs(pairsFrom) do connections[i] = pointList(pair) end
        parts[#parts + 1] = ',"' .. field .. '":[' .. table.concat(connections, ",") .. ']'
      end
    end
    parts[#parts + 1] = '},'
  end
  local function appendCounts(field, values)
    if not values then return end
    local ids = {}
    for id in pairs(values) do ids[#ids + 1] = id end
    table.sort(ids)
    local counts = {}
    for i, id in ipairs(ids) do counts[i] = '"' .. id .. '":' .. values[id] end
    parts[#parts + 1] = '"' .. field .. '":{' .. table.concat(counts, ",") .. "},"
  end
  appendCounts("bagItems", profile.bagItems)
  if profile.equippedTrinkets then parts[#parts + 1] = '"equippedTrinkets":[' .. table.concat(profile.equippedTrinkets, ",") .. "]," end
  if profile.equippedGear then parts[#parts + 1] = '"equippedGear":[' .. table.concat(profile.equippedGear, ",") .. "]," end
  appendCounts("attributes", profile.attributes)
  if profile.equipment then
    local items = {}
    for i, item in ipairs(profile.equipment) do
      local fields = { '"slot":' .. item.slot, '"id":' .. item.id }
      if item.name then fields[#fields + 1] = '"name":' .. jsonString(item.name) end
      for _, key in ipairs({"quality", "icon", "sellCopper"}) do
        if item[key] then fields[#fields + 1] = '"' .. key .. '":' .. item[key] end
      end
      if item.lines then
        local lines = {}
        for j, line in ipairs(item.lines) do
          lines[j] = '{"text":' .. jsonString(line.text)
            .. (line.right and ',"right":' .. jsonString(line.right) or "")
            .. (line.tone and ',"tone":' .. jsonString(line.tone) or "") .. "}"
        end
        fields[#fields + 1] = '"lines":[' .. table.concat(lines, ",") .. "]"
      end
      items[i] = "{" .. table.concat(fields, ",") .. "}"
    end
    parts[#parts + 1] = '"equipment":[' .. table.concat(items, ",") .. "],"
  end
  appendCounts("bagStackSizes", profile.bagStackSizes)
  appendCounts("bagSplitStacks", profile.bagSplitStacks)
  if type(profile.farmSamples) == "table" then
    local rows = {}
    for i = math.max(1, #profile.farmSamples - 39), #profile.farmSamples do
      local sample = profile.farmSamples[i]
      if type(sample) == "table" and type(sample.npcId) == "number" and sample.npcId > 0 and sample.npcId < 1e7
          and type(sample.level) == "number" and sample.level >= profile.level - 2 and sample.level <= profile.level
          and type(sample.ms) == "number" and sample.ms >= 2000 and sample.ms <= 90000 then
        rows[#rows+1] = string.format('{"npcId":%d,"level":%d,"ms":%d}',sample.npcId,sample.level,sample.ms)
      end
    end
    if #rows > 0 then parts[#parts+1] = '"farmSamples":[' .. table.concat(rows, ",") .. "]," end
  end
  if profile.bagFreeSlots then parts[#parts + 1] = '"bagFreeSlots":' .. profile.bagFreeSlots .. "," end
  if profile.classTravel then
    local mode = profile.classTravel
    parts[#parts + 1] = string.format('"classTravel":{"build":%d,"spellId":%d,"level":%d,"active":%s,"canActivate":%s,"mana":%d,"manaCost":%d,"castMs":%d},',
      mode.build, mode.spellId, mode.level, tostring(mode.active), tostring(mode.canActivate), mode.mana, mode.manaCost, mode.castMs)
  end
  if profile.usableMountBuild then parts[#parts + 1] = '"usableMountBuild":' .. profile.usableMountBuild .. "," end
  if profile.usableMountSpells then parts[#parts + 1] = '"usableMountSpells":[' .. table.concat(profile.usableMountSpells, ",") .. "]," end
  if profile.knownSpells then parts[#parts + 1] = '"knownSpells":[' .. table.concat(profile.knownSpells, ",") .. "]," end
  if profile.checkedSpells then parts[#parts + 1] = '"checkedSpells":[' .. table.concat(profile.checkedSpells, ",") .. "]," end

  parts[#parts + 1] = '"questsDone":['
  for index, id in ipairs(profile.questsDone) do
    if index > 1 then parts[#parts + 1] = "," end
    parts[#parts + 1] = tostring(id)
  end
  parts[#parts + 1] = "],"

  parts[#parts + 1] = '"questLog":['
  for index, quest in ipairs(profile.questLog) do
    if index > 1 then parts[#parts + 1] = "," end
    local ready = quest.readyForTurnIn
    parts[#parts + 1] = '{"title":' .. jsonString(quest.title) .. ',"questId":' .. tostring(quest.questId or 0)
      .. (quest.failed and ',"failed":true' or '')
      .. (quest.timeLeftSeconds == nil and "" or ',"timeLeftSeconds":' .. tostring(quest.timeLeftSeconds))
      .. (quest.timeLeftVerified and ',"timeLeftVerified":true' or "")
      .. (ready == nil and "" or ',"readyForTurnIn":' .. tostring(ready)) .. ',"objectives":['
    for objectiveIndex, objective in ipairs(quest.objectives or {}) do
      if objectiveIndex > 1 then parts[#parts + 1] = "," end
      parts[#parts + 1] = '{"text":' .. jsonString(objective.text) .. ',"done":' .. (objective.done and "true" or "false") .. "}"
    end
    parts[#parts + 1] = "]}"
  end
  parts[#parts + 1] = "],"

  parts[#parts + 1] = '"professions":['
  for index, profession in ipairs(profile.professions) do
    if index > 1 then parts[#parts + 1] = "," end
    parts[#parts + 1] = '{"id":' .. tostring(profession.id or 0) .. ',"name":' .. jsonString(profession.name)
      .. ',"skill":' .. tostring(profession.skill or 0) .. ',"max":' .. tostring(profession.max or 0)
      .. (profession.bonus == nil and "" or ',"bonus":' .. tostring(profession.bonus)) .. "}"
  end
  parts[#parts + 1] = "],"

  parts[#parts + 1] = '"reputations":['
  for index, reputation in ipairs(profile.reputations or {}) do
    if index > 1 then parts[#parts + 1] = "," end
    parts[#parts + 1] = '{"id":' .. tostring(reputation.id or 0)
      .. ',"name":' .. jsonString(reputation.name)
      .. ',"standing":' .. tostring(reputation.standing or 4)
      .. ',"value":' .. tostring(reputation.value or 0)
      .. ',"min":' .. tostring(reputation.min or 0)
      .. ',"max":' .. tostring(reputation.max or 0)
      .. ',"atWar":' .. (reputation.atWar and "true" or "false") .. "}"
  end
  parts[#parts + 1] = "],"
  parts[#parts + 1] = '"source":"addon",'
  parts[#parts + 1] = '"updatedAt":' .. jsonString(profile.updatedAt)
  parts[#parts + 1] = "}"
  self.profileTakenOnTaxi = profile.onTaxi
  return table.concat(parts)
end

function QuestRelay:PrintSkillsDebug()
  local debug = self:SkillDebug()
  self:Print("Profession scan:")
  self:Print("GetProfessions ok=" .. tostring(debug.api.professionsOk) .. " values=" .. table.concat(debug.api.professionsValues or {}, ", "))
  self:Print("Skill lines: " .. tostring(debug.api.skillLineCount or 0))
  for _, line in ipairs(debug.lines or {}) do
    self:Print(string.format(" %d: %s%s rank=%s max=%s", line.index, line.name, line.header and " [header]" or "", line.rank, line.max))
  end
  self:Print("Professions(): " .. tostring(#(debug.professions or {})))
  for _, profession in ipairs(debug.professions or {}) do
    self:Print(" - " .. profession.name .. " " .. tostring(profession.skill) .. "/" .. tostring(profession.max))
  end
end

function QuestRelay:UpdateProfile()
  if not self:PlayerReady() then return end
  local ok, value = pcall(function() return self:ProfileJSON() end)
  if ok and value then
    QuestRelayProfileJSON = value
    QuestRelayProfile = { json = value }
  end
  local debugOk, debug = pcall(function() return self:SkillDebug() end)
  if debugOk then QuestRelaySkillsDebug = debug end
  if ok then return value end
end

function QuestRelay:CreateProfileTicker()
  if self.ProfileTicker then return end
  local ticker = CreateFrame("Frame")
  ticker.elapsed = 0
  ticker:SetScript("OnUpdate", function(self, elapsed)
    self.elapsed = self.elapsed + elapsed
    if self.elapsed >= 60 then
      self.elapsed = 0
      QuestRelay:UpdateProfile()
    end
  end)
  self.ProfileTicker = ticker
end
