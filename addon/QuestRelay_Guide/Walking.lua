-- Outdoor walking paths use continent UI map coordinates in hundred-thousandths.
-- World positions use the client's instance ID and north/west axes in yards.
local cache, keys, nextKey = {}, {}, 1
local MAX_POINTS, CACHE_SIZE = 2048, 12
local walkMaps = {[1414] = true, [1415] = true, [2521] = true}

local function parseWalk(encoded)
  local map, cursor = encoded:match("^(%d%d%d%d):()")
  map = tonumber(map)
  if not walkMaps[map] then return end
  local points = {}
  while true do
    local first, last, x, y = encoded:find("^(%d+),(%d+)", cursor)
    if not first or #points >= MAX_POINTS or #x > 6 or #y > 6 then return end
    x, y = tonumber(x), tonumber(y)
    if x > 100000 or y > 100000 then return end
    points[#points + 1] = {mapID = map, x = x / 100000, y = y / 100000}
    if last == #encoded then break end
    if encoded:sub(last + 1, last + 1) ~= ";" then return end
    cursor = last + 2
  end
  if #points >= 2 then return points end
end

function QuestRelay:DecodeWalk(encoded)
  if type(encoded) ~= "string" or #encoded < 12 or #encoded > 5 + 14 * MAX_POINTS then return end
  local points = cache[encoded]
  if points == nil then
    points = parseWalk(encoded) or false
    local old = keys[nextKey]
    if old then cache[old] = nil end
    keys[nextKey], cache[encoded] = encoded, points
    nextKey = nextKey % CACHE_SIZE + 1
  end
  if points then return points[1].mapID, points end
end

-- The continent map is a rectangle in world space. Two samples give the
-- yard scale for both axes without a map API call for each turn.
local bounds = {}
function QuestRelay:WalkMapBounds(map)
  if not map then return end
  if bounds[map] then return bounds[map] end
  local id, north, west = self:WorldPos(map, 0, 0)
  local other, midNorth, midWest = self:WorldPos(map, 0.5, 0.5)
  if not id or not north or not west or not midNorth or not midWest or id ~= other
      or midNorth >= north or midWest >= west then return end
  local b = {id = id, north = north, west = west, height = 2 * (midNorth - north), width = 2 * (midWest - west)}
  if walkMaps[map] then bounds[map] = b end
  return b
end

local function leg(self, encoded)
  local map, points = self:DecodeWalk(encoded)
  if points then return {map = map, points = points} end
end

local function campWalk(self, point)
  if point and (point.zone == 1638 or point.zone == 215)
      and type(point.x) == "number" and type(point.y) == "number" then
    return self.campLiftWalks[string.format("%d:%.2f:%.2f", point.zone, point.x, point.y)]
  end
end

-- Older routes omitted the lift entirely. Guide the missing approach in two
-- parts without inserting a step or consuming the actual flight/quest action.
local function recoverCampWalk(self, state, previous)
  local step = state.step
  if not self.campLiftWalks or not previous or step.walkPath or previous.arrivalPath
      or previous.kind == "transport" or step.kind == "transport" or step.kind == "hearth" then return end
  local to = campWalk(self, step)
  if not to then return end
  -- A flight's departure point may be on the other side of the continent.
  if previous.kind == "fly" and not previous.arrival then return end
  local from = campWalk(self, previous.arrival or previous)
  if not from or from.z == to.z then return end
  state.approach = leg(self, from.toLift)
  state.liftExit = leg(self, to.fromLift)
  state.exitHeight = to.z
  state.liftPrompt = from.z > to.z and "Take lift down" or "Take lift up"
end

local function startStep(self, step)
  local state = {step = step, approach = leg(self, step.walkPath)}
  -- An inn detour returns over the same streets. Only the next step may
  -- use that return walk, via previousArrival, once the bind is finished.
  if not self:IsHearthBindStep(step) then state.arrival = leg(self, step.arrivalPath) end
  -- Taxi and transport automation advance at boarding. The walk after
  -- landing can therefore belong to the card immediately before this one.
  if step.id then
    local steps = self:Steps()
    for i = 1, #steps do
      if steps[i] == step then
        if i > 1 and steps[i - 1].arrivalPath ~= step.walkPath then
          state.previousArrival = leg(self, steps[i - 1].arrivalPath)
        end
        recoverCampWalk(self, state, steps[i - 1])
        break
      end
    end
  end
  self.walkNavigation = state
  return state
end

local TURN_YARDS, CORRIDOR_YARDS = 5, 45
local function deltaSquared(point, x, y, b)
  local dn, dw = (point.y - y) * b.height, (point.x - x) * b.width
  return dn * dn + dw * dw
end

-- Project in yards so a wide continent and a tall one use the same metric.
local function project(a, c, x, y, b)
  local dn, dw = (c.y - a.y) * b.height, (c.x - a.x) * b.width
  local dy, dx = (y - a.y) * b.height, (x - a.x) * b.width
  local length2 = dn * dn + dw * dw
  local t = length2 > 0 and math.max(0, math.min(1, (dy * dn + dx * dw) / length2)) or 0
  return t, (dy - t * dn)^2 + (dx - t * dw)^2
end

-- Rejoin the closest segment on reload or after passing a turn. Keep the
-- earliest segment at a crossing and preserve forward progress on switchbacks.
local function locate(self, path, pc, pn, pw, radius)
  if not path then return end
  local b = self:WalkMapBounds(path.map)
  if not b or b.id ~= pc then return end
  local x, y = (pw - b.west) / b.width, (pn - b.north) / b.height
  local points, best, index, fraction = path.points, radius ^ 2
  local first = path.nextTurn or 2
  if path.retrace and first > 2 then
    -- Keep the current leg at a crossing. Search earlier turns only once
    -- the player has actually left the segment leading to the flight master.
    local _, distanceSquared = project(points[first - 1], points[first], x, y, b)
    if distanceSquared > TURN_YARDS ^ 2 then first = 2 end
  end
  for i = first, #points do
    local t, error2 = project(points[i - 1], points[i], x, y, b)
    if error2 < best then
      index, best, fraction = i, error2, t
      if best < 0.01 or (i == path.nextTurn and best <= TURN_YARDS ^ 2) then break end
    end
  end
  if not index then return end
  local closest = index
  while index < #points and deltaSquared(points[index], x, y, b) <= TURN_YARDS ^ 2 do
    index = index + 1
  end
  local finished = index == #points and deltaSquared(points[index], x, y, b) <= TURN_YARDS ^ 2
  if finished then fraction = 1
  elseif index ~= closest then fraction = project(points[index - 1], points[index], x, y, b) end
  return index, best, finished, fraction
end

function QuestRelay:AtLiftHeight(world, height)
  -- Some clients expose only a zero placeholder for height.
  if UnitPosition then
    local ok, _, _, z, instance = pcall(UnitPosition, "player")
    if ok and not (issecretvalue and (issecretvalue(z) or issecretvalue(instance)))
        and instance == world and type(z) == "number" and z ~= 0 then
      return math.abs(z-height) <= 10
    end
  end
end

local function followCampLift(self, state, pc, pn, pw)
  local exit, approach = state.liftExit, state.approach
  local b = self:WalkMapBounds(exit.map)
  if not b or pc ~= b.id then return end
  local x, y = (pw - b.west) / b.width, (pn - b.north) / b.height
  local distance2 = math.min(deltaSquared(approach.points[#approach.points], x, y, b),
    deltaSquared(exit.points[1], x, y, b))
  local landed
  if distance2 <= 75^2 then
    landed = self:AtLiftHeight(pc, state.exitHeight)
    if not landed and distance2 <= 13^2 then return state.liftPrompt end
  end
  -- Without altitude, wait for a distinct segment beyond the lift. Also
  -- resume on the correct side after reloading farther along the exit walk.
  local radius = distance2 <= 75^2 and 12 or CORRIDOR_YARDS
  if landed or (landed == nil and locate(self, exit, pc, pn, pw, radius)
      and not locate(self, approach, pc, pn, pw, radius)) then
    state.approach, state.liftExit, state.lastPath, state.lastPhase = exit, nil, nil, nil
  end
end

-- The exit walk belongs to this transport or to the next action. Only
-- trust a trail that starts at this landing, away from the approach.
function QuestRelay:OnLiftExitWalk(step, pc, pn, pw, landingNorth, landingWest)
  local encoded = step.arrivalPath
  if not encoded then
    local i = self:StepIndex(step.id)
    local nextStep = i and self:Steps()[i+1]
    encoded = nextStep and nextStep.walkPath
  end
  local exit = leg(self, encoded)
  if not exit then return end
  local first = exit.points[1]
  local world, n, w = self:WorldPos(exit.map, first.x, first.y)
  if world ~= pc or (n-landingNorth)^2 + (w-landingWest)^2 > 8^2 then return end
  if locate(self, leg(self, step.walkPath), pc, pn, pw, 12) then return false end
  return locate(self, exit, pc, pn, pw, 12) ~= nil
end

local function stepWorld(self, step)
  local x, y = tonumber(step.x), tonumber(step.y)
  if x and y and x >= 0 and x <= 100 and y >= 0 and y <= 100 then
    return self:WorldPos(self:MapForZone(step.zoneName, step.zone), x / 100, y / 100)
  end
end

local function leadsToStep(self, state)
  if state.connected ~= nil then return state.connected end
  local path = state.previousArrival
  local b = self:WalkMapBounds(path.map)
  if not b then return end
  local last = path.points[#path.points]
  local id, north, west
  if state.approach then
    local start = state.approach.points[1]
    id, north, west = self:WorldPos(start.mapID, start.x, start.y)
  else
    id, north, west = stepWorld(self, state.step)
  end
  if id and north and west then
    state.connected = id == b.id and deltaSquared(last, (west - b.west) / b.width,
      (north - b.north) / b.height, b) <= CORRIDOR_YARDS ^ 2
    return state.connected
  end
end

-- A player can open the map away from the trail immediately after a flight.
-- The map may preview this leg without moving the live turn-by-turn cursor.
function QuestRelay:HasIncomingWalk(step)
  local state = self.walkNavigation
  return state and state.step == step and not state.approach and not state.lastPath
    and state.previousArrival and leadsToStep(self, state)
end

local function useLeg(state, path, index, fraction, phase, preview)
  if preview then return path.map, path.points, index, nil, phase end
  if index == path.nextTurn and not path.retrace then fraction = math.max(path.fraction, fraction) end
  path.nextTurn, path.fraction = index, fraction
  state.lastPath, state.lastPhase = path, phase
  return path.map, path.points, index, nil, phase, fraction
end

-- Boats and lifts have no taxi flag. On a card that includes terrain
-- guidance, remember standing at its actual dock and then leaving it.
local function trackBoarding(self, state, pc, pn, pw)
  if state.boarded or (state.step.kind ~= "transport" and state.step.kind ~= "fly") then return end
  if not state.boardID then
    state.boardID, state.boardNorth, state.boardWest = stepWorld(self, state.step)
  end
  if not state.boardNorth or not state.boardWest then return end
  local dist2 = (pn - state.boardNorth)^2 + (pw - state.boardWest)^2
  local away = pc ~= state.boardID or dist2 > TURN_YARDS ^ 2
  if state.atBoard and away then
    local departed = pc ~= state.boardID or dist2 > CORRIDOR_YARDS ^ 2
    if state.step.kind == "fly" and UnitOnTaxi then
      -- ActiveWalk has already checked the taxi flag. Walking away without
      -- taking a flight can put the player back before a previously passed turn.
      if departed then state.atBoard = false end
      if state.approach then state.approach.retrace = true end
    elseif departed then
      state.boarded = true
    end
  elseif not away then
    state.atBoard = true
    if state.approach then state.approach.retrace = nil end
  end
end

local function selectWalk(self, state, pc, pn, pw, radius, preview)
  local approach, error2, _, approachFraction
  if not state.boarded then approach, error2, _, approachFraction = locate(self, state.approach, pc, pn, pw, radius) end
  if not state.boarded and state.previousArrival and leadsToStep(self, state) then
    local i, previousError, finished, previousFraction = locate(self, state.previousArrival, pc, pn, pw, radius)
    if i then
      if not approach or (not finished and previousError <= error2 + TURN_YARDS ^ 2) then
        return useLeg(state, state.previousArrival, i, previousFraction, "arrival", preview)
      end
      if not preview then state.previousArrival = nil end
    end
  end
  local arrival, landingError, _, arrivalFraction = locate(self, state.arrival, pc, pn, pw, radius)
  if arrival and (not approach or landingError + TURN_YARDS ^ 2 < error2) then
    if not preview then state.boarded, state.landed = true, true end
    return useLeg(state, state.arrival, arrival, arrivalFraction, "arrival", preview)
  end
  if approach then
    if not preview then state.previousArrival = nil end
    return useLeg(state, state.approach, approach, approachFraction, "approach", preview)
  end
end

-- Active geometry and the index of the next turn. All consumers share one
-- cursor. The input always remains the action step used by quest automation.
function QuestRelay:ActiveWalk(step, previewRadius)
  if not step then self.walkNavigation = nil; return end
  if self.liftBoarding == step then return nil, nil, nil, "Take lift" end
  if self:IsBagPickupStep(step) then self.walkNavigation = nil; return nil, nil, nil, "Use item" end
  local state = self.walkNavigation
  if not state or state.step ~= step then state = startStep(self, step) end
  if UnitOnTaxi and UnitOnTaxi("player") then
    -- The book-next-flight card can already be active during the first
    -- flight. Only its own observed boarding can consume that approach.
    if state.atBoard then state.boarded = true end
    return nil, nil, nil, "In transit"
  end
  local hasWalk = state.rejoin or state.approach or state.arrival or state.previousArrival or state.boarded
  if IsInInstance and IsInInstance() and (hasWalk or self:IsOutdoorNavigationStep(step)) then
    return nil, nil, nil, "Inside instance"
  end
  if not hasWalk then return end
  local pc, pn, pw = self:PlayerWorldPos()
  if not pc or not pn or not pw then return end
  if state.rejoin then
    local path = state.rejoin
    local index, _, finished, fraction = locate(self, path, pc, pn, pw, CORRIDOR_YARDS)
    if finished then
      local dest = path.destination
      if dest.path then
        dest.path.nextTurn, dest.path.fraction = dest.index, dest.fraction
      end
      state.rejoin, state.lastPath, state.lastPhase = nil, nil, nil
    elseif index then
      return useLeg(state, path, index, fraction, "rejoin", false)
    else
      return nil, nil, nil, "Rejoin route again"
    end
  end
  if state.liftExit then
    local prompt = followCampLift(self, state, pc, pn, pw)
    if prompt then return nil, nil, nil, prompt end
  end
  trackBoarding(self, state, pc, pn, pw)
  local map, points, index, _, phase, fraction = selectWalk(self, state, pc, pn, pw, CORRIDOR_YARDS, false)
  if map then return map, points, index, nil, phase, fraction end
  if state.boarded and not state.landed then return nil, nil, nil, "In transit" end
  if previewRadius and previewRadius > CORRIDOR_YARDS then
    return selectWalk(self, state, pc, pn, pw, previewRadius, true)
  end
  if state.landed then return nil, nil, nil, "Off ground path" end
end

-- Pick the walking leg belonging to this action and phase. Approaching a
-- flight after a hearth must never skip directly to the post-flight walk.
function QuestRelay:RejoinLeg(step, instance)
  local state = self.walkNavigation
  if not state or state.step ~= step then state = startStep(self, step) end
  local function sameMap(path)
    local b = path and self:WalkMapBounds(path.map)
    return b and b.id == instance
  end
  if state.landed and sameMap(state.arrival) then return state.arrival end
  if not state.boarded then
    if sameMap(state.previousArrival) and leadsToStep(self,state) and
        (state.lastPath == state.previousArrival or not sameMap(state.approach)) then return state.previousArrival end
    if sameMap(state.approach) then return state.approach end
  end
  if state.boarded and sameMap(state.arrival) then return state.arrival end
end

-- A farm detour or a missing position sample should leave the world map at
-- the furthest confirmed point. Previewing a distant trail cannot advance it.
function QuestRelay:LastWalkProgress(step)
  local state = self.walkNavigation
  local path = state and state.step == step and state.lastPath
  if path then
    local slot = path == state.previousArrival and "previousArrival" or state.lastPhase
    return path.points, path.nextTurn, path.fraction, state.lastPhase, slot
  end
end

function QuestRelay:WalkingTarget(step)
  local _, points, index, reason, phase = self:ActiveWalk(step)
  return points and points[index], index, points, reason, phase
end
