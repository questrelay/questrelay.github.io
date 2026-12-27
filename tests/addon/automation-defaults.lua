-- Settings are per character and every automatic action is opt-in. A
-- character's first login starts from the account's last-played settings with
-- automation off and opens the settings window; after that its choices stick.
dofile("tests/addon/frames.lua")
dofile("addon/QuestRelay_Guide/Core.lua")
GetLocale = function() return "enUS" end
UnitClass = function() return "Warrior", "WARRIOR" end
dofile("addon/QuestRelay_Guide/Trainers.lua")
dofile("addon/QuestRelay_Guide/Gear.lua")
dofile("addon/QuestRelay_Guide/Compass.lua")
dofile("addon/QuestRelay_Guide/UI.lua")
local printed = {}
function QuestRelay:Print(message) printed[#printed + 1] = message end
local automation = { "autoFly", "autoAccept", "autoTurnIn", "autoSellJunk", "autoRepair", "autoReward", "autoUpgrade" }
local function allOff(reason)
  for _, key in ipairs(automation) do assert(QuestRelayDB.settings[key] == false, key .. ": " .. reason) end
end
local function login(character)
  QuestRelayCharacterDB = character
  QuestRelay.automationWelcome = nil
  QuestRelay:InitDB()
  return QuestRelayCharacterDB
end

QuestRelayDB = nil
login(nil)
allOff("a new install leaves every automatic action to the player")
assert(QuestRelayDB.settings.showMinimap == true and QuestRelayDB.settings.compass == true,
  "display settings keep their defaults")
assert(QuestRelay.automationWelcome, "a new install asks the player to choose")

-- An account from an older version: one settings table for every character.
local saved = { settings = { autoShow = true, mapPins = false, compassPoint = { "TOP", "UIParent", "TOP", 0, -40 } },
  trainingByCharacter = { ["Player-1-AAAA"] = { enabled = true, allowance = 5000 } } }
for _, key in ipairs(automation) do saved.settings[key] = true end
QuestRelayDB = saved
local first = login(nil)
allOff("an older save switches every automatic action off")
assert(QuestRelayDB.settings == first.settings, "the live settings are this character's own")
assert(QuestRelayDB.settings.mapPins == false and QuestRelayDB.settings.compassPoint[5] == -40,
  "the character starts from the account's previous display choices")
local training = QuestRelayDB.trainingByCharacter["Player-1-AAAA"]
assert(training.enabled == false and training.allowance == 5000,
  "planned training purchases switch off and keep their allowance")
assert(QuestRelay.automationWelcome, "an older save asks the player to choose")

QuestRelay:ShowAutomationWelcome()
local frame = QuestRelay.SettingsFrame
assert(frame:IsShown() and QuestRelay.SettingsCategory == "automation", "the settings window opens on Automation")
assert(frame.WelcomeNote:IsShown() and frame.WelcomeNote:GetText():find("now off"), "the window explains why")
for _, key in ipairs(automation) do
  assert(QuestRelay.SettingsChecks[key]:GetChecked() == false, key .. " shows as unchecked")
end
assert(printed[#printed]:find("/qr settings"), "chat says where to find the settings later")
local turnIn = QuestRelay.SettingsChecks.autoTurnIn
turnIn:SetChecked(true)
turnIn:RunScript("OnClick")
assert(first.settings.autoTurnIn == true, "checking a box turns that action on for this character")
frame:Hide(); frame:RunScript("OnHide")
assert(not frame.WelcomeNote:IsShown(), "the note belongs to the welcome only")
training.enabled = true

login(first)
assert(QuestRelayDB.settings.autoTurnIn == true and not QuestRelay.automationWelcome,
  "the same character keeps its choices and the window stays closed")
assert(training.enabled == true, "training is switched off only once")
QuestRelay:ShowSettings("gear")
local controls = QuestRelay.GearContextButtons
assert(QuestRelay.SettingsChecks.gearEstimateEffects:GetChecked())
assert(controls.gearEnemyLevel==nil and first.settings.gearEnemyLevel==nil, "boss comparisons have no level selector")
assert(controls.gearTarget:GetText()=="Any" and controls.gearArea:GetText()=="Any" and controls.gearResistance:GetText()=="None")
controls.gearTarget:RunScript("OnClick","RightButton")
assert(first.settings.gearTarget==8 and controls.gearTarget:GetText()=="Undead")
controls.gearArea:RunScript("OnClick","LeftButton")
assert(first.settings.gearArea==1 and controls.gearArea:GetText()=="Forest or grassland")
controls.gearResistance:RunScript("OnClick","LeftButton")
assert(first.settings.gearResistance==1 and controls.gearResistance:GetText()=="Arcane")
for _,button in pairs(controls) do button:RunScript("OnClick","MiddleButton") end
assert(first.settings.gearTarget==0 and first.settings.gearArea==0 and first.settings.gearResistance==0)
local order = QuestRelay.SettingsChecks.gearOffHandFirst
assert(order and order:GetChecked() and first.settings.gearOffHandFirst, "off hand comes first by default")
order:SetChecked(false)
order:RunScript("OnClick")
login(first)
assert(first.settings.gearOffHandFirst == false, "main hand first survives login")

local second = login(nil)
assert(QuestRelay.automationWelcome and QuestRelayDB.settings.autoTurnIn == false,
  "another character makes its own automation choices")
assert(QuestRelayDB.settings.mapPins == false, "another character starts from the last-played display choices")
QuestRelayDB.settings.mapPins = true
QuestRelayDB.settings.gearOffHandFirst = true
QuestRelayDB.settings.compassPoint[5] = -90
assert(first.settings.mapPins == false and first.settings.compassPoint[5] == -40,
  "changing one character's settings leaves the other's alone")

login(first)
QuestRelay:ShowSettings("gear")
assert(not order:GetChecked() and second.settings.gearOffHandFirst, "each character keeps its own comparison order")
assert(QuestRelayDB.settings == first.settings and QuestRelayDB.settings.autoTurnIn == true
  and QuestRelayDB.settings.mapPins == false and not QuestRelay.automationWelcome,
  "switching back restores the first character's own settings")
login(second)
assert(QuestRelayDB.settings.mapPins == true and QuestRelayDB.settings.autoTurnIn == false, "and the second's")
SlashCmdList = {}
dofile("addon/QuestRelay_Guide/Commands.lua")
QuestRelay:ShowSettings("automation")
for _, enabled in ipairs({true, false}) do
  SlashCmdList.QUESTRELAY("auto")
  SlashCmdList.QUESTRELAY("upgrade")
  SlashCmdList.QUESTRELAY("fly")
  SlashCmdList.QUESTRELAY("junk")
  for _, key in ipairs({"autoAccept","autoTurnIn","autoReward","autoUpgrade","autoFly","autoSellJunk"}) do
    assert(QuestRelayDB.settings[key] == enabled and QuestRelay.SettingsChecks[key]:GetChecked() == enabled,
      key .. " must reflect slash commands while settings are open")
  end
end
print("Settings are per character; automation is opt-in and each character chooses it once")
