-- Quest Relay guide addon: a gear score for quest reward choices.
-- The score is per class/spec and compares the item with what is worn in its slot.
-- Ranged-slot items are evaluated by role: hunters use ranged DPS, while other
-- classes mostly use the slot for stats or wanding.

local SLOTS = {
  INVTYPE_HEAD = { 1 },
  INVTYPE_NECK = { 2 },
  INVTYPE_SHOULDER = { 3 },
  INVTYPE_CHEST = { 5 },
  INVTYPE_ROBE = { 5 },
  INVTYPE_WAIST = { 6 },
  INVTYPE_LEGS = { 7 },
  INVTYPE_FEET = { 8 },
  INVTYPE_WRIST = { 9 },
  INVTYPE_HAND = { 10 },
  INVTYPE_FINGER = { 11, 12 },
  INVTYPE_TRINKET = { 13, 14 },
  INVTYPE_CLOAK = { 15 },
  INVTYPE_WEAPON = { 16 },
  INVTYPE_2HWEAPON = { 16 },
  INVTYPE_WEAPONMAINHAND = { 16 },
  INVTYPE_WEAPONOFFHAND = { 17 },
  INVTYPE_SHIELD = { 17 },
  INVTYPE_HOLDABLE = { 17 },
  INVTYPE_RANGED = { 18 },
  INVTYPE_RANGEDRIGHT = { 18 },
  INVTYPE_THROWN = { 18 },
  INVTYPE_RELIC = { 18 },
}

local MAIN_HAND, OFF_HAND = 16, 17
local INVENTORY_SLOT_LABEL = {
  [11] = "Ring top",
  [12] = "Ring bot",
  [13] = "Trinket top",
  [14] = "Trinket bot",
  [MAIN_HAND] = "Main hand",
  [OFF_HAND] = "Off hand",
}
local BOTH_HANDS = { MAIN_HAND, OFF_HAND }
local OFF_HAND_FIRST = { OFF_HAND, MAIN_HAND }
local SLOT_LABEL = {
  INVTYPE_2HWEAPON = "Both hands",
  INVTYPE_SHIELD = INVENTORY_SLOT_LABEL[OFF_HAND],
  INVTYPE_HOLDABLE = INVENTORY_SLOT_LABEL[OFF_HAND],
}

local WEAPON_SLOTS = {
  INVTYPE_WEAPON = true,
  INVTYPE_2HWEAPON = true,
  INVTYPE_WEAPONMAINHAND = true,
  INVTYPE_WEAPONOFFHAND = true,
  INVTYPE_RANGED = true,
  INVTYPE_RANGEDRIGHT = true,
  INVTYPE_THROWN = true,
}

local MELEE_WEAPON_SLOTS = {
  INVTYPE_WEAPON = true,
  INVTYPE_2HWEAPON = true,
  INVTYPE_WEAPONMAINHAND = true,
  INVTYPE_WEAPONOFFHAND = true,
}

local RANGED_WEAPON_SLOTS = {
  INVTYPE_RANGED = true,
  INVTYPE_RANGEDRIGHT = true,
  INVTYPE_THROWN = true,
}

local STR = "ITEM_MOD_STRENGTH_SHORT"
local AGI = "ITEM_MOD_AGILITY_SHORT"
local STA = "ITEM_MOD_STAMINA_SHORT"
local INT = "ITEM_MOD_INTELLECT_SHORT"
local SPI = "ITEM_MOD_SPIRIT_SHORT"
local ARMOR = "RESISTANCE0_NAME"
local DPS = "ITEM_MOD_DAMAGE_PER_SECOND_SHORT"
local AP = "ITEM_MOD_ATTACK_POWER_SHORT"
local SP = "ITEM_MOD_SPELL_DAMAGE_DONE_SHORT"
local HEAL = "ITEM_MOD_SPELL_HEALING_DONE_SHORT"
local CRIT = "ITEM_MOD_CRIT_RATING_SHORT"
local HIT = "ITEM_MOD_HIT_RATING_SHORT"
local DEF = "ITEM_MOD_DEFENSE_SKILL_RATING_SHORT"
local DODGE = "ITEM_MOD_DODGE_RATING_SHORT"
local PARRY = "ITEM_MOD_PARRY_RATING_SHORT"
local BLOCK = "ITEM_MOD_BLOCK_RATING_SHORT"
local HP5 = "ITEM_MOD_HEALTH_REGEN_SHORT"
local MP5 = "ITEM_MOD_MANA_REGENERATION_SHORT"
local RAP = "ITEM_MOD_RANGED_ATTACK_POWER_SHORT"
local BLOCK_VALUE = "ITEM_MOD_BLOCK_VALUE_SHORT"
local HASTE = "ITEM_MOD_HASTE_RATING_SHORT"
local EXPERTISE = "ITEM_MOD_EXPERTISE_RATING_SHORT"
local FERAL_AP = "ITEM_MOD_FERAL_ATTACK_POWER"

