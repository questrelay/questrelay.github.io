-- Quest Relay guide addon: core data and progress.
-- Works with the Forever client (1.15/1.16) and Classic-era interfaces.

QuestRelay = QuestRelay or {}
QuestRelay.VERSION = "0.0.111"

QuestRelay.KIND_COLORS = {
  travel = "6ea8fe",
  accept = "e3bc64",
  kill = "ff776c",
  collect = "5ad19a",
  use = "b197fc",
  explore = "6ea8fe",
  talk = "5ad19a",
  turnin = "e3bc64",
  dungeon = "b197fc",
  grind = "ff776c",
  train = "6ea8fe",
  profession = "5ad19a",
  reputation = "e3bc64",
  note = "e3bc64",
}

QuestRelay.DEFAULT_DB = {
  active = nil,
  activeByCharacter = {},
  progress = {},
  imported = {},
  importsByCharacter = {},
  settings = {
    point = { "CENTER", "UIParent", "CENTER", 260, 80 },
    scale = 1,
    minimal = false,
    compass = true,
    compassCentered = true,
    compassPoint = { "TOP", "UIParent", "TOP", 0, -24 },
    compassScale = 1,
    compassWidth = 460,
    compassFontFace = "auto",
    compassFontSize = 13,
    hideTracker = true,
    showMinimap = true,
    mapRoute = true,
    minimapRoute = true,
    worldFarmAreas = true,
    minimapFarmAreas = true,
    mapPins = true,
    npcMarkers = true,
    locked = false,
    autoShow = true,
    autoFly = false,
    autoAccept = false,
    autoTurnIn = false,
    autoSellJunk = false,
    autoRepair = false,
    autoReward = false,
    autoUpgrade = false,
    gearTooltips = true,
    gearAttributes = false,
    gearHitCap = false,
    gearOffHandFirst = true,
    gearEstimateEffects = true,
    gearTarget = 0,
    gearArea = 0,
    gearResistance = 0,
    warriorSpec = "arms",
    specByClass = {},
    minimapAngle = 45,
  },
}

QuestRelay.AUTOMATION_SETTINGS = {
  "autoFly", "autoAccept", "autoTurnIn", "autoSellJunk", "autoRepair", "autoReward", "autoUpgrade",
}

local function copyTable(value)
  if type(value) ~= "table" then return value end
  local copy = {}
  for key, entry in pairs(value) do copy[key] = copyTable(entry) end
  return copy
end

local function copyDefaults(target, defaults)
  for key, value in pairs(defaults) do
    if type(value) == "table" then
      if type(target[key]) ~= "table" then target[key] = {} end
      copyDefaults(target[key], value)
    elseif target[key] == nil then
      target[key] = value
    end
  end
end

local function importLibrary(characterKey, create)
  local libraries = QuestRelayDB.importsByCharacter
  if not characterKey or not libraries then return end
  if create and not libraries[characterKey] then libraries[characterKey] = { guides = {}, progress = {} } end
  return libraries[characterKey]
end

local function importedGuide(library, key, previousLibrary)
  return (library and library.guides[key]) or (previousLibrary and previousLibrary.guides[key]) or QuestRelayDB.imported[key]
end

