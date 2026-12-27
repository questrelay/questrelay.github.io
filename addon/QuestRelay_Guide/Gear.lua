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
-- Paired WoWSims runs for one-handed Warrior weapons (NOTICE.md). The
-- standard Arms preset uses a two-hander and Protection uses a shield.
-- Physical damage is a shared stat, separate from either weapon's DPS.
local WARRIOR_WEAPONS = {
  arms = { physical=4.69, dualPhysical=7.28, twoHandBonus=481.03,
    [MAIN_HAND]={dps=5.23, average=3.61, speed=126.10}, [OFF_HAND]={dps=2.45, average=0, speed=-22.91} },
  fury = { physical=7.50, dualPhysical=7.50, dualBonus=324.52,
    [MAIN_HAND]={dps=5.17, average=1.95, speed=47.88}, [OFF_HAND]={dps=2.98, average=0.41, speed=-20.03} },
  protection = { physical=1.34, dualPhysical=1.41,
    [MAIN_HAND]={dps=1.07, average=0.19, speed=-9.24}, [OFF_HAND]={dps=0.375, average=0, speed=6.05} },
}
-- The Arms preset takes 5/5 Weaponmaster. Use the numeric subclasses
-- returned by GetItemInfo so this works in every client language.
local weaponTypes = Enum and Enum.ItemWeaponSubclass or {Axe1H=0, Mace1H=4, Sword1H=7}
local WEAPONMASTER = {
  [MAIN_HAND] = { [weaponTypes.Axe1H]=127.38, [weaponTypes.Sword1H]=159.79, [weaponTypes.Mace1H]=63.01 },
  [OFF_HAND] = { [weaponTypes.Axe1H]=16.96, [weaponTypes.Sword1H]=63.49, [weaponTypes.Mace1H]=63.01 },
}
-- Share of the dual-wield auto-attack weight lost when just the off hand
-- caps. Estimated with Furious Precision in WoWSims (see NOTICE.md).
local OFF_HAND_AUTO_SHARE = 0.45
local DUAL_MISS_PENALTY = 19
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

local weaponWeights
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
    elseif key == PREVENTED then
      if weights.__preset then add("Damage prevented / 5s", weights[key]) end
    elseif key == DPS and not weights.__preset then
      add("Melee DPS", weaponWeights(weights, "INVTYPE_WEAPON", classFile()))
      add("Ranged DPS", weaponWeights(weights, "INVTYPE_RANGED", classFile()))
    else
      add(STAT_LABELS[key], weights[key])
    end
  end
  local preset = weights.__preset
  if preset then
    add("Main hand DPS", preset.mainHandDps)
    add("Off hand DPS", weights.__offHandDps)
    local dual = weights.__warriorWeapons
    if dual then
      add("Dual wield damage", dual.dualPhysical)
      for _, slot in ipairs(BOTH_HANDS) do
        local label = slot == MAIN_HAND and "Dual main " or "Dual off "
        add(label .. "DPS", dual[slot].dps)
        add(label .. "avg hit", dual[slot].average)
        add(label .. "speed", dual[slot].speed)
      end
    end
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

local function liveNumbers(read, ...)
  if not read then return end
  local ok, a, b = pcall(read, ...)
  if not ok then return end
  -- Either hand's Expertise can be readable independently of the other.
  if issecretvalue and issecretvalue(a) then a = nil end
  if issecretvalue and issecretvalue(b) then b = nil end
  return type(a) == "number" and a or nil, type(b) == "number" and b or nil
end

-- A readable, positive slot ID rules out both a missing link and a stale
-- link for another item. A hidden ID alone doesn't invalidate a good link.
local function inventoryLink(slot)
  local readable, link = pcall(GetInventoryItemLink, "player", slot)
  if not readable or (issecretvalue and issecretvalue(link)) then return nil, true end
  if GetInventoryItemID then
    local ok, id = pcall(GetInventoryItemID, "player", slot)
    if not ok or (issecretvalue and issecretvalue(id)) then
      if not link then return nil, true end
    elseif id and id ~= 0 and id ~= itemID(link) then
      return nil, true
    end
  end
  -- During an equipment refresh the icon can arrive before both the
  -- hyperlink and item ID. Do not score that slot as empty.
  if not link and GetInventoryItemTexture then
    local ok, texture = pcall(GetInventoryItemTexture, "player", slot)
    if not ok or (issecretvalue and issecretvalue(texture)) or (texture and texture ~= 0 and texture ~= "") then
      return nil, true
    end
  end
  return link
end

