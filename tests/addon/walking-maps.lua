-- Run from the project root with luajit tests/addon/walking-maps.lua.
dofile("tests/addon/frames.lua")
dofile("addon/QuestRelay_Guide/Core.lua")
dofile("addon/QuestRelay_Guide/Compass.lua")
dofile("addon/QuestRelay_Guide/Walking.lua")
dofile("addon/QuestRelay_Guide/WalkingMaps.lua")

local api = getmetatable(UIParent).__index
function api:CreateLine()
  local line = self:CreateTexture()
  line.kind = "Line"
  return line
end
function api:SetStartPoint(...) self.startPoint = {...} end
function api:SetEndPoint(...) self.endPoint = {...} end
function api:SetThickness(width) self.thickness = width end
local function linesIn(parent)
  local result = {}
  local function visit(frame)
    for _, child in ipairs(frame.children) do
      if child:IsVisible() then
        if child.kind == "Line" then result[#result + 1] = child else visit(child) end
      end
    end
  end
  visit(parent)
  return result
end
local function near(a, b) return math.abs(a - b) < 0.001 end
local function hasSegment(lines, x1, y1, x2, y2)
  for _, line in ipairs(lines) do
    local a, b = line.startPoint, line.endPoint
    if near(a[3], x1) and near(a[4], y1) and near(b[3], x2) and near(b[4], y2) then return true end
  end
end

local steps = {
  {id="f", kind="fly", walkPath="1415:20000,50000;45000,50000;45000,40000;65000,40000",
    arrivalPath="1415:55000,54000;56000,56000"},
  {id="h", kind="talk", zoneName="Eastern Kingdoms", x=56, y=56},
  {id="r", kind="travel", walkPath="1414:40000,44000;50000,50000"},
}
local current = steps[1]
function QuestRelay:CurrentStep() return current end
function QuestRelay:Steps() return steps end
function QuestRelay:IsDone() return false end
function QuestRelay:MapForZone(zone) if zone == "Eastern Kingdoms" then return 1415 end end

local maps = {
  [1415] = {0,10000,8000,1000,500}, [1414] = {1,10000,8000,1000,500},
  -- This zone occupies the middle fifth of continent 1415 in both dimensions.
  [77] = {0,9600,7800,200,100},
}
local playerX, playerY, playerMap = .4, .5, 1414
function CreateVector2D(x,y) return {x=x, y=y, GetXY=function(p) return p.x,p.y end} end
C_Map = {
  GetWorldPosFromMapPos = function(id, pos)
    local m = maps[id]
    if m then return m[1], CreateVector2D(m[3]-m[5]*pos.y, m[2]-m[4]*pos.x) end
  end,
  GetMapRectOnMap = function(id, target)
    if id == 1415 and target == 947 then return .60,.90,.2,.8 end
  end,
  GetBestMapForUnit = function() return playerMap end,
  GetPlayerMapPosition = function() return CreateVector2D(playerX,playerY) end,
}
local radius, rotating, heading = 100, "0", 0
C_Minimap = {GetViewRadius = function() return radius end}
function GetCVar(key)
  if key == "rotateMinimap" then return rotating end
  return "4"
end
function GetPlayerFacing() return heading end
function IsIndoors() return false end
function Minimap:GetZoom() return 4 end
Minimap:SetSize(200,200)
QuestRelayDB = {settings={mapRoute=true,minimapRoute=true}}
local canvas = CreateFrame("Frame", nil, UIParent)
canvas:SetSize(800,400)

for _, zoom in ipairs({1, 2, 1.25}) do
  canvas:SetScale(zoom)
  QuestRelay:RefreshWorldWalk(canvas, 77, 800, 400, zoom)
  local lines = linesIn(canvas)
  assert(#lines == 4, "Joined separate walks, lost a bend, or drew a different continent")
  assert(hasSegment(lines, 0,-200,200,-200), "The walk entering from off-map was not clipped")
  assert(hasSegment(lines, 200,-200,200,0), "The bend moved off its landmark")
  assert(hasSegment(lines, 200,0,800,0), "The walk leaving the zone was not clipped")
  assert(hasSegment(lines, 600,-280,640,-320), "Missing separate walk after landing")
  assert(lines[1].startPoint[1] == "TOPLEFT" and lines[1].startPoint[2]:GetEffectiveScale() == zoom)
  assert(near(lines[1].thickness * zoom, 3), "World map zoom changed the trail width")
end
QuestRelay:RefreshWorldWalk(canvas, 947, 800, 400, 1)
assert(hasSegment(linesIn(canvas), 528,-200,588,-200), "Walk is misplaced on the whole-world map")
QuestRelay:HideWorldWalk()
assert(#linesIn(canvas) == 0)

-- Both turns are outside the minimap, but the trail crosses it 60 yards north.
playerX, playerY, playerMap = .30, .62, 1415
QuestRelay:RefreshMinimapWalk()
local nearby = linesIn(Minimap)
assert(#nearby == 1 and near(nearby[1].startPoint[4],60) and near(nearby[1].endPoint[4],60),
  "The player must see a nearby path without a fabricated connector from their position")
assert(QuestRelay:WalkingTarget(current) == nil, "A minimap preview moved the compass off its walking corridor")
playerX, playerY = .4, .5
QuestRelay:RefreshMinimapWalk()
local lines = linesIn(Minimap)
assert(#lines == 3 and hasSegment(lines, 50,0,50,50), "Minimap lost the walking bend")
assert(hasSegment(lines, 0,0,50,0), "The minimap still draws the part of the active segment behind the player")
for _, line in ipairs(lines) do
  for _, endpoint in ipairs({line.startPoint,line.endPoint}) do
    assert(endpoint[1] == "CENTER" and endpoint[3]^2 + endpoint[4]^2 <= 10001, "Line escaped the minimap")
  end
end
radius, rotating, heading = 200, "1", math.pi / 2
QuestRelay:RefreshMinimapWalk()
assert(hasSegment(linesIn(Minimap), 0,-25,25,-25), "Rotating or zoomed minimap misplaces east and north")
playerX, playerY = .45, .5
QuestRelay:RefreshMinimapWalk()
assert(#linesIn(Minimap) == 2 and hasSegment(linesIn(Minimap), 0,0,25,0), "Passed segments survived movement")
C_Minimap, rotating = nil, "0" -- Outdoor Classic zoom 4 has a 100 yd radius.
QuestRelay:RefreshMinimapWalk()
assert(hasSegment(linesIn(Minimap), 0,0,0,50), "Classic minimap zoom is not calibrated in yards")
QuestRelayDB.settings.minimapRoute = false
QuestRelay:RefreshMinimapWalk()
assert(#linesIn(Minimap) == 0, "Turning off the setting left stale segments")
QuestRelayDB.settings.minimapRoute = true
playerMap = 1414
QuestRelay:RefreshMinimapWalk()
assert(#linesIn(Minimap) == 0, "The player is on a different continent")
playerMap = 1415
function UnitOnTaxi() return true end
QuestRelay:RefreshMinimapWalk()
assert(#linesIn(Minimap) == 0, "Showed a path in flight")
function UnitOnTaxi() return false end
-- Taxi automation can advance the guide before the player walks from the landing.
current, playerX, playerY = steps[2], .1, .9
QuestRelay:RefreshWorldWalk(canvas, 77, 800, 400, 1)
assert(hasSegment(linesIn(canvas), 600,-280,640,-320), "the current quest must show the landing trail even before rejoining it")
assert(not QuestRelay:WalkingTarget(current), "previewing a distant landing trail may not advance the compass")
current, playerX, playerY = steps[2], .55, .54
QuestRelay:RefreshMinimapWalk()
assert(hasSegment(linesIn(Minimap), 0,0,10,-10), "Advancing at boarding removed the post-landing minimap walk")
QuestRelay:RefreshWorldWalk(canvas, 77, 800, 400, 1)
assert(hasSegment(linesIn(canvas), 600,-280,640,-320), "World map lost the active post-landing walk")
-- Older exports carried the same trail on both cards. A future or current copy
-- must never paint a full second line behind the player's remaining path.
steps[2].walkPath = steps[1].arrivalPath
current, playerX, playerY = steps[1], .4, .5
QuestRelay:RefreshWorldWalk(canvas, 77, 800, 400, 1)
assert(#linesIn(canvas) == 4, "a future duplicate of the landing path was drawn on the taxi card")
current, playerX, playerY = steps[2], .555, .55
QuestRelay:RefreshWorldWalk(canvas, 77, 800, 400, 1)
assert(#linesIn(canvas) == 1 and hasSegment(linesIn(canvas),620,-300,640,-320),
  "the active quest restored the already walked half of the landing trail")
steps[2].walkPath = nil
-- Exercise real world-map ticks, with the minimap and compass out of the loop.
WorldMapFrame = CreateFrame("Frame", nil, UIParent)
function WorldMapFrame:GetCanvas() return canvas end
function WorldMapFrame:GetMapID() return 77 end
function WorldMapFrame:HookScript(event, fn) self:SetScript(event, fn) end
QuestRelayDB.settings.minimapRoute = false
QuestRelay:CreateMapPins()
local function tick(x, y)
  playerX, playerY = x, y
  QuestRelay.MapPinTicker:RunScript("OnUpdate", 0.26)
  return linesIn(canvas)
end
current = steps[1]
local moving = tick(.41, .51)
assert(hasSegment(moving, 40,-200,200,-200), "The world trail must begin at the player's projection")
moving = tick(.43, .51)
assert(hasSegment(moving, 120,-200,200,-200), "Movement within the same segment must shorten the world trail")
moving = tick(.45, .45)
assert(hasSegment(moving, 200,-100,200,0) and #moving == 3, "Walking around the bend must remove the previous segment")
moving = tick(.1, .9)
assert(hasSegment(moving, 200,-100,200,0), "Leaving the path restored the walked portion")
moving = tick(.65, .4)
assert(#moving == 1 and hasSegment(moving, 600,-280,640,-320), "Reaching the endpoint must clear the approach and keep the separate landing leg")
tick(.45,.45)
assert(#linesIn(canvas) == 1, "Walking away after reaching the destination restored the completed trail")
-- The return walk replaces the approach on both maps without changing cards.
local _,detour = QuestRelay:DecodeWalk("1415:42000,52000;43000,52000;43000,50000")
QuestRelay.walkNavigation.rejoin = {map=1415,points=detour,destination={}}
moving = tick(.42,.52)
assert(hasSegment(moving,80,-240,120,-240), "World map did not switch to the calculated return walk")
QuestRelayDB.settings.minimapRoute = true
QuestRelay:RefreshMinimapWalk()
assert(hasSegment(linesIn(Minimap),0,0,10,0), "Minimap did not switch to the calculated return walk")
-- Reaching the flight master does not mean a player has paid for the flight.
local flight = {id="t", kind="fly", zoneName="Eastern Kingdoms", x=65, y=40,
  walkPath=steps[1].walkPath, arrivalPath=steps[1].arrivalPath}
steps, current = {flight}, flight
tick(.65, .4)
QuestRelay:RefreshMinimapWalk()
assert(#linesIn(Minimap) == 0, "the approach ends at the flight master")
-- Walk back along the approach and around the corner to visit a vendor.
tick(.635, .4)
QuestRelay:RefreshMinimapWalk()
assert(hasSegment(linesIn(Minimap),0,0,15,0), "the nearby flight master must still have a visible approach on foot")
tick(.59, .4)
local returned = tick(.45, .46)
local turn, _, _, status = QuestRelay:WalkingTarget(flight)
assert(turn and turn.x == .45 and turn.y == .4 and not status, "walking away on foot must restore the turn back to the flight master")
QuestRelay:RefreshMinimapWalk()
assert(hasSegment(linesIn(Minimap),0,0,0,30), "the minimap must show the approach ahead after walking back")
assert(hasSegment(returned,200,-120,200,0), "the world map must resume at the player's current projection")
-- Returning to the flight master and actually boarding still hands off to the landing leg.
tick(.65, .4)
function UnitOnTaxi() return true end
local inFlight, _, _, ridingStatus = QuestRelay:WalkingTarget(flight)
assert(not inFlight and ridingStatus == "In transit")
QuestRelay:RefreshMinimapWalk()
assert(#linesIn(Minimap) == 0)
function UnitOnTaxi() return false end
tick(.55, .54)
local landingTurn, _, _, _, phase = QuestRelay:WalkingTarget(flight)
assert(landingTurn and landingTurn.x == .56 and landingTurn.y == .56 and phase == "arrival")
-- An inn detour can retrace the same street as the route back to a quest giver.
-- Walking closer to that return path must not put us on it before binding.
local bind = {id="inn", kind="hearth", title="Set hearthstone: Orgrimmar",
  detail="Bind at the inn in Durotar, then return to the route",
  walkPath="1415:45000,50000;50000,50000;55000,50000",
  arrivalPath="1415:55000,50000;48000,52000;45000,50000"}
local onward = {id="next", kind="travel", zoneName="Eastern Kingdoms", x=45, y=50}
current, steps = bind, {bind, onward}
radius, rotating = 100, "0"
tick(.45,.50)
local outbound = tick(.48,.52)
QuestRelay:RefreshMinimapWalk()
local toInn, _, _, _, leg = QuestRelay:WalkingTarget(bind)
assert(leg == "approach" and toInn.x == .5, "crossing the return path must keep the compass pointing toward the inn")
assert(hasSegment(outbound,320,-200,400,-200) and #outbound == 2, "the world map only shows the way to the inn")
assert(hasSegment(linesIn(Minimap),0,10,20,10), "the minimap keeps the same outbound turn")
assert(QuestRelay:RejoinLeg(bind,0).points[1].x == .45, "rejoin must use the path toward the inn")
tick(.55,.5)
assert(select(5,QuestRelay:WalkingTarget(bind)) == "approach", "reaching the inn is not a bind")
current = onward
tick(.55,.5)
local afterBind, _, _, _, returnLeg = QuestRelay:WalkingTarget(onward)
assert(returnLeg == "arrival" and afterBind.x == .48, "the following step can use the walk back after binding")
assert(QuestRelay:DisplayStepDetail(bind) == "Bind at the inn in Orgrimmar, then return to the route",
  "saved bind instructions should name the settlement instead of the surrounding region")
current = nil
QuestRelay:RefreshWorldWalk(canvas, 77, 800, 400, 1)
assert(#linesIn(canvas) == 0, "Finished guide left a stale trail")

-- Use real Kalimdor bounds with a fresh walk cache for a guide made before
-- the Camp Grev'rek tent floor was known. There is no lift card on either leg.
dofile("addon/QuestRelay_Guide/Walking.lua")
dofile("addon/QuestRelay_Guide/RejoinTerrain.lua")
maps[1414] = {1,17066.5996,12799.9004,36799.8105,24533.2002}
maps[1456] = {1,516.6666,-849.99994,1043.74994,695.83331}
maps[1412] = {1,2479.167,266.666,6154.167,4102.082}
function QuestRelay:MapForZone(_, zone) return zone == 1638 and 1456 or 1412 end
local nara = {id="s49",kind="turnin",zone=1638,x=75.65,y=31.61}
local muln = {id="s50",kind="turnin",zone=215,x=33.41,y=22.58,quest=97198,npc=259118}
local taxi = {id="s51",kind="fly",zone=215,x=39.8,y=35.69,flightTo=40}
steps, current = {nara, muln, taxi}, muln
local altitude
function UnitPosition() return 0,0,altitude,1 end
local function here(map, x, y, z)
  playerMap, playerX, playerY, altitude = map, x/100, y/100, z
  QuestRelay:RefreshMinimapWalk()
  local _, points, _, status = QuestRelay:ActiveWalk(current)
  return points, status
end
local down = here(1456,70.8,32.3,159)
assert(down and #linesIn(Minimap) > 0, "missing Elder Rise trail on the minimap")
QuestRelay:RefreshWorldWalk(canvas, 1456, 800, 400, 1)
assert(#linesIn(canvas) > 0, "missing recovery trail on the city map")
local riding, status = here(1456,54.22,26.91,140)
assert(not riding and status == "Take lift down", "stop at the upper landing")
local outside = here(1456,54.22,26.91,69)
assert(outside and outside ~= down, "begin the camp walk when the lift reaches the plain")
assert(here(1412,39.7,16.9,0) == outside and #linesIn(Minimap) > 0, "follow the ramp")
current = taxi
local up = here(1412,33.41,22.58,187)
assert(up and #linesIn(Minimap) > 0, "return from the tent to the lift")
riding, status = here(1456,52.22,25.59,69)
assert(not riding and status == "Take lift up")
local city = here(1456,52.22,25.59,140)
assert(city and city ~= up, "switch to the flight master walk")
assert(here(1412,39.8,35.69,177) == city)
assert(not muln.walkPath and not taxi.walkPath and #steps == 3, "leave saved steps intact")
current = muln
assert(here(1412,39.7,16.9,0) == outside, "reload on the camp trail without a height reading")
QuestRelay.walkNavigation = nil
assert(here(1456,70.8,32.3,0) == down)
assert(not here(1456,52.22,25.59,0), "a lift pin alone cannot prove the player changed floors")
assert(here(1456,52.2,21.5,0) == outside, "stepping off onto the exit walk should resume the trail")
current = taxi
assert(not here(1456,54.22,26.91,0))
assert(here(1456,51.57,30.6,0) == city, "detect the upper exit without a height reading")
steps = {nara,{id="elsewhere",kind="turnin",zone=215,x=33.40,y=22.58}}
current = steps[2]
assert(not here(1456,70.8,32.3,159), "do not invent trails for nearby coordinates")
steps = {nara,{id="custom",kind="turnin",zone=215,x=muln.x,y=muln.y,walkPath="1414:50000,50000;60000,60000"}}
current = steps[2]
assert(not here(1456,70.8,32.3,159), "do not replace a supplied walk")
print("Walking overlays follow terrain, clipping, zoom, heading and active guide changes")
