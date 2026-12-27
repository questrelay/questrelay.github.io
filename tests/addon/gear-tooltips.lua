-- Drive the item-tooltip hook with a warrior's equipped gear.
QuestRelay = {}
QuestRelayDB = {settings={}}
function GetQuestItemInfo(kind,index)
  return GetQuestItemLink(kind,index):match("|h%[(.-)%]|h") or "Item", 1, 1, 2, true
end
local tooltipHook
GameTooltip = {HookScript=function(_, event, callback)
  assert(event == "OnTooltipSetItem")
  tooltipHook = callback
end}
function UnitClass() return "Warrior", "WARRIOR" end
INVTYPE_NECK = "Neck"

local dps, str, hit, ap = "ITEM_MOD_DAMAGE_PER_SECOND_SHORT", "ITEM_MOD_STRENGTH_SHORT",
  "ITEM_MOD_HIT_RATING_SHORT", "ITEM_MOD_ATTACK_POWER_SHORT"
local sta = "ITEM_MOD_STAMINA_SHORT"
local loot, tooth, sword = "Firebreather", "Tooth of Eranikus", "Vanquisher's Sword"
local items = {
  [loot] = {"INVTYPE_WEAPON", {[dps]=35.2}},
  [tooth] = {"INVTYPE_WEAPONMAINHAND", {[dps]=37.1, [str]=6, [hit]=1}},
  [sword] = {"INVTYPE_WEAPON", {[dps]=30, [ap]=22}},
  dagger = {"INVTYPE_WEAPONOFFHAND", {[dps]=45}},
  wornDagger = {"INVTYPE_WEAPONOFFHAND", {[dps]=20}},
  axe = {"INVTYPE_WEAPONMAINHAND", {[dps]=45}},
  staff = {"INVTYPE_2HWEAPON", {[dps]=50}},
  shield = {"INVTYPE_SHIELD", {[str]=2}},
  frill = {"INVTYPE_HOLDABLE", {[str]=2}},
  neck = {"INVTYPE_NECK", {[str]=2}},
  ring = {"INVTYPE_FINGER", {[str]=5}},
  weakerRing = {"INVTYPE_FINGER", {[str]=4}},
  strongerRing = {"INVTYPE_FINGER", {[str]=8}},
  trinket = {"INVTYPE_TRINKET", {[str]=4, [sta]=4}},
  strengthTrinket = {"INVTYPE_TRINKET", {[str]=8}},
  staminaTrinket = {"INVTYPE_TRINKET", {[sta]=8}},
}
local equipment = {[16]=tooth, [17]=sword}
function GetItemInfo(link)
  local item = items[link]
  if item then return link:match("|h%[(.-)%]|h") or link, link, nil, 0, item[3], nil, nil, nil, item[1] end
end
function GetItemStats(link) return items[link] and items[link][2] end
function GetInventoryItemLink(unit, slot)
  assert(unit == "player")
  return equipment[slot]
end

