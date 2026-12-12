-- An exported Arathi walking leg still active during an instance or Kalimdor detour.
dofile("tests/addon/frames.lua")
dofile("addon/QuestRelay_Guide/Core.lua")
dofile("addon/QuestRelay_Guide/DungeonData.lua")
dofile("addon/QuestRelay_Guide/Compass.lua")
dofile("addon/QuestRelay_Guide/Walking.lua")
dofile("addon/QuestRelay_Guide/Automation.lua")

local arathi, ashenvale, continentMap = QuestRelay.ZoneMaps[45], QuestRelay.ZoneMaps[331], 1415
local step = { id="s119", kind="travel", zone=45, zoneName="Arathi Highlands", x=35.70, y=45.27,
  title="Travel to Arathi Highlands", detail="From Hillsbrad Foothills · about 5 min" }
local playerMap, inside, airborne, dead = arathi, false, false, false
local finished, targetMap = false, arathi
function QuestRelay:CurrentStep() return step end
function QuestRelay:IsBrowsing() return false end
function QuestRelay:MarkDone(id) assert(id=="s119"); finished=true end
function IsInInstance() return inside, inside and "party" or "none" end
function UnitOnTaxi() return airborne end
function UnitIsDeadOrGhost() return dead end
function GetPlayerFacing() return 0 end
function CreateVector2D(x,y)
  return {x=x, y=y, GetXY=function(v) return v.x,v.y end}
end
C_Map={
  GetMapInfo=function(map) return {mapID=map} end,
  GetBestMapForUnit=function() return playerMap end,
  GetPlayerMapPosition=function() return CreateVector2D(.357,.4527) end,
  GetWorldPosFromMapPos=function(map,pos)
    return map==ashenvale and 1 or 0, CreateVector2D(-pos.y*1000,-pos.x*1000)
  end,
  GetMapPosFromWorldPos=function() return targetMap, CreateVector2D(.42,.57) end,
}
QuestRelayDB={settings={autoFly=true}}
inside=true
local _,_,_,status=QuestRelay:WalkingTarget(step)
assert(status=="Inside instance")
assert(not QuestRelay:DistanceTo(step), "an outdoor objective cannot have a live distance inside a dungeon")
QuestRelay:CheckTravel()
assert(not finished, "the stale exterior position cannot finish a walk while in an instance")
inside,airborne=false,true
QuestRelay:CheckTravel()
assert(not finished, "passing over a walking destination on a taxi cannot finish it")
airborne,dead=false,true
QuestRelay:CheckTravel()
assert(not finished, "a corpse run cannot finish a walking step")
dead,playerMap=false,ashenvale
local turn,distance,_,reason=QuestRelay:BearingTo(step)
assert(not turn and not distance and reason=="Other continent")
QuestRelay:CheckTravel()
assert(not finished, "matching local coordinates on Kalimdor cannot finish an Arathi walk")
assert(not QuestRelay:StepPositionOnMap(step,ashenvale), "discard a normalized position returned for a different map")
targetMap=continentMap
local x,y=QuestRelay:StepPositionOnMap(step,continentMap)
assert(x==.42 and y==.57,"a valid Eastern Kingdoms projection remains visible")
playerMap=arathi
-- On arrival through a portal, the unit's physical continent can switch before
-- C_Map has discarded the old outdoor map/coordinates. Never use that frame.
local unitInstance=1
function UnitPosition() return 1500,2000,50,unitInstance end
assert(not QuestRelay:DistanceTo(step),"discard the old Arathi position after entering Kalimdor")
QuestRelay:CheckTravel()
assert(not finished,"a stale map frame at the last waypoint cannot finish an outdoor leg after a portal")
function UnitPosition() error("unit position restricted") end
assert(QuestRelay:DistanceTo(step)<.01, "a restricted optional API cannot disable the known outdoor position")
function UnitPosition() return 1000,2000,50,unitInstance end
function issecretvalue(value) return value==1 end
assert(QuestRelay:DistanceTo(step)<.01, "a secret world ID cannot be compared or block normal map positioning")
issecretvalue=nil
unitInstance=0
assert(QuestRelay:DistanceTo(step)<.01)
QuestRelay:CheckTravel()
assert(finished,"walking back to the real outdoor objective must complete it")
-- A clipboard guide can also contain a real instance floor waypoint.
step={kind="travel",zone=1337,mapID=10001,x=35.70,y=45.27}
inside,playerMap=true,10001
assert(QuestRelay:DistanceTo(step)<.01,"retain distance to an explicitly mapped interior point")
-- A cached taxi map cannot supply an outdoor boarding position inside Uldaman.
step={id="s92",kind="fly",zone=33,zoneName="Stranglethorn Vale",x=32.51,y=29.28,flightTo=17,title="Fly to Hammerfall"}
local attempts=0
function TakeTaxiNode(slot) assert(slot==2); attempts=attempts+1 end
local menu={{state="REACHABLE",id=17,slot=2}}
local master={state="CURRENT",native=true,id=20}
playerMap=nil
QuestRelay:AutoFly(menu,master)
assert(attempts==0, "an instance cannot inherit an old outdoor taxi menu")
inside=false
QuestRelay:AutoFly(menu,master)
assert(attempts==1,"the correct native master remains usable outdoors if coordinates are unavailable")
print("Dungeon, taxi and cross-continent detours preserve outdoor waypoints and progress")
