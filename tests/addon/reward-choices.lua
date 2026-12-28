-- Quest Relay picks among gear and goods. Mounts, pets, bags, recipes, trinkets,
-- tabards and shirts, rare rewards, class-quest rewards and rewards the character
-- can't use are the player's choice.
dofile("tests/addon/frames.lua")
dofile("addon/QuestRelay_Guide/Core.lua")
dofile("addon/QuestRelay_Guide/Gear.lua")
local events, create = {}, CreateFrame
local rewardSubmitted
function hooksecurefunc(name, callback)
  assert(name=="GetQuestReward" and not rewardSubmitted)
  rewardSubmitted = callback
end
function GetQuestReward() end
function CreateFrame(...)
  local frame = create(...)
  function frame:RegisterEvent(event) events[event] = self end
  function frame:UnregisterEvent(event) events[event] = nil end
  return frame
end
dofile("addon/QuestRelay_Guide/Automation.lua")
CreateFrame = create
SlashCmdList = {}
dofile("addon/QuestRelay_Guide/Commands.lua")
local gearBestUpgrade = QuestRelay.BestUpgrade
local itemUpgrade, rewardMark, hideRewardMarks = QuestRelay.ItemUpgrade, QuestRelay.RewardMark, QuestRelay.HideRewardMarks
QuestRelayDB, QuestRelayCharacterDB = nil, nil
QuestRelay:InitDB()
local settings = QuestRelayDB.settings
settings.autoTurnIn, settings.autoReward, settings.autoUpgrade = true, true, true
local printed = {}
function QuestRelay:Print(message) printed[#printed + 1] = message end
function GetQuestID() return 96989 end

-- id = { vendor price, item class, subclass, quality, equip slot }
local items = {
  [5656] = { 10000, 15, 5 }, [5655] = { 12000, 15, 5 }, -- Brown Horse Bridle, Chestnut Mare Bridle
  [8485] = { 50, 15, 2 },                               -- Cat Carrier (Bombay)
  [2042] = { 300, 2, 7, 2, "INVTYPE_WEAPON" }, [2043] = { 900, 4, 2, 2, "INVTYPE_HAND" },
  [4496] = { 125, 1, 0 }, [7278] = { 80, 11, 2 },       -- Small Brown Pouch, Light Leather Quiver
  [2406] = { 50, 9, 1 },                                -- Pattern: Fine Leather Gloves
  [744] = { 1200, 4, 0, 2, "INVTYPE_TRINKET" },         -- Thunderbrew's Boot Flask
  [5976] = { 1, 4, 0, 1, "INVTYPE_TABARD" }, [45] = { 1, 4, 1, 1, "INVTYPE_BODY" }, -- Guild Tabard, a shirt
  [6448] = { 3000, 2, 7, 3, "INVTYPE_WEAPON" },          -- a rare sword
  [22523] = { 0, 15, 0 }, [22524] = { 0, 15, 0 },         -- Dawn and Crusade insignias
}
local offered, chosen, upgrade, uncached = {}, nil, nil, {}
function GetNumQuestChoices() return #offered end
function GetQuestItemLink(kind, index)
  assert(kind == "choice")
  return offered[index] and ("|Hitem:" .. offered[index] .. ":0|h[Item]|h")
end
function GetItemInfo(link)
  local id = tonumber(link:match("item:(%d+)"))
  local item = not uncached[id] and items[id]
  if not item then return nil end
  return "Item", link, item[4] or 2, 40, 40, "", "", 1, item[5] or "", 0, item[1], item[2], item[3]
end
local unusable = {}
function GetQuestItemInfo(kind, index)
  assert(kind == "choice")
  if not offered[index] then return end
  return "Item", 1, 1, 2, not unusable[index], offered[index]
end
function GetQuestReward(index)
  chosen = index
  if rewardSubmitted then rewardSubmitted(index) end
end
function QuestRelay:BestUpgrade() return upgrade end
function QuestRelay:ActiveSpec() return "arms" end

local function complete(choices, reason)
  offered, chosen = choices, nil
  QuestRelay:AutoQuestComplete()
  return chosen
end

assert(complete({ 2042, 2043 }) == 2, "between goods, the most valuable reward is taken")
do
  local saved = C_Item
  C_Item = {GetItemInfo=function() return GetItemInfo("item:2042:0") end}
  assert(complete({2042,2043}) == 2,"ignore vendor data from a different item")
  C_Item = saved
end
upgrade = 1
assert(complete({ 2042, 2043 }) == 1, "a gear upgrade beats vendor value")
upgrade = nil

assert(complete({ 5656, 5655 }) == nil, "the addon never picks a mount by vendor value")
assert(#printed == 1 and printed[1] == "This quest offers a mount. Choose the reward yourself.", "the player is told to choose")
assert(complete({ 5656, 5655 }) == nil and #printed == 1, "a repeated reward page does not repeat the message")
upgrade = 1
assert(complete({ 2043, 5656 }) == nil, "a mount among gear choices still waits for the player")
upgrade = nil
function GetQuestID() return 3861 end
assert(complete({ 8485, 2042 }) == nil and #printed == 2, "a companion pet is the player's choice too")

function GetQuestID() return 5 end
assert(complete({ 2042, 4496 }) == nil and printed[3] == "This quest offers a bag. Choose the reward yourself.",
  "a bag is the player's choice")
function GetQuestID() return 6 end
assert(complete({ 7278, 2043 }) == nil and #printed == 4, "so is a quiver or ammo pouch")
QuestRelayClassQuestRewards = { [1503] = true }
function GetQuestID() return 1503 end
upgrade = 1
assert(complete({ 2042, 2043 }) == nil and printed[5] == "This is a class quest. Choose the reward yourself.",
  "a class quest's reward waits for the player, even with an upgrade among the choices")
assert(not complete({}) and not complete({7326}), "Forged Steel stays manual while its four rewards load")
upgrade = nil
function GetQuestID() return 7 end
assert(complete({ 2042, 2043 }) == 2, "other quests still choose automatically")
for id, case in ipairs({
  { { 2042, 2406 }, "This quest offers a recipe.", "a recipe" },
  { { 2043, 744 }, "This quest offers a trinket.", "a trinket" },
  { { 5976, 2042 }, "This quest offers a tabard or shirt.", "a tabard" },
  { { 2042, 45 }, "This quest offers a tabard or shirt.", "a shirt" },
  { { 2042, 6448 }, "This quest offers a rare or epic reward.", "a rare item" },
}) do
  function GetQuestID() return 100 + id end
  assert(complete(case[1]) == nil and printed[#printed] == case[2] .. " Choose the reward yourself.",
    case[3] .. " is the player's choice")
end
local messages = #printed
function GetQuestID() return 200 end
QuestRelay.BestUpgrade = gearBestUpgrade
do
  function GetQuestID() return 9137 end
  for _, upgrades in ipairs({false,true}) do
    settings.autoUpgrade = upgrades
    assert(not complete({22523,22524}),"a choice of unsellable tokens belongs to the player")
    assert(not complete({22524,22523}),"reordering tokens does not decide their value")
  end
  assert(#printed == messages+1 and printed[#printed]:find("vendor price"),"explain the choice once")
  function GetQuestID() return 200 end
  messages = #printed
end
function QuestRelay:ItemUpgrade() return nil, nil, nil, true end
assert(not complete({2042, 2043}), "wait for the worn item before considering vendor prices")
function QuestRelay:ItemUpgrade(link) return link:find("item:2042:") and 5 or -1 end
unusable = { [1] = true }
assert(complete({ 2042, 2043 }) == 2, "an upgrade the character can't use is not taken; vendor value decides instead")
local marked = {}
_G.QuestInfoRewardsFrameQuestInfoItem1, _G.QuestInfoRewardsFrameQuestInfoItem2 = {}, {}
function QuestRelay:RewardMark(button) marked[button] = true end
function QuestRelay:HideRewardMarks() end
QuestRelay:RefreshRewardMarks()
assert(marked[QuestInfoRewardsFrameQuestInfoItem2] and not marked[QuestInfoRewardsFrameQuestInfoItem1],
  "the reward window shows no upgrade mark on a reward the character can't use")
unusable = { [1] = true, [2] = true }
assert(complete({ 2042, 2043 }) == nil and printed[messages + 1] == "This character can't use any of the rewards. Choose the reward yourself.",
  "when the character can use none of the rewards, the player chooses")
unusable = {}
function GetQuestID() return 201 end
assert(complete({ 2042, 2043 }) == 1, "a usable upgrade is still taken over vendor value")
function QuestRelay:BestUpgrade() return upgrade end
C_MountJournal = { GetMountFromItem = function(id) return id == 2043 and 41 or nil end }
assert(complete({ 2042, 2043 }) == nil and printed[#printed]:find("mount"), "an item the client knows as a mount waits for the player")
messages = #printed
C_MountJournal = nil

uncached[2043] = true
assert(complete({ 2042, 2043 }) == nil and #printed == messages, "uncached item data waits silently")
uncached[2043] = nil

-- Exercise the real comparison and marks on the same offers as automation.
QuestRelay.BestUpgrade, QuestRelay.ItemUpgrade = gearBestUpgrade, itemUpgrade
QuestRelay.RewardMark, QuestRelay.HideRewardMarks = rewardMark, hideRewardMarks
local first = CreateFrame("Button","QuestInfoRewardsFrameQuestInfoItem1")
local second = CreateFrame("Button","QuestInfoRewardsFrameQuestInfoItem2")
local choiceClick
function second:HookScript(event, callback)
  assert(event=="OnClick" and not choiceClick,"attach one observer per choice button")
  choiceClick = callback
end
function UnitClass() return "Warrior", "WARRIOR" end
function GetInventoryItemLink() end
function GetItemStats(link)
  if link:find("item:2042:") then return {ITEM_MOD_DAMAGE_PER_SECOND_SHORT=60} end
  return {ITEM_MOD_STRENGTH_SHORT=3}
end
function GetQuestID() return 202 end
do
  local level, playerInfo = UnitLevel, C_PlayerInfo
  C_PlayerInfo = {CanUseItem=function() return true end}
  function UnitLevel() return 39 end
  assert(complete({2042,2043}) == 1, "save a better level 40 weapon for later")
  local read, seen = GetItemInfo, {}
  function GetItemInfo(link)
    if seen[link] then return read(link) end
    seen[link] = true
  end
  assert(not complete({2042,2043}), "a cold first lookup cannot authorize a reward")
  for _,modern in ipairs({false,true}) do
    for _,delay in ipairs({1,2,4,8}) do
      local reads = {}
      local function partial(link)
        local fields = {read(link)}
        reads[link] = (reads[link] or 0)+1
        if reads[link]<=delay then fields[5]=nil end
        return unpack(fields,1,13)
      end
      GetItemInfo, C_Item = partial, modern and {GetItemInfo=partial} or nil
      assert(complete({2042,2043}) == 1, "a pending level alone doesn't disqualify an approved upgrade")
    end
  end
  C_Item = nil
  function GetItemInfo(link)
    local fields = {read(link)}
    fields[5] = 0
    return unpack(fields,1,13)
  end
  assert(complete({2042,2043}) == 1, "a known zero requirement still allows the upgrade")
  C_Item = {GetItemInfo=function(link)
    local fields = {read(link)}
    fields[5] = nil
    return unpack(fields,1,13)
  end}
  for _,reported in ipairs({0,39,40}) do
    function GetItemInfo(link)
      local fields = {read(link)}
      fields[4] = reported
      return unpack(fields,1,13)
    end
    assert(complete({2042,2043}) == 1, "the secondary API's minimum level doesn't veto the upgrade")
  end
  C_Item, GetItemInfo = nil, read
  function UnitLevel() return 40 end
  assert(complete({2042,2043}) == 1)
  UnitLevel, C_PlayerInfo = level, playerInfo
end
-- Khan Hratha (1381). A level 34 Rogue can keep the level 35 leather
-- belt even if the quest page and the character API both say "unusable".
do
  local level, playerInfo, tooltip, class, spec = UnitLevel, C_PlayerInfo, C_TooltipInfo, UnitClass, QuestRelay.ActiveSpec
  local read, stats, quest = GetItemInfo, GetItemStats, GetQuestID
  items[6788], items[6789] = {3331,4,2,2,"INVTYPE_WAIST"}, {4012,4,1,2,"INVTYPE_CLOAK"}
  function GetQuestID() return 1381 end
  function UnitLevel() return 34 end
  function UnitClass() return "Rogue", "ROGUE" end
  function QuestRelay:ActiveSpec() return "combat" end
  function GetItemInfo(link)
    local fields = {read(link)}
    fields[1] = link:find("item:6788:") and "Kolkar Hunter's Belt" or "Ceremonial Centaur Blanket"
    fields[4], fields[5] = 42, 35
    return unpack(fields,1,13)
  end
  function GetItemStats(link)
    if link:find("item:6788:") then return {ITEM_MOD_AGILITY_SHORT=8,ITEM_MOD_STAMINA_SHORT=9} end
    return {ITEM_MOD_INTELLECT_SHORT=2,ITEM_MOD_SPIRIT_SHORT=9}
  end
  local red, white = {r=1,g=0.1,b=0.1}, {r=1,g=1,b=1}
  local waistLabel, backLabel = INVTYPE_WAIST, INVTYPE_CLOAK
  INVTYPE_WAIST, INVTYPE_CLOAK = "Waist","Back"
  local slot = {leftText="Waist",leftColor=white,rightText="Leather",rightColor=white}
  local requirement = {leftText="Requires Level 35",leftColor=red}
  local belt = {id=6788,lines={{leftText="Kolkar Hunter's Belt"},slot,requirement}}
  local cloak = {id=6789,lines={{leftText="Ceremonial Centaur Blanket"},{leftText="Back",leftColor=white},requirement}}
  C_TooltipInfo = {GetHyperlink=function(link) return link:find("item:6788:") and belt or cloak end}
  C_PlayerInfo = {CanUseItem=function() return false end}
  unusable = {true,true}
  assert(complete({6788,6789})==1 and complete({6789,6788})==2, "claim the level-gated upgrade in either order")
  QuestRelay:RefreshRewardMarks()
  assert(second.questRelayMark.text:find("+",1,true), "reward marks use the same rule")
  for _,text in ipairs({"", " ", "|cffff2020|r", "Requires", "Unidentified warning"}) do
    belt.lines[4] = {leftText=text,leftColor=red}
    assert(not complete({6788,6789}) and not complete({6789,6788}),
      "an unreadable warning cannot authorize a vendor choice or prove a level-only veto")
  end
  belt.lines[4] = nil
  slot.rightText = "Plate"
  assert(not complete({6788,6789}) and not complete({6789,6788}),
    "a stale armor label cannot establish a level-only restriction")
  do
    local readInfo = GetItemInfo
    for _,field in ipairs({7,12,13}) do
      for _,order in ipairs({{6788,6789},{6789,6788}}) do
        local firstRead = true
        function GetItemInfo(link)
          local fields = {readInfo(link)}
          if link:find("item:6788:") and firstRead then
            fields[field] = field==7 and "Plate" or nil
            firstRead = false
          end
          return unpack(fields,1,13)
        end
        slot.rightColor = red
        assert(not complete(order), "a partial armor lookup must not send a leveling upgrade to the vendor")
      end
    end
    GetItemInfo, slot.rightColor = readInfo, white
  end
  do
    local readInfo, levelFormat = GetItemInfo, ITEM_MIN_LEVEL
    function GetItemInfo(link)
      local fields = {readInfo(link)}
      fields[7] = link:find("item:6788:") and "Leder" or "Stoff"
      return unpack(fields,1,13)
    end
    ITEM_MIN_LEVEL, requirement.leftText = "Benötigt Stufe %d","Benötigt Stufe 35"
    INVTYPE_WAIST, slot.leftText, slot.rightText = "Taille","Taille","Platte"
    assert(not complete({6788,6789}) and not complete({6789,6788}),
      "check a localized armor type against the item's localized subtype")
    slot.rightText = "Leder"
    assert(complete({6788,6789})==1 and complete({6789,6788})==2, "claim the localized higher-level upgrade")
    GetItemInfo, ITEM_MIN_LEVEL, requirement.leftText = readInfo, levelFormat, "Requires Level 35"
    INVTYPE_WAIST, slot.leftText = "Waist","Waist"
  end
  slot.rightText = "Leather"
  local back = cloak.lines[2]
  cloak.lines = {cloak.lines[1],requirement}
  assert(not complete({6788,6789}), "a level alone cannot override a refusal even for a cloak")
  cloak.lines = {cloak.lines[1],{leftText="Binds when picked up",leftColor=white},requirement}
  assert(not complete({6788,6789}), "other readable text does not establish the equipment slot")
  cloak.lines[2] = back
  slot.rightColor = red
  assert(complete({6788,6789})==2, "red armor type still rules out the belt")
  -- The broad usability flags may describe the class rather than a
  -- learned proficiency. A visible second restriction still matters.
  local playerVeto = C_PlayerInfo
  C_PlayerInfo, unusable = {CanUseItem=function() return true end}, {}
  slot.rightColor = white
  for _,text in ipairs({"", " ", "|cffff2020|r"}) do
    belt.lines[4] = {leftText=text,leftColor=red}
    assert(not complete({6788,6789}), "an approved item still waits for a blank red requirement")
  end
  belt.lines[4] = nil
  slot.rightColor = red
  for _,blank in ipairs({"",false}) do
    slot.rightText = blank or nil
    assert(not complete({6788,6789}) and not complete({6789,6788}),
      "wait for a red proficiency label to load")
  end
  slot.rightText = "Leather"
  slot.rightColor = nil
  for _,label in ipairs({"Waist","Chest",""}) do
    slot.leftText = label
    assert(not complete({6788,6789}) and not complete({6789,6788}),
      "wait for the proficiency color even if its slot hasn't finished loading")
    assert(QuestRelay:RefreshRewardMarks(), "a pending proficiency must not mark an upgrade")
  end
  slot.leftText, slot.rightColor = "Waist",white
  assert(complete({6788,6789})==1, "claim the future upgrade once the slot and proficiency are confirmed")
  table.insert(belt.lines,3,{leftText="Requires Level 38",leftColor=red})
  assert(not complete({6788,6789}) and not complete({6789,6788}),
    "two inconsistent level lines should not authorize a choice")
  table.remove(belt.lines,3)
  requirement.leftText = "Requires Level 40"
  assert(not complete({6788,6789}) and not complete({6789,6788}),
    "an approved reward with two different minimum levels needs a fresh read")
  requirement.leftText = "Requires Level 35"
  local oldRetrieving = RETRIEVING_ITEM_INFO
  RETRIEVING_ITEM_INFO = "Retrieving item information"
  for _,partial in ipairs({"Classes:", "Races: ", "Requires ", "Requires |cffff2020|r", "Requires Level ",
      "Classes: Loading...", "Requires Retrieving item information (100)", "Requires Timbermaw Hold - Loading...",
      "Requires |cffff2020|r (100)", "Requires \194\160", "Requires \227\128\128 (100)",
      "Requires Herbalism ()", "Requires  - Honored", "Requires Timbermaw Hold - "}) do
    belt.lines[4] = {leftText=partial,leftColor=red}
    assert(not complete({6788,6789}) and not complete({6789,6788}),
      "an empty red requirement needs a fresh read: "..partial)
    QuestRelay:RefreshRewardMarks()
    assert(second.questRelayMark.text=="")
    belt.lines[4].leftColor = nil
    assert(not complete({6788,6789}) and not complete({6789,6788}),
      "a partial requirement without its color needs a fresh read: "..partial)
  end
  RETRIEVING_ITEM_INFO = oldRetrieving
  local beforeSkill = ITEM_REQ_SKILL
  ITEM_REQ_SKILL = "%1$s requis"
  for _,blank in ipairs({"","\194\160","\226\128\137"}) do
    belt.lines[4] = {leftText="|cffff2020"..blank.."|r requis",leftColor=white}
    assert(not complete({6788,6789}), "a missing profession can precede the localized label")
  end
  ITEM_REQ_SKILL = beforeSkill
  belt.lines[4] = nil
  slot.rightColor = red
  for _,blank in ipairs({"", " ", "|cffffffff|r", "|cnWHITE_FONT_COLOR: |r", "\194\160", "\227\128\128"}) do
    slot.leftText = blank
    assert(not complete({6788,6789}) and not complete({6789,6788}),
      "a blank slot name does not cancel a red proficiency warning")
    QuestRelay:RefreshRewardMarks()
    assert(second.questRelayMark.text=="")
  end
  slot.leftText = "Chest"
  assert(not complete({6788,6789}) and not complete({6789,6788}),
    "a red armor type with a conflicting slot needs a manual choice")
  slot.leftText = "Waist"
  belt.lines[1].leftText = "Ceremonial Centaur Blanket"
  assert(not complete({6788,6789}) and not complete({6789,6788}), "do not veto an upgrade using another item's tooltip")
  belt.lines[1].leftText = "Kolkar Hunter's Belt"
  assert(complete({6788,6789})==2, "a red proficiency alongside the level must still rule out the belt")
  QuestRelay:RefreshRewardMarks()
  assert(first.questRelayMark.text=="")
  local cached = GetItemInfo
  for _,minimum in ipairs({false,0,34,40}) do
    function GetItemInfo(link)
      local fields = {cached(link)}
      if link:find("item:6788:") then fields[5] = minimum or nil end
      return unpack(fields,1,13)
    end
    assert(not complete({6788,6789}), "a stale level and a visible proficiency veto need manual review")
  end
  GetItemInfo = cached
  do
    -- Some tooltips show a profession before the slot type is ready.
    local skill = {leftText="Requires Engineering (100)",leftColor=red}
    local name = belt.lines[1]
    slot.rightColor = nil
    local blockedSlot = {leftText="Waist",leftColor=white,rightText="Leather",rightColor=red}
    for _,lines in ipairs({{skill}, {skill,slot}, {{rightText="Leather",rightColor=red}},
        {blockedSlot}, {blockedSlot,requirement}, {{leftText="Waist",leftColor=red}},
        {name,requirement,skill}, {name,slot,requirement,skill},
        {name,skill,requirement,slot}, {name,slot,requirement,skill,{leftText="Loading..."}}}) do
      belt.lines = lines
      assert(not complete({6788,6789}) and not complete({6789,6788}),
        "an incomplete tooltip must not override an explicit red requirement")
      QuestRelay:RefreshRewardMarks()
      assert(second.questRelayMark.text=="")
    end
    slot.rightColor = red
    INVTYPE_WAIST, belt.lines = nil, {name,slot,skill}
    assert(not complete({6788,6789}), "a missing slot label cannot override a red profession requirement")
    INVTYPE_WAIST = "Waist"
    belt.lines = {name,slot,requirement}
  end
  requirement.leftColor = white
  for _,lvl in ipairs({35,42,60}) do
    function UnitLevel() return lvl end
    assert(complete({6788,6789})==2 and complete({6789,6788})==1, "training remains required after leveling")
    slot.rightColor = nil
    assert(not complete({6788,6789}) and not complete({6789,6788}),
      "an unreadable proficiency color cannot turn the blocked belt into an upgrade")
    slot.rightColor = white
    assert(complete({6788,6789})==1, "training unlocks the upgrade immediately")
    for _,text in ipairs({"Classes: |cffff2020Druid|r","Requires Herbalism (100)","Requires Engineering (100)",
        "Requires |cffffffffHerbalism|r (100)", "\194\160Classes: Druid", "\227\128\128Requires Engineering (100)"}) do
      if not text:find("|cffff2020",1,true) then
        belt.lines[4] = {leftText=text}
        assert(not complete({6788,6789}) and not complete({6789,6788}), "wait for the requirement color on "..text)
        QuestRelay:RefreshRewardMarks()
        assert(second.questRelayMark.text=="")
        belt.lines[4].leftColor = white
        assert(complete({6788,6789})==1, "a satisfied requirement allows the upgrade")
      end
      belt.lines[4] = {leftText=text,leftColor=red}
      assert(complete({6788,6789})==2 and complete({6789,6788})==1, "respect "..text.." after leveling")
      QuestRelay:RefreshRewardMarks()
      assert(second.questRelayMark.text=="")
    end
    local skill, classes = ITEM_MIN_SKILL, ITEM_CLASSES_ALLOWED
    ITEM_MIN_SKILL, ITEM_CLASSES_ALLOWED = "Benötigt %s (%d)", "Klassen: %s"
    for _,text in ipairs({"Benötigt Kräuterkunde (100)","Klassen: |cnRED_FONT_COLOR:Druide|r"}) do
      belt.lines[4] = {leftText=text,leftColor=red}
      assert(complete({6788,6789})==2, "respect a localized restriction")
    end
    ITEM_MIN_SKILL, ITEM_CLASSES_ALLOWED = skill, classes
    belt.lines[4] = {leftText="Durability 0 / 30",leftColor=red}
    assert(complete({6788,6789})==1, "unrelated text is not a proficiency")
    belt.lines[4] = nil
    slot.rightColor = red
  end
  function UnitLevel() return 34 end
  requirement.leftColor = red
  C_PlayerInfo, unusable = playerVeto, {true,true}
  slot.rightColor = nil
  assert(not complete({6788,6789}), "missing armor color cannot establish proficiency")
  slot.rightText = nil
  assert(not complete({6788,6789}), "an omitted armor type cannot establish proficiency")
  belt.lines = {belt.lines[1],requirement}
  assert(not complete({6788,6789}), "a partial tooltip with just a level isn't enough")
  belt.lines = {belt.lines[1],slot,requirement}
  slot.rightText = "Leather"
  slot.rightColor = white
  for _,blank in ipairs({"  ", "|cffffffff|r", "|cnWHITE_FONT_COLOR: |r",
      "\194\160", "\226\128\175", "|cffffffff\227\128\128|r"}) do
    slot.rightText = blank
    assert(not complete({6788,6789}) and not complete({6789,6788}),
      "a formatted blank cannot establish armor proficiency")
    slot.rightText = "Leather"
  end
  local retrieving = RETRIEVING_ITEM_INFO
  RETRIEVING_ITEM_INFO = "Objet en cours de chargement"
  for _,loading in ipairs({" Loading... ", "|cffffffffLoading...|r", "\194\160Loading...", "Loading...\194\160",
      "|cnWHITE_FONT_COLOR:"..RETRIEVING_ITEM_INFO.."|r", "\227\128\128Objet en cours de\194\160chargement"}) do
    slot.rightText = loading
    assert(not complete({6788,6789}) and not complete({6789,6788}),
      "a loading message is not proof of armor proficiency")
  end
  slot.rightText, RETRIEVING_ITEM_INFO = "Leather", retrieving
  slot.leftText = "\194\160Waist\227\128\128"
  assert(complete({6788,6789})==1 and complete({6789,6788})==2, "spacing should not hide a valid slot")
  slot.leftText = "Waist"
  local fullBelt = belt.lines
  for _,partial in ipairs({{requirement,slot}, {{leftText="Binds when picked up",leftColor=white},slot,requirement},
      {{leftText="Ceremonial Centaur Blanket"},slot,requirement}, {{},slot,requirement},
      {{leftText=""},slot,requirement}, {{leftText="  "},slot,requirement},
      {{leftText="|cffffffff|r"},slot,requirement}, {{leftText="\194\160"},slot,requirement}}) do
    belt.lines = partial
    assert(not complete({6788,6789}) and not complete({6789,6788}),
      "a missing or mismatched item name cannot establish a level-only restriction")
    QuestRelay:RefreshRewardMarks()
    assert(second.questRelayMark.text=="", "the upgrade mark must wait for the item name too")
  end
  belt.lines = fullBelt
  belt.lines[1].leftText = "|cff1eff00Kolkar Hunter's Belt|r"
  assert(complete({6788,6789})==1 and complete({6789,6788})==2, "the complete tooltip restores the upgrade")
  belt.lines[1].leftText = "Kolkar Hunter's Belt"
  local levelFormat = ITEM_MIN_LEVEL
  ITEM_MIN_LEVEL, requirement.leftText = "Niveau %1$d requis","Niveau 35 requis"
  assert(complete({6788,6789})==1 and complete({6789,6788})==2, "recognize a numbered level argument")
  requirement.leftText = "\194\160Niveau\194\16035\226\128\175requis\194\160"
  assert(complete({6788,6789})==1 and complete({6789,6788})==2, "localized spaces preserve level-only upgrades")
  ITEM_MIN_LEVEL, requirement.leftText = levelFormat,"Requires Level 35"
  belt.lines[4] = {leftText="Classes: Druid",leftColor=red}
  assert(complete({6788,6789})==2, "a second restriction still rules out the belt")
  belt.lines[4] = {leftText="Classes: |cffff2020Druid|r",leftColor=white}
  assert(complete({6788,6789})==2, "an inline red class restriction also rules it out")
  belt.lines[4].leftText = "Classes: |cnRED_FONT_COLOR:Druid|r"
  assert(complete({6788,6789})==2, "a named red class restriction also rules it out")
  belt.lines[4] = nil
  local full = GetItemInfo
  for _, minimum in ipairs({0,34,40}) do
    local function stale(link)
      local fields = {full(link)}
      if link:find("item:6788:") then fields[5] = minimum end
      return unpack(fields,1,13)
    end
    C_Item = {GetItemInfo=stale}
    assert(not complete({6788,6789}), "a conflicting minimum from the legacy API needs a manual choice")
    C_Item = nil
    for _,delay in ipairs({1,2,3,10,math.huge}) do
      local reads = 0
      function GetItemInfo(link)
        reads = reads+1
        if reads <= delay then return stale(link) end
        return full(link)
      end
      assert(not complete({6788,6789}), "a level change mid-decision cannot award the wrong item")
      if delay == math.huge then
        slot.rightColor = nil
        assert(not complete({6788,6789}) and not complete({6789,6788}),
          "a partial tooltip cannot turn a stale minimum into a definite veto")
        slot.rightColor = white
        belt.lines[4] = {leftText="Loading..."}
        assert(not complete({6788,6789}), "a loading tooltip must keep the decision pending")
        belt.lines[4] = nil
        belt.lines[3] = nil
        assert(not complete({6788,6789}) and not complete({6789,6788}),
          "a readable slot by itself does not explain a refusal")
        belt.lines[3] = requirement
      end
      GetItemInfo = full
    end
  end
  requirement.leftText = "Requires Level 40"
  assert(not complete({6788,6789}), "a conflicting tooltip is not evidence of another restriction")
  requirement.leftText = "Requires Level 35"
  function GetItemInfo(link)
    local fields = {full(link)}
    if link:find("item:6788:") then fields[5] = nil end
    return unpack(fields,1,13)
  end
  assert(not complete({6788,6789}), "wait when a vetoed item's level hasn't loaded")
  GetItemInfo = full
  belt.id = 6789
  assert(not complete({6788,6789}), "a stale tooltip cannot authorize a claim")
  belt.id = 6788
  function issecretvalue(value) return value == slot.rightColor end
  assert(not complete({6788,6789}), "a hidden armor restriction keeps the choice manual")
  issecretvalue = nil
  C_TooltipInfo = nil
  assert(not complete({6788,6789}), "an unexplained refusal must not cost the player the upgrade")
  INVTYPE_WAIST, INVTYPE_CLOAK = waistLabel, backLabel
  unusable = {}
  UnitLevel, C_PlayerInfo, C_TooltipInfo, UnitClass, QuestRelay.ActiveSpec = level, playerInfo, tooltip, class, spec
  GetItemInfo, GetItemStats, GetQuestID = read, stats, quest
end
for _,id in ipairs({2042,2043}) do
  local slot = items[id][5]
  items[id][5] = ""
  assert(not complete({2042,2043}), "do not claim a reward when an equipment slot has not loaded")
  assert(select(2,QuestRelay:BestUpgrade(2,"arms")), "the comparison also waits for the slot")
  items[id][5] = slot
end
assert(complete({2042, 2043}) == 1, "usable gear beats the higher vendor price")
QuestRelay:RefreshRewardMarks()
assert(first.questRelayMark.text:find("+",1,true) and second.questRelayMark.text:find("+",1,true))
first.type = "reward"
QuestRelay:RefreshRewardMarks()
assert(first.questRelayMark.text == "", "a button reused for a fixed reward cannot keep a choice label")
first.type = "choice"
C_PlayerInfo = {CanUseItem=function(id) return id == 2043 end}
assert(complete({2042, 2043}) == 2, "the native usability check vetoes an otherwise green upgrade")
QuestRelay:RefreshRewardMarks()
assert(first.questRelayMark.text == "" and second.questRelayMark.text:find("+",1,true))
C_PlayerInfo.CanUseItem = function() return false end
assert(not complete({2042, 2043}), "do not vendor-pick when all rewards fail the character requirement check")
C_PlayerInfo.CanUseItem = function(id) return id == 2042 end
settings.autoUpgrade = false
assert(complete({2042, 2043}) == 2, "vendor mode still considers the most valuable unusable item")
C_PlayerInfo = nil
items[90001] = {200, 7, 0}
local info, count, link = GetQuestItemInfo, GetNumQuestChoices, GetQuestItemLink
function GetQuestItemInfo(kind, index)
  if index == 1 then return "Cloth", 1, 5, 1, true, offered[index] end
  return info(kind, index)
end
assert(complete({90001, 2043}) == 1, "a stack of five 200-copper rewards beats a 900-copper item")
do
  local firstRead = true
  function GetQuestItemInfo(kind, index)
    if index==1 and firstRead then
      firstRead = false
      return "Cloth",1,5,1,true,offered[index]
    end
    return info(kind,index)
  end
  assert(not complete({90001,2043}),"a changed stack invalidates the vendor comparison")
end
settings.autoUpgrade = true
GetQuestItemInfo = info
GetNumQuestChoices = nil
assert(not complete({2042, 2043}), "a missing choice API is not evidence of zero choices")
function GetNumQuestChoices() return nil end
assert(not complete({2042, 2043}), "a loading choice count must not claim reward zero")
GetNumQuestChoices = count
GetQuestItemInfo = nil
assert(not complete({2042, 2043}), "without the quest's usability and stack data the choice stays manual")
assert(QuestRelay:RefreshRewardMarks() and first.questRelayMark.text == "",
  "do not show an upgrade without quest usability data")
function GetQuestItemInfo() return nil end
assert(not complete({2042, 2043}), "do not default unreadable usability to true")
function GetQuestItemInfo(kind, index)
  if index == 1 then return "Loading", 1, 1, 2, true, 5655 end
  return info(kind, index)
end
assert(not complete({2042, 2043}), "do not take a stale hyperlink for a different item ID")
function GetQuestItemInfo(kind, index)
  if index == 2 then return "Small Brown Pouch", 1, 1, 1, true end
  return info(kind, index)
end
assert(not complete({2042,2043}), "a stale link contradicts the reward name when the ID is missing")
function GetQuestItemInfo(kind,index)
  return "Item",1,1,2,true
end
assert(complete({2042,2043})==1,"matching reward names still work on clients without item IDs")
function GetQuestItemInfo(kind, index)
  if index == 1 then return "Item", 1, 1, 3, true, offered[index] end
  return info(kind, index)
end
assert(not complete({2042, 2043}), "the reward page reports a rare item even if the cached link has lower quality")
GetQuestItemInfo = info
local secretLink = link("choice", 1)
function issecretvalue(value) return value == secretLink end
assert(not complete({2042, 2043}), "automatic rewards must wait for a restricted link")
issecretvalue = nil
function GetQuestItemInfo() error("restricted") end
local ok, result = pcall(complete, {2042, 2043})
assert(ok and not result, "a restricted reward query leaves the page alone")
GetQuestItemInfo = info
for _, secret in ipairs({"INVTYPE_WEAPON", 900}) do
  function issecretvalue(value) return value == secret end
  settings.autoUpgrade = false
  local readable, pick = pcall(complete, {2042, 2043})
  assert(readable and not pick, "a hidden slot or price must leave vendor selection manual")
end
settings.autoUpgrade, issecretvalue = true, nil
C_Item, GetItemInfo = {GetItemInfo = GetItemInfo}, nil
ok, result = pcall(complete, {2042, 2043})
assert(ok and result == 1, "modern-only clients can select an upgrade")
settings.autoUpgrade = false
ok, result = pcall(complete, {2042, 2043})
assert(ok and result == 2, "modern-only clients can choose by vendor value")
GetItemInfo, C_Item = C_Item.GetItemInfo, nil
settings.autoUpgrade = true

do
  local stats, slot = GetItemStats, items[2042][5]
  items[2042][5] = "INVTYPE_CHEST"
  local loading = true
  function GetItemStats(item)
    if item:find("item:2042:") then
      if loading then return nil end
      return {ITEM_MOD_STRENGTH_SHORT=50}
    end
    return stats(item)
  end
  assert(not complete({2042,2043}), "an unloaded armor stat table must not lose to a cached reward outside Forever")
  QuestRelay:RefreshRewardMarks()
  assert(first.questRelayMark.text == "", "item level alone cannot mark an unreadable reward as an upgrade")
  loading = false
  assert(complete({2042,2043}) == 1, "the stronger armor wins once its stats are readable")
  GetItemStats, items[2042][5] = stats, slot
end

function GetQuestMoneyToGet() return 10000 end
assert(not complete({}) and not complete({2042}) and not complete({2042,2043}),
  "a charged hand-in must retain the game's payment confirmation even with no choice")
function GetQuestMoneyToGet() error("unreadable") end
assert(not complete({}), "do not bypass payment confirmation for an unknown cost")
function GetQuestMoneyToGet() return 0 end
QuestInfoFrame = {itemChoice=2}
assert(not complete({2042,2043}), "a late completion event must not overwrite a manual selection")
assert(not complete({2042}) and not complete({}), "a missing second choice cannot authorize a different reward")
QuestInfoFrame.itemChoice = 1
assert(not complete({}), "a selected reward cannot be submitted as a zero-choice hand-in")
assert(complete({2042})==1, "a single auto-selected reward is still safe to claim")
do
  local live = GetNumQuestChoices
  function GetNumQuestChoices() return 1 end
  assert(not complete({2042,2043}), "a second loaded choice contradicts a reported single reward")
  QuestInfoFrame.itemChoice = 0
  for count=0,2 do
    function GetNumQuestChoices() return count end
    assert(not complete({2042,2043,6448}), "a stale count cannot skip a rare alternative")
  end
  local savedLink, savedInfo = GetQuestItemLink, GetQuestItemInfo
  function GetNumQuestChoices() return 1 end
  for slot=2,6 do
    local choices = {2042,2043,2043,2043,2043,2043}
    choices[slot] = 6448
    for _,source in ipairs({"link","id","name","uncached"}) do
      function GetQuestItemLink(kind,index)
        if index==1 or (source=="link" and index==slot) then return savedLink(kind,index) end
      end
      function GetQuestItemInfo(kind,index)
        if index==1 then return savedInfo(kind,index) end
        if source=="id" and index==slot then return nil,nil,nil,nil,nil,6448 end
        if source=="name" and index==slot then return "Tail Spike",134000,1,3,true end
        if source=="uncached" and index==slot then return nil,134000,1,3,true end
      end
      assert(not complete(choices), "a later "..source.." can load before the count updates")
    end
  end
  GetQuestItemLink, GetQuestItemInfo = savedLink, savedInfo
  GetNumQuestChoices = live
end
QuestInfoFrame.itemChoice = 0
do
  local cost, id, claim = GetQuestMoneyToGet, GetQuestID, GetQuestReward
  dofile("addon/QuestRelay_Guide/Handins.lua")
  do
    -- The reward panel can have no money value after the progress page.
    local originalTitle = GetTitleText
    function GetQuestID() return 4122 end
    function GetTitleText() return "Grark Lorkrub" end
    function GetQuestMoneyToGet() return nil end
    assert(complete({}) == 0, "an absent fee on a free hand-in must not require a manual click")
    function GetQuestMoneyToGet() return 100 end
    function issecretvalue(v) return v == 100 end
    assert(not complete({}), "a restricted fee must stay manual")
    issecretvalue = nil
    function GetQuestID() return 4463 end
    GetTitleText = originalTitle
    function GetQuestMoneyToGet() end
    assert(not complete({}), "an absent live fee must not erase a catalog charge")
    GetQuestMoneyToGet = cost
    function GetQuestID() return 4122 end
    function GetTitleText() return "Grark Lorkrub" end
    QuestInfoFrame.itemChoice = 1
    assert(complete({}) == 0, "a selection from the last quest cannot block a verified choice-free page")
    function GetTitleText() return "Unverified quest" end
    assert(not complete({}), "do not disregard a selection without evidence of the quest's identity")
    function GetTitleText() return "Grark Lorkrub" end
    QuestInfoFrame.itemChoice = 0
    local savedInfo = GetQuestItemInfo
    function GetQuestItemInfo() return nil,134400,0,0,false,0 end
    assert(complete({}) == 0, "empty choice slots with a question mark are not rewards")
    function GetQuestItemInfo() return nil,0,0,1,false,0 end
    assert(complete({}) == 0, "default quality on an empty slot must not block completion")
    -- Live Forever values from quest 8960. Unused indexes have quantity
    -- one and the usable flag set even when there are zero choices.
    function GetQuestItemInfo() return "",134400,1,0,true,0 end
    assert(complete({}) == 0, "Forever's empty slot must not look like a reward stack")
    function GetQuestItemInfo() return "",134400,1,0,true,6448 end
    assert(not complete({}), "a positive item ID still indicates a loading reward")
    function GetQuestItemInfo() return "Tail Spike",134400,1,0,true,0 end
    assert(not complete({}), "a named reward cannot be mistaken for the placeholder")
    function GetQuestItemInfo() return nil,134400,1,0,false,0 end
    assert(not complete({}), "a real stack behind a question mark is still a pending choice")
    local prior = #printed
    local autoAccept = settings.autoAccept
    settings.autoAccept = true
    SlashCmdList.QUESTRELAY("auto status")
    assert(settings.autoTurnIn and settings.autoReward and settings.autoAccept and not chosen,
      "inspecting a stalled reward must not toggle automation or take a reward")
    assert(#printed > prior and printed[#printed]:find("4122") and printed[#printed]:find("incomplete"),
      "the turn-in report should identify the quest and incomplete choices")
    settings.autoAccept = autoAccept
    GetQuestID, GetTitleText, GetQuestItemInfo = id, originalTitle, savedInfo
  end
  do
    local savedInfo = GetQuestItemInfo
    function GetQuestID() return 990289 end
    function GetQuestItemInfo(kind, index)
      if not offered[index] then return "",134400,1,0,true,0 end
      return savedInfo(kind,index)
    end
    assert(complete({2042}) == 1, "unused slots after a single choice must not block it")
    local prefer = settings.autoUpgrade
    settings.autoUpgrade = false
    assert(complete({2042,2043}) == 2, "unused slots after multiple choices must not block vendor selection")
    settings.autoUpgrade, GetQuestItemInfo, GetQuestID = prefer, savedInfo, id
  end
  do
    -- Harvesting Windstones offers a four-copper consumable next to
    -- three unsellable profession books. Field Duty pays 12c for any
    -- assignment, but the selected assignment changes the next task.
    for _,book in ipairs({247840,247841,247846}) do items[book] = {0,0,8,1} end
    items[255663] = {4,0,8,1}
    for _,orders in ipairs({20808,20809,21132,21266}) do items[orders] = {12,15,0,1} end
    for _,q in ipairs({93552,8507,8731,234,458,752,6395,91743}) do
      function GetQuestID() return q end
      local choices, reversed = QuestRelayRewardChoices[q], {}
      for i,item in ipairs(choices) do reversed[#choices+1-i] = item end
      local count = #printed
      for _,prefer in ipairs({false,true}) do
        settings.autoUpgrade = prefer
        assert(not complete(choices) and not complete(reversed),"leave the personal choice to the player: "..q)
      end
      local reason = (q==8507 or q==8731) and "assignment" or "profession"
      assert(#printed == count+1 and printed[#printed]:find(reason), "explain the personal choice once: "..q)
    end
  end
  function GetQuestID() return 96989 end
  do
    local saved, originalInfo, savedUpgrade = GetQuestID, GetQuestItemInfo, upgrade
    items[13444],items[13446] = {1500,0,1,1},{1000,0,1,1}
    upgrade = nil
    for _,q in ipairs({8278,9419,9422}) do
      function GetQuestID() return q end
      local expected = q==8278 and 13446 or 13444
      for _,order in ipairs({{13444,13446},{13446,13444}}) do
        for _,prefer in ipairs({false,true}) do
          settings.autoUpgrade = prefer
          local mana, healing = q==8278 and 1 or 2, 2
          function GetQuestItemInfo(_,index)
            local item = offered[index]
            if item then return "Potion",1,item==13444 and mana or healing,1,true,item end
          end
          assert(order[complete(order)]==expected,"compare the actual potion stacks in either order")
          mana = q==8278 and 2 or 1
          assert(not complete(order),"contradictory stack values make the vendor choice uncertain")
          if q~=8278 then
            mana = 3
            assert(order[complete(order)]==expected,"a changed count can still agree on the best reward")
          end
          mana, healing = 2, 3
          assert(order[complete(order)]==expected,"break a live tie with the best recorded stack in either order")
        end
      end
    end
    GetQuestID, GetQuestItemInfo, upgrade = saved, originalInfo, savedUpgrade
    settings.autoUpgrade = true
  end
  do
    local known = GetQuestID
    function GetQuestID() return 999999 end
    for _,prefer in ipairs({false,true}) do
      settings.autoUpgrade = prefer
      assert(not complete({2042,2042}),"identical live buttons cannot confirm an unlisted offer")
      assert(not complete({2042,2043,2042}),"a later repeated button can hide a third option")
      function GetQuestItemLink(kind, index)
        local value = link(kind,index)
        if index==2 and value then return "|cff1eff00"..value.."|r" end
        return value
      end
      assert(not complete({2042,2042}),"link colors do not identify different items")
      GetQuestItemLink = link
      assert(complete({2042,2043})==(prefer and 1 or 2),"distinct live choices still work")
    end
    GetQuestID = known
  end
  settings.autoReward = false
  assert(not complete({8588}),"one loaded riding raptor is not the only reward")
  assert(not complete({}),"missing mount choices cannot become a zero-choice turn-in")
  settings.autoReward = true
  function GetQuestID() return 89 end
  items[1303],items[1304],items[1310] = {418,4,3,2,"INVTYPE_HAND"}, {279,4,1,2,"INVTYPE_HAND"},
    {715,4,2,2,"INVTYPE_LEGS"}
  settings.autoUpgrade = false
  assert(not complete({1303,1304}),"wait for the third Everstill Bridge choice before comparing prices")
  assert(complete({1303,1304,1310})==3,"Smith's Trousers are worth more than either pair of gloves")
  do
    local count, info, current, money = GetNumQuestChoices, GetQuestItemInfo, GetQuestID, GetQuestMoneyToGet
    for _,q in ipairs({89,999999}) do
      function GetQuestID() return q end
      for _,late in ipairs({"link","item","selection","cost"}) do
        for _,prefer in ipairs({false,true}) do
          chosen, offered, settings.autoUpgrade = nil, {1303,1304,1310}, prefer
          local reads = 0
          function GetNumQuestChoices()
            reads = reads + 1
            if reads >= 2 and late=="selection" then QuestInfoFrame.itemChoice = 2 end
            return 3
          end
          function GetQuestMoneyToGet() return reads>=2 and late=="cost" and 100 or 0 end
          function GetQuestItemLink(kind,index)
            if reads>=2 and late=="link" and index==4 then return "|Hitem:6448:0|h[Tail Spike]|h" end
            return link(kind,index)
          end
          function GetQuestItemInfo(kind,index)
            if reads>=2 and late=="item" and index==4 then return "Tail Spike",134000,1,3,true,6448 end
            return info(kind,index)
          end
          QuestRelay:AutoQuestComplete(nil,{quest=q,offer="1303,1304,1310"})
          assert(not chosen,"a late "..late.." must stop a claim before submission")
          QuestInfoFrame.itemChoice = 0
        end
      end
    end
    GetNumQuestChoices,GetQuestItemInfo,GetQuestID,GetQuestMoneyToGet = count,info,current,money
    GetQuestItemLink,settings.autoUpgrade = link,false
  end
  for _,during in ipairs({{1310,1304,1303},{1303,1304,1304}}) do
    local reads, initial = 0, {1303,1304,1310}
    chosen, offered = nil, initial
    function GetQuestItemLink(kind,index)
      if index==1 then
        reads = reads+1
        offered = reads==2 and during or initial
      end
      return link(kind,index)
    end
    QuestRelay:AutoQuestComplete(nil,{quest=89,offer="1303,1304,1310"})
    assert(not chosen,"the submitted buttons must match the ones that were ranked")
    GetQuestItemLink = link
  end
  settings.autoUpgrade = true
  -- A new quest's first button can appear before its title or ID.
  -- All three end at High Executor Darthalia.
  settings.autoReward = false
  for _,previous in ipairs({549,566}) do
    function GetQuestID() return previous end
    for _,reward in ipairs({3742,3743,5250}) do
      assert(not complete({reward}), "a partial Dangerous! offer cannot use the old ID "..previous)
    end
  end
  assert(complete({})==0,"Baron Vardus has no selectable reward")
  settings.autoReward = true
  function GetQuestID() return 4463 end
  GetQuestMoneyToGet = nil
  assert(not complete({}), "the recorded 30 gold hand-in must stay manual without a cost API")
  GetQuestMoneyToGet = cost
  assert(not complete({}), "a transient zero cannot waive a known quest cost")
  for _,paid in ipairs({2945,3644,3645,3646,3647,5514,5538,7637,95296}) do
    function GetQuestID() return paid end
    assert(not complete({}), "a quest fee needs confirmation even without item objectives: "..paid)
    assert(not QuestRelay:CanHandInOffRoute(paid), "a fee is not evidence of an off-route hand-in")
  end
  local titleAPI,log = GetTitleText,C_QuestLog
  local title = "Your First Riding Raptor"
  function GetTitleText() return title end
  function GetQuestID() return 97200 end
  C_QuestLog = nil
  assert(not complete({8588}), "Learning to Ride cannot claim a single loaded raptor from the next quest")
  assert(not complete({}), "a late choice count cannot use the previous free ID either")
  title = "Learning to Ride"
  assert(complete({})==0, "the actual no-choice hand-in still works")
  title = "WANTED: Baron Vardus"
  function GetQuestID() return 527 end
  assert(not complete({}), "a no-choice title must not be submitted under another no-choice quest ID")
  function GetQuestID() return 566 end
  assert(complete({})==0, "a no-choice hand-in works under its own ID")
  -- Use equal vendor prices to isolate the identity of the offer.
  settings.autoUpgrade = false
  title = "Stalk With The Earthmother"
  function GetQuestID() return 76160 end
  assert(complete({206177})==1, "the second quest has a single choice")
  assert(not complete({277988}), "the first button of the next quest has the same title and giver")
  assert(not complete({278002}), "either choice of the next quest may load first")
  function GetQuestItemLink(kind, index)
    if index==1 then return "|Hitem:206177:0|h[Item]|h" end
    return link(kind, index)
  end
  assert(not complete({277988}), "a stale link cannot override the ID of the newly loaded reward")
  GetQuestItemLink = link
  function GetQuestID() return 76240 end
  items[277988],items[278002] = items[2042],items[2042]
  assert(complete({277988,278002})==1 and complete({278002,277988})==1, "accept either order after the ID updates")
  assert(not complete({277988,277988}), "a repeated button cannot fill a missing choice")
  title = "The Balance of Nature"
  function GetQuestID() return 456 end
  items[5394],items[11187],items[5405],items[6058] = items[2043],items[2043],items[2043],items[2043]
  assert(complete({5394,11187})==1 and not complete({5405,6058}), "even two fully loaded lists can share a count")
  function GetQuestID() return 457 end
  assert(complete({6058,5405})==1 and not complete({5394,11187}), "the new ID needs its own items")
  title = "Bonescythe Legplates"
  function GetQuestID() return 9077 end
  assert(not complete({}),"a paid title cannot use the previous free ID, even on a first read")
  title = "Heirloom Weapon"
  assert(not complete({2042,2043}), "a class quest title cannot use another quest's ID")
  title = "The Sparklematic 5200!"
  function GetQuestID() return 2952 end
  assert(complete({})==0,"a free variant sharing a paid title is still eligible")
  title = "Vile Familiars"
  function GetQuestID() return 1485 end
  assert(complete({})==0,"Ruzan's spell reward has no choices")
  assert(not complete({4925}),"the first Warlock choice cannot use Ruzan's stale ID")
  local guid = UnitGUID
  function UnitGUID() return "Creature-0-0-0-0-3145-000000001" end
  assert(not complete({}),"Zureetha cannot finish Ruzan's quest while the choices are loading")
  function GetQuestID() return 792 end
  for _,item in ipairs({4923,4924,4925,5778}) do items[item] = items[2042] end
  assert(not complete({4925,5778}),"the two class rewards cannot match the four-choice quest")
  assert(complete({4923,4924,4925,5778})==1,"an ordinary quest sharing a class title is still eligible")
  settings.autoUpgrade = true
  UnitGUID = guid
  title = "Call of Fire"
  function GetQuestID() return 94449 end
  assert(not complete({5176}),"a class choice cannot use another quest's ID at the same NPC")
  local contact = "GameObject-0-0-0-0-61934-000000001"
  function UnitGUID() return contact end
  assert(not complete({}),"the brazier cannot complete Bruegs' quest")
  function GetQuestID() return 94467 end
  assert(complete({})==0,"the actual brazier visit still completes")
  contact = "Creature-0-0-0-0-257597-000000001"
  assert(not complete({}),"Bruegs cannot complete the previous brazier quest")
  UnitGUID = guid
  title = "Andere Aufgabe"
  C_QuestLog = { GetTitleForQuestID=function() return "Vorherige Aufgabe" end }
  assert(not complete({}),"respect a localized title mismatch")
  GetTitleText,C_QuestLog = titleAPI,log
  GetQuestID = id
  GetQuestReward = nil
  local readable, pick = pcall(complete, {})
  assert(readable and not pick, "an unavailable reward action must leave the window open")
  function GetQuestReward() error("reward unavailable") end
  readable, pick = pcall(complete, {2042,2043})
  assert(readable and not pick, "a rejected reward action must not interrupt the event handler")
  GetQuestReward = claim
end
do
  -- The timing tests intentionally vary the number and type of rewards.
  -- Use IDs outside the catalog for these synthetic consecutive quests.
  local firstQuest, secondQuest, thirdQuest = 990203, 990204, 990205
  local timers, quest, loading = {}, firstQuest, true
  function GetQuestID() return quest end
  function GetQuestItemLink(kind, index)
    if not loading or index ~= 1 then return link(kind, index) end
  end
  QuestRelay.Frame = {}
  C_Timer = {After=function(_, callback) timers[#timers+1] = callback end}
  local function tick()
    local batch = timers
    timers = {}
    for _, callback in ipairs(batch) do callback() end
  end
  local function fire(event, ...) events[event]:RunScript("OnEvent",event,...) end
  chosen = nil
  fire("QUEST_COMPLETE")
  tick()
  assert(not chosen and first.questRelayMark.text == "", "clear a stale upgrade while the first reward loads")
  loading = false
  tick()
  assert(not chosen and first.questRelayMark.text:find("+",1,true),
    "refresh late links on the same page without automatically taking a reward")
  fire("QUEST_COMPLETE")
  assert(not chosen, "a repeated event cannot take the choice left open while items were loading")
  fire("QUEST_FINISHED")
  local shifted = true
  function IsShiftKeyDown() return shifted end
  fire("QUEST_COMPLETE")
  shifted = false
  fire("QUEST_COMPLETE")
  assert(not chosen, "a refresh after releasing Shift must leave the same page manual")
  fire("QUEST_FINISHED")
  fire("QUEST_COMPLETE")
  assert(chosen == 1, "the next visit can still claim the same quest")
  chosen = nil
  fire("QUEST_COMPLETE")
  assert(not chosen, "a repeated reward event must not submit a second request")
  quest = secondQuest
  tick()
  assert(not chosen, "a timer must not submit the next quest after a claim")
  fire("QUEST_COMPLETE")
  assert(chosen == 1, "a new reward page after a submitted claim is eligible for automation")
  chosen, quest = nil, firstQuest
  fire("QUEST_FINISHED")
  QuestInfoFrame.itemChoice = 2
  fire("QUEST_COMPLETE")
  QuestInfoFrame.itemChoice = 0
  fire("QUEST_COMPLETE")
  assert(not chosen, "a redraw that resets the reward buttons cannot replace a manual choice")
  fire("QUEST_FINISHED")
  for _,snapshot in ipairs({{0,2},{1,2},{1,1}}) do
    local count, selected = unpack(snapshot)
    local original = GetNumQuestChoices
    QuestInfoFrame.itemChoice = selected
    function GetNumQuestChoices() return count end
    fire("QUEST_COMPLETE")
    QuestInfoFrame.itemChoice, GetNumQuestChoices = 0, original
    fire("QUEST_COMPLETE")
    assert(not chosen, "a stale count on the initial draw must keep a manual selection")
    fire("QUEST_FINISHED")
  end
  Spoken = {GetSource=function() return true end, IsPartOn=function() return true end}
  -- A reused button can still be a fixed reward when the page opens.
  function GetRewardText() return "" end
  second.type = "reward"
  fire("QUEST_COMPLETE")
  second.type, QuestInfoFrame.itemChoice = "choice", 2
  if choiceClick then choiceClick(second, "LeftButton") end
  QuestInfoFrame.itemChoice = 0
  function GetRewardText() return "Well done." end
  fire("QUEST_COMPLETE")
  tick()
  assert(not chosen, "a reused reward button must observe clicks before the first timer")
  fire("QUEST_FINISHED")
  do
    local original, spoken = quest, Spoken
    for _, narration in ipairs({true,false}) do
      Spoken = narration and spoken or nil
      for _, action in ipairs({"shift","click","selection","modifier","none"}) do
        quest = original
        fire("QUEST_COMPLETE")
        tick()
        assert(chosen==1)
        chosen, shifted = nil, action=="shift"
        fire("QUEST_COMPLETE") -- old ID, no close between quests
        shifted = false
        if action=="click" then
          choiceClick(second,"LeftButton")
        elseif action=="modifier" then
          shifted=true
          fire("MODIFIER_STATE_CHANGED")
          shifted=false
        end
        quest = original + 1
        if action=="selection" then
          fire("QUEST_ITEM_UPDATE")
          QuestInfoFrame.itemChoice = 2
          fire("QUEST_ITEM_UPDATE")
          QuestInfoFrame.itemChoice = 0
        end
        fire("QUEST_COMPLETE")
        tick()
        assert(chosen==(action=="none" and 1 or nil),"preserve "..action.." between consecutive quests")
        chosen = nil
        fire("QUEST_FINISHED")
      end
    end
    Spoken, quest = spoken, original
    local accept, turn = QuestRelay.OnQuestAccepted, QuestRelay.OnQuestTurnedIn
    function QuestRelay:OnQuestAccepted() end
    function QuestRelay:OnQuestTurnedIn() end
    -- A progress event can still report the preceding quest. Never let it
    -- waive a class restriction or mistake a new offer for a repeat.
    do
      local repeats, choices = QuestRelay.RepeatableQuests, offered
      QuestRelay.RepeatableQuests = {[579]=true,[7796]=true}
      for _, narration in ipairs({true,false}) do
        Spoken = narration and spoken or nil
        local title, readTitle = "", GetTitleText
        function GetTitleText() return title end
        -- Only a new visit may accept the same rewards in a different order.
        for _,q in ipairs({456,89}) do
          quest,chosen,shifted,settings.autoUpgrade = q,nil,true,false
          title = q==456 and "The Balance of Nature" or "The Everstill Bridge"
          offered = q==456 and {5394,11187} or {1303,1304,1310}
          fire("QUEST_COMPLETE")
          tick()
          shifted = false
          offered = q==456 and {11187,5394} or {1310,1303,1304}
          fire("QUEST_COMPLETE")
          tick()
          assert(not chosen, "a redraw must keep the player's override")
          fire("QUEST_FINISHED")
          fire("QUEST_COMPLETE")
          tick()
          assert(chosen==1, "reopening a reordered offer should restore automation on "..q)
          fire("QUEST_FINISHED")
          -- A second close must not turn a submission into a dismissal.
          chosen, shifted, loading = nil, q==89, q==456
          fire("QUEST_COMPLETE")
          tick()
          assert(not chosen)
          if q==456 then fire("QUEST_TURNED_IN",q) end
          fire("QUEST_FINISHED")
          shifted, loading = false,false
          fire("QUEST_COMPLETE")
          tick()
          assert(not chosen, "a later manual or incomplete visit must not forget a submission on "..q)
          fire("QUEST_FINISHED")
          settings.autoUpgrade = true
        end
        -- Conservator Ilthalaine offers two quests with the same title.
        -- An identical redraw of the first hand-in is not a preview of
        -- the second quest, even if the window never closes in between.
        for _,manual in ipairs({false,true}) do
          for _,early in ipairs({false,true}) do
            quest,chosen,offered,title = 456,nil,{5394,11187},"The Balance of Nature"
            shifted,settings.autoUpgrade = manual,false
            fire("QUEST_ACCEPTED",456)
            fire("QUEST_COMPLETE")
            tick()
            if manual then
              assert(not chosen)
              choiceClick(second,"LeftButton")
              GetQuestReward(2)
            end
            assert(chosen==(manual and 2 or 1))
            chosen,shifted = nil,false
            if early then fire("QUEST_TURNED_IN",456) end
            fire("QUEST_COMPLETE")
            tick()
            assert(not chosen,"never resubmit an identical page")
            if not early then fire("QUEST_TURNED_IN",456) end
            quest,offered = 457,{5405,6058}
            fire("QUEST_COMPLETE")
            tick()
            assert(chosen==1,"a duplicate event must not reserve the previous quest's item for the next quest")
            fire("QUEST_FINISHED")
            settings.autoUpgrade = true
          end
        end
        -- The second set of buttons can arrive before the second ID.
        for _,close in ipairs({"none","before hook","after hook","partial","empty","one remains","second remains",
            "link loading","other item loading","redraw loading","redraw empty","stale link","stale first button",
            "fresh ID only","fresh at submit"}) do
          quest,chosen,offered,title = 456,nil,{5394,11187},"The Balance of Nature"
          settings.autoUpgrade = false
          fire("QUEST_COMPLETE")
          tick()
          assert(chosen==1)
          fire("QUEST_FINISHED")
          fire("QUEST_TURNED_IN",456)
          chosen,offered = nil,{5405,6058}
          if close=="stale first button" then offered[1] = 5394 end
          if close=="fresh ID only" or close=="fresh at submit" then offered = {5394,11187} end
          local info = GetQuestItemInfo
          if close=="fresh ID only" then
            function GetQuestItemInfo(kind,index)
              if index==2 then return "Item",1,1,2,true,6058 end
              return info(kind,index)
            end
          elseif close=="other item loading" then
            function GetQuestItemInfo(kind,index)
              if index ~= 1 then return info(kind,index) end
            end
          end
          loading = close=="before hook" or close=="link loading" or close=="other item loading"
          fire("QUEST_COMPLETE")
          tick()
          assert(not chosen)
          if close=="before hook" then loading = false end
          choiceClick(second,"LeftButton")
          if close=="stale first button" then offered[1] = 5405 end
          if close=="fresh at submit" then offered = {5405,6058} end
          if close=="redraw loading" or close=="redraw empty" then
            loading = close=="redraw loading"
            if not loading then offered = {} end
            fire("QUEST_COMPLETE")
            tick()
          end
          local readLink = GetQuestItemLink
          if close=="stale link" then
            function GetQuestItemLink(kind,index)
              if index == 1 then return "|Hitem:5394:0|h[Item]|h" end
              return readLink(kind,index)
            end
            fire("QUEST_FINISHED")
          elseif close=="before hook" or close=="one remains" or close=="second remains" or loading
              or close=="redraw empty" or close=="fresh ID only" then
            fire("QUEST_FINISHED")
            offered = close=="one remains" and {5405} or close=="second remains" and {6058} or {}
          end
          GetQuestReward(2)
          GetQuestItemLink, GetQuestItemInfo, loading = readLink, info, false
          if close=="after hook" then fire("QUEST_FINISHED") end
          if close=="empty" or close=="partial" then
            -- The ID can correct as the submitted buttons disappear.
            quest,chosen,offered = 457,nil,close=="empty" and {} or {5405}
            fire(narration and "QUEST_ITEM_UPDATE" or "QUEST_COMPLETE")
            tick()
            assert(not chosen)
            fire("QUEST_FINISHED")
          end
          quest,chosen,offered = 457,nil,{5405,6058}
          fire("QUEST_COMPLETE")
          tick()
          assert(not chosen,"do not resubmit a manual choice when its ID catches up: "..close)
          fire("QUEST_FINISHED")
          settings.autoUpgrade = true
        end
        -- Zjolnir can display the new mount title before updating the ID or count.
        for _,partial in ipairs({{}, {8588}}) do
          quest,offered,shifted,chosen,title = 97200,partial,false,nil,"Your First Riding Raptor"
          fire("QUEST_COMPLETE")
          tick()
          assert(not chosen, "wait for the correct ID before claiming any mount")
          fire("QUEST_FINISHED")
        end
        quest, offered, shifted, chosen = 9077, {}, true, nil
        title = ""
        fire("QUEST_COMPLETE")
        tick()
        if not narration then
          title = "Bonescythe Breastplate"
          fire("QUEST_ITEM_UPDATE")
        end
        fire("QUEST_FINISHED")
        title,shifted = "Bonescythe Legplates",false
        fire("QUEST_PROGRESS")
        tick()
        fire("QUEST_COMPLETE")
        tick()
        assert(not chosen,"a new quest title can signal a paid hand-in before its ID loads")
        quest = 9078
        fire("QUEST_COMPLETE")
        tick()
        assert(not chosen,"a 100 gold payment is manual")
        fire("QUEST_FINISHED")
        if narration then
          local ready = GetRewardText
          for _,source in ipairs({"refresh","timer","steady"}) do
            quest, offered, shifted, chosen = 9077, {}, false, nil
            title = "Bonescythe Breastplate"
            fire("QUEST_ACCEPTED",quest)
            local prose = ""
            function GetRewardText() return prose end
            fire("QUEST_COMPLETE")
            tick()
            if source~="steady" then
              title = "Bonescythe Legplates"
              if source=="refresh" then fire("QUEST_ITEM_UPDATE") else tick() end
            end
            title,prose = "Bonescythe Breastplate","Success!"
            for _=1,8 do tick() end
            assert(chosen==(source=="steady" and 0 or nil),
              "a conflicting paid title must cancel the pending hand-in: "..source)
            fire("QUEST_FINISHED")
          end
          chosen,GetRewardText = nil,ready
          for _,initial in ipairs({"", "Bonescythe Breastplate"}) do
            for _,redraw in ipairs({false,true}) do
              quest, shifted, title = 9077,true,"Bonescythe Breastplate"
              fire("QUEST_COMPLETE")
              tick()
              fire("QUEST_FINISHED")
              title,shifted = initial,false
              fire("QUEST_PROGRESS")
              function GetRewardText() return "" end
              fire("QUEST_COMPLETE")
              tick()
              title,GetRewardText = "Bonescythe Legplates",ready
              if redraw then fire("QUEST_COMPLETE") end
              for _=1,8 do tick() end
              assert(not chosen,"a late quest title must cancel a pending reward on the stale ID")
              fire("QUEST_FINISHED")
            end
          end
        end
        if narration then
          -- Shift only applies to this visit. A late title must still
          -- match the dismissed quest before Spoken can finish it.
          quest,offered,chosen = 89,{1303,1304,1310},nil
          title,shifted,settings.autoUpgrade = "The Everstill Bridge",true,false
          fire("QUEST_COMPLETE")
          tick()
          fire("QUEST_FINISHED")
          assert(not chosen)
          shifted,title = false,""
          fire("QUEST_COMPLETE")
          tick()
          assert(not chosen,"do not submit without the live title")
          title = "The Everstill Bridge"
          for _=1,8 do tick() end
          assert(chosen==3,"a late matching title allows the fresh visit after Shift")
          fire("QUEST_FINISHED")
          settings.autoUpgrade = true
        end
        -- High Executor Darthalia offers a single reward on 549 and
        -- multiple choices on 567. Their IDs can resolve on a refresh.
        settings.autoUpgrade = false
        for _,case in ipairs({
          {566,"WANTED: Baron Vardus",{}},
          {566,"Gesucht: Baron Vardus",{}},
          {549,"WANTED: Syndicate Personnel",{276720}},
        }) do
          for _,close in ipairs({"none","early","late","late title","late redraw","no first title"}) do
            local delayed = close=="late title" or close=="late redraw"
            quest,offered,title,chosen,shifted = 527,{},"Battle of Hillsbrad",nil,true
            if close=="no first title" then title = "" end
            fire("QUEST_ACCEPTED",quest)
            fire("QUEST_COMPLETE")
            tick()
            fire("QUEST_FINISHED")
            title,offered = delayed and "" or case[2],delayed and {} or case[3]
            fire("QUEST_COMPLETE")
            tick()
            if delayed then
              title,offered = case[2],case[3]
              fire("QUEST_ITEM_UPDATE")
              if close=="late redraw" then
                title,offered = "",{}
                fire("QUEST_COMPLETE")
                tick()
              end
              quest,title,offered = 0,"",{}
            end
            assert(not chosen)
            shifted = false
            if close=="early" or delayed then fire("QUEST_FINISHED") end
            GetQuestReward(#case[3])
            if close=="late" or close=="no first title" then fire("QUEST_FINISHED") end
            quest,chosen,title,offered = case[1],nil,case[2],case[3]
            fire("QUEST_COMPLETE")
            tick()
            assert(not chosen,"a manual hand-in must not repeat after its ID loads: "..quest.." "..close)
            fire("QUEST_FINISHED")
          end
        end
        for _,pair in ipairs({{549,527,"WANTED: Syndicate Personnel","Battle of Hillsbrad"},
            {566,527,"WANTED: Baron Vardus","Battle of Hillsbrad"},
            {12,13,"The People's Militia","The People's Militia"}}) do
          for _,close in ipairs({"none","early","late"}) do
            quest, title, chosen = pair[1],pair[3],nil
            offered = quest==549 and {276720} or {}
            fire("QUEST_ACCEPTED",quest)
            fire("QUEST_COMPLETE")
            tick()
            assert(chosen==#offered)
            fire("QUEST_FINISHED")
            fire("QUEST_TURNED_IN",quest)
            offered, title, chosen, shifted = {},pair[4],nil,true
            fire("QUEST_COMPLETE")
            tick()
            assert(not chosen)
            shifted = false
            if close=="early" then fire("QUEST_FINISHED") end
            GetQuestReward(0)
            if close=="late" then fire("QUEST_FINISHED") end
            quest, chosen = pair[2],nil
            fire("QUEST_COMPLETE")
            tick()
            assert(not chosen,"a manual hand-in with no choices must not repeat after ID correction: "..quest)
            fire("QUEST_FINISHED")
          end
        end
        items[3742],items[3743],items[5250] = {300,2,2,2,"INVTYPE_RANGED"},
          {200,4,6,2,"INVTYPE_SHIELD"},{100,2,19,2,"INVTYPE_RANGEDRIGHT"}
        for _,event in ipairs({"QUEST_ITEM_UPDATE","PLAYER_EQUIPMENT_CHANGED"}) do
          quest, offered, title, chosen = 549, {276720}, "WANTED: Syndicate Personnel", nil
          fire("QUEST_COMPLETE")
          tick()
          assert(chosen==1)
          fire("QUEST_FINISHED")
          offered, title, chosen = {3742,3743,5250}, "Dangerous!", nil
          fire("QUEST_COMPLETE")
          tick()
          assert(not chosen,"the old ID must not submit a different reward")
          quest = 567
          fire(event,"player")
          assert(not chosen, "a refresh must only update marks")
          fire("QUEST_COMPLETE")
          tick()
          assert(chosen==1,"after the ID resolves the new choice belongs to the new quest")
          fire("QUEST_FINISHED")
        end
        settings.autoUpgrade = true
        GetTitleText = readTitle
        -- A partial offer keeps this visit manual, but its incomplete
        -- list must not become the expected offer on the next visit.
        quest, offered, shifted, chosen = narration and 0 or 89, {1303,1304}, false, nil
        settings.autoUpgrade = false
        fire("QUEST_COMPLETE")
        tick()
        quest, offered = 89, {1303,1304,1310}
        fire("QUEST_ITEM_UPDATE")
        fire("QUEST_COMPLETE")
        tick()
        assert(not chosen, "loading the trousers on a redraw must leave the choice manual")
        fire("QUEST_FINISHED")
        fire("QUEST_COMPLETE")
        tick()
        assert(chosen==3, "reopening the fully loaded offer restores automatic selection")
        fire("QUEST_FINISHED")
        settings.autoUpgrade = true
        for _,progress in ipairs({false,true}) do
          quest, offered, shifted, chosen = 354, {}, true, nil
          fire("QUEST_COMPLETE")
          tick()
          fire("QUEST_FINISHED")
          offered, shifted = choices, false
          if progress then fire("QUEST_PROGRESS") tick() end
          fire("QUEST_COMPLETE")
          tick()
          assert(not chosen,"a dismissed page cannot authorize a different offer under its old ID")
          quest = 1822
          fire("QUEST_COMPLETE")
          tick()
          assert(not chosen,"leave the class reward manual after a dismissed visit")
          fire("QUEST_FINISHED")
        end
        -- Give the two books mock sale prices to isolate repeat handling.
        items[2154],items[3899] = {2,15,0},{1,15,0}
        for _, previous in ipairs({firstQuest,7796,579}) do
          quest, offered, chosen = previous, previous==579 and {2154,3899} or {}, nil
          fire("QUEST_COMPLETE")
          tick()
          assert(chosen==(previous==579 and 1 or 0))
          fire("QUEST_FINISHED")
          fire("QUEST_TURNED_IN",previous)
          chosen, offered = nil, previous==579 and {3899,2154} or choices
          fire("QUEST_PROGRESS")
          tick()
          fire("QUEST_COMPLETE")
          tick()
          assert(not chosen,"a stale progress ID must not release the next reward: "..previous)
          quest = 1503
          fire("QUEST_COMPLETE")
          tick()
          assert(not chosen,"leave the corrected class reward manual")
          fire("QUEST_FINISHED")
        end
        quest, offered = 579, {2154,3899}
        for visit=1,2 do
          chosen = nil
          fire("QUEST_PROGRESS")
          tick()
          fire("QUEST_COMPLETE")
          tick()
          assert(chosen==1,"a repeatable exchange with the same offers should still work")
          fire("QUEST_FINISHED")
        end
      end
      QuestRelay.RepeatableQuests, offered, Spoken, quest, chosen = repeats, choices, spoken, original, nil
    end
    -- The first quest can close before the server confirms it. The next
    -- window can still be showing that first ID when confirmation arrives.
    for _, narration in ipairs({true,false}) do
      Spoken = narration and spoken or nil
      local choices = offered
      -- A click can submit the corrected quest before a redraw has
      -- delivered the new ID to Quest Relay.
      for _,close in ipairs({"after hook","before hook","before hook with ID cleared"}) do
        quest, shifted = original, true
        fire("QUEST_COMPLETE")
        shifted = false
        choiceClick(second,"LeftButton")
        quest = original + 1
        if close ~= "after hook" then fire("QUEST_FINISHED") end
        if close == "before hook with ID cleared" then quest = 0 end
        GetQuestReward(2)
        quest, chosen = original + 1, nil
        fire("QUEST_COMPLETE")
        tick()
        assert(not chosen, "do not resubmit a manual turn-in after an ID correction and close "..close)
        fire("QUEST_FINISHED")
      end
      for _,action in ipairs({"shift","click","selection","class","ordinary"}) do
        quest, offered = original, {}
        fire("QUEST_COMPLETE")
        tick()
        assert(chosen==0)
        fire("QUEST_FINISHED")
        chosen, offered, shifted = nil, choices, action=="shift"
        if action=="selection" or (action=="click" and not narration) then QuestInfoFrame.itemChoice = 2 end
        fire("QUEST_COMPLETE")
        if action=="click" then choiceClick(second,"LeftButton") end
        shifted, QuestInfoFrame.itemChoice = false, 0
        tick()
        assert(not chosen, "never use a closed quest's ID to claim the next quest's reward")
        fire("QUEST_TURNED_IN", original)
        quest = action=="class" and 1503 or original+1
        fire("QUEST_COMPLETE")
        tick()
        assert(chosen==(action=="ordinary" and 1 or nil), "confirmation for a closed quest must preserve "..action.." on the next quest")
        chosen = nil
        fire("QUEST_FINISHED")
      end
      for _,order in ipairs({"before close","after close"}) do
        quest, offered = original, {}
        fire("QUEST_COMPLETE")
        tick()
        assert(chosen==0)
        if order=="before close" then fire("QUEST_TURNED_IN",original) end
        fire("QUEST_FINISHED")
        if order=="after close" then fire("QUEST_TURNED_IN",original) end
        chosen, offered = nil, choices
        fire("QUEST_COMPLETE")
        tick()
        quest = 1503
        fire("QUEST_COMPLETE")
        tick()
        assert(not chosen, "a class quest must stay manual with confirmation "..order)
        fire("QUEST_FINISHED")
      end
      for _,previous in ipairs({{},choices}) do
        shifted, quest, offered = true, original, previous
        fire("QUEST_COMPLETE")
        tick()
        assert(not chosen)
        shifted = false
        if #previous>0 then choiceClick(second,"LeftButton") end
        GetQuestReward(#previous)
        fire("QUEST_FINISHED")
        chosen, offered = nil, choices
        fire("QUEST_COMPLETE") -- the old ID can persist after a manual submission too
        tick()
        fire("QUEST_TURNED_IN",original)
        quest = 1503
        fire("QUEST_COMPLETE")
        tick()
        assert(not chosen, "a manual submission must not authorize a claim on the next class quest")
        fire("QUEST_FINISHED")
      end
    end
    Spoken, quest = spoken, original
    -- A confirmed manual hand-in can be followed immediately by a new
    -- quest from the same giver without a QUEST_FINISHED event.
    for _, narration in ipairs({true,false}) do
      Spoken = narration and spoken or nil
      local choices = offered
      for _, nextOffers in ipairs({{},choices}) do
        quest, offered = original, {6448,2043}
        fire("QUEST_COMPLETE")
        tick()
        assert(not chosen)
        if #nextOffers>0 then fire("QUEST_COMPLETE") end
        choiceClick(first,"LeftButton")
        if #nextOffers>0 then
          GetQuestReward(1)
          chosen = nil
        end
        fire("QUEST_TURNED_IN",original)
        quest, offered = #nextOffers==0 and thirdQuest or secondQuest, nextOffers
        fire("QUEST_COMPLETE")
        tick()
        assert(chosen==(#nextOffers==0 and 0 or 1),"a completed manual choice should not disable the next quest")
        chosen = nil
        fire("QUEST_FINISHED")
      end
      offered = choices
      for _,event in ipairs({"QUEST_ITEM_UPDATE","UNIT_AURA","COMBAT_RATING_UPDATE"}) do
        quest, shifted = original, true
        fire("QUEST_COMPLETE")
        shifted, QuestInfoFrame.itemChoice = false, 2
        choiceClick(second,"LeftButton")
        GetQuestReward(2)
        chosen = nil
        fire(event,"player")
        fire("QUEST_TURNED_IN",original)
        quest, QuestInfoFrame.itemChoice = original+1, 0
        fire("QUEST_COMPLETE")
        tick()
        assert(chosen==1,"the previous selection still visible on "..event.." must not block the next upgrade")
        chosen = nil
        fire("QUEST_FINISHED")
      end
    end
    -- The next quest can create its first choice buttons while its ID
    -- is still loading. A redraw may reset Blizzard's selection field.
    for _, narration in ipairs({true,false}) do
      Spoken = narration and spoken or nil
      for _, corrected in ipairs({false,true}) do
        local choices = offered
        quest, offered = original, {}
        fire("QUEST_COMPLETE")
        tick()
        assert(chosen==0)
        fire("QUEST_TURNED_IN",original)
        chosen, quest, offered = nil, 0, choices
        local button, click = CreateFrame("Button")
        function button:HookScript(_, handler) click = handler end
        _G.QuestInfoRewardsFrameQuestInfoItem2 = button
        fire("QUEST_COMPLETE")
        quest = original + 1
        if corrected then fire("QUEST_ITEM_UPDATE") end
        QuestInfoFrame.itemChoice = 2
        if click then click(button,"LeftButton") end
        QuestInfoFrame.itemChoice = 0
        fire("QUEST_COMPLETE")
        tick()
        assert(not chosen, "the first click on a new choice button must stay manual during a quest change")
        fire("QUEST_FINISHED")
        _G.QuestInfoRewardsFrameQuestInfoItem2 = second
      end
    end
    -- Preserve the first recommendation even when the corrected ID
    -- arrives after a change of equipment, settings or loading status.
    for _, narration in ipairs({true,false}) do
      Spoken = narration and spoken or nil
      for _, stale in ipairs({0,original}) do
        for _, change in ipairs({"after","before","loading","revert"}) do
          quest = original
          fire("QUEST_COMPLETE")
          tick()
          assert(chosen==1)
          chosen, quest = nil, stale
          fire("QUEST_TURNED_IN",original)
          loading = change=="loading"
          fire("QUEST_COMPLETE")
          if change=="after" then
            quest = original+1
            fire("QUEST_ITEM_UPDATE")
            tick()
            assert(not chosen and first.questRelayMark.text~="")
          end
          if loading then loading=false else SlashCmdList.QUESTRELAY("upgrade") end
          if change=="revert" then SlashCmdList.QUESTRELAY("upgrade") end
          quest = original+1
          fire("QUEST_COMPLETE")
          tick()
          assert(not chosen,"a corrected ID must not commit a changed choice: "..change)
          fire("QUEST_FINISHED")
          settings.autoUpgrade = true
        end
      end
    end
    Spoken, quest = spoken, original
    -- The old quest can finish while the new buttons are already open.
    -- A choice *after* that event also belongs to the current visit.
    for _, stale in ipairs({0,original}) do
      for _, action in ipairs({"click","shift","none"}) do
        quest = original
        fire("QUEST_COMPLETE")
        tick()
        assert(chosen==1)
        chosen, quest = nil, stale
        fire("QUEST_COMPLETE")
        fire("QUEST_TURNED_IN",original)
        quest = original+1
        fire("QUEST_ITEM_UPDATE")
        if action=="click" then choiceClick(second,"LeftButton") end
        if action=="shift" then
          shifted=true
          fire("MODIFIER_STATE_CHANGED")
          shifted=false
        end
        fire("QUEST_COMPLETE")
        tick()
        assert(chosen==(action=="none" and 1 or nil),"lost "..action.." after previous turn-in")
        chosen = nil
        fire("QUEST_FINISHED")
      end
    end
    for _, stale in ipairs({0,original}) do
      for _, order in ipairs({"before","after"}) do
        for _, action in ipairs({"shift","click"}) do
          quest=original
          fire("QUEST_COMPLETE")
          tick()
          assert(chosen==1)
          chosen, shifted, quest = nil, action=="shift", stale
          fire("QUEST_COMPLETE")
          shifted = false
          if action=="click" then choiceClick(second,"LeftButton") end
          if order=="after" then quest=original+1 end
          fire("QUEST_TURNED_IN",original)
          quest=original+1
          fire("QUEST_COMPLETE")
          tick()
          assert(not chosen, "a late turn-in from the previous page cannot clear "..action)
          fire("QUEST_FINISHED")
        end
      end
    end
    for _, event in ipairs({"QUEST_ACCEPTED","QUEST_TURNED_IN"}) do
      shifted, quest = true, 0
      fire("QUEST_COMPLETE")
      shifted = false
      fire(event, 999)
      quest = original
      fire("QUEST_COMPLETE")
      tick()
      assert(not chosen, "unrelated "..event.." cannot erase Shift while the quest ID loads")
      fire("QUEST_FINISHED")
    end
    QuestRelay.OnQuestAccepted, QuestRelay.OnQuestTurnedIn = accept, turn
    shifted = true
    fire("QUEST_COMPLETE")
    shifted = false
    for i=1,20 do tick() end
    assert(#timers==0)
    quest = original+1
    fire("QUEST_ITEM_UPDATE")
    assert(first.questRelayMark.text=="")
    for i=1,10 do tick() end
    assert(first.questRelayMark.text~="" and not chosen and #timers==0,"a late correction needs one confirmation")
    quest = original
    fire("QUEST_FINISHED")
  end
  fire("QUEST_COMPLETE")
  shifted = true
  tick()
  shifted = false
  fire("QUEST_COMPLETE")
  tick()
  assert(not chosen, "Shift during narration cancels the action for the rest of this visit")
  fire("QUEST_FINISHED")
  loading = true
  fire("QUEST_COMPLETE")
  loading = false
  tick()
  assert(not chosen and first.questRelayMark.text ~= "", "narration cannot claim a choice that opened with missing items")
  fire("QUEST_FINISHED")
  QuestInfoFrame.itemChoice = 2
  fire("QUEST_COMPLETE")
  QuestInfoFrame.itemChoice = 0
  fire("QUEST_COMPLETE")
  tick()
  assert(not chosen, "a redraw during narration cannot override a manual choice")
  fire("QUEST_FINISHED")
  -- Spoken can be waiting for quest text after both reward buttons are ready.
  -- A later redraw resets the selected button back to zero.
  local readyText = GetRewardText
  -- Classic can return the previous quest's nonzero ID on the first
  -- QUEST_COMPLETE. The corrected ID doesn't mean the player left.
  do
    local original, unit, npc = quest, UnitGUID, "giver"
    function UnitGUID() return npc end
    for _, mode in ipairs({"shift", "click", "pending"}) do
      for _, direct in ipairs({false, true}) do
        quest, shifted = original, mode == "shift"
        function GetRewardText() return "" end
        fire("QUEST_COMPLETE")
        shifted = false
        if mode == "click" then
          QuestInfoFrame.itemChoice = 2
          choiceClick(second, "LeftButton")
          QuestInfoFrame.itemChoice = 0
        end
        quest = original + 1
        if not direct then
          tick()
          assert(first.questRelayMark.text == "", "hide marks while the quest ID changes")
          fire("QUEST_ITEM_UPDATE")
          assert(first.questRelayMark.text ~= "", "restore marks after confirming the corrected quest ID")
          fire("PLAYER_EQUIPMENT_CHANGED")
        end
        GetRewardText = readyText
        fire("QUEST_COMPLETE")
        for i=1,8 do tick() end
        assert(not chosen and first.questRelayMark.text ~= "" and second.questRelayMark.text ~= "",
          "a corrected ID must cancel a delayed claim and preserve manual control: "..mode)
        fire("QUEST_FINISHED")
      end
    end
    quest, shifted = original, true
    fire("QUEST_COMPLETE")
    shifted, npc = false, "another giver"
    fire("QUEST_COMPLETE")
    tick()
    assert(chosen == 1, "a confirmed change of giver starts a new visit")
    chosen, UnitGUID = nil, unit
    fire("QUEST_FINISHED")
    -- Exercise narration on a fresh quest, outside the duplicate-claim guard.
    quest = original + 1
  end
  function GetRewardText() return "" end
  fire("QUEST_COMPLETE")
  tick()
  QuestInfoFrame.itemChoice = 2
  if choiceClick then choiceClick(second,"LeftButton") end
  QuestInfoFrame.itemChoice = 0
  GetRewardText = readyText
  fire("QUEST_COMPLETE")
  tick()
  assert(not chosen,"a click between narration checks stays manual through a redraw")
  fire("QUEST_FINISHED")
  for _, event in ipairs({"QUEST_ITEM_UPDATE","PLAYER_EQUIPMENT_CHANGED","MODIFIER_STATE_CHANGED"}) do
    for _, choices in ipairs({{2042,2043},{2042},{}}) do
      offered = choices
      local speech = ""
      function GetRewardText() return speech end
      fire("QUEST_COMPLETE")
      tick()
      shifted = true
      fire(event)
      shifted = false
      speech = readyText()
      for i=1,8 do tick() end
      assert(not chosen, "Shift during "..event.." cancels a delayed claim with "..#choices.." choices")
      fire("QUEST_FINISHED")
    end
  end
  offered = {2042,2043}
  GetRewardText = readyText
  -- Older item APIs can report a name before a link and never give an ID.
  do
    local savedInfo = GetQuestItemInfo
    for _,choices in ipairs({{}, {2042}, {2042,2043}}) do
      offered = choices
      function GetRewardText() return "" end
      fire("QUEST_COMPLETE")
      tick()
      function GetQuestItemInfo(kind,index)
        if index==#choices+1 then return "Tail Spike",134000,1,3,true end
        return savedInfo(kind,index)
      end
      GetRewardText = readyText
      for i=1,8 do tick() end
      assert(not chosen, "a named reward loaded during narration contradicts the initial count")
      fire("QUEST_FINISHED")
      GetQuestItemInfo = savedInfo
    end
    offered = {2042,2043}
  end
  -- An alternate reward UI can set itemChoice without clicking one of
  -- Blizzard's buttons. The count may be unavailable on that timer tick.
  local liveCount = GetNumQuestChoices
  for _,count in ipairs({false,0,1}) do
    for selected=1,2 do
      function GetRewardText() return "" end
      fire("QUEST_COMPLETE")
      tick()
      QuestInfoFrame.itemChoice = selected
      function GetNumQuestChoices() return count or nil end
      tick()
      GetNumQuestChoices, QuestInfoFrame.itemChoice, GetRewardText = liveCount, 0, readyText
      fire("QUEST_COMPLETE")
      tick()
      assert(not chosen, "keep the manual selection when the pending reward count disappears")
      fire("QUEST_FINISHED")
    end
  end
  for _, during in ipairs({"tick","QUEST_ITEM_UPDATE"}) do
    function GetRewardText() return "" end
    fire("QUEST_COMPLETE")
    tick()
    QuestInfoFrame.itemChoice = 2
    if during == "tick" then tick() else fire(during) end
    QuestInfoFrame.itemChoice = 0
    GetRewardText = readyText
    fire("QUEST_COMPLETE")
    tick()
    assert(not chosen, "remember a manual selection seen during "..during.." before a redraw")
    fire("QUEST_FINISHED")
  end
  fire("QUEST_COMPLETE")
  QuestInfoFrame.itemChoice = 2
  tick()
  assert(not chosen, "a selection made after narration starts must still cancel the claim")
  QuestInfoFrame.itemChoice = 0
  fire("QUEST_FINISHED")
  fire("QUEST_COMPLETE")
  settings.autoUpgrade = false
  tick()
  assert(not chosen, "a deferred claim cannot switch from the upgrade to a different reward")
  settings.autoUpgrade = true
  fire("QUEST_FINISHED")
  do
    local speech = ""
    function GetRewardText() return speech end
    fire("QUEST_COMPLETE")
    tick()
    SlashCmdList.QUESTRELAY("upgrade")
    assert(not settings.autoUpgrade)
    SlashCmdList.QUESTRELAY("upgrade")
    speech = readyText()
    for i=1,8 do tick() end
    assert(not chosen,"switching to vendor value and back must leave the choice manual")
    GetRewardText = readyText
    fire("QUEST_FINISHED")
  end
  -- A loading quest ID must not hide a recommendation change.
  do
    local speech, original = "", quest
    function GetRewardText() return speech end
    fire("QUEST_COMPLETE")
    tick()
    tick()
    quest = 0
    tick() -- only Spoken is polling
    assert(first.questRelayMark.text=="", "hide marks when the narration timer loses the quest")
    quest, speech = original, readyText()
    fire("QUEST_COMPLETE")
    tick()
    assert(not chosen and first.questRelayMark.text~="", "a redraw may restore marks but not a cancelled claim")
    GetRewardText = readyText
    fire("QUEST_FINISHED")
  end
  for _,command in ipairs({"upgrade","auto"}) do
    local speech, original, accept = "", quest, settings.autoAccept
    settings.autoAccept = true
    function GetRewardText() return speech end
    fire("QUEST_COMPLETE")
    tick()
    quest = 0
    fire("QUEST_ITEM_UPDATE")
    SlashCmdList.QUESTRELAY(command)
    quest = original
    SlashCmdList.QUESTRELAY(command)
    speech = readyText()
    for i=1,8 do tick() end
    assert(not chosen and settings.autoUpgrade and settings.autoReward and settings.autoTurnIn,
      "unidentified reward redraw during /qr "..command.." must stay manual")
    settings.autoAccept = accept
    GetRewardText = readyText
    fire("QUEST_FINISHED")
  end
  -- Swapping a weapon and swapping it back can restore the initial
  -- recommendation before the final check. A changed mark must stay manual.
  do
    local savedLink, savedStats = GetInventoryItemLink, GetItemStats
    items[90004] = {300, 2, 7, 2, "INVTYPE_WEAPONMAINHAND"}
    local equipped, speech = false, ""
    function GetInventoryItemLink(_,slot) if equipped and slot==16 then return "item:90004" end end
    function GetItemStats(link)
      if link=="item:90004" then return {ITEM_MOD_DAMAGE_PER_SECOND_SHORT=100} end
      return savedStats(link)
    end
    function GetRewardText() return speech end
    fire("QUEST_COMPLETE")
    tick()
    equipped=true
    fire("PLAYER_EQUIPMENT_CHANGED")
    assert(QuestRelay:BestUpgrade(2)==2)
    equipped=false
    fire("PLAYER_EQUIPMENT_CHANGED")
    assert(QuestRelay:BestUpgrade(2)==1)
    speech=readyText()
    for i=1,8 do tick() end
    assert(not chosen,"a changed recommendation stays manual if it flips back")
    fire("QUEST_FINISHED")
    GetInventoryItemLink,GetItemStats,GetRewardText=savedLink,savedStats,readyText
  end
  items[90003] = {300, 4, 2, 2, "INVTYPE_CHEST"}
  fire("QUEST_COMPLETE")
  offered[1] = 90003
  assert(QuestRelay:BestUpgrade(2) == 1, "the replacement still wins on the same button")
  fire("QUEST_COMPLETE")
  tick()
  assert(not chosen, "a redraw during narration cannot substitute a new item at the same reward index")
  offered[1] = 2042
  fire("QUEST_FINISHED")
  fire("QUEST_COMPLETE")
  fire("QUEST_COMPLETE")
  assert(not chosen, "a ready choice still waits for Spoken to read the reward")
  tick()
  assert(chosen == 1, "a stable ready upgrade can still be claimed after narration")
  chosen = nil
  fire("QUEST_FINISHED")
  Spoken, GetRewardText = nil, nil
  shifted = true
  fire("QUEST_COMPLETE")
  assert(first.questRelayMark.text ~= "")
  quest = 0
  fire("QUEST_COMPLETE")
  assert(first.questRelayMark.text == "", "unidentified rewards cannot keep the previous quest's marks")
  SlashCmdList.QUESTRELAY("spec")
  assert(first.questRelayMark.text=="","changing specs cannot restore another quest's marks")
  fire("QUEST_FINISHED")
  shifted, quest = false, firstQuest
  loading = true
  fire("QUEST_COMPLETE")
  fire("QUEST_FINISHED")
  loading = false
  tick()
  assert(first.questRelayMark.text == "" and second.questRelayMark.text == "", "do not repaint closed reward pages")
  loading = true
  fire("QUEST_COMPLETE")
  quest, loading = secondQuest, false
  tick()
  assert(first.questRelayMark.text == "", "do not apply an old timer to a new quest")
  loading = true
  fire("QUEST_COMPLETE")
  for _=1,20 do tick() end
  assert(#timers == 0 and not chosen, "an unreadable choice cannot leave a running timer or trigger a reward")
  loading = false
  fire("QUEST_ITEM_UPDATE")
  assert(first.questRelayMark.text ~= "" and not chosen and #timers == 0,
    "a late item update can redraw labels without restarting timers or taking a reward")
  for _,absent in ipairs({false,true}) do
    second.type = "reward"
    second.questRelayMark:SetText("")
    if absent then _G.QuestInfoRewardsFrameQuestInfoItem2 = nil end
    fire("PLAYER_EQUIPMENT_CHANGED")
    for _=1,10 do tick() end
    assert(#timers==0 and second.questRelayMark.text=="","wait for a selectable button without polling forever")
    _G.QuestInfoRewardsFrameQuestInfoItem2, second.type = second,"choice"
    fire("GET_ITEM_INFO_RECEIVED",2043,true)
    tick()
    assert(second.questRelayMark.text:find("+",1,true) and not chosen and #timers==0,
      "an item notification can restore a late choice button without claiming it")
  end
  local inventory, id, stats = GetInventoryItemLink, GetInventoryItemID, GetItemStats
  items[90002] = {100, 4, 2, 2, "INVTYPE_HAND"}
  local equippedLink
  function GetInventoryItemID(_, slot) if slot == 10 then return 90002 end end
  function GetInventoryItemLink(_, slot) if slot == 10 then return equippedLink end end
  function GetItemStats(item)
    if item == "item:90002:0" then return {ITEM_MOD_STRENGTH_SHORT=30} end
    return stats(item)
  end
  assert(second.questRelayMark.text:find("+",1,true))
  local readID, texture = GetInventoryItemID, GetInventoryItemTexture
  function GetInventoryItemID() return nil end
  function GetInventoryItemTexture(_, slot) if slot==10 then return 12345 end end
  fire("PLAYER_EQUIPMENT_CHANGED")
  assert(second.questRelayMark.text=="", "a worn item with only an icon is still loading")
  assert(select(2,QuestRelay:BestUpgrade(2,"arms")), "an icon alone cannot establish an empty slot")
  GetInventoryItemID, GetInventoryItemTexture = readID, texture
  fire("PLAYER_EQUIPMENT_CHANGED")
  assert(second.questRelayMark.text == "", "clear the old mark while the new equipped item loads")
  equippedLink = "item:90002:0"
  tick()
  assert(not chosen and second.questRelayMark.text:find("-",1,true),
    "equipping better gloves must turn the open reward mark into a downgrade without claiming it")
  for _,event in ipairs({"GET_ITEM_INFO_RECEIVED","ITEM_DATA_LOAD_RESULT"}) do
    uncached[90002] = true
    fire("PLAYER_EQUIPMENT_CHANGED")
    for i=1,20 do tick() end
    assert(#timers==0 and second.questRelayMark.text=="")
    uncached[90002] = nil
    if events[event] then fire(event); fire(event) end
    assert(#timers<=1, "merge item loads in the same frame")
    tick()
    assert(not chosen and second.questRelayMark.text:find("-",1,true),event.." refreshes a late worn item")
    fire(event)
    assert(#timers==0, "ignore unrelated item loads once marks are ready")
  end
  -- Gear settings and the spec command redraw marks without a quest event.
  uncached[90002] = true
  SlashCmdList.QUESTRELAY("spec")
  assert(second.questRelayMark.text=="")
  uncached[90002] = nil
  fire("GET_ITEM_INFO_RECEIVED")
  tick()
  assert(not chosen and second.questRelayMark.text:find("-",1,true),
    "settings-triggered comparisons must also recover when item data arrives")
  GetInventoryItemLink, GetInventoryItemID, GetItemStats = inventory, id, stats
  fire("QUEST_FINISHED")
  fire("QUEST_ITEM_UPDATE")
  fire("PLAYER_EQUIPMENT_CHANGED")
  assert(first.questRelayMark.text == "", "item updates during a different dialog must leave the old marks hidden")
  -- A max-health buff changes the effective health from Fire resistance.
  local hp, spec = 4800, QuestRelay.ActiveSpec
  function UnitHealthMax() return hp end
  function UnitLevel() return 60 end
  function QuestRelay:ActiveSpec() return "protection" end
  items[18406] = {100, 4, 0, 4, "INVTYPE_TRINKET"}
  local tooltips = C_TooltipInfo
  C_TooltipInfo = {GetHyperlink=function(link)
    return {lines={{leftText=link},{leftText="Binds when picked up"}}}
  end}
  function GetItemStats(item)
    if item:find("item:18406:") then return {RESISTANCE2_NAME=25} end
    return stats(item)
  end
  settings.gearResistance = 2
  offered, chosen = {18406,2043}, nil
  fire("QUEST_COMPLETE")
  for i=1,20 do tick() end
  local mark = first.questRelayMark.text
  assert(mark:find("+",1,true), mark)
  hp = 5300
  fire("UNIT_MAXHEALTH", "party1")
  assert(first.questRelayMark.text == mark, "ignore other players' health")
  fire("UNIT_MAXHEALTH", "player")
  local updated = first.questRelayMark.text
  QuestRelay.RefreshOpenRewards()
  assert(mark ~= first.questRelayMark.text and updated == first.questRelayMark.text and not chosen,
    "a max-health change must update the resistance mark without claiming the trinket")
  fire("QUEST_FINISHED")
  GetItemStats, QuestRelay.ActiveSpec, settings.gearResistance = stats, spec, 0
  C_TooltipInfo = tooltips

  -- The same single-wield Fury reward can cross the Hit cap without
  -- an equipment change. The first recommendation must stay cancelled
  -- if a short buff expires again before narration finishes.
  function GetBuildInfo() return "", "", "", 16001 end
  dofile("addon/QuestRelay_Guide/GearData.lua")
  dofile("addon/QuestRelay_Guide/Gear.lua")
  function QuestRelay:ActiveSpec() return "fury" end
  offered = {990002,990004}
  items[990002] = {20,4,0,2,"INVTYPE_FINGER"}
  items[990004] = {30,4,0,2,"INVTYPE_FINGER"}
  function GetItemStats(item)
    if item:find("item:990002:") then return {ITEM_MOD_HIT_RATING_SHORT=18} end
    return {ITEM_MOD_ATTACK_POWER_SHORT=10}
  end
  local hitRating, modifier, speech = 70, 0, ""
  function GetCombatRating(k) return k==6 and hitRating or 0 end
  function GetCombatRatingBonus(k) return GetCombatRating(k)/10 end
  function GetHitModifier() return modifier end
  Spoken = {GetSource=function() return true end, IsPartOn=function() return true end}
  function GetRewardText() return speech end
  settings.autoReward, settings.autoUpgrade = true, true
  local playerEvents = {}
  function events.QUEST_COMPLETE:RegisterUnitEvent(event, unit)
    playerEvents[event] = unit
    self:RegisterEvent(event)
  end
  for _, event in ipairs({"COMBAT_RATING_UPDATE","UNIT_AURA","PLAYER_TALENT_UPDATE","SPELLS_CHANGED","SKILL_LINES_CHANGED"}) do
    speech, chosen = "", nil
    fire("QUEST_COMPLETE")
    tick()
    assert(QuestRelay:BestUpgrade(2)==1 and first.questRelayMark.text:find("+",1,true))
    if event=="COMBAT_RATING_UPDATE" then hitRating=80 else modifier=1 end
    assert(playerEvents.UNIT_AURA=="player" and playerEvents.UNIT_MAXHEALTH=="player")
    fire(event, "player")
    tick()
    assert(QuestRelay:BestUpgrade(2)==2 and first.questRelayMark.text:find("=",1,true), event.." updates the capped mark")
    hitRating, modifier = 70, 0
    fire(event, "player")
    tick()
    speech = "Ready"
    for i=1,8 do tick() end
    assert(not chosen, event.." must leave a changed recommendation to the player")
    fire("QUEST_FINISHED")
    assert(not events.UNIT_AURA and not events.UNIT_MAXHEALTH and not events.COMBAT_RATING_UPDATE,
      "stop watching stats when the reward page closes")
  end
  GetItemStats, QuestRelay.ActiveSpec, Spoken, GetRewardText = stats, spec, nil, nil
  GetQuestItemLink, C_Timer = link, nil
end

-- Meddlesome Mages gives a choice between two class-specific relics.
-- The Shaman's usable totem grants a spell benefit with no numeric score.
do
  local id, class, spec, level, info, stats = GetQuestID, UnitClass, QuestRelay.ActiveSpec, UnitLevel, GetItemInfo, GetItemStats
  function GetQuestID() return 94411 end
  function UnitClass() return "Shaman", "SHAMAN" end
  function QuestRelay:ActiveSpec() return "elemental" end
  function UnitLevel() return 16 end
  function GetItemInfo(link)
    local idol = link:find("item:263411:",1,true)
    return "Item", link, 2, idol and 16 or 10, 1, "", "", 1, "INVTYPE_RELIC", 0, idol and 234 or 69, 4, idol and 8 or 9
  end
  function GetItemStats() return {} end
  local choices, before = {263411,263412}, #printed
  unusable, settings.autoUpgrade = {[1]=true}, true
  assert(QuestRelay:ItemUpgrade("item:263412:0","elemental",18)==0)
  assert(not complete(choices), "do not sell away an unscored usable totem in upgrade mode")
  assert(not complete(choices) and #printed == before+1 and printed[#printed]:find("effect"))
  QuestRelay:RefreshRewardMarks()
  assert(second.questRelayMark.text:find("?",1,true), "an unscored effect is not a tie")
  local tooltip = GameTooltip
  GameTooltip = {GetItem=function() return "Totem",GetQuestItemLink("choice",2) end, IsEquippedItem=function() return false end}
  SlashCmdList.QUESTRELAY("gear")
  GameTooltip = tooltip
  assert(printed[#printed]:find("effect") and not printed[#printed]:find("gain 0"),printed[#printed])
  local loaded = GetItemInfo
  for delay=1,8 do
    local reads = 0
    function GetItemInfo(link)
      local fields = {loaded(link)}
      if link:find("item:263412:",1,true) then
        reads = reads + 1
        if reads <= delay then fields[4] = nil end
      end
      return unpack(fields,1,13)
    end
    assert(not complete(choices), "a loading relic must not lose to a vendor pick at read "..delay)
    reads = 0
    local pending = QuestRelay:RefreshRewardMarks()
    local mark = second.questRelayMark.text
    assert((pending and mark=="") or mark:find("?",1,true), "a loading relic must not show a tie")
  end
  GetItemInfo = loaded
  settings.autoUpgrade = false
  assert(complete(choices)==1,"explicit vendor mode still selects the more valuable idol")
  -- The Experimental Method. The cloak has base stats, but none carry
  -- weight for Shadow. Its retaliation effect is not a zero-point tie.
  function GetQuestID() return 95316 end
  function UnitClass() return "Priest", "PRIEST" end
  function QuestRelay:ActiveSpec() return "shadow" end
  function UnitLevel() return 60 end
  function GetItemInfo(link)
    local leather = link:find("item:275832:",1,true)
    return "Item",link,2,57,1,"","",1,leather and "INVTYPE_CHEST" or "INVTYPE_CLOAK",0,
      leather and 18925 or 11396,4,leather and 2 or 1
  end
  choices = {275832,275833}
  settings.autoUpgrade = true
  assert(not complete(choices), "do not vendor past a usable cloak with only an unscored effect for this spec")
  QuestRelay:RefreshRewardMarks()
  assert(second.questRelayMark.text:find("?",1,true))
  settings.autoUpgrade = false
  assert(complete(choices)==1, "explicit vendor preference still applies to the cloak choice")
  -- Changing Tastes offers a trinket with no passive stats at all.
  function GetQuestID() return 95697 end
  function UnitClass() return "Rogue", "ROGUE" end
  function QuestRelay:ActiveSpec() return "combat" end
  function GetItemInfo(link)
    local dagger = link:find("item:280805:",1,true)
    return "Item",link,2,33,1,"","",1,dagger and "INVTYPE_WEAPON" or "INVTYPE_TRINKET",0,
      dagger and 6199 or 2489,dagger and 2 or 4,dagger and 15 or 0
  end
  unusable, settings.autoUpgrade = {}, true
  for _,order in ipairs({{280766,280805},{280805,280766}}) do
    assert(not complete(order), "a trinket choice stays manual")
    QuestRelay:RefreshRewardMarks()
    local button = order[1]==280766 and first or second
    assert(button.questRelayMark.text:find("?",1,true), "a use-only Satchel of Potions is not a tie")
  end
  -- Everglow Lantern has a targeted heal in the reward data. A Shadow
  -- Priest's Spirit weight alone cannot tell us whether to keep it.
  function UnitClass() return "Priest", "PRIEST" end
  function QuestRelay:ActiveSpec() return "shadow" end
  function UnitLevel() return 24 end
  function GetItemInfo(link)
    if link == "item:5613" then return "Staff",link,2,23,1,"","",1,"INVTYPE_2HWEAPON",0,2635,2,10 end
    if link:find("item:6721:",1,true) then return "Chestplate of Kor",link,2,24,1,"","",1,"INVTYPE_CHEST",0,2000,4,3 end
    local hammer = link:find("item:5322:",1,true)
    return "Item",link,2,25,1,"","",1,hammer and "INVTYPE_2HWEAPON" or "INVTYPE_HOLDABLE",0,
      hammer and 4016 or 1632,hammer and 2 or 4,hammer and 5 or 0
  end
  settings.autoUpgrade = true
  for _,questId in ipairs({893,976}) do
    function GetQuestID() return questId end
    local other = questId==893 and 5322 or 6721
    for _,order in ipairs({{other,5323},{5323,other}}) do
      unusable = {[order[1]==other and 1 or 2]=true}
      assert(not complete(order), "keep Everglow Lantern manual for Shadow")
      QuestRelay:RefreshRewardMarks()
      assert((order[1]==5323 and first or second).questRelayMark.text:find("?",1,true))
      local inventory = GetInventoryItemLink
      function GetInventoryItemLink(_,slot) return slot==16 and "item:5613" or nil end
      assert(not complete(order), "an off hand blocked by a staff with an unscored heal still needs a manual choice")
      QuestRelay:RefreshRewardMarks()
      assert((order[1]==5323 and first or second).questRelayMark.text:find("?",1,true))
      GetInventoryItemLink = inventory
    end
    function QuestRelay:ActiveSpec() return "holy" end
    assert(complete({5323,other})==1, "Holy still values the lantern's Spirit")
    local inventory, info = GetInventoryItemLink, GetItemInfo
    function GetInventoryItemLink(_,slot) if slot==16 then return "item:1382" end end
    local ready = false
    function GetItemInfo(link)
      if link~="item:1382" then return info(link) end
      if ready then return "Rock Mace",link,2,9,1,"","",1,"INVTYPE_WEAPON",0,113,2,4 end
    end
    assert(QuestRelay:RefreshRewardMarks() and first.questRelayMark.text=="",
      "retry the lantern instead of marking it unscored while the weapon loads")
    ready = true
    assert(not QuestRelay:RefreshRewardMarks() and first.questRelayMark.text:find("+",1,true),
      "Holy sees the lantern upgrade once the one-handed weapon loads")
    GetInventoryItemLink,GetItemInfo = inventory,info
    function QuestRelay:ActiveSpec() return "shadow" end
  end
  unusable, settings.autoUpgrade = {}, true
  GetQuestID, UnitClass, QuestRelay.ActiveSpec, UnitLevel, GetItemInfo, GetItemStats = id, class, spec, level, info, stats
end
settings.autoReward = false
assert(complete({ 2042, 2043 }) == nil, "without reward choices on, every choice waits for the player")
function GetQuestID() return 549 end
assert(not complete({}), "wait for the single Syndicate Personnel reward to load")
assert(complete({276720}) == 1, "a real single reward still completes")
function GetQuestID() return 7796 end
assert(complete({}) == 0, "a quest without a choice still completes")
print("Quest rewards: gear and goods chosen automatically; personal and unusable rewards left to the player")
