dofile("tests/addon/frames.lua")
dofile("addon/QuestRelay_Guide/Core.lua")
dofile("addon/QuestRelay_Guide/DungeonData.lua")
dofile("addon/QuestRelay_Guide/Compass.lua")
dofile("addon/QuestRelay_Guide/Walking.lua")
SlashCmdList = {}
dofile("addon/QuestRelay_Guide/Commands.lua")
dofile("addon/QuestRelay_Guide/Automation.lua")

local row = {"boat","transport","33","Stranglethorn Vale","26","73","0","","Sail to Ratchet"}
for i = 10, 28 do row[i] = "" end
row[29] = "17:1413:63.55:38.65"
local text = "QR1~Booty Bay ferry~1~60\n" .. table.concat(row, "~")
time = os.time
local current
function QuestRelay:Print() end
function QuestRelay:RefreshAll() end
function QuestRelay:IsBrowsing() return false end
function QuestRelay:CurrentStep() return current end
function QuestRelay:MarkDone(id) assert(id == "boat"); self.finished = true end
UnitName = function() return "Sailor" end
GetRealmName = function() return "Forever" end
QuestRelay:InitDB()
assert(QuestRelay:ImportGuideString(text))
current = QuestRelay:GetGuide().steps[1]
local shore = current.arrival
assert(shore and shore.mapID == 1413 and shore.zone == 17 and shore.x == 63.55 and shore.y == 38.65, "lost destination dock on import")
assert(QuestRelay:EncodeGuideText(QuestRelay:GetGuide()):find(row[29],1,true), "lost dock on export")

local continent, north, west = 0, 26, 73
function QuestRelay:PlayerWorldPos() return continent, north, west end
function QuestRelay:MapForZone(name) if name == "Stranglethorn Vale" then return 1434 end end
function QuestRelay:WorldPos(map,x,y)
  if map == 1413 then return 1, x*100, y*100 end
  if map == 1434 then return 0, x*100, y*100 end
end
QuestRelay:CheckTravel()
assert(not QuestRelay.finished, "standing on the boarding pier completed the sailing")
continent,north,west = 1, 400, 400
QuestRelay:CheckTravel()
assert(not QuestRelay.finished, "an intermediate stop completed the sailing")
continent,north,west = nil,nil,nil
QuestRelay:CheckTravel()
assert(not QuestRelay.finished, "a loading screen completed the sailing")
continent,north,west = 1,63.55,38.65
UnitOnTaxi = function() return true end
QuestRelay:CheckTravel()
assert(not QuestRelay.finished, "flying above the dock completed the sailing")
UnitOnTaxi = nil
UnitIsDeadOrGhost = function() return true end
QuestRelay:CheckTravel()
assert(not QuestRelay.finished, "a ghost at the dock completed the sailing")
UnitIsDeadOrGhost = nil
QuestRelay:CheckTravel()
assert(QuestRelay.finished, "reaching the destination dock should complete the sailing")
current.arrival, QuestRelay.finished = nil,nil
continent,north,west = 0,26,73
QuestRelay:CheckTravel()
assert(not QuestRelay.finished, "a legacy guide without a landing must wait for manual completion")

-- Same map scale and recorded landing coordinates as Forever's two Mesa Elevators.
local lowerWest, upperWest = {31.75,65.87}, {31.32,62.69}
local lowerNorth, upperNorth = {52.22,25.59}, {54.22,26.91}
local originalWorld = QuestRelay.WorldPos
function QuestRelay:WorldPos(map,x,y)
  if map == 1456 then return 1, -850-y*695.833313,516.666626-x*1043.749938 end
  if map == 1414 then return 1, 12799.900391-y*24533.200195,17066.599609-x*36799.810547 end
  return originalWorld(self,map,x,y)
