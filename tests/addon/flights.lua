-- Exercise the same taxi map event used for discovery and automatic flights.
dofile("tests/addon/frames.lua")
dofile("addon/QuestRelay_Guide/Core.lua")
dofile("addon/QuestRelay_Guide/DungeonData.lua")
dofile("addon/QuestRelay_Guide/Profile.lua")
dofile("addon/QuestRelay_Guide/Automation.lua")
local player = "Hunter"
UnitName = function() return player end
GetRealmName = function() return "Forever" end
QuestRelayDB = { settings = { autoFly = false } }
function QuestRelay:UpdateProfile() end
function QuestRelay:IsBrowsing() return false end
local step = { id = "discovery", kind = "talk", flightTo = 22, title = "Learn flight point: Thunder Bluff" }
function QuestRelay:CurrentStep() return step end
function QuestRelay:MarkDone(id) self.finished = id end
local rows = {
  { name = "Crossroads, Barrens", state = 0, nodeID = 25, slotIndex = 1 },
  { name = "Thunder Bluff, Mulgore", state = 2, nodeID = 22 },
  { nodeID = 777, state = 1, isMapLayerTransition = true },
}
GetTaxiMapID = function() return 1 end
C_TaxiMap = { GetAllTaxiNodes = function() return rows end }
QuestRelay:OnFlightMapOpened()
local points = QuestRelay:FlightKnowledge()
assert(#points.known == 1 and points.known[1] == 25 and points.unavailable[1] == 22)
assert(not QuestRelay.finished, "opening a different master must not complete discovery")

-- The slot reported by the native taxi interface wins over the map's slots
-- when matching by name. Only genuinely available slots can be selected.
local legacy = { { "Thunder Bluff, Mulgore", "CURRENT" }, { "Crossroads, Barrens", "REACHABLE" } }
NumTaxiNodes = function() return #legacy end
TaxiNodeName = function(slot) return legacy[slot][1] end
TaxiNodeGetType = function(slot) return legacy[slot][2] end
QuestRelay:OnFlightMapOpened()
points = QuestRelay:FlightKnowledge()
assert(QuestRelay.finished == "discovery" and #points.known == 2 and #points.unavailable == 0)
assert(QuestRelay:FlightSlot({ kind = "fly", flightTo = 25 }) == 2)
legacy[2][2] = "DISTANT"
QuestRelay:OnFlightMapOpened()
points = QuestRelay:FlightKnowledge()
assert(#points.known == 2 and points.unavailableFrom[1][1] == 22 and points.unavailableFrom[1][2] == 25)
legacy[2][2] = "REACHABLE"
QuestRelay:OnFlightMapOpened()
assert(#QuestRelay:FlightKnowledge().unavailableFrom == 0)
legacy = { { "Thunder Bluff, Mulgore", "DISTANT" } }
C_TaxiMap = nil
QuestRelay:OnFlightMapOpened()
assert(QuestRelay:FlightKnowledge().known[1] == 22, "a partial map cannot erase an observed discovery")
player = "Mage"
assert(not QuestRelay:FlightKnowledge(), "alts cannot inherit another character's taxi network")
legacy = { { "Booty Bay, Stranglethorn", "CURRENT" }, { "Crossroads, Barrens", "NONE" } }
QuestRelay:OnFlightMapOpened()
points = QuestRelay:FlightKnowledge()
assert(points.known[1] == "Booty Bay, Stranglethorn" and points.unavailable[1] == "Crossroads, Barrens")
legacy = {}
QuestRelay:OnFlightMapOpened()
assert(#QuestRelay:FlightKnowledge().known == 1, "an empty result must not erase other maps")
-- Verify the profile format actually consumed by the desktop app and the
-- online import. Legacy names survive until the app can resolve the catalog.
function QuestRelay:PlayerPos() return "Barrens", 50, 50 end
function QuestRelay:QuestLog() return {} end
function QuestRelay:Professions() return {} end
function QuestRelay:RaceID() return 6 end
function QuestRelay:ClassID() return 1 end
UnitLevel = function() return 60 end
date = os.date
assert(not QuestRelay:ProfileJSON():find('"playerGuid"', 1, true))
UnitGUID = function(unit) assert(unit == "player"); return "Player-1-ACDC" end
assert(QuestRelay:ProfileJSON():find('"playerGuid":"Player-1-ACDC"', 1, true))
assert(QuestRelay:ProfileJSON():find('"flightPoints":{"known":["Booty Bay, Stranglethorn"],"unavailable":["Crossroads, Barrens"]}', 1, true))
player = "Hunter"
assert(QuestRelay:ProfileJSON():find('"known":[22,25]', 1, true))
player = "Unobserved"
assert(not QuestRelay:ProfileJSON():find('"flightPoints"', 1, true))
print("flight observations and discovery passed")

player = "Tower visitor"
rows = {
  { name = "Plaguewood Tower", state = 0, nodeID = 84, slotIndex = 1 },
  { name = "Eastwall Tower", state = 1, nodeID = 86, slotIndex = 2 },
  { name = "Northpass Tower", state = 1, nodeID = 85, slotIndex = 3 },
}
C_TaxiMap = { GetAllTaxiNodes = function() return rows end }
QuestRelay:OnFlightMapOpened()
assert(#QuestRelay:FlightKnowledge().availableFrom == 0, "a map snapshot does not prove a native offer")
legacy = { { "Plaguewood Tower", "CURRENT" }, { "Eastwall Tower", "REACHABLE" } }
QuestRelay:OnFlightMapOpened()
local offered = QuestRelay:FlightKnowledge().availableFrom
assert(#offered == 1 and offered[1][1] == 84 and offered[1][2] == 86, "only the offered native destination qualifies")
assert(QuestRelay:ProfileJSON():find('"availableFrom":[[84,86]]', 1, true))
player = "Other tower visitor"
assert(not QuestRelay:FlightKnowledge(), "the other faction and other characters cannot inherit a native offer")
player = "Tower visitor"
legacy[2][2] = "DISTANT"
QuestRelay:OnFlightMapOpened()
assert(#QuestRelay:FlightKnowledge().availableFrom == 0, "a withdrawn flight fails closed")
assert(not QuestRelay:ProfileJSON():find('"availableFrom"', 1, true))
print("Scripted taxi overrides require an actual reachable slot at that same flight master")

-- A 71139 native menu as presented by Doras. The modern slot order differs,
-- one reachable destination involves two hops, and a restricted fare is omitted.
dofile("addon/QuestRelay_Guide/TaxiFares.lua")
local guid, build, rank, staged, price = "Player-123-00abc123", "71139", 0, false, 657
function GetBuildInfo() return "1.60.1", build end
function UnitGUID(unit) return unit=="npc" and "Creature-0-1-0-2-3310-000000ABCD" or guid end
function UnitReaction(a,b) assert(a=="npc" and b=="player"); return 6 end
-- The 71139 CASC plus the client hotfix cache link Diplomat to one live
-- Progression node, independent of localized names and the Adventure config.
local progression, adventure = 1189, 1188
Constants = {LegacyConsts={LEGACY_TREE_ADVENTURE_ID=adventure, LEGACY_TREE_PROGRESSION_ID=progression}}
local diplomat, draft, config, definition = 0, false, 79, 1225485
local noProgression, hideRank = false, false
local secretFare = {}
C_Traits = {
  GetConfigIDByTreeID=function(tree)
    if tree==adventure then return 78 end
    if tree==progression and not noProgression then return config end
  end,
  ConfigHasStagedChanges=function(c) if c==78 then return staged end; assert(c==config);return draft end,
  GetTreeNodes=function(tree) return tree==adventure and {110300} or {110314} end,
  GetNodeInfo=function(c,id)
    if id==110300 and c==78 then return {entryIDs={136853},activeRank=rank} end
    if id==110314 and c==config then return {entryIDs={136868},activeRank=hideRank and secretFare or diplomat} end
  end,
  GetEntryInfo=function(c,id)
    if c==78 and id==136853 then return {definitionID=141616} end
    if c==config and id==136868 then return {definitionID=141631} end
  end,
  GetDefinitionInfo=function(id) return {spellID=id==141631 and definition or 1225490,overrideName="Diplomate"} end,
}
rows={{name="Gadgetzan",state=1,nodeID=40,slotIndex=4},{name="Orgrimmar",state=0,nodeID=23,slotIndex=3},
      {name="Thunder Bluff",state=1,nodeID=22,slotIndex=2},{name="Freewind Post",state=1,nodeID=30,slotIndex=1}}
legacy={{"Orgrimmar","CURRENT"},{"Gadgetzan","REACHABLE"},{"Thunder Bluff","REACHABLE"},{"Freewind Post","REACHABLE"}}
issecretvalue=function(v) return v==secretFare end
function GetNumRoutes(slot) return slot==3 and 2 or 1 end
function TaxiGetNodeSlot(slot,hop,src) assert(hop==1);return src and 1 or slot end
function TaxiNodeCost(slot) return slot==2 and price or secretFare end
QuestRelay:OnFlightMapOpened()
assert(QuestRelay:ProfileJSON():find('"fares":[[40,657]]',1,true))
dofile("addon/QuestRelay_Guide/TaxiFares.lua") -- the saved reading survives /reload, rechecking the actual live talent
legacy,rows={},{}
assert(QuestRelay:ProfileTaxiMenu().from==23 and QuestRelay:ProfileTaxiMenu().master==3310)
rank=1;assert(not QuestRelay:ProfileTaxiMenu())
rank,staged=0,true;assert(not QuestRelay:ProfileTaxiMenu())
staged,build=false,"71138";assert(not QuestRelay:ProfileTaxiMenu())
build,guid="71139","Player-124-00abc123";assert(not QuestRelay:ProfileTaxiMenu())
guid="Player-123-00abc123";assert(QuestRelay:ProfileTaxiMenu().fares[1][2]==657)
local nodeInfo = C_Traits.GetNodeInfo
C_Traits.GetNodeInfo=function() error("restricted") end
assert(not QuestRelay:ProfileTaxiMenu())
C_Traits.GetNodeInfo = nodeInfo
print("Native direct fares survive reload for the same player, build and committed Frequent Flier rank")

local function exported(expected)
  local profile = QuestRelay:BuildProfile()
  assert(profile.diplomatRank==expected, "BuildProfile expected "..tostring(expected).." got "..tostring(profile.diplomatRank))
  local json = QuestRelay:ProfileJSON()
  assert(json:match('"name":') and tonumber(json:match('"diplomatRank":(%d+)'))==expected)
  if expected==nil then assert(not json:find('"diplomatRank"',1,true)) end
end
exported(0)
diplomat=5;exported(5)
rank=1;diplomat=2;exported(2)
assert(not QuestRelay:ProfileTaxiMenu() and QuestRelay:ProfileJSON():find('"frequentFlierRank":1',1,true),
  "export the committed speed perk away from the boarding menu")
rank, staged = 0, true; exported(2); assert(not QuestRelay:ProfileTaxiMenu())
assert(not QuestRelay:ProfileJSON():find('"frequentFlierRank"',1,true), "a staged rank is unknown")
staged, draft = false, true; exported(nil); assert(QuestRelay:ProfileTaxiMenu())
draft=false;config=703;diplomat=3;exported(3)
hideRank=true;exported(nil)
hideRank=false;diplomat=6;exported(nil)
diplomat=2.5;exported(nil)
diplomat=3;definition=1225490;exported(nil);definition=1225485
noProgression=true;exported(nil)
noProgression=false;build="71138";diplomat=5;exported(nil)
build="71139";diplomat=1;exported(1)
local getNodes = C_Traits.GetTreeNodes
C_Traits.GetTreeNodes = function() return {110300} end; exported(nil)
C_Traits.GetTreeNodes = getNodes
Constants.LegacyConsts.LEGACY_TREE_PROGRESSION_ID=nil;exported(nil)
Constants.LegacyConsts.LEGACY_TREE_PROGRESSION_ID=progression
C_Traits.GetNodeInfo=function() error("loading") end;exported(nil)
print("Committed Forever Diplomat ranks survive the real native profile and JSON paths")

-- Two Forever characters may have the same first name and an empty realm.
GetRealmName = function() return "" end
UnitName = function() return "Hunter" end
QuestRelayDB.completedQuestsByCharacter = {["Hunter-"]={[3504]=true}}
C_QuestLog, GetQuestsCompleted = nil, nil
function QuestRelay:State() return nil end
guid = "Player-123-000001"
QuestRelay:CompleteQuestSteps(3505)
guid = "Player-123-000002"
QuestRelay:CompleteQuestSteps(86752)
local done = QuestRelay:CompletedQuestIds()
assert(#done == 1 and done[1] == 86752, "never mix completions from a shared first name or ambiguous legacy key")
guid = "Player-123-000001"
done = QuestRelay:CompletedQuestIds()
assert(#done == 1 and done[1] == 3505, "observed completions belong to the player GUID")
