-- Quest Relay guide addon: slash commands and guide import/export.

local function clean(value)
  if value == nil then return "" end
  value = tostring(value)
  value = value:gsub("[~\r\n]+", " ")
  return value
end

local function escapeName(name)
  return (name:gsub("([%%,:~\r\n])", function(c) return string.format("%%%02x", c:byte()) end))
end

local function unescapeName(name)
  return (name:gsub("%%(%x%x)", function(hex) return string.char(tonumber(hex, 16)) end))
end

local function decodeLanding(field)
  if not field or field == "" then return end
  local zone, map, x, y = field:match("^(%d+):(%d+):(%d+%.?%d*):(%d+%.?%d*)$")
  local p = {zone=tonumber(zone),mapID=tonumber(map),x=tonumber(x),y=tonumber(y)}
  if QuestRelay:IsValidTransportLanding(p) then return p end
end

local function validReputationTarget(faction, points, name)
  return type(faction) == "number" and faction > 0 and faction <= 9007199254740991 and faction == math.floor(faction)
    and type(points) == "number" and points >= -42000 and points <= 42999 and points == math.floor(points)
    and type(name) == "string" and name:find("%S")
end

-- LibDeflate registers itself with LibStub. Keep the global fallback for safety.
local function getDeflate()
  local lib = LibStub and LibStub("LibDeflate", true)
  return lib or LibDeflate
end