local function rememberTooltipStats(link, dps, speed, defense, readable)
  local cached = tooltipCache[link]
  if dps or speed or defense then
    cached = cached or {}
    cached.dps = dps or cached.dps
    cached.speed = speed or cached.speed
    cached.defense = defense or cached.defense
    tooltipCache[link] = cached
  end
  return cached and cached.dps, cached and cached.speed, cached and cached.defense, readable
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
  local body, restricted
  for index = 1, count or 0 do
    local text, other
    if lines then
      local line = lines[index]
      if issecretvalue and issecretvalue(line) then restricted = true
      elseif line then text, other = line.leftText, line.rightText end
    elseif name then
      local left, right = _G[name .. "TextLeft" .. index], _G[name .. "TextRight" .. index]
      if left then text = left:GetText() end
      if right then other = right:GetText() end
    end
    if not (issecretvalue and issecretvalue(other)) and type(other) == "string" then
      speed = speed or tonumber(other:match("Speed%s+([%d%.]+)"))
    end
    if issecretvalue and issecretvalue(text) then
      restricted = true
    elseif type(text) == "string" then
      -- The comparison footer on the worn item describes the replacement.
      -- Its "+4 Defense" must never become a stat on the worn item.
      if text:find("If you replace this item", 1, true) then break end
      if text == "Loading..." or text == RETRIEVING_ITEM_INFO then
        restricted = true
      elseif index > 1 and text ~= "" then
        body = true
      end
      defense = defense or defenseFromLine(text)
      dps = dps or text:match("%(([%d%.]+) damage per second%)")
      speed = speed or tonumber(text:match("Speed ([%d%.]+)"))
      if not low then
        local minDamage, maxDamage = text:match("(%d+)%s*%-%s*(%d+)%s*Damage")
        if minDamage and maxDamage then
          low, high = tonumber(minDamage), tonumber(maxDamage)
        end
      end
    end
  end
  -- Use the exact damage range if it explains the displayed precision.
  -- Keep a distinct DPS total (for example one including an enchant).
  local displayed = dps
  dps = tonumber(displayed)
  if low and high then
    if speed and speed > 0 then
      local exact = (low + high) / (2 * speed)
      local digits = displayed and displayed:match("%.(%d+)$")
      if not dps or math.abs(dps - exact) <= 0.5 / 10^(digits and #digits or 0) + 1e-9 then dps = exact end
    elseif dps and dps > 0 then
      speed = (low + high) / (2 * dps)
    end
  end
  return dps, speed, defense, not restricted and body
end

-- Compare stat-bearing fields only. The same item can appear with empty
-- fields instead of zeros, a different display level or a localized name.
local function tooltipVariant(link)
  local fields = link:match("item:([^|]+)")
  if not fields then return end
  local parts, index, last = {}, 0, 13
  for field in (fields .. ":"):gmatch("([^:]*):") do
    index = index + 1
    local value = tonumber(field) or 0
    if index == 13 then last = index + value end
    if (index <= 7 or index >= 13) and value ~= 0 then
      parts[#parts + 1] = index .. "=" .. value
    end
    if index >= last then break end
  end
  return table.concat(parts, ":")
end

local function sameGearLink(link, held)
  return held == link or (type(held) == "string" and type(link) == "string" and itemID(link)
    and itemID(held) == itemID(link) and tooltipVariant(held) == tooltipVariant(link))
end

local function wrongTooltip(link, data)
  if issecretvalue and issecretvalue(data) then return true end
  if type(data) ~= "table" then return false end
  if issecretvalue and (issecretvalue(data.id) or issecretvalue(data.lines) or issecretvalue(data.hyperlink)) then return true end
  local id = itemID(link)
  if id and data.id and id ~= data.id then return true end
  if id and type(link) == "string" and type(data.hyperlink) == "string" and link ~= data.hyperlink and itemID(data.hyperlink) then
    return tooltipVariant(link) ~= tooltipVariant(data.hyperlink)
  end
  return false
end

local function tooltipLines(link, data)
  if wrongTooltip(link, data) or type(data) ~= "table" or not data.lines or #data.lines == 0 then return end
  return data.lines
end

local function nativeLines(link, reader, ...)
  if not reader then return end
  local ok, data = pcall(reader, ...)
  if ok then return tooltipLines(link, data) end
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

local function scanItem(link, slot, needSpeed, needDps, needDefense)
  -- Prefer the native lines. The replacement and the worn item can share a
  -- slot, so only use the inventory tooltip for the actual equipped link.
  if C_TooltipInfo then
    local lines, dps, speed, defense, readable
    if slot and GetInventoryItemLink and inventoryLink(slot) == link then
      lines = nativeLines(link, C_TooltipInfo.GetInventoryItem, "player", slot)
      if lines then
        dps, speed, defense, readable = readTooltipStats(nil, #lines, lines)
        if (not needDefense or defense) and (not needSpeed or speed) and (not needDps or dps) then
          return dps, speed, defense, readable
        end
      end
    end
    local hyper = nativeLines(link, C_TooltipInfo.GetHyperlink, link)
    if hyper then
      local damage, swing, bonus, body = readTooltipStats(nil, #hyper, hyper)
      return dps or damage, speed or swing, defense or bonus, readable ~= false and body ~= false and (readable or body)
    end
    if lines then return dps, speed, defense, readable end
  end
  if not CreateFrame or not UIParent or QuestRelay.scanning then return nil end
  if not scanner then
    local ok, frame = pcall(CreateFrame, "GameTooltip", "QuestRelayItemScanner", UIParent, "GameTooltipTemplate")
    if not ok or not frame then return nil end
    scanner = frame
  end
  QuestRelay.scanning = true
  local ok, dps, speed, defense, readable = pcall(readHiddenTooltip, link)
  if scanner.Hide then pcall(scanner.Hide, scanner) end
  QuestRelay.scanning = false
  if not ok then return nil end
  return dps, speed, defense, readable
end

-- Multiple specs and both ring/trinket rows can all request the same item.
-- Retry missing data next frame, without running the hidden scanner per row.
local scannedAt, scanned = nil, {}
local function getTooltipStats(link, slot, needSpeed, needDps, needDefense, tooltip, data)
  -- On a hover, use the lines already supplied by the game. A reward or a
  -- comparison with worn gear might have no visible tooltip at all.
  if tooltip then
    local lines = tooltipLines(link, data)
    if lines then
      return rememberTooltipStats(link, readTooltipStats(nil, #lines, lines))
    end
    local name = tooltip.GetName and tooltip:GetName()
    if name and tooltip.NumLines then
      return rememberTooltipStats(link, readTooltipStats(name, tooltip:NumLines()))
    end
    return
  end
  local cached = tooltipCache[link]
  if cached and (not needSpeed or (cached.speed or 0) > 0) and (not needDps or (cached.dps or 0) > 0)
      and (not needDefense or cached.defense) then
    return cached.dps, cached.speed, cached.defense
  end
  if GetTime then
    local now = GetTime()
    if scannedAt ~= now then scannedAt, scanned = now, {} end
    if scanned[link] ~= nil then
      return cached and cached.dps, cached and cached.speed, cached and cached.defense, scanned[link]
    end
    scanned[link] = false
  end
  local dps, speed, defense, readable = scanItem(link, slot, needSpeed, needDps, needDefense)
  if GetTime and readable then scanned[link] = true end
  return rememberTooltipStats(link, dps, speed, defense, readable)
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

local resistanceAliases = {}
for i, school in ipairs({"ARCANE","FIRE","FROST","NATURE","SHADOW"}) do
  resistanceAliases[resistKeys[i]] = "ITEM_MOD_" .. school .. "_RESISTANCE_SHORT"
end

-- Restricted values still identify the missing stat. Track it under the
-- same key the other reader and the catalog use to fill the gap.
local aliasKeys = {ITEM_MOD_FERAL_ATTACK_POWER_SHORT=FERAL_AP}
if QuestRelay.ForeverGear then aliasKeys.ITEM_MOD_MELEE_ATTACK_POWER_SHORT = FERAL_AP end
for _, key in ipairs(defenseKeys) do aliasKeys[key] = DEF end
for key, alias in pairs(damageAliases) do aliasKeys[alias] = key end
for key, alias in pairs(resistanceAliases) do aliasKeys[alias] = key end

-- Normalize each reader independently. A legacy alias must never replace
-- a modern value for the same stat, even when the two APIs use different keys.
local function clientStats(reader, link, hidden)
  if not reader then return nil, hidden end
  local ok, raw = pcall(reader, link)
  if not ok or (issecretvalue and issecretvalue(raw)) or type(raw) ~= "table" then return nil, hidden end
  local stats = {}
  local hiddenPower, hiddenSplit
  for key, value in pairs(raw) do
    if issecretvalue and issecretvalue(value) then
      hidden = hidden or {}
      if key == POWER then hiddenPower = true end
      if key == SP or key == HEAL then hiddenSplit = true end
      if key == "ITEM_MOD_SPELL_RESISTANCE_ALL_SCHOOLS_SHORT" then
        for _, school in ipairs(resistKeys) do hidden[school] = true end
      else
        hidden[aliasKeys[key] or key] = true
      end
    -- Empty fields from a partial reader must not mask a real bonus.
    -- The table itself, even when empty, still confirms a completed read.
    elseif type(value) == "number" and value ~= 0 then
      stats[key] = value
    end
  end
  -- Both forms in one read mean separate bonuses. Preserve that distinction
  -- before merging the two readers and filling missing catalog stats.
  if (hiddenPower and (hiddenSplit or stats[SP] or stats[HEAL])) or (hiddenSplit and stats[POWER]) then
    hidden.additiveSpell = true
  end
  stats[DEF] = nativeDefense(stats)
  if stats[DPS] and stats[DPS] <= 0 then stats[DPS] = nil end
  stats[FERAL_AP] = stats[FERAL_AP] or stats.ITEM_MOD_FERAL_ATTACK_POWER_SHORT
  -- Forever reports form-only AP on Mace of Unending Life and Atiesh as melee AP.
  if QuestRelay.ForeverGear then stats[FERAL_AP] = stats[FERAL_AP] or stats.ITEM_MOD_MELEE_ATTACK_POWER_SHORT end
  for key, alias in pairs(damageAliases) do stats[key] = stats[key] or stats[alias] end
  for key, alias in pairs(resistanceAliases) do
    stats[key] = stats[key] or stats[alias] or stats.ITEM_MOD_SPELL_RESISTANCE_ALL_SCHOOLS_SHORT
  end
  return stats, hidden, hiddenPower
end

local function healingOnly(row)
  return row and row.heal and not row.sp and not row.power
end

-- Resolve damage and healing independently. Either API can report only
-- the base item or enchant. A live total from the other API takes priority
-- over filling that gap from the catalog.
local function completeSpellStats(stats, other, row, enchant)
  local damage, healing = row.sp or row.power or 0, row.heal or row.power or 0
  local itemPower, enchantPower = math.min(damage, healing), math.min(enchant.sp, enchant.heal)
  local combinedPower = math.min(damage + enchant.sp, healing + enchant.heal)
  local function reported(reader, key, base, bonus)
    if not reader then return end
    local shared, extra = reader[POWER] or 0, reader[key]
    local value = shared + (extra or 0)
    if value == 0 then return end
    if value == base + bonus then return value end
    -- A partial read can omit the shared power or extra damage/healing
    -- from either source. For example, 180 extra healing plus the full
    -- 100 enchant is still missing Atiesh's 120 shared Spell Power.
    local itemExtra, enchantExtra = base - itemPower, bonus - enchantPower
    local function missing(amount)
      return amount == 0 or amount == bonus or amount == enchantPower or amount == enchantExtra
    end
    if missing(value) or missing(value - base) or missing(value - itemPower) or missing(value - itemExtra)
        or value == combinedPower or value == base + bonus - combinedPower then return end
    return value
  end
  local function total(key, base, bonus)
    return reported(stats, key, base, bonus) or reported(other, key, base, bonus) or (base + bonus)
  end
  damage, healing = total(SP, damage, enchant.sp), total(HEAL, healing, enchant.heal)
  if other then other[POWER], other[SP], other[HEAL] = nil, nil, nil end
  if damage == healing then
    stats[POWER], stats[SP], stats[HEAL] = damage, nil, nil
  else
    stats[POWER], stats[SP], stats[HEAL] = nil, damage, healing
  end
end

-- A reader may return just the shared part or just the extra on the
-- larger channel. Leave that channel to the other reader or catalog.
local function omitPartialSpell(part, row, other)
  if not part then return end
  -- A shared-only read adds nothing to the known split. Keep the
  -- other API's live channel total and fill just the missing channel.
  if other and not other[POWER] and (other[SP] or other[HEAL])
      and not (part[SP] or part[HEAL]) and part[POWER] == math.min(row.sp,row.heal) then
    part[POWER] = nil
  end
  if (part[POWER] or 0) ~= 0 then return end
  if part[POWER] == 0 then part[POWER] = nil end
  local key = row.sp > row.heal and SP or HEAL
  if part[key] == math.min(row.sp,row.heal) or part[key] == math.abs(row.sp-row.heal) then part[key] = nil end
end

local function spellTotals(row, enchant)
  local damage = (row.sp or row.power or 0) + (enchant and enchant.sp or 0)
  local healing = (row.heal or row.power or 0) + (enchant and enchant.heal or 0)
  return damage, healing
end

-- A reader can combine the base, the enchant or both into Spell Power.
-- Each visible remainder must agree with the same shared amount.
local function matchesSpellParts(part, row, enchant)
  local damage, healing = spellTotals(row, enchant)
  local function matches(shared)
    return shared > 0 and (not part[POWER] or part[POWER] == shared)
      and (not part[HEAL] or part[HEAL] == healing-shared)
      and (not part[SP] or part[SP] == damage-shared)
  end
  if matches(math.min(damage, healing)) then return true end
  if not enchant then return false end
  local basePower = math.min(damage-enchant.sp, healing-enchant.heal)
  local enchantPower = math.min(enchant.sp, enchant.heal)
  return matches(basePower) or matches(enchantPower) or matches(basePower + enchantPower)
end

-- An independent full read can confirm both restricted parts of a
-- combined bonus. Check the live totals before filling any gaps.
local function confirmSplitTotals(base, legacy, row, enchant, hidden)
  local damage, healing = spellTotals(row, enchant)
  local full, part = base, legacy
  if not (full[SP] and full[HEAL]) then full, part = legacy, base end
  if full[POWER] or full[SP] ~= damage or full[HEAL] ~= healing then return end
  if not matchesSpellParts(part, row, enchant) then return end
  part[POWER], part[SP], part[HEAL] = nil, nil, nil
  hidden[POWER], hidden[SP], hidden[HEAL] = nil, nil, nil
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

-- Fixed and rolled weapons store DPS to different precisions. Recover
-- the exact integer damage range sum before applying a scope or Striking.
-- Preserve observed values that don't correspond to such a range.
local function weaponDps(row)
  if row.speed and row.speed > 0 then
    local divisor = 2 * row.speed
    local exact = math.floor(row.dps * divisor + 0.5) / divisor
    if math.abs(row.dps - exact) < 0.000051 then return exact end
  end
  return row.dps
end

-- Match the precision actually reported. For instance 18.9 and 18.89
-- can both represent 34 / 1.8, while 18.92 is a distinct live value.
local function roundedDps(live, exact)
  -- A decimal stat may have passed through a 32-bit float. Allow half
  -- a unit of its precision before checking the displayed decimal places.
  local tolerance = math.max(1e-7, math.abs(live) * 6e-8)
  local difference = math.abs(live - exact)
  -- The catalog rounds once to four decimals. A client rounding that
  -- value again can land on the opposite side of a half-way point.
  local precision = 0.00005 + tolerance
  if difference <= precision then return true end
  local scale = 10
  while scale <= 1000 and difference <= 0.5 / scale + precision do
    if math.abs(live - math.floor(live * scale + 0.5) / scale) <= tolerance then return true end
    scale = scale * 10
  end
  return false
end

-- An item link identifies the permanent enchant independently of which
-- fields loaded. Prefer either reader's live total over a component.
local function completeEnchantStats(stats, other, row, enchant)
  for field, bonus in pairs(enchant) do
    if field == "weaponDamage" then
      -- Scopes, Striking and Impact add damage to this weapon only.
      -- A client may already include the bonus in its rounded DPS.
      if row.dps and row.speed and row.speed > 0 then
        stats.baseWeaponDps = weaponDps(row)
        local dps = stats.baseWeaponDps + bonus / row.speed
        local function liveTotal(value)
          if value and value > 0 and not roundedDps(value, stats.baseWeaponDps) and not roundedDps(value, dps) then
            return value
          end
        end
        stats[DPS] = liveTotal(stats[DPS]) or liveTotal(other and other[DPS]) or dps
        local function physicalTotal(value)
          if value and value ~= 0 and value ~= row.physical and value ~= bonus and value ~= (row.physical or 0) + bonus then
            return value
          end
        end
        -- The weapon enchant is already in the DPS. It is not an
        -- extra character-wide damage bonus for both weapons.
        stats[PHYSICAL] = physicalTotal(stats[PHYSICAL]) or physicalTotal(other and other[PHYSICAL]) or row.physical or 0
      end
    elseif field ~= "sp" and field ~= "heal" and field ~= "fixed" then
      local key = catalogKeys[field]
      local base = row[field] or (field == "rap" and row.ap) or 0
      local function total(reader)
        local n = reader and reader[key]
        if n and n ~= 0 and n ~= base and n ~= bonus then
          return n
        end
      end
      stats[key] = total(stats) or total(other) or (base + bonus)
    end
  end
end

local function gearEnchant(link)
  if type(link) ~= "string" or not QuestRelay.ForeverGearEnchants then return end
  local id = link:match("item:%d+:([1-9]%d*)")
  return id and QuestRelay.ForeverGearEnchants[tonumber(id)]
end

local function nativeStats(link, row, intrinsicBlock, randomRoll, roll)
  local enchant = gearEnchant(link)
  local modern = C_Item and C_Item.GetItemStats
  local base, hidden, baseMissingPower = clientStats(modern, link)
  local legacy, legacyMissingPower
  if GetItemStats ~= modern then legacy, hidden, legacyMissingPower = clientStats(GetItemStats, link, hidden) end
  local original = roll and roll.overlap
  local spellRoll
  if original and original.sp and original.heal and not (enchant and enchant.sp) then
    spellRoll = {sp=roll.sp-original.sp, heal=roll.heal-original.heal}
  end
  -- Resolve hidden shared power from both raw reads before an enchant
  -- merges them. Extra healing alone is not the total healing stat.
  if base and legacy and hidden and hidden.additiveSpell and baseMissingPower ~= legacyMissingPower then
    local partial, other = baseMissingPower and base or legacy, baseMissingPower and legacy or base
    if other[POWER] and (spellRoll or (enchant and enchant.sp and (row or roll))) then
      -- One reader may combine base and suffix or enchant into Power,
      -- while the other still reports the bonus separately.
      if matchesSpellParts(partial, spellRoll and original or roll or row, spellRoll or enchant) then
        partial[SP], partial[HEAL], hidden[POWER] = nil, nil, nil
      end
    elseif other[POWER] then
      partial[POWER], hidden[POWER] = other[POWER], nil
    elseif other[SP] and other[HEAL] and not hidden[SP] and not hidden[HEAL]
        and other[SP] - (partial[SP] or 0) == other[HEAL] - (partial[HEAL] or 0) then
      partial[SP], partial[HEAL], hidden[POWER] = nil, nil, nil
    end
  end
  -- Fixed percentages come from the enchant ID even on a random roll.
  -- Only reconcile numeric totals when the base item is known.
  local fixed = enchant and enchant.fixed
  local rangedBonus = (row or randomRoll) and enchant and enchant.rap and math.max(0, enchant.rap - (enchant.ap or 0))
  -- A few rolled items already carry the same stat as their suffix.
  -- A component alone isn't the total. Prefer a complete second read,
  -- then let the exact roll fill any gap before applying the enchant.
  if original and (base or legacy) then
    if spellRoll then
      base = base or {}
      completeSpellStats(base, legacy, original, spellRoll)
    end
    for field, amount in pairs(original) do
      local key = catalogKeys[field]
      if key and key ~= SP and key ~= HEAL and roll[field] and roll[field] > amount then
        local suffix = roll[field] - amount
        local bonus = enchant and enchant[field] or 0
        local function discardPart(reader)
          local n = reader and reader[key]
          if n and (n == amount or n == suffix or n == amount + bonus or n == suffix + bonus) then
            reader[key] = nil
          end
        end
        discardPart(base)
        discardPart(legacy)
      end
    end
  end
  if randomRoll and enchant and base and legacy then
    -- A live total wins even if rounding differs from the catalog.
    for field in pairs(enchant) do
      local key = catalogKeys[field]
      if key and key ~= SP and key ~= HEAL and base[key] and legacy[key] then
        base[key] = math.max(base[key], legacy[key])
      end
    end
  end
  -- For a confirmed suffix, the roll can distinguish the enchant from
  -- a combined total. Still require a usable read of the item itself.
  if roll and (base or legacy) then
    row, randomRoll = roll, false
  end
  if row then
    if row.dps and base and legacy and base[DPS] and legacy[DPS] and not (enchant and enchant.weaponDamage) then
      local exact = weaponDps(row)
      if roundedDps(base[DPS], exact) and not roundedDps(legacy[DPS], exact) then base[DPS] = legacy[DPS] end
    end
    if row.baseArmor then
      -- Either reader can return just the base or the separately
      -- listed penalty, with or without the armor kit already applied.
      local penalty, kit = row.armor - row.baseArmor, (enchant and enchant.armor) or 0
      local function omitPart(reader)
        local n = reader and reader[ARMOR]
        if n == row.baseArmor or n == penalty or n == row.baseArmor + kit or n == penalty + kit then
          reader[ARMOR] = nil
        end
      end
      omitPart(base)
      omitPart(legacy)
    end
    if enchant then
      base = base or {}
      completeEnchantStats(base, legacy, row, enchant)
      if not enchant.sp then enchant = nil end
    end
    if base and legacy and hidden and hidden.additiveSpell and (enchant or (row.sp and row.heal)) then
      confirmSplitTotals(base, legacy, row, enchant, hidden)
    end
    if enchant then
      completeSpellStats(base, legacy, row, enchant)
    elseif row.sp and row.heal and row.sp ~= row.heal then
      if not (hidden and hidden.additiveSpell) then
        omitPartialSpell(base, row, legacy)
        omitPartialSpell(legacy, row, base)
      elseif base and legacy then
        -- One read can hide the extra while the other reports either
        -- that extra alone or the full damage/healing total.
        local key = row.sp > row.heal and SP or HEAL
        local smaller = key == SP and HEAL or SP
        local shared, part = base[POWER] and base or legacy, base[POWER] and legacy or base
        if hidden[key] and shared[POWER] == math.min(row.sp,row.heal) and not part[POWER] then
          if part[key] == math.abs(row.sp-row.heal) then
            shared[key] = part[key]
          elseif part[key] == math.max(row.sp,row.heal) and not hidden[POWER]
              and not (shared[smaller] or part[smaller]) then
            shared[smaller], shared[POWER] = shared[POWER], nil
          end
          omitPartialSpell(part, row)
        end
      end
    end
  end
  if randomRoll and enchant and enchant.sp and (base or legacy)
      and not (hidden and (hidden[POWER] or hidden[SP] or hidden[HEAL])) then
    -- A rolled item has no fixed spell totals. Compare the two readers
    -- per channel before merging. The enchant gives a known lower bound.
    local function total(key, minimum)
      local function read(reader)
        return reader and (reader[POWER] or 0) + (reader[key] or 0) or 0
      end
      return math.max(minimum, read(base), read(legacy))
    end
    local damage, healing = total(SP, enchant.sp), total(HEAL, enchant.heal)
    base = base or {}
    if legacy then legacy[POWER], legacy[SP], legacy[HEAL] = nil, nil, nil end
    base[POWER], base[SP], base[HEAL] = nil, damage, healing
    if damage == healing then base[POWER], base[SP], base[HEAL] = damage, nil, nil end
  end
  if base and legacy then
    if intrinsicBlock and base[BLOCK_VALUE] and legacy[BLOCK_VALUE] then
      local a, b = base[BLOCK_VALUE], legacy[BLOCK_VALUE]
      -- Keep the more informative read when one API only sees the base.
      -- For a known bonus keep the bonus, for a roll keep the total.
      if a == intrinsicBlock then
        base[BLOCK_VALUE] = b
      elseif math.abs(a - b) == intrinsicBlock then
        base[BLOCK_VALUE] = row and math.min(a,b) or math.max(a,b)
      end
    end
    if base[AP] and legacy[RAP] == legacy[AP] then legacy[RAP] = nil end
    if base[POWER] then
      -- A pair of totals can confirm the same shared amount. Keep
      -- only the excess so it cannot count as a second copy of power.
      local shared = base[POWER]
      if not legacy[POWER] and legacy[SP] and legacy[HEAL] and math.min(legacy[SP],legacy[HEAL]) == shared then
        legacy[SP] = legacy[SP] > shared and legacy[SP] - shared or nil
        legacy[HEAL] = legacy[HEAL] > shared and legacy[HEAL] - shared or nil
      elseif legacy[POWER] ~= shared then
        legacy[SP], legacy[HEAL] = nil, nil
      end
    elseif legacy[POWER] and not base[SP] and healingOnly(row) and base[HEAL] == row.heal then
      -- The modern read has just the base healing. The other reader's
      -- Spell Power is a separate bonus, such as a necklace enchant.
      base[POWER] = legacy[POWER]
    elseif legacy[POWER] and not (legacy[SP] or legacy[HEAL])
        and ((base[SP] == legacy[POWER] and not base[HEAL]) or (base[HEAL] == legacy[POWER] and not base[SP])) then
      -- Both reads describe the same shared bonus. Keep it combined so
      -- the catalog can supply any extra damage or healing.
      base[SP], base[HEAL] = nil, nil
    elseif legacy[POWER] and (base[SP] or base[HEAL]) then
      legacy[SP] = legacy[POWER] + (legacy[SP] or 0)
      legacy[HEAL] = legacy[POWER] + (legacy[HEAL] or 0)
      legacy[POWER] = nil
    end
    for key, value in pairs(base) do legacy[key] = value end
  end
  local stats = legacy or base
  if randomRoll and stats and enchant then
    -- A roll can omit an enchant-only field. The link confirms that
    -- bonus, but cannot tell us how much of a live total came from the
    -- roll. Never add the enchant a second time or infer a hidden roll.
    for field, bonus in pairs(enchant) do
      local key = catalogKeys[field]
      local spell = key == SP or key == HEAL
      if key and bonus ~= 0 and not stats[key] and not (hidden and hidden[key])
          and not (spell and (stats[POWER] or (hidden and hidden[POWER]))) then
        stats[key] = bonus
      end
    end
  end
  -- Ranged AP includes the full live shared AP, even if it exceeds
  -- the catalog value. Only add the ranged-only part of the enchant.
  if rangedBonus and stats and stats[AP] and (stats[RAP] or not (hidden and hidden[RAP])) then
    stats[RAP] = math.max(stats[RAP] or 0, stats[AP] + rangedBonus)
  end
  if hidden then
    for key in pairs(hidden) do
      if stats[key] ~= nil then hidden[key] = nil end
    end
  end
  return stats or {}, stats ~= nil, hidden, fixed
end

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
      -- Express flat Health enchants in the preset's own Stamina units.
      if w[STA] and not w[HEALTH] then w[HEALTH] = w[STA] / 10 end
      if spec.key == "feral" then w[FERAL_AP] = w[AP] end
      if class == "WARRIOR" and WARRIOR_SPECIAL_HIT[spec.key] then
        w.__specialHit = WARRIOR_SPECIAL_HIT[spec.key]
        -- Only Fury's preset measured dual-wield auto attacks.
        w.__dualHit = spec.key == "fury" and w[HIT] or w.__specialHit / 3
      end
      w.__offHandDps = preset.offHandDps
      if class == "WARRIOR" then
        local weapon = WARRIOR_WEAPONS[spec.key]
        w.__warriorWeapons = weapon
        w[PHYSICAL] = w[PHYSICAL] or weapon.physical
        if (w.__offHandDps or 0) == 0 then w.__offHandDps = weapon[OFF_HAND].dps end
      end
      local share = SPELL_HIT_SHARE[class .. "." .. spec.key]
      if share and w[HIT] then w.__spellHit = share * w[HIT] end
      -- Damage prevented is distinct from passive health regeneration.
      w[PREVENTED] = preset.prevented or (w[HP5] and w[HP5] > 0 and w[HP5] or nil)
      spec.weights = w
    end
  end
end

local function hasVariant(link, allowSuffix)
  -- The item string's 7th and 13th fields identify a suffix and bonus list.
  -- Never score such a variant as the plain base item.
  local fields = type(link) == "string" and link:match("item:([^|]+)")
  if fields then
    local index = 0
    for value in (fields .. ":"):gmatch("([^:]*):") do
      index = index + 1
      if (index == 13 or (index == 7 and not allowSuffix)) and (tonumber(value) or 0) ~= 0 then return true end
      if index == 13 then break end
    end
  end
  return false
end

local function catalogItem(link, level)
  local id = itemID(link)
  local row = QuestRelay.ForeverGear and QuestRelay.ForeverGear[id]
  local effect = QuestRelay.ForeverGearEffects and QuestRelay.ForeverGearEffects[id]
  local record = row or effect
  if not record or record.level ~= level or hasVariant(link) then return end
  return row, effect
end

local function rolledItem(link, level)
  local row = QuestRelay.ForeverRandomItems and QuestRelay.ForeverRandomItems[itemID(link)]
  if not row or row.level ~= level then return end
  local suffix = tonumber(link:match("item:%d+:[^:|]*:[^:|]*:[^:|]*:[^:|]*:[^:|]*:(%d+)"))
  local kind = QuestRelay.ForeverSuffixGroups[row.group][suffix]
  if not kind then return end
  local roll = {speed=row.speed}
  for field, value in pairs(row) do
    -- Shield Block is reconciled separately from the bonus on the roll.
    if catalogKeys[field] and field ~= "bv" then roll[field] = value end
  end
  if kind == 2 then roll.dps = row.caster end
  -- The same roll can supply a shared stat and a separate bonus,
  -- e.g. 33 damage and 98 healing. Round each allocation independently.
  for field, value in pairs(QuestRelay.ForeverSuffixStats[suffix]) do
    local amount = (row[field] or 0) + math.floor(value * row.points / 10000 + 0.5)
    if row[field] and amount > row[field] then roll.overlap = row end
    if amount > 0 then roll[field] = amount end
  end
  return roll
end

-- A partial native stat table can arrive before the item level. Wait to
-- identify the variant before comparing gear or reconstructing ratings.
local function catalogPending(link, level)
  if level and level > 0 then return false end
  local id = itemID(link)
  return (QuestRelay.ForeverGear and QuestRelay.ForeverGear[id])
    or (QuestRelay.ForeverGearEffects and QuestRelay.ForeverGearEffects[id])
    or (QuestRelay.ForeverShieldBlock and QuestRelay.ForeverShieldBlock[id])
    or (QuestRelay.ForeverRandomItems and QuestRelay.ForeverRandomItems[id])
end

local function itemInfo(link, legacy)
  local read = not legacy and C_Item and C_Item.GetItemInfo or GetItemInfo
  if not read then return end
  local ok, name, actual, rarity, level, required, kind, subtype, count, loc, icon, price, class, subclass = pcall(read, link)
  -- An empty equip location is normal for goods. A weapon or armor
  -- missing its slot is still loading and must not lose to another offer.
  if not ok or (issecretvalue and (issecretvalue(actual) or issecretvalue(level) or issecretvalue(loc)))
      or not loc or (loc == "" and ((issecretvalue and issecretvalue(class)) or not class or class == 2 or class == 4))
      or (actual and actual ~= link and itemID(actual) and itemID(actual) ~= itemID(link)) then
    if read ~= GetItemInfo then return itemInfo(link, true) end
    return
  end
  local missingRequired = (issecretvalue and issecretvalue(required)) or not required
  if read ~= GetItemInfo and GetItemInfo and (not level or level <= 0 or missingRequired) then
    local _, _, _, known, minimum, _, _, _, slot = itemInfo(link, true)
    if slot == loc then
      if (not level or level <= 0) and known and known > 0 then level = known end
      -- Required character level can load before item level.
      if missingRequired and not (issecretvalue and issecretvalue(minimum))
          and type(minimum) == "number" then required = minimum end
    end
  end
  if issecretvalue and issecretvalue(subclass) then subclass = nil end
  return name, actual, rarity, level, required, kind, subtype, count, loc, icon, price, class, subclass
end
QuestRelay.GearItemInfo = itemInfo

local function instantSubclass(read, link)
  if not read then return end
  local ok, id, _, _, _, _, class, subclass = pcall(read, link)
  if not ok or (issecretvalue and (issecretvalue(id) or issecretvalue(class) or issecretvalue(subclass))) then return end
  if id == itemID(link) and class == 2 and type(subclass) == "number" then return subclass end
end

-- Some partial item reads include the equip slot before the weapon type.
-- Weaponmaster and Mutilate both require the actual numeric subclass.
local function weaponSubclass(link)
  local subclass = select(13, itemInfo(link))
  if type(subclass) == "number" then return subclass end
  if C_Item and C_Item.GetItemInfo and GetItemInfo and C_Item.GetItemInfo ~= GetItemInfo then
    subclass = select(13, itemInfo(link, true))
    if type(subclass) == "number" then return subclass end
  end
  local instant = C_Item and C_Item.GetItemInfoInstant
  return instantSubclass(instant, link) or (GetItemInfoInstant ~= instant and instantSubclass(GetItemInfoInstant, link))
end

local function attackChannel(spec)
  local class = classFile()
  if class == "HUNTER" then return "ranged" end
  if class == "WARRIOR" or class == "ROGUE" or spec == "protection" or spec == "retribution"
    or spec == "enhancement" or spec == "feral" then return "melee" end
  return "spell"
end

local function fillFromCatalog(stats, row, spec, add)
  -- The client can round weapon DPS. Use the precise value
  -- from a matching weapon or roll, but keep distinct live bonuses.
  if not add and row.dps then
    local live, exact = stats[DPS], weaponDps(row)
    if not live or live <= 0 or roundedDps(live, exact) then
      stats[DPS] = exact
    end
  end
  -- A combined Spell Power bonus and separate damage/healing are alternative
  -- representations. Two distinct bonuses can each be missing independently.
  local combined = stats[POWER]
  local split = stats[SP] or stats[HEAL]
  if not add and not combined and split and row.power then
    stats[SP] = stats[SP] or row.power
    stats[HEAL] = stats[HEAL] or row.power
  elseif not add and combined and not stats[HEAL] and healingOnly(row) then
    stats[HEAL] = row.heal
  elseif not add and combined and not split and row.sp == combined and row.heal and row.heal > combined then
    -- The shared amount accounts for all the damage but only part of
    -- the healing on items such as the Priest version of Atiesh.
    stats[HEAL] = row.heal - combined
  elseif not add and combined and not split and row.heal == combined and row.sp and row.sp > combined then
    stats[SP] = row.sp - combined
  end
  -- A separate ranged total already includes ordinary AP. Additional
  -- shared bonuses must also raise that total for Hunter comparisons.
  if not add and row.ap and row.rap == row.ap and stats[AP] and not stats[RAP] then
    stats[RAP] = stats[AP]
  end
  if add and stats[RAP] and row.ap and not row.rap then stats[RAP] = stats[RAP] + row.ap end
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
    if (row.meleeCrit or row.rangedCrit or row.spellCrit or row.physicalCrit or row.allCrit)
        and (add or not stats[CRIT]) then
      -- The preset values a fixed percent in rating units. Keep the
      -- original channels too, so unlike bonuses don't cancel in the UI.
      if crit then
        stats[CRIT] = (stats[CRIT] or 0) + 14 * crit
        stats.fixedCrit = (stats.fixedCrit or 0) + crit
      end
      local both = row.physicalCrit or row.allCrit
      stats.meleeCrit = (stats.meleeCrit or 0) + (row.meleeCrit or both or 0)
      stats.rangedCrit = (stats.rangedCrit or 0) + (row.rangedCrit or both or 0)
      stats.spellCrit = (stats.spellCrit or 0) + (row.spellCrit or row.allCrit or 0)
    end
    if hit and (add or not stats[HIT]) then
      stats[HIT] = (stats[HIT] or 0) + 10 * hit
      stats.fixedHit = (stats.fixedHit or 0) + hit
    end
  end
  if row.fixedExpertise then stats.fixedExpertise = (stats.fixedExpertise or 0) + row.fixedExpertise end
  if row.blockPercent then
    stats[BLOCK] = (stats[BLOCK] or 0) + 5 * row.blockPercent
    stats.fixedBlock = (stats.fixedBlock or 0) + row.blockPercent
  end
  if row.dodgePercent then
    stats[DODGE] = (stats[DODGE] or 0) + 12 * row.dodgePercent
    stats.fixedDodge = (stats.fixedDodge or 0) + row.dodgePercent
  end
  if row.meleeHaste or row.rangedHaste or row.spellHaste then
    local haste = row[attackChannel(spec or QuestRelay:ActiveSpec()) .. "Haste"]
    if haste then
      stats[HASTE] = (stats[HASTE] or 0) + 10 * haste
      stats.fixedHaste = (stats.fixedHaste or 0) + haste
    end
  end
end

local targetKeys = {}
for i, enemy in ipairs({"BEAST","DEMON","DRAGONKIN","ELEMENTAL","GIANT","HUMANOID","MECHANICAL","UNDEAD"}) do
  targetKeys[i] = {ap="ITEM_MOD_ATTACK_POWER_VS_" .. enemy .. "_SHORT",
                   sp="ITEM_MOD_SPELL_DAMAGE_VS_" .. enemy .. "_SHORT"}
end

local function addConditions(stats, effect, spec, hidden)
  local settings = QuestRelayDB and QuestRelayDB.settings or {}
  local target = effect and effect.target and effect.target[settings.gearTarget]
  local area = effect and effect.area and effect.area[settings.gearArea]
  local keys = targetKeys[settings.gearTarget]
  if keys and (stats[keys.ap] or stats[keys.sp]) then
    -- A native versus bonus already describes the catalog's conditional stat.
    target = {ap=stats[keys.ap] or (target and target.ap), sp=stats[keys.sp] or (target and target.sp)}
  end
  if keys and hidden and ((hidden[keys.ap] and not (target and target.ap))
      or (hidden[keys.sp] and not (target and target.sp))) then return false end
  if target then fillFromCatalog(stats, target, spec, true) end
  if area then fillFromCatalog(stats, area, spec, true) end
  return true
end

local emptyStats = {}

-- All comparisons and reward decisions use this order. A known fixed item
-- with no Defense is a known zero, so it never needs a speculative scan.
local function itemStats(link, slot, needDefense, needSpeed, tooltip, data, spec, comparing)
  if not link then return {} end
  local _, _, _, level, _, _, _, _, equipLoc = itemInfo(link)
  if tooltip and not SLOTS[equipLoc] then return end
  local row, effect = catalogItem(link, level)
  local shield = row
  if not row and equipLoc == "INVTYPE_SHIELD" and QuestRelay.ForeverShieldBlock then
    local base = QuestRelay.ForeverShieldBlock[itemID(link)]
    if base and base.level == level and not hasVariant(link, true) then shield = base end
  end
  -- An exact effects-only match also identifies the base item. Its
  -- conditional stats are applied separately from the permanent enchant.
  local randomRoll = not row and not effect and hasVariant(link) and not hasVariant(link, true)
  local roll = randomRoll and rolledItem(link, level)
  local stats, loaded, hidden, fixed = nativeStats(link, row or (effect and emptyStats),
    shield and shield.baseBlock, randomRoll, roll)
  -- A tooltip can fill DPS, speed or Defense but cannot confirm the other
  -- stats on a random roll. Leave a swap pending until a reader succeeds.
  if comparing and not loaded and not row and not effect and (GetItemStats or (C_Item and C_Item.GetItemStats)) then
    return {}
  end
  if row then
    fillFromCatalog(stats, row, spec)
  end
  if shield and shield.baseBlock and (row or (loaded and not (hidden and hidden[BLOCK_VALUE]))) then
    local bonus = stats[BLOCK_VALUE] or 0
    -- Some readers return only the intrinsic value of a fixed shield.
    if shield.bv and (bonus == shield.baseBlock or bonus == 0) then bonus = shield.bv end
    -- A roll has no catalog bonus. A read at or above the intrinsic
    -- amount is treated as a total in that case.
    if row and bonus ~= shield.baseBlock + (shield.bv or 0) or not row and bonus < shield.baseBlock then
      stats[BLOCK_VALUE] = shield.baseBlock + bonus
    end
  end
  local settings = QuestRelayDB and QuestRelayDB.settings or {}
  local speed = row and row.speed
  if loaded and roll then
    fillFromCatalog(stats, roll, spec)
    speed = roll.speed
  end
  local weapon = WEAPON_SLOTS[equipLoc]
  -- Some held objects (Frying Pan) have damage metadata but cannot swing.
  if equipLoc == "INVTYPE_HOLDABLE" then stats[DPS], speed = nil, nil end
  local missingDps = weapon and (stats[DPS] or 0) <= 0
  local missingSpeed = weapon and needSpeed and not speed
  local missingDefense = needDefense and not stats[DEF] and not row
  if missingDefense or missingDps or missingSpeed then
    local dps, swing, defense, readable = getTooltipStats(link, slot, missingSpeed, missingDps, missingDefense, tooltip, data)
    if missingDefense then stats[DEF] = defense end
    if missingDefense and not defense and not readable and comparing
        and ((C_TooltipInfo and C_TooltipInfo.GetHyperlink) or (CreateFrame and UIParent)) then
      stats.pendingDefense = true
    end
    if missingDps or (missingSpeed and dps and roundedDps(stats[DPS], dps)) then stats[DPS] = dps end
    speed = speed or swing
  end
  local forceOfWill = itemID(link) == 11810 and isForever() and (row or not QuestRelay.ForeverGear)
  if settings.gearEstimateEffects ~= false and forceOfWill then stats[PREVENTED] = forceOfWillPer5 end
  -- An uncached item is not a zero-stat item. Only a completed read (which
  -- may legitimately be empty), a known catalog record or a tooltip can say.
  if not loaded and not row and not effect and not next(stats) then return {} end
  if hidden then
    if not hidden.additiveSpell then
      if stats[POWER] then hidden[SP], hidden[HEAL] = nil, nil end
      if stats[SP] and stats[HEAL] then hidden[POWER] = nil end
    end
    for key in pairs(hidden) do
      if STAT_LABELS[key] and not stats[key] then return {} end
    end
  end
  -- Neither a fixed enchant percentage nor a conditional bonus can
  -- stand in for a hidden permanent rating.
  if fixed and (row or effect or loaded) then fillFromCatalog(stats, fixed, spec, true) end
  if (effect or targetKeys[settings.gearTarget]) and not addConditions(stats, effect, spec, hidden) then return {} end
  -- Turning estimates off removes the points, but a use-only item
  -- such as Earthstrike still has an effect the player should see.
  if settings.gearEstimateEffects == false and (forceOfWill or (effect and effect.average)) then
    stats.unscoredEffect = true
  end
  return stats, speed, level or (row and row.level) or (effect and effect.level), equipLoc, effect
end

weaponWeights = function(weights, equipLoc, class, hand)
  local dpsWeight = weights[DPS] or 0
  local speedWeight = weights.__speed or 0
  local ranged = equipLoc and RANGED_WEAPON_SLOTS[equipLoc]
  local melee = equipLoc and MELEE_WEAPON_SLOTS[equipLoc]
  local preset = weights.__preset
  -- Auto Shot requires a bow, crossbow or gun on every supported client.
  if class == "HUNTER" and equipLoc == "INVTYPE_THROWN" then return 0, 0 end
  if preset then
    if ranged then return preset.rangedDps or 0, 0 end
    if hand == OFF_HAND or equipLoc == "INVTYPE_WEAPONOFFHAND" then return weights.__offHandDps or 0, 0 end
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

local function resistanceSchool()
  local settings = QuestRelayDB and QuestRelayDB.settings
  return settings and resistKeys[settings.gearResistance]
end

local function hasPlayerAura(spell)
  if not (C_UnitAuras and C_UnitAuras.GetPlayerAuraBySpellID) then return false end
  local ok, aura = pcall(C_UnitAuras.GetPlayerAuraBySpellID, spell)
  return ok and not (issecretvalue and issecretvalue(aura)) and type(aura) == "table"
    and not (issecretvalue and issecretvalue(aura.spellId)) and aura.spellId == spell
end

local function gearHealth(stats)
  return stats and (10 * (stats[STA] or 0) + (stats[HEALTH] or 0) + (stats.timedHealth or 0)) or 0
end

-- WoWSims' direct-hit model R/(R+8L+19) adds H*R/(8L+19)
-- effective health against the selected school at attacker level L.
local function resistanceScale(weights)
  local weight = weights[HEALTH] or (weights[STA] or 0) / 10
  if weight == 0 then return 0, 0 end
  local level, hp = liveNumbers(UnitLevel, "player"), liveNumbers(UnitHealthMax, "player")
  if not level or level <= 0 or not hp or hp <= 0 then return 0, 0 end
  -- Mark of the Chosen grants 21 Stamina while active. Its average
  -- contribution is handled separately when effect estimates are on.
  if isForever() and hp > 210 and hasPlayerAura(21970) then hp = hp - 210 end
  local attackerLevel = isForever() and level + 3 or level
  return weight / (8*attackerLevel + 19), hp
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
  -- Some clients report the same bonus in both damage and healing totals.
  -- Value their overlap once, just like shared Spell Power.
  if stats[SP] and stats[HEAL] and weights[SP] and weights[HEAL] then
    local shared = math.max(0, math.min(stats[SP], stats[HEAL]))
    score = score - shared * math.max(0, math.min(weights[SP], weights[HEAL]))
  end
  score = score + (stats[DPS] or 0) * dpsWeight
  -- The catalog stores a shared melee/ranged AP bonus only once. A
  -- separate ranged value, if present, already includes that contribution.
  if weights.__preset and weights[RAP] and stats[AP] and not stats[RAP] then
    score = score + stats[AP] * weights[RAP]
  elseif not weights.__preset and weights[RAP] and weights[AP] and stats[AP] and stats[RAP] then
    -- The leveling scale already values shared AP. Only the extra
    -- ranged attack power earns the ranged-only weight.
    score = score - math.max(0, math.min(stats[AP], stats[RAP])) * weights[RAP]
  end
  if not weights.__preset and stats[PHYSICAL] then
    score = score + stats[PHYSICAL] * dpsWeight / (speed or 2)
  end
  local resistance = stats[resistanceSchool()]
  if resistance then
    local scale, hp = resistanceScale(weights)
    score = score + resistance * hp * scale
  end
  return score
end

-- Forever's extra attacks copy the main hand, even when the off hand or
-- a trinket triggered them. Estimate unbuffed damage per swing.
local function extraSwingDps(effect, stats, speed, offSpeed)
  if not stats or not speed or speed <= 0 or (stats[DPS] or 0) <= 0 then return 0 end
  local swings = 1 / speed
  if offSpeed and offSpeed > 0 then swings = swings + 1 / offSpeed end
  local interval = effect.extraPpm and 60 / effect.extraPpm or 100 / (swings * effect.extraChance)
  return effect.attacks * stats[DPS] * speed / (interval + effect.icd)
end

local function equippedSwing(slot, spec)
  local link, pending = inventoryLink(slot)
  if pending then return end
  if not link then return {} end
  local stats, speed, _, location = itemStats(link, slot, false, true, nil, nil, spec)
  if not location then return end
  if not MELEE_WEAPON_SLOTS[location] then return {} end
  if (speed or 0) <= 0 or (stats[DPS] or 0) <= 0 then return end
  stats.swingSpeed = speed
  return stats
end

-- Replace only the preset's weapon terms. Keep procs, sets and every
-- other stat on their original scales.
local function oneHandAdjustment(weights, slot, stats, mastery)
  if not stats or not stats.swingSpeed or not stats[DPS] then return 0 end
  local dual = weights.__warriorWeapons
  local hand = dual[slot]
  local dps, speed = stats[DPS], stats.swingSpeed
  local base = slot == MAIN_HAND and weights.__preset.mainHandDps or weights.__offHandDps
  -- Center the speed term on the two calibration weapons. Scale its flat
  -- contribution down on leveling weapons so it cannot dominate their DPS.
  local reference = slot == MAIN_HAND and 2.8 or 1.7
  return dps * (hand.dps + hand.average * speed - base)
    + (hand.speed * (speed - reference) + mastery) * math.min(1, dps / 40)
end

local function averageStats(effect, spec)
  if not effect or not effect.average or (effect.meleeProc and attackChannel(spec) ~= "melee")
    or (QuestRelayDB and QuestRelayDB.settings and QuestRelayDB.settings.gearEstimateEffects == false) then return end
  local average = {}
  fillFromCatalog(average, effect.average, spec)
  -- A mark on an enemy can improve damaging spells and attacks, but
  -- cannot affect critical heals on allies.
  local mark = effect.average.enemyCrit
  if mark and spec ~= "holy" and spec ~= "discipline" and spec ~= "restoration" then
    fillFromCatalog(average, {allCrit=mark}, spec, true)
  end
  return average
end

local function blockScore(weights, stats)
  if not stats then return 0 end
  return (stats[BLOCK] or 0) * (weights[BLOCK] or 0)
    + (stats[BLOCK_VALUE] or 0) * (weights[BLOCK_VALUE] or 0) + (stats.timedBlock or 0)
end

-- An equipped off hand uses its own DPS weight even during a two-handed swap.
local function itemScore(self, link, specKey, hand, inventorySlot, standalone)
  if not link then return nil end
  specKey = specKey or self:ActiveSpec()
  local weights = self:WeightsFor(specKey)
  if not weights then return nil end
  local preset = weights.__preset
  -- Even a preset that only scores weapon DPS can keep Hand of Justice
  -- or an off-hand proc whose bonus attacks depend on the swapped speed.
  local stats, speed, itemLevel, equipLoc, effect = itemStats(link, inventorySlot, weights[DEF],
    (weights.__speed or 0) > 0 or (preset and preset.rangedAverageHit)
      or (preset and preset.mainHandDps and (hand == MAIN_HAND or hand == OFF_HAND)), nil, nil, specKey, hand or inventorySlot)
  local isWeapon = equipLoc and WEAPON_SLOTS[equipLoc]
  local dpsWeight, speedWeight = weaponWeights(weights, equipLoc, classFile(), hand or inventorySlot)
  if not next(stats) and not itemLevel then return nil end
  if (hand or inventorySlot) and (not SLOTS[equipLoc] or catalogPending(link, itemLevel)) then return nil end
  if isWeapon and dpsWeight ~= 0 and (stats[DPS] or 0) <= 0 then return nil end
  local rangedAttack = preset and RANGED_WEAPON_SLOTS[equipLoc] and dpsWeight ~= 0
  if rangedAttack and (preset.rangedAverageHit or preset.rangedAttacksPerSecond)
    and (not speed or speed <= 0) then return nil end
  local score = statScore(stats, weights, dpsWeight, speed)
  local estimated = weights[PREVENTED] ~= nil and stats[PREVENTED] ~= nil
  local weaponModel = weights.__warriorWeapons
  if weaponModel and specKey == "arms" and MELEE_WEAPON_SLOTS[equipLoc] and equipLoc ~= "INVTYPE_2HWEAPON" then
    stats.weaponSubclass = weaponSubclass(link)
    if not stats.weaponSubclass then return nil end
  end
  -- A partial tooltip must not switch to the generic DPS weight for one
  -- frame and make an automatic reward selection before speed arrives.
  if weaponModel and (hand == MAIN_HAND or hand == OFF_HAND) and MELEE_WEAPON_SLOTS[equipLoc]
      and equipLoc ~= "INVTYPE_2HWEAPON" and (not speed or speed <= 0)
      and ((C_TooltipInfo and C_TooltipInfo.GetHyperlink) or (CreateFrame and UIParent)) then
    return nil
  end
  if weaponModel and weaponModel.twoHandBonus and equipLoc == "INVTYPE_2HWEAPON" then
    score = score + weaponModel.twoHandBonus * math.min(1, stats[DPS] / 50)
    estimated = true
  end
  if not preset then score = score + (itemLevel or 0) * 0.05 end
  if rangedAttack and speed and speed > 0 then
    -- The level-60 attack-frequency weight can overwhelm a starter
    -- weapon. Limit its contribution to the base DPS points. Scopes
    -- add damage per shot without changing the weapon's firing rate.
    local frequency = (preset.rangedAttacksPerSecond or 0) / speed
    local limit = (stats.baseWeaponDps or stats[DPS]) * dpsWeight
    if frequency > limit then frequency, estimated = limit, true end
    score = score + (stats[DPS] or 0) * speed * (preset.rangedAverageHit or 0)
      + frequency
  end
  local average = averageStats(effect, specKey)
  if average then
    local effectWeight = dpsWeight
    if effect.average.attacks and attackChannel(specKey) == "melee" then
      local mainStats, mainSpeed, offSpeed = stats, speed
      if not MELEE_WEAPON_SLOTS[equipLoc] or (hand or inventorySlot) == OFF_HAND or equipLoc == "INVTYPE_WEAPONOFFHAND" then
        mainStats = equippedSwing(MAIN_HAND, specKey)
        if not mainStats then return nil end
        mainSpeed = mainStats.swingSpeed
      end
      -- Hand of Justice can trigger from either hand. Ironfoe rolls only
      -- its own swings, and fixed procs per minute don't scale with speed.
      if equipLoc == "INVTYPE_TRINKET" and effect.average.extraChance then
        local off = equippedSwing(OFF_HAND, specKey)
        if not off then return nil end
        offSpeed = off.swingSpeed
      end
      average[DPS] = extraSwingDps(effect.average, mainStats, mainSpeed, offSpeed)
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
    if average[BLOCK] or average[BLOCK_VALUE] then
      stats.timedBlock = blockScore(weights, average)
      stats.blockOnlyEstimate = not estimated and value == stats.timedBlock
    end
    stats.timedPhysical = average[PHYSICAL]
    stats.timedResistance = average[resistanceSchool()]
    if average[STA] or average[HEALTH] then stats.timedHealth = gearHealth(average) end
    if value ~= 0 then score, estimated = score + value, true end
    if average[HIT] then stats.timedHit, stats.hitUptime = average[HIT], effect.average.hitUptime end
  end
  if isWeapon and speedWeight > 0 and speed then
    score = score + speedWeight * (speed - 2.0)
  end
  if isWeapon then stats.swingSpeed = speed end
  -- Arms and Fury keep the same one-handed main weapon model with or
  -- without a second weapon. Protection has a dedicated shield preset.
  if weaponModel and specKey ~= "protection" and (hand or inventorySlot) ~= OFF_HAND and speed
      and (equipLoc == "INVTYPE_WEAPON" or equipLoc == "INVTYPE_WEAPONMAINHAND") then
    local mastery = specKey == "arms" and WEAPONMASTER[MAIN_HAND][stats.weaponSubclass] or 0
    score = score + oneHandAdjustment(weights, MAIN_HAND, stats, mastery)
    -- A standalone one-handed score keeps the paired weapon model. During
    -- swaps the actual setup determines the rate for every source at once.
    if standalone and stats[PHYSICAL] then
      score = score + stats[PHYSICAL] * (weaponModel.dualPhysical - weights[PHYSICAL])
    end
    estimated = true
  end
  -- Independent trinket damage may have a weight for one spec and none
  -- for another. Keep this distinction on each side of the swap.
  local proc = effect and effect.average
  stats.unscoredEffect = stats.unscoredEffect or (effect and effect.unscored) or (equipLoc == "INVTYPE_TRINKET"
    and proc and proc.dps and not proc.attacks and preset and not preset.effectDps) or nil
  return score, estimated, stats
end

function QuestRelay:ItemScore(link, specKey, hand, inventorySlot)
  return itemScore(self, link, specKey, hand, inventorySlot, true)
end

local function equipLocation(link)
  if link then return select(9, itemInfo(link)) end
end

local function equippedBaseline(self, slots, specKey, selectedSlot)
  selectedSlot = selectedSlot or (#slots == 1 and slots[1])
  if selectedSlot then
    local worn, pending = inventoryLink(selectedSlot)
    if pending then return end
    if not worn then return 0, nil, selectedSlot end
    local score, estimated, stats = itemScore(self, worn, specKey, selectedSlot, selectedSlot)
    return score, worn, selectedSlot, estimated, stats
  end
  local lowest, baseline, baselineSlot, estimated, stats
  for _, slot in ipairs(slots) do
    local worn, pending = inventoryLink(slot)
    if pending then return end
    local score, approximate, part = itemScore(self, worn, specKey, nil, slot)
    if worn and not score then return nil end
    score = score or 0
    if not lowest or score < lowest then
      lowest, baseline, baselineSlot, estimated, stats = score, worn, slot, approximate, part
    end
  end
  return lowest, baseline, baselineSlot, estimated, stats
end

local function displacedOffHand(equipLoc)
  if equipLoc == "INVTYPE_2HWEAPON" then return inventoryLink(OFF_HAND) end
end

local function trainedDualWield()
  local ok, known
  if CanDualWield then
    ok, known = pcall(CanDualWield)
    if ok and not (issecretvalue and issecretvalue(known)) and type(known) == "boolean" then return known end
  end
  if QuestRelay.QuestSpellKnown then
    ok, known = pcall(QuestRelay.QuestSpellKnown, QuestRelay, 674)
    -- Learning the spell alone cannot override a restricted eligibility check.
    if ok and not (issecretvalue and issecretvalue(known)) and type(known) == "boolean"
        and (not known or not CanDualWield) then
      return known
    end
  end
  -- Distinguish an unavailable check from a client with no such readers.
  return nil, CanDualWield ~= nil or QuestRelay.QuestSpellKnown ~= nil
end

-- The Forever Assassination preset uses Mutilate. Its stat weights only
-- apply if the swap preserves both daggers required to cast the ability.
local mutilateRanks = {399956, 1241582, 1241584}
local function breaksMutilate(self, link, sheet)
  if not self.QuestSpellKnown or not isForever() then return false end
  local dagger = weaponTypes.Dagger or 15
  local candidate = weaponSubclass(link)
  if candidate == dagger then return false end
  if sheet.mutilatePair == nil then
    sheet.mutilatePair = false
    local main, off = inventoryLink(MAIN_HAND), inventoryLink(OFF_HAND)
    local left, right = main and weaponSubclass(main), off and weaponSubclass(off)
    if main and off and (not left or left == dagger) and (not right or right == dagger) then
      local unknown = false
      for _, id in ipairs(mutilateRanks) do
        local ok, known = pcall(self.QuestSpellKnown, self, id)
        if not ok or (issecretvalue and issecretvalue(known)) or type(known) ~= "boolean" then
          unknown = true
        elseif known then
          sheet.mutilatePair = true
          break
        end
      end
      if (sheet.mutilatePair and (not left or not right)) or (not sheet.mutilatePair and unknown) then
        sheet.mutilatePair = nil
        return nil, true
      end
    end
  end
  if sheet.mutilatePair and not candidate then return nil, true end
  return sheet.mutilatePair
end

local function comparisonSlots(equipLoc)
  if equipLoc == "INVTYPE_WEAPON" then
    local main, off = equipLocation(inventoryLink(MAIN_HAND)), equipLocation(inventoryLink(OFF_HAND))
    -- Unequipping the main hand doesn't make an existing off hand invalid.
    if MELEE_WEAPON_SLOTS[off] and main ~= "INVTYPE_2HWEAPON" then return BOTH_HANDS end
    if MELEE_WEAPON_SLOTS[main] and main ~= "INVTYPE_2HWEAPON" then
      local trained, pending = trainedDualWield()
      if trained then return BOTH_HANDS end
      return SLOTS[equipLoc], pending
    end
  end
  return SLOTS[equipLoc]
end

-- Blizzard exposes both the character's current category limit and a
-- separate item uniqueness flag. Cache them for this comparison only.
local function equipLimit(link, sheet, recorded)
  if not link or not C_Item or not (C_Item.GetItemUniqueness or C_Item.GetItemUniquenessByID) then return end
  sheet.limits = sheet.limits or {}
  local result = sheet.limits[link]
  if not result then
    result = {}
    result.category, result.count = liveNumbers(C_Item.GetItemUniqueness, link)
    if result.category and result.category <= 0 then result.category = nil end
    if result.count and result.count <= 0 then result.count = nil end
    -- Only combine limits from the same family. The other reader can
    -- still supply a valid limit when the first reports a different ID.
    if recorded and result.category and result.category ~= recorded then result.count = nil end
    result.category = recorded or result.category
    if C_Item.GetItemUniquenessByID then
      local ok, unique, name, count, category = pcall(C_Item.GetItemUniquenessByID, link)
      if ok then
        if not (issecretvalue and issecretvalue(unique)) then result.unique = unique == true end
        -- The two APIs can each expose a different half of the limit.
        if issecretvalue and issecretvalue(category) then category = nil end
        if issecretvalue and issecretvalue(count) then count = nil end
        if issecretvalue and issecretvalue(name) then name = nil end
        if type(category) ~= "number" or category <= 0 then category = nil end
        if not category or not result.category or category == result.category then
          if type(name) == "string" and name:find("%S") then result.name = name end
          result.category = result.category or category
          -- Never recommend a piece over either reported limit.
          if type(count) == "number" and count > 0 then result.count = math.min(result.count or count, count) end
        end
      end
    end
    sheet.limits[link] = result
  end
  return result.category, result.count, result.unique, result.name
end

-- Either side can be newer than the catalog. A recorded family can
-- supply a missing ID while a live unlock can lower the piece limit.
local function equipmentRestriction(link, sheet)
  local catalog = QuestRelay.ForeverEquipCategory
  local id = itemID(link)
  local recorded = catalog and catalog[id]
  local group, count, unique, name = equipLimit(link, sheet, recorded)
  group = recorded or group
  -- An uncatalogued ring or trinket can share a recorded one-item
  -- limit. Bridge the two sources without replacing a live family.
  local alias = QuestRelay.ForeverUnique and QuestRelay.ForeverUnique[id]
  local families = QuestRelay.ForeverPairedCategory
  local pair = alias and families and families[alias]
  if families and not pair and (group or name) then
    for _, known in pairs(families) do
      if group == known.id or (not group and name == known.name) then
        pair = known
        break
      end
    end
  end
  if pair and (not group or group == pair.id) then
    if not name and not group then group = pair.id end
    if group or name == pair.name or not count then count = 1 end
    name = name or pair.name
  else
    pair = nil
  end
  local maximum = group and QuestRelay.ForeverEquipLimit and QuestRelay.ForeverEquipLimit[group]
  if maximum then count = math.min(maximum, count or maximum) end
  return group, count, unique, name, pair and pair.id
end

local function sameCategory(group, name, pairedID, other)
  if group and other.family then return group == other.family end
  if name and name == other.label then return true end
  -- A localized name alone can still belong to a known numeric family.
  local id = group or pairedID
  return id and id == (other.family or other.pairedID)
end

local function conflictsWithOtherSlot(link, slot, equipLoc, sheet)
  local id = itemID(link)
  local paired = equipLoc == "INVTYPE_FINGER" or equipLoc == "INVTYPE_TRINKET"
    or (MELEE_WEAPON_SLOTS[equipLoc] and equipLoc ~= "INVTYPE_2HWEAPON")
  local category, limit, unique, name, pairedID = equipmentRestriction(link, sheet)
  local groups = paired and QuestRelay.ForeverUnique
  local group = groups and groups[id]
  local first, last = 1, RANGED_SLOT
  if not category and not name then
    -- Without a shared category, only a duplicate in the other slot
    -- can conflict. Avoid scanning the full outfit for ordinary items.
    if not paired or (not group and not sheet.limits) then return false end
    if slot == MAIN_HAND then first = OFF_HAND
    elseif slot == OFF_HAND then first = MAIN_HAND
    else first = slot % 2 == 1 and slot + 1 or slot - 1 end
    last = first
  end
  -- A retained piece can connect a name-only reading with an ID-only
  -- one. Resolve the missing field before counting, in either slot order.
  local retained, knownID = {}, category
  for index = first, last do
    if index ~= slot and index ~= 4 and not (index == OFF_HAND and equipLoc == "INVTYPE_2HWEAPON") then
      local piece, pending = inventoryLink(index)
      if pending then return false, true end
      if piece then
        local otherID = itemID(piece)
        if group and groups[otherID] == group then return true end
        local same = id and id == otherID
        if same or category or name then
          local family, cap, otherUnique, label, otherPaired = equipmentRestriction(piece, sheet)
          -- A multi-piece family can still have individually unique items.
          if same and (unique or otherUnique or limit == 1 or cap == 1) then return true end
          if family or label then
            retained[#retained+1] = {family=family, cap=cap, label=label, pairedID=otherPaired}
            if family and label then
              if family == knownID then name = name or label end
              if not knownID and label == name then
                if category and category ~= family then return false, true end
                category = family
              end
            end
          end
        end
      end
    end
  end
  local allowed, count = limit, 0
  for _, piece in ipairs(retained) do
    if sameCategory(category, name, pairedID, piece) then
      count = count + 1
      -- The worn piece may be the only one with a readable limit.
      if piece.cap and (not allowed or piece.cap < allowed) then allowed = piece.cap end
      if allowed and count >= allowed then return true end
    end
  end
  return false
end

local function effectField(link, field, member)
  local effect = link and QuestRelay.ForeverGearEffects and QuestRelay.ForeverGearEffects[itemID(link)]
  if not effect or not effect[field] or (member and not effect[field][member]) then return end
  -- The link and even native stats can be available a frame before the
  -- item level needed to confirm this version of a set piece or trinket.
  local level = select(4, itemInfo(link))
  if not level or level <= 0 then return nil, true end
  local _, checked = catalogItem(link, level)
  return checked and checked[field]
end

local function itemSet(link)
  return effectField(link, "set")
end

-- Only the proc's weapon-dependent portion changes when its item stays on.
local function retainedSwingDelta(weights, spec, hand, old, new, removeOff)
  local preset = weights.__preset
  if not preset or not preset.mainHandDps
    or (QuestRelayDB and QuestRelayDB.settings and QuestRelayDB.settings.gearEstimateEffects == false) then return 0 end
  local delta = 0
  for _, slot in ipairs({13, 14, OFF_HAND}) do
    if slot ~= OFF_HAND or (hand == MAIN_HAND and not removeOff) then
      local retained, pending = inventoryLink(slot)
      if pending then return nil end
      local average, waiting = effectField(retained, "average", "attacks")
      if waiting then return nil end
      if average and average.attacks and (hand == MAIN_HAND or average.extraChance) then
        -- Empty hands and shields contribute no swings. A weapon with a
        -- partial tooltip needs its speed before either side can be valued.
        if (old and old[DPS] and (old.swingSpeed or 0) <= 0)
          or (new[DPS] and (new.swingSpeed or 0) <= 0) then return nil end
        local before, after, oldOff, newOff = old, new
        if hand == OFF_HAND then
          before = equippedSwing(MAIN_HAND, spec)
          if not before then return nil end
          after, oldOff, newOff = before, old and old.swingSpeed, new.swingSpeed
        elseif slot ~= OFF_HAND and average.extraChance then
          local off = equippedSwing(OFF_HAND, spec)
          if not off then return nil end
          oldOff = off.swingSpeed
          if not removeOff then newOff = oldOff end
        end
        delta = delta + extraSwingDps(average, after, after.swingSpeed, newOff)
          - extraSwingDps(average, before, before and before.swingSpeed, oldOff)
      end
    end
  end
  return delta * preset.mainHandDps
end

-- Compare the two outfits. A piece carries no standalone share of a set
-- bonus, and replacing both weapons can break the same threshold only once.
local function changedSets(link, slot, worn, off, spec)
  local newSet, waitingNew = itemSet(link)
  local oldSet, waitingOld = itemSet(worn)
  local offSet, waitingOff = itemSet(off)
  if waitingNew or waitingOld or waitingOff then return nil, nil, true end
  if newSet == oldSet and not offSet then return end
  local counts, gained, lost, unscored = {}, {}, {}
  for index = 1, RANGED_SLOT do
    if index ~= 4 and index ~= slot and not (off and index == OFF_HAND) then
      local link, pending = inventoryLink(index)
      if pending then return nil, nil, true end
      local set, loading = itemSet(link)
      if loading then return nil, nil, true end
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
        unscored = unscored or bonus.unscored
        local changed = after >= pieces and gained or lost
        fillFromCatalog(changed, bonus, spec, true)
        addConditions(changed, bonus, spec)
      end
    end
  end
  check(oldSet)
  check(newSet)
  check(offSet)
  return gained, lost, nil, unscored
end

-- Switching shield or dual-wield status can revalue retained equipment.
-- One tooltip can compare Arms and Protection, so cache the unweighted
-- stats, including active thresholds and the optional effect estimates.
local function equippedSetupStats(spec, sheet)
  if sheet.setupStats then return sheet.setupStats end
  local total, sets = {timed={}}, {}
  local school = resistanceSchool()
  local function add(to, stats)
    if not stats then return end
    to[BLOCK] = (to[BLOCK] or 0) + (stats[BLOCK] or 0)
    to[BLOCK_VALUE] = (to[BLOCK_VALUE] or 0) + (stats[BLOCK_VALUE] or 0)
    to[PHYSICAL] = (to[PHYSICAL] or 0) + (stats[PHYSICAL] or 0)
    if school then to[school] = (to[school] or 0) + (stats[school] or 0) end
  end
  for slot = 1, RANGED_SLOT do
    if slot ~= 4 then
      local link, pending = inventoryLink(slot)
      if pending then return end
      if link then
        local stats, _, level, loc, effect = itemStats(link, slot, false, false, nil, nil, spec, true)
        if not SLOTS[loc] or catalogPending(link, level) then return end
        add(total, stats)
        local average = averageStats(effect, spec)
        add(total.timed, average)
        if school and average then total.timedHealth = (total.timedHealth or 0) + gearHealth(average) end
        local set = effect and effect.set
        if set then sets[set] = (sets[set] or 0) + 1 end
      end
    end
  end
  for set, count in pairs(sets) do
    for pieces, bonus in pairs(QuestRelay.ForeverSetBonuses[set]) do
      if count >= pieces then
        local stats = {}
        fillFromCatalog(stats, bonus, spec, true)
        addConditions(stats, bonus, spec)
        add(total, stats)
      end
    end
  end
  add(total, total.timed)
  sheet.setupStats = total
  return total
end

-- Item scores use current maximum health on both sides. Changing health
-- also changes the value of every point of resistance in the new outfit.
local function resistanceAdjustment(weights, spec, sheet, old, off, new, lost, gained)
  local school = resistanceSchool()
  if not school then return 0 end
  local function resistance(stats)
    return stats and ((stats[school] or 0) + (stats.timedResistance or 0)) or 0
  end
  local delta = gearHealth(new) + gearHealth(gained) - gearHealth(old) - gearHealth(off) - gearHealth(lost)
  local change = resistance(new) + resistance(gained) - resistance(old) - resistance(off) - resistance(lost)
  if delta == 0 and change == 0 then return 0 end
  local scale = resistanceScale(weights)
  if scale == 0 then return 0 end
  local total = equippedSetupStats(spec, sheet)
  if not total then return end
  -- statScore already included the permanent health times the change in
  -- resistance. Include the average health of worn procs in that term too.
  return (delta * (resistance(total) + change) + (total.timedHealth or 0) * change) * scale
end

local function shieldAdjustment(weights, spec, slot, equipLoc, old, off, new, lost, gained, sheet)
  if not weights.__preset or not (weights[BLOCK] or weights[BLOCK_VALUE]) then return 0, 0 end
  local removed = blockScore(weights, old) + blockScore(weights, off) + blockScore(weights, lost)
  local added = blockScore(weights, new) + blockScore(weights, gained)
  local replaces = slot == OFF_HAND or equipLoc == "INVTYPE_2HWEAPON"
  if not replaces and removed == 0 and added == 0 then return 0, 0 end
  local held, pending = inventoryLink(OFF_HAND)
  local location = equipLocation(held)
  if pending or (held and not SLOTS[location]) then return end
  local before = location == "INVTYPE_SHIELD"
  local after = (not replaces and before) or equipLoc == "INVTYPE_SHIELD"
  if before ~= after then
    local total = equippedSetupStats(spec, sheet)
    if not total then return end
    -- The displaced items and lost thresholds are already in the baseline.
    local retained = blockScore(weights, total) - removed
    return before and retained or -removed, after and retained or -added, blockScore(weights, total.timed) ~= 0
  end
  if before then return 0, 0 end
  return -removed, -added, false, true
end

-- Forever bosses (+3 levels) at trained weapon skill, in percentage points.
-- See WoWSims sim/core/target.go and sim/core/spell_outcome.go.
local BOSS_DODGE, BOSS_PARRY = 6.5, 14
local function hitCap(kind)
  return kind == "spell" and 17 or 8
end

-- Use the character sheet's rating conversion when available. Forever's
-- standard conversion is ten rating per percent for both hit and expertise.
local function ratingBonus(index)
  local bonus = liveNumbers(GetCombatRatingBonus, index)
  local rating = liveNumbers(GetCombatRating, index)
  if rating and rating > 0 and bonus and bonus > 0 then return bonus, rating / bonus end
  -- With zero rating the ratio is 0/0. Clients with a direct conversion
  -- API can still tell us how much the first ten points would grant.
  local converted = liveNumbers(GetCombatRatingBonusForCombatRatingValue, index, 10)
  local cost = converted and converted > 0 and 10 / converted or 10
  -- Don't let a partial zero bonus erase readable, positive rating.
  if rating and rating > 0 then return rating / cost, cost end
  return bonus or (rating and rating / cost), cost
end

local function hasFixedModifier(row)
  return row and (row.rangedHit or row.meleeHit or row.physicalHit or row.spellHit or row.fixedExpertise)
end

-- When ratings are live but a percentage modifier is missing or zero,
-- only inspect the few pieces that can supply that modifier. In particular
-- don't ask for native stats on every equipped item on each hover.
local function modifierItem(slot)
  local id = liveNumbers(GetInventoryItemID, "player", slot)
  local link, waiting
  if not id or id == 0 then
    link, waiting = inventoryLink(slot)
    if not link then return nil, waiting end
    id = itemID(link)
  end
  local row = QuestRelay.ForeverGear and QuestRelay.ForeverGear[id]
  local effect = QuestRelay.ForeverGearEffects and QuestRelay.ForeverGearEffects[id]
  -- Head and leg enchants and ranged scopes can carry fixed Hit even
  -- when the base item has no percentage bonus.
  if hasFixedModifier(row) or (effect and effect.set) or slot == 1 or slot == 7 or slot == RANGED_SLOT then
    if link then return link end
    return inventoryLink(slot)
  end
end

-- If live ratings are hidden, count permanent Hit and Expertise on the
-- equipped outfit once. Both estimates include active set bonuses.
local function equippedRatings(fixedOnly)
  if not GetInventoryItemLink then return end
  local read = fixedOnly and modifierItem or inventoryLink
  local totals, sets = {hit=0, expertise=0, fixedExpertise=0, melee=0, ranged=0, spell=0, rangedBonus=0}, {}
  local function add(row, native, expertise)
    if totals.hit then totals.hit = totals.hit + (native or row.hit or 0) end
    if totals.expertise then
      totals.expertise = totals.expertise + (expertise or row.expertise or 0) - 10 * (row.fixedExpertise or 0)
    end
    totals.fixedExpertise = totals.fixedExpertise + (row.fixedExpertise or 0)
    -- Fixed percentages can also be present in a live modifier. Keep
    -- those separate from the rating until we know which API is readable.
    if not native then
      totals.melee = totals.melee + (row.meleeHit or row.physicalHit or 0)
      totals.ranged = totals.ranged + (row.rangedHit or row.physicalHit or 0)
      totals.spell = totals.spell + (row.spellHit or 0)
    end
    totals.rangedBonus = totals.rangedBonus + (row.rangedHit or 0)
  end
  for slot = 1, RANGED_SLOT do
    if slot ~= 4 then -- shirt
      local link, waiting = read(slot)
      if waiting then return end
      if link then
        local level = select(4, itemInfo(link))
        if catalogPending(link, level) then return end
        local row, effect = catalogItem(link, level)
        local enchant = gearEnchant(link)
        if enchant and hasFixedModifier(enchant.fixed) then add(enchant.fixed) end
        if fixedOnly then
          if hasFixedModifier(row) then add(row, nativeStats(link)[HIT]) end
        else
          local stats, loaded, hidden = nativeStats(link)
          if not (row or effect or loaded) then return end
          if hidden and hidden[HIT] and not (row and row.hit) then totals.hit = nil end
          if hidden and hidden[EXPERTISE] and not (row and row.expertise) then totals.expertise = nil end
          add(row or {}, stats[HIT], stats[EXPERTISE])
        end
        local set = effect and effect.set
        if set then sets[set] = (sets[set] or 0) + 1 end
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

local function equipmentRating(sheet, kind, fixedOnly)
  if fixedOnly and (not sheet.ratings or sheet.ratings[kind] == nil) then
    if not sheet.modifiers then sheet.modifiers = equippedRatings(true) or {} end
    return sheet.modifiers[kind]
  end
  if not sheet.ratings then sheet.ratings = equippedRatings() or {} end
  return sheet.ratings[kind]
end

local function equipmentExpertise(sheet, cost)
  local rating = equipmentRating(sheet, "expertise")
  if rating then return rating / cost + sheet.ratings.fixedExpertise end
end

local function hitRatingIndex(kind)
  return kind == "spell" and (CR_HIT_SPELL or 8)
    or kind == "ranged" and (CR_HIT_RANGED or 7) or (CR_HIT_MELEE or 6)
end

-- A snapshot lasts for one tooltip or reward list. The next comparison
-- always sees the current gear, buffs and talents.
local function currentHit(kind, sheet)
  sheet = sheet or {}
  local reading = sheet[kind]
  if reading then return reading.total, reading.cost, reading.estimated end
  local bonus, cost = ratingBonus(hitRatingIndex(kind))
  local estimated, fixed = false, 0
  if (not bonus or bonus == 0) and isForever() then
    -- The client can report two zeros while the character sheet loads.
    -- Keep a real zero unless the equipped outfit confirms positive Hit.
    local equipped = equipmentRating(sheet, "hit")
    if not equipped then
      sheet.hitUnavailable = true
      return
    end
    if not bonus or equipped > 0 then
      bonus = equipped / cost
      sheet.equippedHit, estimated, fixed = true, true, sheet.ratings[kind]
    end
  end
  if not bonus then return end
  local read = GetHitModifier
  if kind == "spell" then read = GetSpellHitModifier
  elseif kind == "ranged" then read = GetRangedHitModifier or (not isForever() and GetHitModifier) end
  local modifier = liveNumbers(read)
  -- Eye of the Beast (13968) adds 7% to the live spell modifier for
  -- 20 seconds. Its uptime is scored separately from permanent Hit.
  if kind == "spell" and isForever() and modifier and modifier >= 7 and hasPlayerAura(1287840) then
    modifier = modifier - 7
  end
  if (not modifier or modifier == 0) and isForever() then
    fixed = equipmentRating(sheet, kind, true)
    if not fixed then
      sheet.hitUnavailable = true
      return
    end
    if modifier == nil then sheet.modifierEstimated, estimated = true, true end
    if fixed > 0 then estimated = true end
  end
  -- A nonzero modifier already includes active percentage bonuses. If
  -- the client reports zero, use the known gear bonuses for both hands.
  local total = bonus + ((modifier and modifier ~= 0) and modifier or fixed)
  sheet[kind] = {total=total, bonus=bonus, cost=cost, estimated=estimated}
  return total, cost, estimated
end

-- Use the two equipped slots, not the ability to dual wield. Keep only the
-- current setup in the snapshot since each reward can change it differently.
local function dualWield(sheet, slot, equipLoc)
  if sheet.dual == nil then
    local off, pendingOff = inventoryLink(OFF_HAND)
    local main, pendingMain = inventoryLink(MAIN_HAND)
    if pendingOff or pendingMain then return end
    local location = equipLocation(off)
    if off and not SLOTS[location] then return end
    sheet.offWeapon = MELEE_WEAPON_SLOTS[location] == true
    sheet.mainWeapon = main ~= nil
    sheet.dual = sheet.mainWeapon and sheet.offWeapon
  end
  local after = sheet.dual
  if slot == OFF_HAND then after = sheet.mainWeapon and MELEE_WEAPON_SLOTS[equipLoc] == true
  elseif slot == MAIN_HAND then after = sheet.offWeapon and equipLoc ~= "INVTYPE_2HWEAPON" end
  return sheet.dual, after
end

local function physicalDamage(stats)
  return stats and ((stats[PHYSICAL] or 0) + (stats.timedPhysical or 0)) or 0
end

-- Item and set scores already include the single-weapon rate. Only the
-- difference belongs here, once per point regardless of its source.
local function physicalAdjustment(weights, spec, slot, equipLoc, old, off, new, lost, gained, sheet)
  local model = weights.__warriorWeapons
  if not model or model.dualPhysical == weights[PHYSICAL] then return 0, 0 end
  local removed = physicalDamage(old) + physicalDamage(off) + physicalDamage(lost)
  local added = physicalDamage(new) + physicalDamage(gained)
  if not model[slot] and removed == 0 and added == 0 then return 0, 0 end
  local dual, nextDual = dualWield(sheet, slot, equipLoc)
  if dual == nil then return end
  local estimated = false
  if dual ~= nextDual then
    local total = equippedSetupStats(spec, sheet)
    if not total then return end
    local retained = total[PHYSICAL] - removed
    removed, added = total[PHYSICAL], retained + added
    estimated = (total.timed[PHYSICAL] or 0) ~= 0
  end
  local difference = model.dualPhysical - weights[PHYSICAL]
  return dual and removed * difference or 0, nextDual and added * difference or 0, estimated
end

-- A stat weight measures a small change within a build. It doesn't tell
-- us the cost of leaving that build. Anchor the two setups to paired
-- simulations (NOTICE.md) and scale down the bonus on leveling weapons.
-- Fury's bonus scales with off-hand DPS. Attribute it to that hand on
-- both sides so a projected off-hand score still matches once equipped.
local function weaponSetup(weights, spec, slot, dual, stats, otherStats)
  if not dual then return 0, 0 end
  local model = weights.__warriorWeapons
  local mh, oh = stats, otherStats
  if slot == OFF_HAND then mh, oh = otherStats, stats end
  local offBonus = spec == "arms" and WEAPONMASTER[OFF_HAND][oh.weaponSubclass] or 0
  local left = spec == "protection" and oneHandAdjustment(weights, MAIN_HAND, mh, 0) or 0
  local right = oneHandAdjustment(weights, OFF_HAND, oh, offBonus)
  if spec == "arms" and mh.weaponSubclass == weaponTypes.Mace1H and oh.weaponSubclass == mh.weaponSubclass
      and mh.swingSpeed and oh.swingSpeed then
    -- Both hands include Weaponmaster. Subtract the smaller scaled bonus
    -- so the stronger mace keeps the shared armor reduction in either hand.
    right = right - offBonus * math.min(1, mh[DPS] / 40, oh[DPS] / 40)
  end
  if model.dualBonus and oh.swingSpeed then
    right = right + model.dualBonus * math.min(1, oh[DPS] / 40)
  end
  if slot == OFF_HAND then return right, left end
  return left, right
end

-- Forever adds each hand's modifier to the same rating bonus. Its headline
-- Hit is the largest of several values and may include off-hand-only talents.
local function offHandHit(sheet)
  local reading = sheet.melee
  if not reading.offTotal then
    local modifier = liveNumbers(GetOffhandHitModifier)
    reading.offEstimated = modifier == nil
    if modifier == 0 then
      -- A readable main-hand modifier need not be available for the off hand.
      modifier = equipmentRating(sheet, "melee", true)
      if not modifier then
        sheet.hitUnavailable = true
        return
      end
      reading.offFromGear = modifier > 0
      reading.offEstimated = modifier > 0
    end
    reading.offTotal = modifier and reading.bonus + modifier or reading.total
  end
  return reading.offTotal, reading.offEstimated
end

-- Flask of Natural Precision grants 2% to both hands in Mount Hyjal,
-- Hyjal Summit and The Barrow Deeps. Live totals already include it.
-- Check the zone only for an active flask and a missing hand reading.
local function flaskExpertise(values)
  if values.flask == nil then
    values.flask = 0
    if isForever() and QuestRelay.PlayerPos and hasPlayerAura(1293742) then
      local ok, _, _, _, area = pcall(QuestRelay.PlayerPos, QuestRelay)
      if ok and not (issecretvalue and issecretvalue(area)) and (area == 616 or area == 16597 or area == 16871) then
        values.flask = 2
      end
    end
  end
  return values.flask
end

local function currentExpertise(sheet)
  local values = sheet.expertise
  if not values then
    local bonus, cost = ratingBonus(CR_EXPERTISE or 24)
    -- A zero rating is only reliable when worn gear agrees. If the
    -- inventory is also loading, follow the missing-rating path.
    if bonus == 0 and equipmentRating(sheet, "expertise") ~= 0 then bonus = nil end
    -- Forever's PaperDollFrame_SetExpertise uses GetExpertise directly
    -- as a percentage. A rating alone omits non-rating bonuses.
    local main, off = liveNumbers(GetExpertise)
    -- While changing weapons a hand can still report its inactive zero.
    -- Shared rating applies to both active hands. Keep different nonzero
    -- readings, which may include hand-specific modifiers.
    local shared = bonus
    if not shared then shared = equipmentExpertise(sheet, cost)
    elseif shared == 0 then shared = equipmentRating(sheet, "fixedExpertise", true) end
    values = {bonus=bonus, cost=cost}
    local function usable(value)
      if value ~= 0 or (shared == 0 and flaskExpertise(values) == 0) then return value end
    end
    main, off = usable(main), usable(off)
    if (not main or not off) and GetExpertisePercent then
      local first, second = liveNumbers(GetExpertisePercent)
      main, off = main or usable(first), off or usable(second)
    end
    values[MAIN_HAND], values[OFF_HAND] = main, off
    sheet.expertise = values
  end
  local total = values[MAIN_HAND]
  if total then return total, values.cost end
  -- Rating omits direct percentages such as Deathbone Guardian's 5pc.
  -- The full equipment estimate already includes them at their fixed percent.
  if values.bonus then
    local fixed = equipmentRating(sheet, "fixedExpertise", true)
    if fixed == 0 and flaskExpertise(values) == 0 then
      return values.bonus, values.cost, (GetExpertise or GetExpertisePercent) ~= nil
    end
    if fixed then total = values.bonus + fixed end
  else
    total = equipmentExpertise(sheet, values.cost)
  end
  if not total then
    sheet.expertiseUnavailable = true
    return
  end
  sheet.expertiseEstimated = true
  return total + flaskExpertise(values), values.cost, true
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
  if extra.fixedExpertise then stats.fixedExpertise = (stats.fixedExpertise or 0) + extra.fixedExpertise end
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

-- The pre-cap weight was measured with off-hand specials already capped.
-- Only the auto-attack portion splits by hand, up to 27% on each. A nil
-- offset means single wield, zero means both weapons have the same Hit.
local function hitLoss(stats, weights, room, cost, offOffset, switching)
  local raw = weights[HIT] - (weights.__spellHit or 0)
  local below, above = weights.__specialHit or raw, weights.__dualHit or raw / 3
  local function credit(points)
    local value = math.min(points, math.max(0, room)) * below
    if offOffset then
      local extra = math.max(0, points - room)
      local limit = DUAL_MISS_PENALTY * cost
      local main = math.min(extra, limit)
      local off = math.min(extra, math.max(0, limit - offOffset))
      value = value + (main + (off - main) * OFF_HAND_AUTO_SHARE) * above
    end
    return value
  end
  local points = hitPoints(stats, cost)
  local permanent = credit(points)
  -- Switching to or from dual wield also changes the value of excess Hit
  -- on retained equipment. Otherwise compare just the two items' Hit.
  local useful = permanent - (switching and 0 or credit(0))
  if stats.timedHit then
    local uptime = stats.hitUptime or 1
    local active = points + stats.timedHit * cost / 10 / uptime
    useful = useful + uptime * (credit(active) - permanent)
  end
  return ((stats[HIT] or 0) + (stats.timedHit or 0)) * raw - useful
end

-- Changing a different slot can waste part of a retained trinket's hit buff.
local function retainedHitDelta(weights, slot, old, new, sheet, spec)
  if not weights[HIT] or (old[HIT] == new[HIT] and old.fixedHit == new.fixedHit) or not isForever()
    or (QuestRelayDB and QuestRelayDB.settings and QuestRelayDB.settings.gearEstimateEffects == false) then return 0 end
  local weight = weights.__spellHit or (attackChannel(spec) == "spell" and weights[HIT])
  if not weight then return 0 end
  for index = 13, 14 do
    local trinket, pending = inventoryLink(index)
    if pending then return nil end
    local average, waiting = effectField(index ~= slot and trinket, "average", "spellHit")
    if waiting then return nil end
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

local function capLosses(weights, spec, slot, equipLoc, old, new, sheet)
  if not isForever() then return 0, 0 end
  old, new = old or emptyStats, new or emptyStats
  local hit = weights[HIT] and (old[HIT] or new[HIT] or old.timedHit or new.timedHit)
  if not hit and weights[HIT] and (slot == MAIN_HAND or slot == OFF_HAND) and attackChannel(spec) == "melee" then
    local dual, nextDual = dualWield(sheet, slot, equipLoc)
    if dual == nil then return nil end
    hit = dual ~= nextDual
  end
  local ranged = weights[RANGED_HIT] and (old[RANGED_HIT] or new[RANGED_HIT]
    or old[HIT] ~= new[HIT] or old.fixedHit ~= new.fixedHit)
  local expertise = weights[EXPERTISE] and (old[EXPERTISE] or new[EXPERTISE])
  local dual, nextDual
  if weights[EXPERTISE] and (expertise or slot == MAIN_HAND or slot == OFF_HAND) then
    dual, nextDual = dualWield(sheet, slot, equipLoc)
    if dual == nil then return nil end
    expertise = expertise or dual ~= nextDual
  end
  if not (hit or ranged or expertise or old.timedSpell or new.timedSpell) then return 0, 0 end
  local before, after, estimated = 0, 0, false
  if hit then
    local kind = attackChannel(spec)
    local total, cost, approx = currentHit(kind, sheet)
    estimated = approx
    if total then
      local room = (hitCap(kind) - total) * cost + hitPoints(old, cost)
      local dual, nextDual, offOffset
      if kind == "melee" then
        dual, nextDual = dualWield(sheet, slot, equipLoc)
        if dual == nil then return nil end
        if dual or nextDual then
          local offTotal, offEstimated = offHandHit(sheet)
          if not offTotal then return nil end
          offOffset = (offTotal - total) * cost
          estimated = estimated or offEstimated
        end
        if sheet.previewSpec == spec then sheet.previewDual = nextDual end
      end
      before = hitLoss(old, weights, room, cost, dual and offOffset, dual ~= nextDual)
      after = hitLoss(new, weights, room, cost, nextDual and offOffset, dual ~= nextDual)
    else return nil end
  end
  -- Paladins have a separate weight for ranged-only percentages. Shared
  -- rating also fills the ranged cap and has already been scored above.
  if ranged then
    local total, cost, approx = currentHit("ranged", sheet)
    estimated = estimated or approx
    if total then
      local oldShared, newShared = hitPoints(old, cost) / cost, hitPoints(new, cost) / cost
      local room = hitCap("ranged") - total + (old[RANGED_HIT] or 0) + oldShared
      local retained = 0
      if oldShared ~= newShared and math.max(oldShared, newShared) > room then
        local bonus = equipmentRating(sheet, "rangedBonus", true)
        if not bonus then return nil end
        retained = math.max(0, bonus - (old[RANGED_HIT] or 0))
      end
      -- Ignore any excess already on the other slots, just as for melee.
      local base = math.min(retained, math.max(0, -room))
      local function excess(stats)
        local rangedOnly = retained + (stats[RANGED_HIT] or 0)
        local space = math.max(0, room + retained - hitPoints(stats, cost) / cost)
        return (math.max(0, rangedOnly - space) - base) * weights[RANGED_HIT]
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
    -- Expertise rating is shared regardless of the slot that supplies it.
    -- Applying different caps to a dagger and gloves makes the final score
    -- depend on which was equipped first. Use the same mix for every slot.
    local total, cost, approx = currentExpertise(sheet)
    estimated = estimated or approx
    if total then
      local off = sheet.expertise[OFF_HAND]
      if nextDual and not dual and off and off > 0 and off >= (sheet.expertise.bonus or 0) then
        -- A readable hand can include a shared buff or its own bonus.
        -- Retain it when consistent with the shared rating. The weapon
        -- change can still affect the bonus, so flag this as an estimate.
        sheet.expertiseEstimated, estimated = true, true
      elseif (dual and not off) or (nextDual and not dual) then
        -- Use the same shared bonuses for a hidden hand and a shield's
        -- inactive off hand. The inventory estimate includes fixed sets.
        local bonus = sheet.expertise.bonus
        if not bonus then
          bonus = equipmentExpertise(sheet, cost)
        elseif bonus < total then
          local fixed = equipmentRating(sheet, "fixedExpertise", true)
          bonus = fixed and (bonus + fixed)
        end
        if not bonus then
          sheet.expertiseUnavailable = true
          return nil
        end
        if bonus < total then bonus = bonus + flaskExpertise(sheet.expertise) end
        off = math.min(total, bonus)
        if off ~= total or (dual and sheet.expertise[MAIN_HAND] and (old[EXPERTISE] or new[EXPERTISE])) then
          sheet.expertiseEstimated, estimated = true, true
        end
      end
      if (dual or nextDual) and off ~= total then estimated = true end
      local function points(stats)
        return (stats[EXPERTISE] or 0) + (stats.fixedExpertise or 0) * (cost - 10)
      end
      local room = (BOSS_DODGE - total) * cost + points(old)
      local offRoom = room + (total - (off or total)) * cost
      -- Bosses can still parry a tank after dodge reaches zero at 6.5%.
      local parry = spec == "protection" and (BOSS_PARRY - BOSS_DODGE) * cost or 0
      local function loss(rating, both)
        local main = unused(rating, room, parry, 0.5)
        if not both then return main end
        return main + (unused(rating, offRoom, parry, 0.5) - main) * OFF_HAND_AUTO_SHARE
      end
      -- Crossing between one and two weapons also changes the value of
      -- retained Expertise. Keep the baseline common to both outfits.
      local base = loss(0, dual and nextDual)
      local function excess(stats, both)
        local rating = points(stats)
        return (loss(rating, both) - base + (stats[EXPERTISE] or 0) - rating) * weights[EXPERTISE]
      end
      before, after = before + excess(old, dual), after + excess(new, nextDual)
    else return nil end
  end
  return before, after, estimated
end

-- A tooltip can compare a particular slot. Rewards use the best legal swap.
-- The fourth result distinguishes missing information from an illegal swap.
function QuestRelay:ItemUpgrade(link, specKey, slot, sheet)
  local equipLoc = equipLocation(link)
  if not equipLoc then return nil, nil, nil, true end
  local slots, waiting = comparisonSlots(equipLoc)
  if waiting and slot ~= MAIN_HAND then return nil, nil, nil, true end
  if not slots then return nil end
  if slots[1] == MAIN_HAND or slots[1] == OFF_HAND then
    for _, hand in ipairs(BOTH_HANDS) do
      local held, pending = inventoryLink(hand)
      if pending or (held and not SLOTS[equipLocation(held)]) then return nil, nil, nil, true end
    end
  end
  if not slot and #slots > 1 then
    local best, share, estimated, bestSlot, score, scoreEstimated, unscoredSwap
    sheet = sheet or {}
    for _, candidate in ipairs(slots) do
      local gain, ratio, approx, pending, _, effective = self:ItemUpgrade(link, specKey, candidate, sheet)
      if pending then return nil, nil, nil, true end
      if gain and (not best or gain > best) then
        best, share, estimated, bestSlot, score = gain, ratio, approx, candidate, effective
        scoreEstimated, unscoredSwap = sheet.scoreEstimated, sheet.unscoredSwap
      end
    end
    sheet.scoreEstimated, sheet.unscoredSwap = scoreEstimated, unscoredSwap
    return best, share, estimated, nil, INVENTORY_SLOT_LABEL[bestSlot], score
  end
  slot = slot or slots[1]
  if slot ~= slots[1] and slot ~= slots[2] then return nil end
  if slot == OFF_HAND and equipLocation(inventoryLink(MAIN_HAND)) == "INVTYPE_2HWEAPON" then
    return nil
  end
  if equipLoc == "INVTYPE_WEAPONOFFHAND" and not MELEE_WEAPON_SLOTS[equipLocation(inventoryLink(OFF_HAND))] then
    local trained, pending = trainedDualWield()
    if trained == false then return nil end
    if pending then return nil, nil, nil, true end
  end
  sheet = sheet or {}
  local conflict, pending = conflictsWithOtherSlot(link, slot, equipLoc, sheet)
  if pending then return nil, nil, nil, true end
  if conflict then return nil end
  specKey = specKey or self:ActiveSpec()
  if specKey == "assassination" and (slot == MAIN_HAND or slot == OFF_HAND) then
    local breaks, waiting = breaksMutilate(self, link, sheet)
    if waiting then return nil, nil, nil, true end
    if breaks then
      sheet.lostMutilate = true
      return nil
    end
  end
  local current, worn, wornSlot, wornEstimate, oldStats = equippedBaseline(self, slots, specKey, slot)
  if not current then return nil, nil, nil, true end
  -- Equivalent links can differ in padding and display level. Use the
  -- same inventory tooltip on both sides of an equipped comparison.
  local same = sameGearLink(link, worn)
  if same then link = worn end
  local newScore, estimated, newStats = itemScore(self, link, specKey, slot, same and wornSlot)
  if not newScore then return nil, nil, nil, true end
  if sheet.reward and (newStats.pendingDefense or (oldStats and oldStats.pendingDefense)) then
    return nil, nil, nil, true
  end
  local off = displacedOffHand(equipLoc)
  local offStats, offEstimate
  if off then
    local offScore
    offScore, offEstimate, offStats = itemScore(self, off, specKey, OFF_HAND, OFF_HAND)
    if not offScore or (sheet.reward and offStats.pendingDefense) then return nil, nil, nil, true end
    current = current + offScore
    oldStats = addRatings(oldStats, offStats)
  end
  local gained, lost, setPending, unscored = changedSets(link, wornSlot, worn, off, specKey)
  if setPending then return nil, nil, nil, true end
  local weights = self:WeightsFor(specKey)
  local adjustment = resistanceAdjustment(weights, specKey, sheet, oldStats, offStats, newStats, lost, gained)
  if not adjustment then return nil, nil, nil, true end
  if adjustment ~= 0 then newScore, estimated = newScore + adjustment, true end
  local previousBlock, nextBlock, estimatedBlock, inactive = shieldAdjustment(weights, specKey,
    wornSlot, equipLoc, oldStats, offStats, newStats, lost, gained, sheet)
  if not previousBlock then return nil, nil, nil, true end
  current, newScore = current + previousBlock, newScore + nextBlock
  -- A proc on displaced gear can make the gain approximate even when
  -- the replacement itself has an exact score.
  local scoreEstimated = (estimated and not (inactive and newStats.blockOnlyEstimate))
    or (estimatedBlock and equipLoc == "INVTYPE_SHIELD")
  estimated = estimatedBlock or scoreEstimated
    or (wornEstimate and not (inactive and oldStats.blockOnlyEstimate))
    or (offEstimate and not (inactive and offStats.blockOnlyEstimate))
  local previousPhysical, nextPhysical, estimatedPhysical = physicalAdjustment(weights, specKey,
    wornSlot, equipLoc, oldStats, offStats, newStats, lost, gained, sheet)
  if not previousPhysical then return nil, nil, nil, true end
  current, newScore = current + previousPhysical, newScore + nextPhysical
  estimated = estimated or estimatedPhysical
  scoreEstimated = scoreEstimated or (estimatedPhysical and nextPhysical ~= 0)
  if weights.__warriorWeapons and weights.__warriorWeapons[wornSlot] then
    local dual, nextDual = dualWield(sheet, wornSlot, equipLoc)
    if dual == nil then return nil, nil, nil, true end
    local other, otherStats = off, offStats
    if (dual or nextDual) and not other then
      local hand = wornSlot == MAIN_HAND and OFF_HAND or MAIN_HAND
      other = inventoryLink(hand)
      local _, _, held = itemScore(self, other, specKey, hand, hand)
      if not held then return nil, nil, nil, true end
      otherStats = held
    end
    local before, prevOther = weaponSetup(weights, specKey, wornSlot, dual, oldStats, otherStats)
    local after, nextOther = weaponSetup(weights, specKey, wornSlot, nextDual, newStats, otherStats)
    current, newScore = current + before, newScore + after
    if off then current = current + prevOther
    else newScore = newScore + (nextOther - prevOther) end
    estimated = estimated or before ~= 0 or after ~= 0 or prevOther ~= nextOther
    scoreEstimated = scoreEstimated or after ~= 0 or (not off and nextOther ~= prevOther)
  end
  if (wornSlot == MAIN_HAND or wornSlot == OFF_HAND) and attackChannel(specKey) == "melee" then
    local delta = retainedSwingDelta(weights, specKey, wornSlot, oldStats, newStats, off)
    if not delta then return nil, nil, nil, true end
    if delta ~= 0 then newScore, estimated, scoreEstimated = newScore + delta, true, true end
  end
  if gained then
    newScore = newScore + statScore(gained, weights, 0)
    current = current + statScore(lost, weights, 0)
    oldStats, newStats = addRatings(oldStats, lost), addRatings(newStats, gained)
  end
  local oldLoss, newLoss, estimatedHit = capLosses(weights, specKey, wornSlot, equipLoc, oldStats, newStats, sheet)
  if not oldLoss then return nil, nil, nil, true end
  estimated = estimated or estimatedHit
  scoreEstimated = scoreEstimated or (estimatedHit and (newLoss ~= 0 or newStats[HIT]
    or newStats[RANGED_HIT] or newStats[EXPERTISE] or newStats.timedHit or newStats.timedSpell))
  -- The tooltip can reuse the full swap and the same live readings as the
  -- score. Only permanent Hit changes affect the projected character sheet.
  if sheet and sheet.previewSpec == specKey then
    sheet.oldStats, sheet.newStats = oldStats or emptyStats, newStats
  end
  local retained = retainedHitDelta(weights, wornSlot, oldStats or emptyStats, newStats, sheet, specKey)
  if not retained then return nil, nil, nil, true end
  if retained ~= 0 then newScore, estimated, scoreEstimated = newScore + retained, true, true end
  current, newScore = current - oldLoss, newScore - newLoss
  -- Removing fully capped Hit can leave a tiny positive rounding residue.
  -- Treat it as zero so the tooltip shows points instead of dividing by it.
  if math.abs(current) < 0.000001 then current = 0 end
  if math.abs(newScore) < 0.000001 then newScore = 0 end
  local gain = newScore - current
  if math.abs(gain) < 0.000001 then gain = 0 end
  -- Comparing a worn item to itself yields an exact zero change even
  -- when the underlying score includes estimated effects.
  sheet.scoreEstimated = not not scoreEstimated
  sheet.unscoredItem = newStats.unscoredEffect
  sheet.unscoredSwap = newStats.unscoredEffect or unscored or (oldStats and oldStats.unscoredEffect)
    or (offStats and offStats.unscoredEffect)
  return gain, current > 0 and gain / current or nil, estimated and link ~= worn, nil,
    SLOT_LABEL[equipLoc] or INVENTORY_SLOT_LABEL[slot], newScore
end

local function comparisonStat(link, stats, key)
  if key == DPS and link and (stats[DPS] or 0) <= 0 and WEAPON_SLOTS[equipLocation(link)] then
    return nil
  end
  if key == RAP then return stats[RAP] or stats[AP] or 0 end
  return stats[key] or 0
end

function QuestRelay:ItemDeltas(link, slot)
  local equipLoc = equipLocation(link)
  local slots = SLOTS[equipLoc]
  if not slots then return nil end
  local spec = self:ActiveSpec()
  local current, worn, wornSlot = equippedBaseline(self, slots, spec, slot)
  local off, pending = displacedOffHand(equipLoc)
  if not current or pending then return end
  if sameGearLink(link, worn) then link, slot = worn, wornSlot end
  local gained, lost, setPending = changedSets(link, wornSlot, worn, off, spec)
  if setPending then return end
  local newStats, _, _, newLoc = itemStats(link, slot, true, nil, nil, nil, spec, true)
  local oldStats = itemStats(worn, wornSlot, true, nil, nil, nil, spec)
  local offStats, _, _, offLoc = itemStats(off, OFF_HAND, true, nil, nil, nil, spec, true)
  if not newLoc or (off and not offLoc) then return end
  local function change(key)
    local before, after = comparisonStat(worn, oldStats, key), comparisonStat(link, newStats, key)
    local other = comparisonStat(off, offStats, key)
    return before and after and other and (after - before - other
      + (gained and comparisonStat(nil, gained, key) or 0) - (lost and comparisonStat(nil, lost, key) or 0))
  end
  -- Compare the totals for each kind of attack or spell. Equal changes
  -- share one label even when the two items report different stat keys.
  local power = change(POWER)
  local damage, healing = power + change(SP), power + change(HEAL)
  local melee, ranged = change(AP), change(RAP)
  local totals = {
    [POWER] = damage == healing and damage or 0,
    [SP] = damage ~= healing and damage or 0,
    [HEAL] = damage ~= healing and healing or 0,
    [AP] = melee, [RAP] = melee ~= ranged and ranged or 0,
    [CRIT] = change(CRIT) - 14 * change("fixedCrit"),
    [BLOCK] = change(BLOCK) - 5 * change("fixedBlock"),
    [DODGE] = change(DODGE) - 12 * change("fixedDodge"),
    [HASTE] = change(HASTE) - 10 * change("fixedHaste"),
  }
  local parts = {}
  local function append(delta, label, percent)
    if not delta or math.abs(delta) < 0.000001 then return end
    local format = delta % 1 == 0 and "%+d" or math.abs(delta) < 0.05 and "%+.1g" or "%+.1f"
    parts[#parts + 1] = string.format(format, delta) .. (percent and "% " or " ") .. label
  end
  for _, key in ipairs(DELTA_ORDER) do
    local delta = totals[key] or change(key)
    -- Fixed bonuses use ten points per percent internally. Combine them
    -- with actual rating at the character's rate before showing the sign.
    local fixed = key == HIT and change("fixedHit") or key == EXPERTISE and change("fixedExpertise") or 0
    if fixed ~= 0 then
      local index = key == HIT and hitRatingIndex(attackChannel(spec)) or (CR_EXPERTISE or 24)
      local _, cost = ratingBonus(index)
      delta = fixed + (delta - 10 * fixed) / cost
    end
    local label = key == AP and melee ~= ranged and "Melee Attack Power" or STAT_LABELS[key] or key
    append(delta, label, fixed ~= 0)
    if key == CRIT then
      local m, r, s = change("meleeCrit"), change("rangedCrit"), change("spellCrit")
      if m == r and r == s then
        append(m, "Crit", true)
      else
        if m == r then append(m, "Melee and Ranged Crit", true)
        else
          append(m, "Melee Crit", true)
          append(r, "Ranged Crit", true)
        end
        append(s, "Spell Crit", true)
      end
    elseif key == BLOCK then
      append(change("fixedBlock"), "Block Chance", true)
    elseif key == DODGE then
      append(change("fixedDodge"), "Dodge", true)
    elseif key == HASTE then
      append(change("fixedHaste"), "Haste", true)
    end
  end
  if #parts == 0 then return nil end
  return table.concat(parts, ", ")
end

local function tooltipSlot(tooltip)
  if not tooltip or not tooltip.GetOwner then return end
  local ok, owner = pcall(tooltip.GetOwner, tooltip)
  if ok and not (issecretvalue and issecretvalue(owner)) and owner then
    return liveNumbers(owner.GetID, owner)
  end
end

function QuestRelay:IsEquipped(link, tooltip)
  local equipLoc = equipLocation(link)
  local slots = equipLoc == "INVTYPE_WEAPON" and BOTH_HANDS or SLOTS[equipLoc]
  if not slots then return false end
  local owner, match, ambiguous = tooltipSlot(tooltip)
  for _, slot in ipairs(slots) do
    local held, pending = inventoryLink(slot)
    if sameGearLink(link, held) then
      if owner == slot then return true, slot end
      if match then ambiguous = true end
      match = slot
    elseif pending or owner == slot then
      -- The other copy may load first. Don't borrow its slot or score.
      ambiguous = true
    end
  end
  return match ~= nil, not ambiguous and match or nil
end

-- A negative usability flag doesn't say which requirement failed. Only
-- overrule it for a matching red level line with no other red requirement.
-- Weapon and armor proficiencies can appear on the right of the slot.
local function blockedLevel(link, loc, data, expectedName, armorType)
  local lines = tooltipLines(link, data) or (C_TooltipInfo and nativeLines(link, C_TooltipInfo.GetHyperlink, link))
  if not lines then return nil, nil, false end
  if (issecretvalue and issecretvalue(expectedName)) or type(expectedName) ~= "string" then return end
  local found, other, sawSlot, incomplete, redType
  local restriction = false
  local needsType = loc ~= "INVTYPE_CLOAK" and loc ~= "INVTYPE_HOLDABLE"
    and loc ~= "INVTYPE_NECK" and loc ~= "INVTYPE_FINGER" and loc ~= "INVTYPE_TRINKET"
  local function red(r, g, b)
    return r > 0.8 and g < 0.3 and b < 0.3
  end
  -- Lua's %s misses localized nonbreaking, thin and full-width spaces.
  local function plainLabel(text)
    if type(text) ~= "string" then return nil end
    if text:find("|", 1, true) then
      text = text:gsub("|c%x%x%x%x%x%x%x%x",""):gsub("|cn[%w_]+:",""):gsub("|r","")
    end
    if text:find("[\194\226\227\239]") then
      text = text:gsub("\194\160", " "):gsub("\226\128[\128-\143\175]", " ")
        :gsub("\227\128\128", " "):gsub("\239\187\191", " ")
    end
    return trim(text)
  end
  local label = plainLabel(_G[loc])
  expectedName = plainLabel(expectedName)
  local retrieving, loading = plainLabel(RETRIEVING_ITEM_INFO), plainLabel(LOADING)
  local function loadingLabel(text)
    local lower = text:lower()
    return lower == "loading..." or (retrieving and lower == retrieving:lower())
      or (loading and lower == loading:lower())
  end
  -- Check specific templates before "Requires %s". A rank alone can
  -- otherwise look like the name of a profession. Missing values keep
  -- the decision pending, while unrelated red text is harmless.
  local function requirement(text)
    text = text:lower()
    for index,template in ipairs({ITEM_MIN_LEVEL or "Requires Level %d",
        ITEM_CLASSES_ALLOWED or "Classes: %s", ITEM_RACES_ALLOWED or "Races: %s",
        ITEM_MIN_SKILL or "Requires %s (%d)", ITEM_REQ_REPUTATION or "Requires %s - %s",
        ITEM_REQ_SKILL or "Requires %s"}) do
      local pattern = plainLabel(template):lower():gsub("%%%d+%$", "%%")
      pattern = pattern:gsub("([%^%$%(%)%.%[%]%*%+%-%?])", "%%%1")
      pattern = pattern:gsub("%%s", "(.-)"):gsub("%%d", "(%%d*)"):gsub("%s+", "%%s*")
      local first, second = text:match("^" .. pattern .. "$")
      if first then
        -- The template can already be present while a field is loading.
        if not first:find("%S") or loadingLabel(trim(first))
            or (second and (not second:find("%S") or loadingLabel(trim(second)))) then return end
        if index == 1 then return true, tonumber(first) end
        return true
      end
    end
    return false
  end
  for index, line in ipairs(lines) do
    if issecretvalue and issecretvalue(line) then return end
    local slotLine
    for side = 1, 2 do
      local text, color
      if side == 1 then text, color = line.leftText, line.leftColor
      else text, color = line.rightText, line.rightColor end
      if issecretvalue and (issecretvalue(text) or issecretvalue(color)) then return end
      if index == 1 and side == 1 and (not text or text == "") then return end
      local blocked
      if color then
        local r, g, b = color.r, color.g, color.b
        if issecretvalue and (issecretvalue(r) or issecretvalue(g) or issecretvalue(b)) then return end
        blocked = red(r, g, b)
        if blocked and (not text or text == "") then return end
      end
      if text and text ~= "" then
        text = text:gsub("|cnRED_FONT_COLOR:", "|cffff2020")
        -- A red span can veto the item. Other spans say nothing about
        -- the rest of a requirement whose line color hasn't loaded.
        for r, g, b in text:gmatch("|c%x%x(%x%x)(%x%x)(%x%x)") do
          if red(tonumber(r,16)/255, tonumber(g,16)/255, tonumber(b,16)/255) then
            blocked = true
            break
          end
        end
        if blocked == nil and index > 1 then incomplete = true end
        -- A partial tooltip can already contain the red level but still
        -- be missing the slot or the proficiency warning next to it.
        local plain = plainLabel(text)
        if loadingLabel(plain) or (blocked and plain == "") then return end
        if index == 1 and side == 1 then
          -- A requirement or binding line can be the first readable
          -- row on a partial tooltip. Verify the title before overriding
          -- the client's usability check.
          if plain == "" then return end
          if plain ~= expectedName then incomplete = true end
        end
        if side == 1 then slotLine = plain == label end
        -- The proficiency can load before its slot label. Until we
        -- have seen the slot, an uncolored right column may still
        -- turn red, even when both general usability flags are true.
        if needsType and side == 2 and index > 1 and not sawSlot and blocked == nil then return end
        -- During a redraw the previous item's armor type can linger
        -- beside the new slot. Compare the client's localized labels.
        if slotLine and side == 2 and needsType and armorType then
          local expected = plainLabel(armorType)
          if expected and expected ~= "" and plain:lower() ~= expected:lower() then return end
        end
        -- A slot without the item name can veto a choice but cannot
        -- establish that the rest of the requirements have loaded.
        if index > 1 and slotLine and (not needsType or (side == 2 and plain ~= "")) then sawSlot = true end
        if blocked ~= false then
          local required, number = requirement(plain)
          if required == nil then return end
          if number then
            if blocked == nil then return end
            if found and found ~= number then return end
            found = number
          else
            if blocked and index > 1 then other = true end
            if blocked and side == 2 and needsType then redType = true end
            if slotLine or required then
              -- A class-compatible item can still require training.
              -- Wait for the line's color before trusting either flag.
              if blocked == nil then return end
              -- The item name can still be missing on the first read.
              if index == 1 then incomplete = true end
              other, restriction = true, true
            end
          end
        end
      end
    end
  end
  -- A slot may load before the requirements. Only a visible restriction
  -- can explain a veto. Otherwise keep the choice pending.
  if sawSlot and not incomplete and (found or other) then return found or false, not other, restriction end
  -- Even an approved offer can show a red skill before the rest of
  -- the tooltip loads. A nil third result keeps that decision pending.
  -- A red proficiency can appear beside a blank or stale slot label.
  if not restriction and (sawSlot or not redType) then return nil, nil, false end
end

-- Recheck learned proficiencies every time. An upgrade can be worth
-- claiming before it can be equipped. nil keeps an uncertain choice manual.
local function canUseGear(link, offer, data)
  if (issecretvalue and issecretvalue(link)) or not link then return end
  local id = itemID(link)
  local allowed = not offer or offer.usable
  if id and C_PlayerInfo and C_PlayerInfo.CanUseItem then
    local ok, usable = pcall(C_PlayerInfo.CanUseItem, id)
    if not ok or (issecretvalue and issecretvalue(usable)) or type(usable) ~= "boolean" then return end
    allowed = allowed and usable
  end
  if UnitLevel then
    local name, _, _, _, required, _, subtype, _, loc, _, _, itemClass, subclass = itemInfo(link)
    if not loc or (issecretvalue and issecretvalue(required)) then return end
    if offer and SLOTS[loc] then
      -- A second read at valuation can already have different metadata.
      -- Don't discard an upgrade on the strength of a partial first read.
      if issecretvalue and (issecretvalue(itemClass) or issecretvalue(subtype)) then return end
      offer.equipLoc, offer.itemClass, offer.subclass, offer.subtype = loc, itemClass, subclass, subtype
      offer.minimum = required
    end
    local armorType
    if not (issecretvalue and issecretvalue(itemClass)) and itemClass == 4
        and type(subclass) == "number" and subclass >= 1 and subclass <= 4 then
      if issecretvalue and issecretvalue(subtype) then return end
      armorType = subtype
      if not armorType or armorType == "" then
        armorType = ({"Cloth","Leather","Mail","Plate"})[subclass]
      end
    end
    local later = false
    if type(required) == "number" and required > 0 then
      local level = liveNumbers(UnitLevel, "player")
      if not level or level <= 0 then return end
      later = level < required
    end
    if later and not SLOTS[loc] then return false end
    if SLOTS[loc] and not allowed and (offer or later) then
      if type(required) ~= "number" then return end
      if offer and C_Item and C_Item.GetItemInfo and GetItemInfo and GetItemInfo ~= C_Item.GetItemInfo then
        local _, _, _, _, minimum, _, _, _, slot = itemInfo(link, true)
        if slot ~= loc or (issecretvalue and issecretvalue(minimum)) or minimum ~= required then return end
      end
      -- The item cache can still report zero after the tooltip has the
      -- real minimum. A conflict must not send an upgrade to the vendor.
      if not later and required > 0 and not (C_TooltipInfo and C_TooltipInfo.GetHyperlink) then return false end
      local ok, minimum, onlyLevel, restriction = pcall(blockedLevel, link, loc, data, name, armorType)
      if not ok or minimum == nil or (minimum and (not later or minimum ~= required)) then return end
      -- An unexplained warning is not evidence the item will remain
      -- unusable after leveling. Leave the decision pending.
      if not onlyLevel and not restriction then return end
      if later then
        if not minimum then return end
        if not onlyLevel then return false end
      end
    elseif SLOTS[loc] and allowed and (_G[loc] or required)
        and (data or (C_TooltipInfo and C_TooltipInfo.GetHyperlink)) then
      -- A class-compatible reward can still show an unlearned proficiency.
      -- If it also has a level warning that disagrees with the cache,
      -- neither claiming it nor selling the alternative is safe.
      local ok, minimum, _, restriction = pcall(blockedLevel, link, loc, data, name, armorType)
      if not ok or restriction == nil then return end
      if minimum and type(required) == "number" and required > 0 and minimum ~= required then return end
      if restriction then
        if minimum and (not later or minimum ~= required) then return end
        return false
      end
    end
    if later then return true, required end
  end
  return allowed
end

-- The quest window and the character requirement check can each rule out
-- an item. Read an offer once per decision, including its stack size.
function QuestRelay:RewardChoice(index, identityOnly)
  local ok, link = pcall(GetQuestItemLink, "choice", index)
  if not ok or (issecretvalue and issecretvalue(link)) or type(link) ~= "string" then return end
  if not GetQuestItemInfo then return end
  local name, _, count, quality, usable, id
  ok, name, _, count, quality, usable, id = pcall(GetQuestItemInfo, "choice", index)
  if not ok or (issecretvalue and (issecretvalue(count) or issecretvalue(quality)
      or issecretvalue(usable) or issecretvalue(id))) then return end
  if (id and id ~= itemID(link)) or type(count) ~= "number" or count < 1 then return end
  if not id then
    if issecretvalue and issecretvalue(name) then return end
    local label = link:match("|h%[(.-)%]|h")
    if label and name and label ~= name then return end
  end
  if usable ~= true and usable ~= false and usable ~= 1 and usable ~= 0 then return end
  local offer = {link=link, usable=usable == true or usable == 1, count=count, quality=quality}
  -- Preserve the button's own flag independently of our training and
  -- level checks. Verifying the ranked list needs no second gear scan.
  offer.buttonUsable = offer.usable
  if identityOnly then return offer end
  offer.usable = canUseGear(link, offer)
  if offer.usable ~= nil then return offer end
end

-- A relic can have only a spell effect. Even an item with permanent
-- stats may depend entirely on an unscored effect for the chosen spec.
local function unscoredReward(link, score, sheet)
  if score == 0 then return sheet.unscoredItem end
  -- A two-hander can block an off-hand comparison entirely. A base
  -- stat row alone does not establish that its effect is expendable.
  if score and QuestRelay.ForeverGear and QuestRelay.ForeverGear[itemID(link)] then return false end
  return effectField(link, "unscored")
end

function QuestRelay:BestUpgrade(choices, specKey, offers)
  local best, bestGain
  local sheet = {reward=true}
  for index = 1, choices do
    local offer = offers and offers[index] or self:RewardChoice(index)
    if not offer then return nil, true end
    if offer.usable then
      local gain, _, _, pending, _, score = self:ItemUpgrade(offer.link, specKey, nil, sheet)
      if pending then return nil, true end
      local unscored, loading = unscoredReward(offer.link, score, sheet)
      if loading then return nil, true end
      if unscored then return nil, false, "unscored" end
      if gain and gain > 0 and (not bestGain or gain > bestGain) then
        best, bestGain = index, gain
      end
    end
  end
  return best
end

-- A subtraction can land just below a cent or a half-cent. Round the
-- magnitude explicitly, keeping real nonzero scores smaller than a cent.
function QuestRelay:GearScoreText(score, estimated)
  local points = math.abs(score)
  local prefix = (estimated and "~" or "") .. (score < 0 and "-" or "")
  if points > 0 and points < 0.01 - 1e-12 then return prefix .. "<0.01" end
  return prefix .. string.format("%.2f", math.floor(points * 100 + 0.5 + 1e-10) / 100)
end

-- A nonpositive equipped score has no useful percentage baseline. The
-- signed point gain still includes caps, effects and any displaced gear.
function QuestRelay:GearChangeText(gain, share, estimated)
  if gain == 0 then return share and "0%" or "0 pts" end
  local prefix = (estimated and "~" or "") .. (gain > 0 and "+" or "-")
  if share then
    -- Subtracting fractional scores can leave an exact half just below
    -- the midpoint (for example 12.42 vs 12 should round +3.5% to +4%).
    local percent = math.floor(math.abs(share) * 100 + 0.5 + 1e-10)
    return prefix .. (percent == 0 and "<1" or percent) .. "%"
  end
  return prefix .. self:GearScoreText(math.abs(gain)) .. " pts"
end

local function coloredChange(gain, share, estimated)
  local color = gain > 0 and "|cff40ff40" or gain < 0 and "|cffff6060" or "|cffffd100"
  return color .. QuestRelay:GearChangeText(gain, share, estimated) .. "|r"
end

-- Mark each quest reward for the selected spec.
function QuestRelay:RewardMark(button, link, specKey, sheet, usable)
  if not button then return end
  if usable == nil then usable = canUseGear(link) end
  if not usable then
    if button.questRelayMark then button.questRelayMark:SetText("") end
    return usable == nil
  end
  if not button.questRelayMark then
    local mark = button:CreateFontString(nil, "OVERLAY")
    if mark.SetFont then pcall(mark.SetFont, mark, "Fonts\\FRIZQT__.TTF", 10, "OUTLINE") end
    mark:SetPoint("TOPRIGHT", button, "TOPRIGHT", 3, 3)
    mark:SetJustifyH("RIGHT")
    button.questRelayMark = mark
  end
  sheet = sheet or {}
  sheet.reward = true
  local gain, share, estimated, pending, _, score = self:ItemUpgrade(link, specKey or self:ActiveSpec(), nil, sheet)
  if pending then
    button.questRelayMark:SetText("")
    return true
  end
  local unscored, loading = unscoredReward(link, score, sheet)
  if loading or unscored then
    button.questRelayMark:SetText(loading and "" or "|cffffd100?|r")
    return loading
  end
  if not gain then
    button.questRelayMark:SetText("")
    return
  end
  button.questRelayMark:SetText(gain == 0 and "|cffffd100=|r" or coloredChange(gain, share, estimated))
end

function QuestRelay:RefreshRewardMarks()
  local choices = self.RewardChoiceCount and self:RewardChoiceCount()
  local specKey = self:ActiveSpec()
  local sheet = {}
  local pending = not choices
  for index = 1, 6 do
    local button = _G["QuestInfoRewardsFrameQuestInfoItem" .. index]
    -- The choice count can load before its button is created or before
    -- a reused fixed reward becomes a choice. Keep listening for updates.
    local offer
    if choices and index <= choices then
      if button and (not button.type or button.type == "choice") then offer = self:RewardChoice(index) end
      if not offer then pending = true end
    end
    if button then
      if offer and offer.usable then
        if self:RewardMark(button, offer.link, specKey, sheet, true) then pending = true end
      elseif button.questRelayMark then
        button.questRelayMark:SetText("")
      end
    end
  end
  return pending
end

function QuestRelay:HideRewardMarks()
  for index = 1, 6 do
    local button = _G["QuestInfoRewardsFrameQuestInfoItem" .. index]
    if button and button.questRelayMark then button.questRelayMark:SetText("") end
  end
end

local dualCaps = string.format("Boss hit caps · %d%% specials, %d%% auto attacks",
  hitCap("melee"), hitCap("melee") + DUAL_MISS_PENALTY)

local function handPercent(total, estimated)
  if not total then return "none" end
  return string.format("%s%.1f%%", estimated and "~" or "", total)
end

function QuestRelay:HitCapWarning(sheet)
  sheet = sheet or {}
  local spec = self:ActiveSpec()
  local weights = self:WeightsFor(spec)
  if not weights or (weights[HIT] or 0) <= 0 then return end
  local kind = attackChannel(spec)
  local cap = isForever() and hitCap(kind) or 5
  local total, _, estimated = currentHit(kind, sheet)
  if total and kind == "melee" and isForever() and dualWield(sheet) then
    local off, offEstimated = offHandHit(sheet)
    if not off then return end
    if total < cap or off < cap then
      return string.format("Main hand %s · Off hand %s\n%s", handPercent(total, estimated),
        handPercent(off, estimated or offEstimated), dualCaps)
    end
    return
  end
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
  sheet.oldStats, sheet.newStats, sheet.previewDual = nil, nil, nil
  for _, spec in ipairs(specs) do
    local gain, share, estimated, _, _, score = QuestRelay:ItemUpgrade(link, spec.key, slot, sheet)
    if gain then
      local text = gain == 0 and not slot and "|cffffd100=|r" or coloredChange(gain, share, estimated)
      if sheet.unscoredItem and score == 0 then text = "|cffffd100?|r" end
      if sheet.unscoredSwap then sheet.showEffectWarning = true end
      parts[#parts + 1] = "|cffe3bc64" .. spec.label .. "|r " .. text
    end
  end
  if #parts > 0 then return table.concat(parts, "  ") end
end

local hitLabels = {melee="Melee specials", ranged="Ranged", spell="Spells"}
local function showHand(tooltip, label, current, projected, estimated)
  local line = "    " .. label .. " " .. handPercent(current, estimated)
  if current ~= projected then line = line .. " -> " .. handPercent(projected, estimated) end
  if projected and projected < hitCap("melee") - 0.000001 then tooltip:AddLine(line, 1, 0.82, 0)
  else tooltip:AddLine(line, 0.8, 0.8, 0.8) end
end

local function addHitPreview(tooltip, sheet)
  local old, new = sheet.oldStats, sheet.newStats
  if not new then return false end
  local weights = QuestRelay:WeightsFor(sheet.previewSpec)
  local shown = false
  local function show(kind, extra)
    local reading = sheet[kind]
    if not reading then return end
    local change = (hitPoints(new, reading.cost) - hitPoints(old, reading.cost)) / reading.cost + (extra or 0)
    if math.abs(change) < 0.000001 then change = 0 end
    if kind == "melee" and sheet.previewDual ~= nil and (sheet.dual or sheet.previewDual) then
      if change == 0 and sheet.dual == sheet.previewDual then return end
      showHand(tooltip, "Main hand", reading.total, reading.total + change, reading.estimated)
      showHand(tooltip, "Off hand", sheet.dual and reading.offTotal, sheet.previewDual and reading.offTotal + change,
        reading.estimated or reading.offEstimated)
      local caps = sheet.previewDual and dualCaps or "Boss hit cap · 8% specials and auto attacks"
      tooltip:AddLine("    " .. caps, 0.8, 0.8, 0.8)
      shown = true
      return
    end
    if change == 0 then return end
    local cap, projected = hitCap(kind), reading.total + change
    local line = string.format("    %s %s -> %s (%d%% hit cap)", hitLabels[kind],
      handPercent(reading.total, reading.estimated), handPercent(projected, reading.estimated), cap)
    if projected < cap - 0.000001 then tooltip:AddLine(line, 1, 0.82, 0)
    else tooltip:AddLine(line, 0.8, 0.8, 0.8) end
    shown = true
  end
  if weights[HIT] then show(attackChannel(sheet.previewSpec)) end
  if weights.__spellHit then show("spell") end
  if weights[RANGED_HIT] and sheet.ranged and (old[RANGED_HIT] ~= new[RANGED_HIT]
      or (equipmentRating(sheet, "rangedBonus", true) or 0) > 0) then
    show("ranged", (new[RANGED_HIT] or 0) - (old[RANGED_HIT] or 0))
  end
  return shown
end

local function tooltipLink(tooltip)
  if QuestRelay.scanning or not tooltip or not tooltip.GetItem then return end
  local ok, _, link = pcall(tooltip.GetItem, tooltip)
  if ok and not (issecretvalue and issecretvalue(link)) and type(link) == "string" then return link end
end

-- A bag copy can have the same link as an equipped ring or weapon.
-- Defer to the hovered frame when it can identify the particular copy.
local function tooltipEquipped(tooltip, link)
  if not tooltip.IsEquippedItem then return QuestRelay:IsEquipped(link) end
  local readable, equipped = pcall(tooltip.IsEquippedItem, tooltip)
  if not readable or (issecretvalue and issecretvalue(equipped)) then return end
  return not not equipped
end

local function equipWarning(link, data)
  local usable, required = canUseGear(link, nil, data)
  if required then return "Requires level " .. required .. ".", 1, 0.82, 0 end
  if usable == false then return "Cannot equip right now.", 1, 0.35, 0.35 end
  if usable == nil then return "Equip requirements unavailable.", 1, 0.82, 0 end
end

-- A hidden tooltip can retain its last item. Only the slash command needs
-- to check visibility, since item hooks may run before the tooltip is shown.
function QuestRelay:HoveredGear()
  if GameTooltip and GameTooltip.IsShown then
    local ok, shown = pcall(GameTooltip.IsShown, GameTooltip)
    if not ok or (issecretvalue and issecretvalue(shown)) or not shown then return end
  end
  local link = tooltipLink(GameTooltip)
  if not link then return end
  local name, _, _, level, _, _, _, _, equipLoc = itemInfo(link)
  if issecretvalue and issecretvalue(name) then name = nil end
  local equipped = tooltipEquipped(GameTooltip, link)
  if equipped == nil then return end
  return link, name or "Item", level, equipLoc, equipped, not equipped and equipWarning(link)
end

local function addUpgradeLine(tooltip, data)
  local settings = QuestRelayDB and QuestRelayDB.settings or {}
  if settings.gearTooltips == false then return end
  local link = tooltipLink(tooltip)
  -- A stale callback's text widgets belong to the old item too. Don't
  -- let them populate the cache under the next hovered item's link.
  if not link or wrongTooltip(link, data) then return end
  -- Only cache visible lines when the client and the offline data left a gap.
  local _, _, _, equipLoc = itemStats(link, nil, true, true, tooltip, data)
  if not equipLoc then return end
  if tooltipEquipped(tooltip, link) ~= false then return end
  local specs = QuestRelay:ClassSpecs()
  local slots = tooltipSlots(equipLoc, settings.gearOffHandFirst)
  local sheet = {}
  if settings.gearHitCap and isForever() then sheet.previewSpec = QuestRelay:ActiveSpec() end
  local added, previewed = false, false
  for index = 1, slots and #slots or 1 do
    local slot = slots and slots[index]
    local scores = tooltipScores(link, specs, slot, sheet)
    if scores then
      if not added then
        tooltip:AddLine("Quest Relay · Item score change")
        local warning, r, g, b = equipWarning(link, data)
        if warning then tooltip:AddLine(warning, r, g, b) end
      end
      local label = INVENTORY_SLOT_LABEL[slot] or SLOT_LABEL[equipLoc] or _G[equipLoc] or "Gear score"
      local worn = inventoryLink(slot or SLOTS[equipLoc][1])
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
  if added and sheet.showEffectWarning then
    tooltip:AddLine("Some special effects are not scored.", 1, 0.82, 0)
  end
  if sheet.lostMutilate then tooltip:AddLine("Assassination · Replacing a dagger disables Mutilate.", 1, 0.82, 0) end
  local warning = added and settings.gearHitCap and not previewed and QuestRelay:HitCapWarning(sheet)
  if warning then tooltip:AddLine(warning, 1, 0.82, 0) end
  if sheet.hitUnavailable then tooltip:AddLine("Quest Relay · Hit unavailable", 1, 0.82, 0)
  elseif sheet.equippedHit then tooltip:AddLine("Hit estimated from equipment.", 1, 0.82, 0) end
  if sheet.modifierEstimated then tooltip:AddLine("Hit modifier unavailable. Showing an estimate.", 1, 0.82, 0) end
  if sheet.expertiseUnavailable then tooltip:AddLine("Quest Relay · Expertise unavailable", 1, 0.82, 0)
  elseif sheet.expertiseEstimated then tooltip:AddLine("Expertise estimated from equipment.", 1, 0.82, 0) end
  if sheet.melee and sheet.melee.offEstimated then
    local source = sheet.melee.offFromGear and "equipment" or "the main hand"
    tooltip:AddLine("Off-hand Hit estimated from " .. source .. ".", 1, 0.82, 0)
  end
end

if TooltipDataProcessor and Enum and Enum.TooltipDataType then
  TooltipDataProcessor.AddTooltipPostCall(Enum.TooltipDataType.Item, addUpgradeLine)
elseif GameTooltip and GameTooltip.HookScript then
  GameTooltip:HookScript("OnTooltipSetItem", addUpgradeLine)
end
