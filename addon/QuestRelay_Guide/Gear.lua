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

local MAIN_HAND, OFF_HAND, RANGED_SLOT = 16, 17, 18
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
local POWER = "ITEM_MOD_SPELL_POWER_SHORT"
local SP = "ITEM_MOD_SPELL_DAMAGE_DONE_SHORT"
local HEAL = "ITEM_MOD_SPELL_HEALING_DONE_SHORT"
local CRIT = "ITEM_MOD_CRIT_RATING_SHORT"
local HIT = "ITEM_MOD_HIT_RATING_SHORT"
local DEF = "ITEM_MOD_DEFENSE_SKILL_RATING_SHORT"
local PREVENTED = "QuestRelayDamagePreventedPer5"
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
local FERAL_SKILL = "QuestRelayFeralCombatSkill"
local RANGED_HIT, HOLY_HIT = "QuestRelayRangedHitPercent", "QuestRelayHolyHitPercent"
-- Fury's published weight fits dual-wield auto attacks. Protection's
-- was measured at 8.3% Hit. Use the uncapped runs in NOTICE.md below 8%.
local WARRIOR_SPECIAL_HIT = { fury=4.14, protection=1.06 }
-- Fraction of shared hit EP that follows the spell cap. See NOTICE.md
-- for the paired melee-only and spell-only WoWSims measurements.
local SPELL_HIT_SHARE = {
  ["PALADIN.retribution"]=0.129, ["PALADIN.protection"]=0.283, ["SHAMAN.enhancement"]=0.345,
  ["ROGUE.combat"]=0.132, ["ROGUE.assassination"]=0.162, ["ROGUE.subtlety"]=0.082,
}
local ARMOR_PEN = "ITEM_MOD_ARMOR_PENETRATION_RATING_SHORT"
local PIERCE = "ITEM_MOD_SPELL_PENETRATION_SHORT"
local PHYSICAL = "ITEM_MOD_DAMAGE_DONE_SHORT"
local HEALTH, MANA = "ITEM_MOD_HEALTH_SHORT", "ITEM_MOD_MANA_SHORT"
local resistKeys = {"RESISTANCE6_NAME","RESISTANCE2_NAME","RESISTANCE4_NAME","RESISTANCE3_NAME","RESISTANCE5_NAME"}
local schoolKeys = {}
local damageAliases = { [PHYSICAL]="ITEM_MOD_PHYSICAL_DAMAGE_DONE_SHORT" }

local STAT_LABELS = {
  [STR] = "Strength",
  [AGI] = "Agility",
  [STA] = "Stamina",
  [INT] = "Intellect",
  [SPI] = "Spirit",
  [AP] = "Attack Power",
  [POWER] = "Spell Power",
  [SP] = "Spell Damage",
  [HEAL] = "Spell Healing",
  [CRIT] = "Crit",
  [HIT] = "Hit",
  [DEF] = "Defense",
  [PREVENTED] = "est. damage prevented per 5s",
  [DODGE] = "Dodge",
  [PARRY] = "Parry",
  [BLOCK] = "Block",
  [BLOCK_VALUE] = "Block Value",
  [HP5] = "Health per 5 sec",
  [MP5] = "Mana per 5 sec",
  [RAP] = "Ranged Attack Power",
  [FERAL_AP] = "Feral Attack Power",
  [FERAL_SKILL] = "Feral Combat Skill",
  [RANGED_HIT] = "Ranged Hit %", [HOLY_HIT] = "Holy Hit %",
  [HASTE] = "Haste",
  [EXPERTISE] = "Expertise",
  [ARMOR] = "Armor",
  [DPS] = "DPS",
  [ARMOR_PEN] = "Armor Penetration", [PIERCE] = "Spell Piercing", [PHYSICAL] = "Physical Damage",
  [HEALTH] = "Health", [MANA] = "Mana",
}
local DELTA_ORDER = { STR, AGI, STA, INT, SPI, AP, RAP, FERAL_AP, POWER, SP, HEAL, CRIT, HIT, DEF, PREVENTED, DODGE, PARRY, BLOCK, BLOCK_VALUE, HP5, MP5, HASTE, EXPERTISE, ARMOR, DPS }
for _, key in ipairs({ARMOR_PEN, PIERCE, PHYSICAL, HEALTH, MANA, FERAL_SKILL, RANGED_HIT, HOLY_HIT}) do
  table.insert(DELTA_ORDER, key)
end
for i, school in ipairs({"Arcane","Fire","Frost","Nature","Shadow","Holy"}) do
  local key = "ITEM_MOD_SPELL_DAMAGE_DONE_" .. school:upper() .. "_SHORT"
  schoolKeys[school:lower()] = key
  damageAliases[key] = "ITEM_MOD_" .. school:upper() .. "_DAMAGE_DONE_SHORT"
  STAT_LABELS[key] = school .. " Damage"
  table.insert(DELTA_ORDER, key)
  if resistKeys[i] then
    STAT_LABELS[resistKeys[i]] = school .. " Resistance"
    table.insert(DELTA_ORDER, resistKeys[i])
  end
end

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

-- Keep the leveling scale's units. For each new rating use its ratio to
-- crit in the Forever gear preset (to stamina for a balanced tank).
local function offensive(w, crit, haste, expertise, penetration)
  local scale = w[CRIT] / crit
  w[HASTE] = haste * scale
  if expertise then w[EXPERTISE] = expertise * scale end
  if penetration then w[ARMOR_PEN] = penetration * scale end
end

local function schoolWeights(w, shares)
  for school, share in pairs(shares) do w[schoolKeys[school]] = share * (w[SP] or 0) end
end

for class, specs in pairs(CLASS_SPECS) do
  for _, spec in ipairs(specs) do
    local w, key = spec.weights, spec.key
    w[HP5], w[PREVENTED] = 0.5, 0.5
    w[HEALTH] = w[STA] / 10
    if class ~= "WARRIOR" and class ~= "ROGUE" then
      w[MP5] = 0.3
      w[MANA] = (w[INT] or 0) / 15
    end
    -- Specs without a positive preset use a conservative leveling estimate.
    w[HASTE] = w[CRIT] or 0.2
    if w[SP] and not w[HEAL] then w[PIERCE] = (w[HIT] or 0.2) / 6 end
    if key == "protection" then
      w[CRIT], w[BLOCK_VALUE] = 0.44 / 1.15, 0.74 / 1.15
      offensive(w, 0.44, 0.27, 2.16, 0.11)
    elseif class == "WARRIOR" then
      if key == "arms" then offensive(w, 2.32, 1.29, 1.57, 0.46)
      else offensive(w, 2.26, 1.76, 2.35, 0.39) end
    elseif class == "ROGUE" then
      if key == "assassination" then offensive(w, 2.02, 1.93, 2.77, 0.4)
      elseif key == "combat" then offensive(w, 1.7, 1.72, 2.55, 0.41)
      else offensive(w, 1.63, 1.43, 2.42, 0.33) end
    elseif class == "HUNTER" then
      offensive(w, 0.87, 0.71, nil, 0.12)
    elseif key == "retribution" then
      offensive(w, 3, 2.73, 4.81, 0.22)
      w[SP] = 2.47 / 3 * w[CRIT]
      schoolWeights(w, {holy=2.06/2.47})
    elseif key == "feral" then
      offensive(w, 0.53029, 0.20705, 0.54984, 0.08257)
      w[FERAL_AP] = w[AP]
    elseif key == "enhancement" then
      offensive(w, 2.91, 2.52, 5.02, 0.39)
      w[SP] = 1.38 / 2.91 * w[CRIT]
      schoolWeights(w, {fire=0.5,nature=0.5})
    elseif key == "balance" then
      offensive(w, 0.72, 1)
      schoolWeights(w, {arcane=0.62,nature=0.38})
    elseif key == "elemental" then
      offensive(w, 0.61, 1.23)
      schoolWeights(w, {fire=0.31,nature=0.69})
    elseif class == "MAGE" or key == "shadow" then
      schoolWeights(w, {[key]=1})
    elseif class == "WARLOCK" then
      local fire = key == "destruction" and 0.75 or 0.25
      schoolWeights(w, {fire=fire,shadow=1-fire})
    elseif class == "PRIEST" then
      if key == "holy" then offensive(w, 0.3, 0.5) else offensive(w, 0.7, 0.15) end
      schoolWeights(w, {holy=0.81,shadow=0.19})
    end
  end
