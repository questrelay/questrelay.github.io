-- Quest Relay guide addon: events and automatic progress.

local function checkReputationFarms(step)
  if QuestRelay:IsBrowsing() then return false end
  local advanced = false
  while step and step.reputationTarget do
    local current, target = QuestRelay:ReputationFarmProgress(step)
    if not current or current < target then break end
    QuestRelay:MarkDone(step.id, true)
    step = QuestRelay:CurrentStep()
    advanced = true
  end
  return advanced
end

-- These two lab exchanges award a unique box which may contain junk.
local testedSamples = { [4293] = {15103, 12234}, [4294] = {15102, 12236} }
local function testedSample(step)
  local sample = step and step.kind == "use" and testedSamples[step.quest]
  return sample and sample[1] == step.item and sample
end

local function checkTestedSample(step, sample, bagsSettled)
  local good = QuestRelay:BagItemCount(sample[2])
  if (good or 0) < 5 then
    if bagsSettled and good ~= nil and QuestRelay:BagItemCount(sample[1]) == 0 then
      QuestRelay:MarkDone(step.id, true)
    end
    return
  end
  local steps, state = QuestRelay:Steps(), QuestRelay:State()
  local first = QuestRelay:StepIndex(step.id)
  if not state or not first then return end
  local zoneName, _, _, area = QuestRelay:PlayerPos()
  local function here(card)
    if area then return area == card.zone end
    return zoneName and zoneName ~= "Unknown" and zoneName == card.zoneName
  end
  local seenFarm, skipThrough = false, first
  for index = first + 1, #steps do
    local card = steps[index]
    if card.kind == "turnin" and card.quest == step.quest then
      if here(card) then skipThrough = index - 1 end
      for i = first + 1, index - 1 do
        if i <= skipThrough or steps[i].kind == "collect" then state.done[steps[i].id] = true end
      end
      break
    end
    -- Only skip an uninterrupted trip dedicated to this parent. Preserve
    -- shared stops, inn bindings and any other work inserted into a route.
    if card.kind == "collect" and card.quest == step.quest then
      local shared
      for _, ref in ipairs(card.objectives or {}) do if ref.quest ~= step.quest then shared = true end end
      if shared then break end
      if card.shoppingItem then
        seenFarm = true
        if here(card) then skipThrough = index end
      end
    else
      local hearth = card.kind == "hearth" and (card.title or ""):find("^Hearth to ")
      local boards = card.kind == "transport" or card.kind == "fly"
      if (card.quest and card.quest ~= 0) or not (hearth or boards or card.kind == "travel") then break end
      if seenFarm and (hearth or (boards and here(card))) then skipThrough = index - 1 end
    end
  end
  QuestRelay:MarkDone(step.id, true)
end

