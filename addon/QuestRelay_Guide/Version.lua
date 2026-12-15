-- WoW cannot poll a release feed. Compare with the guide addon's version in
-- planner exports and with copies actually running in our group or guild.
local prefix = "QuestRelayVer"
local channels = { "GUILD", "PARTY", "RAID", "INSTANCE_CHAT" }
local registered, joined, pending, lastSent = false, {}, {}, {}
local newestPeer

-- Only accept canonical release numbers. Never print free text from a peer.
local function releaseRank(value)
  if type(value) ~= "string" or #value > 14 then return end
  local a, b, c = value:match("^(%d+)%.(%d+)%.(%d+)$")
  if not a or #a > 4 or #b > 4 or #c > 4 then return end
  a, b, c = tonumber(a), tonumber(b), tonumber(c)
  if a .. "." .. b .. "." .. c ~= value then return end
  return (a * 10000 + b) * 10000 + c
end

local installed = releaseRank(QuestRelay.VERSION)
local function notice(version)
  QuestRelay:Print("Newer addon version |cffffffff" .. version .. "|r detected. You have " .. QuestRelay.VERSION ..
    ". Check CurseForge or use Install / update addon in the latest Quest Relay app.")
end

function QuestRelay:ObserveAddonVersion(version)
  if not installed or QuestRelayDB.versionChecksOff then return end
  local rank = releaseRank(version)
  if not rank or rank <= installed or rank <= (releaseRank(QuestRelayDB.newerAddonVersion) or 0) then return end
  QuestRelayDB.newerAddonVersion = version
  notice(version)
end

-- Guild and party replies often arrive together. Show only the newest one.
local function queueNotice(version, rank)
  if rank <= (releaseRank(QuestRelayDB.newerAddonVersion) or 0) then return end
  if not newestPeer then
    C_Timer.After(4, function()
      QuestRelay:ObserveAddonVersion(newestPeer)
      newestPeer = nil
    end)
  end
  if rank > (releaseRank(newestPeer) or 0) then newestPeer = version end
end

local function sendingRestricted()
  return C_ChatInfo and (
    (C_ChatInfo.InChatMessagingLockdown and C_ChatInfo.InChatMessagingLockdown()) or
    (C_ChatInfo.AreOutgoingAddonChatMessagesRestricted and C_ChatInfo.AreOutgoingAddonChatMessagesRestricted()))
end

local function groupChannel()
  if not IsInGroup or not IsInGroup() then return end
  if LE_PARTY_CATEGORY_INSTANCE and IsInGroup(LE_PARTY_CATEGORY_INSTANCE) then return "INSTANCE_CHAT" end
  if IsInRaid and IsInRaid() then return "RAID" end
  return "PARTY"
end

local function member(channel)
  if channel == "GUILD" then return IsInGuild and IsInGuild() end
  return channel and channel == groupChannel()
end

-- Jitter responses so hearing an equal or newer copy can cancel our reply.
-- A late joiner can still get a response after the per-channel cooldown.
local function announce(channel)
  if pending[channel] then return end
  local wait = math.max(0, (lastSent[channel] or -30) + 30 - GetTime())
  local token = {}
  pending[channel] = token
  C_Timer.After(wait + 1 + math.random() * 2, function()
    if pending[channel] ~= token then return end
    pending[channel] = nil
    if QuestRelayDB.versionChecksOff or sendingRestricted() or not member(channel) then
      joined[channel] = nil
      return
    end
    lastSent[channel] = GetTime()
    local send = C_ChatInfo and C_ChatInfo.SendAddonMessage or SendAddonMessage
    -- Only send our own version. No requests, names, guide data or forwarded reports.
    pcall(send, prefix, QuestRelay.VERSION, channel)
  end)
end

local function refreshChannels()
  if not registered or QuestRelayDB.versionChecksOff or sendingRestricted() then return end
  local group = groupChannel()
  for _, channel in ipairs(channels) do
    if channel == group or (channel == "GUILD" and member(channel)) then
      if not joined[channel] then announce(channel) end
      joined[channel] = true
    else
      joined[channel], pending[channel] = nil, nil
    end
  end
end

local function start()
  if QuestRelayDB.versionChecksOff or not installed then return end
  QuestRelay:ObserveAddonVersion(QuestRelayGuideAddonVersion)
  local register = C_ChatInfo and C_ChatInfo.RegisterAddonMessagePrefix or RegisterAddonMessagePrefix
  if not registered and register and C_Timer and C_Timer.After then
    local ok, result = pcall(register, prefix)
    -- Classic returns a boolean. Forever returns Success (0) or DuplicatePrefix (1).
    registered = ok and (result == true or result == 0 or result == 1)
  end
  refreshChannels()
end

function QuestRelay:VersionCommand(option)
  if option == "off" then
    QuestRelayDB.versionChecksOff = true
    joined, pending, newestPeer = {}, {}, nil
    self:Print("Addon update checks are off for this account. Use /qr version on to enable them.")
  elseif option == "on" then
    QuestRelayDB.versionChecksOff = nil
    self:Print("Addon update checks are on for this account.")
    start()
  elseif option ~= "" then
    self:Print("Use /qr version, /qr version on or /qr version off.")
  elseif QuestRelayDB.versionChecksOff or not installed then
    self:Print("Addon " .. self.VERSION .. ". Update checks are off.")
  elseif (releaseRank(QuestRelayDB.newerAddonVersion) or 0) > installed then
    notice(QuestRelayDB.newerAddonVersion)
  else
    self:Print("Addon " .. self.VERSION .. ". No newer version seen.")
  end
end

local frame = CreateFrame("Frame")
for _, event in ipairs({ "PLAYER_LOGIN", "PLAYER_ENTERING_WORLD", "PLAYER_GUILD_UPDATE",
    "GROUP_JOINED", "GROUP_ROSTER_UPDATE", "PLAYER_REGEN_ENABLED", "CHAT_MSG_ADDON" }) do
  frame:RegisterEvent(event)
end
frame:SetScript("OnEvent", function(_, event, key, text, channel)
  if event == "PLAYER_LOGIN" then
    start()
  elseif event == "CHAT_MSG_ADDON" then
    if not registered or QuestRelayDB.versionChecksOff then return end
    if issecretvalue and (issecretvalue(key) or issecretvalue(text) or issecretvalue(channel)) then return end
    if key ~= prefix or not member(channel) then return end
    local rank = releaseRank(text)
    if not rank then return end
    if rank < installed then
      if not sendingRestricted() then announce(channel) end
    else
      pending[channel] = nil
      if rank > installed then queueNotice(text, rank) end
    end
  else
    refreshChannels()
  end
end)
