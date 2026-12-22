-- Draw only the terrain polylines supplied by the planner. A boarding approach
-- and a walk after landing are separate paths, even when they share a guide card.
local world = { lines = {}, paths = {} }
local head = { lines = {} } -- Only this segment needs to move between turns.
local mini = { lines = {} }
local WORLD_LINES, MINI_LINES = 512, 128
local walkSlot = {previousArrival = 0, approach = 1, rejoin = 1, arrival = 2}

local function beginDrawing(view, parent, level)
  local frame = view.frame
  if not frame then
    frame = CreateFrame("Frame", nil, parent)
    frame:SetAllPoints(parent)
    frame:SetFrameLevel(level)
    view.frame = frame
  elseif frame:GetParent() ~= parent then
    frame:SetParent(parent)
    frame:ClearAllPoints()
    frame:SetAllPoints(parent)
  end
  view.used = 0
  frame:Show()
end

local function lineBetween(view, anchor, x1, y1, x2, y2, thickness, current)
  local index = view.used + 1
  local line = view.lines[index]
  if not line then
    line = view.frame:CreateLine(nil, "ARTWORK")
    line:SetTexture("Interface\\Buttons\\WHITE8X8")
    view.lines[index] = line
  end
  if current then
    line:SetVertexColor(1, 0.80, 0.32, 0.94)
  else
    line:SetVertexColor(0.52, 0.73, 1, 0.78)
  end
  line:SetThickness(thickness)
  line:SetStartPoint(anchor, view.frame, x1, y1)
  line:SetEndPoint(anchor, view.frame, x2, y2)
  line:Show()
  view.used = index
end

local function finishDrawing(view)
  for index = view.used + 1, #view.lines do view.lines[index]:Hide() end
end

-- Return the source continent's offset and extent in the open map's space.
local function mapTransform(self, source, target)
  if source == target then return 0, 0, 1, 1 end
  if target == 947 then -- The Azeroth overview includes both world instances.
    if C_Map and C_Map.GetMapRectOnMap then
      local left, right, top, bottom = C_Map.GetMapRectOnMap(source, target)
      if left and right and top and bottom and right > left and bottom > top then
        return left, top, right - left, bottom - top
      end
    end
    return
  end
  local src, dst = self:WalkMapBounds(source), world.bounds
  if not src then world.retry = true end
  if src and dst and src.id == dst.id then
    return (src.west - dst.west) / dst.width, (src.north - dst.north) / dst.height,
      src.width / dst.width, src.height / dst.height
  end
end

-- Intersect a segment's parameter interval with one axis of the map rectangle.
local function clipAxis(origin, delta, first, last)
  if delta == 0 then
    if origin >= 0 and origin <= 1 then return first, last end
    return
  end
  local a, b = -origin / delta, (1 - origin) / delta
  if a > b then a, b = b, a end
  first, last = math.max(first, a), math.min(last, b)
  if first < last then return first, last end
end

local function worldSegment(view, x1, y1, x2, y2, current)
  local dx, dy = x2 - x1, y2 - y1
  if dx == 0 and dy == 0 then return end
  local first, last = clipAxis(x1, dx, 0, 1)
  if first then first, last = clipAxis(y1, dy, first, last) end
  if first then
    lineBetween(view, "TOPLEFT", (x1 + dx * first) * world.width, -(y1 + dy * first) * world.height,
      (x1 + dx * last) * world.width, -(y1 + dy * last) * world.height, 3 / world.scale, current)
  end
end

local function drawWorldPath(self, encoded, current, firstPoint)
  local source, points
  if type(encoded) == "table" then source, points = encoded[1].mapID, encoded
  else source, points = self:DecodeWalk(encoded) end
  if not points or firstPoint >= #points then return end
  local left, top, sx, sy = mapTransform(self, source, world.map)
  if not left then return end
  local x1, y1 = left + sx * points[firstPoint].x, top + sy * points[firstPoint].y
  for i = firstPoint + 1, #points do
    if world.used >= WORLD_LINES - 1 then return end
    local x2, y2 = left + sx * points[i].x, top + sy * points[i].y
    worldSegment(world, x1, y1, x2, y2, current)
    x1, y1 = x2, y2
  end
end

local function hideTrail()
  if world.frame then world.frame:Hide() end
  if head.frame then head.frame:Hide() end
end

function QuestRelay:HideWorldWalk()
  hideTrail()
  if self.DrawWorldFarm then self:DrawWorldFarm(nil) end
end

