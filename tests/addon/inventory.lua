QuestRelay = {}
dofile("addon/QuestRelay_Guide/Profile.lua")
assert(QuestRelay:BagItems() == nil)

NUM_BAG_SLOTS = 1
C_Container = {
  GetContainerNumSlots = function(bag)
    assert(bag == 0 or bag == 1, "only carried containers should be scanned")
    return 2
  end,
  GetContainerItemInfo = function(bag, slot)
    if slot == 1 then return { itemID = 3829, stackCount = bag + 1 } end
  end,
}
assert(QuestRelay:BagItems()[3829] == 3)
C_Container.GetContainerNumFreeSlots = function(bag) return 1, bag == 0 and 0 or 32 end
C_Item = { GetItemInfo = function(id) assert(id == 3829); return "Frost Oil", nil, nil, nil, nil, nil, nil, 5 end }
local _, free, stacks = QuestRelay:BagItems()
assert(free == 1 and stacks[3829] == 5, "specialty bags must not contribute free slots")
C_Container.GetContainerNumFreeSlots = function() return 0, 0 end
_, free = QuestRelay:BagItems()
assert(free == 0, "full bags have known zero capacity")
do
  local oldInfo = C_Container.GetContainerItemInfo
  C_Container.GetContainerItemInfo = function(bag, slot)
    local id = slot == 1 and 3829 or 4389
    return {itemID = id, stackCount = id == 3829 and bag + 1 or 5}
  end
  local _, room, _, split = QuestRelay:BagItems()
  assert(room == 0 and split and split[3829] == 2 and not split[4389],
    "two ordinary bags can contain two partially filled stacks even when all their slots are occupied")
  C_Container.GetContainerItemInfo = oldInfo
end
C_Container.GetContainerNumFreeSlots = function() return 1 end
_, free = QuestRelay:BagItems()
assert(free == nil, "unknown bag type must leave capacity unavailable")
C_Item = nil
C_Container.GetContainerItemInfo = function() return { stackCount = 1 } end
assert(QuestRelay:BagItems() == nil, "unavailable item ID must invalidate a partial snapshot")

C_Container = nil
GetContainerNumSlots = function() return 1 end
GetContainerItemInfo = function() return 111, 2, nil, nil, nil, nil, "|Hitem:4389:0|h[Gyrochronatom]|h" end
assert(QuestRelay:BagItems()[4389] == 4)
GetContainerItemInfo = function() return nil end
assert(next(QuestRelay:BagItems()) == nil, "known empty bags have a valid empty snapshot")

local profile = { questsDone = {}, questLog = {}, professions = {}, reputations = {} }
assert(QuestRelay:EquippedTrinkets() == nil)
GetInventoryItemID = function(unit, slot)
  assert(unit == "player" and (slot == 13 or slot == 14))
  return slot == 14 and 19812 or nil