dofile("addon/QuestRelay_Guide/Gear.lua")
local function tooltipFor(link, isEquipped, displayedDps, effects, data)
  local lines, whiteLabels = {}, {}
  local function add(text)
    lines[#lines + 1] = text:gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", "")
  end
  GearTestTooltipTextLeft1 = {GetText=function() return "(" .. tostring(displayedDps) .. " damage per second)" end}
  for i, line in ipairs(effects or {}) do
    _G["GearTestTooltipTextLeft"..i] = {GetText=function() return line end}
  end
  tooltipHook({
    GetItem=function() return link, link end,
    GetName=function() return "GearTestTooltip" end,
    NumLines=function() return effects and #effects or (displayedDps and 1 or 0) end,
    IsEquippedItem=isEquipped,
    AddLine=function(_, text) add(text) end,
    AddDoubleLine=function(_, left, right, r, g, b)
      whiteLabels[left] = r == 1 and g == 1 and b == 1
      add(left .. "  " .. right)
    end,
  }, data)
  return table.concat(lines, "\n"), whiteLabels
end
local function handRow(text, label)
  for line in text:gmatch("[^\n]+") do
    if line:find(label, 1, true) and line:find("Arms", 1, true) then return line end
  end
  return ""
end

do
  local player, build, old = UnitClass, GetBuildInfo, equipment[2]
  local power, damage, healing = "ITEM_MOD_SPELL_POWER_SHORT","ITEM_MOD_SPELL_DAMAGE_DONE_SHORT","ITEM_MOD_SPELL_HEALING_DONE_SHORT"
  items.wornPower = {"INVTYPE_NECK",{[power]=40}}
  items.combinedPower = {"INVTYPE_NECK",{[power]=30,[healing]=5}}
  items.separateTotals = {"INVTYPE_NECK",{[damage]=30,[healing]=35}}
  equipment[2] = "wornPower"
  function GetQuestItemLink(_,index) return index==1 and "separateTotals" or "combinedPower" end
  for _,version in ipairs({11508,11509,20505,20506}) do
    function GetBuildInfo() return "", "", "", version end
    for _,role in ipairs({{"PRIEST","holy"},{"PRIEST","discipline"},{"SHAMAN","restoration"},{"DRUID","restoration"},{"PALADIN","holy"}}) do
      function UnitClass() return role[1],role[1] end
      local gain = QuestRelay:ItemUpgrade("combinedPower",role[2],2)
      assert(gain and gain < 0 and QuestRelay:ItemUpgrade("separateTotals",role[2],2)==gain,
        "reporting shared power as two totals must not turn a loss into an upgrade")
      assert(not QuestRelay:BestUpgrade(2,role[2]))
    end
  end
  UnitClass, GetBuildInfo, equipment[2], GetQuestItemLink = player, build, old, nil
end

do
  local player, build = UnitClass, GetBuildInfo
  function UnitClass() return "Hunter", "HUNTER" end
  items.bow = {"INVTYPE_RANGED", {[dps]=26.6071, ITEM_MOD_AGILITY_SHORT=8}}
  items.thrown = {"INVTYPE_THROWN", {[dps]=33.8636}}
  items.gloves = {"INVTYPE_HAND", {ITEM_MOD_AGILITY_SHORT=8}}
  equipment[18] = "bow"
  function GetQuestItemLink(_, index) return index==1 and "thrown" or "gloves" end
  for _,version in ipairs({11509,20506}) do
    function GetBuildInfo() return "", "", "", version end
    for _,spec in ipairs(QuestRelay:ClassSpecs()) do
      local rows = {}
      for _, row in ipairs(QuestRelay:GearWeightRows(spec.key)) do rows[row[1]] = tonumber(row[2]) end
      assert(rows["Melee DPS"] == 0.2 and rows["Ranged DPS"] == 3 and rows.DPS == nil)
      assert(QuestRelay:ItemUpgrade("thrown",spec.key)<0)
      assert(QuestRelay:BestUpgrade(2,spec.key)==2, "Hunters must not choose thrown DPS for Auto Shot")
    end
  end
  equipment[18], GetQuestItemLink, UnitClass, GetBuildInfo = nil, nil, player, build
end

do
  local player, build, api = UnitClass, GetBuildInfo, C_Item
  local rap = "ITEM_MOD_RANGED_ATTACK_POWER_SHORT"
  function UnitClass() return "Hunter", "HUNTER" end
  items.shared = {"INVTYPE_HAND", {[ap]=10}}
  items.duplicate = {"INVTYPE_HAND", {[ap]=10,[rap]=10}}
  items.extra = {"INVTYPE_HAND", {[ap]=10,[rap]=16}}
  items.agile = {"INVTYPE_HAND", {ITEM_MOD_AGILITY_SHORT=12}}
  function GetQuestItemLink(_, index) return index==1 and "duplicate" or "agile" end
  for _,version in ipairs({11508,11509,20505,20506}) do
    function GetBuildInfo() return "", "", "", version end
    for _,spec in ipairs(QuestRelay:ClassSpecs()) do
      equipment[10] = "shared"
      assert(QuestRelay:ItemUpgrade("duplicate",spec.key)==0, "shared AP counts once")
      assert(QuestRelay:ItemUpgrade("extra",spec.key)==6, "count the extra ranged bonus")
      equipment[10] = nil
      for _,modern in ipairs({"shared","duplicate"}) do
        C_Item = {GetItemStats=function(link) return GetItemStats(link=="duplicate" and modern or link) end}
        assert(QuestRelay:BestUpgrade(2,spec.key)==2, "shared AP cannot beat Agility twice")
      end
      C_Item = api
    end
  end
  GetQuestItemLink, UnitClass, GetBuildInfo = nil, player, build
end

local text, labels = tooltipFor(loot)
assert(text:find("^Quest Relay · Item score change\nOff hand.-\nMain hand") and labels["Main hand"] and labels["Off hand"],
  "dual-wield rows should follow the equipped tooltips from nearest to farthest: " .. text)
assert(handRow(text, "Main hand"):find("Arms %-10%%.*Fury %-10%%.*Protection %-10%%"),
  "the main-hand row must score Firebreather against Tooth of Eranikus for every spec: " .. text)
assert(handRow(text, "Off hand"):find("Arms %-6%%.*Fury %-6%%.*Protection %-2%%"),
  "the off-hand row must score it against Vanquisher's Sword: " .. text)

equipment[17] = "wornDagger"
text = tooltipFor(loot)
assert(handRow(text, "Main hand"):find("Fury %-10%%") and handRow(text, "Off hand"):find("Fury %+76%%"),
  "the same drop can be a downgrade in the main hand and an upgrade in the off hand")
equipment[17] = sword
for _, example in ipairs({
  {tooth, "Main hand"}, {"dagger", "Off hand"}, {"staff", "Both hands"}, {"shield", "Off hand"}, {"neck", "Neck"},
}) do
  text, labels = tooltipFor(example[1], function() return false end)
  assert(text:find("Quest Relay · Item score change\n" .. example[2] .. "  Arms", 1, true) == 1 and labels[example[2]],
    "a single comparison needs its own heading and white slot label: " .. text)
end
assert(tooltipFor("axe"):find("Fury %+15%%") and not tooltipFor("axe"):find("Off hand",1,true))
assert(tooltipFor("dagger"):find("Fury %+21%%") and not tooltipFor("dagger"):find("Main hand",1,true))
assert(tooltipFor("staff"):find("Fury %-35%%"), "a two-hander replaces the pair in one comparison")
assert(not tooltipFor("staff"):find("Off hand",1,true))
for _, off in ipairs({"shield", "frill", false}) do
  equipment[17] = off or nil
  text = tooltipFor(loot)
  assert(text:find("^Quest Relay · Item score change\nMain hand") and text:find("Fury %-10%%") and not text:find("Off hand",1,true),
    "a one-hand drop also gets a separate main-hand row when no second weapon is equipped")
end
function CanDualWield() return true end
equipment[17] = "shield"
text = tooltipFor(loot)
assert(handRow(text,"Off hand")~="" and handRow(text,"Main hand")~="")
equipment[17] = nil
assert(tooltipFor(loot):find("Off hand  Empty slot",1,true))
equipment[16] = "staff"
assert(not tooltipFor(loot):find("Off hand",1,true))
equipment[16],CanDualWield = tooth,nil
equipment[17] = sword
assert(tooltipFor(sword) == "", "the equipped off-hand comparison tooltip should stay uncluttered")
assert(handRow(tooltipFor(sword, function() return false end), "Off hand"):find("Fury 0%%"),
  "a second copy in loot can be compared even when its link matches an equipped weapon")
assert(tooltipFor(tooth, function() return true end) == "")
do
  local fist = "|Hitem:280068:0|h[Bloody Claws of Attack]|h"
  items[fist] = {"INVTYPE_WEAPONMAINHAND", {[dps]=60}}
  local trained = false
  C_PlayerInfo = {CanUseItem=function(id) return id ~= 280068 or trained end}
  function GetQuestItemLink(_, index) return index == 1 and fist or "axe" end
  text = tooltipFor(fist)
  assert(text:find("Cannot equip", 1, true) and handRow(text, "Main hand"):find("Fury %+"),
    "warn about untrained gear while keeping the comparison inspectable: "..text)
  assert(QuestRelay:BestUpgrade(2, "fury") == 2, "skip a high scoring weapon missing proficiency")
  local mark = {text="old", SetText=function(self, value) self.text=value end}
  QuestRelay:RewardMark({questRelayMark=mark}, fist, "fury")
  assert(mark.text=="", "never mark untrained weapons as upgrades")
  trained = true
  assert(not tooltipFor(fist):find("Cannot equip",1,true) and QuestRelay:BestUpgrade(2,"fury")==1,
    "learning fist weapons immediately restores eligibility")
  function issecretvalue(value) return value == fist end
  assert(tooltipFor(fist) == "", "do not process a restricted hyperlink")
  local choice, pending = QuestRelay:BestUpgrade(2, "fury")
  assert(not choice and pending, "an unreadable reward is pending")
  issecretvalue = nil
  C_PlayerInfo = nil
  items[fist][3] = 60
  function UnitLevel() return 59 end
  assert(tooltipFor(fist):find("Requires level 60",1,true) and QuestRelay:BestUpgrade(2,"fury")==1,
    "warn about the minimum level but pick an upgrade for later without the player item API")
  QuestRelay:RewardMark({questRelayMark=mark}, fist, "fury")
  assert(mark.text:find("+",1,true), "mark upgrades that need another level")
  function UnitLevel() return 60 end
  assert(not tooltipFor(fist):find("Requires level",1,true), "the warning clears on level up")
  local api, label = C_TooltipInfo, INVTYPE_WEAPONMAINHAND
  local white, red = {r=1,g=1,b=1}, {r=1,g=0,b=0}
  INVTYPE_WEAPONMAINHAND = "Main Hand"
  C_PlayerInfo = {CanUseItem=function() return true end}
  local slot = {leftText="Main Hand",leftColor=white,rightText="Fist Weapon",rightColor=red}
  C_TooltipInfo = {GetHyperlink=function(link)
    if link==fist then return {id=280068,lines={{leftText="Bloody Claws of Attack"},slot,{leftText="Requires Level 60",leftColor=white}}} end
  end}
  assert(tooltipFor(fist):find("Cannot equip",1,true) and QuestRelay:BestUpgrade(2,"fury")==2,
    "the visible weapon proficiency still matters after the level requirement clears")
  slot.rightColor = white
  assert(not tooltipFor(fist):find("Cannot equip",1,true) and QuestRelay:BestUpgrade(2,"fury")==1,
    "the training warning clears without caching")
  C_TooltipInfo, INVTYPE_WEAPONMAINHAND, C_PlayerInfo = api, label, nil
  UnitLevel, GetQuestItemLink = nil, nil
end
QuestRelayDB.settings.gearAttributes = true
text = tooltipFor("staff")
assert(text:find("Both hands.-\n    .-%-6 Strength.-%-22 Attack Power.-%-1 Hit.-%-17%.1 DPS"),
  "details under Both hands must include both equipped weapons: " .. text)
equipment[17] = "shield"
assert(tooltipFor("staff"):find("%-8 Strength, %-1 Hit, %+12%.9 DPS"), "two-hand details include a replaced shield")
equipment[17] = nil
assert(tooltipFor("staff"):find("%-6 Strength, %-1 Hit, %+12%.9 DPS"), "an empty off hand contributes no stats")
function GetInventoryItemID(_, slot) if slot == 17 then return 999 end end
assert(not QuestRelay:ItemDeltas("staff"), "do not invent stat changes for a loading off hand")
GetInventoryItemID = nil
equipment[17] = sword
text = tooltipFor("axe")
assert(text:find("^Quest Relay · Item score change\nMain hand.-\n    .-%-6 Strength") and not text:find("Quest Relay", 2, true),
  "optional stat details belong under the matching hand without a second heading")
text = tooltipFor(loot)
assert(text:find("Off hand.-%-22 Attack Power.-%+5%.2 DPS.-Main hand.-%-6 Strength.-%-1 Hit.-%-1%.9 DPS"),
  "optional stat changes must use the weapon in their own row: " .. text)
QuestRelayDB.settings.gearOffHandFirst = false
local mainFirst = tooltipFor(loot)
assert(mainFirst:find("^Quest Relay · Item score change\nMain hand.-%-6 Strength.-%-1 Hit.-%-1%.9 DPS.-Off hand.-%-22 Attack Power.-%+5%.2 DPS"),
  "switching order should move each hand's stat changes with its scores: " .. mainFirst)
for _, label in ipairs({"Main hand", "Off hand"}) do
  assert(handRow(mainFirst, label) == handRow(text, label), "switching order cannot change a weapon score")
end
QuestRelayDB.settings.gearOffHandFirst = true
assert(tooltipFor(loot) == text, "switch back on the next hover without a reload")
items[loot][2][dps], items[tooth][2][dps], items[sword][2][dps] = nil, nil, nil
tooltipFor(tooth, nil, 37.1)
tooltipFor(sword, nil, 30)
text = tooltipFor(loot, nil, 35.2)
assert(handRow(text, "Main hand"):find("Fury %-10%%") and handRow(text, "Off hand"):find("Fury %-6%%"),
  "a tooltip DPS reading remains usable when weapon speed is unavailable")
assert(text:find("Off hand.-%+5%.2 DPS.-Main hand.-%-1%.9 DPS"),
  "clients that expose weapon DPS only on the tooltip should also show the two DPS changes")

equipment[11], equipment[12] = "strongerRing", "weakerRing"
text, labels = tooltipFor("ring")
assert(labels["Ring top"] and labels["Ring bot"], "both physical ring slots need white labels: " .. text)
assert(text == "Quest Relay · Item score change\nRing top  Arms -38%  Fury -38%  Protection -38%\n    -3 Strength" ..
  "\nRing bot  Arms +25%  Fury +25%  Protection +25%\n    +1 Strength", text)

equipment[13], equipment[14] = "strengthTrinket", "staminaTrinket"
text, labels = tooltipFor("trinket")
assert(labels["Trinket top"] and labels["Trinket bot"], "both physical trinket slots need white labels")
assert(text == "Quest Relay · Item score change\nTrinket top  Arms -25%  Fury -25%  Protection +50%\n    -4 Strength, +4 Stamina" ..
  "\nTrinket bot  Arms +50%  Fury +50%  Protection -25%\n    +4 Strength, -4 Stamina", text)
assert(QuestRelay:ItemUpgrade("trinket", "arms") == 2 and QuestRelay:ItemUpgrade("trinket", "protection") == 2,
  "quest reward choices should still score the best replacement for the selected spec")

equipment[11], equipment[14] = nil, nil
function GetInventoryItemID(_, slot) if slot == 11 then return 999 end end
assert(not QuestRelay:ItemDeltas("ring", 11), "a pending ring cannot be treated as an empty slot")
GetInventoryItemID = nil
text = tooltipFor("ring")
assert(text:find("Ring top  Empty slot\n    +5 Strength\nRing bot  Arms +25%", 1, true), text)
QuestRelayDB.settings.gearAttributes = false
text = tooltipFor("trinket")
assert(text:find("Trinket top  Arms -25%  Fury -25%  Protection +50%\nTrinket bot  Empty slot", 1, true), text)
assert(not text:find("Strength", 1, true), "stat details can be turned off for both slots")
assert(tooltipFor("weakerRing", function() return false end):find("Ring bot  Arms 0%", 1, true),
  "an identical ring in loot compares evenly with the equipped copy")
do
  local defense = "ITEM_MOD_DEFENSE_SKILL_RATING_SHORT"
  local line = "Equip: Increased Defense +4."
  QuestRelayDB.settings.gearAttributes = true
  equipment[13], equipment[14] = "staminaTrinket", "strengthTrinket"
  items.defensive = {"INVTYPE_TRINKET", {[sta]=8}}
  text = tooltipFor("defensive", nil, nil, {"|cff00ff00"..line.."|r"})
  assert(text:find("Trinket top  Arms 0%  Fury 0%  Protection +40%\n    +4 Defense", 1, true), text)
  assert(QuestRelay:ItemUpgrade("defensive", "protection", 13) > 3)
  assert(not items.defensive[2][defense], "never write tooltip values into the client's stat table")
  for i, effect in ipairs({"Increases Defense +4", "Equip: Increases your defense skill by 4.",
    "+4 Defense", "Equip: Increased Defense +4 (4.00% @ L60).", "Defense: +4", "Equip: Defense: +4"}) do
    local link = "defense"..i
    items[link] = {"INVTYPE_TRINKET", {[sta]=8}}
    assert(tooltipFor(link, nil, nil, {effect}):find("+4 Defense", 1, true), effect)
  end
  items.temporary = {"INVTYPE_TRINKET", {[sta]=8}}
  text = tooltipFor("temporary", nil, nil, {"Use: Increased Defense +4.", "Set: Increased Defense +4.",
    "Equip: Increases your defense by 4 for 10 sec.", "Equip: Increased Defense +4 for 10 sec.",
    "Chance on hit: Defense +48 for 5 sec.", "(2) Set : Increased Defense +7.", "Use: Defense: +4"})
  assert(text:find("Trinket top  Arms 0%  Fury 0%  Protection 0%", 1, true), text)
  for _, key in ipairs({defense, "ITEM_MOD_DEFENSE_SKILL_RATING", "ITEM_MOD_DEFENSE_RATING_SHORT"}) do
    items[key] = {"INVTYPE_TRINKET", {[sta]=8, [key]=5}}
    text = tooltipFor(key, nil, nil, {line})
    assert(text:find("Protection +50%\n    +5 Defense", 1, true), "native Defense wins once: "..text)
  end
  C_Item = {GetItemStats=function(link)
    if link == "modern" then return {ITEM_MOD_DEFENSE_SKILL_RATING=4} end
  end}
  items.modern = {"INVTYPE_TRINKET", {[sta]=8}}
  assert(QuestRelay:ItemDeltas("modern",13) == "+4 Defense")
  C_Item = nil

  -- Force of Will as worn on Forever. The chance effect is separate from its +4 Defense.
  local force = "|cff0070dd|Hitem:11810:0|h[Force of Will]|h|r"
  local effect = "Equip: When struck in combat has a chance to reduce all damage taken by 51 for 10 sec."
  items[force] = {"INVTYPE_TRINKET", {}}
  function GetBuildInfo() return "1.60.1", "71139", "", 16001 end
  C_TooltipInfo = {GetInventoryItem=function(unit, slot)
    assert(unit == "player")
    if slot == 13 and equipment[slot] == force then
      return {id=11810,lines={{leftText="Force of Will"}, {leftText=line}, {leftText=effect}}}
    end
  end}
  equipment[13] = force
  local estimate = 20 * (5 / 2) * 10 / (30 + 2 / 0.06)
  local function near(a, b) return math.abs(a-b) < 0.00001 end
  assert(near(QuestRelay:ItemUpgrade("staminaTrinket","protection",13),8-3.2-estimate*0.5))
  assert(near(QuestRelay:ItemUpgrade("staminaTrinket","fury",13),4-estimate*0.5))
  equipment[14] = "staminaTrinket"
  local mark = {SetText=function(self,value) self.text = value end}
  QuestRelay:RewardMark({questRelayMark=mark}, "staminaTrinket", "protection")
  assert(mark.text:find("~+12%",1,true), "the reward mark should use the same estimated upgrade")
  equipment[14] = "strengthTrinket"
  text = tooltipFor("staminaTrinket")
  assert(text:find("-4 Defense",1,true) and text:find("-7.9 est. damage prevented per 5s",1,true), text)
  assert(text:find("Fury ~+1%  Protection ~+12%",1,true) and not text:match("Trinket bot.*~"),
    "only gear comparisons that depend on a proc should appear as estimates: "..text)
  assert(not text:match("Trinket bot.*prevented"), "compare the effect only with its own slot")
  assert(QuestRelay:ItemDeltas(force,13) == nil, "the same trinket has no net changes")
  equipment[13] = "staminaTrinket"
  text = tooltipFor(force, nil, nil, {line,effect})
  assert(text:find("+4 Defense",1,true) and text:find("+7.9 est. damage prevented per 5s",1,true),text)
  assert(near(QuestRelay:ItemUpgrade(force,"protection",13),3.2+estimate*0.5-8))
  function GetBuildInfo() return "1.15.8", "123", "", 11508 end
  assert(near(QuestRelay:ItemScore(force,"protection"),3.2), "Forever proc rates cannot apply to Era")
  GetBuildInfo = nil

  -- A reward and an equipped shield may never have been hovered.
  local ready, frame, scans = false, 1, 0
  function GetTime() return frame end
  items.reward = {"INVTYPE_TRINKET", {[sta]=8}}
  C_TooltipInfo = {GetHyperlink=function(link)
    if link == "reward" then scans = scans+1 end
    if not ready then return nil end
    if type(ready)=="string" and link=="reward" then
      return {lines={{leftText=link},{leftText="+8 Stamina"},{leftText=ready}}}
    end
    if link == "reward" or link == "shield" then return {lines={{leftText=line}}} end
    return {lines={{leftText=link},{leftText="+8 Stamina"}}}
  end}
  equipment[14] = "staminaTrinket"
  assert(QuestRelay:ItemScore("reward","protection")==8)
  QuestRelay:ItemDeltas("reward",13)
  assert(scans==1, "a missing item should only be scanned once per frame")
  function GetQuestItemLink(_,i) return i == 1 and "reward" or "staminaTrinket" end
  local choice, pending = QuestRelay:BestUpgrade(2,"protection")
  assert(not choice and pending, "failed Defense reads should postpone automatic choices")
  local retrieving = RETRIEVING_ITEM_INFO
  RETRIEVING_ITEM_INFO = "Retrieving item information"
  for _, message in ipairs({"Loading...",RETRIEVING_ITEM_INFO}) do
    ready, frame = message, frame + 1
    choice, pending = QuestRelay:BestUpgrade(2,"protection")
    assert(not choice and pending, "do not decide a Protection reward while tooltip lines are loading")
  end
  RETRIEVING_ITEM_INFO = retrieving
  ready, frame = true, frame + 1
  assert(QuestRelay:BestUpgrade(2,"protection") == 1, "retry missing tooltip data for reward choices")
  assert(QuestRelay:BestUpgrade(2,"protection") == 1, "reuse the complete scan this frame")
  equipment[17] = "shield"
  assert(QuestRelay:ItemDeltas("staff"):find("-4 Defense",1,true), "a two-hander displaces shield Defense")
  C_TooltipInfo, GetQuestItemLink, GetTime = nil, nil, nil

  -- The inventory tooltip can briefly lag behind a newly equipped link.
  items["item:111"] = {"INVTYPE_TRINKET", {[sta]=8}}
  equipment[13] = "item:111"
  local hiddenID = {}
  function issecretvalue(x) return x==hiddenID end
  for _,id in ipairs({11810,hiddenID}) do
    tooltipFor("item:111", function() return true end, nil, {line}, {id=id,lines={{leftText=line}}})
    assert(QuestRelay:ItemUpgrade("staminaTrinket","protection",13)==0,
      "reject the stale text widgets along with the mismatched item data")
  end
  issecretvalue = nil
  tooltipFor("item:111", function() return true end, nil,
    {"If you replace this item, the following stat changes will occur:", "|cff00ff00+4 Defense|r"})
  assert(QuestRelay:ItemUpgrade("staminaTrinket","protection",13)==0,
    "the comparison footer must never be cached as Defense on the equipped trinket")
  C_TooltipInfo = {
    GetInventoryItem=function() return {id=11810,lines={{leftText=line}}} end,
    GetHyperlink=function(link)
      if link == "item:111" then return {id=111,lines={{leftText="Equip: Increased Defense +2."}}} end
    end,
  }
  assert(near(QuestRelay:ItemUpgrade("staminaTrinket","protection",13),-1.6),
    "do not borrow Defense from a stale slot tooltip")
  local rolled = "item:7495:0:0:0:0:0:12718"
  items[rolled] = {"INVTYPE_HAND",{[sta]=8}}
  items.otherGloves = {"INVTYPE_HAND",{[sta]=8}}
  equipment[10] = rolled
  local stale = {id=7495,hyperlink="item:7495:0:0:0:0:0:1665",lines={{leftText=line}}}
  tooltipFor(rolled,function() return true end,nil,{line},stale)
  C_TooltipInfo.GetInventoryItem = function() return stale end
  C_TooltipInfo.GetHyperlink = function(link)
    if link~=rolled then return end
    return {id=7495,hyperlink="|Hitem:7495::::::12718:1:60|h[Gloves]|h",lines={{leftText="Equip: Increased Defense +2."}}}
  end
  assert(near(QuestRelay:ItemUpgrade("otherGloves","protection",10),-1.6),
    "a different random suffix cannot supply Defense, even if the base item ID matches")
  equipment[10] = nil
  items["item:112"] = {"INVTYPE_TRINKET", {[sta]=8}}
  equipment[13] = "item:112"
  C_TooltipInfo.GetInventoryItem=function() return {id=112,lines={{leftText="Loading..."}}} end
  C_TooltipInfo.GetHyperlink=function(link)
    if link=="item:112" then return {id=112,lines={{leftText=line}}} end
  end
  assert(near(QuestRelay:ItemUpgrade("staminaTrinket","protection",13),-3.2),
    "an incomplete slot tooltip must not hide a readable Defense line on the item link")
  local blade, frame, scans = "item:7946::::::::60::::1:999", 1, 0
  items[blade] = {"INVTYPE_WEAPON", {[sta]=7}}
  function GetTime() return frame end
  C_TooltipInfo.GetHyperlink=function(link)
    if link ~= blade then return end
    scans = scans+1
    local lines={{leftText="60 - 126 Damage",rightText="Speed 3.20"}}
    if frame>1 then lines[2]={leftText=line} end
    return {id=7946,lines=lines}
  end
  assert(QuestRelay:ItemScore(blade,"fury"))
  local incomplete=QuestRelay:ItemScore(blade,"protection")
  assert(scans==1)
  frame=2
  assert(near(QuestRelay:ItemScore(blade,"protection"),incomplete+4*0.8),
    "a cached swing speed cannot suppress a later Defense line")
  frame=3
  assert(QuestRelay:ItemScore(blade,"protection") and scans==2, "cache all three confirmed stats")
  GetTime = nil
  C_TooltipInfo = nil

  -- Legacy clients can clear the hidden GameTooltip when it is hidden.
  items.legacy = {"INVTYPE_TRINKET", {}}
  UIParent = {}
  function CreateFrame(_, name)
    return {
      SetOwner=function() end, ClearLines=function() end,
      SetHyperlink=function(_,link) assert(QuestRelay.scanning and link=="legacy") end,
      Show=function() _G[name.."TextLeft1"] = {GetText=function() return line end} end,
      Hide=function() _G[name.."TextLeft1"] = nil end,
      GetName=function() return name end,
      NumLines=function() return 1 end,
    }
  end
  assert(near(QuestRelay:ItemScore("legacy","protection"),3.2), "read the hidden tooltip before hiding it")
  assert(not QuestRelay.scanning)
  CreateFrame, UIParent = nil, nil
end
QuestRelayDB.settings.gearTooltips = false
assert(tooltipFor(loot) == "" and tooltipFor("ring") == "" and tooltipFor("trinket") == "")

-- Exercise the actual Forever weights, including the longest table.
do
  local folder = "addon/QuestRelay_Guide/"
  local class, message = "WARRIOR"
  local subclass = {[768]=0,[781]=4,[7947]=15,[17752]=15,[15782]=7}
  function GetBuildInfo() return "", "", "", 16001 end
  function UnitClass() return class, class end
  QuestRelay, QuestRelayDB, SlashCmdList, equipment = {}, {settings={gearAttributes=true}}, {}, {}
  function GetItemInfo(link)
    local id = tonumber(link:match("item:(%d+)"))
    local row = QuestRelay.ForeverGear[id]
    if row then return link,link,2,row.level,nil,nil,nil,nil,"INVTYPE_WEAPON",nil,nil,2,subclass[id] end
  end
  dofile(folder.."GearData.lua")
  dofile(folder.."Gear.lua")
  dofile(folder.."Commands.lua")
  equipment[16] = "item:768"
  local tiny = tooltipFor("item:781")
  assert(tiny:find("-0.04 DPS",1,true), "a real weapon change must not read -0.0 DPS: "..tiny)

  function QuestRelay:Print(text) message=text end
  GameTooltip.GetItem = function() return "weapon","item:781" end
  GameTooltip.IsShown = function() return false end
  SlashCmdList.QUESTRELAY("gear")
  assert(message=="Hover an item first.", "ignore stale hidden tooltips: "..message)
  GameTooltip.IsShown = function() return true end
  function issecretvalue(value) return value=="item:781" end
  SlashCmdList.QUESTRELAY("gear")
  assert(message=="Hover an item first.", "never score a restricted hyperlink")
  issecretvalue = nil
  C_Item = {GetItemInfo=function() error("unavailable") end}
  SlashCmdList.QUESTRELAY("gear")
  assert(message:find("Main hand",1,true) and message:find("ilvl 9",1,true),message)
  C_Item = nil
  GameTooltip.GetItem = function() error("restricted") end
  SlashCmdList.QUESTRELAY("gear")
  assert(message=="Hover an item first.")
  class, equipment = "ROGUE", {[16]="item:7947",[17]="item:17752"}
  function QuestRelay:QuestSpellKnown(id) return id==399956 end
  GameTooltip.GetItem = function() return "Beaststalker Blade","item:15782" end
  SlashCmdList.QUESTRELAY("gear")
  assert(message:find("Mutilate",1,true), "explain why Assassination ignores the sword: "..message)

  dofile("tests/addon/frames.lua")
  dofile(folder.."UI.lua")
  local page = CreateFrame("Frame",nil,UIParent)
  page:SetSize(396,355) -- Settings frame minus its sidebar, title and margins.
  QuestRelay.SettingsPages = {weights=page}
  QuestRelay:CreateWeightsWindow()
  for name in pairs(QuestRelay.ForeverPresets) do
    local spec
    class, spec = name:match("(%w+)%.(%w+)")
    QuestRelay:RefreshWeightsWindow(spec)
    for _, child in ipairs(page.children) do
      if child:IsShown() then
        local _, x, y = child:GetPoint()
        assert(x+child:GetWidth()<=page:GetWidth() and -y+child:GetStringHeight()<=page:GetHeight(),
          name.." overflows the settings page at "..child:GetText())
      end
    end
  end
  class = "WARRIOR"
  local rows = {}
  for _,row in ipairs(QuestRelay:GearWeightRows("protection")) do rows[row[1]]=row[2] end
  assert(rows["Damage prevented / 5s"]=="0.07", "the Force of Will estimate uses Protection's HP5 weight")
end
print("Gear tooltips compare each equipped hand, ring and trinket slot for every spec")