function QuestRelay:RefreshWorldWalk(canvas, map, width, height, scale)
  local settings = QuestRelayDB.settings
  local current = (settings.mapRoute or settings.worldFarmAreas) and self:CurrentStep()
  if not current or not canvas or not map then return self:HideWorldWalk() end
  if self.DrawWorldFarm then self:DrawWorldFarm(settings.worldFarmAreas and current, canvas, map, width, height, scale) end
  if not settings.mapRoute then return hideTrail() end
  local steps = self:Steps()
  local newStep = world.current ~= current or world.steps ~= steps
  if newStep then
    world.current, world.steps, world.start = current, steps, self:StepIndex(current.id)
  end
  if not world.start then return hideTrail() end
  local _, _, _, status = self:ActiveWalk(current)
  local points, turn, fraction, _, leg = self:LastWalkProgress(current)
  local slot = walkSlot[leg]
  local riding = status == "In transit"
  local changed = newStep or world.slot ~= slot or world.turn ~= turn or world.riding ~= riding
    or world.canvas ~= canvas or world.map ~= map or world.width ~= width
    or world.height ~= height or world.scale ~= scale
  if world.map ~= map then world.bounds = nil end
  world.canvas, world.map, world.width, world.height, world.scale = canvas, map, width, height, scale
  -- If boarding advanced the guide, the active landing walk is on the prior card.
  local previous = steps[world.start - 1]
  local landing = previous and (slot == 0 or self:HasIncomingWalk(current)) and previous.arrivalPath or nil
  if world.paths[0] ~= landing then changed = true end
  world.paths[0] = landing
  -- Panning moves the canvas parent without requiring a new projection.
  for offset = 0, 2 do
    local step = steps[world.start + offset]
    if step and self:IsBagPickupStep(step) then step = nil end
    if step and offset > 0 and self:IsDone(step.id) then step = nil end
    local index = offset * 2 + 1
    local approach, arrival = step and step.walkPath, step and step.arrivalPath
    if offset == 0 and self:IsHearthBindStep(step) then arrival = nil end
    if offset > 0 and approach and approach == world.paths[index - 1] then approach = nil end
    if offset == 0 and (leg == "rejoin" or (leg == "approach" and not approach)) then approach = points end
    if offset == 0 and (slot == 2 or (riding and slot == 1)) then approach = nil end
    if world.paths[index] ~= approach or world.paths[index + 1] ~= arrival then changed = true end
    world.paths[index], world.paths[index + 1] = approach, arrival
  end
  if not next(world.paths) then return hideTrail() end
  changed = changed or world.retry or not world.frame
  if map ~= 947 and not world.bounds then world.bounds = self:WalkMapBounds(map) end
  if changed then
    world.retry = map ~= 947 and not world.bounds
    world.slot, world.turn, world.riding = slot, turn, riding
    beginDrawing(world, canvas, 9990) -- below Quest Relay's numbered pins
    for index = 0, 6 do
      if world.paths[index] then
        local first = world.paths[0] and 0 or (world.paths[1] and 1 or 2)
        local active = not riding and index == (slot or first)
        drawWorldPath(self, world.paths[index], active, index == slot and turn or 1)
      end
    end
    finishDrawing(world)
  else
    world.frame:Show()
  end
  if not slot or not world.paths[slot] or riding or fraction == 1 then
    if head.frame then head.frame:Hide() end
  elseif changed or fraction ~= world.fraction or not head.frame then
    beginDrawing(head, canvas, 9991)
    local a, b = points[turn - 1], points[turn]
    local left, top, sx, sy = mapTransform(self, a.mapID, map)
    if left then
      worldSegment(head, left + sx * (a.x + (b.x - a.x) * fraction), top + sy * (a.y + (b.y - a.y) * fraction),
        left + sx * b.x, top + sy * b.y, true)
    end
    finishDrawing(head)
  else
    head.frame:Show()
  end
  world.fraction = fraction
end

-- Classic clients without C_Minimap.GetViewRadius expose six zoom levels.
-- These are the ground diameters in yards, before conversion to frame units.
local outside = { [0] = 1400 / 3, 400, 1000 / 3, 800 / 3, 200, 400 / 3 }
local inside = { [0] = 300, 240, 180, 120, 80, 50 }
local function minimapRadius()
  if C_Minimap and C_Minimap.GetViewRadius then
    local radius = C_Minimap.GetViewRadius()
    if radius and radius > 0 then return radius end
  end
  local zoom = Minimap.GetZoom and Minimap:GetZoom()
  if not zoom then return end
  local indoor = IsIndoors and IsIndoors()
  if GetCVar then
    local inZoom, outZoom = tonumber(GetCVar("minimapInsideZoom")), tonumber(GetCVar("minimapZoom"))
    if inZoom and outZoom and inZoom ~= outZoom then indoor = zoom == inZoom end
  end
  local diameter = (indoor and inside or outside)[zoom]
  return diameter and diameter / 2
