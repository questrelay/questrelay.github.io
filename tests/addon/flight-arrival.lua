-- Steps 92–93 from an exported 2,037-step Horde guide. Old exports carried
-- only the destination node; newer ones also carry the landing waypoint.
dofile("tests/addon/frames.lua")
dofile("addon/QuestRelay_Guide/Core.lua")
dofile("addon/QuestRelay_Guide/DungeonData.lua")
dofile("addon/QuestRelay_Guide/Profile.lua")
SlashCmdList = {}
dofile("addon/QuestRelay_Guide/Commands.lua")
local events, create = {}, CreateFrame
CreateFrame = function(...)
  local frame = create(...)
  function frame:RegisterEvent(event) events[event] = self end
  return frame
end
dofile("addon/QuestRelay_Guide/Automation.lua")
function UnitName() return "Newby" end
function GetRealmName() return "Forever" end
QuestRelay:InitDB()
QuestRelayDB.settings.autoFly = true -- automatic flights are opt-in
QuestRelay.Frame = CreateFrame("Frame")
function QuestRelay:Print() end
function QuestRelay:RefreshAll() end
function QuestRelay:UpdateProfile() end
local checkCurrentObjectives = QuestRelay.CheckCurrentObjectives
function QuestRelay:CheckCurrentObjectives() end
time = os.time
QuestRelayDB.settings.minimapRoute, QuestRelayDB.settings.minimapFarmAreas = false, false
QuestRelay:CreateTicker()
local function tick() QuestRelay.Ticker:RunScript("OnUpdate", 1) end
local function map() events.TAXIMAP_OPENED:RunScript("OnEvent", "TAXIMAP_OPENED") end
local here, flying, requests, paused, dead, instance = false, false, 0, false, false, false
function UnitOnTaxi() return flying end
function UnitIsDeadOrGhost() return dead end
function IsInInstance() return instance end
function IsShiftKeyDown() return paused end
function GetTaxiMapID() return 0 end
function QuestRelay:DistanceTo(point)
  if point.zone == 45 and point.mapID == self.ZoneMaps[45] and point.x == 73.06 and point.y == 32.62 then
    return here and 5 or 3000
  end
  return here and 3000 or 5
end
C_TaxiMap = { GetAllTaxiNodes = function() return {
  {name="Grom'gol, Stranglethorn", state=0, nodeID=20, slotIndex=1},
  {name="Hammerfall, Arathi", state=1, nodeID=17, slotIndex=2},
} end }
function TakeTaxiNode(slot) assert(slot==2); requests=requests+1 end -- also returns nil when declined
local fields={"s92","fly","33","Stranglethorn Vale","32.51","29.28","0","","Fly to Hammerfall","From Grom'gol via Kargath","0","","17"}
local function import(name, arrival)
  for i=14,28 do fields[i]="" end
  fields[29]=arrival
  assert(QuestRelay:ImportGuideString("QR1~"..name.."~48~60\n" ..table.concat(fields,"~").."\ns93~turnin~45~Arathi Highlands~73.80~33.96~638~Trollbane~Turn in: Trollbane~To Zengu"))
end
import("Original flight")
map()
assert(requests==1 and not QuestRelay:IsDone("s92"), "a refused booking cannot complete a flight")
flying, here = true, true
tick()
assert(not QuestRelay:IsDone("s92"), "passing over the landing cannot complete the flight")
flying, here = false, false
tick()
assert(not QuestRelay:IsDone("s92"), "landing at another flight master must leave it pending")
here, dead = true, true
tick()
dead, instance = false, true
tick()
assert(not QuestRelay:IsDone("s92"), "arrival must be alive and outdoors")
instance = false
tick()
assert(QuestRelay:IsDone("s92") and QuestRelay:CurrentStep().id=="s93", "old guide recognizes the real Hammerfall landing")
QuestRelay:Prev()
map()
assert(requests==1, "browsing a completed flight must never buy another ticket")