end
function QuestRelay:MapForZone(_,zone) return self.ZoneMaps[zone] end
for _,pair in ipairs({{lowerWest,upperWest,130,0,-32},{upperWest,lowerWest,69,0,30},
                      {lowerNorth,upperNorth,140,-30,20},{upperNorth,lowerNorth,69,30,0}}) do
  local from,to = pair[1],pair[2]
  current = {id="boat",kind="transport",zone=1638,x=from[1],y=from[2],title="Ascenseur",
    arrival={zone=1638,mapID=1456,x=to[1],y=to[2]}}
  continent,north,west = QuestRelay:WorldPos(1456,from[1]/100,from[2]/100)
  QuestRelay:CheckTravel()
  assert(not QuestRelay.finished, "the boarding platform is within 40 horizontal yards of the other floor")
  local _,_,_,status = QuestRelay:ActiveWalk(current)
  assert(status == "Take lift", "suppress directions back to the boarding pin while riding")
  continent,north,west = QuestRelay:WorldPos(1456,to[1]/100,to[2]/100)
  QuestRelay:CheckTravel()
  assert(not QuestRelay.finished, "an overhead map position cannot confirm the lift floor")
  local atNorth, atWest = north, west
  local height = to == lowerWest and 130 or to == lowerNorth and 140 or 69
  UnitPosition = function() return north, west, height, continent end
  QuestRelay:CheckTravel()
  assert(not QuestRelay.finished, "wrong floor at the right XY")
  height = pair[3]
  QuestRelay:CheckTravel()
  assert(QuestRelay.finished, "confirmed landing height should finish a lift without pressing Done")
  QuestRelay.finished, height = nil, 0
  QuestRelay:CheckTravel()
  assert(not QuestRelay.finished, "zero is a placeholder, not altitude")
  north, west = atNorth - pair[4], atWest - pair[5]
  QuestRelay:CheckTravel()
  assert(not QuestRelay.finished, "returning toward the boarding side is not arrival")
  north, west = atNorth + pair[4], atWest + pair[5]
  IsFalling = function() return true end
  QuestRelay:CheckTravel()
  assert(not QuestRelay.finished, "falling past an exit is not arrival")
  IsFalling = nil
  QuestRelay:CheckTravel()
  assert(QuestRelay.finished, "stepping off on the correct side should finish a lift without an altitude reading")
  QuestRelay.finished, UnitPosition = nil, nil
end
-- An already installed 2,127-step route (step 26) must work after an addon update.
current = {id="boat",kind="transport",zone=1638,x=52.22,y=25.59, title="Take the lift to North lift upper landing",
  detail="From North lift lower landing · about 30 sec · Select Done after stepping off at the destination platform",
  arrival={zone=1638,mapID=1456,x=54.22,y=26.91}}
assert(not QuestRelay:DisplayStepDetail(current):find("Select Done",1,true))
continent,north,west = QuestRelay:WorldPos(1456,.52,.312)
QuestRelay:CheckTravel()
assert(QuestRelay.finished, "the upper exit at 52.0, 31.2 must be recognized even on reload")
QuestRelay.finished=nil
-- The walk toward Bloodhoof turns south from the west tower. It can be
-- recorded on the transport itself or on the following travel step.
local trail = "1414:45873,57507;45867,57524;45867,57660;45890,57694"
local guide = QuestRelay:GetGuide()
current = {id="boat",kind="transport",zone=1638,x=31.32,y=62.69,
  arrival={zone=1638,mapID=1456,x=31.75,y=65.87}}
continent,north,west = QuestRelay:WorldPos(1414,.45867,.57660)
QuestRelay:CheckTravel()
assert(not QuestRelay.finished, "being beside a tower is not proof of reaching the lower floor")
current.arrivalPath = trail
QuestRelay:CheckTravel()
assert(QuestRelay.finished, "a turn on the recorded exit walk should complete the lift")
QuestRelay.finished,current.arrivalPath = nil,nil
guide.steps[2] = {kind="travel",id="walk",walkPath=trail}
QuestRelay:CheckTravel()
assert(QuestRelay.finished, "the walk on the next card must also confirm arrival")
QuestRelay.finished,guide.steps[2] = nil,nil
-- Adjacent horizontal docks can be distinguished once the destination is closer.
current = {id="boat",kind="transport",zone=1638,x=20,y=50,
  arrival={zone=1638,mapID=1456,x=22.5,y=50}}
continent,north,west = QuestRelay:WorldPos(1456,.20,.50)
QuestRelay:CheckTravel()
assert(not QuestRelay.finished, "standing at an adjacent pier should not complete the crossing")
continent,north,west = QuestRelay:WorldPos(1456,.225,.50)
QuestRelay:CheckTravel()
assert(QuestRelay.finished, "reaching the nearby destination pier should complete the crossing")
QuestRelay.finished=nil
current.arrival.zone=17
QuestRelay:CheckTravel()
assert(not QuestRelay.finished, "a written or restored boat cannot land in the Barrens using Thunder Bluff coordinates")
local invalid=text:gsub("17:1413:", "17:1456:")
assert(QuestRelay:ImportGuideString(invalid))
assert(not QuestRelay:GetGuide().steps[1].arrival, "a contradictory clipboard landing should stay manual")
print("Transport completion waits for the destination dock")