-- A failed one-time follower attempt loses its escort credit. Its next real
-- acceptance must replay the escort, even if the old attempt reached turn-in.
local function interruptedFollower(self, step)
  local id = step.quest
  if not (self.FollowerQuests and self.FollowerQuests[id]) or not self:StepOnlyForQuest(step, id) then return false end
  local live, _, failed = self:QuestLogEntry(step.questName, id)
  local state = self:State()
  if not state or (state.turnedIn and state.turnedIn[id]) then return false end
  if not failed then
    if live and state.interruptedFollower == id then state.interruptedFollower = nil end
    return not live and state.interruptedFollower == id
  end
  if state.interruptedFollower == id then return true end
  state.interruptedFollower = id
  local first, trip
  for _, card in ipairs(self:Steps()) do
    local own = self:StepOnlyForQuest(card, id)
    if own and (card.kind == "accept" or card.kind == "collect" or card.kind == "explore") then
      state.done[card.id] = nil
      first = first or card
      trip = card.kind == "explore" and {} or nil
    elseif trip and own and card.kind == "turnin" then
      for _, travelId in ipairs(trip) do state.done[travelId] = nil end
      break
    elseif trip and (not card.quest or card.quest == 0) and (card.kind == "travel" or card.kind == "fly" or card.kind == "transport"
        or (card.kind == "hearth" and (card.title or ""):match("^Hearth to "))) then
      trip[#trip+1] = card.id
    else
      trip = nil
    end
  end
  if first then state.current = first.id end
  self:RefreshAll()
  if self.OnProgressChanged then self:OnProgressChanged() end
  return true
end

local TAINT_OF_SHADOW = 23179
local function hasDisguiseForVisit(self, step)
  if not (C_UnitAuras and C_UnitAuras.GetPlayerAuraBySpellID and GetTime) then return false end
  local ok, expires = pcall(function()
    local aura = C_UnitAuras.GetPlayerAuraBySpellID(TAINT_OF_SHADOW)
    return aura and aura.expirationTime
  end)
  -- Match the planner's five-minute margin when resuming a visit with an existing disguise.
  return ok and not (issecretvalue and issecretvalue(expires)) and type(expires) == "number"
    and expires > GetTime() + 300 and self:IsNear(step, 100)
end

-- Generated summaries and warnings describe the plan, not a separate task.
-- Leave custom notes and any step with real work alone.
local function routeNotice(self, step)
  if (step.quest or 0) ~= 0 or step.reputationTarget or step.deliveryCount or step.shoppingItem
      or step.professionProgress or step.killTarget or step.killTargets then return false end
  local title = step.title or ""
  if step.kind == "reputation" then
    return self:IsReputationHeading(step) or title == "Reputation farming deferred"
      or title:match("^No reliable .+ source left$") or title:match("^.+ repeatable estimate reached$")
  end
  return step.kind == "note" and (title == "Resume elective training after the quest"
    or title:match("^Review profession %d+$") or title:match("^Review .+ lessons$")
    or title:match("^.+ goal of %d+ needs follow%-up$"))
end

function QuestRelay:CheckCurrentObjectives(bagsSettled)
  if self:IsBrowsing() then return end
  local step = self:CurrentStep()
  if not step or interruptedFollower(self, step) then return end
  if routeNotice(self, step) then
    self:Print(step.title .. (step.detail and " · " .. step.detail or ""))
    self:MarkDone(step.id, true)
    return
  end
  if step.professionProgress then
    local _, complete = self:ProfessionProgressText(step)
    if complete then self:MarkDone(step.id, true) end
    return
  end
  if step.kind == "train" and self:LearnedRecipe(step) then
    self:MarkDone(step.id, true)
    return
  end
  if self:IsShadowyPotionStep(step) then
    if hasDisguiseForVisit(self, step) then self:MarkDone(step.id, true) end
    return
  end
  local sample = testedSample(step)
  if sample then checkTestedSample(step, sample, bagsSettled); return end
  if step.reputationTarget then
    checkReputationFarms(step)
    return
  end
  if step.kind == "reputation" then return end
  if self:TracksDungeonQuests(step) then
    if self:DungeonRunQuestsComplete(step) then self:MarkDone(step.id, true) end
    return
  end
  if step.shoppingItem then
    local have, target = self:ShoppingProgress(step)
    if target == 0 or (have and have >= target) then self:MarkDone(step.id, true) end
    return
  end
  if not step.quest or not step.questName then return end
  if step.kind == "accept" then
    if self:IsLegacyExchangePickup(step) then self:MarkDone(step.id, true); return end
    if self:QuestLogIndex(step.questName, step.quest) then self:MarkAccept(step.quest) return end
    self:UseQuestStarter(step)
    return
  end
  if step.kind == "turnin" or step.kind == "travel" then return end
  if step.objectives and #step.objectives > 0 then
    local state = self:State()
    if state and self:QuestCreditCoversStep(step, nil, state, step) then
      self:MarkDone(step.id, true)
      return
    end
  end
  local info, logIndex = self:QuestLogEntry(step.questName, step.quest)
  if not logIndex then return end
  local allDone = self:QuestReadyForTurnIn(step.quest, info, logIndex)
  if allDone == nil then
    -- Named route objectives were checked individually above. A missing row
    -- cannot earn credit from the other visible rows in the quest.
    if step.objectives and #step.objectives > 0 then return end
    local objectives = self:QuestObjectives(step.quest, logIndex)
    if #objectives == 0 then return end
    allDone = true
    for _, objective in ipairs(objectives) do
      if not objective.done then allDone = false break end
    end
  end
  if allDone then
    -- Other quests can still have unfinished work at a shared stop.
    local state = self:State()
    if not state then return end
    local changed = false
    for _, guideStep in ipairs(self:Steps()) do
      if not state.done[guideStep.id] and (guideStep.kind == "kill" or guideStep.kind == "collect" or guideStep.kind == "use" or guideStep.kind == "talk" or guideStep.kind == "explore")
        and self:QuestCreditCoversStep(guideStep, step.quest, state, step) then
        state.done[guideStep.id] = true
        changed = true
      end
    end
    if not changed then return end
    local nextStep = self:FirstUndone()
    state.current = nextStep and nextStep.id or nil
    self:RefreshAll()
    self:Print("Objectives complete: " .. (step.questName or "quest"))
  end
end

local function matchesPlace(getter, expected)
  if not getter or not expected then return false end
  local ok, name = pcall(getter)
  return ok and not (issecretvalue and issecretvalue(name)) and name == expected
end

local function reachedHearthDestination(self, step)
  local destination = step.title and step.title:match("^Hearth to (.+)$")
  if not destination or (UnitOnTaxi and UnitOnTaxi("player"))
    or (UnitIsDeadOrGhost and UnitIsDeadOrGhost("player")) or (IsInInstance and IsInInstance()) then return false end
  if self:IsNear(step, 40) then return true end

  -- Indoor positions can be missing after a loading screen. A named settlement
  -- within the intended zone is enough; the surrounding zone alone is ambiguous.
  local place, region = destination:match("^(.+) in (.+)$")
  return matchesPlace(GetRealZoneText, region) and (matchesPlace(GetSubZoneText, place) or matchesPlace(GetMinimapZoneText, place))
end

-- Both cars can serve either floor. Their map pins are only about 23 yards
-- apart and riding vertically need not move the player at all on the map.
local function atLiftExit(self, step, landing, lift)
  if IsFalling and IsFalling() then return false end
  local world, north, west = self:PlayerWorldPos()
  if not world then return false end
  local map = landing.mapID
  local a, an, aw = self:WorldPos(map, step.x/100, step.y/100)
  local b, bn, bw = self:WorldPos(map, landing.x/100, landing.y/100)
  if a ~= world or b ~= world then return false end
  local distance2 = math.min((north-an)^2 + (west-aw)^2, (north-bn)^2 + (west-bw)^2)
  if distance2 > 75^2 then self.liftBoarding = nil; return false end
  self.liftBoarding = distance2 <= 13^2 and step or nil
  local landed = self:AtLiftHeight(world, lift[8])
  if landed ~= nil then return landed end
  if self.liftBoarding then return false end
  -- Follow the recorded onward trail, including paths that turn sideways
  -- after stepping off. This also works when reloading beyond the lift.
  if self.OnLiftExitWalk and self:OnLiftExitWalk(step, world, north, west, bn, bw) then return true end
  -- For guides without a walk, the mesa exit is south at the north tower
  -- and east at the west tower. Reversing the pin pair reverses the exit.
  -- Measure signed yards perpendicular to the line joining the two cars.
  local dn, dw = bn-an, bw-aw
  local length = math.sqrt(dn*dn + dw*dw)
  local forward = ((north-an)*dw - (west-aw)*dn) / length
  local across = ((north-an)*dn + (west-aw)*dw) / length
  return forward > 13 and forward <= 55 and across >= -18 and across <= length + 18
end

local function atLanding(self, step, landing)
  if not self:IsValidTransportLanding(landing) or (UnitOnTaxi and UnitOnTaxi("player"))
    or (UnitIsDeadOrGhost and UnitIsDeadOrGhost("player")) or (IsInInstance and IsInInstance()) then return false end
  local lift = self:LiftConnection(step)
  if lift then return atLiftExit(self, step, landing, lift) end
  local near, distance = self:IsNear(landing, 40)
  if not near then return false end
  -- Nearby piers can share the arrival radius. Wait until the player is clearly closer to the destination.
  local departure = self:DistanceTo(step)
  return not departure or departure > 40 or (distance < departure / 2 and departure - distance > 8)
end

local function checkLearnedFlight(self, step, current)
  if not step or step.kind ~= "talk" or (tonumber(step.flightTo) or 0) <= 0 or self:IsBrowsing() then return end
  local key, id = self:FlightCharacterKey(), tonumber(step.flightTo)
  local known = key and QuestRelayDB and QuestRelayDB.flightPointsByCharacter and QuestRelayDB.flightPointsByCharacter[key]
  local station = self.FlightLandings and self.FlightLandings[id]
  local learned = known and known[id] == true
  if known and known[id] == nil and station and known[station.name] == true then
    local side = UnitFactionGroup and UnitFactionGroup("player")
    learned = station.faction == 3 or (station.faction == 1 and side == "Alliance") or (station.faction == 2 and side == "Horde")
  end
  if current and not learned then
    local name = step.title and step.title:match("^Learn flight point: (.+)$")
    learned = current.id == id or (not current.id and not current.ambiguousName and name and current.name and current.name:match("^[^,]+") == name)
  end
  if learned then self:MarkDone(step.id, true) end
end

function QuestRelay:CheckTravel()
  local step = self:CurrentStep()
  if self.liftBoarding ~= step then self.liftBoarding = nil end
  if self.UpdateTravelShortcut and (self.nearbyFlight or self.shortcutLanding or self.checkedShortcutMenu or (step and step.kind == "travel")) then
    self:UpdateTravelShortcut(step)
  end
  if not step or self:IsBrowsing() then return end
  if step.kind == "talk" then
    checkLearnedFlight(self, step)
  elseif step.kind == "transport" then
    -- The step pin is the departure. Older imports without a landing stay manual.
    if atLanding(self, step, step.arrival) then self:MarkDone(step.id, true) end
  elseif step.kind == "travel" then
    if (UnitOnTaxi and UnitOnTaxi("player")) or (UnitIsDeadOrGhost and UnitIsDeadOrGhost("player")) then return end
    if self:IsNear(step, 40) then self:MarkDone(step.id, true) end
  elseif step.kind == "hearth" then
    if step.title == "Wait for your Hearthstone" then
      local index = self:StepIndex(step.id)
      local cast = index and self:Steps()[index + 1]
      local destination = cast and cast.kind == "hearth" and cast.title and cast.title:match("^Hearth to (.+)$")
      if not destination or not self:CanFinishHearthWait() then return end
      local place = destination:match("^(.+) in .+$") or destination
      if reachedHearthDestination(self, cast) or (self:IsNear(step, 60) and matchesPlace(GetBindLocation, place)
        and self:HearthCooldownSeconds() == 0 and (self:BagItemCount(6948) or 0) > 0) then
        self:MarkDone(step.id, true)
      end
    elseif reachedHearthDestination(self, step) then self:MarkDone(step.id, true) end
  elseif step.kind == "fly" then
    -- Older guides exported the destination node but only pinned the departure.
    local landing = step.arrival or (self.FlightLandings and self.FlightLandings[step.flightTo])
    if atLanding(self, step, landing) then self:MarkDone(step.id, true) end
  elseif step.kind == "accept" then
    if step.questName and self:QuestLogIndex(step.questName, step.quest) then
      self:MarkAccept(step.quest)
    end
  end
end

-- Slot numbers belong to the currently open taxi map. Persist only durable
-- node IDs or, on legacy clients, the names actually displayed by the server.
local function taxiCall(func, ...)
  if type(func) ~= "function" then return nil end
  local ok, value = pcall(func, ...)
  if ok then return value end
end

function QuestRelay:TaxiNodes()
  local nodes, byName = {}, {}
  local nativeCount = tonumber(taxiCall(NumTaxiNodes)) or 0
  for slot = 1, nativeCount do
    local name = taxiCall(TaxiNodeName, slot)
    local state = taxiCall(TaxiNodeGetType, slot)
    if name and name ~= "" and state then
      local row = { name = name, state = state, slot = slot, native = true }
      nodes[#nodes + 1] = row
      -- Duplicate localized names cannot be mapped back to a single slot.
      if byName[name] == nil then
        byName[name] = row
      else
        if byName[name] then byName[name].ambiguousName = true end
        row.ambiguousName, byName[name] = true, false
      end
    end
  end
  local map = taxiCall(GetTaxiMapID) or taxiCall(C_Map and C_Map.GetBestMapForUnit, "player")
  local entries = map and taxiCall(C_TaxiMap and C_TaxiMap.GetAllTaxiNodes, map)
  if type(entries) ~= "table" then return nodes end
  local states = Enum and Enum.FlightPathState
  local nameCount = {}
  for _, node in ipairs(entries) do
    if node.name and not node.isMapLayerTransition then nameCount[node.name] = (nameCount[node.name] or 0) + 1 end
  end
  for _, node in ipairs(entries) do
    if node.nodeID and node.nodeID > 0 and not node.isMapLayerTransition then
      local row = node.name and byName[node.name]
      if row and nameCount[node.name] == 1 then
        -- Forever's legacy map reports the actual available slots. Match by
        -- name rather than assuming both APIs enumerate the slots identically.
        row.id = node.nodeID
      elseif row then
        row.ambiguousName = true
      elseif nativeCount == 0 then
        -- Slot numbers from the modern map can refer to different destinations
        -- in the native menu. Use that map alone only on clients without a native list.
        local state
        if node.state == ((states and states.Current) or 0) then state = "CURRENT"
        elseif node.state == ((states and states.Reachable) or 1) then state = "REACHABLE"
        elseif node.state == ((states and states.Unreachable) or 2) then state = "UNREACHABLE" end
        if state then nodes[#nodes + 1] = { id = node.nodeID, name = node.name, state = state, slot = node.slotIndex } end
      end
    end
  end
  return nodes
end

function QuestRelay:ObserveFlightMap(nodes)
  local current, changed
  for _, node in ipairs(nodes) do if node.state == "CURRENT" then current = node break end end
  local key = self:FlightCharacterKey()
  if not key or not QuestRelayDB then return current end
  QuestRelayDB.flightPointsByCharacter = QuestRelayDB.flightPointsByCharacter or {}
  local observed = QuestRelayDB.flightPointsByCharacter[key] or {}
  QuestRelayDB.flightConnectionsByCharacter = QuestRelayDB.flightConnectionsByCharacter or {}
  local connections = QuestRelayDB.flightConnectionsByCharacter[key] or {}
  local origin = current and (current.id or (not current.ambiguousName and current.name))
  if self.ObserveTaxiFares then changed = self:ObserveTaxiFares(nodes, current) end
  local blocked = origin and (connections[origin] or {})
  -- An ordinary menu may override a scripted-only route on this server.
  -- Require a matched native slot at this exact master; modern map snapshots
  -- and learned stations alone do not establish a bookable connection.
  local scripted = current and current.native and self.ScriptedFlights and self.ScriptedFlights[current.id]
  if scripted then
    QuestRelayDB.scriptedFlightsByCharacter = QuestRelayDB.scriptedFlightsByCharacter or {}
    local routes = QuestRelayDB.scriptedFlightsByCharacter[key] or {}
    local offered = {}
    for _, node in ipairs(nodes) do
      if node.native and node.id and scripted[node.id] and node.state == "REACHABLE" then offered[node.id] = true end
    end
    for destination in pairs(scripted) do
      if (routes[origin] and routes[origin][destination]) ~= offered[destination] then changed = true end
    end
    routes[origin] = next(offered) and offered or nil
    QuestRelayDB.scriptedFlightsByCharacter[key] = next(routes) and routes or nil
  end
  for _, node in ipairs(nodes) do
    local id = node.id or (not node.ambiguousName and node.name)
    local known = node.state == "CURRENT" or node.state == "REACHABLE"
    local unavailable = node.state == "UNREACHABLE" or node.state == "DISTANT" or node.state == "NONE"
    if blocked and id and id ~= origin then
      if unavailable and observed[id] == true and not blocked[id] then
        blocked[id], changed = true, true
      elseif known and blocked[id] then
        blocked[id], changed = nil, true
      end
    end
    -- A point previously visited remains learned. An omitted or unreadable
    -- node is never evidence that the player has lost a connection.
    if id and (known or unavailable) and observed[id] ~= true and observed[id] ~= known then
      observed[id] = known
      changed = true
    end
  end
  if changed then
    if origin then connections[origin] = next(blocked) and blocked or nil end
    QuestRelayDB.flightConnectionsByCharacter[key] = connections
    QuestRelayDB.flightPointsByCharacter[key] = observed
    self:UpdateProfile()
  end
  return current
end

-- The discovery notice carries no station ID, and the first interaction may
-- end without a taxi menu. Match it to one nearby master for this faction.
function QuestRelay:OnFlightPointDiscovered()
  local key = self:FlightCharacterKey()
  if not key or not QuestRelayDB or (UnitOnTaxi and UnitOnTaxi("player")) or
      (UnitIsDeadOrGhost and UnitIsDeadOrGhost("player")) or (IsInInstance and IsInInstance()) then return end
  local side = UnitFactionGroup and UnitFactionGroup("player")
  local mask = side == "Horde" and 2 or side == "Alliance" and 1
  if not mask then return end
  local id
  for candidate, station in pairs(self.FlightLandings or {}) do
    if (station.faction == mask or station.faction == 3) and self:IsNear(station, 40) then
      if id then return end
      id = candidate
    end
  end
  if not id then return end
  QuestRelayDB.flightPointsByCharacter = QuestRelayDB.flightPointsByCharacter or {}
  local known = QuestRelayDB.flightPointsByCharacter[key] or {}
  if known[id] ~= true then
    known[id] = true
    QuestRelayDB.flightPointsByCharacter[key] = known
    self:UpdateProfile()
  end
  checkLearnedFlight(self, self:CurrentStep())
end

-- Pick the guide's destination only when the current taxi map offers it.
function QuestRelay:FlightSlot(step, nodes)
  if not step then return nil end
  local wantId = tonumber(step.flightTo)
  local wantName = step.title and step.title:match("^Fly to (.+)$")
  local fallback, observedDestination
  local nameMatches = 0
  for _, node in ipairs(nodes or self:TaxiNodes()) do
    local sameId = wantId and wantId > 0 and node.id == wantId
    local sameName = wantName and node.name and node.name:match("^[^,]+") == wantName
    if sameId then observedDestination = true end
    if sameName then nameMatches = nameMatches + 1 end
    if node.state == "REACHABLE" and node.slot and node.slot > 0 then
      if sameId then return node.slot end
      if sameName and not node.ambiguousName and (not wantId or wantId <= 0 or not node.id) then fallback = node.slot end
    end
  end
  if not observedDestination and nameMatches == 1 then return fallback end
end

local function atFlightMaster(self, step, current)
  if not current or (UnitOnTaxi and UnitOnTaxi("player")) or (IsInInstance and IsInInstance()) then return false end
  local near, distance = self:IsNear(step, 60)
  local station = self.FlightLandings and self.FlightLandings[current.id]
  local plannedMaster = station and station.zone == step.zone and station.x == step.x and station.y == step.y
  -- During a position outage, only the current native menu can confirm the
  -- boarding master. The modern map alone may still describe an earlier visit.
  if not distance then return current.native and plannedMaster end
  return near and (not station or plannedMaster or self:IsNear(station, 60))
end

function QuestRelay:OnFlightMapOpened()
  local nodes = self:TaxiNodes()
  local current = self:ObserveFlightMap(nodes)
  local step = self:CurrentStep()
  if self.CheckShortcutMenu then self:CheckShortcutMenu(step, nodes, current) end
  checkLearnedFlight(self, step, current)
  self:AutoFly(nodes, current)
end

local function taxiCopper(getter, ...)
  local value = taxiCall(getter, ...)
  if not (issecretvalue and issecretvalue(value)) and type(value) == "number" and value >= 0
    and value < math.huge and value == math.floor(value) then return value end
end

local function fareText(copper)
  return taxiCall(GetMoneyString, copper) or (copper .. " copper")
end

function QuestRelay:AutoFly(nodes, current)
  if QuestRelayDB.settings.autoFly ~= true or self:IsBrowsing() then return end
  if IsShiftKeyDown and IsShiftKeyDown() then return end
  local step = self:CurrentStep()
  if not step or step.kind ~= "fly" or not atFlightMaster(self, step, current) then return end
  local slot = self:FlightSlot(step, nodes)
  if not slot then return end
  local fare = taxiCopper(TaxiNodeCost, slot)
  if step.quotedFare and (not fare or fare > step.quotedFare) then
    self:Print(fare and ("This flight is now " .. fareText(fare) .. ", above the guide's " .. fareText(step.quotedFare) .. ". Choose it manually or update the route.")
      or "The fare is unavailable. Check the price at the flight master.")
    return
  end
  if fare and fare > 0 then
    local balance = taxiCopper(GetMoney)
    if step.quotedFare and not balance then return end
    if balance and balance < fare then
      self:Print("This flight costs " .. fareText(fare) .. ". You need " .. fareText(fare - balance) .. " more.")
      return
    end
  end
  -- The server can reject a booking after TakeTaxiNode returns successfully.
  pcall(TakeTaxiNode, slot)
end

-- HEARTHSTONE_BOUND confirms a binding happened, but carries no destination.
-- Only a new binding at this step's inn may advance it.
function QuestRelay:CheckHearthstoneBound()
  if self:IsBrowsing() or (UnitOnTaxi and UnitOnTaxi("player")) or (UnitIsDeadOrGhost and UnitIsDeadOrGhost("player"))
    or (IsInInstance and IsInInstance()) then return end
  local step = self:CurrentStep()
  if not self:IsHearthBindStep(step) then return end
  local destination = step.title:match("^Set hearthstone:%s*(.+)$")
  local near, distance = self:IsNear(step, 40)
  if not near then
    -- A measured position at a different inn wins over a previous bind name.
    -- Without a position, avoid treating an entire zone as a specific inn.
    if distance or not destination or destination == step.zoneName then return end
    if not matchesPlace(GetBindLocation, destination) or not matchesPlace(GetRealZoneText, step.zoneName) then return end
    if not (matchesPlace(GetSubZoneText, destination) or matchesPlace(GetMinimapZoneText, destination)) then return end
  end
  self:MarkDone(step.id, true)
  self:Print(destination and ("Hearthstone bound: " .. destination .. ".") or "Hearthstone bound.")
end

-- Quest automation: guide quests are accepted or turned in in order. Any
-- completed quest is also turned in when its quest frame opens, and a quest
-- whose required items are already in the bags can be accepted even when it
-- is not on the route. Shift skips all of it.
function QuestRelay:WantedQuest(questId)
  if not questId or questId <= 0 then return false end
  local step = self:CurrentStep()
  if not step then return false end
  if step.quest == questId then return true end
  if step.rewards then
    for _, reward in ipairs(step.rewards) do
      if reward.id == questId then return true end
    end
  end
  if step.kind == "dungeon" then
    for _, ref in ipairs(step.objectives or {}) do
      if ref.quest == questId then return true end
    end
  end
  return false
end

local function publicValue(value)
  if not (issecretvalue and issecretvalue(value)) then return value end
  return nil
end

local function readDialogueValue(getter, ...)
  if not getter then return end
  local ok, value = pcall(getter, ...)
  if ok then return publicValue(value) end
end

local function dialogQuestID()
  local id = readDialogueValue(GetQuestID)
  if type(id) == "number" and id > 0 then return id end
end

local function dialogueContact()
  local guid = readDialogueValue(UnitGUID, "npc")
  if type(guid) ~= "string" then return end
  local kind, id = guid:match("^(%a+)%-[^-]+%-[^-]+%-[^-]+%-[^-]+%-(%d+)%-")
  if kind == "Creature" then return "npc", tonumber(id) end
  if kind == "GameObject" then return "object", tonumber(id) end
end

local function dialogueNPC()
  local kind, id = dialogueContact()
  return kind == "npc" and id or nil
end

local function offerClosures(questId)
  local closures = QuestRelayQuestClosures and QuestRelayQuestClosures[questId]
  if QuestRelayHordeQuestClosures and QuestRelayHordeQuestClosures[questId]
      and readDialogueValue(UnitFactionGroup, "player") == "Horde" then
    closures = QuestRelayHordeQuestClosures[questId]
  end
  return closures
end

local function closesPlannedQuest(self, questId, accepting)
  local closures = offerClosures(questId)
  if not closures then return false end
  local state = self:State()
  if not state then return false end
  local pending = {}
  for id, rule in pairs(closures) do
    -- Accepting a parent can open its child. A pickup-only gate is safe to
    -- close once the child is in the log, even if its turn-in is still ahead.
    if not accepting or rule == "exclusive" or rule == "breadcrumb" then
      local repeatable = self.RepeatableQuests and self.RepeatableQuests[id]
      local completed = not repeatable and ((state.turnedIn and state.turnedIn[id]) or self:QuestTurnedIn(id))
      if not completed and (rule ~= "pickup" or not self:QuestLogIndex(nil, id)) then pending[id] = true end
    end
  end
  if not next(pending) then return false end
  for _, step in ipairs(self:Steps()) do
    if not state.done[step.id] then
      if pending[step.quest] then return true end
      for _, ref in ipairs(step.objectives or {}) do
        if pending[ref.quest] then return true end
      end
      for _, reward in ipairs(step.rewards or {}) do
        if pending[reward.id] then return true end
      end
    end
  end
  return false
end

-- Off-route offers need positive evidence for the whole hand-in. An older
-- data addon or the item rows visible in the window can omit kills and costs.
function QuestRelay:CanHandInOffRoute(questId)
  local requirements = QuestRelayCompleteHandins and QuestRelayCompleteHandins[questId]
  if not requirements then return false end
  for _, item in ipairs(requirements.items) do
    if (self:BagItemCount(item[1]) or 0) < item[2] then return false end
  end
  if requirements.money then
    local copper = GetMoney and GetMoney()
    if (issecretvalue and issecretvalue(copper)) or type(copper) ~= "number" or copper < requirements.money then return false end
  end
  if requirements.minimum then
    for _, gate in ipairs(requirements.minimum) do
      local points = self:LiveFactionStanding(gate[1])
      if not points or points < gate[2] then return false end
    end
  end
  if requirements.maximum then
    for _, gate in ipairs(requirements.maximum) do
      local points = self:LiveFactionStanding(gate[1])
      if not points or points >= gate[2] then return false end
    end
  end
  return not closesPlannedQuest(self, questId, true)
end

local function questOffer(self, questId, allowOptional, full)
  if full then
    local direct = QuestRelayCompleteHandins and QuestRelayCompleteHandins[questId]
    if not direct or not direct.directNpc or not self:CanHandInOffRoute(questId) or closesPlannedQuest(self, questId) then return end
    if self:WantedQuest(questId) then return "guide" end
    if allowOptional then return "optional" end
    return
  end
  if self:WantedQuest(questId) then
    if not closesPlannedQuest(self, questId, true) then return "guide" end
  elseif allowOptional and self:CanHandInOffRoute(questId) then
    return "optional"
  end
end

-- Only explain an actual offer at its real NPC during an earlier guide visit.
-- A pair of ordered pickups distinguishes a planned introduction from mutually
-- exclusive quest choices. Browsing, banked quests and completed pairs stay quiet.
local function explainEarlyOffer(self, questId)
  local closures = questId and offerClosures(questId)
  if not closures then return end
  local hasIntro
  for _, rule in pairs(closures) do if rule == "breadcrumb" then hasIntro = true break end end
  if not hasIntro then return end
  local npc = dialogueNPC()
  if not npc then return end
  local state = self:State()
  if not state or state.browsing or (state.breadcrumbNotices and state.breadcrumbNotices[questId]) then return end
  local current = self:CurrentStep()
  local earlier, lead, pickedUp = nil, nil, {}
  for _, step in ipairs(self:Steps()) do
    local id = step.quest
    if id == questId and step.kind == "accept" then
      if lead and not state.done[step.id] and step.npc == npc and step.questName then
        local held, _, failed = self:QuestLogEntry(lead.questName, lead.quest)
        if held or failed or (state.turnedIn and state.turnedIn[lead.quest]) or self:QuestTurnedIn(lead.quest) then return end
        local hint = earlier.detail or ""
        local instruction = "Turn in " .. lead.questName .. " before accepting "
        if hint:find(instruction .. step.questName .. ".", 1, true)
            or (step.npcName and hint:find(instruction .. step.npcName .. "'s " .. step.questName .. ".", 1, true)) then return end
        state.breadcrumbNotices = state.breadcrumbNotices or {}
        state.breadcrumbNotices[questId] = true
        self:Print(instruction .. step.questName .. ".")
      end
      return
    elseif id and closures[id] == "breadcrumb" then
      if earlier and step.kind == "accept" and not state.done[step.id] then pickedUp[id] = true end
      if pickedUp[id] and step.kind == "turnin" and step.questName and not state.done[step.id] then lead = step end
    elseif not earlier and step.npc == npc and (step.kind == "accept" or step.kind == "turnin")
        and (state.done[step.id] or (current and current.id == step.id)) then
      earlier = step
    end
  end
end

-- Blizzard can temporarily hide individual offers or the entire greeting. Keep
-- only readable quest IDs and their original Classic slots for selection.
local function positiveInteger(value)
  return type(value) == "number" and value > 0 and value < math.huge and value == math.floor(value)
end

local function arrayLength(array) return #array end
local function classicOfferID(slot) return select(5, GetAvailableQuestInfo(slot)) end

local function gossipRowCount(rows)
  local count = type(rows) == "table" and readDialogueValue(arrayLength, rows)
  return positiveInteger(count) and count or 0
end

-- Reusable tools appear as bag targets even on guides that predate this
-- handler. The quest on that step is the eventual exchange, not an offer.
local toolDialogue = {
  [11511] = { providers = { [9528]=true, [9529]=true }, "I need a Cenarion beacon." },
  [12384] = { providers = { [10307]=true }, "I lost the Cache of Mau'ari. What can I do?" },
  [13370] = { providers = { [11056]=true, [11057]=true }, "I need a vitreous focuser." },
  [12846] = { providers = { [10856]=true, [10857]=true, [11536]=true }, "I need another Argent Dawn Commission." },
}

-- Only follow the documented path to the requested objective. A new
-- GOSSIP_SHOW supplies each page, including the option's live index.
local bear = { "What do you represent, spirit?", "I seek to understand the importance of strength of the body.",
  "I seek to understand the importance of strength of the heart.",
  "I have heard your words, Great Bear Spirit, and I understand. I now seek your blessings to fully learn the way of the Claw." }
local scout = { "I'm here to retrieve your report." }
local report = { "I need a report for Executor Zygand." }
local lunaclaw = { "You have fought well, spirit. I ask you to grant me the strength of your body and the stength of your heart.",
  "You have fought well, spirit. I ask you to grant me the strength of your body and the strength of your heart." }
local objectiveDialogue = {
  collect = {
    [592] = { [2530]={} }, -- Stun Yenniku with the Soul Gem, then interact manually.
    [8534] = { [15610]=scout }, [8738] = { [15609]=scout }, [8739] = { [15611]=scout },
    [94897] = { [259013]={ "Retrieve the heirloom." } },
    [99141] = { [1496]=report, [251001]=report, [10666]=report },
  },
  talk = {
    [1950] = { [6626]={ "Please tell me the Phrase.." } },
    [2954] = { [7918]={ "What function do you serve?", "What are the Plates of Uldum?", "Where are the Plates of Uldum?",
      'Excuse me? We\'ve been "rescheduled for visitation"? What does that mean?!',
      "So... what's inside Uldum?", "I will return when I have the Plates of Uldum." } },
    [3377] = { [8436]={ "I wish to hear your tale.", "Please continue, Zamael.", "Let me think about it, Zamael." } },
    [4022] = { [9459]={ "I present you with proof of my deeds, Cyrus." } },
    [4866] = { [9563]={ "Milk me, John.", "Do it... Do it now." } },
    [5929] = { [11956]=bear }, [5930] = { [11956]=bear },
    [8304] = {
      [15170]={ "Hello, Rutgar. The Commander has sent me here to gather some information about his missing wife.",
        "That sounds dangerous.", "What happened to her after that?", "Natalia?", "What demands?",
        "Lost it? What do you mean?", "Possessed by what?", "I'll be back once I straighten this mess out." },
      [15171]={ "Hello, Frankal. I've heard that you might have some information as to the whereabouts of Mistress Natalia Mar'alith.",
        "That's what I like to hear.", "That's odd.", "You couldn't handle a lone night elf priestess?",
        "I've been meaning to ask you about that monkey.", "Then what?",
        "What a story! So she went into Hive'Regal and that was the last you saw of her?", "Thanks for the information, Frankal." },
    },
    [9165] = { [16254]={ "Yes, sir! Thank you, sir!" } },
  },
  use = {
    [2078]={ [6669]={ "Turn the key to start the machine." } },
    [4921]={ [10668]={ "I inspect the body further." } },
    [6001]={ [12144]=lunaclaw }, [6002]={ [12144]=lunaclaw },
  },
}

-- Return true to reserve this conversation even when it has to stay manual.
-- Don't let an unavailable option fall through to another quest or reward.
local function guideConversation(self)
  local step = self:CurrentStep()
  local kind = step and objectiveDialogue[step.kind]
  if not kind or not positiveInteger(step.quest) then return end
  local item = step.kind == "collect" and step.shoppingItem
  local tool = item and toolDialogue[item.id]
  local objective = kind[step.quest]
  local contact = positiveInteger(step.npc) and step.npc
  if not tool and not objective and not (contact and step.kind == "talk") then return end
  local npc = dialogueNPC()
  if not npc then return true end
  if contact and contact ~= npc then return end
  if tool then
    if not tool.providers[npc] then return end
    if self:BagItemCount(item.id) ~= 0 then return true end
    return true, tool, npc
  end
  if not contact and not (objective and objective[npc]) then return end
  return true, objective and objective[npc], npc
end

local function optionText(text)
  return text:lower():gsub("’", "'"):gsub("%s+", " "):gsub("^ ", ""):gsub("[ .?!]+$", "")
end

local lastDialogue, lastSpeaker
local function chooseDialogue(choices, npc)
  local selectOption, key, selectedText
  local function matches(text)
    if type(text) ~= "string" then return false end
    local label = optionText(text)
    for _, choice in ipairs(choices) do
      if optionText(choice) == label then selectedText = label; return true end
    end
    return false
  end
  if C_GossipInfo and C_GossipInfo.GetOptions then
    local rows = readDialogueValue(C_GossipInfo.GetOptions)
    for index = 1, gossipRowCount(rows) do
      local row = readDialogueValue(rawget, rows, index)
      if type(row) == "table" and matches(readDialogueValue(rawget, row, "name")) then
        if selectOption then return end
        local status = readDialogueValue(rawget, row, "status")
        local available = Enum and Enum.GossipOptionStatus and Enum.GossipOptionStatus.Available
        if status ~= nil and available ~= nil and status ~= available then return end
        local order = readDialogueValue(rawget, row, "orderIndex")
        local id = readDialogueValue(rawget, row, "gossipOptionID")
        if C_GossipInfo.SelectOptionByIndex and (order == 0 or positiveInteger(order)) then
          selectOption, key = C_GossipInfo.SelectOptionByIndex, order
        elseif C_GossipInfo.SelectOption and positiveInteger(id) then
          selectOption, key = C_GossipInfo.SelectOption, id
        else return end
      end
    end
  elseif GetGossipOptions and SelectGossipOption then
    local rows = readDialogueValue(function() return { GetGossipOptions() } end)
    for i = 1, gossipRowCount(rows), 2 do
      if publicValue(rows[i+1]) == "gossip" and matches(publicValue(rows[i])) then
        if selectOption then return end
        selectOption, key = SelectGossipOption, (i+1)/2
      end
    end
  end
  -- A refresh can arrive before the server delivers an item or quest credit.
  if selectOption and (lastDialogue ~= selectedText or lastSpeaker ~= npc) then
    lastDialogue, lastSpeaker = selectedText, npc
    pcall(selectOption, key)
  end
end

local function availableOffers(self)
  local offers, seen = {}, {}
  local function record(id, selectOffer, key)
    if not positiveInteger(id) then return end
    if selectOffer then offers[#offers + 1] = {id=id, select=selectOffer, key=key or id} end
    if not seen[id] then
      seen[id] = true
      explainEarlyOffer(self, id)
    end
  end
  local rows = readDialogueValue(C_GossipInfo and C_GossipInfo.GetAvailableQuests)
  for index = 1, gossipRowCount(rows) do
    local row = readDialogueValue(rawget, rows, index)
    if type(row) == "table" then record(readDialogueValue(rawget, row, "questID"), C_GossipInfo.SelectAvailableQuest) end
  end
  local count = GetAvailableQuestInfo and readDialogueValue(GetNumAvailableQuests)
  if positiveInteger(count) then
    for slot = 1, count do record(readDialogueValue(classicOfferID, slot), SelectAvailableQuest, slot) end
  end
  return offers
end

local function isReady(value) return value == true or value == 1 end

local function classicRewardId(self, slot)
  local ok, title, ready = pcall(GetActiveTitle, slot)
  if not ok or not isReady(publicValue(ready)) then return end
  local id = readDialogueValue(GetActiveQuestID, slot)
  if positiveInteger(id) then return id end
  title = publicValue(title)
  if type(title) == "string" and title ~= "" then
    local entry = readDialogueValue(self.QuestLogEntry, self, title)
    if type(entry) == "table" then return readDialogueValue(rawget, entry, "questID") end
  end
end

local function selectReadyReward(self)
  local fallback, fallbackKey
  local function consider(id, selectReward, key)
    if not positiveInteger(id) or closesPlannedQuest(self, id) then return end
    if self:WantedQuest(id) then
      selectReward(key)
      return true
    end
    if not fallback then fallback, fallbackKey = selectReward, key end
  end
  if C_GossipInfo and C_GossipInfo.SelectActiveQuest then
    local rows = readDialogueValue(C_GossipInfo.GetActiveQuests)
    for index = 1, gossipRowCount(rows) do
      local row = readDialogueValue(rawget, rows, index)
      if type(row) == "table" and isReady(readDialogueValue(rawget, row, "isComplete")) then
        local id = readDialogueValue(rawget, row, "questID")
        if consider(id, C_GossipInfo.SelectActiveQuest, id) then return true end
      end
    end
  end
  local count = GetActiveTitle and SelectActiveQuest and readDialogueValue(GetNumActiveQuests)
  if positiveInteger(count) then
    for slot = 1, count do
      if consider(classicRewardId(self, slot), SelectActiveQuest, slot) then return true end
    end
  end
  if fallback then fallback(fallbackKey); return true end
end

function QuestRelay:AutoQuestGossip(event)
  if IsShiftKeyDown and IsShiftKeyDown() then return end
  local reserved, choices, npc = guideConversation(self)
  if reserved then
    if choices and event ~= "QUEST_GREETING" and QuestRelayDB.settings.autoAccept == true and not self:IsBrowsing() then
      chooseDialogue(choices, npc)
    end
    return
  end
  local offers = availableOffers(self)
  local autoTurnIn = QuestRelayDB.settings.autoTurnIn == true
  if autoTurnIn and selectReadyReward(self) then return end
  if QuestRelayDB.settings.autoAccept ~= true then return end
  local full = self:QuestLogFull()
  if full and not autoTurnIn then return end

  local optional
  for _, entry in ipairs(offers) do
    local offer = questOffer(self, entry.id, not optional, full)
    if offer == "guide" then
      entry.select(entry.key)
      return
    end
    if offer == "optional" then optional = entry end
  end
  if optional then optional.select(optional.key) end
end

function QuestRelay:AutoQuestDetail()
  if IsShiftKeyDown and IsShiftKeyDown() then return end
  if guideConversation(self) then return end
  local questId = dialogQuestID()
  if not questId then return end
  explainEarlyOffer(self, questId)
  if QuestRelayDB.settings.autoAccept ~= true then return end
  if not questOffer(self, questId, true) then return end
  if QuestGetAutoAccept and QuestGetAutoAccept() then
    if AcknowledgeAutoAcceptQuest then AcknowledgeAutoAcceptQuest() end
  elseif not self:QuestLogFull() then
    AcceptQuest()
  end
end

function QuestRelay:AutoQuestProgress()
  if IsShiftKeyDown and IsShiftKeyDown() then return end
  if QuestRelayDB.settings.autoTurnIn ~= true then return end
  local questId = dialogQuestID()
  if not questId or closesPlannedQuest(self, questId) then return end
  if IsQuestCompletable and IsQuestCompletable() then CompleteQuest() end
end

-- Some rewards are the player's own pick: neither vendor value nor stats say
-- which mount, pet, bag, recipe, trinket, cosmetic, rare item or class-quest
-- reward they want. Returns what makes the choice personal, "unknown" while
-- item data is not cached yet, or nil when Quest Relay may choose.
local CONTAINER, RECIPE, QUIVER, MISCELLANEOUS, COMPANION_PET, MOUNT = 1, 9, 11, 15, 2, 5
local RARE = 3
local COSMETIC_SLOTS = { INVTYPE_TABARD = true, INVTYPE_BODY = true }
-- Forever lists these skill books as consumables and Field Duty orders
-- as miscellaneous goods. Their sale price cannot decide what to learn
-- or which assignment to take.
local PERSONAL_ITEMS = {
  [247840]="profession", [247841]="profession", [247846]="profession",
  [20808]="assignment", [20809]="assignment", [21132]="assignment", [21266]="assignment",
}

-- Successive hand-ins can share their giver and briefly report the same ID.
-- Two quests with no choices can still have different costs.
local function rewardTitle()
  local title = readDialogueValue(GetTitleText)
  if type(title) == "string" and title:find("%S") then return title:match("^%s*(.-)%s*$") end
end

-- A new title may be visible for just one refresh before the window
-- closes. Keep that evidence until the quest ID catches up.
local function observedRewardTitle(page, title)
  if page.title and page.shownTitle and page.shownTitle ~= page.title then return page.shownTitle end
  return title or page.shownTitle
end

-- A previous window may have closed before its title was readable.
-- Check the live localized title and the catalog independently.
local function rewardTitleMatches(id, title, requireKnown)
  if not title then return not requireKnown and not GetTitleText end
  local ids = QuestRelayProtectedTitleIds and QuestRelayProtectedTitleIds[title]
  if ids and not (ids == id or (type(ids) == "table" and ids[id])) then return false end
  local expected = C_QuestLog and readDialogueValue(C_QuestLog.GetTitleForQuestID, id)
  if type(expected) == "string" and expected:find("%S") then return expected == title end
  return not requireKnown or ids ~= nil
end

local function rewardOffer(ranked, remember)
  local count = readDialogueValue(GetNumQuestChoices)
  if count ~= 0 and (not positiveInteger(count) or count > 6) then return end
  if ranked and #ranked ~= count then return end
  local ids = {}
  for i = 1, count do
    local link
    if ranked then
      local live, prior = QuestRelay:RewardChoice(i, true), ranked[i]
      if not live or not prior or live.link ~= prior.link or live.count ~= prior.count
          or live.quality ~= prior.quality or live.buttonUsable ~= prior.buttonUsable then return end
      link = live.link
    else
      link = readDialogueValue(GetQuestItemLink, "choice", i)
    end
    local item = type(link) == "string" and link:match("item:(%d+)")
    -- A player can submit another button while one link is uncached.
    -- Only retain partial evidence to prevent a duplicate submission.
    -- Ranking and claiming still require every link.
    if remember and GetQuestItemInfo then
      local ok, _, _, _, _, _, id = pcall(GetQuestItemInfo, "choice", i)
      if ok and positiveInteger(publicValue(id)) and tostring(id) ~= item then
        ids[#ids+1] = tostring(id)
      end
    end
    if item then ids[#ids+1] = item elseif not remember then return end
  end
  return table.concat(ids, ",")
end

local function rewardChanged(page, offer, title)
  return (page.offer and page.offer ~= offer) or (page.title and page.title ~= title)
end

local function expectedChoiceCount(id)
  local items = QuestRelayRewardChoices and QuestRelayRewardChoices[id]
  if items == 0 then return 0 end
  if items then return #items, items end
end

-- A partial list for the next quest can have exactly the previous
-- quest's count, title and NPC. The client may reorder the buttons.
local function matchesRewardItems(items, offer)
  if not offer or offer == "" then return false end
  local remaining = {}
  for _, id in ipairs(items) do remaining[id] = (remaining[id] or 0) + 1 end
  for item in offer:gmatch("%d+") do
    local id = tonumber(item)
    if not remaining[id] then return false end
    remaining[id] = remaining[id] > 1 and remaining[id] - 1 or nil
  end
  return not next(remaining)
end

-- Only used to suppress a duplicate after a submission under the wrong
-- quest ID. The clicked reward can be visible alongside stale buttons.
-- Overlap must never be used to authorize an automatic hand-in.
local function sharesSubmittedReward(items, offer)
  if type(items) ~= "table" then return false end
  for item in offer:gmatch("%d+") do
    local id = tonumber(item)
    for _, listed in ipairs(items) do
      if id == listed then return true end
    end
  end
  return false
end

-- A dismissed offer may reopen in a different order. A pending claim
-- or a submitted exchange still needs its original button order.
local function sameClosedOffer(previous, current)
  if previous == current then return true end
  if not previous or not current then return false end
  local items = {}
  for id in previous:gmatch("%d+") do items[#items+1] = tonumber(id) end
  return matchesRewardItems(items, current)
end

-- Keep the initial offer during a redraw, but never require the same
-- incomplete list on a fresh visit. The ID can load after the buttons.
local function knownOffer(id, offer)
  local expected, items = expectedChoiceCount(id)
  if expected == 0 and offer ~= "" then return end
  if items and not matchesRewardItems(items, offer) then return end
  return offer
end

-- A single choice can be submitted without clicking its button. Keep
-- items seen on refresh, even if their links disappear before the hook.
-- This history can only suppress a duplicate, never approve a choice.
local function observedRewardItems(page, offer)
  local seen = page.shown
  if not seen or seen == "" then return offer end
  if not offer or offer == "" or seen == offer then return seen end
  for id in offer:gmatch("%d+") do
    if not ("," .. seen .. ","):find("," .. id .. ",", 1, true) then seen = seen .. "," .. id end
  end
  return seen
end

-- Only probe slots beyond GetNumQuestChoices. During a redraw an actual
-- item can appear there before the count catches up.
local function extraRewardItem(index)
  local link = readDialogueValue(GetQuestItemLink, "choice", index)
  if type(link) == "string" and link ~= "" then return "link" end
  if not GetQuestItemInfo then return end
  local ok, name, icon, count, quality, usable, id = pcall(GetQuestItemInfo, "choice", index)
  if not ok then return end
  name, icon, count = publicValue(name), publicValue(icon), publicValue(count)
  quality, usable, id = publicValue(quality), publicValue(usable), publicValue(id)
  -- Forever returns a usable stack of one for an unused slot (observed
  -- on Bodley's Unfortunate Fate). Only ignore that exact placeholder.
  if name == "" and icon == 134400 and count == 1 and quality == 0 and usable == true and id == 0 then return end
  if positiveInteger(id) or (type(name) == "string" and name:find("%S")) then return "item" end
  if count == 0 and (not icon or icon == 0 or icon == 134400)
      and (not quality or quality == 0 or quality == 1) then return end
  if positiveInteger(count) or positiveInteger(quality) or positiveInteger(icon)
      or (type(icon) == "string" and icon:find("%S")) then return "loading item" end
end

function QuestRelay:RewardChoiceCount()
  local n = readDialogueValue(GetNumQuestChoices)
  if n ~= 0 and not positiveInteger(n) then return nil, "count unavailable" end
  if QuestInfoFrame then
    local rewards = QuestInfoFrame.rewardsFrame
    local prompt = rewards and rewards.ItemChooseText
    if n == 0 and prompt and readDialogueValue(prompt.IsVisible, prompt) then return nil, "choice prompt visible" end
    for index = n + 1, 6 do
      local button = rewards and rewards.RewardButtons and rewards.RewardButtons[index]
      if button and button.type == "choice" and readDialogueValue(button.IsVisible, button) then
        return nil, "visible choice " .. index
      end
      local extra = extraRewardItem(index)
      if extra then return nil, extra .. " in slot " .. index end
    end
  end
  return n
end

local function rewardChoiceKind(choices, unlisted, stacks)
  if not GetQuestItemInfo then return "unknown" end
  local offers, usable = {}, false
  local read = QuestRelay.GearItemInfo or (C_Item and C_Item.GetItemInfo) or GetItemInfo
  for index = 1, choices do
    local offer = QuestRelay:RewardChoice(index)
    if not offer then return "unknown" end
    -- Outside the catalog a copied button can hide a still-loading
    -- option. Different rolls or stack sizes remain distinct choices.
    if unlisted then
      for _, previous in ipairs(offers) do
        if previous.count == offer.count and previous.link:match("item:[^|]+") == offer.link:match("item:[^|]+") then
          return "unknown"
        end
      end
    end
    local item = tonumber(offer.link:match("item:(%d+)"))
    if not item or (stacks and not stacks[item]) then return "unknown" end
    if PERSONAL_ITEMS[item] then return PERSONAL_ITEMS[item] end
    if C_MountJournal and C_MountJournal.GetMountFromItem then
      local ok, mount = pcall(C_MountJournal.GetMountFromItem, item)
      if not ok or (issecretvalue and issecretvalue(mount)) then return "unknown" end
      if mount then return "mount" end
    end
    local ok, _, _, quality, _, minimum, _, subtype, _, equipLoc, _, price, classId, subclassId = pcall(read, offer.link)
    if not ok or type(publicValue(quality)) ~= "number" or type(publicValue(equipLoc)) ~= "string"
        or type(publicValue(classId)) ~= "number" or type(publicValue(subclassId)) ~= "number" then return "unknown" end
    if offer.minimum and offer.minimum ~= publicValue(minimum) then return "unknown" end
    if offer.equipLoc and (offer.equipLoc ~= equipLoc or offer.itemClass ~= classId
        or offer.subclass ~= subclassId or offer.subtype ~= publicValue(subtype)) then return "unknown" end
    if classId == MISCELLANEOUS and subclassId == MOUNT then return "mount" end
    if classId == MISCELLANEOUS and subclassId == COMPANION_PET then return "pet" end
    if classId == CONTAINER or classId == QUIVER then return "bag" end
    if classId == RECIPE then return "recipe" end
    if equipLoc == "INVTYPE_TRINKET" then return "trinket" end
    if COSMETIC_SLOTS[equipLoc] then return "cosmetic" end
    if quality >= RARE or (type(offer.quality) == "number" and offer.quality >= RARE) then return "rare" end
    if type(publicValue(price)) == "number" then
      offer.value = price * offer.count
      if stacks then offer.catalogValue = price * stacks[item] end
    end
    offers[index], usable = offer, usable or offer.usable
  end
  if not usable then return "unusable" end
  return nil, offers
end

local personalRewardText = {
  profession = "This quest offers a book that can teach you a profession.",
  assignment = "This quest lets you choose your next assignment.",
  mount = "This quest offers a mount.", pet = "This quest offers a pet.", bag = "This quest offers a bag.",
  recipe = "This quest offers a recipe.", trinket = "This quest offers a trinket.",
  cosmetic = "This quest offers a tabard or shirt.", rare = "This quest offers a rare or epic reward.",
  ["class quest"] = "This is a class quest.", unusable = "This character can't use any of the rewards.",
  unsellable = "None of these rewards has a vendor price.",
  stacks = "The displayed and recorded stack sizes disagree on which reward sells for more.",
  unscored = "A usable reward has a special effect Quest Relay can't score.",
}

-- Several clients report the same reward page more than once.
local function explainManualReward(self, questId, kind)
  if self.personalRewardQuest == questId then return end
  self.personalRewardQuest = questId
  self:Print(personalRewardText[kind] .. " Choose the reward yourself.")
end

local function hasManualReward(choices, page)
  if not QuestInfoFrame then return false end
  local selected = readDialogueValue(rawget, QuestInfoFrame, "itemChoice")
  if selected == 0 then return false end
  -- The submitted button can stay selected until the server replies.
  -- A redraw or another click ends this exception.
  if page and page.submitted and not page.redrawn and page.sentChoice and selected == page.sentChoice
      and page.quest == dialogQuestID() then return false end
  -- Only multi-choice offers have an expected link. The count can fall
  -- during a redraw while the player's original selection is still visible.
  if page and page.expected and page.expected.link then return true end
  choices = choices or QuestRelay:RewardChoiceCount()
  if not choices or choices > 1 then return true end
  -- A page with no reward buttons can leave the last quest's selection
  -- in QuestInfoFrame. Require the catalog and live title to agree first.
  if choices == 0 and positiveInteger(selected) then
    local id, title = dialogQuestID(), rewardTitle()
    if expectedChoiceCount(id) == 0 and rewardTitleMatches(id, title, true) then return false end
  end
  -- A lone reward can be preselected. An out-of-range index is stale.
  return positiveInteger(selected) and selected > choices
end

local function freeHandIn(questId)
  -- The live fee can still be missing when a paid quest opens.
  if QuestRelayQuestFees and QuestRelayQuestFees[questId] then return false end
  local requirements = QuestRelayCompleteHandins and QuestRelayCompleteHandins[questId]
  if requirements and (requirements.money or 0) > 0 then return false end
  if not GetQuestMoneyToGet then return true end
  -- The reward panel can report no fee as nil. Keep failed or restricted
  -- reads distinct from that successful response, including at submission.
  local ok, fee = pcall(GetQuestMoneyToGet)
  if not ok or (issecretvalue and issecretvalue(fee)) then return false end
  return fee == nil or (type(fee) == "number" and fee <= 0)
end

local function preferredReward(self, questId, submitted)
  if QuestRelayDB.settings.autoTurnIn ~= true then return end
  if not freeHandIn(questId) then return end
  -- Class quests in this table have multiple rewards even when the
  -- client has populated only the first button (or none yet).
  if QuestRelayClassQuestRewards and QuestRelayClassQuestRewards[questId] then
    return explainManualReward(self, questId, "class quest")
  end
  local choices = self:RewardChoiceCount()
  if not choices or hasManualReward(choices) then return end
  -- After a submission, the next buttons can appear under the old ID.
  -- Preview their ranking without imposing the previous quest's count.
  -- The actual claim always checks the current ID, count and contact.
  if not submitted then
    local expected, items = expectedChoiceCount(questId)
    if expected and choices ~= expected then return end
    local variant = QuestRelaySharedRewardVariants and QuestRelaySharedRewardVariants[questId]
    if variant then
      local kind, id = dialogueContact()
      if kind and variant.type and (kind ~= variant.type or id ~= variant.id) then return end
    end
    if items and choices == 1 then
      -- Single rewards normally skip the gear comparison. Still
      -- check the button's item ID against its possibly stale link.
      local only = self.RewardChoice and self:RewardChoice(1, true)
      if not only or tonumber(only.link:match("item:(%d+)")) ~= items[1] then return end
      return 1, nil, {only}
    elseif items and not matchesRewardItems(items, rewardOffer()) then return end
  end
  if choices <= 1 then return choices end
  if not questId or QuestRelayDB.settings.autoReward ~= true then return end
  local stacks = not submitted and QuestRelayRewardStacks and QuestRelayRewardStacks[questId]
  local kind, offers = rewardChoiceKind(choices, not (QuestRelayRewardChoices and QuestRelayRewardChoices[questId]), stacks)
  if personalRewardText[kind] then
    explainManualReward(self, questId, kind)
    return
  end
  -- Item data may not be cached yet; leave the choice to the player rather than
  -- picking blind.
  if kind == "unknown" then return end
  -- Prefer a real upgrade for the class, then fall back to the most valuable item.
  if self.BestUpgrade and QuestRelayDB.settings.autoUpgrade == true then
    local upgrade, pending, reason = self:BestUpgrade(choices, self:ActiveSpec(), offers)
    if reason then return explainManualReward(self, questId, reason) end
    if pending then return end
    if upgrade then return upgrade, offers[upgrade].link, offers end
  end
  -- Tokens such as Dawn and Crusade insignias have no vendor price.
  -- Without an upgrade there is no basis for choosing one over another.
  local best, bestPrice = nil, 0
  for index = 1, choices do
    local price = offers[index].value
    if not price then return end
    -- A live tie can have a common winner in both readings.
    if price > bestPrice or (stacks and best and price == bestPrice
        and offers[index].catalogValue > offers[best].catalogValue) then
      best, bestPrice = index, price
    end
  end
  if best then
    -- Never substitute a recorded quantity for the live stack. If the
    -- two readings change the winner, leave the sale decision manual.
    if stacks then
      for _,offer in ipairs(offers) do
        if offer.catalogValue > offers[best].catalogValue then return explainManualReward(self, questId, "stacks") end
      end
    end
    return best, offers[best].link, offers
  end
  explainManualReward(self, questId, "unsellable")
end

function QuestRelay:AutoQuestComplete(_, page, defer)
  if IsShiftKeyDown and IsShiftKeyDown() then return end
  local questId = dialogQuestID()
  if questId and closesPlannedQuest(self, questId) then return end
  -- Spoken delays the click. Check the choice when the window opens and
  -- again before claiming it. A redraw can reset the selected button or
  -- finish loading the items, but the player's choice must stay manual.
  local index, link, ranked
  if questId or defer then index, link, ranked = preferredReward(self, questId) end
  local expected = page and page.expected
  if expected and (index ~= expected.index or link ~= expected.link) then index = nil end
  if defer and index then
    page.expected = {index=index, link=link}
    return true
  end
  if page then page.handled, page.expected = true, nil end
  if index then
    local title = rewardTitle()
    if not rewardTitleMatches(questId, title) then return end
    -- Check the exact buttons that were ranked, even if a redraw
    -- restored the initial order by the time we submit.
    local offer = rewardOffer(ranked)
    if ranked and (not offer or not knownOffer(questId, offer)) then return end
    -- A new button can load before the reported count changes. Use the
    -- same full check here as at ranking, including zero or one choice.
    local count = self:RewardChoiceCount()
    if count ~= (ranked and #ranked or index) or hasManualReward(count) then return end
    if IsShiftKeyDown and IsShiftKeyDown() then return end
    if not freeHandIn(questId) then return end
    if dialogQuestID() ~= questId then return end
    -- Spoken may be the first reader to see the actual quest ID.
    if page then
      if rewardChanged(page, offer, title) then return end
      page.quest, page.offer, page.title = questId, offer, title
    end
    local submitted = pcall(GetQuestReward, index)
    if page then page.submitted = submitted end
  end
end

function QuestRelay:OnQuestAccepted(questId)
  if not questId then return end
  if self.FollowerQuests and self.FollowerQuests[questId] then
    local state = self:State()
    if state and state.interruptedFollower == questId then state.interruptedFollower = nil end
  end
  self:MarkAccept(questId)
  self:RefreshAll()
end

function QuestRelay:OnQuestTurnedIn(questId)
  if not questId then return end
  self:CompleteQuestSteps(questId)
  self:RefreshAll()
end

-- Killing the quest giver is not enough to advance an item-started quest, but
-- it is useful feedback: the next action is looting the starter.
function QuestRelay:OnUnitDied(guid)
  local step = self:CurrentStep()
  if not step or step.kind ~= "accept" or not step.item or not step.npc then return end
  if self.killedStepId == step.id then return end
  if not strsplit then return end
  local ok, _, _, _, _, _, id = pcall(strsplit, "-", guid or "")
  if not ok or tonumber(id) ~= tonumber(step.npc) then return end
  self.killedStepId = step.id
  self:Print((step.npcName or "The target") .. " is dead. Loot the quest starter and use it to accept the quest.")
end

local function isGroupKiller(guid)
  if (issecretvalue and issecretvalue(guid)) or type(guid) ~= "string" then return false end
  local function matches(unit)
    local other = UnitGUID(unit)
    return not (issecretvalue and issecretvalue(other)) and other == guid
  end
  if matches("player") or matches("pet") then return true end
  local raid = IsInRaid and IsInRaid()
  local prefix = raid and "raid" or "party"
  local size = raid and GetNumGroupMembers() or (GetNumSubgroupMembers and GetNumSubgroupMembers()) or 0
  for i = 1, size do
    if matches(prefix .. i) or matches(prefix .. "pet" .. i) then return true end
  end
  return false
end

function QuestRelay:ContinueAfterCombat()
  local frame = self.CombatFrame
  if not frame then
    frame = CreateFrame("Frame")
    self.CombatFrame = frame
  end
  frame:SetScript("OnEvent", function() QuestRelay:HideBlizzardTracker() end)
  frame:RegisterEvent("PLAYER_REGEN_ENABLED")
end

-- Our guide replaces Blizzard's quest tracker, like Factoruide does. The old
-- QuestWatchFrame is laid out by the game, so it is made invisible instead of hidden:
-- hiding it from an addon taints the frame layout and blocks actions later.
function QuestRelay:HideBlizzardTracker()
  local hide = QuestRelayDB.settings.hideTracker ~= false

  local function trackers()
    local out = {}
    if _G.ObjectiveTrackerFrame then out[#out + 1] = _G.ObjectiveTrackerFrame end
    if _G.QuestWatchFrame then out[#out + 1] = _G.QuestWatchFrame end
    return out
  end

  if InCombatLockdown and InCombatLockdown() then
    for _, tracker in ipairs(trackers()) do
      if tracker ~= _G.QuestWatchFrame and tracker.IsProtected and tracker:IsProtected() then
        self:ContinueAfterCombat()
        return
      end
    end
  end

  for _, tracker in ipairs(trackers()) do
    if tracker == _G.QuestWatchFrame then
      tracker:SetAlpha(hide and 0 or 1)
      if tracker.EnableMouse then tracker:EnableMouse(not hide) end
    elseif hide then
      if tracker.Hide then tracker:Hide() end
    else
      if tracker.Show then tracker:Show() end
      if tracker.Update then tracker:Update() end
    end
  end

  if not self.TrackerHooked then
    self.TrackerHooked = true
    for _, tracker in ipairs(trackers()) do
      if tracker ~= _G.QuestWatchFrame and tracker.HookScript then
        -- Opening the quest log shows the tracker again.
        tracker:HookScript("OnShow", function()
          if QuestRelayDB.settings.hideTracker ~= false then QuestRelay:HideBlizzardTracker() end
        end)
      end
    end
  end
end

function QuestRelay:ToggleBlizzardTracker()
  QuestRelayDB.settings.hideTracker = not (QuestRelayDB.settings.hideTracker ~= false)
  self:HideBlizzardTracker()
  self:Print(QuestRelayDB.settings.hideTracker ~= false
    and "Blizzard's quest tracker hidden."
    or "Blizzard's quest tracker shown again.")
end

function QuestRelay:CreateTicker()
  if self.Ticker then return end
  local ticker = CreateFrame("Frame")
  ticker.elapsed = 0
  local mapElapsed = 0
  ticker:SetScript("OnUpdate", function(self, elapsed)
    mapElapsed = mapElapsed + elapsed
    if mapElapsed >= 0.15 then
      mapElapsed = 0
      if QuestRelayDB.settings.minimapRoute or QuestRelayDB.settings.minimapFarmAreas then QuestRelay:UpdateMinimapWalk() end
    end
    self.elapsed = self.elapsed + elapsed
    if self.elapsed >= 1 then
      self.elapsed = 0
      if QuestRelay.SampleFarm then
        local step = QuestRelay.minimapWalkStep -- selected by RefreshAll even with the minimap hidden
        QuestRelay:SampleFarm(step)
        if QuestRelay.farmSession and QuestRelay.Frame and QuestRelay.Frame:IsVisible() then
          local now = GetTime()
          if not self.lastFarmUI or now - self.lastFarmUI >= 5 then
            self.lastFarmUI = now
            QuestRelay:RefreshUI()
          end
        end
      end
      QuestRelay:CheckTravel()
      if QuestRelay.CheckCurrentObjectives then QuestRelay:CheckCurrentObjectives() end
    end
  end)
  self.Ticker = ticker
end

local function containerSlots(bag)
  if GetContainerNumSlots then return GetContainerNumSlots(bag) end
  if C_Container and C_Container.GetContainerNumSlots then return C_Container.GetContainerNumSlots(bag) end
  return 0
end

local function containerLink(bag, slot)
  if GetContainerItemLink then return GetContainerItemLink(bag, slot) end
  if C_Container and C_Container.GetContainerItemLink then return C_Container.GetContainerItemLink(bag, slot) end
  return nil
end

local function containerItemId(bag, slot)
  if GetContainerItemID then return GetContainerItemID(bag, slot) end
  if C_Container and C_Container.GetContainerItemID then return C_Container.GetContainerItemID(bag, slot) end
  local link = containerLink(bag, slot)
  local id = link and link:match("item:(%d+)")
  return id and tonumber(id) or nil
end

local function containerInfo(bag, slot)
  if GetContainerItemInfo then return GetContainerItemInfo(bag, slot) end
  if C_Container and C_Container.GetContainerItemInfo then
    local info = C_Container.GetContainerItemInfo(bag, slot)
    if info then
      return info.iconFileID, info.stackCount, info.isLocked, info.quality, info.isReadable,
        info.hasLoot, info.hyperlink, info.isFiltered, info.hasNoValue, info.itemID, info.isBound
    end
  end
  return nil
end

local function containerQuestInfo(bag, slot)
  if GetContainerItemQuestInfo then return GetContainerItemQuestInfo(bag, slot) end
  if C_Container and C_Container.GetContainerItemQuestInfo then
    local info = C_Container.GetContainerItemQuestInfo(bag, slot)
    if info then return info.isQuestItem, info.questID, info.isActive end
  end
  return nil
end

local function useContainerItem(bag, slot)
  if UseContainerItem then return UseContainerItem(bag, slot) end
  if C_Container and C_Container.UseContainerItem then return C_Container.UseContainerItem(bag, slot) end
end

-- Item-started quests only enter the log after the starter is used. Use it as
-- soon as it is in the bags, under the same auto-accept setting as NPC quests.
function QuestRelay:UseQuestStarter(step)
  local itemId = tonumber(step and step.item)
  if not itemId or itemId <= 0 then return false end
  if not QuestRelayDB or QuestRelayDB.settings.autoAccept ~= true or self:QuestLogFull() then return false end
  if IsShiftKeyDown and IsShiftKeyDown() then return false end
  if InCombatLockdown and InCombatLockdown() then return false end
  local now = GetTime and GetTime() or 0
  self.questStarterUsed = self.questStarterUsed or {}
  local last = self.questStarterUsed[step.id]
  if last and now - last < 8 then return false end
  for bag = 0, 4 do
    local slots = containerSlots(bag)
    for slot = 1, slots do
      if containerItemId(bag, slot) == itemId then
        self.questStarterUsed[step.id] = now
        useContainerItem(bag, slot)
        self:Print("Using " .. (step.questName or step.title or "the quest starter") .. " to start the quest.")
        return true
      end
    end
  end
  return false
end

local merchantVisit

local function merchantStock(index)
  if C_MerchantFrame and C_MerchantFrame.GetItemInfo then return C_MerchantFrame.GetItemInfo(index) end
  if GetMerchantItemInfo then
    local name, _, price, quantity, count, purchasable, _, extended = GetMerchantItemInfo(index)
    return {name=name, price=price, stackCount=quantity, numAvailable=count, isPurchasable=purchasable, hasExtendedCost=extended}
  end
end

function QuestRelay:MerchantShoppingText(step)
  local buy, item = step and step.vendorPurchase, step and step.shoppingItem
  if not buy or not item or not merchantVisit or self:IsBrowsing() or self:IsDone(step.id) or step ~= self:CurrentStep()
    or buy.npcId ~= self:InteractionNpcId() or buy.npcId ~= step.npc or buy.itemId ~= item.id
    or buy.bagTarget ~= item.bagTarget or not GetMerchantNumItems then return end
  local have, target, bundle = self:ShoppingProgress(step)
  if not have or bundle or have >= target then return end
  local offers, unavailable = {}, {}
  for i = 1, GetMerchantNumItems() do
    local id = GetMerchantItemID and GetMerchantItemID(i)
    if not id and GetMerchantItemLink then
      local link = GetMerchantItemLink(i)
      id = link and tonumber(link:match("item:(%d+)"))
    end
    local stock = id == buy.itemId and merchantStock(i)
    if stock and type(stock.stackCount) == "number" and stock.stackCount >= 1 then
      local needed = target - have
      local lots = math.ceil(needed / stock.stackCount)
      local cost = type(stock.price) == "number" and stock.price * lots
      local text = string.format("%s · %d needed · %d %s of %d", stock.name or ("Item " .. id), needed,
        lots, lots == 1 and "lot" or "lots", stock.stackCount)
      if cost and (cost > 0 or not stock.hasExtendedCost) then
        if lots > 1 then text = text .. " · " .. (GetMoneyString and GetMoneyString(stock.price) or (stock.price .. " copper")) .. " per lot" end
        text = text .. " · " .. (GetMoneyString and GetMoneyString(cost) or (cost .. " copper")) .. " total"
      end
      if stock.hasExtendedCost then
        text = text .. ((cost and cost > 0) and " · additional cost in vendor window" or " · currency or items required")
      end
      if stock.numAvailable == 0 then text = text .. " · out of stock"
      elseif type(stock.numAvailable) == "number" and stock.numAvailable > 0 then text = text .. " · " .. stock.numAvailable .. " in stock" end
      if stock.isPurchasable == false then text = text .. " · unavailable" end
      local choices = (stock.isPurchasable == false or stock.numAvailable == 0) and unavailable or offers
      choices[#choices+1] = text
    end
  end
  if #offers > 0 then return table.concat(offers,"\n") end
  if #unavailable > 0 then return table.concat(unavailable,"\n") end
end

-- Older QR1 guides carried generated prices only in the detail line. Match
-- complete planner phrases so counts, estimated rewards and free-form text
-- never become a bill. Unrecognized local formats remain unknown.
local function legacyCopper(text)
  local values, previous, total = {g=10000, s=100, c=1}, math.huge, 0
  for token in text:gmatch("%S+") do
    local digits, unit = token:match("^(%d+)([gsc])$")
    local value = values[unit]
    if not value or value >= previous then return nil end
    previous, total = value, total + tonumber(digits) * value
  end
  return total > 0 and total < math.huge and total or nil
end

local function plannedPayment(step)
  local amount = (step.kind == "fly" and step.quotedFare) or step.routePaymentCopper
  if type(amount) == "number" and amount >= 0 and amount < math.huge and amount == math.floor(amount) then return amount end
  for line in ((step.detail or "") .. " · "):gmatch("(.-) · ") do
    local quoted
    if step.kind == "fly" then
      if line == "Free flight" then return 0 end
      quoted = line:match("^Base fare (.+)$")
    elseif step.kind == "turnin" then
      quoted = line:match("^Pay (.+)$")
    elseif step.kind == "collect" then
      quoted = line:match("^Budget (.+) before vendor discounts$") or line:match("^Budget (.+) %(base price before vendor discounts%)$") or
        line:match("^Budget (.+) %(Honored with [^()]+%)$") or line:match("^Budget (.+) %(Revered with [^()]+%)$") or
        line:match("^Budget (.+) %(Exalted with [^()]+%)$")
    elseif step.kind == "talk" or step.kind == "use" then
      local gold = line:match("^Pay (%d+) gold in the training window$")
      if gold then quoted = gold .. "g" end
    end
    local copper = quoted and legacyCopper(quoted)
    if copper then return copper end
  end
end

function QuestRelay:NextRoutePayment(after)
  local state = self:State()
  if not state then return end
  local steps = QuestRelay:Steps()
  local start = not state.browsing and self:StepIndex(state.current) or nil
  if after then
    if not start or steps[start] ~= after then return end
    start = start + 1
  end
  -- Prev/Next can preview distant or completed payments. Use actual progress.
  for i = start or 1, #steps do
    local step = steps[i]
    if not state.done[step.id] and not step.optional then
      local amount = plannedPayment(step)
      if amount and amount > 0 then
        if step.kind == "collect" and step.shoppingItem and QuestRelay.BagItemCount then
          local have, target = QuestRelay:ShoppingProgress(step)
          if have and target and have >= target then return end
        end
        return amount, step.title
      end
      -- Standard NPC pickups and travel can lead directly to a charge. An
      -- ordinary hand-in or work objective can earn coins or change the plan.
      local pickup = step.kind == "accept" and (tonumber(step.item) or 0) == 0
      if not pickup and step.kind ~= "travel" and step.kind ~= "hearth" and step.kind ~= "transport" and
          not (step.kind == "fly" and amount == 0) then return end
    end
  end
end

local function repairAtMerchant(visit)
  visit.unpaid = nil
  if not QuestRelayDB or QuestRelayDB.settings.autoRepair ~= true then return end
  if not (CanMerchantRepair and GetRepairAllCost and GetMoney and RepairAllItems) or not CanMerchantRepair() then return end
  local cost, repairable = GetRepairAllCost()
  if type(cost) ~= "number" or cost <= 0 then return end
  local money = GetMoney()
  if type(money) ~= "number" then return end
  local price = GetMoneyString and GetMoneyString(cost) or (cost .. " copper")
  if money < cost then
    visit.unpaid = "Skipped repairs. You need " .. price .. " to repair all equipment."
  elseif repairable then
    local reserve, title = QuestRelay:NextRoutePayment()
    if reserve and money - cost < reserve then
      local amount = GetMoneyString and GetMoneyString(reserve) or (reserve .. " copper")
      visit.unpaid = "Skipped repairs to keep " .. amount .. " for " .. (title or "the next guide payment") .. "."
      return
    end
    RepairAllItems()
    QuestRelay:Print("Repairing equipment for " .. price .. ".")
  end
end

function QuestRelay:SellJunk()
  if not QuestRelayDB or QuestRelayDB.settings.autoSellJunk ~= true then return end
  if not (_G.MerchantFrame and _G.MerchantFrame:IsShown()) then return end
  local sold = 0
  for bag = 0, 4 do
    local slots = containerSlots(bag)
    for slot = 1, slots do
      local link = containerLink(bag, slot)
      if link then
        local _, _, quality, _, _, _, _, _, _, _, sellPrice = GetItemInfo(link)
        local locked = select(3, containerInfo(bag, slot))
        local isQuestItem = containerQuestInfo(bag, slot)
        if quality == 0 and sellPrice and sellPrice > 0 and not locked and not isQuestItem then
          useContainerItem(bag, slot)
          sold = sold + 1
        end
      end
    end
  end
  if sold > 0 then
    self:Print("Sold " .. sold .. " junk item" .. (sold == 1 and "" or "s") .. ".")
  end
end

local function openMerchant()
  if merchantVisit then return end
  local visit = {}
  merchantVisit = visit
  repairAtMerchant(visit)
  local function run()
    if merchantVisit == visit then QuestRelay:SellJunk() end
  end
  if C_Timer and C_Timer.After then
    C_Timer.After(0.4, run)
  else
    run()
  end
end

function QuestRelay:Init()
  self:InitDB()
  self:CreateUI()
  self:CreateCompass()
  self:CreateMapPins()
  self:CreateProfileTicker()
  self:CreateTicker()
  self:HideBlizzardTracker()
  self:UpdateProfile()
  self:RefreshAll()
  -- Open by itself: the first thing a player sees should be the guide or a
  -- clear starting point, not a command they have to remember.
  if QuestRelayDB.settings.autoShow ~= false then
    self:ShowUI()
  end
  if self.automationWelcome then
    self.automationWelcome = nil
    self:ShowAutomationWelcome()
  end
  local guide = self:GetGuide()
  if guide then
    self:Print("|cffffffff" .. (guide.name or "Guide") .. "|r loaded.")
  else
    self:Print("No route imported. Type /qr import or right-click the compass and choose Import route.")
  end
end

local dialogueActions = {
  GOSSIP_SHOW = "AutoQuestGossip", QUEST_GREETING = "AutoQuestGossip",
  QUEST_DETAIL = "AutoQuestDetail", QUEST_PROGRESS = "AutoQuestProgress", QUEST_COMPLETE = "AutoQuestComplete",
}
local dialogueText = { QUEST_DETAIL = "GetQuestText", QUEST_PROGRESS = "GetProgressText", QUEST_COMPLETE = "GetRewardText" }
local frame = CreateFrame("Frame")
local pendingDialogue, rewardPage, closedReward

-- Read the open window without running reward selection or changing a pending action.
function QuestRelay:PrintQuestAutomationStatus()
  local settings = QuestRelayDB.settings
  local function on(value) return value == true and "on" or "off" end
  self:Print("Accept " .. on(settings.autoAccept) .. " · Turn in " .. on(settings.autoTurnIn)
    .. " · Pick rewards " .. on(settings.autoReward) .. " · Prefer upgrades " .. on(settings.autoUpgrade))
  local id = dialogQuestID()
  if not id then return self:Print("No quest ID is visible.") end
  local choices, incomplete = self:RewardChoiceCount()
  local expected = expectedChoiceCount(id)
  local status = {}
  if incomplete then status[#status+1] = incomplete end
  if not rewardTitleMatches(id, rewardTitle()) then status[#status+1] = "title missing or mismatched" end
  if not freeHandIn(id) then status[#status+1] = "fee required or unreadable" end
  if closesPlannedQuest(self, id) then status[#status+1] = "would close a planned quest" end
  if choices and not knownOffer(id, rewardOffer()) then status[#status+1] = "items missing or mismatched" end
  if choices and hasManualReward(choices, rewardPage) then status[#status+1] = "selection already made" end
  if rewardPage and rewardPage.submitted then status[#status+1] = "submitted"
  elseif rewardPage and rewardPage.handled then status[#status+1] = "left for manual turn-in"
  elseif pendingDialogue then status[#status+1] = "waiting for dialogue" end
  self:Print("Quest " .. id .. " · Choices " .. (choices or "incomplete") .. " · Expected "
    .. (expected or "unknown") .. (#status > 0 and " · " .. table.concat(status, " · ") or ""))
end

-- Observe the actual hand-in, including the player's own click. Selecting
-- an item or dismissing the window alone must still allow a fresh visit.
if hooksecurefunc and GetQuestReward then
  pcall(hooksecurefunc, "GetQuestReward", function(index)
    -- A manual submission can see the corrected ID before a redraw.
    -- QUEST_FINISHED may also clear that ID before this hook runs.
    local page = rewardPage or closedReward
    if page then
      page.quest = dialogQuestID() or page.closingQuest or page.quest
      page.sent = page.quest
      -- The player can submit the next offer while the client still
      -- reports the old ID. Remember the buttons if that ID cannot own
      -- them. A redraw can replace a button, or finish loading it,
      -- between selection and submission. Keep evidence from both.
      local offer = rewardOffer(nil, true)
      local title = rewardTitle() or page.shownTitle
      -- The localized window title can identify a new hand-in before
      -- either the quest ID or the quest log title is available.
      local changedTitle = page.title and ((page.shownTitle and page.shownTitle ~= page.title)
        or (title and title ~= page.title))
      local uncertainID = not page.quest or changedTitle or (title and not rewardTitleMatches(page.quest, title))
      local selected = positiveInteger(publicValue(index))
      page.sentOffer = nil
      page.zeroTitle = publicValue(index) == 0 and title or nil
      if selected then
        for _, seen in ipairs({page.clicked or "", offer or "", page.shown or ""}) do
          if seen ~= "" and (uncertainID or not knownOffer(page.quest, seen)) then
            if not page.sentOffer then page.sentOffer = seen
            elseif page.sentOffer ~= seen then page.sentOffer = page.sentOffer .. "," .. seen end
          end
        end
      elseif publicValue(index) == 0 and (uncertainID or page.previousClaim or not knownOffer(page.quest, "")) then
        -- Zero is a real submission. A second quest may have no item
        -- buttons at all, even when the last quest had some.
        page.sentOffer = ""
      end
      page.clicked = nil
      if rewardPage then
        page.sentChoice = selected and index or nil
        page.redrawn = nil
      end
      page.handled, page.submitted, page.expected = true, true, nil
    end
  end)
end

-- Buff changes can move a reward across a cap during narration. Only
-- listen to the frequent stat events while a reward page is open.
local rewardStatEvents = {"UNIT_AURA", "UNIT_MAXHEALTH", "COMBAT_RATING_UPDATE", "PLAYER_TALENT_UPDATE"}
local function watchRewardStats(enabled)
  for _, event in ipairs(rewardStatEvents) do
    if enabled then
      local unitEvent = event == "UNIT_AURA" or event == "UNIT_MAXHEALTH"
      if not (unitEvent and frame.RegisterUnitEvent and pcall(frame.RegisterUnitEvent, frame, event, "player")) then
        pcall(frame.RegisterEvent, frame, event)
      end
    elseif frame.UnregisterEvent then
      pcall(frame.UnregisterEvent, frame, event)
    end
  end
end

local function clearRewardPage(turnIn)
  local page = rewardPage
  if page then
    page.shownTitle = observedRewardTitle(page, rewardTitle())
    page.shown = observedRewardItems(page, rewardOffer(nil, true))
  end
  if page and not page.ended then watchRewardStats(false) end
  -- QUEST_FINISHED can precede or follow the server's confirmation.
  -- Keep only identity and status, never the callbacks or selection. A close
  -- alone is not a submission. Only the hook uses the ID seen at close.
  if page and not turnIn then
    closedReward = {quest=page.quest, closingQuest=dialogQuestID(), offer=knownOffer(page.quest, page.offer), title=page.title,
      confirmed=page.confirmed, previousClaim=page.previousClaim, zeroTitle=page.zeroTitle,
      shown=page.shown, shownTitle=page.shownTitle, clicked=page.clicked, sentOffer=page.sentOffer,
      submitted=page.submitted or (page.sent and page.sent == page.quest), handled=true, ended=true}
  end
  rewardPage = nil
  -- A turn-in ends a quest, not necessarily the window. Retire its
  -- callbacks and marks but still observe clicks and Shift until the
  -- window closes. The next quest may already be on screen with an old ID.
  if turnIn and page then
    -- A confirmed manual hand-in also ends the visit. After a redraw
    -- the same ID may already refer to the next quest's buttons, so
    -- protect any manual gesture on that page until the window closes.
    local finished = page.submitted or (turnIn == "QUEST_TURNED_IN" and not (closedReward and page.quest == closedReward.quest)
      and not page.redrawn and not page.ended)
    rewardPage = {giver=page.giver, quest=page.quest, submitted=finished, sentChoice=page.sentChoice,
      confirmed=turnIn == "QUEST_TURNED_IN" and page.quest, previousClaim=page.previousClaim, zeroTitle=page.zeroTitle,
      sent=turnIn == "QUEST_TURNED_IN" and page.sent,
      shown=page.shown, shownTitle=page.shownTitle, clicked=page.clicked, sentOffer=page.sentOffer,
      offer=page.offer, title=page.title,
      expected=page.submitted and page.expected, handled=true, ended=true}
  end
  QuestRelay.personalRewardQuest = nil
  if QuestRelay.Frame and QuestRelay.HideRewardMarks then QuestRelay:HideRewardMarks() end
end

-- A refresh can reset the selected button and Shift can be released
-- between narration ticks. Remember either override for this visit.
local function keepRewardManual(page)
  -- A manual redraw cancels automation for the visit. The previous
  -- submission still belongs to this ID, even across another close.
  if page.submitted then page.redrawn, page.sent = true, page.quest end
  page.handled, page.expected, page.submitted = true, nil, nil
end

-- A different quest can appear between two narration ticks and leave
-- the old title behind. Once the identity conflicts, retire the click.
local function checkPendingTitle(page, title)
  if not page.expected or page.submitted or not title then return end
  if (page.title and page.title ~= title) or (page.quest and not rewardTitleMatches(page.quest, title)) then
    keepRewardManual(page)
  else
    page.title = title
  end
end

local function manualRewardPage(page)
  if (IsShiftKeyDown and IsShiftKeyDown()) or hasManualReward(nil, page) then
    keepRewardManual(page)
  end
  return page.handled
end

-- A redraw can erase the selected index before the next narration tick.
-- Observe the click without changing Blizzard's selection handler.
local watchedChoices = setmetatable({}, {__mode="k"})
local function onRewardClick(button, mouseButton)
  if rewardPage and (not button.type or button.type == "choice") and mouseButton == "LeftButton" then
    local shown = rewardOffer(nil, true)
    if shown and shown ~= "" then rewardPage.clicked = shown end
    rewardPage.shownTitle = observedRewardTitle(rewardPage, rewardTitle())
    keepRewardManual(rewardPage)
  end
end

local function watchRewardChoices()
  for index = 1, 6 do
    local button = _G["QuestInfoRewardsFrameQuestInfoItem" .. index]
    if button and not watchedChoices[button] and button.HookScript then
      watchedChoices[button] = pcall(button.HookScript, button, "OnClick", onRewardClick)
    end
  end
end

-- A different recommendation on a redraw cancels the pending choice even
-- when the player puts the original equipment back before narration ends.
local function checkPendingReward(page, remember)
  if not page.expected and not remember then return end
  local index, link = preferredReward(QuestRelay, page.quest, page.submitted)
  if not index or (page.expected and (index ~= page.expected.index or link ~= page.expected.link)) then
    keepRewardManual(page)
  elseif not page.expected then
    page.expected = {index=index, link=link}
  end
end

-- Classic can briefly report the previous quest's ID. A correction during
-- the same visit must not undo Shift or a click, or transfer a pending claim.
local function updateRewardQuest(page, id, title)
  local changed = page.quest and id and page.quest ~= id
  -- A submitted page can lose its buttons as the ID corrects. Compare
  -- the submitted items to the catalog even if the live list is empty.
  local items = QuestRelayRewardChoices and QuestRelayRewardChoices[id]
  -- The live title may be localized and the previous quest log entry
  -- unavailable. The same unconfirmed, buttonless hand-in can briefly
  -- appear under two IDs without any other change to the window.
  if changed and items == 0 and page.zeroTitle and page.confirmed ~= page.quest
      and (not title or title == page.zeroTitle) then
    page.sentOffer = ""
  end
  if id and id ~= page.quest and page.sentOffer and
      ((page.sentOffer == "" and items == 0) or sharesSubmittedReward(items, page.sentOffer)
        or sameClosedOffer(page.sentOffer, rewardOffer())) then
    page.handled, page.submitted, page.expected = true, true, nil
    page.sent, page.offer, page.sentOffer = id, page.sentOffer, nil
  elseif changed then
    -- Consecutive turn-ins can skip the close event. The previous
    -- offer must be settled before we allow another automatic choice.
    page.handled, page.expected, page.submitted = not page.submitted, page.submitted and page.expected, nil
    page.redrawn, page.sentOffer, page.clicked = nil, nil, nil
    QuestRelay.personalRewardQuest = nil
  end
  page.quest = id or page.quest
  if changed then page.previousClaim, page.zeroTitle = nil, nil end
  return changed
end

-- Reward links and worn items can finish loading after the quest opens.
-- Refresh labels only. A delayed callback must never claim a reward.
local queueRewardRefresh
local function refreshRewardMarks(page)
  -- A new button can accept a click before we know which quest to label.
  watchRewardChoices()
  manualRewardPage(page)
  page.waiting = nil
  local id, title = dialogQuestID(), rewardTitle()
  page.shownTitle = observedRewardTitle(page, title)
  page.shown = observedRewardItems(page, rewardOffer(nil, true))
  if page.submitted and (not id or id == page.quest) then checkPendingReward(page) end
  if page.ended then
    if not id or id == page.quest then return end
    page.ended = nil
    watchRewardStats(true)
  end
  if not id then
    -- A redraw lost the identity of a pending claim. Restore the marks
    -- when the ID returns, but leave this visit's choice to the player.
    if page.quest and page.expected then page.handled = true end
    QuestRelay:HideRewardMarks()
    page.waiting = true
    return true
  end
  if updateRewardQuest(page, id, title) then
    -- Between consecutive turn-ins the new quest can first appear here,
    -- before QUEST_COMPLETE. Remember this choice without submitting it.
    page.offer, page.title, page.shownTitle = rewardOffer(), title, title
    page.shown = page.offer
    if not page.handled then checkPendingReward(page, true) end
    -- Wait for another read of the new ID before painting its labels.
    QuestRelay:HideRewardMarks()
    page.waiting = true
    queueRewardRefresh(page)
    return true
  end
  -- A title or link can load after the player holds Shift or clicks a
  -- choice. Keep it for the next visit, without restoring automation.
  checkPendingTitle(page, title)
  page.title = page.title or title
  page.offer = page.offer or rewardOffer()
  if not page.handled then checkPendingReward(page) end
  page.waiting = QuestRelay:RefreshRewardMarks()
  return page.waiting
end

-- Apply the same identity and selection checks to slash commands and the
-- settings window as to the game's equipment and quest events.
function QuestRelay.RefreshOpenRewards()
  if rewardPage and QuestRelay.Frame then refreshRewardMarks(rewardPage) end
end

-- Late links and corrected IDs can arrive after the retry window.
-- Coalesce notifications and never queue a retry from a retry.
queueRewardRefresh = function(page)
  if not page or not page.waiting or page.queued then return end
  page.queued = true
  local function refresh()
    if rewardPage == page and page.waiting and QuestRelay.Frame then refreshRewardMarks(page) end
    page.queued = nil
  end
  if C_Timer and C_Timer.After then C_Timer.After(0, refresh) else refresh() end
end

local function showRewardMarks(page)
  local attempts = 0
  local function refresh()
    if rewardPage ~= page or page.refresh ~= refresh or not QuestRelay.Frame then return end
    local pending = refreshRewardMarks(page)
    if C_Timer and C_Timer.After and (attempts == 0 or (pending and attempts < 4)) then
      attempts = attempts + 1
      C_Timer.After(0.1 * attempts, refresh)
    end
  end
  page.refresh = refresh
  refresh()
end

local function spokenReads(event)
  local part = dialogueText[event] and "quests" or "gossip"
  if not (Spoken and Spoken.GetSource and Spoken.IsPartOn and Spoken:GetSource(part) and Spoken:IsPartOn(part)) then return false end
  local reader = VoiceOver and VoiceOver.Addon
  return not (reader and reader.ReadsItself) or reader:ReadsItself(event)
end

-- The progress and reward events can both report the previous ID.
-- A fresh progress page is only a hint until the choices also match.
local function dialogueQuest(event)
  if not dialogueText[event] then return end
  local id = dialogQuestID()
  if event ~= "QUEST_COMPLETE" and id and closedReward then
    closedReward.reopened = id == closedReward.quest
  end
  return id
end

local function automateDialogue(event, reward)
  local previous = pendingDialogue
  pendingDialogue = nil
  if not QuestRelay.Frame or (reward and reward.handled) then return end
  local textAPI = dialogueText[event]
  local page = { event = event, quest = dialogueQuest(event), giver = readDialogueValue(UnitGUID, "npc") }
  -- Keep Shift in effect through a redraw of this page. The usual close,
  -- acceptance and turn-in events still clear it for the next visit.
  if previous and previous.manual and previous.event == event
      and (not page.quest or not previous.quest or previous.quest == page.quest)
      and (not page.giver or not previous.giver or previous.giver == page.giver) then
    previous.quest, previous.giver = previous.quest or page.quest, previous.giver or page.giver
    pendingDialogue = previous
    return
  end
  if IsShiftKeyDown and IsShiftKeyDown() then
    if reward then reward.handled = true else page.manual, pendingDialogue = true, page end
    return
  end
  local method = dialogueActions[event]
  local ok, narrates = pcall(spokenReads, event)
  -- QUEST_COMPLETE can arrive before the ID or title. Use the same cancellable
  -- pending action as narration, even when Spoken isn't reading this page.
  local reading = ok and narrates
  local waitForIdentity = not reading and reward and GetTitleText
    and ((page.quest and not rewardTitle()) or (not page.quest and reward.title))
  if not (C_Timer and C_Timer.After and (reading or waitForIdentity)) then
    QuestRelay[method](QuestRelay, event, reward)
    return
  end
  if reward and not QuestRelay:AutoQuestComplete(event, reward, true) then return end
  pendingDialogue = page
  local function currentPage()
    if pendingDialogue ~= page or page.manual or not QuestRelay.Frame or (reward and rewardPage ~= reward) then return false end
    if reward and manualRewardPage(reward) then
      pendingDialogue = nil
      return false
    end
    if not reward and IsShiftKeyDown and IsShiftKeyDown() then
      page.manual = true
      return false
    end
    if (page.quest and dialogQuestID() ~= page.quest)
        or (page.giver and readDialogueValue(UnitGUID, "npc") ~= page.giver) then
      -- The narration timer can notice a page change before a quest
      -- event. A later redraw must not revive the pending action.
      pendingDialogue = nil
      if reward then
        reward.handled, reward.waiting = true, true
        QuestRelay:HideRewardMarks()
      end
      return false
    end
    return true
  end
  local function act()
    if not currentPage() then return end
    pendingDialogue = nil
    QuestRelay[method](QuestRelay, event, reward)
  end
  -- Spoken defers reading NPC menus by 0.1 seconds; selecting an entry closes
  -- the menu and cancels that read. Populated quest pages are captured at once.
  if not textAPI then C_Timer.After(0.15, act); return end
  local getText = _G[textAPI]
  local function dialogueBody()
    if reward and GetTitleText then
      local title = rewardTitle()
      if not title then return end
      checkPendingTitle(reward, title)
      if waitForIdentity then return title end
    end
    return readDialogueValue(getText)
  end
  local text = dialogueBody()
  if page.quest and text and text ~= "" then C_Timer.After(0, act); return end

  -- When event globals were empty, its 10-Hz watcher needs 0.4 seconds
  -- of stable content after the ID and text appear. Bind the first readable
  -- ID so a different quest at the same NPC cannot inherit a pending click.
  local reads, stable, lastText = 0, 0, nil
  local function waitForText()
    if not currentPage() then return end
    page.quest = page.quest or dialogueQuest(event)
    text = dialogueBody()
    reads = reads + 1
    if page.quest and text and text ~= "" then
      stable = text == lastText and stable + 1 or 1
    else
      stable = 0
    end
    lastText = text
    if waitForIdentity then
      if page.quest and text then act()
      elseif reads < 10 then C_Timer.After(0.1, waitForText)
      else pendingDialogue = nil end
    elseif stable >= 6 or (reads >= 30 and stable == 0) then
      act()
    elseif reads < 36 then
      C_Timer.After(0.1, waitForText)
    else
      pendingDialogue = nil
    end
  end
  C_Timer.After(0.1, waitForText)
end

-- Classic can emit both success events for one boss. Remember the encounter
-- across card changes so a second visit never consumes the first one's kill.
local recentEncounters = {}
local function dungeonEncounterCredit(id)
  if type(id) ~= "number" or id <= 0 or not QuestRelay.CurrentDungeonEncounterStep then return end
  local now = GetTime()
  for encounter, seen in pairs(recentEncounters) do
    if now - seen >= 10 then recentEncounters[encounter] = nil end
  end
  if recentEncounters[id] then return end
  recentEncounters[id] = now
  local step = QuestRelay:CurrentDungeonEncounterStep(id)
  if not step then return end
  local clearOnly = not step.shoppingItem and (not step.objectives or #step.objectives == 0)
    and (not step.rewards or #step.rewards == 0) and (step.quest or 0) == 0
    and not (step.detail or ""):match("^%d+ quests?:")
  if clearOnly or QuestRelay:DungeonRunQuestsComplete(step) then QuestRelay:MarkDone(step.id, true) end
end

frame:RegisterEvent("ADDON_LOADED")
frame:RegisterEvent("PLAYER_LOGIN")
frame:RegisterEvent("PLAYER_ENTERING_WORLD")
frame:RegisterEvent("PLAYER_CONTROL_GAINED")
frame:RegisterEvent("ZONE_CHANGED")
frame:RegisterEvent("ZONE_CHANGED_NEW_AREA")
frame:RegisterEvent("ZONE_CHANGED_INDOORS")
pcall(frame.RegisterEvent, frame, "NEW_MOUNT_ADDED")
frame:RegisterEvent("QUEST_ACCEPTED")
frame:RegisterEvent("QUEST_TURNED_IN")
frame:RegisterEvent("QUEST_LOG_UPDATE")
pcall(frame.RegisterEvent, frame, "BOSS_KILL")
pcall(frame.RegisterEvent, frame, "ENCOUNTER_START")
pcall(frame.RegisterEvent, frame, "ENCOUNTER_END")
pcall(frame.RegisterEvent, frame, "UNIT_SPELLCAST_SUCCEEDED")
frame:RegisterEvent("UPDATE_FACTION")
pcall(frame.RegisterEvent, frame, "FACTION_STANDING_CHANGED")
frame:RegisterEvent("BAG_UPDATE")
pcall(frame.RegisterEvent, frame, "BAG_UPDATE_DELAYED")
frame:RegisterEvent("PLAYER_LEVEL_UP")
frame:RegisterEvent("PLAYER_LOGOUT")
frame:RegisterEvent("PLAYER_XP_UPDATE")
frame:RegisterEvent("TAXIMAP_OPENED")
frame:RegisterEvent("UI_INFO_MESSAGE")
frame:RegisterEvent("HEARTHSTONE_BOUND")
frame:RegisterEvent("GOSSIP_SHOW")
frame:RegisterEvent("GOSSIP_CLOSED")
frame:RegisterEvent("QUEST_GREETING")
frame:RegisterEvent("QUEST_DETAIL")
frame:RegisterEvent("QUEST_PROGRESS")
frame:RegisterEvent("QUEST_COMPLETE")
pcall(frame.RegisterEvent, frame, "QUEST_ITEM_UPDATE")
pcall(frame.RegisterEvent, frame, "GET_ITEM_INFO_RECEIVED")
pcall(frame.RegisterEvent, frame, "ITEM_DATA_LOAD_RESULT")
frame:RegisterEvent("PLAYER_EQUIPMENT_CHANGED")
pcall(frame.RegisterEvent, frame, "MODIFIER_STATE_CHANGED")
frame:RegisterEvent("QUEST_FINISHED")
pcall(frame.RegisterEvent, frame, "UNIT_DIED")
pcall(frame.RegisterEvent, frame, "GROUP_ROSTER_UPDATE")
pcall(frame.RegisterEvent, frame, "PLAYER_FLAGS_CHANGED")
local ok, registered = pcall(frame.RegisterEvent, frame, "PARTY_KILL")
if not ok or registered == false then
  pcall(frame.RegisterEvent, frame, "COMBAT_LOG_EVENT_UNFILTERED")
end
frame:RegisterEvent("NAME_PLATE_UNIT_ADDED")
frame:RegisterEvent("PLAYER_TARGET_CHANGED")
frame:RegisterEvent("MERCHANT_SHOW")
frame:RegisterEvent("MERCHANT_CLOSED")
frame:RegisterEvent("MERCHANT_UPDATE")
for _, event in ipairs({"TRAINER_SHOW", "TRAINER_UPDATE", "TRAINER_CLOSED", "TRAINER_SERVICE_INFO_NAME_UPDATE",
    "SPELLS_CHANGED", "SKILL_LINES_CHANGED", "PLAYER_DEAD", "PLAYER_ALIVE", "PLAYER_UNGHOST", "ADDON_ACTION_BLOCKED"}) do
  pcall(frame.RegisterEvent, frame, event)
end
frame:RegisterEvent("PLAYER_MONEY")

frame:SetScript("OnEvent", function(_, event, arg1, arg2, arg3, arg4, arg5)
  if event == "GROUP_ROSTER_UPDATE" or event == "PLAYER_ENTERING_WORLD" or event == "PLAYER_DEAD"
      or event == "PLAYER_LOGOUT" or event == "ZONE_CHANGED_NEW_AREA" or event == "PLAYER_LEVEL_UP"
      or (event == "PLAYER_FLAGS_CHANGED" and QuestRelay.lastFarmKill and QuestRelay:ShouldPauseForAFK()) then
    QuestRelay.lastFarmKill = nil
  end
  if event == "ADDON_LOADED" then
    if arg1 == "QuestRelay_Guide" then
      QuestRelay:Init()
    elseif arg1 == "QuestRelay_Data" and QuestRelay.Frame then
      QuestRelay:RefreshAll()
    elseif arg1 == "Blizzard_WorldMap" then
      QuestRelay:CreateMapPins()
    end
  elseif event == "PLAYER_LOGIN" then
    if not QuestRelay.Frame then QuestRelay:Init() end
  elseif event == "PLAYER_ENTERING_WORLD" then
    QuestRelay.flightTravelRestricted = nil
    if QuestRelay.Frame then
      if QuestRelay.UpdateTrainer then QuestRelay:UpdateTrainer(event) end
      QuestRelay:ResumeProgress()
      local step = QuestRelay:CurrentStep()
      checkReputationFarms(step)
      if step and step.kind == "dungeon" then QuestRelay:CheckCurrentObjectives() end
      QuestRelay:UpdateProfile()
      QuestRelay:HideBlizzardTracker()
      QuestRelay:RefreshAll()
      QuestRelay:CheckTravel()
    end
  elseif event == "PLAYER_CONTROL_GAINED" then
    if QuestRelay.profileTakenOnTaxi then QuestRelay:UpdateProfile() end
  elseif event == "ZONE_CHANGED_INDOORS" or event == "NEW_MOUNT_ADDED" then
    if event == "NEW_MOUNT_ADDED" then QuestRelay.outdoorMountsScanned = nil end
    if QuestRelay.ObserveOutdoorMounts then QuestRelay:ObserveOutdoorMounts() end
    if event == "ZONE_CHANGED_INDOORS" and QuestRelay.Frame then QuestRelay:RefreshAll() end
  elseif event == "PLAYER_DEAD" or event == "PLAYER_ALIVE" or event == "PLAYER_UNGHOST" then
    if QuestRelay.Frame then QuestRelay:RefreshAll() end
  elseif event == "ZONE_CHANGED" or event == "ZONE_CHANGED_NEW_AREA" then
    if QuestRelay.ObserveOutdoorMounts then QuestRelay:ObserveOutdoorMounts() end
    if QuestRelay.Frame then
      QuestRelay:RefreshAll()
      QuestRelay:CheckTravel()
    end
  elseif event == "QUEST_ACCEPTED" or event == "QUEST_TURNED_IN" then
    QuestRelay.flightTravelRestricted = nil
    -- Classic supplies a log index before the accepted quest ID, modern clients just the ID.
    local id = arg1
    if event == "QUEST_ACCEPTED" and type(arg2) ~= "nil" then id = arg2 end
    id = publicValue(id)
    -- After a repeat has reopened, the previous turn-in can arrive
    -- while Spoken is still reading the next progress or reward page.
    local lateRepeat = event == "QUEST_TURNED_IN" and id and
      ((rewardPage and rewardPage.previousRepeat == id and not rewardPage.submitted)
        or (not rewardPage and pendingDialogue and pendingDialogue.event == "QUEST_PROGRESS"
          and closedReward and closedReward.quest == id and closedReward.submitted and closedReward.confirmed ~= id
          and QuestRelay.RepeatableQuests and QuestRelay.RepeatableQuests[id]))
    if lateRepeat and rewardPage then rewardPage.previousRepeat = nil end
    if rewardPage and not lateRepeat then
      if not rewardPage.quest then keepRewardManual(rewardPage)
      elseif rewardPage.quest == id then
        -- The previous turn-in can arrive after a new reward page opens
        -- but before its first refresh corrects the cached quest ID.
        local current = dialogQuestID()
        if current and current ~= id then refreshRewardMarks(rewardPage)
        else clearRewardPage(event) end
      end
    end
    if id and closedReward and id == closedReward.quest then
      if event == "QUEST_ACCEPTED" then closedReward = nil
      else closedReward.submitted, closedReward.confirmed = true, id end
    end
    if not lateRepeat and pendingDialogue and dialogueText[pendingDialogue.event]
        and (not pendingDialogue.quest or pendingDialogue.quest == id) then
      pendingDialogue = nil
    end
    if QuestRelay.Frame and type(id) == "number" and id > 0 then
      if event == "QUEST_ACCEPTED" then QuestRelay:OnQuestAccepted(id) else QuestRelay:OnQuestTurnedIn(id) end
    end
  elseif event == "ENCOUNTER_START" then
    local id = publicValue(arg1)
    if type(id) == "number" then recentEncounters[id] = nil end
  elseif event == "BOSS_KILL" or event == "ENCOUNTER_END" then
    local success = publicValue(arg5)
    if QuestRelay.Frame and (event == "BOSS_KILL" or success == 1 or success == true) then dungeonEncounterCredit(publicValue(arg1)) end
  elseif event == "UNIT_SPELLCAST_SUCCEEDED" then
    if QuestRelay.Frame and publicValue(arg1) == "player" and publicValue(arg3) == TAINT_OF_SHADOW
      and not QuestRelay:IsBrowsing() then
      local step = QuestRelay:CurrentStep()
      if QuestRelay:IsShadowyPotionStep(step) then QuestRelay:MarkDone(step.id, true) end
    end
  elseif event == "UPDATE_FACTION" or event == "FACTION_STANDING_CHANGED" then
    local step = QuestRelay.Frame and QuestRelay:CurrentStep()
    if step and step.reputationTarget and QuestRelay.FarmStandingChanged then QuestRelay:FarmStandingChanged(step) end
    if step and step.reputationTarget and not checkReputationFarms(step) then
      if QuestRelay.RefreshUI and QuestRelay.Frame:IsVisible() then QuestRelay:RefreshUI() end
      if QuestRelay.Compass and QuestRelay.Compass:IsVisible() then QuestRelay:RefreshCompass() end
    end
  elseif event == "BAG_UPDATE" or event == "BAG_UPDATE_DELAYED" then
    QuestRelay.bagCountTime = nil
    local settled = event == "BAG_UPDATE_DELAYED"
    if settled and QuestRelay.NpcMarkerCache and QuestRelay.NpcMarkerCache.watchesBags then
      QuestRelay:InvalidateNpcMarkers()
      QuestRelay:RefreshNpcMarkers()
    end
    local step = QuestRelay.Frame and QuestRelay:CurrentStep()
    if step and ((step.shoppingItem and (not settled or QuestRelay:BundleItems(step))) or testedSample(step)
        or (settled and (QuestRelay:TracksDungeonQuests(step) or QuestRelay:TracksQuestMaterials(step)))) then
      QuestRelay:CheckCurrentObjectives(settled)
      if QuestRelay.Frame:IsVisible() then QuestRelay:RefreshUI() end
      if QuestRelay.Compass and QuestRelay.Compass:IsVisible() then QuestRelay:RefreshCompass() end
    end
  elseif event == "QUEST_LOG_UPDATE" then
    QuestRelay.flightTravelRestricted = nil
    if QuestRelay.Frame then
      QuestRelay:CheckCurrentObjectives()
      QuestRelay:CheckTravel()
      if QuestRelay.Frame:IsVisible() then QuestRelay:RefreshUI() end
      if QuestRelay.Compass and QuestRelay.Compass:IsVisible() then QuestRelay:RefreshCompass() end
      QuestRelay:InvalidateNpcMarkers()
      QuestRelay:RefreshNpcMarkers()
    end
  elseif event == "TAXIMAP_OPENED" then
    if QuestRelay.Frame then QuestRelay:OnFlightMapOpened() end
  elseif event == "UI_INFO_MESSAGE" then
    if QuestRelay.Frame and ERR_NEWTAXIPATH and (publicValue(arg2) or publicValue(arg1)) == ERR_NEWTAXIPATH then
      QuestRelay:OnFlightPointDiscovered()
    end
  elseif event == "HEARTHSTONE_BOUND" then
    if QuestRelay.Frame then QuestRelay:CheckHearthstoneBound() end
  elseif event == "MODIFIER_STATE_CHANGED" then
    -- A brief Shift press can fall entirely between Spoken's text checks.
    if (pendingDialogue or rewardPage) and IsShiftKeyDown and IsShiftKeyDown() then
      if pendingDialogue then pendingDialogue.manual = true end
      if rewardPage then keepRewardManual(rewardPage) end
    end
  elseif event == "QUEST_COMPLETE" and QuestRelay.Frame then
    local giver = readDialogueValue(UnitGUID, "npc")
    local previous = rewardPage
    if previous and giver and previous.giver and previous.giver ~= giver then
      clearRewardPage()
      previous = nil
    end
    -- Never submit twice against the last submitted ID. Reuse the
    -- normal consecutive-quest checks until the new ID is readable.
    local id = dialogQuestID()
    local offer, title = rewardOffer(), rewardTitle()
    local previousRepeat = previous and previous.previousRepeat
    if not previous and closedReward then
      local same = not id or id == closedReward.quest
      if same and not closedReward.submitted and sameClosedOffer(closedReward.offer, offer) then
        closedReward.offer = offer
      end
      local repeats = QuestRelay.RepeatableQuests
      local again = same and closedReward.reopened and repeats and repeats[closedReward.quest]
        and offer and offer == closedReward.offer
      -- Both dismissed offers and repeated exchanges can reopen before
      -- the title loads. Submission still requires a matching live title.
      if same then title = title or closedReward.title end
      if same and rewardChanged(closedReward, offer, title) then
        -- Even a dismissed page can leave a stale ID on the next offer.
        previous = closedReward
      elseif again then
        if closedReward.submitted and closedReward.confirmed ~= closedReward.quest then previousRepeat = closedReward.quest end
        closedReward = nil
      elseif closedReward.submitted then
        previous = closedReward
      end
    end
    local page = {giver=giver or (previous and previous.giver), quest=previous and previous.quest,
      previousRepeat=previousRepeat, confirmed=previous and previous.confirmed,
      zeroTitle=previous and previous.zeroTitle,
      previousClaim=previous and (previous.submitted or previous.previousClaim),
      offer=offer, title=title, shown=offer, shownTitle=title, sentOffer=previous and previous.sentOffer,
      clicked=previous and previous.clicked,
      handled=previous and previous.handled, submitted=previous and previous.submitted,
      expected=previous and previous.expected, sent=previous and previous.sent}
    if not updateRewardQuest(page, id, title) and previous then
      page.redrawn = true
      if not page.submitted and rewardChanged(previous, offer, title or previous.title) then keepRewardManual(page) end
      -- A redraw can briefly replace a button's item. Keep the original
      -- identity until the quest ID changes or a submission confirms it.
      page.offer, page.title = previous.offer or offer, previous.title or title
      page.shownTitle = observedRewardTitle(previous, title)
      page.shown = observedRewardItems(previous, offer)
    end
    -- New buttons can precede their quest ID. Preview those, but do not
    -- carry an identical redraw of a known submission into the next quest.
    if page.submitted then
      local duplicate = previous and id and id == previous.quest and QuestRelayRewardChoices
        and QuestRelayRewardChoices[id] and offer == previous.offer and title == previous.title
        and knownOffer(id, offer)
      checkPendingReward(page, not duplicate)
    end
    if not previous or previous.ended then watchRewardStats(true) end
    rewardPage = page
    automateDialogue(event, page)
    showRewardMarks(page)
  elseif (event == "QUEST_ITEM_UPDATE" or event == "COMBAT_RATING_UPDATE" or event == "PLAYER_TALENT_UPDATE")
      and rewardPage and QuestRelay.Frame then
    refreshRewardMarks(rewardPage)
  elseif event == "GET_ITEM_INFO_RECEIVED" or event == "ITEM_DATA_LOAD_RESULT" then
    queueRewardRefresh(rewardPage)
  elseif event == "PLAYER_EQUIPMENT_CHANGED" and rewardPage and QuestRelay.Frame then
    showRewardMarks(rewardPage)
  elseif (event == "UNIT_AURA" or event == "UNIT_MAXHEALTH") and rewardPage and QuestRelay.Frame
      and publicValue(arg1) == "player" and (event == "UNIT_AURA" or (QuestRelayDB.settings.gearResistance or 0) > 0) then
    refreshRewardMarks(rewardPage)
  elseif dialogueActions[event] then
    if rewardPage then clearRewardPage() end
    automateDialogue(event)
  elseif event == "GOSSIP_CLOSED" then
    lastDialogue, lastSpeaker = nil, nil
    if pendingDialogue and not dialogueText[pendingDialogue.event] then pendingDialogue = nil end
  elseif event == "QUEST_FINISHED" then
    pendingDialogue = nil
    if closedReward then closedReward.reopened = nil end
    clearRewardPage()
  elseif event == "UNIT_DIED" then
    if QuestRelay.Frame then QuestRelay:OnUnitDied(arg1) end
  elseif event == "PARTY_KILL" then
    if QuestRelay.Frame and isGroupKiller(arg1) then QuestRelay:RecordGrindKill(arg2) end
  elseif event == "COMBAT_LOG_EVENT_UNFILTERED" and QuestRelay.Frame and CombatLogGetCurrentEventInfo then
    local _, subevent, _, killer, _, _, _, victim, name = CombatLogGetCurrentEventInfo()
    if subevent == "PARTY_KILL" and isGroupKiller(killer) then QuestRelay:RecordGrindKill(victim, name) end
  elseif event == "NAME_PLATE_UNIT_ADDED" then
    if QuestRelay.Frame and arg1 then QuestRelay:UpdateNpcMarker(arg1) end
  elseif event == "PLAYER_TARGET_CHANGED" then
    if QuestRelay.Frame then QuestRelay:RefreshNpcMarkers() end
  elseif event == "ADDON_ACTION_BLOCKED" then
    if QuestRelay.TrainerPurchaseBlocked then QuestRelay:TrainerPurchaseBlocked(publicValue(arg1),publicValue(arg2)) end
  elseif event == "TRAINER_SHOW" or event == "TRAINER_UPDATE" or event == "TRAINER_CLOSED" or event == "TRAINER_SERVICE_INFO_NAME_UPDATE"
    or event == "SPELLS_CHANGED" or event == "SKILL_LINES_CHANGED" then
    if event == "SPELLS_CHANGED" or event == "SKILL_LINES_CHANGED" then QuestRelay.RefreshOpenRewards() end
    if QuestRelay.Frame and QuestRelay.UpdateTrainer then
      QuestRelay:UpdateTrainer(event)
      local step = QuestRelay:CurrentStep()
      if step and step.professionProgress and event == "SKILL_LINES_CHANGED" then
        QuestRelay:CheckCurrentObjectives()
        QuestRelay:RefreshAll()
      end
      if step and step.trainerLesson then
        if event == "SPELLS_CHANGED" or event == "SKILL_LINES_CHANGED" then QuestRelay:CheckCurrentObjectives() end
        QuestRelay:RefreshAll()
      end
      if QuestRelay.RefreshTrainingControls then QuestRelay:RefreshTrainingControls() end
    end
  elseif event == "MERCHANT_SHOW" or event == "MERCHANT_UPDATE" then
    if QuestRelay.Frame then
      if event == "MERCHANT_SHOW" then openMerchant() end
      if merchantVisit and QuestRelay.RefreshUI and QuestRelay.Frame:IsVisible() then QuestRelay:RefreshUI() end
    end
  elseif event == "PLAYER_MONEY" then
    if merchantVisit and merchantVisit.unpaid and MerchantFrame and MerchantFrame:IsShown() then
      repairAtMerchant(merchantVisit)
    end
  elseif event == "MERCHANT_CLOSED" then
    if merchantVisit and merchantVisit.unpaid and QuestRelayDB.settings.autoRepair == true then
      QuestRelay:Print(merchantVisit.unpaid)
    end
    merchantVisit = nil
    if QuestRelay.Frame and QuestRelay.RefreshUI and QuestRelay.Frame:IsVisible() then QuestRelay:RefreshUI() end
  elseif event == "PLAYER_LEVEL_UP" then
    QuestRelay.RefreshOpenRewards()
    if QuestRelay.Frame then QuestRelay:RefreshAll() end
  elseif event == "PLAYER_XP_UPDATE" then
    if QuestRelay.Frame then QuestRelay:RefreshUI() end
  elseif event == "PLAYER_LOGOUT" then
    pendingDialogue, rewardPage, closedReward = nil, nil, nil
    QuestRelay:UpdateProfile()
  end
end)