-- Preserve empty fields, including those at the end of a row.
local function splitFields(line, separator)
  local fields = {}
  local start = 1
  while true do
    local position = line:find(separator or "~", start, true)
    if not position then
      fields[#fields + 1] = line:sub(start)
      return fields
    end
    fields[#fields + 1] = line:sub(start, position - 1)
    start = position + 1
  end
end

local function validKillGroups(groups)
  if type(groups) ~= "table" or #groups == 0 then return false end
  local seen = {}
  for i = 1, #groups do
    local group = groups[i]
    if type(group) ~= "table" or type(group.repPerKill) ~= "number"
        or not (group.repPerKill > 0 and group.repPerKill < math.huge)
        or type(group.npcs) ~= "table" or #group.npcs == 0 then return false end
    for j = 1, #group.npcs do
      local npc = group.npcs[j]
      if type(npc) ~= "number" or npc < 1 or npc > 9007199254740991 or npc ~= math.floor(npc)
          or seen[npc] then return false end
      seen[npc] = true
    end
  end
  return true
end

local function encodeKillGroups(groups)
  if not validKillGroups(groups) then return "" end
  local result = {}
  for _, group in ipairs(groups) do
    local rate = tostring(group.repPerKill)
    if tonumber(rate) ~= group.repPerKill then rate = string.format("%.17g", group.repPerKill) end
    local parts = {rate}
    for _, npc in ipairs(group.npcs) do parts[#parts + 1] = string.format("%.0f", npc) end
    result[#result + 1] = table.concat(parts, ":")
  end
  return table.concat(result, ",")
end

local function decodeKillGroups(field)
  if not field or field == "" then return nil end
  local groups = {}
  for _, encoded in ipairs(splitFields(field, ",")) do
    local parts = splitFields(encoded, ":")
    local mantissa = parts[1]:match("^(.-)[eE][+-]?%d+$") or parts[1]
    if not (mantissa:match("^%d+$") or mantissa:match("^%d+%.%d+$")) then return nil end
    local npcs = {}
    for i = 2, #parts do
      if not parts[i]:match("^%d+$") then return nil end
      npcs[#npcs + 1] = tonumber(parts[i])
    end
    groups[#groups + 1] = {repPerKill = tonumber(parts[1]), npcs = npcs}
  end
  if validKillGroups(groups) then return groups end
end

local function walkField(self, value)
  if value and value ~= "" and self:DecodeWalk(value) then return value end
end

local function safeInteger(value)
  return type(value) == "number" and math.abs(value) <= 9007199254740991 and value == math.floor(value)
end

local function validDungeonRewards(rewards)
  if type(rewards) ~= "table" or #rewards == 0 then return false end
  local seen = {}
  for _, reward in ipairs(rewards) do
    if type(reward) ~= "table" or not safeInteger(reward.id) or reward.id < 1 or seen[reward.id]
        or not safeInteger(reward.xp) or reward.xp < 0 or not safeInteger(reward.money)
        or type(reward.name) ~= "string" or not reward.name:find("%S") then return false end
    seen[reward.id] = true
  end
  return true
end

local function encodeDungeonRewards(rewards)
  if not validDungeonRewards(rewards) then return "" end
  local encoded = {}
  for i, reward in ipairs(rewards) do
    encoded[i] = string.format("%.0f:%.0f:%.0f:%s", reward.id, reward.xp, reward.money, escapeName(reward.name))
  end
  return table.concat(encoded, ",")
end

local function decodeDungeonRewards(field)
  if not field or field == "" then return end
  local rewards = {}
  for i, value in ipairs(splitFields(field, ",")) do
    local id, xp, money, name = value:match("^(%d+):(%d+):(%-?%d+):(.+)$")
    if not id then return end
    rewards[i] = {id=tonumber(id), xp=tonumber(xp), money=tonumber(money), name=unescapeName(name)}
  end
  if validDungeonRewards(rewards) then return rewards end
end

-- Long single lines are slow in an EditBox; the importer ignores the breaks.
local function wrap(text, width)
  local lines = {}
  for index = 1, #text, width do
    lines[#lines + 1] = text:sub(index, index + width - 1)
  end
  return table.concat(lines, "\n")
end

local function compressedCopy(prefix, text)
  local deflate = getDeflate()
  if not (deflate and deflate.CompressDeflate and deflate.EncodeForPrint) then return end
  local ok, packed = pcall(deflate.CompressDeflate, deflate, text, { level = 1 })
  if ok and packed then return wrap(prefix .. deflate:EncodeForPrint(packed), 200) end
end

local function bundleField(rows)
  if not rows then return "" end
  local out = {}
  for _, r in ipairs(rows) do out[#out+1] = r.id .. ":" .. r.count .. (r.result and ":" .. r.result or "") end
  return table.concat(out,",")
end

local function parseBundle(field, item, target)
  if not field or field == "" then return end
  local rows, seen = {}, {}
  for piece in field:gmatch("[^,]+") do
    local id, count, result = piece:match("^(%d+):(%d+):(%d+)$")
    if not id then id, count = piece:match("^(%d+):(%d+)$") end
    id, count, result = tonumber(id), tonumber(count), tonumber(result)
    if not id or id <= 0 or id > 9007199254740991 or count <= 0 or count > 9007199254740991 or
        (result and (result <= 0 or result > 9007199254740991)) or seen[id] then return end
    seen[id], rows[#rows+1] = true, {id=id,count=count,result=result}
  end
  if rows[1] and rows[1].id == item and rows[1].count == target and bundleField(rows) == field then return rows end
end

function QuestRelay:EncodeGuideText(guide, compareItinerary, progress, previousSteps, pause)
  local header = { "QR1", clean(guide.name), tostring(guide.startLevel or 1), tostring(guide.targetLevel or 60),
    tostring(#(guide.steps or {})) }
  if not compareItinerary and (guide.plannerSnapshot or progress) then
    header[6] = guide.plannerSnapshot or ""
    header[7] = progress
    if guide.editedCopy and progress then
      local state = self:State()
      local indices = {0}
      for index, step in ipairs(guide.steps) do
        if state.current == step.id then indices[1] = index end
        if state.done[step.id] then indices[#indices + 1] = index end
      end
      header[8] = table.concat(indices, ",")
    end
  end
  if not compareItinerary and (guide.editedCopy or guide.noteMetadata or guide.stepDataVersion == 1) then
    header[6], header[7], header[8] = header[6] or "", header[7] or "", header[8] or ""
    header[9] = guide.editedCopy and "copy1" or "notes1"
  end
  local lines = { table.concat(header, "~") }
  for index, step in ipairs(guide.steps or {}) do
    if pause and index % 100 == 0 then pause("Checking", index, #guide.steps) end
    local refs = {}
    local killTargets = {}
    local shopping = step.shoppingItem
    -- Single-lot vendor stops in earlier exports lacked the bag target.
    -- Ignore only this documented enrichment when comparing with that export.
    local old = previousSteps and previousSteps[index]
    if compareItinerary and old and not old.shoppingItem and shopping and step.vendorPurchase and
        step.kind == "collect" and shopping.id == step.vendorPurchase.itemId and shopping.bagTarget == step.vendorPurchase.bagTarget and
        not shopping.bundleItems and not shopping.perObjectiveCredit then shopping = nil end
    local rep = step.reputationTarget
    for _, ref in ipairs(step.objectives or {}) do
      local name = ref.name and escapeName(ref.name)
      refs[#refs + 1] = tostring(ref.quest) .. ":" .. tostring(ref.index) .. (name and name ~= "" and ":" .. name or "")
    end
    for _, mob in ipairs(step.killTargets or {}) do
      killTargets[#killTargets + 1] = mob.npc .. ":" .. mob.count .. ":" .. escapeName(mob.name)
    end
    local npc, npcName = self:StepNpc(step)
    local fields = {
      clean(step.id),
      clean(step.kind),
      tostring(step.zone or 0),
      clean(step.zoneName),
      clean(step.x),
      clean(step.y),
      tostring(step.quest or 0),
      clean(step.questName),
      clean(step.title),
      clean(self:StepInstruction(step)),
      tostring(step.xp or 0),
      step.optional and "1" or "0",
      tostring(step.flightTo or 0),
      tostring(npc or 0),
      clean(npcName),
      tostring(step.item or 0),
      table.concat(refs, ","),
      clean(step.level),
      clean(step.minCombatLevel),
      shopping and (shopping.id .. ":" .. shopping.bagTarget .. (shopping.quantity and ":" .. shopping.quantity or "")) or "",
      clean(step.killTarget),
      table.concat(killTargets, ","),
      rep and validReputationTarget(rep.faction, rep.points, rep.name)
        and (rep.faction .. ":" .. rep.points .. ":" .. escapeName(rep.name)) or "",
      encodeKillGroups(step.killGroups),
      walkField(self, step.walkPath) or "",
      walkField(self, step.arrivalPath) or "",
      self.DecodeFarmInfo and self:DecodeFarmInfo(step.farmInfo) and step.farmInfo or "",
      step.kind == "dungeon" and encodeDungeonRewards(step.rewards) or "",
      (step.kind == "transport" or step.kind == "fly") and self:IsValidTransportLanding(step.arrival)
        and table.concat({step.arrival.zone,step.arrival.mapID,step.arrival.x,step.arrival.y}, ":") or "",
      shopping and shopping.perObjectiveCredit or "",
      step.kind == "fly" and step.quotedFare or "",
      not compareItinerary and not (step.kind == "fly" and step.quotedFare) and step.routePaymentCopper or "",
      self:DeliveryCount(step) or "",
      bundleField(self:BundleItems(step)),
      not compareItinerary and step.kind == "travel" and step.walkOnly and "1" or "",
      not compareItinerary and step.kind == "dungeon" and step.dungeonId or "",
      not compareItinerary and step.trainerLesson and table.concat({step.trainerLesson.trainerId, step.trainerLesson.spellId}, ":") or "",
      not compareItinerary and step.vendorPurchase and table.concat({step.vendorPurchase.npcId, step.vendorPurchase.itemId, step.vendorPurchase.bagTarget}, ":") or "",
      not compareItinerary and step.personalNote and ("!" .. escapeName(step.personalNote) .. "!") or "",
      step.professionProgress and table.concat({step.professionProgress.id, step.professionProgress.skill and "skill" or "cap",
        step.professionProgress.skill or step.professionProgress.cap}, ":") or "",
    }
    while #fields > 17 and fields[#fields] == "" do fields[#fields] = nil end
    lines[#lines + 1] = table.concat(fields, "~")
  end
  return table.concat(lines, "\n")
end

function QuestRelay:EncodeGuide()
  local guide = self:GetGuide()
  if not guide then return nil end
  local progress = self.GuideExportProgress and self:GuideExportProgress(guide)
  local text = self:EncodeGuideText(guide, false, progress)
  return compressedCopy("QRZ1:", text) or text
end

local function selectGuide(relay, key, imported)
  local characterKey = relay:GuidePlayerKey()
  if characterKey then
    local disk = not imported and QuestRelayGuides and QuestRelayGuides[key]
    QuestRelayDB.activeByCharacter[characterKey] = { key=key, imported=imported, libraryId=disk and disk.libraryId }
  end
end

local function unpackGuideClipboard(deflate, text, prefix)
  local encoded = text:sub(#prefix + 1):gsub("%s+", "")
  local snapshot
  if prefix == "QRZ2:" or prefix == "QRZ3:" then
    local checksum = encoded:sub(1, 8)
    if #checksum ~= 8 or checksum:find("[^0-9a-f]") or encoded:sub(9, 9) ~= ":" then return end
    local payload = encoded:sub(10)
    if deflate:Adler32(payload) ~= tonumber(checksum, 16) then return end
    if prefix == "QRZ2:" then
      -- Keep both streams for /qr export. Only inflate the playable rows.
      snapshot = prefix .. encoded
      encoded = payload:match("^([a-zA-Z0-9()]+)%.[a-zA-Z0-9()]+$")
      if not encoded then return end
    else
      encoded = payload
    end
  end
  local packed = deflate:DecodeForPrint(encoded)
  if not packed then return end
  -- Use the client's raw DEFLATE decoder when available. Earlier clients
  -- and clients that restrict this API can still use the bundled decoder.
  local method = Enum and Enum.CompressionMethod and Enum.CompressionMethod.Deflate
  if method and C_EncodingUtil and C_EncodingUtil.DecompressString then
    local ok, decoded = pcall(C_EncodingUtil.DecompressString, packed, method)
    if ok and type(decoded) == "string" then return decoded, snapshot end
  end
  local decoded, remaining = deflate:DecompressDeflate(packed)
  if (snapshot or prefix == "QRZ3:") and remaining ~= 0 then return end
  return decoded, snapshot
end

-- QRZ3 stores one copy of each walking path. Decode alternating signed
-- x/y deltas with five data bits per character (src/core/compactGuide.ts).
local function expandGuidePath(line)
  local map = line:sub(1,5)
  if map ~= "1414:" and map ~= "1415:" and map ~= "2521:" then return end
  local points, last = {}, {0,0}
  local n, scale, axis = 0, 1, 1
  for i=6,#line do
    local digit = line:byte(i) - 48
    if digit < 0 or digit > 63 or scale > 32768 or #points >= 2048 then return end
    n = n + digit % 32 * scale
    if digit >= 32 then
      scale = scale * 32
    else
      last[axis] = last[axis] + (n % 2 == 1 and -(n+1)/2 or n/2)
      if last[axis] < 0 or last[axis] > 100000 then return end
      if axis == 2 then points[#points+1] = last[1] .. "," .. last[2] end
      axis, n, scale = 3-axis, 0, 1
    end
  end
  if scale ~= 1 or axis ~= 1 or #points < 2 then return end
  return map .. table.concat(points, ";")
end

-- Titles, details and objective labels can reuse the zone, quest and NPC
-- names once each. Substitutions are literal even for names containing %.
local nameFields = {4, 8, 15}
local instructionFields = {9, 10, 17}
local function restoreNames(fields)
  local valid = true
  for _, target in ipairs(instructionFields) do
    local text = fields[target]
    if text and text:find("[\001-\003]") then
      local seen = {}
      fields[target] = text:gsub("[\001-\003]", function(token)
        local name = fields[nameFields[token:byte()]]
        if seen[token] or not name or name == "" or name:find("[\001-\003]") then
          valid = false
          return ""
        end
        seen[token] = true
        return name
      end)
    end
  end
  return valid
end

-- Restore the original QR1 rows before validation and progress matching.
-- Only previously expanded actions can be referenced. Cap the total size
-- even when many steps refer to the same long path.
local function expandGuideRows(lines, header, pause)
  local count = tonumber(header[5])
  if not count or count < 1 or count ~= math.floor(count) or count >= #lines or #lines > 1+3*count then return end
  local paths, nextId = {}
  local budget = 32 * 1024 * 1024 - #lines[1]
  for i=#lines,count+2,-1 do
    if pause and i % 50 == 0 then pause("Reading walking paths") end
    local path = expandGuidePath(lines[i])
    if not path then return end
    paths[i-count-1], lines[i] = path, nil
  end
  for i=2,count+1 do
    if pause and i % 100 == 0 then pause("Restoring",i-1,count) end
    local fields = splitFields(lines[i])
    local id = fields[1] ~= "" and fields[1] or nextId
    if not id then return end
    local number = #id <= 10 and id:match("^s(%d+)$")
    nextId = number and ("s" .. (tonumber(number) + 1)) or nil
    if #fields == 2 then
      local ref = tonumber(fields[2])
      if not ref or ref < 1 or ref >= i-1 or ref ~= math.floor(ref) then return end
      local previous = lines[ref+1]
      local separator = previous:find("~", 1, true)
      lines[i] = id .. previous:sub(separator)
    else
      if #fields < 10 or not restoreNames(fields) then return end
      fields[1] = id
      for j=25,26 do
        if fields[j] and fields[j] ~= "" then
          fields[j] = paths[tonumber(fields[j])]
          if not fields[j] then return end
        end
      end
      lines[i] = table.concat(fields, "~")
    end
    budget = budget - #lines[i] - 1
    if budget < 0 then return end
  end
  return true
end

function QuestRelay:ImportGuideString(text, pause)
  -- Lua forwards extra return values from expressions such as string.gsub.
  if type(pause) ~= "function" then pause = nil end
  if not self:GuidePlayerKey() then
    self:Print("Your character is still loading. Try importing again in a moment.")
    return false
  end
  if not text or text == "" then
    self:Print("Paste a guide string first.")
    return false
  end
  text = tostring(text):gsub("^%s+", "")
  local prefix = text:match("^QRZ[123]:") or text:match("^WAYZ1:")
  local compactSnapshot
  if prefix then
    local deflate = getDeflate()
    if not (deflate and deflate.DecodeForPrint and deflate.DecompressDeflate) then
      self:Print("The guide decompressor is missing. Reinstall the addon.")
      return false
    end
    local ok, decoded, snapshot = pcall(unpackGuideClipboard, deflate, text, prefix)
    if not ok or type(decoded) ~= "string" then
      self:Print("That guide string is damaged or incomplete.")
      return false
    end
    text, compactSnapshot = decoded, snapshot
    if pause then pause("Reading guide") end
  elseif #text > 200000 then
    self:Print("This is a very large uncompressed guide. Importing may take a moment; Write to game is faster for full guides.")
  end
  local lines = {}
  for line in tostring(text):gmatch("[^\r\n]+") do lines[#lines + 1] = line end
  if #lines == 0 then return false end
  local header = splitFields(lines[1])
  if (compactSnapshot or prefix == "QRZ3:") and (header[1] ~= "QR1" or not header[5] or (header[6] or "") ~= "") then
    self:Print("The compact guide contains an invalid route header.")
    return false
  end
  if prefix == "QRZ3:" and not expandGuideRows(lines, header, pause) then
    self:Print("That guide contains a damaged step or walking path.")
    return false
  end
  if header[1] ~= "QR1" and header[1] ~= "WAY1" then
    self:Print("That is not a Quest Relay guide string.")
    return false
  end
  if header[5] and (not header[5]:match("^%d+$") or tonumber(header[5]) ~= #lines - 1) then
    self:Print("The guide string is incomplete. Copy and paste the whole guide again.")
    return false
  end
  local name = header[2] or "Imported guide"
  local guide = {
    name = name,
    startLevel = tonumber(header[3]) or 1,
    targetLevel = tonumber(header[4]) or 60,
    plannerSnapshot = compactSnapshot or (header[6] ~= "" and header[6] or nil),
    editedCopy = header[9] == "copy1" or header[8] and header[8] ~= "" or nil,
    noteMetadata = header[9] == "notes1" or header[9] == "copy1" or nil,
    steps = {},
  }
  local seen = {}
  for index = 2, #lines do
    if pause and index % 100 == 0 then pause("Reading", index - 1, #lines - 1) end
    local fields = splitFields(lines[index])
    if #fields < 10 or fields[1] == "" or fields[2] == "" then
      self:Print("The guide contains an incomplete step.")
      return false
    elseif seen[fields[1]] then
      self:Print("The guide contains duplicate step IDs.")
      return false
    else
      seen[fields[1]] = true
      local refs = {}
      local item, target, quantity = (fields[20] or ""):match("^(%d+):(%d+):?(%d*)$")
      local deliveries = fields[2] == "reputation" and (tonumber(fields[7]) or 0) > 0 and tonumber((fields[33] or ""):match("^(%d+)$") or "")
      local perCredit = tonumber(fields[30])
      local payment = tonumber((fields[32] or ""):match("^(%d+)$") or "")
      local quote = fields[2] == "fly" and tonumber((fields[31] or ""):match("^%d+$") or "")
      item, target, quantity = tonumber(item), tonumber(target), tonumber(quantity)
      local bundleItems = parseBundle(fields[34], item, target)
      local trainer, spell = (fields[37] or ""):match("^(%d+):(%d+)$")
      local seller, itemId, bagTarget = (fields[38] or ""):match("^(%d+):(%d+):(%d+)$")
      trainer, spell = tonumber(trainer), tonumber(spell)
      seller, itemId, bagTarget = tonumber(seller), tonumber(itemId), tonumber(bagTarget)
      local professionProgress
      if fields[40] and fields[40] ~= "" then
        local id, key, target = fields[40]:match("^(%d+):(%a+):(%d+)$")
        id, target = tonumber(id), tonumber(target)
        if not id or id <= 0 or (key ~= "skill" and key ~= "cap") or target < 1 or target > 300
          or (fields[2] ~= "profession" and fields[2] ~= "train") then
          self:Print("The guide contains an invalid profession target.")
          return false
        end
        professionProgress = {id=id, [key]=target}
      end
      local dungeonId = tonumber((fields[36] or ""):match("^%d+$") or "")
      if fields[34] and fields[34] ~= "" and (not bundleItems or fields[2] ~= "use") then
        self:Print("The guide contains invalid quest box contents.")
        return false
      end
      local killTarget = tonumber((fields[21] or ""):match("^%d+$") or "")
      local killTargets = {}
      for pair in (fields[22] or ""):gmatch("[^,]+") do
        local npc, count, name = pair:match("^(%d+):(%d+):(.+)$")
        npc, count = tonumber(npc), tonumber(count)
        if npc and npc > 0 and npc <= 9007199254740991 and count > 0 and count <= 9007199254740991 then
          killTargets[#killTargets + 1] = { npc = npc, count = count, name = unescapeName(name) }
        end
      end
      local faction, points, factionName = (fields[23] or ""):match("^(%d+):(%-?%d+):(.+)$")
      faction, points = tonumber(faction), tonumber(points)
      if factionName then factionName = unescapeName(factionName) end
      for pair in (fields[17] or ""):gmatch("[^,]+") do
        local quest, objective, name = pair:match("^(%d+):(%d+):(.*)$")
        if not quest then quest, objective = pair:match("^(%d+):(%d+)$") end
        if quest and tonumber(quest) > 0 and tonumber(objective) > 0 then
          name = name and unescapeName(name)
          refs[#refs + 1] = { quest = tonumber(quest), index = tonumber(objective), name = name }
        end
      end
      guide.steps[#guide.steps + 1] = {
        id = fields[1],
        professionProgress = professionProgress,
        personalNote = fields[39] and fields[39]:sub(1,1) == "!" and fields[39]:sub(-1) == "!" and unescapeName(fields[39]:sub(2,-2)) or nil,
        dungeonId = fields[2] == "dungeon" and dungeonId and dungeonId > 0 and dungeonId or nil,
        trainerLesson = trainer and trainer > 0 and spell > 0 and {trainerId=trainer,spellId=spell} or nil,
        vendorPurchase = seller and seller > 0 and itemId > 0 and bagTarget > 0 and {npcId=seller,itemId=itemId,bagTarget=bagTarget} or nil,
        kind = fields[2],
        zone = tonumber(fields[3]) or 0,
        zoneName = fields[4],
        x = tonumber(fields[5]),
        y = tonumber(fields[6]),
        quest = tonumber(fields[7]) or 0,
        questName = fields[8],
        title = fields[9],
        detail = fields[10],
        xp = tonumber(fields[11]) or 0,
        optional = fields[12] == "1",
        routePaymentCopper = payment and payment <= 9007199254740991 and payment or nil,
        deliveryCount = deliveries and deliveries > 0 and deliveries <= 9007199254740991 and deliveries or nil,
        flightTo = tonumber(fields[13]) or 0,
        quotedFare = quote and quote < 2147483648 and quote or nil,
        npc = tonumber(fields[14]) or 0,
        npcName = fields[15] or "",
        killTarget = killTarget and killTarget > 0 and killTarget < math.huge and killTarget or nil,
        killTargets = #killTargets > 0 and killTargets or nil,
        killGroups = decodeKillGroups(fields[24]),
        walkPath = walkField(self, fields[25]),
        walkOnly = fields[2] == "travel" and fields[35] == "1" or nil,
        arrivalPath = walkField(self, fields[26]),
        farmInfo = self.DecodeFarmInfo and self:DecodeFarmInfo(fields[27]) and fields[27] or nil,
        rewards = fields[2] == "dungeon" and decodeDungeonRewards(fields[28]) or nil,
        arrival = (fields[2] == "transport" or fields[2] == "fly") and decodeLanding(fields[29]) or nil,
        reputationTarget = validReputationTarget(faction, points, factionName)
          and { faction = faction, points = points, name = factionName } or nil,
        item = tonumber(fields[16]) or 0,
        objectives = #refs > 0 and refs or nil,
        level = tonumber(fields[18]),
        minCombatLevel = tonumber(fields[19]),
        shoppingItem = item and target and item > 0 and target > 0 and { id = item, bagTarget = target, quantity = quantity, bundleItems = bundleItems,
          perObjectiveCredit = perCredit and perCredit > 0 and perCredit < math.huge and perCredit or nil } or nil,
      }
    end
  end
  if #guide.steps == 0 then
    self:Print("The guide string has no steps.")
    return false
  end
  -- Saved guides can gain walking geometry or corrected loot pins after import.
  -- Keep a fingerprint of the original clipboard text across those upgrades.
  local lib = getDeflate()
  local signature, itinerarySignature
  if lib and lib.Adler32 then
    -- Settings and another player's progress can change while every step stays the same.
    if header[6] then lines[1] = table.concat(header, "~", 1, 5) end
    local payload = table.concat(lines, "\n")
    signature = #payload .. "/" .. lib:Adler32(payload)
    local itinerary = self:EncodeGuideText(guide, true, nil, nil, pause)
    itinerarySignature = #itinerary .. "/" .. lib:Adler32(itinerary)
  end
  -- Only touch the player's library after the cancelable work is complete.
  local library = self:CharacterImports(true)
  local guides = library.guides
  local previous = guides[name]
  if not previous then
    local active = self:GetGuide()
    previous = guides[name] or (active and active == QuestRelayDB.imported[name] and active)
  end
  local same = previous and self:GuideMatchesPlayer(previous) and ((signature and signature == previous.importSignature) or
      (itinerarySignature and itinerarySignature == previous.itinerarySignature) or
      self:EncodeGuideText(previous, true) == self:EncodeGuideText(guide, true, nil, previous.steps))
  if same then
    if previous ~= guides[name] then
      -- An older account-wide import can be explicitly selected by several
      -- characters. Keep this player's marks and give them their own rows.
      previous = self:PersonalCopyOfActiveImport(previous, library)
    end
    -- Refresh metadata on matching steps while keeping the player's completion marks.
    if guide.plannerSnapshot then previous.plannerSnapshot = guide.plannerSnapshot end
    if guide.editedCopy then previous.editedCopy = true end
    if guide.noteMetadata or previous.plannerSnapshot and previous.steps then
      -- A matching legacy payload may clear the last note retained in a snapshot.
      previous.noteMetadata = true
    end
    for i, step in ipairs(guide.steps) do
      if (previous.steps[i].trainerLesson or step.trainerLesson) and guide.noteMetadata then
        previous.steps[i].routePaymentCopper = step.routePaymentCopper
      end
      previous.steps[i].professionProgress = step.professionProgress
      previous.steps[i].personalNote = step.personalNote
      previous.steps[i].dungeonId, previous.steps[i].trainerLesson, previous.steps[i].vendorPurchase =
        step.dungeonId, step.trainerLesson, step.vendorPurchase
      if step.routePaymentCopper ~= nil then previous.steps[i].routePaymentCopper = step.routePaymentCopper end
      if step.vendorPurchase and step.shoppingItem and not previous.steps[i].shoppingItem then previous.steps[i].shoppingItem = step.shoppingItem end
      if step.shoppingItem and step.shoppingItem.bundleItems then previous.steps[i].shoppingItem.bundleItems = step.shoppingItem.bundleItems end
      if step.deliveryCount then previous.steps[i].deliveryCount = step.deliveryCount end
      if step.walkOnly then previous.steps[i].walkOnly = true end
    end
    previous.importSignature = signature
    previous.itinerarySignature = itinerarySignature
  else
    guide.importSignature = signature
    guide.itinerarySignature = itinerarySignature
    guides[name] = guide
    local progress = library.progress
    local initial = { done = {}, started = time() }
    -- New edited copies may carry an explicit cursor and non-contiguous marks.
    -- A matching reimport always keeps the character's own progress above.
    local resume = header[8]
    if resume and resume ~= "" then
      local parts = splitFields(resume, ",")
      local cursor = tonumber(parts[1])
      local valid = parts[1]:match("^%d+$") and cursor <= #guide.steps
      local done = {}
      for i = 2, #parts do
        local index = parts[i]:match("^%d+$") and tonumber(parts[i])
        local step = index and guide.steps[index]
        if not step or done[step.id] then valid = false; break end
        done[step.id] = true
      end
      if valid then
        initial.done = done
        initial.current = guide.steps[cursor] and guide.steps[cursor].id
        initial.browsing = initial.current and done[initial.current] or false
        initial.resumeBrowse = initial.browsing and initial.current or nil
      end
    end
    progress[guide.id or name] = initial
  end
  selectGuide(self, name, true)
  self:RefreshAll()
  self:Print(string.format("Imported |cffffffff%s|r (%d steps).", name, #guide.steps))
  if header[10] and self.ObserveAddonVersion then self:ObserveAddonVersion(header[10]) end
  return true
end

function QuestRelay:PrintGuideList()
  local choices = self:GuideChoices()
  local active = self:GetGuide()
  local listed = false
  for _, entry in ipairs(choices) do
    if self:GuideMatchesPlayer(entry.guide) then
      if not listed then self:Print("Guides:"); listed = true end
      local character = self:GuideOwnerName(entry.guide)
      local marker = entry.guide == active and "|cffe3bc64* |r" or "  "
      self:Print(marker .. entry.label .. (character and entry.name == entry.label and (" |cff9aa4b2(" .. character .. ")|r") or ""))
    end
  end
  if not listed then self:Print("No guides. Use /qr import or write one from the app.") end
end

function QuestRelay:UseGuide(name)
  if not name or name == "" then
    self:Print("Usage: /qr use <guide name>")
    return
  end
  if not self:GuidePlayerKey() then
    self:Print("Your character is still loading. Try selecting a guide again in a moment.")
    return
  end
  local query = name:lower()
  local choices = self:GuideChoices()
  local found, identified, rank, ambiguous, other = nil, false, 0, false, 0
  for _, entry in ipairs(choices) do
    local label = entry.label:lower()
    local match = label == query and 3 or entry.name:lower() == query and 2 or label:find(query, 1, true) and 1 or 0
    if match > 0 then
      local matches, owned = self:GuideMatchesPlayer(entry.guide)
      if matches then
        if match > rank then found, identified, rank, ambiguous = entry, owned, match, false
        elseif match == rank then ambiguous = true end
      elseif match > other then other = match end
    end
  end
  if other > rank then
    self:Print("This guide belongs to another character.")
    return
  end
  if ambiguous or (found and other == rank and not identified) then
    self:Print("Several guides match. Use /qr list, then /qr use followed by the full listed name.")
    return
  end
  if not found then
    self:Print("No guide named " .. name .. ".")
    return
  end
  selectGuide(self, found.key, found.imported)
  self:RefreshAll()
  self:Print("Following |cffffffff" .. found.label .. "|r.")
end

function QuestRelay:PrintTextChunks(text)
  if not text or text == "" then
    self:Print("Nothing to print.")
    return
  end
  local chunk = 220
  for line in text:gmatch("[^\r\n]+") do
    for index = 1, #line, chunk do
      DEFAULT_CHAT_FRAME:AddMessage("|cff9dc2ff" .. line:sub(index, index + chunk - 1) .. "|r")
    end
  end
end

function QuestRelay:CreateTextWindow()
  if self.TextWindow then return end
  local frame = CreateFrame("Frame", "QuestRelayTextWindow", UIParent)
  self.TextWindow = frame
  frame:SetSize(620, 390)
  frame:SetPoint("CENTER")
  frame:SetFrameStrata("DIALOG")
  frame:SetMovable(true)
  frame:EnableMouse(true)
  frame:RegisterForDrag("LeftButton")
  frame:SetScript("OnDragStart", frame.StartMoving)
  frame:SetScript("OnDragStop", frame.StopMovingOrSizing)
  if BackdropTemplateMixin then Mixin(frame, BackdropTemplateMixin) end
  if frame.SetBackdrop then
    frame:SetBackdrop({
      bgFile = "Interface\\ChatFrame\\ChatFrameBackground",
      edgeFile = "Interface\\Tooltips\\UI-Tooltip-Border",
      tile = true,
      tileSize = 16,
      edgeSize = 12,
      insets = { left = 3, right = 3, top = 3, bottom = 3 },
    })
    frame:SetBackdropColor(0.025, 0.04, 0.075, 0.98)
    frame:SetBackdropBorderColor(0.55, 0.42, 0.18, 1)
  end

  local title = frame:CreateFontString(nil, "OVERLAY", "GameFontNormal")
  title:SetPoint("TOPLEFT", 14, -10)
  title:SetText("Quest Relay")
  frame.title = title

  local close = CreateFrame("Button", nil, frame, "UIPanelCloseButton")
  close:SetPoint("TOPRIGHT", -4, -4)
  close:SetScript("OnClick", function() frame:Hide() end)

  local hint = frame:CreateFontString(nil, "OVERLAY", "GameFontNormalSmall")
  hint:SetPoint("TOPLEFT", title, "BOTTOMLEFT", 0, -2)
  hint:SetPoint("TOPRIGHT", -14, -2)
  hint:SetJustifyH("LEFT")
  hint:SetTextColor(0.7, 0.76, 0.86)
  frame.hint = hint

  local scroll = CreateFrame("ScrollFrame", nil, frame, "UIPanelScrollFrameTemplate")
  scroll:SetPoint("TOPLEFT", 14, -62)
  scroll:SetPoint("BOTTOMRIGHT", -36, 54)
  local edit = CreateFrame("EditBox", nil, scroll)
  edit:SetMultiLine(true)
  edit:SetAutoFocus(false)
  edit:SetFontObject(ChatFontNormal)
  edit:SetWidth(540)
  edit:SetHeight(1600)
  edit:SetMaxLetters(0)
  if edit.SetTextInsets then edit:SetTextInsets(6, 6, 6, 6) end
  edit:SetScript("OnEscapePressed", function() frame:Hide() end)
  scroll:SetScrollChild(edit)
  frame.edit = edit

  local selectAll = CreateFrame("Button", nil, frame, "UIPanelButtonTemplate")
  selectAll:SetSize(150, 24)
  selectAll:SetPoint("BOTTOMLEFT", 14, 12)
  selectAll:SetText("Select all (Ctrl+C)")
  selectAll:SetScript("OnClick", function()
    edit:SetFocus()
    edit:HighlightText()
    frame.status:SetText("Text selected. Press Ctrl+C, then paste it into Quest Relay.")
  end)

  local print = CreateFrame("Button", nil, frame, "UIPanelButtonTemplate")
  print:SetSize(96, 24)
  print:SetPoint("LEFT", selectAll, "RIGHT", 6, 0)
  print:SetText("Print to chat")
  print:SetScript("OnClick", function() QuestRelay:PrintTextChunks(edit:GetText()) end)

  local refresh = CreateFrame("Button", nil, frame, "UIPanelButtonTemplate")
  refresh:SetSize(78, 24)
  refresh:SetPoint("LEFT", print, "RIGHT", 6, 0)
  refresh:SetText("Refresh")
  refresh:SetScript("OnClick", function()
    if frame.refresh then
      local text, reason = frame.refresh()
      edit:SetText(text or "")
      if not text then
        frame.status:SetText(reason or "Could not refresh. Try again.")
        return
      end
      edit:SetFocus()
      edit:HighlightText()
      frame.status:SetText("Refreshed and selected. Press Ctrl+C.")
    end
  end)
  frame.refreshButton = refresh

  local closeButton = CreateFrame("Button", nil, frame, "UIPanelButtonTemplate")
  closeButton:SetSize(64, 24)
  closeButton:SetPoint("BOTTOMRIGHT", -14, 12)
  closeButton:SetText("Close")
  closeButton:SetScript("OnClick", function() frame:Hide() end)

  local status = frame:CreateFontString(nil, "OVERLAY", "GameFontNormalSmall")
  status:SetPoint("BOTTOMLEFT", selectAll, "TOPLEFT", 0, 7)
  status:SetTextColor(0.6, 0.85, 0.7)
  frame.status = status

  frame:SetScript("OnShow", function()
    edit:SetFocus()
    edit:HighlightText()
  end)
  frame:Hide()
end

function QuestRelay:ShowTextWindow(title, text, hint, refresh)
  self:CreateTextWindow()
  local frame = self.TextWindow
  frame.title:SetText(title or "Quest Relay")
  frame.hint:SetText(hint or "")
  frame.edit:SetText(text or "")
  frame.refresh = refresh
  if refresh then
    frame.refreshButton:Show()
  else
    frame.refreshButton:Hide()
  end
  frame.status:SetText("Text is selected. Press Ctrl+C, then paste it into Quest Relay.")
  frame:Show()
  frame.edit:SetFocus()
  frame.edit:HighlightText()
end

local function profileCopy(json)
  if not json or json == "" then return nil, "Could not build the profile yet. Log in completely and try again." end
  local text = compressedCopy("QRPZ1:", json)
  if not text then return nil, "Could not compress the profile. Check the Quest Relay addon installation." end
  return text
end

function QuestRelay:ShowProfileWindow()
  local function currentCopy() return profileCopy(self:ProfileJSON()) end
  local text, reason = currentCopy()
  if not text then self:Print(reason) return end
  self:ShowTextWindow(
    "Character profile",
    text,
    "Paste this on the Addon page under Character profile. Visit dry outdoor ground once to record usable mounts.",
    currentCopy
  )
end

function QuestRelay:PrintProfile()
  local text, reason = profileCopy(self:UpdateProfile())
  if not text then self:Print(reason) return end
  self:Print("Profile string follows. Copy all lines into the app's Character profile field.")
  self:PrintTextChunks(text)
end

function QuestRelay:ShowExportWindow()
  local text = self:EncodeGuide()
  if not text then
    self:Print("No guide loaded. Write a guide from the app first.")
    return
  end
  self:ShowTextWindow(
    "Guide export",
    text,
    "In Quest Relay, open My guides and choose Import from addon. This share includes your progress and any saved character and route settings. In WoW, use /qr import.",
    function() return QuestRelay:EncodeGuide() end
  )
end

-- A piece is only accepted after its own checksum passes. Keep good pieces
-- when a paste is truncated, repeated, or belongs to another guide.
local function receivePart(parts, text)
  text = text:gsub("%s+", "")
  local id, index, count, checksum, start = text:match("^QRC1:(%x+):(%d+):(%d+):(%x+):()")
  index, count = tonumber(index), tonumber(count)
  local lib = getDeflate()
  if not (id and #id == 8 and #checksum == 8 and index >= 1 and index <= count and count <= 1500
      and start <= #text and #text - start < 48000 and lib and lib.Adler32) then
    return "Incomplete part. Copy and paste that part again."
  end
  local body = text:sub(start)
  if lib:Adler32(body) ~= tonumber(checksum, 16) then
    return "Damaged part " .. index .. ". Copy and paste it again."
  end
  if parts.id and (parts.id ~= id or parts.count ~= count) then
    return "Different guide. Press Clear to start over."
  end
  if index == #parts + 1 then
    parts.id, parts.count = id, count
    parts[index] = body
  end
  if #parts < count then
    return ("Received %d of %d parts. Paste part %d."):format(#parts, count, #parts + 1)
  end
  local complete = table.concat(parts)
  if lib:Adler32(complete) ~= tonumber(id, 16) or not complete:match("^QRZ[123]:") then
    return "Parts do not match. Press Clear and start again."
  end
  return ("All %d parts received. Press Import."):format(count), complete
end

function QuestRelay:CreateImportFrame()
  if self.ImportFrame then return end
  local frame = CreateFrame("Frame", "QuestRelayImportFrame", UIParent)
  self.ImportFrame = frame
  frame:SetSize(560, 190)
  frame:SetPoint("CENTER")
  frame:SetFrameStrata("DIALOG")
  frame:SetMovable(true)
  frame:EnableMouse(true)
  frame:RegisterForDrag("LeftButton")
  frame:SetScript("OnDragStart", frame.StartMoving)
  frame:SetScript("OnDragStop", frame.StopMovingOrSizing)
  if BackdropTemplateMixin then Mixin(frame, BackdropTemplateMixin) end
  if frame.SetBackdrop then
    frame:SetBackdrop({
      bgFile = "Interface\\ChatFrame\\ChatFrameBackground",
      edgeFile = "Interface\\Tooltips\\UI-Tooltip-Border",
      tile = true,
      tileSize = 16,
      edgeSize = 12,
      insets = { left = 3, right = 3, top = 3, bottom = 3 },
    })
    frame:SetBackdropColor(0.025, 0.04, 0.075, 0.98)
    frame:SetBackdropBorderColor(0.55, 0.42, 0.18, 1)
  end

  local title = frame:CreateFontString(nil, "OVERLAY", "GameFontNormal")
  title:SetPoint("TOPLEFT", 14, -10)
  title:SetText("Import a Quest Relay guide")

  local hint = frame:CreateFontString(nil, "OVERLAY", "GameFontNormalSmall")
  hint:SetPoint("TOPLEFT", 14, -26)
  hint:SetPoint("TOPRIGHT", -14, -26)
  hint:SetJustifyH("LEFT")
  hint:SetTextColor(0.6, 0.66, 0.76)
  local pasteHint = "Paste the guide string or its numbered parts here. Press Import when ready."
  hint:SetText(pasteHint)

  local close = CreateFrame("Button", nil, frame, "UIPanelCloseButton")
  close:SetPoint("TOPRIGHT", -4, -4)

  local scroll = CreateFrame("ScrollFrame", nil, frame, "UIPanelScrollFrameTemplate")
  scroll:SetPoint("TOPLEFT", 14, -62)
  scroll:SetPoint("BOTTOMRIGHT", -36, 54)
  local edit = CreateFrame("EditBox", nil, scroll)
  edit:SetMultiLine(true)
  edit:SetAutoFocus(true)
  if ChatFontNormal then edit:SetFontObject(ChatFontNormal) else edit:SetFontObject(GameFontNormal) end
  edit:SetWidth(500)
  edit:SetHeight(68)
  edit:SetMaxLetters(0)
  if edit.SetMaxBytes then edit:SetMaxBytes(1) end
  if edit.SetTextInsets then edit:SetTextInsets(6, 6, 6, 6) end
  scroll:SetScrollChild(edit)
  frame.edit = edit
  frame.scroll = scroll

  local status = frame:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  status:SetPoint("TOPLEFT", 18, -76)
  status:SetPoint("TOPRIGHT", -18, -76)
  status:SetJustifyH("LEFT")
  frame.status = status
  local chunks, parts, chars, blocks = {}, {}, {}, {}
  local lastSize, bulkPart
  local function finishPaste()
    frame:SetScript("OnUpdate", nil)
    edit:SetScript("OnUpdate", nil)
    blocks[#blocks + 1] = table.concat(chars)
    local text = table.concat(blocks):gsub("^%s+", "")
    chars, blocks, bulkPart = {}, {}, nil
    edit:SetText("")
    if text == "" then return end
    if text:sub(1,5) == "QRC1:" then
      local message, complete = receivePart(parts, text)
      chunks = {complete}
      status:SetText(message)
    elseif parts.id and not text:match("^QRZ[123]:") then
      status:SetText("Expected a numbered part. Press Clear to start over.")
    else
      parts, chunks = {}, {text}
      status:SetText(("Received %d characters. Press Import."):format(#text))
    end
  end
  -- OnTextChanged can fire only after the entire paste. OnChar still delivers
  -- every character with a one-byte edit box, avoiding native text layout.
  local function waitForPaste()
    local size = #blocks * 1024 + #chars
    if lastSize == size then finishPaste() else lastSize = size end
  end
  edit:SetScript("OnChar", function(box, char)
    if not chars[1] and not blocks[1] then
      frame:SetScript("OnUpdate", nil)
      lastSize = nil
      box:SetScript("OnUpdate", waitForPaste)
    end
    chars[#chars + 1] = char
    if #chars == 1024 then
      blocks[#blocks + 1] = table.concat(chars)
      chars = {}
    end
  end)
  -- Also handle clients and paste tools that insert text in bulk.
  edit:SetScript("OnTextChanged", function(box)
    if chars[1] or (blocks[1] and not bulkPart) or box:GetNumLetters() == 0 then return end
    local text = box:GetText()
    if bulkPart or text:match("^%s*QRC1:") then
      -- Even a very short final part needs its header and checksum checked.
      bulkPart, lastSize = true, nil
      blocks[#blocks + 1] = text
      box:SetText("")
      box:SetScript("OnUpdate", waitForPaste)
      return
    end
    if #text < 512 then return end
    chunks[#chunks + 1] = text
    box:SetText("")
    status:SetText("Guide text received. Press Import.")
  end)
  local function clearPaste()
    chunks, parts, chars, blocks, bulkPart = {}, {}, {}, {}, nil
    frame:SetScript("OnUpdate", nil)
    edit:SetScript("OnUpdate", nil)
    edit:SetText("")
    status:SetText("")
    scroll:SetVerticalScroll(0)
  end
  local function closeDialog()
    clearPaste()
    frame:Hide()
  end
  edit:SetScript("OnKeyDown", function(_, key)
    if not chunks[1] or chars[1] or blocks[1] or parts.id then return end
    local paste = key == "V" and ((IsControlKeyDown and IsControlKeyDown()) or (IsMetaKeyDown and IsMetaKeyDown()))
    if paste or (key == "INSERT" and IsShiftKeyDown and IsShiftKeyDown()) then clearPaste() end
  end)
  edit:SetScript("OnEscapePressed", closeDialog)
  close:SetScript("OnClick", closeDialog)

  local import = CreateFrame("Button", nil, frame, "UIPanelButtonTemplate")
  import:SetSize(100, 24)
  import:SetPoint("BOTTOMRIGHT", -14, 12)
  import:SetText("Import")
  import:SetScript("OnClick", function()
    if chars[1] or blocks[1] then finishPaste() end
    if frame:GetScript("OnUpdate") then return end
    if parts.id and not chunks[1] then
      if #parts < parts.count then status:SetText(("Paste part %d of %d first."):format(#parts + 1, parts.count)) end
      return
    end
    chunks[#chunks + 1] = edit:GetText()
    local text = table.concat(chunks)
    chunks[#chunks] = nil
    if text == "" then status:SetText("Paste a guide string first.") return end
    local function finish(success)
      frame:SetScript("OnUpdate", nil)
      if success then closeDialog()
      else status:SetText(("Import failed. %d characters kept. Retry or paste a new string."):format(#text)) end
    end
    if #text < 32000 and not text:match("^QRZ3:") then return finish(QuestRelay:ImportGuideString(text)) end
    status:SetText("Unpacking guide...")
    local job = coroutine.create(function() return QuestRelay:ImportGuideString(text, coroutine.yield) end)
    frame:SetScript("OnUpdate", function()
      local ok, result, index, total = coroutine.resume(job)
      if not ok then
        finish(false)
        QuestRelay:Print("Could not finish reading this guide. Try copying it again.")
      elseif coroutine.status(job) == "dead" then
        finish(result)
      else
        status:SetText(index and ("%s step %d of %d"):format(result, index, total) or result)
      end
    end)
  end)

  local cancel = CreateFrame("Button", nil, frame, "UIPanelButtonTemplate")
  cancel:SetSize(100, 24)
  cancel:SetPoint("RIGHT", import, "LEFT", -8, 0)
  cancel:SetText("Cancel")
  cancel:SetScript("OnClick", closeDialog)

  local clear = CreateFrame("Button", nil, frame, "UIPanelButtonTemplate")
  clear:SetSize(80, 24)
  clear:SetPoint("BOTTOMLEFT", 14, 12)
  clear:SetText("Clear")
  clear:SetScript("OnClick", function()
    clearPaste()
    edit:SetFocus()
  end)

  frame:Hide()
end

function QuestRelay:ShowImport()
  self:CreateImportFrame()
  self.ImportFrame:Show()
  if self.ImportFrame.scroll and self.ImportFrame.scroll.SetVerticalScroll then
    self.ImportFrame.scroll:SetVerticalScroll(0)
  end
  self.ImportFrame.edit:SetFocus()
end

function QuestRelay:PrintHelp()
  self:Print("|cffe3bc64/qr version [on|off]|r show the addon version or toggle update checks for this account")
  self:Print("|cffe3bc64/qr dungeon [name]|r open the live dungeon quest checklist")
  self:Print("|cffe3bc64/qr|r show or hide the guide")
  self:Print("|cffe3bc64/qr next|r / |cffe3bc64prev|r move between steps")
  self:Print("|cffe3bc64/qr done|r mark the current step done")
  self:Print("|cffe3bc64/qr min|r minimal window")
  self:Print("|cffe3bc64/qr list|r / |cffe3bc64use <name>|r choose a guide")
  self:Print("|cffe3bc64/qr import|r paste a guide string")
  self:Print("|cffe3bc64/qr export|r open the guide export window")
  self:Print("|cffe3bc64/qr profile|r open the character profile export window")
  self:Print("|cffe3bc64/qr export chat|r / |cffe3bc64profile chat|r print to chat instead")
  self:Print("|cffe3bc64/qr compass|r show or hide the compass")
  self:Print("|cffe3bc64/qr settings|r open the addon settings window")
  self:Print("|cffe3bc64/qr tracker|r hide or show Blizzard's quest tracker")
  self:Print("|cffe3bc64/qr pins|r show or hide the numbered pins on the world map")
  self:Print("|cffe3bc64/qr route|r show or hide ground paths on the world map")
  self:Print("|cffe3bc64/qr fly|r take the guide's flight automatically at the flight master")
  self:Print("|cffe3bc64/qr auto|r accept, turn in and pick rewards automatically")
  self:Print("|cffe3bc64/qr auto status|r check automation and the open quest without changing settings")
  self:Print("Hold |cffe3bc64Shift|r while talking to a quest giver or flight master to skip automation once")
  self:Print("|cffe3bc64/qr upgrade|r prefer gear upgrades over vendor value")
  self:Print("|cffe3bc64/qr spec|r cycle the gear profile for this class")
  self:Print("|cffe3bc64/qr gear|r print the score of the item under the mouse")
  self:Print("|cffe3bc64/qr weights|r view gear weights for each spec")
  self:Print("|cffe3bc64/qr rep|r print the reputation the addon can read")
  self:Print("|cffe3bc64/qr debug|r print what the compass reads (position, bearing)")
  self:Print("|cffe3bc64/qr minimap|r reset the minimap button position")
  self:Print("|cffe3bc64/qr way|r set a waypoint to the current step")
  self:Print("|cffe3bc64/qr rejoin|r find a ground path back to the current objective")
  self:Print("|cffe3bc64/qr markers|r show or hide markers over guide NPCs")
  self:Print("|cffe3bc64/qr nameplates|r turn friendly NPC nameplates on or off")
  self:Print("|cffe3bc64/qr junk|r sell grey items automatically at vendors")
  self:Print("|cffe3bc64/qr reset|r reset this guide's progress")
end

local function setOption(key, value)
  QuestRelayDB.settings[key] = value
  local check = QuestRelay.SettingsChecks and QuestRelay.SettingsChecks[key]
  if check then check:SetChecked(value) end
end

SLASH_QUESTRELAY1 = "/qr"
SLASH_QUESTRELAY2 = "/questrelay"
SlashCmdList["QUESTRELAY"] = function(message)
  local command, rest = message:match("^(%S*)%s*(.-)$")
  command = (command or ""):lower()
  if command == "" or command == "toggle" then
    QuestRelay:ToggleUI()
  elseif command == "version" then
    QuestRelay:VersionCommand(rest:lower())
  elseif command == "show" then
    QuestRelay:ShowUI()
  elseif command == "hide" then
    QuestRelay:HideUI()
  elseif command == "next" then
    QuestRelay:Next()
  elseif command == "prev" or command == "previous" then
    QuestRelay:Prev()
  elseif command == "done" then
    QuestRelay:MarkDone()
  elseif command == "min" or command == "minimal" then
    QuestRelay:SetMinimal(not QuestRelayDB.settings.minimal)
  elseif command == "list" then
    QuestRelay:PrintGuideList()
  elseif command == "use" then
    QuestRelay:UseGuide(rest)
  elseif command == "import" then
    if rest and rest ~= "" then
      QuestRelay:ImportGuideString(rest)
    else
      QuestRelay:ShowImport()
    end
  elseif command == "export" then
    if rest == "chat" then
      local text = QuestRelay:EncodeGuide()
      if not text then
        QuestRelay:Print("No guide loaded.")
        return
      end
      QuestRelay:Print("Guide string follows. Copy all of it.")
      QuestRelay:PrintTextChunks(text)
    else
      QuestRelay:ShowExportWindow()
    end
  elseif command == "profile" then
    if rest == "chat" then
      QuestRelay:PrintProfile()
    else
      QuestRelay:ShowProfileWindow()
    end
  elseif command == "dungeon" or command == "dungeons" then
    QuestRelay:ShowDungeonChecklist(rest)
  elseif command == "skills" then
    QuestRelay:PrintSkillsDebug()
  elseif command == "compass" then
    QuestRelay:ToggleCompass()
  elseif command == "settings" or command == "config" or command == "options" then
    QuestRelay:ShowSettings()
  elseif command == "tracker" then
    QuestRelay:ToggleBlizzardTracker()
  elseif command == "pins" then
    setOption("mapPins", not QuestRelayDB.settings.mapPins)
    QuestRelay.lastWaypoint = nil
    QuestRelay:RefreshAll()
    QuestRelay:Print(QuestRelayDB.settings.mapPins and "Map pins on." or "Map pins off.")
  elseif command == "route" then
    setOption("mapRoute", QuestRelayDB.settings.mapRoute == false)
    QuestRelay:RefreshMapPins()
    QuestRelay:Print(QuestRelayDB.settings.mapRoute ~= false and "World-map ground paths on." or "World-map ground paths off.")
  elseif command == "fly" or command == "autofly" then
    setOption("autoFly", QuestRelayDB.settings.autoFly ~= true)
    QuestRelay:Print(QuestRelayDB.settings.autoFly == true and "Automatic flight on." or "Automatic flight off.")
  elseif command == "auto" and rest:lower() == "status" then
    QuestRelay:PrintQuestAutomationStatus()
  elseif command == "auto" then
    local on = not (QuestRelayDB.settings.autoAccept == true
      and QuestRelayDB.settings.autoTurnIn == true
      and QuestRelayDB.settings.autoReward == true)
    setOption("autoAccept", on)
    setOption("autoTurnIn", on)
    setOption("autoReward", on)
    if QuestRelay.RefreshOpenRewards then QuestRelay.RefreshOpenRewards() end
    QuestRelay:Print(on and "Quest automation on." or "Quest automation off.")
  elseif command == "upgrade" then
    setOption("autoUpgrade", QuestRelayDB.settings.autoUpgrade ~= true)
    if QuestRelay.RefreshOpenRewards then QuestRelay.RefreshOpenRewards() end
    QuestRelay:Print(QuestRelayDB.settings.autoUpgrade == true and "Gear upgrades preferred." or "Vendor value preferred.")
  elseif command == "spec" then
    local specs = QuestRelay.ClassSpecs and QuestRelay:ClassSpecs() or {}
    if #specs <= 1 then
      QuestRelay:Print("No spec profiles for this class.")
      return
    end
    local nextSpec = QuestRelay:NextSpec()
    if nextSpec then
      if QuestRelay.RefreshOpenRewards then QuestRelay.RefreshOpenRewards() end
      QuestRelay:Print("Gear spec: " .. nextSpec.label)
    end
  elseif command == "weights" then
    if rest:lower() == "list" then QuestRelay:PrintWeightScales()
    else QuestRelay:ShowWeights() end
  elseif command == "gear" then
    local link, name, itemLevel, equipLoc, equipped, warning = QuestRelay:HoveredGear()
    if not link then
      QuestRelay:Print("Hover an item first.")
      return
    end
    local sheet, wornSlot = {}
    if equipped then
      local _, slot = QuestRelay:IsEquipped(link, GameTooltip)
      if not slot then QuestRelay:Print(name .. ": Equipped.") return end
      wornSlot = slot
    end
    local gain, share, estimated, pending, slot, score = QuestRelay:ItemUpgrade(link, nil, wornSlot, sheet)
    if not gain then
      if sheet.lostMutilate then QuestRelay:Print("Assassination requires two daggers for Mutilate.")
      elseif pending then QuestRelay:Print("Waiting for item data.")
      else QuestRelay:Print("No available equipment slot for this item.") end
      return
    end
    local label = tostring(slot or _G[equipLoc] or equipLoc)
    local level = itemLevel and itemLevel > 0 and tostring(itemLevel) or "?"
    if sheet.unscoredItem and score == 0 then
      local position = equipped and ("Equipped, " .. label .. ", ilvl " .. level .. ". ") or ""
      QuestRelay:Print(name .. ": " .. position .. "This item's special effect isn't scored." .. (warning and " " .. warning or ""))
      return
    end
    if sheet.unscoredSwap then
      local reason = "Some special effects are not scored."
      warning = warning and (warning .. " " .. reason) or reason
    end
    local scoreText = QuestRelay:GearScoreText(score, sheet.scoreEstimated)
    if equipped then
      QuestRelay:Print(string.format("%s: Equipped, %s, ilvl %s, score %s%s", name, label, level, scoreText,
        warning and ". " .. warning or ""))
      return
    end
    local change = QuestRelay:GearChangeText(gain, share, estimated)
    if share then change = string.format("%s (%s)", QuestRelay:GearChangeText(gain, nil, estimated), change) end
    QuestRelay:Print(string.format("%s: %s, ilvl %s, swap score %s, gain %s%s",
      tostring(name), label, level, scoreText, change, warning and ". " .. warning or ""))
  elseif command == "rep" or command == "reputation" then
    local reputations = QuestRelay:Reputations()
    QuestRelay:Print(string.format("Reputation: %d factions read.", #reputations))
    for index = 1, math.min(6, #reputations) do
      local reputation = reputations[index]
      QuestRelay:Print(string.format("%s: standing %d, %d/%d", reputation.name, reputation.standing, reputation.value, reputation.max))
    end
  elseif command == "debug" then
    QuestRelay:PrintDebug()
  elseif command == "minimap" then
    QuestRelay:ResetMinimapButton()
  elseif command == "rejoin" then
    QuestRelay:RejoinRoute()
  elseif command == "way" or command == "waypoint" then
    QuestRelay:RestoreStepWaypoint()
  elseif command == "reset" then
    QuestRelay:ResetProgress()
  elseif command == "markers" then
    local on = QuestRelayDB.settings.npcMarkers == false
    setOption("npcMarkers", on)
    QuestRelay:RefreshNpcMarkers()
    QuestRelay:Print("Guide NPC markers " .. (on and "on" or "off") .. ".")
    if on and GetCVar and GetCVar("nameplateShowFriends") ~= "1" then
      QuestRelay:Print("Friendly NPC nameplates are off; markers still show on your target. Type /qr nameplates to turn them on.")
    end
  elseif command == "nameplates" then
    local turnOn = not (GetCVar and GetCVar("nameplateShowFriends") == "1")
    if SetCVar then
      pcall(SetCVar, "nameplateShowFriends", turnOn and "1" or "0")
      pcall(SetCVar, "nameplateShowFriendlyNPCs", turnOn and "1" or "0")
    end
    QuestRelay:RefreshNpcMarkers()
    QuestRelay:Print("Friendly NPC nameplates " .. (turnOn and "on" or "off") .. ".")
  elseif command == "junk" then
    local on = QuestRelayDB.settings.autoSellJunk ~= true
    setOption("autoSellJunk", on)
    QuestRelay:Print("Auto-sell junk " .. (on and "on" or "off") .. ".")
  elseif command == "help" then
    QuestRelay:PrintHelp()
  else
    QuestRelay:Print("Unknown command. Try /qr help.")
  end
end