for _, automatic in ipairs({true,false}) do
  local name = automatic and "Shift flight" or "Manual flight"
  here, paused, QuestRelayDB.settings.autoFly = false, automatic, automatic
  import(name, "45:"..QuestRelay.ZoneMaps[45]..":73.06:32.62")
  assert(QuestRelay:CurrentStep().arrival, "retain the new flight landing across import and export")
  assert(QuestRelay:EncodeGuideText(QuestRelay:GetGuide()):find(fields[29],1,true))
  map()
  assert(requests==1 and not QuestRelay:IsDone("s92"))
  flying, here = true, true
  tick()
  flying = false
  tick()
  assert(QuestRelay:IsDone("s92"), "a manually chosen flight completes on arrival")
end
print("Taxi bookings and manual flights wait for arrival at the destination")

-- Newby's saved route visits Hammerfall again from Undercity at step 856 (card s841).
-- Taxi slots are local to the open menu and can change between these visits.
local position, clicks, native = 20, {}, {}
local function openMenu(active, destination, other)
  local points = {
    [11] = "Undercity, Tirisfal", [17] = "Hammerfall, Arathi",
    [20] = "Grom'gol, Stranglethorn", [21] = "Kargath, Badlands",
  }
  C_TaxiMap.GetAllTaxiNodes = function()
    local rows = {{name=points[active],state=0,nodeID=active,slotIndex=1}}
    if destination then rows[2]={name=points[destination],state=1,nodeID=destination,slotIndex=2} end
    if other then rows[3]={name=points[other],state=1,nodeID=other,slotIndex=3} end
    return rows
  end
  map()
end
function QuestRelay:DistanceTo(p)
  if not position then return nil end
  local station=self.FlightLandings[position]
  return station.zone==p.zone and station.x==p.x and station.y==p.y and 5 or 3000