local STAT_LABELS = {
  [STR] = "Strength",
  [AGI] = "Agility",
  [STA] = "Stamina",
  [INT] = "Intellect",
  [SPI] = "Spirit",
  [AP] = "Attack Power",
  [SP] = "Spell Damage",
  [HEAL] = "Spell Healing",
  [CRIT] = "Crit",
  [HIT] = "Hit",
  [DEF] = "Defense",
  [DODGE] = "Dodge",
  [PARRY] = "Parry",
  [BLOCK] = "Block",
  [BLOCK_VALUE] = "Block Value",
  [HP5] = "Health per 5 sec",
  [MP5] = "Mana per 5 sec",
  [RAP] = "Ranged Attack Power",
  [FERAL_AP] = "Feral Attack Power",
  [HASTE] = "Haste",
  [EXPERTISE] = "Expertise",
  [ARMOR] = "Armor",
  [DPS] = "DPS",
}
local DELTA_ORDER = { STR, AGI, STA, INT, SPI, AP, RAP, FERAL_AP, SP, HEAL, CRIT, HIT, DEF, DODGE, PARRY, BLOCK, BLOCK_VALUE, HP5, MP5, HASTE, EXPERTISE, ARMOR, DPS }

-- Leveling weights per class and spec. These are deliberately simple priorities,
-- not a theorycrafting model; the tooltip shows every spec of the class.
local CLASS_SPECS = {
  WARRIOR = {
    { key = "arms", label = "Arms", weights = { __speed = 4, [STR] = 1, [AGI] = 0.5, [STA] = 0.5, [CRIT] = 0.5, [HIT] = 0.4, [AP] = 1, [ARMOR] = 0.02, [DPS] = 3 } },
    { key = "fury", label = "Fury", weights = { __speed = 3, [STR] = 1, [AGI] = 0.5, [STA] = 0.5, [CRIT] = 0.6, [HIT] = 0.5, [AP] = 1, [ARMOR] = 0.015, [DPS] = 3 } },
    { key = "protection", label = "Protection", weights = { __speed = 1, [STA] = 1, [STR] = 0.5, [AGI] = 0.2, [DEF] = 0.8, [DODGE] = 0.6, [PARRY] = 0.6, [BLOCK] = 0.6, [HIT] = 0.2, [AP] = 0.4, [ARMOR] = 0.05, [DPS] = 1.5 } },
  },
  PALADIN = {
    { key = "holy", label = "Holy", weights = { [INT] = 1, [SPI] = 0.5, [STA] = 0.5, [HEAL] = 1, [SP] = 0.5, [ARMOR] = 0.01, [CRIT] = 0.2 } },
    { key = "protection", label = "Protection", weights = { __speed = 1, [STA] = 1, [STR] = 0.4, [AGI] = 0.2, [DEF] = 0.8, [DODGE] = 0.6, [PARRY] = 0.6, [BLOCK] = 0.6, [HIT] = 0.2, [AP] = 0.4, [ARMOR] = 0.05, [DPS] = 1.5 } },
    { key = "retribution", label = "Retribution", weights = { __speed = 4, [STR] = 1, [AGI] = 0.5, [STA] = 0.5, [CRIT] = 0.5, [HIT] = 0.4, [AP] = 1, [ARMOR] = 0.02, [DPS] = 3 } },
  },
  HUNTER = {
    { key = "beastmastery", label = "BM", weights = { [AGI] = 1, [STA] = 0.5, [INT] = 0.3, [CRIT] = 0.5, [HIT] = 0.4, [AP] = 0.8, [RAP] = 1, [ARMOR] = 0.015, [DPS] = 3 } },
    { key = "marksmanship", label = "Marks", weights = { [AGI] = 1, [STA] = 0.5, [CRIT] = 0.5, [HIT] = 0.5, [AP] = 0.8, [RAP] = 1, [ARMOR] = 0.015, [DPS] = 3 } },
    { key = "survival", label = "Survival", weights = { [AGI] = 1, [STA] = 0.6, [CRIT] = 0.4, [HIT] = 0.4, [AP] = 0.8, [RAP] = 1, [ARMOR] = 0.02, [DPS] = 3 } },
  },
  ROGUE = {
    { key = "assassination", label = "Assassination", weights = { __speed = 2, [AGI] = 1, [STR] = 0.3, [STA] = 0.5, [CRIT] = 0.5, [HIT] = 0.4, [AP] = 1, [ARMOR] = 0.015, [DPS] = 3 } },
    { key = "combat", label = "Combat", weights = { __speed = 2, [AGI] = 1, [STR] = 0.3, [STA] = 0.5, [HIT] = 0.5, [CRIT] = 0.4, [AP] = 1, [ARMOR] = 0.015, [DPS] = 3 } },
    { key = "subtlety", label = "Subtlety", weights = { __speed = 2, [AGI] = 1, [STR] = 0.3, [STA] = 0.5, [CRIT] = 0.5, [HIT] = 0.4, [AP] = 1, [ARMOR] = 0.015, [DPS] = 3 } },
  },
  PRIEST = {
    { key = "discipline", label = "Discipline", weights = { [INT] = 1, [SPI] = 0.5, [STA] = 0.5, [SP] = 0.5, [HEAL] = 0.5, [CRIT] = 0.2 } },
    { key = "holy", label = "Holy", weights = { [INT] = 1, [SPI] = 0.6, [STA] = 0.5, [HEAL] = 1, [SP] = 0.5, [CRIT] = 0.2 } },
    { key = "shadow", label = "Shadow", weights = { [INT] = 1, [SPI] = 0.5, [STA] = 0.5, [SP] = 1, [CRIT] = 0.3, [HIT] = 0.2 } },
  },
  SHAMAN = {
    { key = "elemental", label = "Elemental", weights = { [INT] = 1, [SPI] = 0.4, [STA] = 0.5, [SP] = 0.8, [CRIT] = 0.3, [HIT] = 0.2 } },
    { key = "enhancement", label = "Enhancement", weights = { __speed = 3, [STR] = 1, [AGI] = 0.8, [STA] = 0.5, [CRIT] = 0.5, [HIT] = 0.4, [AP] = 0.8, [ARMOR] = 0.02, [DPS] = 3 } },
    { key = "restoration", label = "Restoration", weights = { [INT] = 1, [SPI] = 0.6, [STA] = 0.5, [HEAL] = 1, [SP] = 0.5, [CRIT] = 0.2 } },
  },
  MAGE = {
    { key = "arcane", label = "Arcane", weights = { [INT] = 1, [SPI] = 0.5, [STA] = 0.5, [SP] = 0.8, [CRIT] = 0.3, [HIT] = 0.2 } },
    { key = "fire", label = "Fire", weights = { [INT] = 1, [SPI] = 0.5, [STA] = 0.5, [SP] = 1, [CRIT] = 0.4, [HIT] = 0.2 } },
    { key = "frost", label = "Frost", weights = { [INT] = 1, [SPI] = 0.5, [STA] = 0.5, [SP] = 1, [CRIT] = 0.3, [HIT] = 0.2 } },
  },
  WARLOCK = {
    { key = "affliction", label = "Affliction", weights = { [INT] = 1, [SPI] = 0.5, [STA] = 0.6, [SP] = 0.8, [HIT] = 0.2 } },
    { key = "demonology", label = "Demonology", weights = { [INT] = 1, [SPI] = 0.5, [STA] = 0.7, [SP] = 0.7, [HIT] = 0.2 } },
    { key = "destruction", label = "Destruction", weights = { [INT] = 1, [SPI] = 0.4, [STA] = 0.5, [SP] = 1, [CRIT] = 0.4, [HIT] = 0.2 } },
  },
  DRUID = {
    { key = "balance", label = "Balance", weights = { [INT] = 1, [SPI] = 0.5, [STA] = 0.5, [SP] = 0.8, [CRIT] = 0.3 } },
    { key = "feral", label = "Feral", weights = { __speed = 3, [STR] = 1, [AGI] = 1, [STA] = 0.6, [CRIT] = 0.4, [HIT] = 0.3, [AP] = 1, [ARMOR] = 0.02, [DPS] = 3 } },
    { key = "restoration", label = "Restoration", weights = { [INT] = 1, [SPI] = 0.6, [STA] = 0.5, [HEAL] = 1, [SP] = 0.5, [CRIT] = 0.2 } },
  },
}

