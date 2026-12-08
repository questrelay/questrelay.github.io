-- Follow a fresh character from the compass menu through a real guide import.
dofile("tests/addon/frames.lua")
SlashCmdList = {}
time = os.time
DEFAULT_CHAT_FRAME = { AddMessage = function() end }
local player = "Arin"
function UnitName() return player end
function GetRealmName() return "Test Realm" end
function UnitClass() return "Warrior", "WARRIOR" end
for _, file in ipairs({"Core", "Gear", "UI", "Walking", "WalkingMaps", "Compass", "Commands"}) do
  dofile("addon/QuestRelay_Guide/" .. file .. ".lua")
end

local function visibleText(frame, text)
  if not frame:IsVisible() then return end
  if frame:GetText() == text then return frame end
  for _, child in ipairs(frame.children) do
    local found = visibleText(child, text)
    if found then return found end
  end
end

QuestRelay:InitDB()
QuestRelay:CreateCompass()
QuestRelay:RefreshAll()
local compass = QuestRelay.Compass
assert(compass:IsVisible(), "the compass must be visible at first login with no guide")
assert(visibleText(compass, "No route imported"), "show why there are no steps yet")
local hint = assert(visibleText(compass, "Right-click here and choose Import route."), "name the menu action to get started")
assert(not QuestRelay.CompassNext:IsVisible() and not QuestRelay.CompassArrow:IsVisible(),
  "an empty guide has no step controls or direction")
QuestRelayDB.settings.compassFontSize = 22
UIParent:SetWidth(242)
QuestRelay:RefreshCompass()
assert(compass:GetWidth() <= 230 and hint:GetHeight() >= hint:GetStringHeight()
  and -select(5, hint:GetPoint()) + hint:GetHeight() <= compass:GetHeight(), "the hint fits a narrow panel at large font sizes")
UIParent:SetWidth(1024)
QuestRelayDB.settings.compassFontSize = 13
QuestRelay:ToggleCompass()
assert(not compass:IsVisible(), "hiding an empty compass is respected")
QuestRelay:ToggleCompass()
assert(compass:IsVisible(), "the empty compass can be shown again")

local actions
MenuUtil = { CreateContextMenu = function(owner, populate)
  assert(owner == compass, "the menu belongs to the top bar")
  actions = {}
  populate(owner, { CreateButton = function(_, label, click) actions[label] = click end })
end }
local function openMenu(button)
  actions = nil
  assert(button.clicks and button.clicks.RightButtonUp, "register the right mouse button on this surface")
  button:RunScript("OnClick", "RightButton")
  assert(actions and actions["Import route"] and actions["Settings"], "offer both actions wherever the compass is clicked")
end
local restores = 0
function QuestRelay:RestoreStepWaypoint() restores = restores + 1 end
compass:RunScript("OnClick", "LeftButton")
QuestRelayDB.settings.locked = true
openMenu(compass)
assert(restores == 0, "a compass without a guide has no waypoint to restore")
actions["Settings"]()
assert(QuestRelay.SettingsFrame:IsVisible(), "Settings opens the addon settings")
QuestRelay.SettingsFrame:Hide()
openMenu(compass)
actions["Import route"]()
local import = assert(QuestRelay.ImportFrame)
assert(import:IsVisible(), "Import route opens the paste dialog")
import.edit:SetText("QR1~Hillsbrad~20~30\ns1~travel~267~Hillsbrad~~~~~Cross the bridge~\ns2~note~267~Hillsbrad~~~~~Meet the scout~")
visibleText(import, "Import"):RunScript("OnClick", "LeftButton")
assert(not import:IsVisible() and #QuestRelay:Steps() == 2 and QuestRelay:CurrentStep().id == "s1",
  "importing from the menu activates the guide")
assert(visibleText(compass, "Cross the bridge") and not hint:IsVisible() and QuestRelay.CompassNext:IsVisible(),
  "the first step takes the place of the prompt immediately")
openMenu(compass)
openMenu(QuestRelay.CompassPrev)
openMenu(QuestRelay.CompassNext)
assert(QuestRelay:CurrentStep().id == "s1" and restores == 0, "right-click never navigates or resets the waypoint")
compass:RunScript("OnClick", "LeftButton")
assert(restores == 1, "left-click on an active, locked compass still restores the step waypoint")

-- A Forever client using Blizzard's dropdown implementation gets the same menu.
MenuUtil = nil
local initialize
function UIDropDownMenu_Initialize(_, callback) initialize = callback end
function UIDropDownMenu_CreateInfo() return {} end
function UIDropDownMenu_AddButton(info) actions[info.text] = info.func end
function ToggleDropDownMenu(_, _, dropdown, anchor)
  assert(anchor == "cursor")
  actions = {}
  initialize(dropdown, 1)
end
openMenu(compass)
actions["Import route"]()
assert(import:IsVisible(), "the dropdown opens the same import dialog")
import:Hide()
QuestRelay:State().done = {s1 = true, s2 = true}
QuestRelay:RefreshCompass()
assert(not compass:IsVisible(), "a completed guide must not prompt its owner to import it")
player = "Borin"
QuestRelay:RefreshAll()
assert(hint:IsVisible() and not QuestRelay.CompassMain:IsVisible() and not compass.navigationStep,
  "another character with no route sees only the import prompt")
print("Compass menu and first guide import passed")