end

-- Clip in yard space before rotating or scaling. This also preserves crossings
-- whose endpoints are both beyond the rim of the minimap.
local function clipCircle(x, y, dx, dy, radius)
  local length2 = dx * dx + dy * dy
  if length2 == 0 then return end
  local cross = x * dy - y * dx
  local disc = radius * radius * length2 - cross * cross
  if disc <= 0 then return end
  local middle, half = -(x * dx + y * dy) / length2, math.sqrt(disc) / length2
  local first, last = math.max(0, middle - half), math.min(1, middle + half)
  if first < last then return first, last end
end

local function hideMinimap()
  if mini.frame then mini.frame:Hide() end
end

function QuestRelay:RefreshMinimapWalk()
  self.minimapWalkStep = self:CurrentStep()
  self:UpdateMinimapWalk()
end

-- Guide changes select the step. Movement only reprojects that step's trail.
function QuestRelay:UpdateMinimapWalk()
  local settings = QuestRelayDB and QuestRelayDB.settings
  if not (settings and (settings.minimapRoute or settings.minimapFarmAreas) and Minimap and Minimap:IsVisible()) then
    if self.DrawMinimapFarm then self:DrawMinimapFarm(nil) end
    hideMinimap()
    return
  end
  local step = self.minimapWalkStep
  local radius = minimapRadius()
  if self.DrawMinimapFarm then self:DrawMinimapFarm(settings.minimapFarmAreas and step, radius) end
  if not settings.minimapRoute or not step or self:CombatLevelWait(step) then return hideMinimap() end
  if not radius then return hideMinimap() end
  local source, points, nextPoint = self:ActiveWalk(step, radius)
  if not source or not points then return hideMinimap() end
  local confirmed, turn, fraction = self:LastWalkProgress(step)
  if points == confirmed then
    nextPoint = turn
  else
    fraction = 0
  end
  if nextPoint == #points and fraction == 1 then return hideMinimap() end
  local bounds = self:WalkMapBounds(source)
  local instance, north, west = self:PlayerWorldPos()
  if not bounds or bounds.id ~= instance or not north or not west then return hideMinimap() end
  local rotate = GetCVar and GetCVar("rotateMinimap") == "1"
  local heading = 0
  if rotate then heading = GetPlayerFacing and GetPlayerFacing() end
  local width, height = Minimap:GetWidth(), Minimap:GetHeight()
  if not heading or math.min(width, height) <= 3 then return hideMinimap() end
  if mini.points == points and mini.nextPoint == nextPoint and mini.fraction == fraction and mini.north == north and mini.west == west
    and mini.heading == heading and mini.radius == radius and mini.width == width and mini.height == height then
    mini.frame:Show()
    return
  end
  mini.points, mini.nextPoint, mini.north, mini.west = points, nextPoint, north, west
  mini.fraction = fraction
  mini.heading, mini.radius, mini.width, mini.height = heading, radius, width, height
  beginDrawing(mini, Minimap, Minimap:GetFrameLevel() + 1)
  local sx, sy = width / (2 * radius), height / (2 * radius)
  local rim = radius - 1.5 / math.min(sx, sy)
  local cos, sin = math.cos(heading), math.sin(heading)
  local left, top = west - bounds.west, bounds.north - north
  local start = math.max(1, nextPoint - 1)
  local a, b = points[start], points[nextPoint]
  local x1 = left - (a.x + (b.x - a.x) * fraction) * bounds.width
  local y1 = top + (a.y + (b.y - a.y) * fraction) * bounds.height
  for i = start + 1, #points do
    local x2, y2 = left - points[i].x * bounds.width, top + points[i].y * bounds.height
    local dx, dy = x2 - x1, y2 - y1
    local first, last = clipCircle(x1, y1, dx, dy, rim)
    if first then
      local ax, ay, bx, by = x1 + dx * first, y1 + dy * first, x1 + dx * last, y1 + dy * last
      lineBetween(mini, "CENTER", (ax * cos + ay * sin) * sx, (ay * cos - ax * sin) * sy,
        (bx * cos + by * sin) * sx, (by * cos - bx * sin) * sy, 3, true)
      if mini.used >= MINI_LINES then break end
    end
    x1, y1 = x2, y2
  end
  finishDrawing(mini)
end