end

local function classFile()
  local _, class = UnitClass("player")
  return class
end

local function trim(text)
  return (text or ""):gsub("^%s+", ""):gsub("%s+$", "")
end

function QuestRelay:ClassSpecs()
  return CLASS_SPECS[classFile()] or {}
end

function QuestRelay:ActiveSpecLabel()
  local active = self:ActiveSpec()
  for _, spec in ipairs(self:ClassSpecs()) do
    if spec.key == active then return spec.label end
  end
  return active
end

function QuestRelay:WeightLabel(specKey)
  local key = specKey or self:ActiveSpec()
  local class = classFile()
  local preset = self.ForeverPresets and class and key and self.ForeverPresets[class .. "." .. key]
  if not preset then return "Quest Relay estimate" end
  if preset.source == "simulation" then return "Simulated with WoWSims · " .. preset.label end
  if preset.source == "model" then return "Estimated · " .. preset.label end
  return "WoWSims " .. preset.label
end

-- The settings page and chat show the same coefficients the comparison uses.
function QuestRelay:GearWeightRows(specKey)
  local weights = self:WeightsFor(specKey)
  local rows = {}
  local function add(label, value)
    if value and value ~= 0 then
      rows[#rows+1] = {label, string.format("%.4g", value)}
    end
  end
  if not weights then return rows end
  for _, key in ipairs(DELTA_ORDER) do
    if key == HIT and weights.__specialHit then
      add("Hit below 8%", weights.__specialHit)
      add("Dual wield hit 8–27%", weights.__dualHit)
    elseif key == HIT and weights.__spellHit then
      add("Hit · melee share", weights[HIT] - weights.__spellHit)
      add("Hit · spell share", weights.__spellHit)
    elseif key ~= PREVENTED or (weights.__preset and weights.__preset.prevented) then
      add(STAT_LABELS[key], weights[key])
    end
  end
  local preset = weights.__preset
  if preset then
    add("Main hand DPS", preset.mainHandDps)
    add("Off hand DPS", preset.offHandDps)
    add("Ranged DPS", preset.rangedDps)
    add("Ranged average hit", preset.rangedAverageHit)
    add("Ranged attacks/sec", preset.rangedAttacksPerSecond)
    add("Trinket DPS", preset.effectDps)
  else
    add("Weapon speed", weights.__speed)
    add("Item level", 0.05)
  end
  return rows
end

function QuestRelay:PrintWeightScales()
  self:Print(self:ActiveSpecLabel() .. " - " .. self:WeightLabel())
  local parts = {}
  for _, row in ipairs(self:GearWeightRows()) do parts[#parts+1] = row[1] .. "=" .. row[2] end
  if #parts > 0 then self:Print(table.concat(parts, ", ")) end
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
  local key = specKey or self:ActiveSpec()
  for _, candidate in ipairs(self:ClassSpecs()) do
    if candidate.key == key then return candidate.weights end
  end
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
  if not class or not specKey or not self:WeightsFor(specKey) then return end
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
local tooltipCache = {}

local function itemID(link)
  return tonumber(link) or (type(link) == "string" and tonumber(link:match("item:(%d+)")))
end

local function rememberTooltipStats(link, dps, speed, defense)
  local cached = tooltipCache[link]
  if dps or speed or defense then
    cached = cached or {}
    cached.dps = dps or cached.dps
    cached.speed = speed or cached.speed
    cached.defense = defense or cached.defense
    tooltipCache[link] = cached
  end
  return cached and cached.dps, cached and cached.speed, cached and cached.defense
end

-- Only unconditional item bonuses. A temporary buff, set bonus or comparison
-- line from another addon must not turn into permanent Defense.
local function defenseFromLine(text)
  if not text:find("[Dd]efen") then return end
  local bonus = trim(text:gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", "")):lower()
  bonus = bonus:gsub("^equip:%s*", ""):gsub("^increase[ds]%s+", ""):gsub("^your%s+", "")
    :gsub("defence", "defense"):gsub("defense skill", "defense"):gsub("defense rating", "defense")
    :gsub("%.$", ""):gsub("%s*%([%d.]+%%%s*@%s*l%d+%)$", "")
  return tonumber(bonus:match("^defense%s*:?%s*%+(%d+)$") or bonus:match("^defense%s+by%s+%+?(%d+)$")
    or bonus:match("^%+(%d+)%s+defense$"))
end

local function readTooltipStats(name, count, lines)
  local dps, speed, low, high, defense
  for index = 1, count or 0 do
    local line = name and _G[name .. "TextLeft" .. index]
    local text = (lines and lines[index] and lines[index].leftText) or (line and line:GetText())
    local right = name and _G[name .. "TextRight" .. index]
    local other = (lines and lines[index] and lines[index].rightText) or (right and right:GetText())
    if type(other) == "string" and not (issecretvalue and issecretvalue(other)) then
      speed = speed or tonumber(other:match("Speed%s+([%d%.]+)"))
    end
    if type(text) == "string" and not (issecretvalue and issecretvalue(text)) then
      defense = defense or defenseFromLine(text)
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
  return dps, speed, defense
end

local function nativeLines(link, reader, ...)
  if not reader then return end
  local ok, data = pcall(reader, ...)
  if not ok or type(data) ~= "table" or not data.lines or #data.lines == 0 then return end
  local id = itemID(link)
  if id and data.id and id ~= data.id then return end
  return data.lines
end

local function readHiddenTooltip(link)
  scanner:SetOwner(UIParent, "ANCHOR_NONE")
  if scanner.SetPoint then scanner:SetPoint("TOPLEFT", UIParent, "TOPLEFT", -10000, -10000) end
  scanner:ClearLines()
  scanner:SetHyperlink(link)
  -- Some clients build lines on Show and clear them on Hide.
  if scanner.Show and scanner.Hide then scanner:Show() end
  return readTooltipStats(scanner:GetName(), scanner:NumLines())
end

local function scanItem(link, slot)
  -- Prefer the native lines. The replacement and the worn item can share a
  -- slot, so only use the inventory tooltip for the actual equipped link.
  if C_TooltipInfo then
    local lines
    if slot and GetInventoryItemLink and GetInventoryItemLink("player", slot) == link then
      lines = nativeLines(link, C_TooltipInfo.GetInventoryItem, "player", slot)
    end
    lines = lines or nativeLines(link, C_TooltipInfo.GetHyperlink, link)
    if lines then return readTooltipStats(nil, #lines, lines) end
  end
  if not CreateFrame or not UIParent or QuestRelay.scanning then return nil end
  if not scanner then
    local ok, frame = pcall(CreateFrame, "GameTooltip", "QuestRelayItemScanner", UIParent, "GameTooltipTemplate")
    if not ok or not frame then return nil end
    scanner = frame
  end
  QuestRelay.scanning = true
  local ok, dps, speed, defense = pcall(readHiddenTooltip, link)
  if scanner.Hide then pcall(scanner.Hide, scanner) end
  QuestRelay.scanning = false
  if not ok then return nil end
  return dps, speed, defense
end

-- Multiple specs and both ring/trinket rows can all request the same item.
-- Retry missing data next frame, without running the hidden scanner per row.
local scannedAt, scanned = nil, {}
local function getTooltipStats(link, slot, needSpeed, tooltip, data)
  -- On a hover, use the lines already supplied by the game. A reward or a
  -- comparison with worn gear might have no visible tooltip at all.
  if tooltip then
    local lines = type(data) == "table" and data.lines
    if lines and #lines > 0 then
      return rememberTooltipStats(link, readTooltipStats(nil, #lines, lines))
    end
    local name = tooltip.GetName and tooltip:GetName()
    if name and tooltip.NumLines then
      return rememberTooltipStats(link, readTooltipStats(name, tooltip:NumLines()))
    end
    return
  end
  local cached = tooltipCache[link]
  if cached and (cached.speed or not needSpeed) then
    return cached.dps, cached.speed, cached.defense
  end
  if GetTime then
    local now = GetTime()
    if scannedAt ~= now then scannedAt, scanned = now, {} end
    if scanned[link] then return cached and cached.dps, cached and cached.speed, cached and cached.defense end
    scanned[link] = true
  end
  return rememberTooltipStats(link, scanItem(link, slot))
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

-- Forever Force of Will (11810). EV-0154 measured ~20 damage prevented per
-- swing after armor, 6% chance per damaging melee hit and a 30s cooldown.
-- https://github.com/wowsims/forever/pull/1114
-- Assume one such hit per two seconds. Average the 10s buff over the cooldown
-- plus the expected wait for another proc, rather than scoring 51 on every hit.
local hitsPerSecond = 0.5
local forceOfWillUptime = 10 / (30 + 1 / (hitsPerSecond * 0.06))
local forceOfWillPer5 = 20 * (5 * hitsPerSecond) * forceOfWillUptime

local function isForever()
  local interface = GetBuildInfo and select(4, GetBuildInfo())
  return type(interface) == "number" and interface >= 16000 and interface < 17000
end

local defenseKeys = { DEF, "ITEM_MOD_DEFENSE_SKILL_RATING", "ITEM_MOD_DEFENSE_RATING_SHORT",
  "ITEM_MOD_DEFENSE_RATING", "ITEM_MOD_DEFENSE_SKILL_SHORT", "ITEM_MOD_DEFENSE_SKILL" }

local function nativeDefense(stats)
  if not stats then return end
  for _, key in ipairs(defenseKeys) do
    local value = stats[key]
    if type(value) == "number" and value ~= 0 then return value end
  end
end

local function clientStats(reader, link)
  if not reader then return end
  local ok, stats = pcall(reader, link)
  if ok and type(stats) == "table" then return stats end
end

local function nativeStats(link)
  local stats = {}
  local modern = C_Item and C_Item.GetItemStats
  local base = clientStats(modern, link)
  local legacy = GetItemStats ~= modern and clientStats(GetItemStats, link)
  if legacy then for key, value in pairs(legacy) do stats[key] = value end end
  if base then for key, value in pairs(base) do stats[key] = value end end
  stats[DEF] = nativeDefense(base) or nativeDefense(legacy)
  stats[FERAL_AP] = stats[FERAL_AP] or stats.ITEM_MOD_FERAL_ATTACK_POWER_SHORT
  for key, alias in pairs(damageAliases) do stats[key] = stats[alias] or stats[key] end
  for i, school in ipairs({"ARCANE","FIRE","FROST","NATURE","SHADOW"}) do
    stats[resistKeys[i]] = stats[resistKeys[i]] or stats["ITEM_MOD_" .. school .. "_RESISTANCE_SHORT"]
  end
  return stats, type(base or legacy) == "table"
end

local catalogKeys = {
  str=STR, agi=AGI, sta=STA, int=INT, spi=SPI, armor=ARMOR, ap=AP, rap=RAP, feral=FERAL_AP,
  feralSkill=FERAL_SKILL, holyHitPercent=HOLY_HIT, rangedHitPercent=RANGED_HIT,
  power=POWER, sp=SP, heal=HEAL, crit=CRIT, hit=HIT, haste=HASTE, expertise=EXPERTISE,
  def=DEF, dodge=DODGE, parry=PARRY, block=BLOCK, bv=BLOCK_VALUE, hp5=HP5, mp5=MP5, dps=DPS,
  arcaneRes=resistKeys[1], fireRes=resistKeys[2], frostRes=resistKeys[3], natureRes=resistKeys[4], shadowRes=resistKeys[5],
  armorPen=ARMOR_PEN, pierce=PIERCE, physical=PHYSICAL, health=HEALTH, mana=MANA,
}
for name, key in pairs(schoolKeys) do catalogKeys[name] = key end

-- GearData only loads on Forever. Replace the whole scale once, including
-- armor, survival and healing. Never fill absent EP with leveling weights.
for class, specs in pairs(CLASS_SPECS) do
  for _, spec in ipairs(specs) do
    local preset = QuestRelay.ForeverPresets and QuestRelay.ForeverPresets[class .. "." .. spec.key]
    if preset then
      local w = { __preset = preset }
      for field, value in pairs(preset) do
        local key = catalogKeys[field]
        if key then w[key] = value end
      end
      if spec.key == "feral" then w[FERAL_AP] = w[AP] end
      if class == "WARRIOR" and WARRIOR_SPECIAL_HIT[spec.key] then
        w.__specialHit = WARRIOR_SPECIAL_HIT[spec.key]
        -- Only Fury's preset measured dual-wield auto attacks.
        w.__dualHit = spec.key == "fury" and w[HIT] or w.__specialHit / 3
      end
      local share = SPELL_HIT_SHARE[class .. "." .. spec.key]
      if share and w[HIT] then w.__spellHit = share * w[HIT] end
      -- Damage prevented is distinct from passive health regeneration.
      w[PREVENTED] = preset.prevented or (w[HP5] and w[HP5] > 0 and w[HP5] or nil)
      spec.weights = w
    end
  end
end

local function catalogItem(link, level)
  local id = itemID(link)
  local row = QuestRelay.ForeverGear and QuestRelay.ForeverGear[id]
  local effect = QuestRelay.ForeverGearEffects and QuestRelay.ForeverGearEffects[id]
  local record = row or effect
  if not record or (level and level > 0 and record.level ~= level) then return end
  -- The item string's 7th and 13th fields identify a suffix and bonus list.
  -- Never score such a variant as the plain base item.
  local fields = type(link) == "string" and link:match("item:([^|]+)")
  if fields then
    local index = 0
    for value in (fields .. ":"):gmatch("([^:]*):") do
      index = index + 1
      if (index == 7 or index == 13) and (tonumber(value) or 0) ~= 0 then return end
      if index == 13 then break end
    end
  end
  return row, effect
end

local function itemInfo(link)
  local read = C_Item and C_Item.GetItemInfo or GetItemInfo
  if read then return read(link) end
end

local function attackChannel(spec)
  local class = classFile()
  if class == "HUNTER" then return "ranged" end
  if class == "WARRIOR" or class == "ROGUE" or spec == "protection" or spec == "retribution"
    or spec == "enhancement" or spec == "feral" then return "melee" end
  return "spell"
end

local function fillFromCatalog(stats, row, spec, add)
  -- A combined Spell Power bonus and separate damage/healing are alternative
  -- representations. Two distinct bonuses can each be missing independently.
  local combined = stats[POWER]
  local split = stats[SP] or stats[HEAL]
  for field, value in pairs(row) do
    local key = catalogKeys[field]
    local overlaps = (key == POWER and split) or ((key == HEAL or key == SP) and combined)
    if key and add then
      stats[key] = (stats[key] or 0) + value
    elseif key and not overlaps and (stats[key] == nil or (key == DPS and stats[key] <= 0)) then
      stats[key] = value
    end
  end
  -- These bonuses are percentages. Forever's level 60 weights use ratings.
  if row.meleeCrit or row.spellCrit or row.rangedCrit or row.allCrit or row.physicalCrit
    or row.meleeHit or row.rangedHit or row.spellHit or row.physicalHit then
    spec = spec or QuestRelay:ActiveSpec()
    local channel = attackChannel(spec)
    local physical = channel ~= "spell"
    if row.rangedHit and channel ~= "ranged" and not (row.physicalHit or row.meleeHit) then
      stats[RANGED_HIT] = (stats[RANGED_HIT] or 0) + row.rangedHit
    end
    -- WoWSims computeEP takes the largest eligible channel fallback once.
    local crit = row[channel .. "Crit"] or row.allCrit or (physical and row.physicalCrit)
    local hit = row[channel .. "Hit"] or (physical and row.physicalHit)
    if channel == "melee" and SPELL_HIT_SHARE[classFile() .. "." .. spec] then
      if row.spellCrit then crit = math.max(crit or 0, row.spellCrit) end
      if row.spellHit and not hit then
        stats.spellOnlyHit = 10 * row.spellHit
      end
    end
    if crit and (add or not stats[CRIT]) then stats[CRIT] = (stats[CRIT] or 0) + 14 * crit end
    if hit and (add or not stats[HIT]) then
      stats[HIT] = (stats[HIT] or 0) + 10 * hit
      stats.fixedHit = (stats.fixedHit or 0) + hit
    end
  end
  if row.blockPercent then stats[BLOCK] = (stats[BLOCK] or 0) + 5 * row.blockPercent end
end

local function addConditions(stats, effect, spec)
  local settings = QuestRelayDB and QuestRelayDB.settings or {}
  local target = effect.target and effect.target[settings.gearTarget]
  local area = effect.area and effect.area[settings.gearArea]
  if target then fillFromCatalog(stats, target, spec, true) end
  if area then fillFromCatalog(stats, area, spec, true) end
end

-- All comparisons and reward decisions use this order. A known fixed item
-- with no Defense is a known zero, so it never needs a speculative scan.
local function itemStats(link, slot, needDefense, needSpeed, tooltip, data, spec)
  if not link then return {} end
  local _, _, _, level, _, _, _, _, equipLoc = itemInfo(link)
  if tooltip and not SLOTS[equipLoc] then return end
  local stats = nativeStats(link)
  local row, effect = catalogItem(link, level)
  if row then
    fillFromCatalog(stats, row, spec)
    if row.baseBlock then
      local bonus = stats[BLOCK_VALUE] or 0
      if bonus ~= row.baseBlock + (row.bv or 0) then
        stats[BLOCK_VALUE] = row.baseBlock + bonus
      end
    end
  end
  local settings = QuestRelayDB and QuestRelayDB.settings or {}
  if effect then addConditions(stats, effect, spec) end
  local speed = row and row.speed
  local weapon = WEAPON_SLOTS[equipLoc]
  local missingDps = weapon and (stats[DPS] or 0) <= 0
  local missingSpeed = weapon and needSpeed and not speed
  local missingDefense = needDefense and not stats[DEF] and not row
  if missingDefense or missingDps or missingSpeed then
    local dps, swing, defense = getTooltipStats(link, slot, missingSpeed, tooltip, data)
    if missingDefense then stats[DEF] = defense end
    if missingDps then stats[DPS] = dps end
    speed = speed or swing
  end
  if settings.gearEstimateEffects ~= false and itemID(link) == 11810 and isForever() then stats[PREVENTED] = forceOfWillPer5 end
  return stats, speed, level or (row and row.level) or (effect and effect.level), equipLoc, effect
end

local function weaponWeights(weights, equipLoc, class, hand)
  local dpsWeight = weights[DPS] or 0
  local speedWeight = weights.__speed or 0
  local ranged = equipLoc and RANGED_WEAPON_SLOTS[equipLoc]
  local melee = equipLoc and MELEE_WEAPON_SLOTS[equipLoc]
  local preset = weights.__preset
  if preset then
    if ranged then return preset.rangedDps or 0, 0 end
    if hand == OFF_HAND or equipLoc == "INVTYPE_WEAPONOFFHAND" then return preset.offHandDps or 0, 0 end
    return preset.mainHandDps or 0, 0
  elseif equipLoc == "INVTYPE_RELIC" then
    return 0, 0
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

local function statScore(stats, weights, dpsWeight, speed)
  local score = 0
  for key, value in pairs(stats) do
    if key ~= DPS and weights[key] then score = score + value * weights[key] end
  end
  -- One Spell Power bonus can benefit both roles. Count it only once.
  if stats[POWER] then
    score = score + stats[POWER] * math.max(weights[SP] or weights[HEAL] or 0, weights[HEAL] or weights[SP] or 0)
  end
  score = score + (stats[DPS] or 0) * dpsWeight
  -- The catalog stores a shared melee/ranged AP bonus only once. A
  -- separate ranged value, if present, already includes that contribution.
  if weights.__preset and weights[RAP] and stats[AP] and not stats[RAP] then
    score = score + stats[AP] * weights[RAP]
  end
  if not weights.__preset and stats[PHYSICAL] then
    score = score + stats[PHYSICAL] * dpsWeight / (speed or 2)
  end
  local school = QuestRelayDB and QuestRelayDB.settings and QuestRelayDB.settings.gearResistance
  local resistance = school and stats[resistKeys[school]]
  if resistance and UnitHealthMax and UnitLevel then
    -- WoWSims' direct-hit model R/(R+8L+19) adds H*R/(8L+19)
    -- effective health against the selected school at attacker level L.
    local level, hp = UnitLevel("player"), UnitHealthMax("player")
    if level and level > 0 and hp and hp > 0 then
      local attackerLevel = isForever() and level + 3 or level
      local healthWeight = weights[HEALTH] or (weights[STA] or 0) / 10
      score = score + resistance * hp / (8*attackerLevel + 19) * healthWeight
    end
  end
  return score
end

-- Forever's extra attacks copy the main hand, even when the off hand or
-- a trinket triggered them. Estimate unbuffed damage per swing.
local function extraSwingDps(effect, stats, speed)
  if not stats or not speed or speed <= 0 or (stats[DPS] or 0) <= 0 then return 0 end
  local interval = effect.extraPpm and 60 / effect.extraPpm or speed * 100 / effect.extraChance
  return effect.attacks * stats[DPS] * speed / (interval + effect.icd)
end

-- An equipped off hand uses its own DPS weight even during a two-handed swap.
function QuestRelay:ItemScore(link, specKey, hand, inventorySlot)
  if not link then return nil end
  specKey = specKey or self:ActiveSpec()
  local weights = self:WeightsFor(specKey)
  if not weights then return nil end
  local preset = weights.__preset
  local stats, speed, itemLevel, equipLoc, effect = itemStats(link, inventorySlot, weights[DEF],
    (weights.__speed or 0) > 0 or (preset and preset.rangedAverageHit), nil, nil, specKey)
  local isWeapon = equipLoc and WEAPON_SLOTS[equipLoc]
  local dpsWeight, speedWeight = weaponWeights(weights, equipLoc, classFile(), hand or inventorySlot)
  if not next(stats) and not itemLevel then return nil end
  if (inventorySlot == MAIN_HAND or inventorySlot == OFF_HAND or inventorySlot == RANGED_SLOT)
    and not SLOTS[equipLoc] then return nil end
  if isWeapon and dpsWeight ~= 0 and (stats[DPS] or 0) <= 0 then return nil end
  if preset and RANGED_WEAPON_SLOTS[equipLoc] and (preset.rangedAverageHit or preset.rangedAttacksPerSecond)
    and (not speed or speed <= 0) then return nil end
  local score = statScore(stats, weights, dpsWeight, speed)
  if not preset then score = score + (itemLevel or 0) * 0.05 end
  if preset and RANGED_WEAPON_SLOTS[equipLoc] and speed and speed > 0 then
    score = score + (stats[DPS] or 0) * speed * (preset.rangedAverageHit or 0)
      + (preset.rangedAttacksPerSecond or 0) / speed
  end
  local estimated = weights[PREVENTED] ~= nil and stats[PREVENTED] ~= nil
  if effect and effect.average and (not QuestRelayDB or not QuestRelayDB.settings
      or QuestRelayDB.settings.gearEstimateEffects ~= false) then
    local average = {}
    fillFromCatalog(average, effect.average, specKey)
    local effectWeight = dpsWeight
    if effect.average.attacks and attackChannel(specKey) == "melee" then
      local mainStats, mainSpeed = stats, speed
      if not MELEE_WEAPON_SLOTS[equipLoc] or (hand or inventorySlot) == OFF_HAND or equipLoc == "INVTYPE_WEAPONOFFHAND" then
        local main = GetInventoryItemLink and GetInventoryItemLink("player", MAIN_HAND)
        mainStats, mainSpeed = itemStats(main, MAIN_HAND, false, true, nil, nil, specKey)
      end
      average[DPS] = extraSwingDps(effect.average, mainStats, mainSpeed)
      effectWeight = preset and preset.mainHandDps or dpsWeight
    end
    -- Independent damage does not scale like a weapon or its bonus swings.
    if average[DPS] and equipLoc == "INVTYPE_TRINKET" and not effect.average.attacks then
      effectWeight = preset and (preset.effectDps or 0) or RANGED_DPS_WEIGHTS[classFile()] or 0
    end
    local value = statScore(average, weights, effectWeight, speed)
    if average.spellOnlyHit and weights.__spellHit then
      -- Spell-only uses such as Eye of the Beast observe the spell hit cap
      -- even when the build's normal attack channel is melee.
      value = value + average.spellOnlyHit * weights.__spellHit
      stats.timedSpell, stats.spellUptime = average.spellOnlyHit, effect.average.hitUptime
    end
    if value ~= 0 then score, estimated = score + value, true end
    if average[HIT] then stats.timedHit, stats.hitUptime = average[HIT], effect.average.hitUptime end
  end
  if isWeapon and speedWeight > 0 and speed then
    score = score + speedWeight * (speed - 2.0)
  end
  if isWeapon then stats.swingSpeed = speed end
  return score, estimated, stats
end

local function equipLocation(link)
  if link then return select(9, itemInfo(link)) end
end

local function equippedBaseline(self, slots, specKey, selectedSlot)
  selectedSlot = selectedSlot or (#slots == 1 and slots[1])
  if selectedSlot then
    local worn = GetInventoryItemLink("player", selectedSlot)
    if not worn then return 0, nil, selectedSlot end
    local score, estimated, stats = self:ItemScore(worn, specKey, selectedSlot, selectedSlot)
    return score, worn, selectedSlot, estimated, stats
  end
  local lowest, baseline, baselineSlot, estimated, stats
  for _, slot in ipairs(slots) do
    local worn = GetInventoryItemLink("player", slot)
    local score, approximate, part = self:ItemScore(worn, specKey, nil, slot)
    if worn and not score then return nil end
    score = score or 0
    if not lowest or score < lowest then
      lowest, baseline, baselineSlot, estimated, stats = score, worn, slot, approximate, part
    end
  end
  return lowest, baseline, baselineSlot, estimated, stats
end

local function displacedOffHand(equipLoc)
  if equipLoc == "INVTYPE_2HWEAPON" then return GetInventoryItemLink("player", OFF_HAND) end
end

local function comparisonSlots(equipLoc)
  if equipLoc == "INVTYPE_WEAPON" then
    local off = GetInventoryItemLink("player", OFF_HAND)
    if off and GetInventoryItemLink("player", MAIN_HAND) and MELEE_WEAPON_SLOTS[equipLocation(off)] then
      return BOTH_HANDS
    end
  end
  return SLOTS[equipLoc]
end

-- A new item cannot coexist with another member of a unique-equipped group.
local function conflictsWithOtherSlot(link, slot)
  local groups = QuestRelay.ForeverUnique
  local group = groups and groups[itemID(link)]
  if not group then return false end
  local other = slot % 2 == 1 and slot + 1 or slot - 1
  if slot == MAIN_HAND then other = OFF_HAND
  elseif slot == OFF_HAND then other = MAIN_HAND end
  return groups[itemID(GetInventoryItemLink("player", other))] == group
end

local function effectField(link, field)
  local effect = link and QuestRelay.ForeverGearEffects and QuestRelay.ForeverGearEffects[itemID(link)]
  if not effect or not effect[field] then return end
  local _, checked = catalogItem(link, select(4, itemInfo(link)))
  return checked and checked[field]
end

local function itemSet(link)
  return effectField(link, "set")
end

-- Only the proc's weapon-dependent portion changes when its item stays on.
local function retainedSwingDelta(weights, old, new, removeOff)
  local preset = weights.__preset
  if not preset or not preset.mainHandDps
    or (QuestRelayDB and QuestRelayDB.settings and QuestRelayDB.settings.gearEstimateEffects == false) then return 0 end
  local delta = 0
  for _, slot in ipairs({13, 14, OFF_HAND}) do
    if slot ~= OFF_HAND or not removeOff then
      local average = effectField(GetInventoryItemLink("player", slot), "average")
      if average and average.attacks then
        delta = delta + extraSwingDps(average, new, new.swingSpeed) - extraSwingDps(average, old, old and old.swingSpeed)
      end
    end
  end
  return delta * preset.mainHandDps
end

-- Compare the two outfits. A piece carries no standalone share of a set
-- bonus, and replacing both weapons can break the same threshold only once.
local function changedSets(link, slot, worn, off, spec)
  local newSet, oldSet, offSet = itemSet(link), itemSet(worn), itemSet(off)
  if newSet == oldSet and not offSet then return end
  local counts, gained, lost = {}, {}, {}
  for index = 1, 18 do
    if index ~= slot and not (off and index == OFF_HAND) then
      local set = itemSet(GetInventoryItemLink("player", index))
      if set then counts[set] = (counts[set] or 0) + 1 end
    end
  end
  local checked = {}
  local function check(set)
    if not set or checked[set] then return end
    checked[set] = true
    local held = counts[set] or 0
    local before = held + (set == oldSet and 1 or 0) + (set == offSet and 1 or 0)
    local after = held + (set == newSet and 1 or 0)
    for pieces, bonus in pairs(QuestRelay.ForeverSetBonuses[set]) do
      if (before >= pieces) ~= (after >= pieces) then
        local changed = after >= pieces and gained or lost
        fillFromCatalog(changed, bonus, spec, true)
        addConditions(changed, bonus, spec)
      end
    end
  end
  check(oldSet)
  check(newSet)
  check(offSet)
  return gained, lost
end

-- Forever bosses (+3 levels) at trained weapon skill, in percentage points.
-- See WoWSims sim/core/target.go and sim/core/spell_outcome.go.
local BOSS_DODGE, BOSS_PARRY = 6.5, 14
local function hitCap(kind)
  return kind == "spell" and 17 or 8
end

local function liveNumbers(read, ...)
  if not read then return end
  local ok, a, b = pcall(read, ...)
  if not ok then return end
  if issecretvalue and (issecretvalue(a) or issecretvalue(b)) then return end
  if type(a) == "number" then return a, type(b) == "number" and b or nil end
end

-- Use the character sheet's rating conversion when available. Forever's
-- standard conversion is ten rating per percent for both hit and expertise.
local function ratingBonus(index)
  local bonus = liveNumbers(GetCombatRatingBonus, index)
  local rating = liveNumbers(GetCombatRating, index)
  if rating and rating > 0 and bonus and bonus > 0 then return bonus, rating / bonus end
  return bonus or (rating and rating / 10), 10
end

-- If the live rating is hidden, count permanent bonuses on the equipped
-- outfit once. The raw Warrior presets assume the boss cap is already met.
local function equippedHit()
  if not GetInventoryItemLink then return end
  local totals, sets = {melee=0, ranged=0, spell=0}, {}
  local function add(row, native)
    local common = (native or row.hit or 0) / 10
    -- As in fillFromCatalog, a live rating takes priority over a percentage.
    totals.melee = totals.melee + common + (not native and (row.meleeHit or row.physicalHit) or 0)
    totals.ranged = totals.ranged + common + (not native and (row.rangedHit or row.physicalHit) or 0)
    totals.spell = totals.spell + common + (not native and row.spellHit or 0)
  end
  for slot = 1, RANGED_SLOT do
    if slot ~= 4 then -- shirt
      local link = GetInventoryItemLink("player", slot)
      if issecretvalue and issecretvalue(link) then return end
      if link then
        local row, effect = catalogItem(link, select(4, itemInfo(link)))
        local stats, loaded = nativeStats(link)
        if not (row or effect or loaded) then return end
        if issecretvalue and issecretvalue(stats[HIT]) then return end
        add(row or {}, stats[HIT])
        local set = effect and effect.set
        if set then sets[set] = (sets[set] or 0) + 1 end
      elseif GetInventoryItemID then
        -- A missing link can mean an occupied slot is still loading.
        local ok, id = pcall(GetInventoryItemID, "player", slot)
        if not ok or (issecretvalue and issecretvalue(id)) or (id and id ~= 0) then return end
      end
    end
  end
  for set, pieces in pairs(sets) do
    for needed, bonus in pairs(QuestRelay.ForeverSetBonuses[set]) do
      if pieces >= needed then add(bonus) end
    end
  end
  return totals
end

-- A snapshot lasts for one tooltip or reward list. The next comparison
-- always sees the current gear, buffs and talents.
local function currentHit(kind, sheet)
  sheet = sheet or {}
  local reading = sheet[kind]
  if reading then return reading.total, reading.cost, reading.estimated end
  local index = kind == "spell" and (CR_HIT_SPELL or 8)
    or kind == "ranged" and (CR_HIT_RANGED or 7) or (CR_HIT_MELEE or 6)
  local bonus, cost = ratingBonus(index)
  local estimated = false
  if not bonus and isForever() then
    if sheet.equippedHit == nil then sheet.equippedHit = equippedHit() or false end
    if not sheet.equippedHit then
      sheet.hitUnavailable = true
      return
    end
    bonus, estimated = sheet.equippedHit[kind], true
  end
  if not bonus then return end
  local modifier
  if kind == "spell" then modifier = liveNumbers(GetSpellHitModifier)
  else modifier = liveNumbers(GetHitModifier) end
  local total = bonus + (modifier or 0)
  sheet[kind] = {total=total, cost=cost, estimated=estimated}
  return total, cost, estimated
end

local function currentExpertise(slot, sheet)
  local values = sheet and sheet.expertise
  if not values then
    local bonus, cost = ratingBonus(CR_EXPERTISE or 24)
    local main, off = liveNumbers(GetExpertisePercent)
    values = {main=main or bonus, off=off, cost=cost}
    if sheet then sheet.expertise = values end
  end
  return (slot == OFF_HAND and values.off) or values.main, values.cost
end

-- ItemScore returns a fresh stat table. Fold the displaced off hand and
-- changed set bonuses into it without scanning any item a second time.
local function addRatings(stats, extra)
  if not extra or not (extra[HIT] or extra[RANGED_HIT] or extra[EXPERTISE]) then return stats end
  stats = stats or {}
  if extra[HIT] then stats[HIT] = (stats[HIT] or 0) + extra[HIT] end
  if extra.fixedHit then stats.fixedHit = (stats.fixedHit or 0) + extra.fixedHit end
  if extra[RANGED_HIT] then stats[RANGED_HIT] = (stats[RANGED_HIT] or 0) + extra[RANGED_HIT] end
  if extra[EXPERTISE] then stats[EXPERTISE] = (stats[EXPERTISE] or 0) + extra[EXPERTISE] end
  return stats
end

-- Each side gets the same room up to the cap once we remove the worn
-- item's rating. Above the soft cap, only a second channel can still benefit.
local function unused(points, room, extra, fraction)
  local excess = math.max(0, points - room)
  return excess - math.min(excess, extra) * fraction
end

-- Raw scores use level-60 equivalents. Only convert the fixed percentages
-- back to the character's rating scale. Native rating stays unchanged.
local function hitPoints(stats, cost)
  return (stats[HIT] or 0) + (stats.fixedHit or 0) * (cost - 10)
end

local function hitLoss(stats, room, dual, raw, below, above, cost)
  local points = hitPoints(stats, cost)
  local timed = (stats.timedHit or 0) * cost / 10
  local partial = above / below
  local loss = unused(points, room, dual, partial) - unused(0, room, dual, partial)
  if stats.timedHit then
    local uptime = stats.hitUptime or 1
    loss = loss + uptime * (unused(points + timed / uptime, room, dual, partial)
      - unused(points, room, dual, partial))
  end
  -- Subtract the useful portion from the raw preset score.
  return ((stats[HIT] or 0) + (stats.timedHit or 0)) * raw - (points + timed - loss) * below
end

-- Changing a different slot can waste part of a retained trinket's hit buff.
local function retainedHitDelta(weights, slot, old, new, sheet, spec)
  if not weights[HIT] or (old[HIT] == new[HIT] and old.fixedHit == new.fixedHit) or not isForever()
    or (QuestRelayDB and QuestRelayDB.settings and QuestRelayDB.settings.gearEstimateEffects == false) then return 0 end
  local weight = weights.__spellHit or (attackChannel(spec) == "spell" and weights[HIT])
  if not weight then return 0 end
  for index = 13, 14 do
    local average = index ~= slot and effectField(GetInventoryItemLink("player", index), "average")
    if average and average.spellHit and average.hitUptime then
      local total, cost = currentHit("spell", sheet)
      if not total then return 0 end
      local room = (hitCap("spell") - total) * cost
      local limit = cost * average.spellHit / average.hitUptime
      local oldUsed = math.max(0, math.min(limit, room))
      local newUsed = math.max(0, math.min(limit, room + hitPoints(old, cost) - hitPoints(new, cost)))
      return (newUsed - oldUsed) * average.hitUptime * weight
    end
  end
  return 0
end

local emptyStats = {}
local function capLosses(weights, spec, slot, equipLoc, old, new, sheet)
  old, new = old or emptyStats, new or emptyStats
  local hit = weights[HIT] and (old[HIT] or new[HIT] or old.timedHit or new.timedHit
    or slot == OFF_HAND or equipLoc == "INVTYPE_2HWEAPON")
  local ranged = weights[RANGED_HIT] and (old[RANGED_HIT] or new[RANGED_HIT])
  local expertise = weights[EXPERTISE] and (old[EXPERTISE] or new[EXPERTISE])
  if not (hit or ranged or expertise or old.timedSpell or new.timedSpell) or not isForever() then return 0, 0 end
  local before, after, estimated = 0, 0, false
  if hit then
    local kind = attackChannel(spec)
    local total, cost, approx = currentHit(kind, sheet)
    estimated = approx
    if total then
      local room = (hitCap(kind) - total) * cost + hitPoints(old, cost)
      local dual, nextDual = 0, 0
      if kind == "melee" then
        -- Dual-wield auto attacks can use another 19% hit.
        local off = GetInventoryItemLink("player", OFF_HAND)
        local kindOff = equipLocation(off)
        if off and not SLOTS[kindOff] then return nil end
        if MELEE_WEAPON_SLOTS[kindOff] then dual = 19 * cost end
        nextDual = dual
        if equipLoc == "INVTYPE_2HWEAPON" then nextDual = 0
        elseif slot == OFF_HAND then nextDual = MELEE_WEAPON_SLOTS[equipLoc] and 19 * cost or 0 end
      end
      local raw = weights[HIT] - (weights.__spellHit or 0)
      local below, above = weights.__specialHit or raw, weights.__dualHit or raw / 3
      before = hitLoss(old, room, dual, raw, below, above, cost)
      after = hitLoss(new, room, nextDual, raw, below, above, cost)
      -- A change in weapon setup also changes the value of hit on unchanged
      -- equipment. Both sides must start from the same non-dual baseline.
      if dual ~= nextDual and room < 0 then
        before = before - math.min(-room, dual) * above
        after = after - math.min(-room, nextDual) * above
      end
    else return nil end
  end
  -- Paladins have a separate weight for ranged-only percentages. Shared
  -- rating also fills the ranged cap and has already been scored above.
  if ranged then
    local total, cost, approx = currentHit("ranged", sheet)
    estimated = estimated or approx
    if total then
      local room = hitCap("ranged") - total + (old[RANGED_HIT] or 0) + hitPoints(old, cost) / cost
      local function excess(stats)
        local space = math.max(0, room - hitPoints(stats, cost) / cost)
        return math.max(0, (stats[RANGED_HIT] or 0) - space) * weights[RANGED_HIT]
      end
      before, after = before + excess(old), after + excess(new)
    else return nil end
  end
  if weights.__spellHit and (old[HIT] or new[HIT] or old.timedSpell or new.timedSpell) then
    local total, cost, approx = currentHit("spell", sheet)
    estimated = estimated or approx
    if total then
      local room = math.max(0, (hitCap("spell") - total) * cost + hitPoints(old, cost))
      local function excess(stats)
        local points = hitPoints(stats, cost)
        local space = math.max(0, room - points)
        local timed = math.min((stats.timedSpell or 0) * cost / 10, space * (stats.spellUptime or 1))
        local raw = (stats[HIT] or 0) + (stats.timedSpell or 0)
        return (raw - math.min(points, room) - timed) * weights.__spellHit
      end
      before, after = before + excess(old), after + excess(new)
    else return nil end
  end
  if expertise then
    local total, cost = currentExpertise(slot, sheet)
    if total then
      local room = (BOSS_DODGE - total) * cost + (old[EXPERTISE] or 0)
      -- Bosses can still parry a tank after dodge reaches zero at 6.5%.
      local parry = spec == "protection" and (BOSS_PARRY - BOSS_DODGE) * cost or 0
      local base = unused(0, room, parry, 0.5)
      before = before + (unused(old[EXPERTISE] or 0, room, parry, 0.5) - base) * weights[EXPERTISE]
      after = after + (unused(new[EXPERTISE] or 0, room, parry, 0.5) - base) * weights[EXPERTISE]
    end
  end
  return before, after, estimated
end

-- A tooltip can compare a particular slot. Rewards use the best legal swap.
-- The fourth result distinguishes missing information from an illegal swap.
function QuestRelay:ItemUpgrade(link, specKey, slot, sheet)
  local equipLoc = equipLocation(link)
  if not equipLoc then return nil, nil, nil, true end
  local slots = comparisonSlots(equipLoc)
  if not slots then return nil end
  if slots[1] == MAIN_HAND or slots[1] == OFF_HAND then
    for _, hand in ipairs(BOTH_HANDS) do
      local held = GetInventoryItemLink("player", hand)
      if held and not SLOTS[equipLocation(held)] then return nil, nil, nil, true end
    end
  end
  if not slot and #slots > 1 then
    local best, share, estimated, bestSlot, score
    sheet = sheet or {}
    for _, candidate in ipairs(slots) do
      local gain, ratio, approx, pending, _, effective = self:ItemUpgrade(link, specKey, candidate, sheet)
      if pending then return nil, nil, nil, true end
      if gain and (not best or gain > best) then
        best, share, estimated, bestSlot, score = gain, ratio, approx, candidate, effective
      end
    end
    return best, share, estimated, nil, INVENTORY_SLOT_LABEL[bestSlot], score
  end
  slot = slot or slots[1]
  if slot ~= slots[1] and slot ~= slots[2] then return nil end
  if slot == OFF_HAND and equipLocation(GetInventoryItemLink("player", MAIN_HAND)) == "INVTYPE_2HWEAPON" then
    return nil
  end
  if #slots > 1 and conflictsWithOtherSlot(link, slot) then return nil end
  specKey = specKey or self:ActiveSpec()
  local newScore, estimated, newStats = self:ItemScore(link, specKey, slot)
  if not newScore then return nil, nil, nil, true end
  local current, worn, wornSlot, wornEstimate, oldStats = equippedBaseline(self, slots, specKey, slot)
  if not current then return nil, nil, nil, true end
  estimated = estimated or wornEstimate
  local off = displacedOffHand(equipLoc)
  if off then
    local offScore, offEstimate, offStats = self:ItemScore(off, specKey, nil, OFF_HAND)
    if not offScore then return nil, nil, nil, true end
    current, estimated = current + offScore, estimated or offEstimate
    oldStats = addRatings(oldStats, offStats)
  end
  local gained, lost = changedSets(link, wornSlot, worn, off, specKey)
  local weights = self:WeightsFor(specKey)
  if wornSlot == MAIN_HAND and attackChannel(specKey) == "melee" then
    local delta = retainedSwingDelta(weights, oldStats, newStats, off)
    if delta ~= 0 then newScore, estimated = newScore + delta, true end
  end
  if gained then
    newScore = newScore + statScore(gained, weights, 0)
    current = current + statScore(lost, weights, 0)
    oldStats, newStats = addRatings(oldStats, lost), addRatings(newStats, gained)
  end
  sheet = sheet or {}
  local oldLoss, newLoss, estimatedHit = capLosses(weights, specKey, wornSlot, equipLoc, oldStats, newStats, sheet)
  if not oldLoss then return nil, nil, nil, true end
  estimated = estimated or estimatedHit
  -- The tooltip can reuse the full swap and the same live readings as the
  -- score. Only permanent Hit changes affect the projected character sheet.
  if sheet and sheet.previewSpec == specKey then
    sheet.oldStats, sheet.newStats = oldStats or emptyStats, newStats
  end
  local retained = retainedHitDelta(weights, wornSlot, oldStats or emptyStats, newStats, sheet, specKey)
  if retained ~= 0 then newScore, estimated = newScore + retained, true end
  current, newScore = current - oldLoss, newScore - newLoss
  -- Removing fully capped Hit can leave a tiny positive rounding residue.
  -- Treat it as zero so the tooltip shows points instead of dividing by it.
  if math.abs(current) < 0.000001 then current = 0 end
  local gain = newScore - current
  if math.abs(gain) < 0.000001 then gain = 0 end
  return gain, current > 0 and gain / current or nil, estimated and link ~= worn, nil,
    SLOT_LABEL[equipLoc] or INVENTORY_SLOT_LABEL[slot], newScore
end

local function comparisonStat(link, stats, key)
  if key == DPS and (stats[DPS] or 0) <= 0 and WEAPON_SLOTS[equipLocation(link)] then
    return nil
  end
  return stats[key] or 0
end

function QuestRelay:ItemDeltas(link, slot)
  local equipLoc = equipLocation(link)
  local slots = SLOTS[equipLoc]
  if not slots then return nil end
  local _, worn, wornSlot = equippedBaseline(self, slots, self:ActiveSpec(), slot)
  local newStats = itemStats(link, slot, true)
  local oldStats = itemStats(worn, wornSlot, true)
  local off = displacedOffHand(equipLoc)
  local offStats = itemStats(off, OFF_HAND, true)
  local gained, lost = changedSets(link, wornSlot, worn, off, self:ActiveSpec())
  local parts = {}
  for _, key in ipairs(DELTA_ORDER) do
    local before, after = comparisonStat(worn, oldStats, key), comparisonStat(link, newStats, key)
    local other = comparisonStat(off, offStats, key)
    local delta = before and after and other and
      (after - before - other + (gained and gained[key] or 0) - (lost and lost[key] or 0))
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
  local sheet = {}
  for index = 1, choices do
    local usable = not self.UsableRewardChoice or self.UsableRewardChoice(index)
    if usable then
      local gain, _, _, pending = self:ItemUpgrade(GetQuestItemLink("choice", index), specKey, nil, sheet)
      if pending then return nil, true end
      if gain and gain > 0 and (not bestGain or gain > bestGain) then
        best, bestGain = index, gain
      end
    end
  end
  return best
end

-- A nonpositive equipped score has no useful percentage baseline. The
-- signed point gain still includes caps, effects and any displaced gear.
function QuestRelay:GearChangeText(gain, share, estimated)
  if gain == 0 then return share and "0%" or "0 pts" end
  local prefix = (estimated and "~" or "") .. (gain > 0 and "+" or "-")
  if share then
    local percent = math.floor(math.abs(share) * 100 + 0.5)
    return prefix .. (percent == 0 and "<1" or percent) .. "%"
  end
  local points = math.abs(gain)
  return prefix .. (points < 0.01 and "<0.01" or string.format("%.2f", points)) .. " pts"
end

local function coloredChange(gain, share, estimated)
  local color = gain > 0 and "|cff40ff40" or gain < 0 and "|cffff6060" or "|cffffd100"
  return color .. QuestRelay:GearChangeText(gain, share, estimated) .. "|r"
end

-- Mark each quest reward for the selected spec.
function QuestRelay:RewardMark(button, link, specKey, sheet)
  if not button then return end
  if not button.questRelayMark then
    local mark = button:CreateFontString(nil, "OVERLAY")
    if mark.SetFont then pcall(mark.SetFont, mark, "Fonts\\FRIZQT__.TTF", 10, "OUTLINE") end
    mark:SetPoint("TOPRIGHT", button, "TOPRIGHT", 3, 3)
    mark:SetJustifyH("RIGHT")
    button.questRelayMark = mark
  end
  local gain, share, estimated = self:ItemUpgrade(link, specKey or self:ActiveSpec(), nil, sheet)
  if not gain then
    button.questRelayMark:SetText("")
    return
  end
  button.questRelayMark:SetText(gain == 0 and "|cffffd100=|r" or coloredChange(gain, share, estimated))
end

function QuestRelay:RefreshRewardMarks()
  local choices = GetNumQuestChoices and GetNumQuestChoices() or 0
  local specKey = self:ActiveSpec()
  local sheet = {}
  for index = 1, 6 do
    local button = _G["QuestInfoRewardsFrameQuestInfoItem" .. index]
    if button then
      if index <= choices and (not self.UsableRewardChoice or self.UsableRewardChoice(index)) then
        self:RewardMark(button, GetQuestItemLink and GetQuestItemLink("choice", index), specKey, sheet)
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

function QuestRelay:HitCapWarning(sheet)
  local spec = self:ActiveSpec()
  local weights = self:WeightsFor(spec)
  if not weights or (weights[HIT] or 0) <= 0 then return end
  local kind = attackChannel(spec)
  local cap = isForever() and hitCap(kind) or 5
  local total, _, estimated = currentHit(kind, sheet)
  if total and total < cap then
    return string.format("Below %s hit cap (%s%.1f%% / %.1f%%)", kind, estimated and "~" or "", total, cap)
  end
end

local function tooltipSlots(equipLoc, offHandFirst)
  if equipLoc == "INVTYPE_WEAPON" then
    if comparisonSlots(equipLoc) == BOTH_HANDS then
      return offHandFirst == false and BOTH_HANDS or OFF_HAND_FIRST
    end
    return SLOTS.INVTYPE_WEAPONMAINHAND
  elseif equipLoc == "INVTYPE_WEAPONMAINHAND" or equipLoc == "INVTYPE_WEAPONOFFHAND"
      or equipLoc == "INVTYPE_FINGER" or equipLoc == "INVTYPE_TRINKET" then
    return SLOTS[equipLoc]
  end
end

local function tooltipScores(link, specs, slot, sheet)
  local parts = {}
  sheet.oldStats, sheet.newStats = nil, nil
  for _, spec in ipairs(specs) do
    local gain, share, estimated = QuestRelay:ItemUpgrade(link, spec.key, slot, sheet)
    if gain then
      local text = gain == 0 and not slot and "|cffffd100=|r" or coloredChange(gain, share, estimated)
      parts[#parts + 1] = "|cffe3bc64" .. spec.label .. "|r " .. text
    end
  end
  if #parts > 0 then return table.concat(parts, "  ") end
end

local hitLabels = {melee="Melee specials", ranged="Ranged", spell="Spells"}
local function addHitPreview(tooltip, sheet)
  local old, new = sheet.oldStats, sheet.newStats
  if not new or (old[HIT] == new[HIT] and old.fixedHit == new.fixedHit and old[RANGED_HIT] == new[RANGED_HIT]) then return false end
  local weights = QuestRelay:WeightsFor(sheet.previewSpec)
  local shown = false
  local function show(kind, extra)
    local reading = sheet[kind]
    if not reading then return end
    local change = (hitPoints(new, reading.cost) - hitPoints(old, reading.cost)) / reading.cost + (extra or 0)
    if math.abs(change) < 0.000001 then return end
    local cap, projected = hitCap(kind), reading.total + change
    local line = string.format("    %s %.1f%% -> %.1f%% (%d%% hit cap)", hitLabels[kind], reading.total, projected, cap)
    if projected < cap - 0.000001 then tooltip:AddLine(line, 1, 0.82, 0)
    else tooltip:AddLine(line, 0.8, 0.8, 0.8) end
    shown = true
  end
  if weights[HIT] then show(attackChannel(sheet.previewSpec)) end
  if weights.__spellHit then show("spell") end
  if weights[RANGED_HIT] and old[RANGED_HIT] ~= new[RANGED_HIT] then
    show("ranged", (new[RANGED_HIT] or 0) - (old[RANGED_HIT] or 0))
  end
  return shown
end

local function omittedTrinketDamage(average, specs)
  if not average or not average.dps or average.attacks then return false end
  for _, spec in ipairs(specs) do
    local preset = spec.weights.__preset
    if preset and not preset.effectDps then return true end
  end
  return false
end

local function addUpgradeLine(tooltip, data)
  if QuestRelay.scanning or not tooltip or not tooltip.GetItem then return end
  local settings = QuestRelayDB and QuestRelayDB.settings or {}
  if settings.gearTooltips == false then return end
  local _, link = tooltip:GetItem()
  if not link then return end
  -- Only cache visible lines when the client and the offline data left a gap.
  local _, _, _, equipLoc, effect = itemStats(link, nil, true, true, tooltip, data)
  if not equipLoc then return end
  if tooltip.IsEquippedItem then
    if tooltip:IsEquippedItem() then return end
  elseif QuestRelay:IsEquipped(link) then
    return
  end
  local specs = QuestRelay:ClassSpecs()
  local slots = tooltipSlots(equipLoc, settings.gearOffHandFirst)
  local sheet = {}
  if settings.gearHitCap and isForever() then sheet.previewSpec = QuestRelay:ActiveSpec() end
  local unscored = (effect and effect.unscored) or effectField(displacedOffHand(equipLoc), "unscored")
  if equipLoc == "INVTYPE_TRINKET" and effect then
    unscored = unscored or omittedTrinketDamage(effect.average, specs)
  end
  local added, previewed = false, false
  for index = 1, slots and #slots or 1 do
    local slot = slots and slots[index]
    local scores = tooltipScores(link, specs, slot, sheet)
    if scores then
      if not added then tooltip:AddLine("Quest Relay · Item score change") end
      local label = INVENTORY_SLOT_LABEL[slot] or SLOT_LABEL[equipLoc] or _G[equipLoc] or "Gear score"
      local worn = GetInventoryItemLink("player", slot or SLOTS[equipLoc][1])
      unscored = unscored or effectField(worn, "unscored")
      if equipLoc == "INVTYPE_TRINKET" then
        unscored = unscored or omittedTrinketDamage(effectField(worn, "average"), specs)
      end
      if slots and #slots == 2 and not worn then scores = "Empty slot" end
      tooltip:AddDoubleLine(label, scores, 1, 1, 1, 1, 1, 1)
      added = true
      if sheet.previewSpec and addHitPreview(tooltip, sheet) then previewed = true end
      if settings.gearAttributes then
        local deltas = QuestRelay:ItemDeltas(link, slot)
        if deltas then
          local prefix = slot and "" or (QuestRelay:ActiveSpecLabel() .. ":  ")
          tooltip:AddLine("    " .. prefix .. deltas, 0.8, 0.8, 0.8, true)
        end
      end
    end
  end
  if added and unscored then tooltip:AddLine("Some special effects are not scored.", 1, 0.82, 0) end
  local warning = added and settings.gearHitCap and not previewed and QuestRelay:HitCapWarning(sheet)
  if warning then tooltip:AddLine(warning, 1, 0.82, 0) end
  if sheet.hitUnavailable then tooltip:AddLine("Quest Relay · Hit unavailable", 1, 0.82, 0)
  elseif sheet.equippedHit then tooltip:AddLine("Hit estimated from equipment.", 1, 0.82, 0) end
end

if TooltipDataProcessor and Enum and Enum.TooltipDataType then
  TooltipDataProcessor.AddTooltipPostCall(Enum.TooltipDataType.Item, addUpgradeLine)
elseif GameTooltip and GameTooltip.HookScript then
  GameTooltip:HookScript("OnTooltipSetItem", addUpgradeLine)
end
