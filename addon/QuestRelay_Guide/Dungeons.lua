-- The checklist reads the live character. Opening it never selects a guide step.
local data = QuestRelay.DungeonData
local order = {["In quest log"]=1, ["Pick up"]=2, ["Locked"]=3, ["Turned in"]=4}
local function matches(mask, id)
  return not mask or not id or id < 1 or math.floor(mask / 2^(id - 1)) % 2 == 1
end
-- The client stores the two Skyborne races in bits 32 and 33 of a quest race mask.
local raceMaskSlots = {[95]=33, [96]=34}
local function questName(id) return data.names[id] or ("Quest " .. id) end

local abbreviations = {
  ["Ragefire Chasm"]={"rfc"}, ["Wailing Caverns"]={"wc"}, ["The Deadmines"]={"dm","vc"},
  ["Blackfathom Deeps"]={"bfd"}, ["Shadowfang Keep"]={"sfk"}, ["The Stockade"]={"stocks"},
  ["Razorfen Kraul"]={"rfk"}, ["Razorfen Downs"]={"rfd"},
  ["Scarlet Monastery Graveyard"]={"sm","smgy"}, ["Scarlet Monastery Library"]={"sm","smlib"},
  ["Scarlet Monastery Armory"]={"sm","smarm"}, ["Scarlet Monastery Cathedral"]={"sm","smcath"},
  ["Zul'Farrak"]={"zf"}, ["The Temple of Atal'Hakkar"]={"st"}, ["Blackrock Depths"]={"brd"},
  ["Dire Maul East"]={"dm","dme"}, ["Dire Maul North"]={"dm","dmn"}, ["Dire Maul West"]={"dm","dmw"},
  ["Blackrock Spire"]={"lbrs","ubrs"},
}
local function searchKey(text)
  return (text:lower():gsub("[%s%p]", ""))
