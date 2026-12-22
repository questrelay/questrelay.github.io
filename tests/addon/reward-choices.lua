-- Quest Relay picks among gear and goods. Mounts, pets, bags, recipes, trinkets,
-- tabards and shirts, rare rewards, class-quest rewards and rewards the character
-- can't use are the player's choice.
dofile("tests/addon/frames.lua")
dofile("addon/QuestRelay_Guide/Core.lua")
dofile("addon/QuestRelay_Guide/Gear.lua")
dofile("addon/QuestRelay_Guide/Automation.lua")
local gearBestUpgrade = QuestRelay.BestUpgrade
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
  [2042] = { 300, 2, 7 }, [2043] = { 900, 4, 2 },       -- a sword and leather gloves
  [4496] = { 125, 1, 0 }, [7278] = { 80, 11, 2 },       -- Small Brown Pouch, Light Leather Quiver
  [2406] = { 50, 9, 1 },                                -- Pattern: Fine Leather Gloves
  [744] = { 1200, 4, 0, 2, "INVTYPE_TRINKET" },         -- Thunderbrew's Boot Flask
  [5976] = { 1, 4, 0, 1, "INVTYPE_TABARD" }, [45] = { 1, 4, 1, 1, "INVTYPE_BODY" }, -- Guild Tabard, a shirt
  [6448] = { 3000, 2, 7, 3, "INVTYPE_WEAPON" },          -- a rare sword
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
  return "Item", 1, 1, 2, not unusable[index], offered[index]
end
function GetQuestReward(index) chosen = index end
function QuestRelay:BestUpgrade() return upgrade end
function QuestRelay:ActiveSpec() return "arms" end

local function complete(choices, reason)
  offered, chosen = choices, nil
  QuestRelay:AutoQuestComplete()
  return chosen
end

assert(complete({ 2042, 2043 }) == 2, "between goods, the most valuable reward is taken")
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

settings.autoReward = false
assert(complete({ 2042, 2043 }) == nil, "without reward choices on, every choice waits for the player")
assert(complete({ 5656 }) == 1 and complete({}) == 0, "a quest without a choice still completes")
print("Quest rewards: gear and goods chosen automatically; personal and unusable rewards left to the player")