local function classFile()
  local _, class = UnitClass("player")
  return class
end

local PAWN_STATS = {
  strength = STR,
  agility = AGI,
  stamina = STA,
  intellect = INT,
  spirit = SPI,
  armor = ARMOR,
  attackpower = AP,
  ap = AP,
  rangedattackpower = RAP,
  rap = RAP,
  feralap = FERAL_AP,
  spelldamage = SP,
  spellpower = SP,
  spellhealing = HEAL,
  healing = HEAL,
  critrating = CRIT,
  meleecritrating = CRIT,
  spellcritrating = CRIT,
  hitrating = HIT,
  meleehitrating = HIT,
  spellhitrating = HIT,
  defenserating = DEF,
  dodgerating = DODGE,
  parryrating = PARRY,
  blockrating = BLOCK,
  blockvalue = BLOCK_VALUE,
  healthregen = HP5,
  hp5 = HP5,
  manaregen = MP5,
  mp5 = MP5,
  hasterating = HASTE,
  expertiserating = EXPERTISE,
  weaponspeed = "__speed",
  meleedps = "__meleeDps",
  rangeddps = "__rangedDps",
  weapondps = "__dps",
  dps = "__dps",
  mainhanddps = "__mainHandDps",
  offhanddps = "__offHandDps",
}

local function trim(text)
  return (text or ""):gsub("^%s+", ""):gsub("%s+$", "")
end

function QuestRelay:ClassSpecs()
  return CLASS_SPECS[classFile()] or {}
end

function QuestRelay:ScaleFor(specKey)
  local class = classFile()
  local key = specKey or self:ActiveSpec()
  local settings = QuestRelayDB and QuestRelayDB.settings
  local byClass = settings and settings.weightsBySpec and settings.weightsBySpec[class]
  return byClass and byClass[key] or nil
end