end
local catalog, terms = {}, {}
for name in pairs(data.dungeons) do
  catalog[#catalog+1] = name
  terms[name] = {searchKey(name)}
end
for alias,name in pairs(data.aliases) do
  if terms[name] then table.insert(terms[name],searchKey(alias)) end
end
table.sort(catalog,function(a,b)
  local first, second = data.dungeons[a].level, data.dungeons[b].level
  if first == second then return a < b end
  return first < second
end)

local function matchingDungeons(text)
  local query = searchKey(text or "")
  local browse = not text or not text:find("%S")
  local names, exact = {}, {}
  for _,name in ipairs(catalog) do
    local found, full = browse, false
    if query ~= "" then
      for _,term in ipairs(terms[name]) do
        if term:find(query,1,true) then found = true end
        if term == query then full = true end
      end
      for _,abbr in ipairs(abbreviations[name] or {}) do
        if abbr == query then full = true end
      end
    end
    if full then exact[#exact+1] = name end
    if found or full then names[#names+1] = name end
  end
  if #exact > 0 then return exact, #exact == 1 and exact[1] or nil end
  return names
end

function QuestRelay:SearchDungeons(text)
  local names = matchingDungeons(text)
  return names
end

function QuestRelay:FindDungeon(query)
  if not query or not query:find("%S") then return end
  local names, exact = matchingDungeons(query)
  if exact then return exact end
  if #names == 1 then return names[1] end
end

local function liveCharacter(self)
  local c = { race=self:RaceID(), class=self:ClassID(), side=UnitFactionGroup("player"),
    level=UnitLevel("player"), zone=GetRealZoneText and GetRealZoneText(), held={}, failed={}, done={}, skills={}, skillCaps={}, rep={}, bags={} }
  c.instance, c.north, c.west = self:PlayerWorldPos()
  local flag = C_QuestLog and C_QuestLog.IsQuestFlaggedCompleted or IsQuestFlaggedCompleted
  if flag then
    setmetatable(c.done, {__index=function(t,id)
      local v = flag(id) and true or false
      rawset(t,id,v)
      return v
    end})
  else
    for _,id in ipairs(self:CompletedQuestIds()) do c.done[id] = true end
  end
  for i = 1,self:QuestLogCount() do
    local q = self:QuestLogInfo(i)
    if q and not q.isHeader and q.questID then
      c.held[q.questID] = true
      if self:QuestFailed(q, i) then c.failed[q.questID] = true end
    end
  end
  if C_QuestLog and C_QuestLog.IsOnQuest then
    setmetatable(c.held, {__index=function(t,id)
      local v = C_QuestLog.IsOnQuest(id) and true or false
      rawset(t,id,v)
      return v
    end})
  end
  -- Some clients open skill or reputation headers while reading them. Consult
  -- each list only if a quest in this dungeon actually has that requirement.
  setmetatable(c.skills, {__index=function(t,id)
    setmetatable(t,nil)
    for _,p in ipairs(self:Professions()) do
      t[p.name]=p.skill
      c.skillCaps[p.name]=p.max
    end
    return t[id]
  end})
  setmetatable(c.rep, {__index=function(t,id)
    local value=self:LiveFactionStanding(id)
    rawset(t,id,value)
    return value
  end})
  setmetatable(c.bags, {__index=function(t,id)
    local count=self:BagItemCount(id)
    rawset(t,id,count)
    return count
  end})
  return c
end

local function blocked(q, c)
  if c.level < q.min then return "Requires level " .. q.min end
  if q.max and c.level > q.max then return "Available through level " .. q.max end
  for _,id in ipairs(q.conflicts or {}) do
    if c.done[id] then return "Closed by " .. questName(id) end
  end
  for _,id in ipairs(q.held or {}) do
    if c.held[id] then return "Conflicts with " .. questName(id) end
  end
  if q.parent and (not c.held[q.parent] or (c.failed and c.failed[q.parent])) then return "Keep in your log: " .. questName(q.parent) end
  if q.afterStarting and not (c.held[q.afterStarting] or c.done[q.afterStarting]) then
    return "Start " .. questName(q.afterStarting)
  end
  if q.untilCompleted and c.done[q.untilCompleted] then return "Closed by " .. questName(q.untilCompleted) end
  if q.whileHeld and c.held[q.whileHeld] then return "Finish or abandon " .. questName(q.whileHeld) end
  if q.quota then
    local remaining = q.quota.count
    for _,id in ipairs(q.quota.ids) do if c.done[id] then remaining = remaining - 1 end end
    if remaining > 0 then return "Complete " .. remaining .. " more prerequisite quests" end
  end
  local need = {}
  for _,id in ipairs(q.all or {}) do if not c.done[id] then need[#need+1] = questName(id) end end
  for _,group in ipairs(q.any or {}) do
    local satisfied, names, seen = false, {}, {}
    for _,id in ipairs(group) do
      if c.done[id] then satisfied = true; break end
      local name = questName(id)
      if not seen[name] then
        seen[name] = true
        names[#names+1] = name
      end
    end
    if not satisfied then need[#need+1] = table.concat(names," or ") end
  end
  if #need > 0 then return "Complete " .. table.concat(need,", ") end
  for _,gate in ipairs(q.minRep or {}) do
    local value, faction = c.rep[gate[1]], data.factions[gate[1]] or "faction"
    if not value then return "Check your standing with " .. faction end
    if value < gate[2] then return faction .. " reputation required (" .. (gate[2]-value) .. " more)" end
  end
  for _,gate in ipairs(q.maxRep or {}) do
    local value, faction = c.rep[gate[1]], data.factions[gate[1]] or "faction"
    if not value then return "Check your standing with " .. faction end
    if value >= gate[2] then return "Above the standing limit for " .. faction end
  end
  if q.skill then
    local name = data.professions[q.skill] or ("Skill " .. q.skill)
    if (c.skills[name] or 0) < (q.skillValue or 1) then return "Requires " .. name .. " " .. (q.skillValue or 1) end
  end
  for _,id in ipairs(q.excludedArtisanSkills or {}) do
    local name = data.professions[id] or ("Skill " .. id)
    if c.skills[name] and (not c.skillCaps or not c.skillCaps[name] or c.skillCaps[name] >= 300) then
      return "Only offered below Artisan " .. name
    end
  end
  if q.spell then
    local id = math.abs(q.spell)
    local known = QuestRelay:QuestSpellKnown(id)
    if known == nil then return "Check whether spell " .. id .. " is learned" end
    if q.spell > 0 and not known then return "Requires spell " .. id end
    if q.spell < 0 and known then return "Spell " .. id .. " already learned" end
  end
  for _,id in ipairs(q.unavailableSpells or {}) do
    if QuestRelay:QuestSpellKnown(id) ~= false then return "Requires Engineering without a specialization" end
  end
  if q.liveOffer or q.liveTurnIn then return q.liveOffer or q.liveTurnIn end
end

function QuestRelay:DungeonContactLocation(contact)
  if not contact then return nil end
  local location = contact.zone
  if contact.inside and location then location = "Inside " .. location end
  if contact.floor then location = (location and location .. " - " or "") .. "Floor " .. contact.floor end
  if contact.x and contact.y then
    location = (location and location .. " " or "") .. string.format("(%.1f, %.1f)",contact.x,contact.y)
  end
  return location
end

function QuestRelay:DungeonChecklist(name, character)
  local dungeon, rows = data.dungeons[name], {}
  if not dungeon then return rows end
  local c = character or liveCharacter(self)
  for _,id in ipairs(dungeon.quests) do
    local q = (c.side == "Horde" and data.horde[id]) or data.quests[id]
    if q and (c.held[id] or (matches(q.races,raceMaskSlots[c.race] or c.race) and matches(q.classes,c.class))) then
      local status, detail, distance
      local start, finish = q.start, q.finish
      local carried = start and start.kind == "item" and start.id and c.bags and (c.bags[start.id] or 0)>0
      if c.failed and c.failed[id] then
        status, detail = "Locked", "Quest failed. Abandon it and restart at the quest giver."
      elseif c.held[id] then
        status = "In quest log"
        if q.liveTurnIn then detail = q.liveTurnIn
        elseif finish and finish.useItem then detail = "Use " .. finish.useItem .. " to turn in"
        else detail = finish and ("Turn in  -  " .. finish.name) or "Turn-in contact unknown" end
      elseif c.done[id] and not q.repeatable then status = "Turned in"
      else
        detail = blocked(q,c)
        status = detail and "Locked" or "Pick up"
        if not detail then
          detail = start and ("Start  -  " .. start.name) or "Pickup contact unknown"
          if start and start.useItem then
            detail = "Use " .. start.useItem
          elseif start and start.kind == "item" then
            detail = carried and ("Use " .. start.name .. " in your bags") or ("Obtain " .. start.name)
          end
          if start and not carried and not start.useItem then
            local location = self:DungeonContactLocation(start)
            if location then detail = detail .. "  -  " .. location end
            if not start.inside and start.map and start.x and start.y and c.instance and c.zone == start.zone then
              local instance, north, west = self:WorldPos(start.map,start.x/100,start.y/100)
              if instance == c.instance and north and west then
                distance = math.sqrt((north-c.north)^2+(west-c.west)^2)
                detail = detail .. string.format("  -  %d yd",math.floor(distance+0.5))
              end
            end
          end
        end
      end
      rows[#rows+1] = {id=id, name=questName(id), status=status, detail=detail, start=start,
        finish=finish, instructions=q.instructions, carried=carried, near=start and start.zone == c.zone or false, distance=distance}
    end
  end
  table.sort(rows,function(a,b)
    if a.status ~= b.status then return order[a.status] < order[b.status] end
    if a.status == "Pick up" and a.near ~= b.near then return a.near end
    if a.status == "Pick up" and a.distance ~= b.distance then return (a.distance or math.huge) < (b.distance or math.huge) end
    if a.name == b.name then return a.id < b.id end
    return a.name < b.name
  end)
  return rows
end
