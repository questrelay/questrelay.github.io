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
local function tooltipFor(link, isEquipped, displayedDps)
  local lines, whiteLabels = {}, {}
  local function add(text)
    lines[#lines + 1] = text:gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", "")
  end
  GearTestTooltipTextLeft1 = {GetText=function() return "(" .. tostring(displayedDps) .. " damage per second)" end}
  tooltipHook({
    GetItem=function() return link, link end,
    GetName=function() return "GearTestTooltip" end,
    NumLines=function() return displayedDps and 1 or 0 end,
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
assert(text:find("^Quest Relay\nOff hand.-\nMain hand") and labels["Main hand"] and labels["Off hand"],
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
  assert(text:find("Quest Relay\n" .. example[2] .. "  Arms", 1, true) == 1 and labels[example[2]],
    "a single comparison needs its own heading and white slot label: " .. text)
end
assert(tooltipFor("axe"):find("Fury %+15%%") and not tooltipFor("axe"):find("Off hand",1,true))
assert(tooltipFor("dagger"):find("Fury %+21%%") and not tooltipFor("dagger"):find("Main hand",1,true))
assert(tooltipFor("staff"):find("Fury %-35%%"), "a two-hander replaces the pair in one comparison")
assert(not tooltipFor("staff"):find("Off hand",1,true))
for _, off in ipairs({"shield", "frill", false}) do
  equipment[17] = off or nil
  text = tooltipFor(loot)
  assert(text:find("^Quest Relay\nMain hand") and text:find("Fury %-10%%") and not text:find("Off hand",1,true),
    "a one-hand drop also gets a separate main-hand row when no second weapon is equipped")
end
equipment[17] = sword
assert(tooltipFor(sword) == "", "the equipped off-hand comparison tooltip should stay uncluttered")
assert(handRow(tooltipFor(sword, function() return false end), "Off hand"):find("Fury 0%%"),
  "a second copy in loot can be compared even when its link matches an equipped weapon")
assert(tooltipFor(tooth, function() return true end) == "")
local pawn = QuestRelay:ParsePawnScale('( Pawn: v1: "Hands": MainHandDps=2, OffHandDps=0, AttackPower=1, Strength=1 )')
QuestRelayDB.settings.pawnScales = {Hands=pawn}
QuestRelayDB.settings.weightsBySpec = {WARRIOR={fury="Hands"}}
text = tooltipFor(loot)
assert(handRow(text, "Main hand"):find("Fury %-12%%") and handRow(text, "Off hand"):find("Fury %-100%%"),
  "newly imported per-hand DPS weights apply to both the drop and its baseline: " .. text)
QuestRelayDB.settings.weightsBySpec = nil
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
assert(text:find("^Quest Relay\nMain hand.-\n    .-%-6 Strength") and not text:find("Quest Relay", 2, true),
  "optional stat details belong under the matching hand without a second heading")
text = tooltipFor(loot)
assert(text:find("Off hand.-%-22 Attack Power.-%+5%.2 DPS.-Main hand.-%-6 Strength.-%-1 Hit.-%-1%.9 DPS"),
  "optional stat changes must use the weapon in their own row: " .. text)
QuestRelayDB.settings.gearOffHandFirst = false
local mainFirst = tooltipFor(loot)
assert(mainFirst:find("^Quest Relay\nMain hand.-%-6 Strength.-%-1 Hit.-%-1%.9 DPS.-Off hand.-%-22 Attack Power.-%+5%.2 DPS"),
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
assert(text == "Quest Relay\nRing top  Arms -38%  Fury -38%  Protection -38%\n    -3 Strength" ..
  "\nRing bot  Arms +25%  Fury +25%  Protection +25%\n    +1 Strength", text)

equipment[13], equipment[14] = "strengthTrinket", "staminaTrinket"
text, labels = tooltipFor("trinket")
assert(labels["Trinket top"] and labels["Trinket bot"], "both physical trinket slots need white labels")
assert(text == "Quest Relay\nTrinket top  Arms -25%  Fury -25%  Protection +50%\n    -4 Strength, +4 Stamina" ..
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
QuestRelayDB.settings.gearTooltips = false
assert(tooltipFor(loot) == "" and tooltipFor("ring") == "" and tooltipFor("trinket") == "")
print("Gear tooltips compare each equipped hand, ring and trinket slot for every spec")