end
function TakeTaxiNode(slot) clicks[#clicks+1]=slot end
function NumTaxiNodes() return #native end
function TaxiNodeName(slot) return native[slot][1] end
function TaxiNodeGetType(slot) return native[slot][2] end
local route = "QR1~Two Hammerfall flights~48~60\n"
  .. "s92~fly~33~Stranglethorn Vale~32.51~29.28~0~~Fly to Hammerfall~From Grom'gol via Kargath~0~~17\n"
  .. "s93~turnin~45~Arathi Highlands~73.8~33.96~638~Trollbane~Turn in: Trollbane~To Zengu\n"
  .. "s841~fly~85~Tirisfal Glades~61.2~75.32~0~~Fly to Hammerfall~From Undercity via Tarren Mill~0~~17"
assert(QuestRelay:ImportGuideString(route))
paused, QuestRelayDB.settings.autoFly = false, true
native={{"Grom'gol, Stranglethorn","CURRENT"},{"Kargath, Badlands","REACHABLE"}}
openMenu(20,17)
assert(#clicks==0, "an absent destination in stale map data must not buy the native slot for Kargath")
position=21
native={{"Kargath, Badlands","CURRENT"},{"Hammerfall, Arathi","REACHABLE"}}
openMenu(21,17)
assert(#clicks==0, "the guide must not buy a ticket from an unrelated flight master")
position=20
flying=true
openMenu(21,17)
assert(#clicks==0, "an already airborne player cannot book through a stale map")
flying=false
position=nil
native={}
openMenu(20,17)
assert(#clicks==0 and not QuestRelay:IsDone("s92"), "a map snapshot alone cannot establish the current town during a loading screen")
position=20
native={{"Grom'gol, Stranglethorn","CURRENT"},{"Hammerfall, Arathi","REACHABLE"}}
openMenu(20,17)
assert(#clicks==1 and clicks[1]==2 and not QuestRelay:IsDone("s92"))
position=nil
tick()
assert(not QuestRelay:IsDone("s92"), "unreadable coordinates cannot advance a flight")
position=17
tick()
assert(QuestRelay:IsDone("s92") and QuestRelay:CurrentStep().id=="s93")
position=11
QuestRelay:MarkDone("s93", true) -- replay the later leg from its actual boarding town
tick()
assert(not QuestRelay:IsDone("s841"), "the earlier visit to Hammerfall cannot complete this later flight")
native={{"Undercity, Tirisfal","CURRENT"},{"Kargath, Badlands","REACHABLE"},{"Hammerfall, Arathi","REACHABLE"}}
openMenu(11,17,21)
assert(#clicks==2 and clicks[2]==3, "the later flight must use the new menu's Hammerfall slot")
position=17
tick()
assert(QuestRelay:IsDone("s841"))
assert(not QuestRelay:FlightSlot({flightTo=49,title="Fly to Moonglade"},
  {{id=69,name="Moonglade",state="REACHABLE",slot=1}}), "a known different node cannot be substituted by title")
native={{"Grom'gol, Stranglethorn","CURRENT"},{"Moonglade","REACHABLE"}}
C_TaxiMap.GetAllTaxiNodes=function() return {
  {name="Grom'gol, Stranglethorn",state=0,nodeID=20,slotIndex=1},
  {name="Moonglade",state=1,nodeID=49,slotIndex=2},
  {name="Moonglade",state=2,nodeID=69,slotIndex=3},
} end
assert(not QuestRelay:FlightSlot({flightTo=69,title="Fly to Moonglade"}, QuestRelay:TaxiNodes()),
  "one native name cannot resolve two different mapped destinations")
print("Only the intended flight master can book the current menu's actual destination")

assert(QuestRelay:ImportGuideString((route:gsub("Two Hammerfall flights","Flight price check"))))
position=20
native={{"Grom'gol, Stranglethorn","CURRENT"},{"Kargath, Badlands","REACHABLE"},{"Hammerfall, Arathi","REACHABLE"}}
local fare, wallet, message = 540, 539, nil
local before=#clicks
function QuestRelay:Print(text) message=text end
function TaxiNodeCost(slot)
  assert(slot==3, "quote the same native slot that will be booked")
  return fare
end
function GetMoney() return wallet end
openMenu(20,17,21)
assert(#clicks==before and not QuestRelay:IsDone("s92"), "an unaffordable fare must leave the flight pending")
assert(message and message:find("540 copper",1,true) and message:find("1 copper",1,true),
  "report the live fare and the exact shortfall")
wallet=540
openMenu(20,17,21)
assert(#clicks==before+1 and clicks[#clicks]==3 and not QuestRelay:IsDone("s92"), "exact fare is affordable")
local secret={}
function issecretvalue(v) return v==secret end
fare,wallet=0,secret
openMenu(20,17,21)
assert(#clicks==before+2, "a free ticket needs no readable wallet")
fare,wallet=secret,0
openMenu(20,17,21)
fare,wallet=540,secret
openMenu(20,17,21)
TaxiNodeCost=function() error("taxi price unavailable") end
openMenu(20,17,21)
TaxiNodeCost,GetMoney=nil,nil
openMenu(20,17,21)
assert(#clicks==before+6 and not QuestRelay:IsDone("s92"), "unavailable quotes or funds retain native booking behavior")
position=17
tick()
assert(QuestRelay:IsDone("s92"), "only the confirmed landing completes the flight")
print("Native taxi fares prevent unaffordable bookings and allow free flights")
assert(QuestRelay:ImportGuideString((route:gsub("Two Hammerfall flights","Personal quote ceiling"))))
position=20
local quotedStep = QuestRelay:CurrentStep()
quotedStep.quotedFare=500
assert(QuestRelay:ImportGuideString((QuestRelay:EncodeGuide():gsub("Personal quote ceiling","Imported quote ceiling"))))
assert(QuestRelay:CurrentStep().quotedFare==500)
local beforeQuote = #clicks
TaxiNodeCost,GetMoney=function() return fare end,function() return wallet end
fare,wallet=540,5000;openMenu(20,17,21)
assert(#clicks==beforeQuote and message:find("above the guide",1,true),"a surprise price increase must preserve later quest fees")
fare=secret;openMenu(20,17,21);assert(#clicks==beforeQuote)
fare,wallet=500,secret;openMenu(20,17,21);assert(#clicks==beforeQuote)
fare,wallet=499,500;openMenu(20,17,21);assert(#clicks==beforeQuote+1)
print("The live fare stays within the imported character quote before automatic boarding")

-- First contact with a new master can announce discovery without opening a taxi menu.
-- This is the Stonard discovery card from an exported Horde guide.
local learnCard = "s109~talk~8~Swamp of Sorrows~46.05~54.68~0~~Learn flight point: Stonard~Speak to the flight master at Stonard~0~~56"
local flyCard = "s110~fly~8~Swamp of Sorrows~46.05~54.68~0~~Fly to Kargath~From Stonard~0~~21"
QuestRelay.CheckCurrentObjectives = checkCurrentObjectives
local function learnGuide(name)
  assert(QuestRelay:ImportGuideString("QR1~"..name.."~49~60\n"..learnCard.."\n"..flyCard))
end
local discoveryGuid = "Player-1-00A00001"
function UnitGUID(unit) if unit=="player" then return discoveryGuid end end
function UnitName() return "Discoverer" end
function GetRealmName() return nil end
function UnitFactionGroup() return "Horde" end
function QuestRelay:PlayerPos()
  local station = self.FlightLandings[position]
  if station then return station.name, station.x, station.y, station.zone end
end
local function notice(text)
  if events.UI_INFO_MESSAGE then events.UI_INFO_MESSAGE:RunScript("OnEvent", "UI_INFO_MESSAGE", 1, text) end
end
ERR_NEWTAXIPATH = "Neuer Flugpunkt entdeckt!"
native, C_TaxiMap = {}, nil
learnGuide("First discovery")
position = 21
notice(ERR_NEWTAXIPATH)
assert(not QuestRelay:IsDone("s109"), "learning Kargath cannot complete a Stonard discovery")
position = 56
notice("Unrelated information")
tick()
assert(not QuestRelay:IsDone("s109"), "standing beside the master is insufficient")
local beforeDiscovery = #clicks
notice(ERR_NEWTAXIPATH)
tick()
assert(QuestRelay:IsDone("s109") and QuestRelay:CurrentStep().id=="s110",
  "learning Stonard should advance the active guide without reopening the flight map")
notice(ERR_NEWTAXIPATH)
assert(#clicks==beforeDiscovery and not QuestRelay:IsDone("s110"),
  "a discovery notification cannot book or finish the following flight")

position = 20
learnGuide("Already learned")
tick()
assert(QuestRelay:IsDone("s109"), "a fresh guide should recognize this character's prior discovery")
QuestRelay:Prev()
position = 56
notice(ERR_NEWTAXIPATH)
tick()
assert(QuestRelay:IsBrowsing() and QuestRelay:CurrentStep().id=="s109",
  "learning or revisiting a point while reading an earlier card must preserve navigation")
position = 20
discoveryGuid = "Player-2-00B00002"
learnGuide("Alternate character")
tick()
assert(not QuestRelay:IsDone("s109"), "a same-named character's discovery cannot count while realm names are unavailable")

local gromgol, stonard = QuestRelay.FlightLandings[20].name, QuestRelay.FlightLandings[56].name
native = {{gromgol,"CURRENT"}, {stonard,"REACHABLE"}}
C_TaxiMap = {GetAllTaxiNodes=function() return {
  {name=gromgol,state=0,nodeID=20,slotIndex=1}, {name=stonard,state=1,nodeID=56,slotIndex=2},
} end}
map()
tick()
assert(QuestRelay:IsDone("s109"), "this character's own taxi menu can confirm an already learned destination")
print("Learning a flight point advances the active guide and is remembered per character")