function QuestRelay:PawnScaleNames()
  local names = {}
  local settings = QuestRelayDB and QuestRelayDB.settings
  local scales = settings and settings.pawnScales
  if scales then
    for name in pairs(scales) do names[#names + 1] = name end
  end
  table.sort(names)
  return names
end

function QuestRelay:ActiveSpecLabel()
  local active = self:ActiveSpec()
  for _, spec in ipairs(self:ClassSpecs()) do
    if spec.key == active then return spec.label end
  end
  return active
end

function QuestRelay:WeightLabel(specKey)
  local name = self:ScaleFor(specKey)
  local settings = QuestRelayDB and QuestRelayDB.settings
  local scales = settings and settings.pawnScales
  if name and scales and scales[name] then return name end
  return "Built-in"
end

function QuestRelay:ParsePawnScale(text)
  if type(text) ~= "string" then return nil end
  local line = text:match("([^\r\n]*[Pp]awn:[^\r\n]*)") or text
  line = trim(line)
  local name = line:match('[Pp]awn:%s*v%d+:%s*"([^"]+)"')
    or line:match("[Pp]awn:%s*v%d+:%s*([^:]+)")
  name = trim(name)
  if name == "" then name = "Imported scale" end
  local body = line:match('[Pp]awn:%s*v%d+:%s*"[^"]+"%s*:%s*(.*)')
    or line:match("[Pp]awn:%s*v%d+:%s*[^:]+:%s*(.*)")
    or line
  body = body:gsub("%)%s*$", "")
  local weights = {}
  local meleeDps, rangedDps, genericDps, mainHandDps, offHandDps
  local ignored = {}
  for key, raw in body:gmatch("([%a][%w_]*)[%s]*=[%s]*([%-%+%d%.eE]+)") do
    local value = tonumber(raw)
    if value then
      local target = PAWN_STATS[key:gsub("[%s_]", ""):lower()]
      if target == "__meleeDps" then
        meleeDps = value
      elseif target == "__rangedDps" then
        rangedDps = value
      elseif target == "__mainHandDps" then
        mainHandDps = value
      elseif target == "__offHandDps" then
        offHandDps = value
      elseif target == "__dps" then
        genericDps = value
      elseif target == "__speed" then
        weights.__speed = value
      elseif target then
        weights[target] = value
      else
        ignored[key] = true
      end
    end
  end
  if meleeDps or rangedDps or genericDps or mainHandDps or offHandDps then
    weights[DPS] = meleeDps or mainHandDps or offHandDps or genericDps or 0
    weights.__rangedDps = rangedDps or genericDps or 0
    if mainHandDps or offHandDps then
      weights.__mainHandDps = mainHandDps or meleeDps or genericDps or 0
      weights.__offHandDps = offHandDps or meleeDps or genericDps or 0
    end
  end
  if not next(weights) then return nil end
  weights.__pawn = true
  weights.__itemLevel = 0
  local ignoredList = {}
  for key in pairs(ignored) do ignoredList[#ignoredList + 1] = key end
  table.sort(ignoredList)
  return { name = name, weights = weights, ignored = ignoredList }
end

function QuestRelay:SetWeightScale(name)
  local class = classFile()
  local spec = self:ActiveSpec()
  local settings = QuestRelayDB and QuestRelayDB.settings
  if not class or not settings then return end
  settings.weightsBySpec = settings.weightsBySpec or {}
  settings.weightsBySpec[class] = settings.weightsBySpec[class] or {}
  if name and name ~= "" then
    settings.weightsBySpec[class][spec] = name
  else
    settings.weightsBySpec[class][spec] = nil
  end
  self:RefreshRewardMarks()
  self:RefreshWeightUI()
end

function QuestRelay:UseWeightScale(name)
  name = trim(name)
  local settings = QuestRelayDB and QuestRelayDB.settings
  local scales = settings and settings.pawnScales
  if name == "" then
    self:Print("Usage: /qr weights <name>")
    return false
  end
  local found = scales and scales[name] and name
  if not found and scales then
    local lower = name:lower()
    for existing in pairs(scales) do
      if existing:lower() == lower then found = existing break end
    end
  end
  if not found then
    self:Print("No imported Pawn scale named '" .. name .. "'. Try /qr weights list.")
    return false
  end
  self:SetWeightScale(found)
  self:Print("Using Pawn scale '" .. found .. "' for " .. self:ActiveSpecLabel() .. ".")
  return true
end

function QuestRelay:ClearWeightScale()
  self:SetWeightScale(nil)
  self:Print("Using the built-in weights for " .. self:ActiveSpecLabel() .. ".")
end

function QuestRelay:ImportPawnScale(text)
  local parsed = self:ParsePawnScale(text)
  if not parsed then
    self:Print("That does not look like a Pawn scale string.")
    return nil
  end
  local settings = QuestRelayDB and QuestRelayDB.settings
  if not settings then return nil end
  settings.pawnScales = settings.pawnScales or {}
  settings.pawnScales[parsed.name] = {
    weights = parsed.weights,
    importedAt = time and time() or 0,
  }
  self:SetWeightScale(parsed.name)
  self:Print("Imported Pawn scale '" .. parsed.name .. "' for " .. self:ActiveSpecLabel() .. ".")
  if #parsed.ignored > 0 then
    self:Print("Ignored unsupported stats: " .. table.concat(parsed.ignored, ", "))
  end
  return parsed.name
end

function QuestRelay:PrintWeightScales()
  local active = self:ActiveSpec()
  self:Print("Gear weights for " .. self:ActiveSpecLabel() .. ": " .. self:WeightLabel(active))
  local names = self:PawnScaleNames()
  if #names > 0 then
    self:Print("Imported Pawn scales: " .. table.concat(names, ", "))
  else
    self:Print("No Pawn scales imported. /qr weights opens the Gear weights tab.")
  end
  for _, spec in ipairs(self:ClassSpecs()) do
    local name = self:ScaleFor(spec.key)
    if name then self:Print("  " .. spec.label .. ": " .. name) end
  end
  local weights = self:WeightsFor(active)
  if weights then
    local parts = {}
    for key, value in pairs(weights) do
      if key == "__rangedDps" then
        parts[#parts + 1] = "RangedDPS=" .. tostring(value)
      elseif key == "__speed" then
        parts[#parts + 1] = "WeaponSpeed=" .. tostring(value)
      elseif type(value) == "number" and key:sub(1, 2) ~= "__" then
        parts[#parts + 1] = (STAT_LABELS[key] or key) .. "=" .. tostring(value)
      end
    end
    table.sort(parts)
    if #parts > 0 then self:Print("Weights: " .. table.concat(parts, ", ")) end
  end
end

function QuestRelay:RefreshWeightUI()
  if self.RefreshWeightsWindow then self:RefreshWeightsWindow() end
  if self.SpecButton then
    for _, spec in ipairs(self:ClassSpecs()) do
      if spec.key == self:ActiveSpec() then
        self.SpecButton:SetText("Gear spec: " .. spec.label)
        break
      end
    end
  end
end

function QuestRelay:WeightsFor(specKey)
  local specs = self:ClassSpecs()
  local key = specKey or self:ActiveSpec()
  local spec
  for _, candidate in ipairs(specs) do
    if candidate.key == key then spec = candidate break end
  end
  if not spec then spec = specs[1] end
  if not spec then return nil end
  local selected = self:ScaleFor(spec.key)
  if selected then
    local settings = QuestRelayDB and QuestRelayDB.settings
    local scale = settings and settings.pawnScales and settings.pawnScales[selected]
    if scale and scale.weights then return scale.weights end
  end
  return spec.weights
end

function QuestRelay:ActiveSpec()
  local _, class = UnitClass("player")
  local specs = CLASS_SPECS[class]
  if not specs or #specs == 0 then return "default" end
  local byClass = QuestRelayDB and QuestRelayDB.settings.specByClass
  local spec = byClass and byClass[class]
  if not spec or not self:WeightsFor(spec) then
    -- Older saves stored the Warrior choice under warriorSpec.
    if class == "WARRIOR" and QuestRelayDB and QuestRelayDB.settings.warriorSpec then
      spec = QuestRelayDB.settings.warriorSpec
    end
  end
  if not spec or not self:WeightsFor(spec) then spec = specs[1].key end
  return spec
end

function QuestRelay:SetActiveSpec(specKey)
  local _, class = UnitClass("player")
  if not class or not self:WeightsFor(specKey) then return end
  QuestRelayDB.settings.specByClass = QuestRelayDB.settings.specByClass or {}
  QuestRelayDB.settings.specByClass[class] = specKey
end

function QuestRelay:NextSpec()
  local specs = self:ClassSpecs()
  if #specs == 0 then return nil end
  local current = self:ActiveSpec()
  local index = 1
  for i, spec in ipairs(specs) do if spec.key == current then index = i break end end
  local nextSpec = specs[(index % #specs) + 1]
  self:SetActiveSpec(nextSpec.key)
  self:RefreshWeightUI()
  return nextSpec
end

local scanner
local weaponCache = {}

local function rememberWeaponStats(link, dps, speed)
  local cached = weaponCache[link]
  if dps or speed then
    cached = cached or {}
    cached.dps = dps or cached.dps
    cached.speed = speed or cached.speed
    weaponCache[link] = cached
  end
  return cached and cached.dps, cached and cached.speed
end

local function readWeaponStats(name, count)
  local dps, speed, low, high
  for index = 1, count or 0 do
    local line = name and _G[name .. "TextLeft" .. index]
    local text = line and line:GetText()
    if text then
      dps = dps or tonumber(text:match("%(([%d%.]+) damage per second%)"))
      speed = speed or tonumber(text:match("Speed ([%d%.]+)"))
      if not low then
        local minDamage, maxDamage = text:match("(%d+)%s*%-%s*(%d+)%s*Damage")
        if minDamage and maxDamage then
          low, high = tonumber(minDamage), tonumber(maxDamage)
        end
      end
    end
  end
  -- Older/custom tooltips sometimes omit the speed line but keep damage and DPS.
  if not speed and dps and dps > 0 and low and high then
    speed = ((low + high) / 2) / dps
  end
  if not dps and speed and speed > 0 and low and high then
    dps = ((low + high) / 2) / speed
  end
  return dps, speed
end

local function scanWeapon(link)
  if not link then return nil end
  if not CreateFrame or not UIParent then return nil end
  if not scanner then
    local ok, frame = pcall(CreateFrame, "GameTooltip", "QuestRelayItemScanner", UIParent, "GameTooltipTemplate")
    if not ok or not frame then return nil end
    scanner = frame
    scanner:SetOwner(UIParent, "ANCHOR_NONE")
    if scanner.SetPoint then
      pcall(scanner.SetPoint, scanner, "TOPLEFT", UIParent, "TOPLEFT", -10000, -10000)
    end
  end
  scanner:ClearLines()
  QuestRelay.scanning = true
  local ok = pcall(scanner.SetHyperlink, scanner, link)
  if ok and scanner.Show and scanner.Hide then
    -- Some clients only build the weapon lines once the tooltip is shown.
    pcall(function() scanner:Show() end)
    pcall(function() scanner:Hide() end)
  end
  local okRead, dps, speed = pcall(readWeaponStats, scanner:GetName(), scanner:NumLines())
  QuestRelay.scanning = false
  if not ok or not okRead then return nil end
  return dps, speed
end

local function getWeaponInfo(link, needSpeed)
  if not link then return nil end
  local cached = weaponCache[link]
  if cached and (cached.speed or not needSpeed) then
    return cached.dps, cached.speed
  end
  return rememberWeaponStats(link, scanWeapon(link))
end

-- Ranged DPS is only the main damage stat for hunters. For everyone else the
-- ranged slot is a pull/stat slot; wands are a caster leveling tool.
local RANGED_DPS_WEIGHTS = {
  WARRIOR = 0.2,
  ROGUE = 0.2,
  PALADIN = 0.2,
  SHAMAN = 0.2,
  DRUID = 0.2,
  PRIEST = 1.0,
  MAGE = 0.5,
  WARLOCK = 0.5,
}

local GLOBAL_WEIGHTS = {
  [HP5] = 0.5,
  [MP5] = 0.3,
}

local function weaponWeights(weights, equipLoc, class, hand)
  local dpsWeight = weights[DPS] or 0
  local speedWeight = weights.__speed or 0
  local ranged = equipLoc and RANGED_WEAPON_SLOTS[equipLoc]
  local melee = equipLoc and MELEE_WEAPON_SLOTS[equipLoc]
  if equipLoc == INVTYPE_RELIC then
    return 0, 0
  elseif weights.__pawn then
    -- An imported Pawn scale is authoritative: it already distinguishes melee
    -- and ranged DPS and has its own speed weight.
    if ranged then
      return weights.__rangedDps or 0, weights.__speed or 0
    end
    if hand == MAIN_HAND then dpsWeight = weights.__mainHandDps or dpsWeight end
    if hand == OFF_HAND then dpsWeight = weights.__offHandDps or dpsWeight end
    return dpsWeight, speedWeight
  elseif class == "HUNTER" then
    if ranged then
      speedWeight = 0
    elseif melee then
      -- A hunter's melee weapon is a stat stick; only auto-attacks use its DPS.
      dpsWeight = 0.2
      speedWeight = 0
    end
  elseif ranged then
    dpsWeight = RANGED_DPS_WEIGHTS[class] or 0.2
    speedWeight = 0
  end
  return dpsWeight, speedWeight
end

function QuestRelay:ItemScore(link, specKey, slot)
  local weights = self:WeightsFor(specKey or self:ActiveSpec())
  if not link or not weights then return nil end
  local base = GetItemStats and GetItemStats(link)
  local stats = {}
  if base then for key, value in pairs(base) do stats[key] = value end end
  local _, _, _, itemLevel, _, _, _, _, equipLoc = GetItemInfo(link)
  local isWeapon = equipLoc and WEAPON_SLOTS[equipLoc]
  local dpsWeight, speedWeight = weaponWeights(weights, equipLoc, classFile(), slot)
  local speed
  if isWeapon then
    local hasDps = stats[DPS] and stats[DPS] > 0
    -- Speed only matters for melee specs; avoid a tooltip scan when the DPS stat
    -- is already available and the slot uses stats instead of weapon speed.
    if not hasDps or speedWeight > 0 then
      local dps
      dps, speed = getWeaponInfo(link, speedWeight > 0)
      if not hasDps and dps then stats[DPS] = dps end
    end
  end
  if not next(stats) and not itemLevel then return nil end
  -- Item level is a small fallback for white items and weapons whose stats are not
  -- exposed by GetItemStats. Pawn scales already include their own stat budget.
  local score = (itemLevel or 0) * (weights.__itemLevel or 0.05)
  for key, weight in pairs(weights) do
    if key ~= DPS and key:sub(1, 2) ~= "__" then
      score = score + (stats[key] or 0) * weight
    end
  end
  score = score + (stats[DPS] or 0) * dpsWeight
  if not weights.__pawn then
    for key, weight in pairs(GLOBAL_WEIGHTS) do
      score = score + (stats[key] or 0) * weight
    end
  end
  if isWeapon and speedWeight > 0 and speed then
    score = score + speedWeight * (speed - 2.0)
  end
  return score
end

local function equipLocation(link)
  if link then return select(9, GetItemInfo(link)) end
end

local function equippedBaseline(self, slots, specKey, selectedSlot)
  if selectedSlot then
    local worn = GetInventoryItemLink("player", selectedSlot)
    if not worn then return 0 end
    return self:ItemScore(worn, specKey, selectedSlot), worn
  end
  local lowest, baseline
  for _, slot in ipairs(slots) do
    local worn = GetInventoryItemLink("player", slot)
    local score = worn and self:ItemScore(worn, specKey) or 0
    if not lowest or score < lowest then lowest, baseline = score, worn end
  end
  return lowest, baseline
end

local function displacedOffHand(equipLoc)
  if equipLoc == "INVTYPE_2HWEAPON" then return GetInventoryItemLink("player", OFF_HAND) end
end

-- A tooltip can compare a particular slot. Single-score callers keep their
-- usual baseline, including both equipped items when replacing them with a 2H.
function QuestRelay:ItemUpgrade(link, specKey, slot)
  local equipLoc = equipLocation(link)
  local slots = SLOTS[equipLoc]
  if not slots then return nil end
  local newScore = self:ItemScore(link, specKey, slot)
  if not newScore then return nil end
  local current = equippedBaseline(self, slots, specKey, slot)
  if not current then return nil end
  local off = displacedOffHand(equipLoc)
  if off then current = current + (self:ItemScore(off, specKey) or 0) end
  local gain = newScore - current
  return gain, current > 0 and gain / current or nil
end

local function comparisonStat(link, stats, key)
  if key == DPS and (stats[DPS] or 0) <= 0 and WEAPON_SLOTS[equipLocation(link)] then
    return getWeaponInfo(link, false)
  end
  return stats[key] or 0
end

function QuestRelay:ItemDeltas(link, slot)
  local equipLoc = equipLocation(link)
  local slots = SLOTS[equipLoc]
  if not slots then return nil end
  local _, worn = equippedBaseline(self, slots, self:ActiveSpec(), slot)
  local newStats = GetItemStats and GetItemStats(link) or {}
  local oldStats = worn and GetItemStats and GetItemStats(worn) or {}
  local off = displacedOffHand(equipLoc)
  local offStats = off and GetItemStats and GetItemStats(off) or {}
  local parts = {}
  for _, key in ipairs(DELTA_ORDER) do
    local before, after = comparisonStat(worn, oldStats, key), comparisonStat(link, newStats, key)
    local other = comparisonStat(off, offStats, key)
    local delta = before and after and other and (after - before - other)
    if delta and delta ~= 0 then
      local format = delta % 1 == 0 and "%+d %s" or "%+.1f %s"
      parts[#parts + 1] = string.format(format, delta, STAT_LABELS[key] or key)
      if #parts >= 4 then break end
    end
  end
  if #parts == 0 then return nil end
  return table.concat(parts, ", ")
end

function QuestRelay:IsEquipped(link)
  local equipLoc = equipLocation(link)
  local slots = equipLoc == "INVTYPE_WEAPON" and BOTH_HANDS or SLOTS[equipLoc]
  if not slots then return false end
  for _, slot in ipairs(slots) do
    if GetInventoryItemLink("player", slot) == link then return true end
  end
  return false
end

function QuestRelay:BestUpgrade(choices, specKey)
  local best, bestGain
  for index = 1, choices do
    local usable = not self.UsableRewardChoice or self.UsableRewardChoice(index)
    local gain = usable and self:ItemUpgrade(GetQuestItemLink("choice", index), specKey)
    if gain and gain > 0 and (not bestGain or gain > bestGain) then
      best, bestGain = index, gain
    end
  end
  return best
end

local function percentText(share)
  if not share then return nil end
  local percent = math.floor(math.abs(share) * 100 + 0.5)
  if percent <= 0 then return nil end
  return percent .. "%"
end

-- Small +12% / -5% marker on each quest reward button, for the selected spec.
function QuestRelay:RewardMark(button, link, specKey)
  if not button then return end
  if not button.questRelayMark then
    local mark = button:CreateFontString(nil, "OVERLAY")
    if mark.SetFont then pcall(mark.SetFont, mark, "Fonts\\FRIZQT__.TTF", 10, "OUTLINE") end
    mark:SetPoint("TOPRIGHT", button, "TOPRIGHT", 3, 3)
    mark:SetJustifyH("RIGHT")
    button.questRelayMark = mark
  end
  local gain, share = self:ItemUpgrade(link, specKey or self:ActiveSpec())
  if not gain then
    button.questRelayMark:SetText("")
    return
  end
  local percent = percentText(share)
  if gain > 0 then
    button.questRelayMark:SetText("|cff40ff40+" .. (percent or "") .. "|r")
  elseif gain < 0 then
    button.questRelayMark:SetText("|cffff6060-" .. (percent or "") .. "|r")
  else
    button.questRelayMark:SetText("|cffffd100=|r")
  end
end

function QuestRelay:RefreshRewardMarks()
  local choices = GetNumQuestChoices and GetNumQuestChoices() or 0
  local specKey = self:ActiveSpec()
  for index = 1, 6 do
    local button = _G["QuestInfoRewardsFrameQuestInfoItem" .. index]
    if button then
      if index <= choices and (not self.UsableRewardChoice or self.UsableRewardChoice(index)) then
        self:RewardMark(button, GetQuestItemLink and GetQuestItemLink("choice", index), specKey)
      elseif button.questRelayMark then
        button.questRelayMark:SetText("")
      end
    end
  end
end

function QuestRelay:HideRewardMarks()
  for index = 1, 6 do
    local button = _G["QuestInfoRewardsFrameQuestInfoItem" .. index]
    if button and button.questRelayMark then button.questRelayMark:SetText("") end
  end
end

function QuestRelay:HitCapWarning()
  local _, class = UnitClass("player")
  local spec = self:ActiveSpec()
  local kind = "melee"
  if class == "HUNTER" then
    kind = "ranged"
  elseif class == "MAGE" or class == "PRIEST" or class == "WARLOCK" then
    kind = "spell"
  elseif class == "SHAMAN" then
    kind = (spec == "elemental" or spec == "restoration") and "spell" or "melee"
  elseif class == "DRUID" then
    kind = (spec == "balance" or spec == "restoration") and "spell" or "melee"
  elseif class == "PALADIN" then
    kind = spec == "holy" and "spell" or "melee"
  end
  local rating = kind == "spell" and CR_HIT_SPELL or kind == "ranged" and CR_HIT_RANGED or CR_HIT_MELEE
  if not rating or not GetCombatRatingBonus then return nil end
  local bonus = GetCombatRatingBonus(rating)
  if bonus and bonus < 5 then
    return "below " .. kind .. " hit cap (" .. string.format("%.1f%%", bonus) .. ")"
  end
  return nil
end

local function tooltipSlots(equipLoc, offHandFirst)
  if equipLoc == "INVTYPE_WEAPON" then
    local off = GetInventoryItemLink("player", OFF_HAND)
    if off and GetInventoryItemLink("player", MAIN_HAND) and MELEE_WEAPON_SLOTS[equipLocation(off)] then
      return offHandFirst == false and BOTH_HANDS or OFF_HAND_FIRST
    end
    return SLOTS.INVTYPE_WEAPONMAINHAND
  elseif equipLoc == "INVTYPE_WEAPONMAINHAND" or equipLoc == "INVTYPE_WEAPONOFFHAND"
      or equipLoc == "INVTYPE_FINGER" or equipLoc == "INVTYPE_TRINKET" then
    return SLOTS[equipLoc]
  end
end

local function tooltipScores(link, specs, slot)
  local parts = {}
  for _, spec in ipairs(specs) do
    local gain, share = QuestRelay:ItemUpgrade(link, spec.key, slot)
    if gain then
      local percent = percentText(share) or (slot and share and "<1%") or ""
      local text
      if gain > 0 then
        text = "|cff40ff40+" .. percent .. "|r"
      elseif gain < 0 then
        text = "|cffff6060-" .. percent .. "|r"
      else
        text = slot and "|cffffd1000%|r" or "|cffffd100=|r"
      end
      parts[#parts + 1] = "|cffe3bc64" .. spec.label .. "|r " .. text
    end
  end
  if #parts > 0 then return table.concat(parts, "  ") end
end

local function addUpgradeLine(tooltip)
  if QuestRelay.scanning or not tooltip or not tooltip.GetItem then return end
  local settings = QuestRelayDB and QuestRelayDB.settings or {}
  if settings.gearTooltips == false then return end
  local _, link = tooltip:GetItem()
  if not link then return end
  local name = tooltip.GetName and tooltip:GetName()
  if name and tooltip.NumLines then
    rememberWeaponStats(link, readWeaponStats(name, tooltip:NumLines()))
  end
  if tooltip.IsEquippedItem then
    if tooltip:IsEquippedItem() then return end
  elseif QuestRelay:IsEquipped(link) then
    return
  end
  local specs = QuestRelay:ClassSpecs()
  local equipLoc = equipLocation(link)
  local slots = tooltipSlots(equipLoc, settings.gearOffHandFirst)
  local added = false
  for index = 1, slots and #slots or 1 do
    local slot = slots and slots[index]
    local scores = tooltipScores(link, specs, slot)
    if scores then
      if not added then tooltip:AddLine("Quest Relay") end
      local label = INVENTORY_SLOT_LABEL[slot] or SLOT_LABEL[equipLoc] or _G[equipLoc] or "Gear score"
      if slots and #slots == 2 and not GetInventoryItemLink("player", slot) then scores = "Empty slot" end
      tooltip:AddDoubleLine(label, scores, 1, 1, 1, 1, 1, 1)
      added = true
      if settings.gearAttributes then
        local deltas = QuestRelay:ItemDeltas(link, slot)
        if deltas then
          local prefix = slot and "" or (QuestRelay:ActiveSpecLabel() .. ":  ")
          tooltip:AddLine("    " .. prefix .. deltas, 0.8, 0.8, 0.8, true)
        end
      end
    end
  end
  local warning = added and settings.gearHitCap and QuestRelay:HitCapWarning()
  if warning then tooltip:AddLine(warning, 1, 0.82, 0) end
end

if TooltipDataProcessor and Enum and Enum.TooltipDataType then
  TooltipDataProcessor.AddTooltipPostCall(Enum.TooltipDataType.Item, addUpgradeLine)
elseif GameTooltip and GameTooltip.HookScript then
  GameTooltip:HookScript("OnTooltipSetItem", addUpgradeLine)
end
