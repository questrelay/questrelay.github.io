-- Exercise the real slash command, import and event handlers against WoW's chat boundary.
time, SlashCmdList = os.time, {}
local messages, sends, timers, frame, prefix, now = {}, {}, {}, nil, nil, 100
local channel, guild, restricted = nil, false, false
local secret = {}
function issecretvalue(v) return v == secret end
function UnitName() return "Tester" end
function GetRealmName() return "Realm" end
function GetTime() return now end
function IsInGuild() return guild end
LE_PARTY_CATEGORY_INSTANCE = 2
function IsInGroup(category)
  if category == LE_PARTY_CATEGORY_INSTANCE then return channel == "INSTANCE_CHAT" end
  return channel ~= nil
end
function IsInRaid() return channel == "RAID" end
DEFAULT_CHAT_FRAME = { AddMessage = function(_, message) messages[#messages + 1] = message end }
C_Timer = { After = function(delay, run) timers[#timers + 1] = {at=now + delay, run=run} end }
C_ChatInfo = {
  RegisterAddonMessagePrefix = function(p) prefix = p; return 0 end,
  SendAddonMessage = function(p, text, where)
    sends[#sends + 1] = {prefix=p, text=text, where=where}
    return 0
  end,
  InChatMessagingLockdown = function() return restricted end,
}
function CreateFrame()
  frame = { RegisterEvent = function(self, name) self[name] = true end,
    SetScript = function(self, name, handler) self[name] = handler end }
  return frame
end
local function event(name, ...)
  if frame and frame[name] then frame:OnEvent(name, ...) end
end
local function advance(seconds)
  now = now + seconds
  for i = #timers, 1, -1 do
    if timers[i].at <= now then table.remove(timers, i).run() end
  end
end
local function login(version)
  messages, sends, timers, frame, prefix, QuestRelay = {}, {}, {}, nil, nil, nil
  dofile("addon/QuestRelay_Guide/Core.lua")
  QuestRelay.VERSION = version
  function QuestRelay:RefreshAll() end
  for file in io.lines("addon/QuestRelay_Guide/QuestRelay_Guide.toc") do
    if file == "Version.lua" or file == "Commands.lua" then dofile("addon/QuestRelay_Guide/" .. file) end
  end
  QuestRelay:InitDB()
  event("PLAYER_LOGIN")
  event("PLAYER_ENTERING_WORLD", true, false)
  advance(10)
end
local function receive(version, where, key)
  event("CHAT_MSG_ADDON", key or prefix, version, where or "GUILD", "Player-Realm")
end
local function contains(message, what) return message and message:find(what, 1, true) end

QuestRelayDataVersion = "5.4.3" -- planner, never the guide addon
login("0.0.99")
assert(#messages == 0 and #sends == 0, "a solo login is quiet")
SlashCmdList.QUESTRELAY("version")
assert(#messages == 1 and contains(messages[1], "0.0.99"), "/qr version must show the running addon")

guild = true
login("0.0.99")
assert(#sends == 1 and sends[1].where == "GUILD" and sends[1].prefix == prefix and sends[1].text == "0.0.99")
receive("0.0.100", "GUILD", "OtherAddon")
receive("0.0.100", "WHISPER")
receive("0.0.100", "CHANNEL")
receive("0.0.100", secret)
receive("0.0.100", "GUILD", secret)
receive(secret)
for _, v in ipairs({"0.0.99", "0.0.98", "0.0.999-alpha.1", "0.1.0-beta.12", "1.01.0",
    "1.2", "1.2.3|Hitem:1", "1.2.3\n", string.rep("1", 70) .. ".0.0"}) do receive(v) end
assert(#messages == 0, "no reminders for invalid, preview, restricted or unrelated messages")
receive("0.0.100")
receive("0.0.100")
advance(60)
assert(#messages == 1 and contains(messages[1], "0.0.100") and contains(messages[1], "0.0.99")
  and contains(messages[1], "CurseForge"), "a single actionable notice on a numeric patch increase")
login("0.0.99")
receive("0.0.100")
advance(10)
assert(#messages == 0, "remember the notice across reloads")
SlashCmdList.QUESTRELAY("version")
assert(contains(messages[1], "0.0.100"), "the command recalls a missed notice")
receive("0.1.0")
receive("0.0.101")
advance(10)
assert(#messages == 2 and contains(messages[2], "0.1.0"), "only a newer release deserves another alert")

advance(90)
for _ = 1, 20 do receive("0.0.98") end
advance(10)
assert(#sends == 2 and sends[2].text == "0.0.99", "reply once with our installed version, never relay hearsay")
for _ = 1, 20 do receive("0.0.98") end
advance(5)
assert(#sends == 2, "throttle bursts of replies")
receive("0.0.99")
advance(90)
assert(#sends == 2, "a matching reply from another peer cancels a pending response")

guild = false
event("PLAYER_GUILD_UPDATE", "player")
for _, group in ipairs({"PARTY", "RAID", "INSTANCE_CHAT"}) do
  local before = #sends
  channel = group
  event("GROUP_JOINED")
  for _ = 1, 20 do event("GROUP_ROSTER_UPDATE") end
  advance(10)
  assert(#sends == before + 1 and sends[#sends].where == group, "announce once on joining " .. group)
end
local before = #messages
receive("0.2.0", "INSTANCE_CHAT")
receive("1.0.0", "INSTANCE_CHAT")
advance(10)
assert(#messages == before + 1 and contains(messages[#messages], "1.0.0"), "report only the highest version in a burst")
SlashCmdList.QUESTRELAY("version off")
guild, channel = true, nil
login("1.0.0")
receive("1.1.0")
advance(60)
assert(#sends == 0 and #messages == 0, "opting out silences both directions across logins")
SlashCmdList.QUESTRELAY("version on")
advance(10)
assert(#sends == 1)
restricted = true
channel = "PARTY"
event("GROUP_JOINED")
advance(10)
assert(#sends == 1, "do not send in chat lockdown")
restricted = false
event("PLAYER_REGEN_ENABLED")
advance(10)
assert(#sends == 2 and sends[2].where == "PARTY")

-- Some clients allow listening even if outgoing addon messages are disabled.
C_ChatInfo.AreOutgoingAddonChatMessagesRestricted = function() return true end
login("1.0.0")
receive("1.0.1")
advance(10)
assert(#sends == 0 and #messages == 1 and contains(messages[1], "1.0.1"))

-- The planner path also works on clients with no messaging API.
QuestRelayDB = nil
C_ChatInfo, channel, guild = nil, nil, false
QuestRelayGuideAddonVersion = "1.0.1"
login("1.0.0")
assert(#messages == 1 and contains(messages[1], "1.0.1"))
login("1.0.0")
assert(#messages == 0)
local header = "QR1~Solo~12~60~1~~~~~"
local steps = "\ns1~travel~267~Hillsbrad~31~42~0~~Cross the bridge~"
assert(not QuestRelay:ImportGuideString(header .. "1.0.2"))
assert(#messages == 1 and not contains(messages[1], "1.0.2"), "a broken import must not trigger an update")
assert(QuestRelay:ImportGuideString(header .. "1.0.2" .. steps))
assert(#messages == 3 and contains(messages[3], "1.0.2"))
local progress = QuestRelay:State()
assert(QuestRelay:ImportGuideString(header .. "1.0.3" .. steps))
assert(QuestRelay:State() == progress, "a different version hint must not reset a guide")
login("1.0.3")
SlashCmdList.QUESTRELAY("version")
assert(#messages == 1 and not contains(messages[1], "CurseForge"), "an installed update clears the prompt")
print("Addon version notices passed")
