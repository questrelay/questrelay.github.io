-- Drive the item-tooltip hook with a warrior's equipped gear.
QuestRelay = {}
QuestRelayDB = {settings={}}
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
  if item then return link, link, nil, 0, nil, nil, nil, nil, item[1] end
end
function GetItemStats(link) return items[link] and items[link][2] end
function GetInventoryItemLink(unit, slot)
  assert(unit == "player")
  return equipment[slot]
end

dofile("addon/QuestRelay_Guide/Gear.lua")
local function tooltipFor(link, isEquipped, displayedDps, effects)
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
  })
  return table.concat(lines, "\n"), whiteLabels
end
local function handRow(text, label)
  for line in text:gmatch("[^\n]+") do
    if line:find(label, 1, true) and line:find("Arms", 1, true) then return line end
  end
  return ""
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
equipment[17] = sword
assert(tooltipFor(sword) == "", "the equipped off-hand comparison tooltip should stay uncluttered")
assert(handRow(tooltipFor(sword, function() return false end), "Off hand"):find("Fury 0%%"),
  "a second copy in loot can be compared even when its link matches an equipped weapon")
assert(tooltipFor(tooth, function() return true end) == "")
QuestRelayDB.settings.gearAttributes = true
text = tooltipFor("staff")
assert(text:find("Both hands.-\n    .-%-6 Strength.-%-22 Attack Power.-%-1 Hit.-%-17%.1 DPS"),
  "details under Both hands must include both equipped weapons: " .. text)
equipment[17] = "shield"
assert(tooltipFor("staff"):find("%-8 Strength, %-1 Hit, %+12%.9 DPS"), "two-hand details include a replaced shield")
equipment[17] = nil
assert(tooltipFor("staff"):find("%-6 Strength, %-1 Hit, %+12%.9 DPS"), "an empty off hand contributes no stats")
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
    if link == "reward" or link == "shield" then return {lines={{leftText=line}}} end
  end}
  equipment[14] = "staminaTrinket"
  assert(QuestRelay:ItemScore("reward","protection")==8)
  QuestRelay:ItemDeltas("reward",13)
  assert(scans==1, "a missing item should only be scanned once per frame")
  ready, frame = true, 2
  function GetQuestItemLink(_,i) return i == 1 and "reward" or "staminaTrinket" end
  assert(QuestRelay:BestUpgrade(2,"protection") == 1, "retry missing tooltip data for reward choices")
  equipment[17] = "shield"
  assert(QuestRelay:ItemDeltas("staff"):find("-4 Defense",1,true), "a two-hander displaces shield Defense")
  C_TooltipInfo, GetQuestItemLink, GetTime = nil, nil, nil

  -- The inventory tooltip can briefly lag behind a newly equipped link.
  items["item:111"] = {"INVTYPE_TRINKET", {[sta]=8}}
  equipment[13] = "item:111"
  C_TooltipInfo = {
    GetInventoryItem=function() return {id=11810,lines={{leftText=line}}} end,
    GetHyperlink=function(link)
      if link == "item:111" then return {id=111,lines={{leftText="Equip: Increased Defense +2."}}} end
    end,
  }
  assert(near(QuestRelay:ItemUpgrade("staminaTrinket","protection",13),-1.6),
    "do not borrow Defense from a stale slot tooltip")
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
print("Gear tooltips compare each equipped hand, ring and trinket slot for every spec")