local function matchesStoredName(guide, characterKey)
  local owner = guide and guide.character
  if not owner or not owner.name or owner.name == "" then return true end
  if not characterKey then return false end
  local prefix = owner.name .. "-"
  if not owner.realm or owner.realm == "" then return characterKey:sub(1, #prefix) == prefix end
  return characterKey == prefix .. owner.realm
end

local function copyImportProgress(guide, library)
  local key = guide.id or guide.name
  local saved = QuestRelayDB.progress[key]
  if saved and not library.progress[key] then
    local progress = {}
    copyDefaults(progress, saved)
    library.progress[key] = progress
  end
end

function QuestRelay:InitDB()
  self.lastFarmKill = nil
  QuestRelayDB = QuestRelayDB or {}
  local settings = QuestRelayDB.settings
  if type(settings) == "table" and settings.compassFontSize == nil and settings.compassTextScale ~= nil then
    settings.compassFontSize = self:CompassFontSize()
  end
  copyDefaults(QuestRelayDB, self.DEFAULT_DB)
  -- Settings are per character since 0.0.91. QuestRelayDB.settings points at
  -- this character's table, so the account file keeps a copy of the settings
  -- last played with. A character's first login starts from that copy with
  -- every automatic action off, and the settings window asks the player to choose.
  if type(QuestRelayCharacterDB) ~= "table" then QuestRelayCharacterDB = {} end
  settings = QuestRelayCharacterDB.settings
  if type(settings) ~= "table" then
    settings = copyTable(QuestRelayDB.settings)
    for _, key in ipairs(self.AUTOMATION_SETTINGS) do settings[key] = false end
    QuestRelayCharacterDB.settings = settings
    self.automationWelcome = true
  end
  copyDefaults(settings, self.DEFAULT_DB.settings)
  QuestRelayDB.settings = settings
  -- Planned training purchases became opt-in at the same time.
  if not QuestRelayDB.trainingOptIn then
    for _, training in pairs(QuestRelayDB.trainingByCharacter or {}) do
      if type(training) == "table" then training.enabled = false end
    end
    QuestRelayDB.trainingOptIn = true
  end
  -- Old versions stored one set of marks per imported title. Each character
  -- that had selected it keeps its own copy of the last saved position.
  local migrated = {}
  for characterKey, selection in pairs(QuestRelayDB.activeByCharacter) do
    local key = type(selection) == "string" and selection or (type(selection) == "table" and selection.imported and selection.key)
    local guide = key and QuestRelayDB.imported[key]
    local library = importLibrary(characterKey)
    if guide and not guide.progressAssigned and not (library and library.guides[key])
        and QuestRelayDB.progress[guide.id or key] and matchesStoredName(guide, characterKey) then
      copyImportProgress(guide, importLibrary(characterKey, true))
      migrated[guide] = true
    end
  end
  for guide in pairs(migrated) do guide.progressAssigned = true end
end

function QuestRelay:Settings()
  return QuestRelayDB.settings
end

function QuestRelay:CompassWidth()
  local width = tonumber(self:Settings().compassWidth) or self.DEFAULT_DB.settings.compassWidth
  return math.max(360, math.min(700, math.floor(width / 10 + 0.5) * 10))
end

function QuestRelay:CompassFontSize()
  local settings = self:Settings()
  local default = self.DEFAULT_DB.settings.compassFontSize
  local size = tonumber(settings.compassFontSize) or default
  if settings.compassFontSize == nil then size = default * (tonumber(settings.compassTextScale) or 1) end
  return math.max(9, math.min(22, math.floor(size + 0.5)))
end

function QuestRelay:GuideKeys()
  local keys, seen = {}, {}
  local function add(guides)
    for name in pairs(guides or {}) do
      if not seen[name] then keys[#keys + 1], seen[name] = name, true end
    end
  end
  local library, previous = self:CharacterImports()
  add(library and library.guides)
  add(previous and previous.guides)
  add(QuestRelayDB.imported)
  add(QuestRelayGuides)
  table.sort(keys)
  return keys
end

local function usesSurnames()
  if RegionalUniqueNamesEnabled then return RegionalUniqueNamesEnabled() end
  local interface = GetBuildInfo and select(4, GetBuildInfo())
  return type(interface) == "number" and interface >= 16000 and interface < 17000
end

-- Forever puts the surname in UnitName's second return. Classic uses it for a realm.
function QuestRelay:PlayerFullName()
  if not UnitName then return end
  local first, last = UnitName("player")
  if issecretvalue and issecretvalue(first) then return end
  if type(first) ~= "string" or first == "" then return end
  if first:find("%s") or not usesSurnames() or (issecretvalue and issecretvalue(last)) then return first end
  if (not last or last == "") and UnitFullName then
    local name, surname = UnitFullName("player")
    if not (issecretvalue and (issecretvalue(name) or issecretvalue(surname))) and name == first then last = surname end
  end
  if type(last) ~= "string" or last == "" then return first end
  local realm = GetRealmName and GetRealmName() or ""
  if last:gsub("[%s-]", ""):lower() == realm:gsub("[%s-]", ""):lower() then return first end
  return first .. " " .. last
end

-- Keep the original key for legacy imports, counters and saved progress.
function QuestRelay:CharacterKey()
  local name = UnitName and UnitName("player")
  if not name or name == "" then return nil end
  local realm = GetRealmName and GetRealmName() or ""
  return name .. "-" .. realm
end

local function validPlayerGuid(guid)
  return not (issecretvalue and issecretvalue(guid)) and type(guid) == "string" and guid:match("^Player%-%d+%-%x+$")
end

function QuestRelay:PlayerGuid()
  if UnitGUID then return validPlayerGuid(UnitGUID("player")) end
end

function QuestRelay:GuidePlayerKey()
  if UnitGUID then return self:PlayerGuid() end
  local key = self:CharacterKey()
  if key and key:sub(-1) ~= "-" then return key end
end

-- Forever can return just the first name and an empty realm. Never adopt
-- an ambiguous "First-" record for another character's quests or flights.
function QuestRelay:ObservationKey()
  local key = self:CharacterKey()
  if not key or key:sub(-1) ~= "-" then return key end
  return self:PlayerGuid()
end

QuestRelay.FlightCharacterKey = QuestRelay.ObservationKey

function QuestRelay:CharacterImports(create)
  local key, oldKey = self:GuidePlayerKey(), self:CharacterKey()
  if not key then return end
  local previous = oldKey ~= key and importLibrary(oldKey)
  return importLibrary(key, create), previous
end

-- Locate a direct property of a JSON object. Older desktop guides keep the
-- player GUID inside a large snapshot. Skip strings and nested objects so a
-- taxi observation or another character in the replay cannot supply the ID.
local function jsonField(json, object, field)
  if not object or json:sub(object, object) ~= "{" then return end
  local cursor, depth = object + 1, 1
  while depth > 0 do
    local pos = json:find('[{}%[%]"]', cursor)
    if not pos then return end
    local token = json:sub(pos, pos)
    if token == '"' then
      local last = json:find('[\\"]', pos + 1)
      while last and json:sub(last, last) == "\\" do last = json:find('[\\"]', last + 2) end
      if not last then return end
      if depth == 1 and last - pos == #field + 1 and json:sub(pos + 1, last - 1) == field then
        local value = json:match("^%s*:%s*()", last + 1)
        if value then return value end
      end
      cursor = last + 1
    else
      depth = depth + ((token == "{" or token == "[") and 1 or -1)
      cursor = pos + 1
    end
  end
end

local cachedOwners = setmetatable({}, {__mode = "k"})
local function snapshotGuid(guide)
  local snapshot = guide.plannerSnapshot
  if type(snapshot) ~= "string" then return end
  if cachedOwners[guide] ~= nil then return cachedOwners[guide] or nil end
  local object = snapshot:match("^%s*(){")
  -- Only pre-upgrade imports need to open the planner's compressed metadata.
  if not object and snapshot:sub(1, 5) == "QRZ2:" then
    local encoded = snapshot:match("%.([%w()]+)$")
    local lib = encoded and LibStub and LibStub("LibDeflate", true)
    local packed = lib and lib:DecodeForPrint(encoded)
    snapshot = packed and lib:DecompressDeflate(packed) or ""
    object = snapshot:match("^%s*%[%s*1%s*,%s*(){")
  end
  local character = jsonField(snapshot, object, "character")
  local value = jsonField(snapshot, character, "playerGuid")
  local guid = value and snapshot:match('^"(Player%-%d+%-%x+)"', value)
  cachedOwners[guide] = guid or false
  return guid
end

-- true = identified owner, false = another character, nil = manual choice needed.
local function guideOwnership(guide, playerKey, nameKey)
  local owner = guide.character
  local guid = validPlayerGuid(owner and owner.playerGuid) or snapshotGuid(guide)
  if guid then return guid:lower() == playerKey:lower() end
  if not owner or not owner.name or owner.name == "" then return nil end
  if not matchesStoredName(guide, nameKey) then
    local full = QuestRelay:PlayerFullName()
    if not full or not matchesStoredName(guide, full .. "-" .. (GetRealmName and GetRealmName() or "")) then return false end
  end
  if owner.realm and owner.realm ~= "" then return true end
end

-- Move a pre-GUID personal import and its marks together. A blank realm and
-- shared first name are insufficient to do this without an owner or /qr use.
local function adoptImport(previous, library, guide)
  local name, key = guide.name, guide.id or guide.name
  if previous and previous.guides[name] == guide and not library.guides[name] then
    library.guides[name], previous.guides[name] = guide, nil
    if previous.progress[key] then
      library.progress[key], previous.progress[key] = previous.progress[key], nil
    end
  end
end

function QuestRelay:GuideOwnerName(guide)
  local character = guide and guide.character
  if not character or not character.name or character.name == "" then return nil end
  local guid = validPlayerGuid(character.playerGuid) or snapshotGuid(guide)
  local player = self:PlayerGuid()
  if guid and player and guid:lower() == player:lower() then
    local name = self:PlayerFullName()
    if name and name:find(" ", 1, true) then return name end
  end
  return character.name
end

function QuestRelay:GuideCharacterKey(guide)
  local name = self:GuideOwnerName(guide)
  if not name then return nil end
  local realm = guide.character.realm
  return realm and realm ~= "" and (name .. "-" .. realm) or name
end

function QuestRelay:GuideMatchesPlayer(guide)
  local key = self:GuidePlayerKey()
  if not key or not guide then return false end
  local library, previous = self:CharacterImports()
  local nameKey = self:CharacterKey()
  if (library and library.guides[guide.name] == guide) or (previous and nameKey:sub(-1) ~= "-" and previous.guides[guide.name] == guide) then
    return true, true
  end
  local owner = guideOwnership(guide, key, nameKey)
  return owner ~= false, owner == true
end

function QuestRelay:PersonalCopyOfActiveImport(guide, library)
  self:State()
  local copy = {}
  copyDefaults(copy, guide)
  library.guides[guide.name] = copy
  return copy
end

-- Commands show the display name. Add a qualifier only when another guide
-- has the same name; reserve real names before assigning any such labels.
function QuestRelay:GuideChoices()
  local choices, counts, reserved = {}, {}, {}
  local library, previous = self:CharacterImports()
  local function add(key, guide, imported)
    if not guide then return end
    local name = guide.name or key
    counts[name:lower()] = (counts[name:lower()] or 0) + 1
    reserved[name:lower()] = true
    choices[#choices + 1] = {key=key, name=name, guide=guide, imported=imported}
  end
  for _, key in ipairs(self:GuideKeys()) do
    add(key, importedGuide(library, key, previous), true)
    add(key, QuestRelayGuides and QuestRelayGuides[key], false)
  end
  for _, entry in ipairs(choices) do
    local label = entry.name
    if counts[label:lower()] > 1 then
      local owner = self:GuideCharacterKey(entry.guide) or (entry.imported and "imported" or "desktop")
      label = entry.name .. " [" .. owner .. "]"
      if reserved[label:lower()] then
        label = label .. " [" .. (entry.guide.libraryId or entry.key) .. "]"
        while reserved[label:lower()] do label = label .. "+" end
      end
      reserved[label:lower()] = true
    end
    entry.label = label
  end
  table.sort(choices, function(a,b) return a.label < b.label end)
  return choices
end

-- Repair only recognizable standalone objectives, so imported guide progress and custom pins survive.
local checkedLootGuides = setmetatable({}, {__mode = "k"})
local function atOldLootPin(step, site)
  if step.zone ~= (site.oldZone or site.zone) then return false end
  if step.x == site.oldX and step.y == site.oldY then return true end
  if site.alternateOldPins then
    for _, pin in ipairs(site.alternateOldPins) do
      if step.x == pin[1] and step.y == pin[2] then return true end
    end
  end
  return false
end

local function matchesLootNpc(step, site, allowCorrected)
  return (not step.npc or step.npc == 0 or step.npc == site.oldNpcId or (allowCorrected and step.npc == site.npcId))
    and (not step.npcName or step.npcName == "" or step.npcName == site.oldNpc or (allowCorrected and step.npcName == site.npc))
end

local function correctedLootDetail(step, site)
  if type(step.detail) ~= "string" then return end
  if site.oldDetail then
    local objective = step.objectives and step.objectives[1]
    if step.title == site.title and step.detail == site.oldDetail and matchesLootNpc(step, site, true)
        and (not site.item or step.item == site.item)
        and (not objective or (objective.quest == step.quest and objective.index == site.objective
          and (not objective.name or objective.name == "" or objective.name == site.objectiveName))) then
      return site.instruction
    end
    return
  end
  if site.kind == "accept" then
    if step.title ~= site.title or (step.npc and step.npc ~= 0 and step.npc ~= site.npcId)
        or (step.item and step.item ~= 0 and step.item ~= site.item) then return end
    local expected = "Kill "..site.oldNpc..", loot the quest starter, then use it to accept the quest"
    if step.detail == expected or step.detail == "For Blackrock Spire · "..expected then
      return step.detail.." · "..site.instruction
    end
    return
  end
  local prefix = "Loot from "..site.oldNpc.." · Quest: "
  if step.detail:sub(1, #prefix) == prefix then
    return "Loot from "..site.npc..step.detail:sub(#("Loot from "..site.oldNpc) + 1)
  end
end

local function repairLootWaypoints(guide)
  if checkedLootGuides[guide] or not QuestRelayLootWaypoints then return end
  checkedLootGuides[guide] = true
  local steps = guide.steps or {}
  for i, step in ipairs(steps) do
    if step.quest == 2478 and step.kind == "collect" and step.title == "Collect Silixiz's Tower Key"
        and step.detail == "Loot from Foreman Silixiz · Quest: Mission: Possible But Not Probable"
        and step.zone == 17 and step.x == 54.8 and step.y == 5.97
        and (not step.npc or step.npc == 0 or step.npc == 7287)
        and (not step.npcName or step.npcName == "" or step.npcName == "Foreman Silixiz")
        and (not step.objectives or #step.objectives == 0
          or (#step.objectives == 1 and step.objectives[1].quest == 2478 and step.objectives[1].index == 5)) then
      step.title, step.detail = "Pickpocket Silixiz's Tower Key", "Use Stealth and Pick Pocket on Foreman Silixiz · Quest: Mission: Possible But Not Probable"
      step.npc, step.npcName, step.xp, step.minCombatLevel = 7287, "Foreman Silixiz", nil, nil
    end
    local site = step.quest and QuestRelayLootWaypoints[step.kind == "accept" and (step.quest.."/accept") or step.quest]
    if site and site.oldNpcId and matchesLootNpc(step, site, true)
        and step.kind == "collect" and (not step.objectives or #step.objectives <= 1)
        and step.zone == site.zone and step.x == site.x and step.y == site.y
        and type(step.detail) == "string" and step.detail:find("Loot from "..site.npc.." · Quest: ", 1, true) == 1 then
      step.npc, step.npcName = site.npcId, site.npc
    end
    local detail = site and step.kind == (site.kind or "collect") and atOldLootPin(step, site) and correctedLootDetail(step, site)
    if detail and (not site.oldNpcId or matchesLootNpc(step, site, false))
        and (not site.minItems or (type(step.title) == "string" and (tonumber(step.title:match("×(%d+)$")) or 0) >= site.minItems))
        and (not step.objectives or #step.objectives <= 1) then
      step.zone, step.zoneName, step.x, step.y = site.zone, site.zoneName or step.zoneName, site.x, site.y
      step.detail = detail
      if site.newTitle then step.title = site.newTitle end
      if site.oldNpcId or site.oldDetail then step.npc, step.npcName = site.npcId, site.npc end
      if site.minCombatLevel then step.minCombatLevel = math.max(step.minCombatLevel or 0, site.minCombatLevel) end
      step.walkPath = nil
      -- The preceding transit may carry the walk to the old camp. The next
      -- approach starts from that camp, even when the next action is a turn-in.
      local before = steps[i - 1]
      if before then
        before.arrivalPath = nil
        if before.kind == "travel" and atOldLootPin(before,site)
            and (not site.oldZoneName or before.title == "Travel to "..site.oldZoneName) then
          before.zone, before.zoneName = site.zone, site.zoneName or before.zoneName
          before.x, before.y, before.walkPath = step.x, step.y, nil
          if site.oldZoneName then
            before.title = "Travel to "..site.originName
            before.detail = (before.detail or ""):match("^(From .+) · about %d+ min$") or before.detail
          end
        end
      end
      local after = steps[i + 1]
      if after then
        after.walkPath = nil
        if site.oldZoneName and after.kind == "travel"
            and (after.detail or ""):match("^From (.+) · about %d+ min$") == site.oldZoneName then
          after.detail = "From "..site.originName
        end
      end
    end
  end
end

-- Older clipboard copies can shadow the desktop guide. Match the complete
-- itinerary before enriching the original objects that hold progress.
local comparedGuides = setmetatable({}, {__mode = "k"})
local function inheritRouteData(imported, written)
  local comparisons = comparedGuides[imported]
  if not comparisons then comparisons = setmetatable({}, {__mode="k"}); comparedGuides[imported] = comparisons end
  if comparisons[written] ~= nil then return comparisons[written] end
  comparisons[written] = false
  local a, b = imported.steps, written.steps
  if not a or not b or #a ~= #b then return end
  local hasWalks = false
  for index, step in ipairs(a) do
    local source = b[index]
    if step.id ~= source.id or step.kind ~= source.kind
        or step.zone ~= source.zone or step.x ~= source.x or step.y ~= source.y
        or step.title ~= source.title or QuestRelay:StepInstruction(step) ~= QuestRelay:StepInstruction(source)
        or (step.flightTo or 0) ~= (source.flightTo or 0) or (step.quest or 0) ~= (source.quest or 0) then return end
    if step.walkPath or step.arrivalPath then hasWalks = true end
  end
  for index, step in ipairs(a) do
    if not hasWalks then step.walkPath, step.arrivalPath = b[index].walkPath, b[index].arrivalPath end
    step.farmInfo = step.farmInfo or b[index].farmInfo
    local source = b[index]
    if written.stepDataVersion == 1 or source.dungeonId then step.dungeonId = source.dungeonId end
    if written.stepDataVersion == 1 and (step.trainerLesson or source.trainerLesson) then
      step.routePaymentCopper = source.routePaymentCopper
    end
    if written.stepDataVersion == 1 or source.professionProgress then step.professionProgress = source.professionProgress end
    if written.stepDataVersion == 1 or source.trainerLesson then step.trainerLesson = source.trainerLesson end
    if written.stepDataVersion == 1 or source.vendorPurchase then
      if source.vendorPurchase or step.vendorPurchase then step.shoppingItem = source.shoppingItem end
      step.vendorPurchase = source.vendorPurchase
    end
    if step.routePaymentCopper == nil then step.routePaymentCopper = b[index].routePaymentCopper end
    if step.kind == "transport" or step.kind == "fly" then step.arrival = step.arrival or b[index].arrival end
    if step.kind == "dungeon" then step.rewards = step.rewards or b[index].rewards end
  end
  if written.stepDataVersion == 1 then imported.stepDataVersion = 1 end
  comparisons[written] = true
  return true
end

function QuestRelay:GetGuide()
  if not QuestRelayDB then return nil end
  local playerKey, nameKey = self:GuidePlayerKey(), self:CharacterKey()
  if not playerKey then return nil end
  local library = importLibrary(playerKey)
  local previous = nameKey ~= playerKey and importLibrary(nameKey)
  local namedRealm = nameKey and nameKey:sub(-1) ~= "-"

  local written = QuestRelayGuides or {}
  local function prepare(guide, imported, explicit)
    if not guide then return end
    local personal = imported and ((library and library.guides[guide.name] == guide)
      or (namedRealm and previous and previous.guides[guide.name] == guide))
    if not personal then
      local owner = guideOwnership(guide, playerKey, nameKey)
      if owner == false or (not owner and not explicit) then return end
    end
    if imported and previous and previous.guides[guide.name] == guide then
      library = library or importLibrary(playerKey, true)
      adoptImport(previous, library, guide)
    end
    repairLootWaypoints(guide)
    if self.RepairDirectHandins then self:RepairDirectHandins(guide) end
    if imported then
      local disk = written[guide.name]
      if disk and disk.name == guide.name and guideOwnership(disk, playerKey, nameKey) ~= false then
        repairLootWaypoints(disk)
        if self.RepairDirectHandins then self:RepairDirectHandins(disk) end
        inheritRouteData(guide, disk)
      else
        local aliases = QuestRelayGuideAliases and QuestRelayGuideAliases[guide.name]
        if aliases then
          for _, alias in ipairs(aliases) do
            disk = written[alias]
            if disk and guideOwnership(disk, playerKey, nameKey) ~= false then
              repairLootWaypoints(disk)
              if self.RepairDirectHandins then self:RepairDirectHandins(disk) end
              if inheritRouteData(guide, disk) then break end
            end
          end
        end
      end
    end
    return guide
  end
  -- A manual /qr use choice wins for this character.
  local selections = QuestRelayDB.activeByCharacter
  local manual = selections[playerKey]
  local explicit = manual ~= nil
  if not manual and nameKey and nameKey ~= playerKey then
    manual = selections[nameKey]
    explicit = namedRealm
  end
  local guide
  if type(manual) == "table" then
    if manual.imported then
      guide = prepare(importedGuide(library, manual.key, previous), true, explicit)
    else
      local disk = written[manual.key]
      if manual.libraryId and (not disk or disk.libraryId ~= manual.libraryId) then
        disk = nil
        for key, entry in pairs(written) do
          if entry.libraryId == manual.libraryId then
            disk, manual = entry, {key=key, libraryId=entry.libraryId}
            break
          end
        end
      end
      guide = prepare(disk, false, explicit)
    end
  elseif manual then
    local oldWritten = written[manual]
    guide = prepare(importedGuide(library, manual, previous), true, explicit)
      or (oldWritten and (not oldWritten.libraryId or oldWritten.name == manual) and prepare(oldWritten, false, explicit))
    if not guide then
      -- An older selection stored a title; a desktop write can turn that
      -- title into several entries. Resolve it for this character.
      local current = written[QuestRelayActive]
      if current and current.name == manual then guide = prepare(current, false, explicit) end
      if not guide then
        for _, key in ipairs(self:GuideKeys()) do
          local candidate = written[key]
          if candidate and candidate.name == manual then guide = prepare(candidate, false, explicit); if guide then break end end
        end
      end
    end
    if guide and guide.libraryId then manual = { key=manual, libraryId=guide.libraryId } end
  end
  if guide then
    selections[playerKey] = manual
    return guide
  end

  -- Then the app's active guide, when it belongs to this character.
  local active = written[QuestRelayActive]
  if active and active.libraryId then guide = prepare(active)
  elseif QuestRelayActive then guide = prepare(importedGuide(library, QuestRelayActive, previous), true) or prepare(active) end
  if guide then return guide end

  -- Otherwise pick the guide written for this character.
  local keys = self:GuideKeys()
  for _, name in ipairs(keys) do
    guide = prepare(importedGuide(library, name, previous), true) or prepare(written[name])
    if guide then return guide end
  end
end

function QuestRelay:GuideKey(guide)
  if not guide then return nil end
  return guide.id or guide.name
end

local syncedDesktopProgress = setmetatable({}, {__mode = "k"})
function QuestRelay:State()
  local guide = self:GetGuide()
  local key = self:GuideKey(guide)
  if not key then return nil end
  local records = QuestRelayDB.progress
  local library, previous = self:CharacterImports(true)
  local legacy = QuestRelayDB.imported and QuestRelayDB.imported[guide.name] == guide
  if library and (legacy or library.guides[guide.name] == guide) then
    records = library.progress
    if legacy and previous and previous.progress[key] and not records[key] then
      records[key], previous.progress[key] = previous.progress[key], nil
    end
    -- Unselected legacy imports have no recorded owner. Preserve the
    -- old position for the first character who actually follows one.
    if legacy and not guide.progressAssigned then
      copyImportProgress(guide, library)
      guide.progressAssigned = true
    end
  elseif library then
    library.desktopProgress = library.desktopProgress or {}
    records = library.desktopProgress
    local old = QuestRelayDB.progress[key]
    if old and not records[key] and not QuestRelayDB.imported[key] then
      records[key], QuestRelayDB.progress[key] = old, nil
    end
  end
  local progress = records[key]
  local firstLoad = progress == nil
  if not progress then
    progress = { done = {}, current = nil, started = time() }
    records[key] = progress
  end
  progress.done = progress.done or {}
  if guide.id and syncedDesktopProgress[guide] ~= progress then
    -- Only changed marks in a new desktop snapshot override character actions.
    -- This also lets a local reset survive a reload of the same snapshot.
    local previous, written = progress.desktopDone or {}, {}
    for _, step in ipairs(guide.steps or {}) do
      if step.done ~= nil then
        local done = step.done == true
        if done then written[step.id] = true end
        if done ~= (previous[step.id] == true) then
          progress.done[step.id] = done or nil
          if not progress.browsing then progress.current = nil end
        end
      end
    end
    progress.desktopDone = written
    if firstLoad and guide.resumeStep then
      progress.current = guide.resumeStep
      progress.browsing = written[guide.resumeStep] == true
      progress.resumeBrowse = progress.browsing and guide.resumeStep or nil
    end
    syncedDesktopProgress[guide] = progress
  end
  if progress.browsing == nil then progress.browsing = false end
  if self.SyncDirectHandins then self:SyncDirectHandins(guide, progress) end
  return progress
end

function QuestRelay:Steps()
  local guide = self:GetGuide()
  return guide and guide.steps or {}
end

-- Older guides can list the full XP award after the Forever level cap. The
-- live bar applies to pending actions; browsing a completed action uses its plan.
function QuestRelay:StepXpAllowance(step)
  local guide = self:GetGuide()
  if (step.level or (guide and guide.startLevel) or 0) >= 60 then return 0 end
  local level = UnitLevel and UnitLevel("player")
  if not level or level < 59 or self:IsDone(step.id) then return nil end
  if level >= 60 then return 0 end
  local current, maximum = UnitXP and UnitXP("player"), UnitXPMax and UnitXPMax("player")
  if current and maximum and maximum > 0 then return math.max(0, maximum - current) end
end

-- Only navigation and display use the suggested flight. Quest progress and
-- proximity continue to refer to the actual walking destination.
function QuestRelay:NavigationStep(step)
  local flight = self.nearbyFlight
  return flight and flight.step == step and not self:IsBrowsing() and flight.card or step
end

-- Binding at an inn, waiting for a cooldown and using the stone share one step kind.
function QuestRelay:IsHearthBindStep(step)
  local title = step and step.kind == "hearth" and step.title
  return title and (title == "Set hearthstone" or title:find("^Set hearthstone[%s:]") ~= nil)
end

-- Older bind steps saved the exact inn pin but no NPC. Never infer the
-- innkeeper from the zone alone, or on a cooldown or return trip.
function QuestRelay:StepNpc(step)
  local id, name = step.npc, step.npcName
  if self:IsHearthBindStep(step) and ((id or 0) == 0 or not name or name == "") then
    for _, inn in ipairs(self.Innkeepers or {}) do
      if id == inn.id or ((id or 0) == 0 and step.zone == inn.zone and step.x == inn.x and step.y == inn.y
          and (not name or name == "" or name == inn.name)) then
        return inn.id, inn.name
      end
    end
  end
  return id, name
end

function QuestRelay:IsClassReview(step)
  return step and step.kind == "train" and not step.professionProgress and not step.trainerLesson
    and (step.quest or 0) == 0 and (step.npc or 0) > 0 and (step.title or ""):match("^Review .+ training with .+$")
end

function QuestRelay:StepInstruction(step)
  local detail = step.detail or ""
  -- Installed routes can still contain the old manual confirmation instruction.
  if self:LiftConnection(step) then
    detail = detail:gsub("Select Done after stepping off at the destination platform", "Walk off at the destination")
  elseif self:IsClassReview(step) then
    detail = detail:gsub("Mark this visit done after choosing your lessons%.", "Close the trainer window to continue.")
  elseif self:IsHearthBindStep(step) then
    local _, name = self:StepNpc(step)
    local place = step.title:match("^Set hearthstone:%s*(.+)$")
    local unnamed = detail:match("^Bind at the inn in .-, then return to the route(.*)$")
    local suffix = unnamed or detail:match("^Bind with .- in .-, then return to the route(.*)$")
    if suffix and suffix ~= "" and not suffix:find("^ · ") then return detail end
    if name and name ~= "" and (detail == "" or suffix) then
      return "Speak to " .. name .. (place and " in " .. place or "") .. ", then return to the route" .. (suffix or "")
    elseif place and unnamed then
      -- Some older city steps named the surrounding region.
      return "Bind at the inn in " .. place .. ", then return to the route" .. suffix
    end
  end
  return detail
end

function QuestRelay:DisplayStepDetail(step, xpLimit)
  step = self:NavigationStep(step)
  local detail = self:StepInstruction(step)
  if step.kind == "turnin" and xpLimit ~= nil then
    local raw, tail = detail:match("^Reward: (%d[%d,]*) XP(.*)$")
    if raw and (xpLimit == 0 or tonumber((raw:gsub(",", ""))) > xpLimit) then
      if tail == "" then return "" end
      if tail:sub(1, #" · ") == " · " then return tail:sub(#" · " + 1) end
    end
  end
  return detail
end

function QuestRelay:DisplayStepTitle(step, fallback)
  step = self:NavigationStep(step)
  local title = step.title or fallback
  if step.kind == "dungeon" and self:InsidePlannedDungeon(step) then
    return "Inside " .. self.InstanceDungeonNames[step.dungeonId]
  end
  if step.kind == "reputation" and title and title:find(" → ", 1, true) then
    return (title:gsub(" → ", " to "))
  end
  return title
end

-- Keep the index for the currently queried itinerary. Clipboard imports and
-- desktop replacements can have the same name and length but new steps.
local indexedSteps, indexedLength, indexById
local function stepIndex(steps, stepId)
  if not stepId then return nil end
  if steps ~= indexedSteps or #steps ~= indexedLength then
    indexedSteps, indexedLength, indexById = steps, #steps, {}
    for i, step in ipairs(steps) do
      if step.id and not indexById[step.id] then indexById[step.id] = i end
    end
    return indexById[stepId]
  end
  local cached = indexById[stepId]
  if cached and steps[cached] and steps[cached].id == stepId then return cached end
  -- An existing table can also be edited in place. Repair a changed or
  -- missing ID without discarding all the other valid lookups.
  for index, step in ipairs(steps) do
    if step.id == stepId then indexById[stepId] = index; return index end
  end
  indexById[stepId] = nil
  return nil
end

function QuestRelay:StepIndex(stepId)
  if not stepId then return nil end
  return stepIndex(self:Steps(), stepId)
end

function QuestRelay:StepById(stepId)
  if not stepId then return nil end
  local steps = self:Steps()
  local index = stepIndex(steps, stepId)
  return index and steps[index] or nil
end

function QuestRelay:IsDone(stepId)
  local state = self:State()
  return state and state.done[stepId] == true or false
end

local function firstUndone(steps, done)
  -- Quest credit, manual navigation and resets can all change the live marks.
  -- Read them directly without resolving the guide and player for every row.
  for _, step in ipairs(steps) do
    if not done or done[step.id] ~= true then return step end
  end
  return nil
end

function QuestRelay:FirstUndone()
  local state = self:State()
  return firstUndone(self:Steps(), state and state.done)
end

function QuestRelay:CurrentStep()
  local state = self:State()
  if not state then return nil end
  local steps = self:Steps()
  local index = stepIndex(steps, state.current)
  local step = index and steps[index]
  -- Prev/Next can browse completed steps; the normal route skips them.
  if step and (state.browsing or state.done[step.id] ~= true) then return step end
  step = firstUndone(steps, state.done)
  state.current = step and step.id or nil
  state.browsing = false
  return step
end

function QuestRelay:IsBrowsing()
  local state = self:State()
  return state and state.browsing == true or false
end

-- Older guides could attach coordinates to this inventory instruction.
function QuestRelay:IsBagPickupStep(step)
  return step and step.kind == "accept" and (tonumber(step.item) or 0) > 0
    and step.detail and step.detail:find(" in your bags to accept the quest", 1, true) ~= nil
end

-- Projected XP can differ from live XP. Only a known combat floor pauses guidance.
function QuestRelay:CombatLevelWait(step)
  local needed = step and tonumber(step.minCombatLevel)
  if not needed or needed < 1 or needed > 60 then return nil end
  local actual = UnitLevel and UnitLevel("player")
  if actual and actual > 0 and actual < needed then return needed, actual end
end

function QuestRelay:ResumeProgress()
  local state = self:State()
  if state and (not state.resumeBrowse or state.resumeBrowse ~= state.current) then state.browsing = false end
end

function QuestRelay:NextSteps(count)
  local current = self:CurrentStep()
  local out = {}
  local state = self:State()
  if not current and state then return out end -- CurrentStep already checked the whole itinerary.
  local steps = self:Steps()
  local start = current and (stepIndex(steps, current.id) or 0) or 0
  for index = start + 1, #steps do
    if not state or state.done[steps[index].id] ~= true then
      out[#out + 1] = steps[index]
      if #out >= (count or 3) then break end
    end
  end
  return out
end

function QuestRelay:Progress()
  local steps = self:Steps()
  local state = self:State()
  if not state then return 0, #steps end
  local marks = state.done
  local done = 0
  for _, step in ipairs(steps) do
    if marks[step.id] == true then done = done + 1 end
  end
  return done, #steps
end

function QuestRelay:MarkDone(stepId, silent)
  local state = self:State()
  local step = stepId and self:StepById(stepId) or self:CurrentStep()
  if not state or not step then return end
  state.done[step.id] = true
  state.resumeBrowse = nil
  state.browsing = false
  local nextStep = self:FirstUndone()
  state.current = nextStep and nextStep.id or nil
  self:RefreshAll()
  if not silent then
    self:Print("Step done: " .. self:DisplayStepTitle(step, step.id))
  end
  if self.OnProgressChanged then self:OnProgressChanged() end
end

function QuestRelay:Unmark(stepId)
  local state = self:State()
  if not state or not stepId then return end
  state.done[stepId] = nil
  local receipts = state.dungeonReceipts and state.dungeonReceipts[self:ObservationKey()]
  if receipts then receipts[stepId] = nil end
  state.resumeBrowse = nil
  local counts = state.deliveries and state.deliveries[self:CharacterKey()]
  if counts then counts[stepId] = nil end
  state.current = stepId
  self:RefreshAll()
  if self.OnProgressChanged then self.OnProgressChanged() end
end

function QuestRelay:SetCurrent(stepId, browsing)
  local state = self:State()
  if not state or not self:StepById(stepId) then return end
  self.lastFarmKill = nil
  state.current = stepId
  -- Prev/Next and clicking a step are deliberate navigation: keep the chosen step
  -- even when it is already marked done.
  state.browsing = browsing == true
  state.resumeBrowse = nil
  self:RefreshAll()
end

function QuestRelay:Next()
  local steps = self:Steps()
  local current = self:CurrentStep()
  if not current then return end
  local index = self:StepIndex(current.id)
  if index and index < #steps then
    local nextStep = steps[index + 1]
    -- Walk through completed steps while browsing, but resume normal progress as soon
    -- as the next step is still unfinished.
    self:SetCurrent(nextStep.id, self:IsDone(nextStep.id))
  elseif index == #steps and self:IsBrowsing() and not self:FirstUndone() then
    -- Leave review mode so CurrentStep returns to the completion screen.
    self:SetCurrent(current.id, false)
  end
end

function QuestRelay:Prev()
  local steps = self:Steps()
  local current = self:CurrentStep()
  -- Guide complete sits one position after the final step.
  local index = current and self:StepIndex(current.id) or (#steps + 1)
  if index and index > 1 then
    self:SetCurrent(steps[index - 1].id, true)
  end
end

function QuestRelay:GuideName()
  local guide = self:GetGuide()
  return guide and guide.name or "No guide"
end

-- Older exports list exactly which tools to loot, but encode only the first ID.
local legacyBoxes = {
  [3568] = {"Open Box of Empty Vials", {"Empty Vial Labeled #1",10687,10691}, {"Empty Vial Labeled #2",10688,10692},
    {"Empty Vial Labeled #3",10689,10693}, {"Empty Vial Labeled #4",10690,10694}},
  [4743] = {"Open Vaelan's Gift", {"Orb of Draconic Energy",12300,12324}, {"Unforged Seal of Ascension",12323,12324}},
}

function QuestRelay:BundleItems(step)
  local item = step.shoppingItem
  if not item or step.kind ~= "use" then return end
  if item.bundleItems then return item.bundleItems end
  local box = legacyBoxes[step.quest]
  if not box or step.title ~= box[1] or item.bagTarget ~= 1 or type(step.detail) ~= "string" then return end
  local rows, names = {}, {}
  for i = 2, #box do
    local name, id, result = unpack(box[i])
    if step.detail:find(name, 1, true) then
      names[#names+1], rows[#rows+1] = name, {id=id, count=1, result=result}
    end
  end
  if rows[1] and rows[1].id == item.id and table.concat(names,", ") == step.detail then return rows end
end

function QuestRelay:ShoppingProgress(step)
  local contents = self:BundleItems(step)
  if contents then
    local ready, target, unknown = 0, 0, false
    for _, row in ipairs(contents) do
      local count = self:BagItemCount(row.id)
      local result = row.result and self:BagItemCount(row.result)
      target = target + row.count
      if result and result > 0 then ready = ready + row.count
      elseif count then ready = ready + math.min(row.count, count)
      else unknown = true end
    end
    if unknown then return nil, target end
    return ready, target, true
  end
  local item = step.shoppingItem
  local target = item.bagTarget
  local perCredit = item.perObjectiveCredit
  -- Guides exported before the exchange metadata already identify this exact
  -- Alliance rescue and its key. Other shopping steps keep their bag target.
  if not perCredit and step.quest == 94888 and item.id == 265821 then perCredit = 1 end
  if perCredit and perCredit > 0 and step.objectives and #step.objectives == 1 then
    local focused = self:StepObjectives(step)
    local row = #focused == 1 and focused[1].objective
    if row and row.done then target = 0
    elseif row and row.have and row.need and row.need > 0 then
      target = math.min(target, math.ceil(perCredit * math.max(0, row.need - row.have)))
    end
  end
  return self:BagItemCount(item.id), target
end

function QuestRelay:ShoppingProgressText(step)
  if not step or not step.shoppingItem then return nil end
  local have, target, bundle = self:ShoppingProgress(step)
  if bundle then return string.format("%d/%d items ready", have, target) end
  if target == 0 then return "Objective complete" end
  if have then return string.format("%d/%d in bags", have, target) end
  return "Check bags and press Done"
end

local function publicNumber(value)
  return type(value) == "number" and (not issecretvalue or not issecretvalue(value))
end

-- Use the native FactionData layout for both client APIs.
function QuestRelay:ReadFactionRow(modern, legacy, key)
  if modern then
    local ok, row = pcall(modern, key)
    if ok and type(row) == "table" then return row end
  end
  if legacy then
    local ok, name, _, rank, lo, hi, value, atWar, _, header, collapsed, hasRep, _, _, id = pcall(legacy, key)
    if ok and name then
      return {factionID=id, name=name, reaction=rank, currentStanding=value, currentReactionThreshold=lo,
        nextReactionThreshold=hi, atWar=atWar, isHeader=header, isCollapsed=collapsed, isHeaderWithRep=hasRep}
    end
  end
end

function QuestRelay:FactionHasStanding(row, id)
  if not row or not publicNumber(row.currentStanding) then return false end
  if not row.isHeader or row.isHeaderWithRep then return true end
  if not publicNumber(row.reaction) or row.reaction < 1 or row.reaction > 8 then return false end
  -- Forever can omit the header-with-reputation flag on Steamwheedle Cartel.
  -- Other unflagged headers need a real standing inside a nonempty bar.
  local value, lo, hi = row.currentStanding, row.currentReactionThreshold, row.nextReactionThreshold
  local insideBar = publicNumber(lo) and publicNumber(hi) and hi > lo and value >= lo and value <= hi
  if id == 169 then return value ~= 0 or insideBar end
  return value ~= 0 and insideBar
end

function QuestRelay:FactionStandingByID(id)
  local row = self:ReadFactionRow(C_Reputation and C_Reputation.GetFactionDataByID, GetFactionInfoByID, id)
  if self:FactionHasStanding(row, id) and (not row.factionID or row.factionID == id) then return row end
end

function QuestRelay:LiveFactionStanding(id)
  local ok, row = pcall(self.FactionStandingByID, self, id)
  if not ok or not row then return end
  local name = row.name
  if (issecretvalue and issecretvalue(name)) or type(name) ~= "string" or name == "" then name = nil end
  return row.currentStanding, name
end

function QuestRelay:ReputationFarmProgress(step)
  local target = step and step.kind == "reputation" and step.reputationTarget
  if type(target) ~= "table" or type(target.faction) ~= "number" or target.faction <= 0
      or type(target.points) ~= "number" then return nil end
  local value, name = self:LiveFactionStanding(target.faction)
  return value, target.points, name or target.name
end

-- Previous can select a manually completed farm. For the selected step, live
-- standing decides whether to track it, independently of the route's checkmark.
function QuestRelay:FarmTrackingActive(step)
  local current, goal = self:ReputationFarmProgress(step)
  if current ~= nil then return current < goal, true end
  return not self:IsDone(step.id), false
end

-- Older routes exported the suggested mix in the detail text. Only extend
-- that list to unlisted pirates where the Forever award and gray tier agree.
local bloodsailCrew = {[4505]=43, [1562]=40, [1565]=44, [1653]=44, [1561]=40, [4506]=43, [1563]=42, [1564]=42}
local bloodsailOfficers = {[2545]=39, [2546]=48, [2547]=43, [2548]=47, [2549]=43, [2550]=46, [2551]=43}
local pirateTowns = {[21]=true, [369]=true, [470]=true, [577]=true}

local function legacyPirateRates(self, step)
  local faction = step.reputationTarget and step.reputationTarget.faction
  if not pirateTowns[faction] then return end
  local standing
  if faction == 21 then
    standing = self:ReputationFarmProgress(step)
  else
    standing = self:LiveFactionStanding(21)
  end
  local level = UnitLevel and UnitLevel("player") or step.level
  if type(standing) ~= "number" or standing >= 9000 or type(level) ~= "number" or level <= 0 then return end
  local gray = level <= 5 and 0 or level <= 39 and level - 5 - math.floor(level / 10)
    or level - 1 - math.floor(level / 5)
  return function(id)
    local minLevel = bloodsailCrew[id] or bloodsailOfficers[id]
    if not minLevel then return end
    local base = bloodsailCrew[id] and 5 or 25
    if minLevel <= gray then base = base * 0.2 end
    if faction == 21 then return base end
    return bloodsailCrew[id] and base / 2 or math.floor(base / 2)
  end, step.level ~= nil and level ~= step.level
end

local function legacyMixRate(detail, target)
  local _, pos = detail:find(", " .. target.name .. " ×", 1, true)
  if not pos then return end
  local count, rate = detail:sub(pos + 1):match("^([^()]+) %(([%d.,]+) rep/kill%)")
  if not rate or tonumber((count:gsub("%D", ""))) ~= target.count then return end
  -- The planner emitted at most two decimal places using the user's locale.
  local whole, fraction = rate:match("^(.*)[.,](%d%d?)$")
  rate = whole and (whole:gsub("[.,]", "") .. "." .. fraction) or rate:gsub("[.,]", "")
  rate = tonumber(rate)
  if rate and rate > 0 then return rate end
end

local function farmKillGroups(self, step)
  local byNpc, groups = {}, {}
  local function newGroup(rate)
    local group = {rate = rate, names = {}, ids = {}}
    groups[#groups + 1] = group
    return group
  end
  local function add(group, id)
    if id and not byNpc[id] then
      byNpc[id] = group
      group.ids[#group.ids + 1] = id
    end
  end
  local targets = step.killTargets or {{npc = step.npc, name = step.npcName, count = step.killTarget}}
  local pirateRate, levelChanged
  for _, target in ipairs(targets) do
    if bloodsailCrew[target.npc] or bloodsailOfficers[target.npc] then
      pirateRate, levelChanged = legacyPirateRates(self, step)
      break
    end
  end
  if step.killGroups then
    for _, spec in ipairs(step.killGroups) do
      local tiers = {}
      for _, id in ipairs(spec.npcs) do
        local rate = (levelChanged and pirateRate(id)) or spec.repPerKill
        tiers[rate] = tiers[rate] or newGroup(rate)
        add(tiers[rate], id)
      end
    end
  else
    local byRate, piratePools = {}, {}
    local detail = ", " .. (step.detail or "")
    for _, target in ipairs(targets) do
      local id = target.npc
      local knownRate = pirateRate and pirateRate(id)
      local rate = (levelChanged and knownRate) or (target.name and legacyMixRate(detail, target))
      rate = rate or knownRate
      if id and rate then
        byRate[rate] = byRate[rate] or newGroup(rate)
        add(byRate[rate], id)
        if knownRate == rate then
          local family = bloodsailCrew[id] and bloodsailCrew or bloodsailOfficers
          piratePools[family] = piratePools[family] or {}
          piratePools[family][rate] = byRate[rate]
        end
      end
    end
    for family, rates in pairs(piratePools) do
      for id in pairs(family) do
        local group = rates[pirateRate(id)]
        if group then add(group, id) end
      end
    end
  end
  for _, target in ipairs(targets) do
    local group = byNpc[target.npc]
    if group and target.name then group.names[#group.names + 1] = target.name end
  end
  for _, group in ipairs(groups) do
    local names, ids = group.names, group.ids
    if #names > 0 and #ids > 1 then
      local crew, officers = true, true
      for _, id in ipairs(ids) do
        crew, officers = crew and bloodsailCrew[id], officers and bloodsailOfficers[id]
      end
      if crew and #ids == 8 then group.label, group.tableLabel = "Any regular Bloodsail crew", "Regular Bloodsail crew"
      elseif officers and #ids == 7 then group.label, group.tableLabel = "Any named Bloodsail pirate", "Named Bloodsail pirates"
      elseif crew and #names > 2 then group.label = "Listed Bloodsail crew"
      elseif officers and #names > 2 then group.label = "Listed named Bloodsail pirates"
      elseif #names == 1 then group.label = names[1] .. " or equivalent camp mobs"
      else group.label = table.concat(names, ", ", 1, #names - 1) .. " or " .. names[#names] end
    end
  end
  return byNpc
end

local function estimatedKillsLeft(pool, current, goal)
  if pool and pool.rate > 0 and current ~= nil then
    return math.ceil(math.max(0, goal - current) / pool.rate)
  end
end

-- Older guide strings and Guides.lua files only included the quota in the title.
local function savedGrindProgress(self, step, target)
  if not step or step.kind ~= "reputation" then return nil end
  if step.killTargets and not target then return nil end
  local need = tonumber(target and target.count or step.killTarget)
  local name = target and target.name or step.npcName
  local npc = target and target.npc or step.npc
  if not need or not name or name == "" then
    -- Grouping separators can be regular, nonbreaking or narrow nonbreaking spaces.
    local digits, legacyName = (step.title or ""):match("^Grind (%d[%d,.'’   ]*) (.+)$")
    if not digits or (name and name ~= "" and name ~= legacyName) then return nil end
    need = need or tonumber((digits:gsub("[^%d]", "")))
    name = legacyName
  end
  if not need or need <= 0 or need >= math.huge or need ~= math.floor(need) then return nil end
  local state = self:State()
  local counts = state and state.grindKills and state.grindKills[self:CharacterKey()]
  local entry = counts and counts[step.id]
  if entry and target then entry = entry.targets and entry.targets[npc] end
  if entry and entry.need == need and entry.npc == npc and entry.name == name then
    return entry.have, need, name
  end
  return 0, need, name
end

function QuestRelay:GrindKillProgress(step, target)
  local have, need, name = savedGrindProgress(self, step, target)
  if need and not target then
    local pool = farmKillGroups(self, step)[step.npc]
    if pool then
      return have, need, pool.label or name, estimatedKillsLeft(pool, self:ReputationFarmProgress(step))
    end
  end
  return have, need, name
end

function QuestRelay:GrindKillHeadline(step)
  local have, need, name, left = self:GrindKillProgress(step)
  if need then
    return "Kill " .. name, self:ObjectiveCountText({have=have, need=need, farmKillsLeft=left})
  end
end

local recentGrindDeaths = {}
function QuestRelay:RecordGrindKill(guid, targetName)
  if (issecretvalue and issecretvalue(guid)) or type(guid) ~= "string" then return end
  local previous = self.lastFarmKill
  if previous and previous.guid == guid and GetTime() - previous.at < 5 then return end
  self.lastFarmKill = nil
  local step = self:CurrentStep()
  if not step then return end
  local kind, id = guid:match("^(%a+)%-[^-]+%-[^-]+%-[^-]+%-[^-]+%-(%d+)%-")
  if kind ~= "Creature" and kind ~= "Vehicle" then return end
  id = tonumber(id)
  if step.kind ~= "reputation" then
    if self.ObserveFarmKill and (step.kind == "collect" or step.kind == "kill") then
      self:ObserveFarmKill(step, id, guid, previous)
    end
    return
  end
  local alternatives = farmKillGroups(self, step)
  local pool = alternatives[id]
  local target
  if step.killTargets then
    local filled
    for _, mob in ipairs(step.killTargets) do
      if mob.npc == id or (pool and alternatives[mob.npc] == pool) then
        local have, need = savedGrindProgress(self, step, mob)
        if need and have < need then
          if mob.npc == id then target = mob break end
          target = target or mob
        elseif need and (not filled or mob.npc == id) then
          filled = mob
        end
      end
    end
    target = target or filled
    if not target then return end
  end
  local have, need, name = savedGrindProgress(self, step, target)
  if not need then return end
  local npc = target and target.npc or tonumber(step.npc) or 0
  if npc > 0 then
    if id ~= npc and (not pool or alternatives[npc] ~= pool) then return end
  else
    -- A legacy import can have a name only. Use a name tied to this exact GUID.
    if issecretvalue and issecretvalue(targetName) then return end
    if not targetName then
      local unit = UnitTokenFromGUID and UnitTokenFromGUID(guid)
      if issecretvalue and issecretvalue(unit) then return end
      if not unit then
        local target = UnitGUID("target")
        if not (issecretvalue and issecretvalue(target)) and target == guid then unit = "target" end
      end
      if unit then targetName = UnitName(unit) end
    end
    if (issecretvalue and issecretvalue(targetName)) or targetName ~= name then return end
  end
  -- The plan's suggested mix can run out before the reputation target does.
  local active, live = self:FarmTrackingActive(step)
  if not active or (have >= need and not (pool and live)) then return end
  local character = self:CharacterKey()
  if not character then return end
  local now = GetTime()
  for key, expires in pairs(recentGrindDeaths) do
    if expires <= now then recentGrindDeaths[key] = nil end
  end
  if recentGrindDeaths[guid] then return end
  recentGrindDeaths[guid] = now + 5
  if self.ObserveFarmKill then self:ObserveFarmKill(step, id, guid, previous) end
  local state = self:State()
  state.grindKills = state.grindKills or {}
  state.grindKills[character] = state.grindKills[character] or {}
  local counts = state.grindKills[character]
  if target then
    local entry = counts[step.id]
    if not (entry and entry.targets) then entry = {targets = {}}; counts[step.id] = entry end
    entry.targets[npc] = { have = have + 1, need = need, npc = npc, name = name }
  else
    counts[step.id] = { have = have + 1, need = need, npc = step.npc, name = name }
  end
  if self.Compass and self.Compass:IsVisible() then self:RefreshCompass() end
  if self.RefreshUI and self.Frame and self.Frame:IsVisible() then self:RefreshUI() end
end

function QuestRelay:IsShadowyPotionStep(step)
  return step and step.kind == "use" and step.item == 18802 and
    (step.quest == 7623 or step.quest == 7624 or step.quest == 7625)
end

function QuestRelay:TracksDungeonQuests(step)
  return step and step.kind == "dungeon" and not step.shoppingItem and
    ((step.rewards and #step.rewards > 0) or (step.objectives and #step.objectives > 0))
end

-- A shared stop stays open until every referenced quest has actual credit.
function QuestRelay:QuestCreditCoversStep(step, questId, state, current)
  if self:IsShadowyPotionStep(step) then
    return step.quest == questId and state.turnedIn and state.turnedIn[questId]
  end
  -- Quest counters can credit multiple deliveries against the same stack.
  -- Shopping is checked separately against physical bags when it is current.
  -- One tracked fragment cannot complete a run shared by other quests.
  if questId and step.quest == questId and legacyBoxes[questId] and self:BundleItems(step) then return true end
  if step.shoppingItem or step.kind == "reputation" or self:TracksDungeonQuests(step) then return false end
  local repeats = self.RepeatableQuests or {}
  if (repeats[step.quest] or repeats[questId]) and step ~= current then return false end
  if not step.objectives then return questId ~= nil and step.quest == questId end
  if questId and step.quest ~= questId then
    local belongs = false
    for _, ref in ipairs(step.objectives) do
      if ref.quest == questId then belongs = true break end
    end
    if not belongs then return false end
  end
  local pending = {}
  for _, ref in ipairs(step.objectives) do
    if repeats[ref.quest] and step ~= current then return false end
    if ref.quest ~= questId and not (state.turnedIn and state.turnedIn[ref.quest] and not repeats[ref.quest]) then
      pending[ref.quest] = (pending[ref.quest] or 0) + 1
    end
  end
  if not next(pending) then return true end
  -- QUEST_TURNED_IN can precede the bag update. Keep the just-spent share
  -- reserved during this check, then use the remaining costs on the next update.
  for _, row in ipairs(self:StepObjectives(step, state, questId)) do
    local id = row.quest.id
    if pending[id] and row.objective.done then
      pending[id] = pending[id] - 1
      if pending[id] == 0 then pending[id] = nil end
    end
  end
  return not next(pending)
end

-- A live offering consumes its own materials. Other quests may still need
-- the same item, so their share of a combined shopping step stays open.
local function offeringFulfilled(step, questId, currentOffering)
  local parent = QuestRelay.SummonParents and QuestRelay.SummonParents[step.quest]
  if not parent or (questId ~= step.quest and questId ~= parent) then return false end
  if step.quest == questId and QuestRelay.RepeatableQuests and QuestRelay.RepeatableQuests[questId] and not currentOffering then
    return false
  end
  for _, ref in ipairs(step.objectives or {}) do
    if ref.quest ~= step.quest then return false end
  end
  return true
end

-- A direct exchange can consume its stack before BAG_UPDATE. Its native
-- receipt proves this one purchase and delivery, even for a repeatable quest.
local function creditExchangeShopping(self, questId, current, state)
  if not current or current.quest ~= questId or not current.shoppingItem or state.browsing then return false end
  local handin = QuestRelayCompleteHandins and QuestRelayCompleteHandins[questId]
  local cost = handin and handin.directNpc and #handin.items == 1 and handin.items[1]
  if not cost or current.shoppingItem.id ~= cost[1] or current.shoppingItem.bagTarget ~= cost[2] then return false end
  for _, ref in ipairs(current.objectives or {}) do
    if ref.quest ~= questId then return false end
  end
  local steps = self:Steps()
  local index = self:StepIndex(current.id)
  if not index then return false end
  for i = index + 1, #steps do
    local nextStep = steps[i]
    if nextStep.quest == questId then
      if nextStep.kind ~= "turnin" or state.done[nextStep.id] then return false end
      state.done[current.id], state.done[nextStep.id] = true, true
      return true
    end
  end
  return false
end

-- Both planner exports formerly omitted the count but wrote this exact title.
function QuestRelay:DeliveryCount(step)
  if not step or step.kind ~= "reputation" or type(step.quest) ~= "number" or step.quest <= 0 then return end
  local count = step.deliveryCount
  if count == nil then
    if type(step.questName) ~= "string" or step.questName == "" or type(step.title) ~= "string" then return end
    local prefix = "Turn in " .. step.questName
    if step.title == prefix then return 1 end
    if step.title:sub(1, #prefix) ~= prefix then return end
    local digits = step.title:sub(#prefix + 1):match("^ ×(%d+)$")
    count = digits and tonumber(digits)
  end
  if type(count) == "number" and count > 0 and count <= 9007199254740991 and count == math.floor(count) then return count end
end

function QuestRelay:DeliveryProgress(step)
  local target = self:DeliveryCount(step)
  if not target then return end
  local state = self:State()
  local counts = state and state.deliveries and state.deliveries[self:CharacterKey()]
  local entry = counts and counts[step.id]
  return entry and entry.quest == step.quest and entry.target == target and entry.have or 0, target
end

function QuestRelay:IsReputationHeading(step)
  return step and step.kind == "reputation" and (step.quest or 0) == 0 and not step.reputationTarget
    and (step.title or ""):match("^Level %d+ reputation: .+ to %a+$") and (step.detail or ""):find(" reputation.", 1, true)
end

local function creditDelivery(self, questId, state, current)
  -- Previewing a later visit must never consume its receipts ahead of time.
  local step = state.browsing and self:FirstUndone() or current
  local heading
  if self:IsReputationHeading(step) then
    -- The planner puts a faction summary immediately before its first action.
    -- A matching receipt proves the player already started that first exchange.
    heading = step
    local index = self:StepIndex(step.id)
    step = index and self:Steps()[index + 1]
  end
  if not step or step.quest ~= questId or state.done[step.id] then return false end
  local have, target = self:DeliveryProgress(step)
  local character = target and self:CharacterKey()
  if not character then return false end
  state.deliveries = state.deliveries or {}
  state.deliveries[character] = state.deliveries[character] or {}
  state.deliveries[character][step.id] = {quest = questId, target = target, have = have + 1}
  if heading then
    state.done[heading.id] = true
    if not state.browsing then state.current = step.id end
  end
  if have + 1 >= target then
    state.done[step.id] = true
    if not state.browsing then state.current = nil end
  end
  if self.OnProgressChanged then self:OnProgressChanged() end
  return true
end

function QuestRelay:CompleteQuestSteps(questId)
  if not questId then return end
  local key = self:ObservationKey()
  if key then
    QuestRelayDB.completedQuestsByCharacter = QuestRelayDB.completedQuestsByCharacter or {}
    local history = QuestRelayDB.completedQuestsByCharacter[key] or {}
    history[questId] = true
    QuestRelayDB.completedQuestsByCharacter[key] = history
  end
  local state = self:State()
  if not state then return end
  state.turnedIn = state.turnedIn or {}
  if not (self.RepeatableQuests and self.RepeatableQuests[questId]) then state.turnedIn[questId] = true end
  local current = self:CurrentStep()
  if creditDelivery(self, questId, state, current) then return end
  local steps = self:Steps()
  local first, last = 1, 0
  if self.SummonParents and self.SummonParents[questId] and self.RepeatableQuests and self.RepeatableQuests[questId] then
    -- A native receipt also proves the spent ingredients for this offering.
    -- Use the first outstanding visit when the player hands it in off route.
    for i, step in ipairs(steps) do
      if step.quest == questId and step.kind == "turnin" then
        if not state.done[step.id] then last = i; break end
        first = i + 1
      end
    end
  end
  local changed = creditExchangeShopping(self, questId, current, state)
  if current and current.kind == "dungeon" and not state.browsing and not state.done[current.id] then
    -- A repeatable's permanent completion flag belongs to an earlier visit.
    -- Keep its actual receipt only for the active run, including across reload.
    if key and self.RepeatableQuests and self.RepeatableQuests[questId] then
      for _, reward in ipairs(current.rewards or {}) do
        if reward.id == questId then
          state.dungeonReceipts = state.dungeonReceipts or {}
          local visits = state.dungeonReceipts[key] or {}
          visits[current.id] = visits[current.id] or {}
          visits[current.id][questId] = true
          state.dungeonReceipts[key] = visits
          break
        end
      end
    end
    if self:DungeonRunQuestsComplete(current, state, questId) then state.done[current.id], changed = true, true end
  end
  for i, step in ipairs(steps) do
    if not state.done[step.id] and (offeringFulfilled(step, questId, i >= first and i <= last)
        or self:QuestCreditCoversStep(step, questId, state, current)) then
      state.done[step.id] = true
      changed = true
    end
  end
  if changed then
    local nextStep = self:FirstUndone()
    state.current = nextStep and nextStep.id or nil
    self:RefreshAll()
    if self.OnProgressChanged then self.OnProgressChanged() end
  end
end

function QuestRelay:MarkAccept(questId)
  if not questId then return end
  local current = self:CurrentStep()
  if current and current.kind == "accept" and current.quest == questId then
    self:MarkDone(current.id, true)
    return
  end
  if self.RepeatableQuests and self.RepeatableQuests[questId] then return end
  -- The guide may already be ahead of the player: mark the matching accept step.
  local state = self:State()
  if not state then return end
  local changed = false
  for _, step in ipairs(self:Steps()) do
    if step.kind == "accept" and step.quest == questId and not state.done[step.id] then
      state.done[step.id] = true
      changed = true
      break
    end
  end
  if changed then
    local nextStep = self:FirstUndone()
    state.current = nextStep and nextStep.id or nil
    self:RefreshAll()
    if self.OnProgressChanged then self.OnProgressChanged() end
  end
end

function QuestRelay:QuestNameFor(questId)
  if not questId then return nil end
  for _, step in ipairs(self:Steps()) do
    if step.quest == questId and step.questName and step.questName ~= "" then
      return step.questName
    end
  end
  return nil
end

local function instanceArea(self)
  if GetInstanceInfo and self.InstanceAreas then
    local ok, _, _, _, _, _, _, _, world = pcall(GetInstanceInfo)
    if ok and publicNumber(world) then return self.InstanceAreas[world] end
  end
end

function QuestRelay:CurrentDungeonWing()
  local areas = self.InstanceFloorWings and self.InstanceFloorWings[instanceArea(self)]
  if areas and C_Map and C_Map.GetBestMapForUnit then
    local ok, floor = pcall(C_Map.GetBestMapForUnit, "player")
    if ok and publicNumber(floor) then return areas[floor] end
  end
end

function QuestRelay:InsidePlannedDungeon(step)
  if not step or step.kind ~= "dungeon" or not step.dungeonId or self:IsBrowsing() or step ~= self:CurrentStep()
    or self:IsDone(step.id) or not IsInInstance or not IsInInstance()
    or not UnitIsDeadOrGhost or UnitIsDeadOrGhost("player") then return false end
  local name = self.InstanceDungeonNames and self.InstanceDungeonNames[step.dungeonId]
  return name and step.title == "Run " .. name and (instanceArea(self) == step.dungeonId or self:CurrentDungeonWing() == step.dungeonId)
end

function QuestRelay:InteractionNpcId()
  if not UnitGUID then return end
  local ok, guid = pcall(UnitGUID, "npc")
  if ok and not (issecretvalue and issecretvalue(guid)) and type(guid) == "string" then
    return tonumber(guid:match("^Creature%-%d+%-%d+%-%d+%-%d+%-(%d+)%-"))
  end
end

function QuestRelay:PlayerPos()
  -- GetRealZoneText gives the parent zone the guides use ("Durotar"); GetZoneText can
  -- return a subzone ("Valley of Trials") inside it.
  local realZone = GetRealZoneText and GetRealZoneText()
  local zoneName = (realZone and realZone ~= "" and realZone)
    or (GetZoneText and GetZoneText())
    or "Unknown"
  local instance = instanceArea(self)
  if instance then return zoneName, nil, nil, instance end
  if IsInInstance and IsInInstance() then return zoneName, nil, nil end
  local x, y, area
  local function usable(px, py)
    return type(px) == "number" and type(py) == "number" and px >= 0 and px <= 1
      and py >= 0 and py <= 1 and (px ~= 0 or py ~= 0)
  end
  if C_Map and C_Map.GetBestMapForUnit and C_Map.GetPlayerMapPosition then
    local map = C_Map.GetBestMapForUnit("player")
    -- A city or cave can have its own coordinate grid. Ask for the player's
    -- position on the exact outdoor map whose area ID the planner will receive.
    if map and self.ZoneMaps then
      local candidate = map
      for _ = 1, 8 do
        for id, uiMap in pairs(self.ZoneMaps) do
          if uiMap == candidate then area, map = id, uiMap; break end
        end
        if area then break end
        local info = C_Map.GetMapInfo and C_Map.GetMapInfo(candidate)
        candidate = info and info.parentMapID
        if not candidate or candidate == 0 then break end
      end
      if not area then return zoneName, nil, nil end
    end
    if map then
      local ok, pos = pcall(C_Map.GetPlayerMapPosition, map, "player")
      if ok and pos then
        if pos.GetXY then
          local px, py = pos:GetXY()
          if usable(px, py) then x, y = px, py end
        elseif usable(pos.x, pos.y) then
          -- Some builds return a plain { x, y } table instead of a vector.
          x, y = pos.x, pos.y
        end
      end
    end
  end
  if not x and not area and GetPlayerMapPosition and not (WorldMapFrame and WorldMapFrame.IsShown and WorldMapFrame:IsShown()) then
    local ok, px, py = pcall(GetPlayerMapPosition, "player")
    if ok and usable(px, py) then x, y = px, py end
  end
  -- 0,0 is the API's missing-position sentinel.
  if not x or not y then
    return zoneName, nil, nil, area
  end
  return zoneName, x * 100, y * 100, area
end

-- The quest log through the API this client actually populates. Forever and retail
-- expose C_QuestLog; older builds only have the QuestLog table and the globals.
function QuestRelay:QuestLogCount(needQuestCount)
  if C_QuestLog and C_QuestLog.GetNumQuestLogEntries then
    local ok, count, quests = pcall(C_QuestLog.GetNumQuestLogEntries)
    if ok and type(count) == "number" and (not needQuestCount or type(quests) == "number") then return count, quests end
  end
  if QuestLog and QuestLog.GetNumQuestLogEntries then
    local ok, count, quests = pcall(QuestLog.GetNumQuestLogEntries)
    if ok and type(count) == "number" and (not needQuestCount or type(quests) == "number") then return count, quests end
  end
  if GetNumQuestLogEntries then
    local ok, count, quests = pcall(GetNumQuestLogEntries)
    if ok and type(count) == "number" and (not needQuestCount or type(quests) == "number") then return count, quests end
  end
  return 0
end

-- The first log count includes headings; only the second is the number of
-- accepted quests. Client rules set the cap (e.g. 40 on Forever).
function QuestRelay:QuestLogFull()
  local _, held = self:QuestLogCount(true)
  if type(held) ~= "number" or (issecretvalue and issecretvalue(held)) then return false end
  local cap = Constants and Constants.QuestLogConsts and Constants.QuestLogConsts.MAXIMUM_NUM_QUESTS_LOG_CAN_ACCEPT
  if not cap and C_QuestLog and C_QuestLog.GetMaxNumQuestsCanAccept then
    local ok, value = pcall(C_QuestLog.GetMaxNumQuestsCanAccept)
    if ok and type(value) == "number" and not (issecretvalue and issecretvalue(value)) and value > 0 then cap = value end
  end
  cap = cap or MAX_QUESTS
  if type(cap) == "number" and not (issecretvalue and issecretvalue(cap)) and cap > 0 and held >= cap then
    return true, held, cap
  end
  return false
end

-- Older generated guides inserted an ordinary NPC pickup before gathering for
-- these request-items exchanges. Leave customized instructions and item starts alone.
function QuestRelay:IsLegacyExchangePickup(step)
  local handin = step.kind == "accept" and QuestRelayCompleteHandins and QuestRelayCompleteHandins[step.quest]
  return handin and handin.directNpc and handin.directNpc == step.npc and (step.item or 0) == 0
    and step.questName and step.title == "Accept: " .. step.questName
    and step.npcName and step.npcName ~= "" and step.detail == "From " .. step.npcName
end

function QuestRelay:PickupLogNotice(step)
  if step.kind ~= "accept" or self:IsBrowsing() or self:IsDone(step.id) or self:IsLegacyExchangePickup(step) then return end
  local full, held, cap = self:QuestLogFull()
  if full and not self:QuestLogIndex(step.questName, step.quest) then
    return string.format("Quest log full (%d/%d)", held, cap)
  end
end

local function logId(value)
  if type(value) == "number" and (not issecretvalue or not issecretvalue(value))
      and value > 0 and value == math.floor(value) then return value end
end

local function legacyLogInfo(index)
  if not GetQuestLogTitle then return end
  local ok, title, level, tag, group, header, collapsed, completed, frequency, id = pcall(GetQuestLogTitle, index)
  if not ok or not title then return end
  -- The Classic tuple omits the tag: group, header, collapsed, completed,
  -- frequency, questID. Older tagged clients place the ID one position later.
  if type(group) == "boolean" or (type(tag) == "number" and group == nil) then
    header, completed, id = group, collapsed, frequency
  end
  return { title=title, level=level, isHeader=header, isComplete=completed == 1 or completed == true,
    isFailed=completed == -1, questID=logId(id) }
end

local function modernLogInfo(api, index)
  if api and api.GetInfo then
    local ok, info = pcall(api.GetInfo, index)
    if ok and type(info) == "table" and info.title then return info end
  end
end

function QuestRelay:QuestLogInfo(index)
  local primary = modernLogInfo(C_QuestLog, index)
  local modern = primary or modernLogInfo(QuestLog, index)
  local info = modern or legacyLogInfo(index)
  if not info or info.isHeader then return info end
  local id = logId(info.questID) or logId(info.questId)
  if not id and C_QuestLog and C_QuestLog.GetQuestIDForLogIndex then
    local ok, result = pcall(C_QuestLog.GetQuestIDForLogIndex, index)
    if ok then id = logId(result) end
  end
  if not id and primary and QuestLog ~= C_QuestLog then
    local alternate = modernLogInfo(QuestLog, index)
    if alternate and not alternate.isHeader and alternate.title == info.title then
      id = logId(alternate.questID) or logId(alternate.questId)
    end
  end
  if not id and modern then
    local legacy = legacyLogInfo(index)
    if legacy and not legacy.isHeader and legacy.title == info.title then id = legacy.questID end
  end
  if (not issecretvalue or not issecretvalue(info.questID)) and id == info.questID then return info end
  local resolved = {}
  for key, value in pairs(info) do resolved[key] = value end
  resolved.questID = id
  return resolved
end

function QuestRelay:QuestFailed(info, index)
  if not info then return false end
  if info.isFailed == true or info.isFailed == 1 or info.isComplete == -1 then return true end
  if info.questID and C_QuestLog and C_QuestLog.IsFailed then
    local ok, failed = pcall(C_QuestLog.IsFailed, info.questID)
    if ok and not (issecretvalue and issecretvalue(failed)) and (type(failed) == "boolean" or failed == 1) then return failed == true or failed == 1 end
  end
  -- Some Classic clients expose a modern row without a failure flag and
  -- preserve the failed state only in GetQuestLogTitle's completion value.
  if info.isFailed == nil and index and info.questID then
    local legacy = legacyLogInfo(index)
    return legacy and legacy.questID == info.questID and legacy.title == info.title and legacy.isFailed or false
  end
  return false
end

function QuestRelay:QuestLogEntry(title, questId)
  local hasId = questId and questId > 0
  local fallback, fallbackIndex, count = nil, nil, 0
  for index = 1, self:QuestLogCount() do
    local info = self:QuestLogInfo(index)
    if info and not info.isHeader then
      if hasId and info.questID == questId then
        if not self:QuestFailed(info, index) then return info, index end
        return nil, nil, true
      end
      if info.title == title and (not hasId or not info.questID) then
        fallback, fallbackIndex, count = info, index, count + 1
      end
    end
  end
  if count == 1 then
    if hasId then
      for _, step in ipairs(self:Steps()) do
        if step.questName == title and step.quest and step.quest > 0 and step.quest ~= questId then return end
      end
    end
    if not self:QuestFailed(fallback, fallbackIndex) then return fallback, fallbackIndex end
    return nil, nil, true
  end
end

function QuestRelay:QuestTurnedIn(questId)
  if not questId or questId <= 0 then return false end
  if C_QuestLog and C_QuestLog.IsQuestFlaggedCompleted then
    local ok, done = pcall(C_QuestLog.IsQuestFlaggedCompleted, questId)
    if ok and not (issecretvalue and issecretvalue(done)) then return done == true or done == 1 end
  end
  if IsQuestFlaggedCompleted then
    local ok, done = pcall(IsQuestFlaggedCompleted, questId)
    if ok and not (issecretvalue and issecretvalue(done)) then return done == true or done == 1 end
  end
  return false
end

function QuestRelay:QuestLogIndex(title, questId)
  local _, index = self:QuestLogEntry(title, questId)
  return index
end

local function carriedMaterialCount(self, material)
  if not material.item or not self.BagItemCount then return end
  local count = self:BagItemCount(material.item)
  if count and count < material.amount and material.worn and self.EquippedGear then
    for _, id in ipairs(self:EquippedGear() or {}) do
      if id == material.item then return count + 1 end
    end
  end
  return count
end

local function objectiveRow(index, text, finished, have, need, kind)
  have, need = tonumber(have), tonumber(need)
  -- Automation also reads done. Keep its client-supplied completion rules;
  -- counts recovered from display text are for the tracker only.
  local done = finished
  if done == nil then done = need and need > 0 and (have or 0) >= need end
  local current, required = text:match("(%d+)%s*/%s*(%d+)")
  have = have or tonumber(current)
  if not need or need <= 0 then need = tonumber(required) end
  local label = text:gsub("^%s*%d+%s*/%s*%d+[%s:]*", ""):gsub("[%s:]*%d+%s*/%s*%d+%s*$", "")
  label = label:match("^%s*(.-)%s*$")
  return { index = index, text = text, label = label, done = done and true or false, have = have, need = need, kind = kind }
end

-- Keep the client's slot even when another row has empty or hidden text.
function QuestRelay:QuestObjectives(questId, logIndex)
  local out = {}
  local function add(objectives)
    for index, objective in ipairs(objectives or {}) do
      local text = objective.text
      if text and text ~= "" then
        out[#out + 1] = objectiveRow(index, text, objective.finished, objective.numFulfilled, objective.numRequired, objective.type)
      end
    end
  end
  if C_QuestLog and C_QuestLog.GetQuestObjectives and questId and questId > 0 then
    local ok, objectives = pcall(C_QuestLog.GetQuestObjectives, questId)
    if ok and type(objectives) == "table" then add(objectives) end
  end
  if #out == 0 and QuestLog and QuestLog.GetQuestObjectives and questId and questId > 0 then
    local ok, objectives = pcall(QuestLog.GetQuestObjectives, questId)
    if ok and type(objectives) == "table" then add(objectives) end
  end
  if #out == 0 and logIndex and GetNumQuestLeaderBoards and GetQuestLogLeaderBoard then
    local count = GetNumQuestLeaderBoards(logIndex) or 0
    for objectiveIndex = 1, count do
      local text, kind, finished = GetQuestLogLeaderBoard(objectiveIndex, logIndex)
      if text and text ~= "" then
        out[#out + 1] = objectiveRow(objectiveIndex, text, finished, nil, nil, kind)
      end
    end
  end
  return out
end

-- Link each quest to its live log entry. Old guides name the rest of a batch
-- in "For A and B"; new guides identify every contributing quest by ID.
function QuestRelay:StepQuestEntries(step)
  local entries = {}
  if not step then return entries end
  local primaryIndex
  if step.questName and step.questName ~= "" then
    local info, index, failed = self:QuestLogEntry(step.questName, step.quest)
    primaryIndex = index
    entries[1] = { name = step.questName, id = (info and info.questID) or step.quest, logIndex = index, info = info, failed = failed }
  end
  local wanted = {}
  for _, ref in ipairs(step.objectives or {}) do
    if not entries[1] or ref.quest ~= entries[1].id then wanted[ref.quest] = true end
  end
  local batch = not step.objectives and ((step.detail or ""):match("^For (.-) ·") or (step.detail or ""):match("^For (.+)$"))
  if not next(wanted) and not batch then return entries end
  batch = batch and (" and " .. batch:lower() .. " and ")
  for index = 1, self:QuestLogCount() do
    local info = self:QuestLogInfo(index)
    if index ~= primaryIndex and info and not info.isHeader and info.title then
      local id = info.questID
      if (wanted[id] or (batch and batch:find(" and " .. info.title:lower() .. " and ", 1, true))) and not self:QuestFailed(info, index) then
        entries[#entries + 1] = { id = id, name = info.title, logIndex = index }
      end
    end
  end
  return entries
end

local actionKinds = { kill = true, collect = true, use = true, talk = true, explore = true }

-- A kill step can display a material counter from a second quest.
function QuestRelay:TracksQuestMaterials(step)
  if not actionKinds[step.kind] or step.shoppingItem or not self.ObjectiveIdentities then return false end
  for _, quest in ipairs(self:StepQuestEntries(step)) do
    for _, objective in pairs(self.ObjectiveIdentities[quest.id] or {}) do
      if objective.item then return true end
    end
  end
  return false
end

-- Older shared cards name their quests in the first part of the detail.
function QuestRelay:StepOnlyForQuest(step, id)
  if step.quest ~= id then return false end
  for _, ref in ipairs(step.objectives or {}) do
    if ref.quest ~= id then return false end
  end
  return step.objectives ~= nil or not (step.detail or ""):match("^For .- and ")
end

-- Keep a mixed quest stop usable even when one of its contributions has failed.
function QuestRelay:QuestAttemptNotice(step, entries)
  if not step.questName or step.shoppingItem or not (actionKinds[step.kind] or step.kind == "accept" or step.kind == "turnin") then return end
  if #entries > 1 or not self:StepOnlyForQuest(step, step.quest) then return end
  local first = entries[1]
  if not first and (step.kind == "accept" or step.kind == "turnin") then
    local info, index, failed = self:QuestLogEntry(step.questName, step.quest)
    first = {info=info, logIndex=index, failed=failed}
  end
  if not first then return end
  local follower = self.FollowerQuests and self.FollowerQuests[step.quest]
  if first.logIndex then
    -- A route generated after escort credit may contain only the hand-in.
    -- If the quest was retaken there is no previous card to reopen.
    if follower and step.kind == "turnin" and not self:IsBrowsing()
        and self:QuestReadyForTurnIn(step.quest, first.info, first.logIndex) == false then
      return "Quest incomplete", "Finish " .. step.questName, "Check your quest log or regenerate the guide for the remaining objectives."
    end
  else
    local state = follower and self:State()
    if first.failed then
      return "Quest failed", "Restart " .. step.questName, "Abandon the failed quest and accept it again."
    elseif state and state.interruptedFollower == step.quest then
      return "Quest failed", "Restart " .. step.questName, "Accept the quest again to start a new attempt."
    end
  end
end

local function words(text)
  return (text or ""):lower():gsub("[%p%s]+", " "):match("^%s*(.-)%s*$")
end

local function targetName(objective)
  return words(objective.label):gsub(" slain$", ""):gsub(" killed$", "")
end

-- Old exports have no target identity. Matching a single word in two
-- coyote objectives cannot tell us which counter belongs to this stop.
local function targetInTitle(title, objective)
  local label = targetName(objective)
  if label == "" then return nil end
  local first, last = title:find(" " .. label .. " ", 1, true)
  if first then return first, last end
end

-- A bag quantity can correct a visible item counter. It cannot stand in for
-- a missing event or invent a hidden objective. Classic gives us localized
-- text and type, but no item ID or reliable catalog ordinal on the live row.
local function materialRows(identity, objectives)
  local matches = {}
  if not identity.item or not objectives or #objectives == 0 then return matches end
  local name, text = words(identity.name), words(identity.text)
  local localized
  local info = C_Item and C_Item.GetItemInfo or GetItemInfo
  for _, row in ipairs(objectives) do
    if not row.kind or row.kind == "item" then
      local label = words(row.label)
      if label ~= name and label ~= text and localized == nil then
        local ok, value
        if info then ok, value = pcall(info, identity.item) end
        localized = ok and type(value) == "string" and words(value) or false
      end
      if label ~= "" and (label == name or label == text or label == localized) then matches[#matches + 1] = row end
    end
  end
  return matches
end

local function liveMaterialAmount(identity, matches)
  local need = #matches == 1 and not identity.shared and matches[1].need
  return need and need > 0 and need or identity.amount
end

local function missingMaterial(self, materials, objectives)
  for _, material in pairs(materials or {}) do
    local count = carriedMaterialCount(self, material)
    if count then
      local need = material.name and liveMaterialAmount(material, materialRows(material, objectives)) or material.amount
      if count < need then return true end
    end
  end
end

function QuestRelay:QuestReadyForTurnIn(questId, info, logIndex, liveRows)
  local check = C_QuestLog and (C_QuestLog.ReadyForTurnIn or C_QuestLog.IsComplete) or IsQuestComplete
  local ready
  if questId and check then
    local ok, result = pcall(check, questId)
    if ok and type(result) == "boolean" and not (issecretvalue and issecretvalue(result)) then ready = result end
  end
  if ready == nil and info and info.isComplete ~= nil then ready = info.isComplete == true or info.isComplete == 1 end
  if ready ~= false then
    local identities = self.ObjectiveIdentities and self.ObjectiveIdentities[questId]
    if identities and missingMaterial(self, identities, liveRows or self:QuestObjectives(questId, logIndex)) then return false end
    if missingMaterial(self, self.AdditionalHandinMaterials and self.AdditionalHandinMaterials[questId]) then return false end
  end
  return ready
end

local function identifiedObjectives(self, quest, objectives)
  local identities = self.ObjectiveIdentities and self.ObjectiveIdentities[quest]
  if not identities then return objectives end
  local replacements = {}
  for index, identity in pairs(identities) do
    local matches = materialRows(identity, objectives)
    if #matches == 1 or (identity.shared and #matches > 0) then
      local first = matches[1]
      local count = carriedMaterialCount(self, identity)
      if count then
        local need = liveMaterialAmount(identity, matches)
        local label = identity.source and (first.label .. " (" .. identity.source .. ")") or first.label
        for _, row in ipairs(matches) do replacements[row] = replacements[row] or {} end
        table.insert(replacements[first], { index = index, identity = identity, label = label, text = label,
          have = math.min(count, need), need = need, done = count >= need })
      elseif not identity.shared then
        first.identity = identity
      end
    end
  end
  if not next(replacements) then return objectives end
  local result = {}
  for _, row in ipairs(objectives) do
    local replacementsForRow = replacements[row]
    if replacementsForRow then
      table.sort(replacementsForRow, function(a, b) return a.index < b.index end)
      for _, replacement in ipairs(replacementsForRow) do result[#result + 1] = replacement end
    else
      result[#result + 1] = row
    end
  end
  return result
end

function QuestRelay:ObjectiveMarkerTarget(ref)
  local entries = ref and self.ObjectiveMarkerTargets and self.ObjectiveMarkerTargets[ref.quest]
  local target = entries and entries[ref.index]
  if target and (not ref.name or ref.name == "" or ref.name == target.name) then return target end
end

-- Other counters on the compass have no step reference, and the client can
-- reorder them. Match a known item ID or a unique label within this quest.
function QuestRelay:LiveObjectiveMarkerTarget(questID, objective)
  local entries = self.ObjectiveMarkerTargets and self.ObjectiveMarkerTargets[questID]
  if not entries then return end
  local item = objective.identity and objective.identity.item
  local label = words(objective.label)
  if not item and label == "" then return end
  local killName = (not objective.kind or objective.kind == "monster") and targetName(objective)
  local match
  for _, target in pairs(entries) do
    local matches
    if item then
      matches = target.item == item
    elseif target.kill and killName then
      matches = words(target.name) == killName or (target.text and words(target.text) == label)
    elseif target.item and (not objective.kind or objective.kind == "item") then
      matches = words(target.name) == label
    end
    if matches then
      if match then return end
      match = target
    end
  end
  return match
end

local function objectiveIdentity(ref)
  local entries = QuestRelay.ObjectiveIdentities and QuestRelay.ObjectiveIdentities[ref.quest]
  local identity = entries and entries[ref.index]
  if identity and (not ref.name or ref.name == "" or words(ref.name) == words(identity.name)
      or words(ref.name) == words(identity.text)) then return identity end
end

local function selectedObjectives(refs, questID, objectives)
  local selected = {}
  local useTitle = refs == nil
  for _, ref in ipairs(refs or {}) do
    if ref.quest == questID then
      local identity = objectiveIdentity(ref)
      local source = QuestRelay:ObjectiveMarkerTarget(ref)
      if identity then
        local found
        for _, objective in ipairs(objectives) do
          local compatible = not source or not source.kill or not objective.kind or objective.kind == "monster"
          if objective.identity == identity or (compatible and not identity.item and identity.text and targetName(objective) == words(identity.text)) then
            if found then found = nil break end
            found = objective
          end
        end
        if found then selected[found] = ref end
      elseif ref.name and ref.name ~= "" then
        -- The client can reorder rows or describe a kill by its quest-specific credit text.
        -- Require a unique live match before assigning progress to this reference.
        local target, found = words(ref.name), nil
        local killText = source and source.kill and source.text and words(source.text)
        for _, objective in ipairs(objectives) do
          if targetName(objective) == target or (killText and (not objective.kind or objective.kind == "monster")
              and words(objective.label) == killText) then
            if found then found = nil break end
            found = objective
          end
        end
        if found then selected[found] = ref end
      else
        useTitle = true
        if #objectives == 1 and objectives[1].index == ref.index then selected[objectives[1]] = ref end
      end
    end
  end
  return selected, useTitle
end

function QuestRelay:DungeonRunQuestComplete(step, reward, state, freshTurnIn, pending)
  local id = reward.id
  if not logId(id) then return false end
  if freshTurnIn == id then return true end
  local key = self:ObservationKey()
  if self.RepeatableQuests and self.RepeatableQuests[id] then
    state = state or self:State()
    local visits = key and state and state.dungeonReceipts and state.dungeonReceipts[key]
    if visits and visits[step.id] and visits[step.id][id] then return true end
  else
    local history = key and QuestRelayDB.completedQuestsByCharacter and QuestRelayDB.completedQuestsByCharacter[key]
    if (history and history[id]) or self:QuestTurnedIn(id) then return true end
  end
  -- A translated or shared title cannot stand in for the planned quest ID.
  local info, index, failed = self:QuestLogEntry(nil, id)
  if failed then return false end
  local attemptKnown = true
  if not info or info.questID ~= id then
    -- Collapsing a header hides its log slots. ID-based APIs still expose
    -- membership, readiness and objectives without changing the player's log.
    if not C_QuestLog or not C_QuestLog.IsOnQuest then return false end
    local ok, held = pcall(C_QuestLog.IsOnQuest, id)
    if not ok or (issecretvalue and issecretvalue(held)) or (held ~= true and held ~= 1) then return false end
    info, index = {questID=id}, nil
    attemptKnown = false
    if C_QuestLog.IsFailed then
      local read, failure = pcall(C_QuestLog.IsFailed, id)
      if read and not (issecretvalue and issecretvalue(failure)) then
        if failure == true or failure == 1 then return false end
        attemptKnown = failure == false or failure == 0
      end
    end
  end
  if self:QuestReadyForTurnIn(id, info, index) then return true end
  if not attemptKnown then return false end
  local required = 0
  for _, ref in ipairs(step.objectives or {}) do
    if ref.quest == id then
      if not ref.name or ref.name == "" then return false end
      required = required + 1
    end
  end
  if required == 0 and not pending then return false end
  -- Split-location quests have named refs for the work due in this instance.
  -- Match their live identity even when the client moves an objective's slot.
  local rows = identifiedObjectives(self, id, self:QuestObjectives(id, index))
  local selected = required > 0 and selectedObjectives(step.objectives, id, rows)
  local quest
  for _, row in ipairs(rows) do
    if not selected or selected[row] then
      if row.done then
        if selected then required = required - 1 end
      elseif pending then
        local names = self.DungeonData and self.DungeonData.names
        quest = quest or {id=id, name=info.title or reward.name or (names and names[id]) or tostring(id)}
        pending[#pending + 1] = {quest=quest, objective=row}
      end
    end
  end
  return selected and required == 0
end

local function hasRunQuests(self, step)
  if not self:TracksDungeonQuests(step) then return false end
  -- The planner also uses dungeon cards for raids with post-encounter work.
  local name = (step.title or ""):match("^Run (.+)$")
  if name == "Dire Maul" or name == "Scarlet Monastery" then
    local wing = self.InstanceDungeonNames and self.InstanceDungeonNames[step.dungeonId]
    return not step.dungeonId or (wing and (wing == name or wing:sub(1,#name+1) == name .. " "))
  end
  return self.DungeonData and self.DungeonData.dungeons[name]
    and (not step.dungeonId or (self.InstanceDungeonNames and self.InstanceDungeonNames[step.dungeonId] == name))
end

local function everyRunQuest(step, visit)
  local checked = {}
  local function check(reward)
    if checked[reward.id] then return true end
    if not visit(reward) then return false end
    if reward.id then checked[reward.id] = true end
    return true
  end
  for _, reward in ipairs(step.rewards or {}) do
    if not check(reward) then return false end
  end
  -- A fragment shared with another dungeon has its own reference on this run.
  for _, ref in ipairs(step.objectives or {}) do
    if not check({id=ref.quest}) then return false end
  end
  return (step.quest or 0) == 0 or check({id=step.quest, name=step.questName})
end

function QuestRelay:DungeonRunQuestsComplete(step, state, freshTurnIn)
  if not hasRunQuests(self, step) then return false end
  state = state or self:State()
  return everyRunQuest(step, function(reward)
    return self:DungeonRunQuestComplete(step, reward, state, freshTurnIn)
  end)
end

function QuestRelay:DungeonRunProgress(step, includeRaids)
  local progress = {rows={}, quests={}, finished={}}
  local state = self:State()
  -- Raid quests can identify marker targets even when their completion
  -- cannot certify the whole run. Require a matching instance ID and title.
  local instance = includeRaids and self.InstanceDungeonNames and self.InstanceDungeonNames[step.dungeonId]
  local track = hasRunQuests(self, step) or (instance and step.title == "Run " .. instance)
  local pending = track and not (state and state.done[step.id]) and progress.rows or nil
  local unfinished = 0
  everyRunQuest(step, function(reward)
    local start = #progress.rows
    if self:DungeonRunQuestComplete(step, reward, state, nil, pending) then
      progress.finished[reward.id] = true
    else
      unfinished = unfinished + 1
      if #progress.rows > start then progress.quests[#progress.quests + 1] = progress.rows[start + 1].quest end
    end
    return true
  end)
  -- A final item can be gathered after the group leaves. Keep the dungeon
  -- title when other quests or unverified split objectives still need attention.
  if unfinished == 1 and #progress.rows == 1 and #(step.objectives or {}) == 0 then
    local entry = progress.rows[1]
    local row = entry.objective
    if (row.kind == "item" or (row.identity and row.identity.item)) and row.label and row.label ~= ""
      and row.have ~= nil and row.need and row.need > 0
      and (next(progress.finished) or row.have > 0) then
      progress.title = "Collect " .. row.label
    end
  end
  return progress
end

-- A hidden log row still reserves its share but cannot itself earn credit.
local function applySharedCost(self, item, claims, delivered, freshTurnIn)
  local cost, rows, active = {item=item, amount=0}, {}, 0
  for _, claim in ipairs(claims) do
    if claim.quest == freshTurnIn or not (delivered and delivered[claim.quest]) then
      active = active + 1
      local row = claim.row
      cost.amount = cost.amount + (row and row.objective.need or claim.identity.amount)
      cost.worn = cost.worn or claim.identity.worn
      if row then rows[#rows + 1] = row end
    end
  end
  if active < 2 then return end
  local count = carriedMaterialCount(self, cost)
  -- Retain each reference for completion and blue markers, display one count.
  for i, row in ipairs(rows) do
    local objective = row.objective
    objective.have, objective.need = count and math.min(count, cost.amount), cost.amount
    objective.done = count ~= nil and count >= cost.amount
    row.sharedItem, row.duplicateItem = true, i > 1
  end
end

-- The log presents the same stack to each quest. Group only the item IDs
-- referenced by this stop. Separate drops can share a name.
local function sharedItemProgress(self, step, focused, state, freshTurnIn)
  if step.shoppingItem or #(step.objectives or {}) < 2 or #focused == 0 then return end
  local groups, live = {}, {}
  for _, row in ipairs(focused) do
    if row.ref then live[row.ref] = row end
  end
  for _, ref in ipairs(step.objectives) do
    local identity = objectiveIdentity(ref)
    if identity and identity.item then
      local group = groups[identity.item] or {seen={}}
      if not group.seen[ref.quest] then
        group.seen[ref.quest] = true
        group[#group + 1] = {quest=ref.quest, row=live[ref], identity=identity}
      end
      groups[identity.item] = group
    end
  end
  for item, claims in pairs(groups) do
    if #claims > 1 then
      state = state or self:State()
      applySharedCost(self, item, claims, state and state.turnedIn, freshTurnIn)
    end
  end
end

-- Keep objectives this instruction advances separate from the rest of the
-- quest. Each row retains its quest so shared stops can distinguish counts.
function QuestRelay:StepObjectives(step, state, freshTurnIn)
  local focused, other = {}, {}
  if not step then return focused, other, {} end
  local have, target = self:DeliveryProgress(step)
  if target then
    return {{namedInTitle = true, objective = {label = "Deliveries", have = have, need = target, done = have >= target}}}, other, {}
  end
  if step.kind == "reputation" and step.killTargets then
    local alternatives = farmKillGroups(self, step)
    local current, goal = self:ReputationFarmProgress(step)
    local pooled = {}
    for _, target in ipairs(step.killTargets) do
      local have, need, name = self:GrindKillProgress(step, target)
      if need then
        local pool = alternatives[target.npc]
        local objective = pool and pooled[pool]
        if not objective then
          objective = {label = (pool and pool.label) or name, have = 0, need = 0}
          objective.farmKillsLeft = estimatedKillsLeft(pool, current, goal)
          if objective.farmKillsLeft ~= nil then objective.label = pool.tableLabel or objective.label end
          focused[#focused + 1] = {objective = objective}
          if pool then pooled[pool] = objective end
        end
        objective.have = objective.have + have
        objective.need = objective.need + need
        if objective.farmKillsLeft ~= nil then
          objective.done = objective.farmKillsLeft == 0
        else
          objective.done = objective.have >= objective.need
        end
      end
    end
    return focused, other, {}
  end
  local quests = self:StepQuestEntries(step)
  local rows = {}
  local title = " " .. words(step.title) .. " "
  for _, quest in ipairs(quests) do
    if quest.logIndex then
      local objectives = identifiedObjectives(self, quest.id, self:QuestObjectives(quest.id, quest.logIndex))
      local selected, useTitle
      if actionKinds[step.kind] then
        selected, useTitle = selectedObjectives(step.objectives, quest.id, objectives)
      end
      for _, objective in ipairs(objectives) do
        local row = { quest = quest, objective = objective }
        rows[#rows + 1] = row
        if selected and selected[objective] then
          row.focused = true
          row.ref = selected[objective]
        elseif useTitle then
          row.first, row.last = targetInTitle(title, objective)
          row.focused = row.first ~= nil
        end
      end
    end
  end
  if not step.objectives and actionKinds[step.kind] and #quests == 1 and #rows == 1 then
    rows[1].focused = true
  end
  for _, row in ipairs(rows) do
    if row.first then
      for _, match in ipairs(rows) do
        if match.first and match.first <= row.first and match.last >= row.last
            and (match.first < row.first or match.last > row.last) then
          row.focused = false
          break
        end
      end
    end
  end
  for _, row in ipairs(rows) do
    if row.focused then row.namedInTitle = row.first ~= nil or targetInTitle(title, row.objective) ~= nil end
    local list = row.focused and focused or other
    list[#list + 1] = row
  end
  sharedItemProgress(self, step, focused, state, freshTurnIn)
  return focused, other, quests
end

function QuestRelay:CompassObjectives(step)
  if self:TracksDungeonQuests(step) then
    local progress = self:DungeonRunProgress(step)
    return progress.rows, {}, progress.quests, progress.title
  end
  if step and step.kind == "reputation" and (step.killTargets or self:DeliveryCount(step)) then return self:StepObjectives(step) end
  if step and actionKinds[step.kind] and not step.shoppingItem then
    local hasQuest = (step.quest and step.quest > 0) or (step.questName and step.questName ~= "")
      or (step.objectives and #step.objectives > 0)
    if hasQuest then return self:StepObjectives(step) end
  end
  return {}, {}, {}
end

function QuestRelay:ObjectiveCountText(objective)
  if objective and objective.farmKillsLeft ~= nil then
    return string.format("%d killed · estimated %d left", objective.have, objective.farmKillsLeft)
  end
  if objective and objective.have ~= nil and objective.need and objective.need > 0 then
    return string.format("%d/%d", objective.have, objective.need)
  end
  return objective and objective.done and "Done" or nil
end

-- Every map name the client knows → its map id, built once. Walks the two continents and
-- all their descendants so a step's zone resolves even while the player stands elsewhere.
function QuestRelay:MapIndex()
  if self.mapIndex then return self.mapIndex end
  local index = {}
  if not (C_Map and C_Map.GetMapChildrenInfo and C_Map.GetMapInfo) then return index end
  local seen = {}
  local function add(mapID)
    if not mapID or mapID == 0 or seen[mapID] then return end
    seen[mapID] = true
    local info = C_Map.GetMapInfo(mapID)
    if info and info.name and not index[info.name] then index[info.name] = mapID end
  end
  add(947)
  add(2521) -- Zephras Isle has its own outdoor map in Forever.
  for _, continent in ipairs({ 1414, 1415 }) do
    add(continent)
    for _, child in ipairs(C_Map.GetMapChildrenInfo(continent, nil, true) or {}) do
      add(child.mapID)
    end
  end
  local map = C_Map.GetBestMapForUnit and C_Map.GetBestMapForUnit("player")
  for _ = 1, 8 do
    if not map or map == 0 then break end
    add(map)
    local info = C_Map.GetMapInfo(map)
    map = info and info.parentMapID
  end
  if next(index) then self.mapIndex = index end
  return index
end

function QuestRelay:MapForZone(zoneName, area)
  local map = area and self.ZoneMaps and self.ZoneMaps[area]
  if map and (not C_Map or not C_Map.GetMapInfo or C_Map.GetMapInfo(map)) then return map end
  return (zoneName and self:MapIndex()[zoneName]) or map
end

-- A name-only imported step can still resolve to a known outdoor map. An
-- explicit instance floor keeps its own map identity.
function QuestRelay:IsOutdoorNavigationStep(step)
  if not self.ZoneMaps or not step then return false end
  if self.ZoneMaps[step.zone] then return true end
  local map = step.mapID
  if not map and (not step.zone or step.zone == 0) then map = self:MapForZone(step.zoneName) end
  if map then
    for _, id in pairs(self.ZoneMaps) do if id == map then return true end end
  end
  return false
end

-- A map point (0-1) as continent-wide world coordinates: continent, north, west (yards).
function QuestRelay:WorldPos(map, x, y)
  if not map or not x or not y then return nil end
  if not (C_Map and C_Map.GetWorldPosFromMapPos and CreateVector2D) then return nil end
  local ok, continent, pos = pcall(C_Map.GetWorldPosFromMapPos, map, CreateVector2D(x, y))
  if not ok or not continent or not pos then return nil end
  local north, west = pos:GetXY()
  if not north or not west then return nil end
  return continent, north, west
end

-- The player's own world position: continent, north, west (yards).
function QuestRelay:PlayerWorldPos()
  local map = C_Map and C_Map.GetBestMapForUnit and C_Map.GetBestMapForUnit("player")
  if not map then return nil end
  local ok, pos = pcall(C_Map.GetPlayerMapPosition, map, "player")
  if not ok or not pos then return nil end
  local x, y
  if pos.GetXY then x, y = pos:GetXY() else x, y = pos.x, pos.y end
  if not x or not y or (x == 0 and y == 0) then return nil end
  local continent, north, west = self:WorldPos(map, x, y)
  -- A portal can update the unit's world instance before the UI map changes.
  -- Unavailable or protected unit positions leave the normal map path intact.
  if continent and UnitPosition then
    local valid, ux, uy, _, instance = pcall(UnitPosition, "player")
    if valid and type(ux) == "number" and type(uy) == "number" and type(instance) == "number"
      and not (issecretvalue and issecretvalue(instance)) and instance >= 0 and instance ~= continent then return nil end
  end
  return continent, north, west
end

function QuestRelay:DistanceTo(step)
  if not step then return nil end
  local _, distance = self:BearingTo(step)
  return distance
end

function QuestRelay:IsNear(step, yards)
  local distance = self:DistanceTo(step)
  return distance ~= nil and distance <= (yards or 35), distance
end

function QuestRelay:IsValidTransportLanding(p)
  return type(p) == "table" and self.ZoneMaps and self.ZoneMaps[p.zone] ~= nil and self.ZoneMaps[p.zone] == p.mapID
    and type(p.x) == "number" and p.x >= 0 and p.x <= 100 and type(p.y) == "number" and p.y >= 0 and p.y <= 100
end

function QuestRelay:LiftConnection(step)
  local p = step.kind == "transport" and step.arrival
  if not self:IsValidTransportLanding(p) then return end
  for _, lift in ipairs(self.LiftConnections or {}) do
    if step.zone == lift[1] and step.x == lift[2] and step.y == lift[3]
      and p.zone == lift[4] and p.x == lift[5] and p.y == lift[6] then return lift end
  end
end

function QuestRelay:Print(message)
  DEFAULT_CHAT_FRAME:AddMessage("|cffe3bc64Quest Relay|r " .. tostring(message))
end

function QuestRelay:FormatDistance(distance)
  if not distance then return "Position unavailable" end
  return string.format("%d yd", math.floor(distance + 0.5))
end

function QuestRelay:RefreshAll()
  if self.InvalidateNpcMarkers then self:InvalidateNpcMarkers() end
  if self.RefreshUI then self:RefreshUI() end
  if self.RefreshCompass then self:RefreshCompass() end
  if self.RefreshMapPins then self:RefreshMapPins() end
  if self.RefreshMinimapWalk then self:RefreshMinimapWalk() end
  if self.RefreshNpcMarkers then self:RefreshNpcMarkers() end
end

-- Prints what the compass sees, for when the arrow does not point anywhere.
function QuestRelay:PrintDebug()
  local function safe(value)
    local ok, text = pcall(tostring, value)
    return ok and text or "<unreadable>"
  end
  local map
  local okMap, value = pcall(function()
    return C_Map and C_Map.GetBestMapForUnit and C_Map.GetBestMapForUnit("player")
  end)
  if okMap then map = value end
  self:Print("zone = " .. safe(GetZoneText and GetZoneText())
    .. "   realZone = " .. safe(GetRealZoneText and GetRealZoneText())
    .. "   subZone = " .. safe(GetSubZoneText and GetSubZoneText()))
  self:Print("map = " .. safe(map))
  if C_Map and C_Map.GetPlayerMapPosition and map then
    local ok, pos = pcall(C_Map.GetPlayerMapPosition, map, "player")
    self:Print("position call ok = " .. tostring(ok) .. ", pos = " .. safe(pos))
    if ok and pos then
      if pos.GetXY then
        local px, py = pos:GetXY()
        self:Print("GetXY = " .. safe(px) .. ", " .. safe(py))
      end
      self:Print("fields x/y = " .. safe(pos.x) .. ", " .. safe(pos.y))
    end
  end
  local zoneName, x, y = self:PlayerPos()
  self:Print("PlayerPos = " .. safe(zoneName) .. "  " .. safe(x) .. ", " .. safe(y))
  local step = self:CurrentStep()
  if step then
    self:Print("step = " .. safe(self:DisplayStepTitle(step)) .. "  zone = " .. safe(step.zoneName)
      .. "  x,y = " .. safe(step.x) .. ", " .. safe(step.y))
    self:Print("step zone map = " .. safe(self:MapForZone(step.zoneName, step.zone)))
    local pc, pn, pw = self:PlayerWorldPos()
    self:Print("player world = " .. safe(pc) .. "  north " .. safe(pn) .. "  west " .. safe(pw))
    local turn, distance, bearing = self:BearingTo(step)
    self:Print("turn = " .. safe(turn) .. "  distance = " .. safe(distance) .. "  bearing = " .. safe(bearing))
  else
    self:Print("no current step")
  end
  if self.CompassArrow then
    self:Print("arrow texture = " .. safe(self.CompassArrow.GetTexture and self.CompassArrow:GetTexture())
      .. "  shown = " .. tostring(self.CompassArrow:IsShown())
      .. "  alpha = " .. safe(self.CompassArrow:GetAlpha()))
  end
  if self.Compass then
    self:Print("compass shown = " .. tostring(self.Compass:IsShown()))
  end
end

function QuestRelay:ResetProgress()
  local state = self:State()
  if not state then return end
  state.done = {}
  state.turnedIn = nil
  local character = self:CharacterKey()
  local owner = self:ObservationKey()
  if owner and state.dungeonReceipts then state.dungeonReceipts[owner] = nil end
  if character and state.grindKills then state.grindKills[character] = nil end
  if character and state.deliveries then state.deliveries[character] = nil end
  state.current = nil
  state.started = time()
  self:RefreshAll()
  self:Print("Progress reset.")
end

-- WoW can change both axes of an anchor when a drag ends. Combine them so
-- moving a centered compass vertically retains its manual horizontal anchor.
local function anchorAtHeight(verticalPoint, horizontalPoint)
  local vertical = verticalPoint:match("TOP") or verticalPoint:match("BOTTOM") or ""
  local horizontal = horizontalPoint:match("LEFT") or horizontalPoint:match("RIGHT") or ""
  local point = vertical .. horizontal
  return point ~= "" and point or "CENTER"
end

function QuestRelay:RememberPosition(frame, key)
  local point, _, relativePoint, x, y = frame:GetPoint(1)
  local settings = self:Settings()
  local centered = key == "compassPoint" and settings.compassCentered ~= false
  if centered then
    local saved = settings[key] or self.DEFAULT_DB.settings.compassPoint
    point = anchorAtHeight(point, saved[1])
    relativePoint = anchorAtHeight(relativePoint, saved[3] or saved[1])
    x = saved[4]
  end
  -- SavedVariables cannot hold frame references: always anchor to UIParent.
  settings[key] = { point, "UIParent", relativePoint, x, y }
  if centered then self:RestorePosition(frame, key) end
end

function QuestRelay:RestorePosition(frame, key)
  local settings = self:Settings()
  local saved = settings[key]
  if saved and saved[1] then
    local point, relativePoint, x = saved[1], saved[3] or saved[1], saved[4] or 0
    if key == "compassPoint" and settings.compassCentered ~= false then
      point, relativePoint = anchorAtHeight(point, "CENTER"), anchorAtHeight(relativePoint, "CENTER")
      x = 0
    end
    frame:ClearAllPoints()
    frame:SetPoint(point, UIParent, relativePoint, x, saved[5] or 0)
  end
end