end
profile.equippedTrinkets = QuestRelay:EquippedTrinkets()
assert(#profile.equippedTrinkets == 1 and profile.equippedTrinkets[1] == 19812)
GetInventoryItemID = function(unit, slot)
  assert(unit == "player" and slot >= 1 and slot <= 19)
  return slot == 9 and 16735 or nil
end
profile.equippedGear = QuestRelay:EquippedGear()
assert(#profile.equippedGear == 1 and profile.equippedGear[1] == 16735)
do
  local boots = "Revelosh's Boots of the Beast"
  GetInventoryItemID = function(_, slot)
    if slot == 8 then return 9387 end
    if slot == 11 or slot == 12 then return 12001 end
  end
  GetInventoryItemLink = function(_, slot) if slot == 8 then return "item:9387:0:0:0:0:0:123" end end
  C_Item = { GetItemInfo = function(link)
    if link == 12001 then error("item is uncached") end
    assert(link == "item:9387:0:0:0:0:0:123")
    return boots, link, 3, 45, 40, "Armor", "Plate", 1, "INVTYPE_FEET", 132589, 8087
  end }
  C_TooltipInfo = { GetInventoryItem = function(unit, slot)
    assert(unit == "player" and slot == 8)
    return {lines = {
      {leftText = "|cff0070dd" .. boots .. "|r"},
      {leftText = "Feet", rightText = "Plate"},
      {leftText = "|cff00ff00+6 Strength|r"},
      {leftText = 'Enchanted "Surefooted"'},
      {leftText = "Durability 65 / 65"},
    }}
  end }
  UnitStat = function(_, index) return 10, index * 100 end
  UnitHealthMax = function() return 5343 end
  UnitArmor = function() return 400, 520 end
  local _, unnecessary = QuestRelay:EquippedGear()
  assert(not unnecessary, "quest checks should only read IDs")
  local ids, equipment = QuestRelay:EquippedGear(true)
  assert(#ids == 3 and ids[3] == 12001 and equipment, "preserve the planner's compact inventory plus worn slots")
  assert(#equipment == 3 and equipment[1].slot == 8 and equipment[1].id == 9387)
  assert(equipment[2].slot == 11 and equipment[3].slot == 12 and equipment[3].id == 12001)
  local item = equipment[1]
  assert(item.name == boots and item.quality == 3 and item.icon == 132589 and item.sellCopper == 8087)
  assert(item.lines[1].right == "Plate" and item.lines[2].text == "+6 Strength" and #item.lines == 4)
  profile.equipment, profile.attributes = equipment, QuestRelay:CharacterAttributes()
  assert(profile.attributes.health == 5343 and profile.attributes.strength == 100 and profile.attributes.armor == 520)
  C_TooltipInfo, UnitStat, UnitHealthMax, UnitArmor = nil, nil, nil, nil
  GetItemStats = function(link)
    assert(link == "item:9387:0:0:0:0:0:123")
    return { ITEM_MOD_STRENGTH_SHORT = 6 }
  end
  ITEM_MOD_STRENGTH_SHORT = "Strength"
  GetInventoryItemDurability = function(slot) if slot == 8 then return 53, 65 end end
  local _, fallback = QuestRelay:EquippedGear(true)
  assert(fallback[1].name == boots and fallback[1].lines[1].text == "Plate")
  assert(fallback[1].lines[2].text == "+6 Strength" and fallback[1].lines[3].text == "Durability 53 / 65")
  GetItemStats, GetInventoryItemDurability, ITEM_MOD_STRENGTH_SHORT = nil, nil, nil
  GetInventoryItemLink, C_Item = nil, nil
  GetInventoryItemID = function() return nil end
  local empty, slots = QuestRelay:EquippedGear(true)
  assert(#empty == 0 and #slots == 0)
end
GetInventoryItemID = nil
UnitRace = function() return "Skyborne", "Skyborne" end
UnitFactionGroup = function() return "Horde" end
assert(QuestRelay:RaceID() == 96, "older race API identifies a Windshaper by faction")
UnitFactionGroup = function() return "Alliance" end
assert(QuestRelay:RaceID() == 95, "older race API identifies a High Order Skyborne by faction")
UnitRace = function() return "localized", "Skyborne", 96 end
assert(QuestRelay:RaceID() == 96, "prefer the numeric client race ID")
function QuestRelay:BuildProfile() return profile end
assert(QuestRelay:ProfileJSON():find('"equippedGear":[16735]', 1, true))
assert(QuestRelay:ProfileJSON():find('"equipment":[{', 1, true))
assert(QuestRelay:ProfileJSON():find('"text":"Enchanted \\"Surefooted\\""', 1, true))
assert(QuestRelay:ProfileJSON():find('"health":5343', 1, true))
assert(QuestRelay:ProfileJSON():find('"equippedTrinkets":[19812]', 1, true))
assert(QuestRelay:MerchantsFavor() == nil)
C_CurrencyInfo = { GetCurrencyInfo = function(id) assert(id == 3402); return { quantity = 1200 } end }
assert(QuestRelay:MerchantsFavor() == 1200)
profile.merchantsFavor = QuestRelay:MerchantsFavor()
assert(QuestRelay:ProfileJSON():find('"merchantsFavor":1200', 1, true))
C_CurrencyInfo.GetCurrencyInfo = function() return { quantity = 0 } end
assert(QuestRelay:MerchantsFavor() == 0)
C_CurrencyInfo.GetCurrencyInfo = function() error("not available") end
assert(QuestRelay:MerchantsFavor() == nil)
C_CurrencyInfo = nil
profile.moneyCopper = 0
assert(QuestRelay:ProfileJSON():find('"moneyCopper":0', 1, true))
profile.moneyCopper = 123456
assert(QuestRelay:ProfileJSON():find('"moneyCopper":123456', 1, true))
do
  local previousTime = GetTime
  GetTime = function() return 100 end
  C_Container = { GetItemCooldown = function(id) assert(id == 6948); return 50, 120, 1 end }
  profile.hearthCooldownSeconds = QuestRelay:HearthCooldownSeconds()
  assert(profile.hearthCooldownSeconds == 70 and QuestRelay:ProfileJSON():find('"hearthCooldownSeconds":70', 1, true))
  C_Container = nil
  GetItemCooldown = function() return 0, 0, 1 end
  assert(QuestRelay:HearthCooldownSeconds() == 0)
  GetItemCooldown = nil
  assert(QuestRelay:HearthCooldownSeconds() == nil)
  GetTime = previousTime
end
assert(not QuestRelay:ProfileJSON():find('"bagItems"', 1, true))
profile.bagItems = {}
assert(QuestRelay:ProfileJSON():find('"bagItems":{}', 1, true))
profile.bagItems = { [4389] = 4, [3829] = 3 }
assert(QuestRelay:ProfileJSON():find('"bagItems":{"3829":3,"4389":4}', 1, true))
profile.bagFreeSlots, profile.bagStackSizes, profile.bagSplitStacks = 0, { [4389] = 5 }, { [4389] = 2 }
assert(QuestRelay:ProfileJSON():find('"bagSplitStacks":{"4389":2}', 1, true))
assert(QuestRelay:ProfileJSON():find('"bagFreeSlots":0', 1, true))
assert(QuestRelay:ProfileJSON():find('"bagStackSizes":{"4389":5}', 1, true))
dofile("tests/addon/frames.lua")
dofile("addon/QuestRelay_Guide/Core.lua")
dofile("addon/QuestRelay_Guide/Automation.lua")
local player = "First"
UnitName = function() return player end
GetRealmName = function() return "Forever" end
QuestRelayDB = { completedQuestIds = { [999] = true } }
QuestRelay:InitDB()
QuestRelay:OnQuestTurnedIn(348)
player = "Second"
C_QuestLog = { GetAllCompletedQuestIDs = function() return { 123 } end }
local done = QuestRelay:CompletedQuestIds()
assert(#done == 1 and done[1] == 123, "an alt must export only its own quest history")
C_QuestLog.GetAllCompletedQuestIDs = nil
player = "First"
done = QuestRelay:CompletedQuestIds()
assert(#done == 1 and done[1] == 348, "the original character retains observed turn-ins without client history")
QuestRelayGuides = { route = { steps = {
  { questName = "Stranglethorn Fever", quest = 348 }, { questName = "Stranglethorn Fever", quest = 349 },
} } }
C_QuestLog.GetNumQuestLogEntries = function() return 1 end
C_QuestLog.GetInfo = function() return { title = "Stranglethorn Fever" } end
local entry = QuestRelay:QuestLog()[1]
assert(entry.title == "Stranglethorn Fever" and not entry.questId, "a title-only export leaves the quest ID for the catalog to resolve")
do
  local originalInfo = C_QuestLog.GetInfo
  local title = "Appel aux armes"
  local calls = 0
  local clientInfo = {title=title, questID=0}
  C_QuestLog.GetInfo = function() return clientInfo end
  C_QuestLog.GetQuestIDForLogIndex = function(slot) assert(slot == 1); calls = calls + 1; return 677 end
  local row = QuestRelay:QuestLog()[1]
  assert(row.title == title and row.questId == 677 and calls == 1, "recover a stable ID from the exact slot of a localized quest")
  assert(clientInfo.questID == 0, "preserve the client-owned info table")
  profile.questLog = {row}
  assert(QuestRelay:ProfileJSON():find('"questId":677', 1, true), "the recovered ID reaches the planner profile")
  C_QuestLog.GetInfo = function() return {title=title, questId=678, questID=0} end
  assert(QuestRelay:QuestLog()[1].questId == 678 and calls == 1, "use an existing usable ID before reading another API")
  C_QuestLog.GetInfo = function() return {title=title, isHeader=true} end
  assert(#QuestRelay:QuestLog() == 0 and calls == 1, "never identify a header as an active quest")
  C_QuestLog.GetInfo = function() return {title=title} end
  C_QuestLog.GetQuestIDForLogIndex = function() error("unsupported") end
  local previousQuestLog = QuestLog
  QuestLog = {GetInfo=function(slot) assert(slot == 1); return {title=title, questId=678} end}
  assert(QuestRelay:QuestLog()[1].questId == 678, "use a matching second quest-log API when the first omits the ID")
  QuestLog.GetInfo = function() return {title="Another quest", questID=676} end
  assert(QuestRelay:QuestLog()[1].questId == nil, "conflicting titles across APIs cannot identify the quest")
  QuestLog = previousQuestLog
  GetQuestLogTitle = function() return title, 40, 0, false, false, -1, 1, 679, true end
  assert(QuestRelay:QuestLog()[1].questId == 679, "an agreeing Classic title row supplies its eighth value as the ID")
  GetQuestLogTitle = function() return "Another quest", 40, 0, false, false, nil, 0, 676 end
  assert(QuestRelay:QuestLog()[1].questId == nil, "do not borrow an ID from a different row")
  C_QuestLog.GetInfo = nil
  GetQuestLogTitle = function() return title, 40, 0, false, false, -1, 1, 678, true end
  row = QuestRelay:QuestLog()[1]
  assert(row.questId == 678 and row.failed, "on a legacy-only client neither frequency nor the starting-event flag is an ID")
  GetQuestLogTitle = function() return title, 40, nil, 0, false, false, 1, 2 end
  assert(QuestRelay:QuestLog()[1].questId == nil, "a tagged tuple with missing ID cannot use frequency as a quest ID")
  GetQuestLogTitle, C_QuestLog.GetQuestIDForLogIndex, C_QuestLog.GetInfo = nil, nil, originalInfo
end
dofile("addon/QuestRelay_Guide/DungeonData.lua")
profile.knownSpells = { 1229432, 1230171 }
assert(QuestRelay:ProfileJSON():find('"knownSpells":[1229432,1230171]', 1, true), "learned quest recipes must reach the desktop profile")
C_SpellBook = { IsSpellKnown = function(id) return id == 1229432 end }
IsPlayerSpell = function(id) return id == 1230171 end
IsSpellKnown = function() error("unavailable") end
local spells, checked = QuestRelay:KnownQuestSpells()
assert(#spells == 2 and spells[1] == 1229432 and spells[2] == 1230171, "only confirmed spells from the quest gates are reported")
profile.checkedSpells = checked
assert(#checked == #QuestRelay.QuestGateSpells and QuestRelay:ProfileJSON():find('"checkedSpells":[', 1, true))
C_SpellBook, IsPlayerSpell = nil, nil
assert(QuestRelay:QuestSpellKnown(20219) == nil, "an unavailable spellbook cannot establish an unlearned school")
print("Bag snapshots and profile export passed")
do
  local open = false
  GetProfessions = function() return nil, 12, nil, 15 end
  GetProfessionInfo = function(i)
    if i == 12 then return "Dépeçage", nil, 300, 300, nil, nil, 393, 10 end
    return "Fishing", nil, 220, 225, nil, nil, 356
  end
  SKINNING = "Dépeçage"
  GetNumSkillLines = function() return open and 4 or 1 end
  ExpandSkillHeader = function(i) assert(i == 1); open = true end
  CollapseSkillHeader = function(i) assert(i == 1); open = false end
  GetSkillLineInfo = function(i)
    if i == 1 then return "Professions", true, open end
    if i == 2 then return "Dépeçage", false, nil, 300, 70, 10, 300 end
    if i == 3 then return "Fishing", false, nil, 220, 70, 25, 225 end
    return "Mining", false, nil, 150, 70, -5, 225
  end
  local function byID()
    local rows = QuestRelay:Professions()
    assert(#rows == 3 and not open, "merge both APIs and restore the skills pane")
    local result = {}
    for _, p in ipairs(rows) do result[p.id] = p end
    return result, rows
  end
  local p, rows = byID()
  assert(p[393].bonus == 10 and p[393].skill == 300 and p[356].bonus == 25 and p[186].bonus == -5)
  profile.professions = rows
  assert(QuestRelay:ProfileJSON():find('"bonus":10', 1, true))
  GetProfessions, GetProfessionInfo = nil, nil
  p = byID()
  assert(p[393].bonus == 10 and p[393].name == "Dépeçage" and p[356].bonus == 25)
  GetNumSkillLines, GetSkillLineInfo, ExpandSkillHeader, CollapseSkillHeader, SKINNING = nil, nil, nil, nil, nil
  GetProfessions = function() return { 1 } end
  GetProfessionInfo = function() return "Skinning", nil, 300, 300 end
  local unknown = QuestRelay:Professions()[1]
  assert(unknown.id == 393 and unknown.bonus == nil and unknown.skill == 300)
  GetProfessions, GetProfessionInfo = nil, nil
end
do
  C_QuestLog.GetInfo = function() return { title = "Pyrewood Ambush", questID = 452 } end
  C_QuestLog.IsFailed = function(id) return id == 452 end
  profile.questLog = QuestRelay:QuestLog()
  assert(profile.questLog[1].failed and QuestRelay:ProfileJSON():find('"failed":true', 1, true),
    "a failed encounter must be exported for route planning")
  assert(not QuestRelay:QuestLogIndex("Pyrewood Ambush", 452), "a failed attempt cannot advance a guide objective")
  local name = "A Little Help From My Friends"
  C_QuestLog.IsFailed = nil
  C_QuestLog.GetInfo = function() return {title=name, questID=4491} end
  C_QuestLog.ReadyForTurnIn = function() return true end
  GetQuestLogTitle = function() return name, 55, 0, false, false, -1, 0, 4491 end
  profile.questLog = QuestRelay:QuestLog()
  assert(profile.questLog[1].failed and profile.questLog[1].readyForTurnIn == false,
    "a legacy failure for the same quest overrides stale success on a modern row that leaves failure unspecified")
  assert(not QuestRelay:QuestLogIndex(name,4491), "failed escort cannot be mistaken for an accepted, live pickup")
  GetQuestLogTitle = function() return name, 55, 0, false, false, -1, 0, 99999 end
  assert(not QuestRelay:QuestLog()[1].failed, "never borrow failure from a same-name quest with a different ID")
  GetQuestLogTitle = function() return name, 55, 0, false, false, nil, 0, 4491 end
  assert(QuestRelay:QuestLogIndex(name,4491) == 1 and QuestRelay:QuestLog()[1].readyForTurnIn,
    "a fresh attempt resumes once the native log removes the failure")
  C_QuestLog.ReadyForTurnIn = nil
  C_QuestLog.IsFailed, C_QuestLog.GetInfo = nil, nil
  GetQuestLogTitle = function() return "Pyrewood Ambush", 18, nil, 0, false, false, -1, 0, 452 end
  assert(QuestRelay:QuestLog()[1].failed, "legacy -1 marks a failed attempt")
  GetQuestLogTitle = nil
end
do
  local originalTime = time
  time = os.time
  local originalGuides, originalActive, originalInfo = QuestRelayGuides, QuestRelayActive, C_QuestLog.GetInfo
  local oldRefresh, oldPrint = QuestRelay.RefreshAll, QuestRelay.Print
  QuestRelay.RefreshAll, QuestRelay.Print = function() end, function() end
  local name = "The Sleeper Has Awakened"
  local function questCard(id, kind) return {id=id, kind=kind, quest=5321, questName=name} end
  local accept, escort, handin = questCard("accept","accept"), questCard("escort","explore"), questCard("handin","turnin")
  local trip = {id="journey",kind="travel",quest=0}
  local shared = questCard("shared","collect")
  shared.objectives = {{quest=5321,index=1},{quest=938,index=1}}
  local oldShared = questCard("old-shared","collect")
  oldShared.detail = "For The Sleeper Has Awakened and Mist"
  QuestRelayGuides = {escort={name="escort",steps={shared,oldShared,accept,escort,trip,handin}}}
  QuestRelayActive = "escort"
  QuestRelayDB.activeByCharacter[QuestRelay:GuidePlayerKey()] = QuestRelayActive
  local state = QuestRelay:State()
  state.done = {shared=true,["old-shared"]=true,accept=true,escort=true,journey=true}
  state.current = handin.id
  local failed, held = true, true
  C_QuestLog.GetInfo = function() return held and {title=name,questID=5321,isFailed=failed} or nil end
  QuestRelay:CheckCurrentObjectives()
  assert(QuestRelay:CurrentStep()==accept and state.done.shared and state.done["old-shared"] and not state.done.escort and not state.done.journey,
    "a failed follower clears its own prior credit and direct onward trip, preserving shared work")
  held=false
  QuestRelay:CheckCurrentObjectives()
  assert(not state.done.accept and QuestRelay:QuestAttemptNotice(accept, {})=="Quest failed", "abandoning the attempt grants no credit")
  held, failed=true,false
  QuestRelay:OnQuestAccepted(5321)
  assert(QuestRelay:CurrentStep()==escort and not QuestRelay:QuestAttemptNotice(escort, QuestRelay:StepQuestEntries(escort)),
    "a real new acceptance resumes the escort before the old hand-in")
  QuestRelayGuides, QuestRelayActive, C_QuestLog.GetInfo = originalGuides, originalActive, originalInfo
  QuestRelay.RefreshAll, QuestRelay.Print, time = oldRefresh, oldPrint, originalTime
end
do
  function QuestRelay:QuestLogCount() return 1 end
  function QuestRelay:QuestLogInfo() return {questID=3364,title="Scalding Mornbrew Delivery"} end
  function QuestRelay:QuestObjectives() return {} end
  function QuestRelay:QuestReadyForTurnIn() return false end
  C_QuestLog.GetTimeAllowed = function(id) assert(id == 3364); return 300, 293 end
  profile.questLog = QuestRelay:QuestLog()
  assert(profile.questLog[1].timeLeftSeconds == 7 and profile.questLog[1].timeLeftVerified == true)
  assert(QuestRelay:ProfileJSON():find('"timeLeftSeconds":7,"timeLeftVerified":true', 1, true))
  C_QuestLog.GetTimeAllowed = nil
  GetQuestLogSelection = function() return 1 end
  GetQuestLogTimeLeft = function(index) assert(index == 1); return 4 end
  assert(QuestRelay:QuestLog()[1].timeLeftSeconds == 4)
  GetQuestLogTimeLeft = nil
  assert(QuestRelay:QuestLog()[1].timeLeftSeconds == nil)
  function QuestRelay:QuestLogCount() return 2 end
  function QuestRelay:QuestLogInfo(index) return {questID=index == 1 and 3364 or 3365,title="Delivery"} end
  GetQuestLogTimeLeft = function(...) assert(select("#",...)==0); return 4 end
  assert(QuestRelay:QuestLog()[1].timeLeftVerified == true, "the selected-quest legacy reader accepts no argument")
  assert(QuestRelay:QuestLog()[2].timeLeftVerified == nil)
  assert(QuestRelay:QuestLog()[2].timeLeftSeconds == nil, "a selected timer must never attach to another quest")
  GetQuestTimers = function() return 2, 53 end
  GetQuestIndexForTimer = function(i) return i == 1 and 2 or 1 end
  local rows = QuestRelay:QuestLog()
  assert(rows[1].timeLeftSeconds == 53 and rows[2].timeLeftSeconds == 2)
  C_QuestLog.GetQuestTimers = function() return {{questID=3364, questTimer=0}} end
  assert(QuestRelay:QuestLog()[1].timeLeftSeconds == 0, "explicit expiry from the ID-matched timer wins")
  GetQuestTimers, GetQuestIndexForTimer, GetQuestLogTimeLeft, GetQuestLogSelection, C_QuestLog.GetQuestTimers = nil,nil,nil,nil,nil
end
-- A Classic keyring travels with the character, but its empty slots cannot hold loot.
do
  local savedContainer, savedEnum, savedSlots, savedTime = C_Container, Enum, NUM_BAG_SLOTS, GetTime
  NUM_BAG_SLOTS, Enum, GetTime = 0, { BagIndex = { Keyring = -1 } }, nil
  C_Container = {
    GetContainerNumSlots = function(id) assert(id == 0 or id == -1); return id == 0 and 2 or 3 end,
    GetContainerNumFreeSlots = function(id) assert(id == 0, "a keyring cannot supply ordinary free slots"); return 1, 0 end,
    GetContainerItemInfo = function(id, slot)
      if slot == 1 then return { itemID = 4882, stackCount = id == 0 and 1 or 2 } end
    end,
  }
  local held, capacity = QuestRelay:BagItems()
  assert(held[4882] == 3 and capacity == 1 and QuestRelay:BagItemCount(4882) == 3)
  C_Container.GetContainerItemInfo = function(id) if id == -1 then return { stackCount = 1 } end end
  assert(QuestRelay:BagItems() == nil and QuestRelay:BagItemCount(4882) == nil, "a partial keyring is not an empty inventory")
  C_Container, Enum, NUM_BAG_SLOTS, GetTime = savedContainer, savedEnum, savedSlots, savedTime
end

do
  local previous, regular, enums = C_Container, NUM_BAG_SLOTS, Enum
  NUM_BAG_SLOTS, NUM_TOTAL_EQUIPPED_BAG_SLOTS = 4, 5
  Enum = { BagIndex = { ReagentBag = 5 } }
  C_Container = {
    GetContainerNumSlots = function(bag)
      assert(bag >= 0 and bag <= 5, "bank containers must stay out of carried inventory")
      return (bag == 0 or bag == 5) and 4 or 0
    end,
    GetContainerItemInfo = function(bag, slot)
      if slot == 1 then return {itemID=4589, stackCount=bag == 5 and 3 or 1} end
    end,
    GetContainerNumFreeSlots = function() return 3, 0 end,
  }
  local held, room = QuestRelay:BagItems()
  assert(held[4589] == 4 and QuestRelay:BagItemCount(4589) == 4, "sum the reagent bag and ordinary bags once each")
  assert(room == 3, "a reagent bag's empty slots cannot hold general quest loot")
  NUM_TOTAL_EQUIPPED_BAG_SLOTS, NUM_REAGENTBAG_SLOTS = nil, 1
  assert(QuestRelay:BagItems()[4589] == 4, "the separate reagent-slot count also identifies carried storage")
  NUM_REAGENTBAG_SLOTS = nil
  assert(QuestRelay:BagItems()[4589] == 1, "a Classic client without a reagent slot can use bag 5 for its bank")
  Enum.BagIndex.CharacterBankTab_1 = 6
  NUM_TOTAL_EQUIPPED_BAG_SLOTS, NUM_REAGENTBAG_SLOTS = 4, 0
  assert(QuestRelay:BagItems()[4589] == 4, "Forever's explicit reagent container precedes the bank even if the slot totals report four")
  NUM_TOTAL_EQUIPPED_BAG_SLOTS, NUM_REAGENTBAG_SLOTS = nil, nil
  C_Container, NUM_BAG_SLOTS, Enum = previous, regular, enums
end

do
  local savedClass, savedTrade = UnitClass, C_TradeSkillUI
  local savedNum, savedLine, savedOpen, savedClose = GetNumSkillLines, GetSkillLineInfo, ExpandSkillHeader, CollapseSkillHeader
  local open = false
  UnitClass = function() return "Voleur", "ROGUE", 4 end
  C_TradeSkillUI = { GetTradeSkillDisplayName = function(id) assert(id == 633); return "Crochetage" end }
  GetNumSkillLines = function() return open and 3 or 1 end
  GetSkillLineInfo = function(index)
    if index == 1 then return "Compétences de classe", true, open end
    if index == 2 then return "Crochetage", false, nil, 95, 0, 5, 150 end
    return "Other skill", false, nil, 50, 0, 0, 100
  end
  ExpandSkillHeader = function(i) assert(i == 1); open = true end
  CollapseSkillHeader = function(i) assert(i == 1); open = false end
  local skills = QuestRelay:Professions()
  assert(not open and #skills == 1 and skills[1].id == 633 and skills[1].skill == 95 and skills[1].bonus == 5)
  UnitClass, C_TradeSkillUI, GetNumSkillLines, GetSkillLineInfo = savedClass, savedTrade, savedNum, savedLine
  ExpandSkillHeader, CollapseSkillHeader = savedOpen, savedClose
end

-- A collected mount from the player's other faction is insufficient.
assert(QuestRelay:UsableMountSpells() == nil)
local spell = {18990, 23249, 6654, 458, 472, 5784, 13819}
local secret = {}
issecretvalue = function(v) return v == secret end
C_MountJournal = {
  GetMountIDs = function() return {1, 2, 3, 4, 5, 6, 7} end,
  GetMountInfoByID = function(id)
    if id == 6 then error("unavailable mount row") end
    return "Mount", spell[id], 1, false, id ~= 2, 0, false, true, 1, id == 4, id ~= 3
  end,
  GetMountUsabilityByID = function(id, checkIndoors)
    assert(checkIndoors and id ~= 2 and id ~= 3 and id ~= 4)
    if id == 7 then return secret end
    return id ~= 5
  end,
}
GetBuildInfo = function() return "1.60.1", "71139", "date", 11601 end
IsOutdoors = function() return true end
IsSwimming = function() return false end
IsFlying = function() return false end
IsInInstance = function() return false, "none" end
UnitOnTaxi = function(unit) assert(unit == "player"); return false end
local spells, mountBuild = QuestRelay:UsableMountSpells()
assert(mountBuild == 71139)
for _, api in ipairs({"IsOutdoors", "IsSwimming", "IsFlying", "IsInInstance", "UnitOnTaxi"}) do
  local saved = _G[api]
  _G[api] = function() return api ~= "IsOutdoors" end
  assert(QuestRelay:UsableMountSpells() == nil, "movement state: " .. api)
  _G[api] = saved
  local onGround, build = QuestRelay:UsableMountSpells()
  assert(onGround and onGround[1] == 18990 and build == 71139, "return to dry ground: " .. api)
end
assert(#spells == 1 and spells[1] == 18990)
local profile = { usableMountSpells = spells, usableMountBuild = mountBuild, questsDone = {}, questLog = {}, professions = {}, reputations = {} }
function QuestRelay:BuildProfile() return profile end
assert(QuestRelay:ProfileJSON():find('"usableMountSpells":[18990]', 1, true))
assert(QuestRelay:ProfileJSON():find('"usableMountBuild":71139', 1, true))
C_MountJournal.GetMountUsabilityByID = nil
profile.usableMountSpells = QuestRelay:UsableMountSpells()
assert(not QuestRelay:ProfileJSON():find('"usableMountSpells"', 1, true))
print("character-specific mount eligibility and addon JSON passed")
