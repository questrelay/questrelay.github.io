-- Both shipping-network routes to Screecher Spirits (3520) require a second
-- flight to Gadgetzan. Exercise the actual QR1 rows and the saved logout profile.
dofile("tests/addon/frames.lua")
local base = "addon/QuestRelay_Guide/"
local create = CreateFrame
local events, race, airborne, marker = {}, 6, false, nil
local markers = {
  [6] = {"400~Thousand Needles~45.02~49.13", 40, "440:1446:51.62:25.52", "Freewind Post", 39},
  [1] = {"15~Dustwallow Marsh~67.46~51.2", 39, "440:1446:50.95:29.33", "Theramore", 40},
}
local grids = { [1446]={-5875,-10475,-218.75,-7118.7495}, [1441]={-3966.6665,-6899.9995,-433.3333,-4833.333},
  [1445]={-2033.3333,-5533.333,-974.9999,-6225} }
function CreateVector2D(x,y) return {x=x,y=y,GetXY=function(p) return p.x,p.y end} end
C_Map = {
  GetBestMapForUnit=function() return marker.mapID end,
  GetPlayerMapPosition=function(map) if marker.mapID==map then return CreateVector2D(marker.x/100,marker.y/100) end end,
  GetWorldPosFromMapPos=function(map,p)
    local grid=grids[map]
    if grid then return 1,CreateVector2D(grid[1]+(grid[2]-grid[1])*p.y,grid[3]+(grid[4]-grid[3])*p.x) end
  end,
}
function GetRealZoneText() return "Tanaris" end
function UnitName() return "Rider"..race end
function GetRealmName() return "Forever" end
function UnitRace() return "", "", race end
function UnitClass() return "Warrior", "WARRIOR", 1 end
function UnitLevel() return 44 end
function UnitXPMax() return 102800 end
function UnitOnTaxi() return airborne end
function IsInInstance() return false end
date,time=os.date,os.time
SlashCmdList={}
local function loadUI()
  QuestRelay=nil
  dofile(base.."Core.lua")
  dofile(base.."DungeonData.lua")
  dofile(base.."Compass.lua")
  dofile(base.."Profile.lua")
  dofile(base.."Commands.lua")
  CreateFrame=function(...)
    local frame=create(...)
    function frame:RegisterEvent(event) events[event]=self end
    return frame
  end
  dofile(base.."Automation.lua")
  CreateFrame=create
  QuestRelay:InitDB()
  QuestRelay.Frame=create("Frame")
  function QuestRelay:Print() end
  function QuestRelay:RefreshAll() end
  for _,m in ipairs({"CompletedQuestIds","QuestLog","Professions","Reputations","EquippedTrinkets","EquippedGear"}) do
    QuestRelay[m]=function() return {} end
  end
end
local function event(name) events[name]:RunScript("OnEvent",name) end
for _,side in ipairs({6,1}) do
  race=side
  loadUI()
  local row=markers[race]
  local first = race==6 and "s1~fly~357~Feralas~75.43~44.31~0~~Fly to Freewind Post~From Camp Mojache~0~0~30"
    or "s1~fly~405~Desolace~64.67~10.44~0~~Fly to Theramore~From Nijel's Point~0~0~32"
  local guide="QR1~Screecher Spirits "..race.."~44~45\n"
    ..first.."\n"
    .."s2~fly~"..row[1].."~0~~Fly to Gadgetzan~From "..row[4].."~0~0~"..row[2].."~0~~0~~44~~~~~~~~~~~"..row[3].."\n"
    .."s3~accept~440~Tanaris~66.99~22.36~3520~Screecher Spirits~Accept: Screecher Spirits~From Yeh'kinya"
  assert(QuestRelay:ImportGuideString(guide))
  QuestRelay:MarkDone("s1")
  marker,airborne=QuestRelay.FlightLandings[row[2]],true
  event("PLAYER_LOGOUT")
  assert(QuestRelayProfileJSON and QuestRelayProfile.json==QuestRelayProfileJSON)
  assert(QuestRelayProfileJSON:find('"onTaxi":true',1,true) and QuestRelayProfileJSON:find('"x":null,"y":null',1,true),
    "logout while flying must retain progress without exporting airborne coordinates as a walking origin")
  loadUI()
  event("PLAYER_ENTERING_WORLD")
  assert(QuestRelay:IsDone("s1") and not QuestRelay:IsDone("s2") and QuestRelay:CurrentStep().id=="s2")
  marker,airborne=QuestRelay.FlightLandings[row[5]],false
  event("PLAYER_CONTROL_GAINED")
  assert(not QuestRelayProfileJSON:find('"onTaxi"',1,true))
  assert(QuestRelayProfileJSON:find(string.format('"x":%.2f,"y":%.2f',marker.x,marker.y),1,true))
  event("ZONE_CHANGED")
  assert(not QuestRelay:IsDone("s2"),"the opposite faction's same-named Gadgetzan station is outside the arrival radius")
  marker=QuestRelay.FlightLandings[row[2]]
  event("ZONE_CHANGED")
  assert(QuestRelay:IsDone("s1") and QuestRelay:IsDone("s2") and QuestRelay:CurrentStep().id=="s3")
  event("PLAYER_LOGOUT")
  assert(not QuestRelayProfileJSON:find('"onTaxi"',1,true) and QuestRelayProfileJSON:find('"zone":440',1,true))
  assert(QuestRelayProfileJSON:find(string.format('"x":%.2f,"y":%.2f',marker.x,marker.y),1,true))
end
print("Both Gadgetzan transfers retain manual progress through in-flight reload and export the real landing")

-- The regional client returns the surname in the slot used for a realm on Classic.
local guide, key = QuestRelay:GetGuide(), QuestRelay:CharacterKey()
function RegionalUniqueNamesEnabled() return true end
function UnitName() return "Rider1", "Stonehoof" end
local profile = assert(QuestRelay:UpdateProfile())
assert(profile:find('"name":"Rider1 Stonehoof","realm":"Forever"', 1, true), "saved profile lost the surname")
assert(QuestRelay:GuideExportProgress(guide):find('"name":"Rider1 Stonehoof"', 1, true), "guide export lost the surname")
assert(QuestRelay:CharacterKey() == key and QuestRelay:GetGuide() == guide and QuestRelay:IsDone("s2"),
  "adding a surname must not change the stored route or its marks")
function UnitName() return "Rider1 Stonehoof", "Stonehoof" end
assert(QuestRelay:BuildProfile().name == "Rider1 Stonehoof")
function UnitName() return "Rider1", "Forever" end
assert(QuestRelay:BuildProfile().name == "Rider1", "never display the server label as a surname")
function RegionalUniqueNamesEnabled() return false end
function UnitName() return "Rider1", "AnotherRealm" end
assert(QuestRelay:BuildProfile().name == "Rider1", "a Classic realm is not a surname")
function UnitName() return "Rider1" end
assert(QuestRelay:BuildProfile().name == "Rider1")
RegionalUniqueNamesEnabled = nil
function GetBuildInfo() return "1.16.1", "71139", "", 16001 end
function UnitFullName() return "Rider1", "Stonehoof" end
assert(QuestRelay:BuildProfile().name == "Rider1 Stonehoof", "recover a partial UnitName on Forever")
function UnitFullName() return "Someone", "Else" end
assert(QuestRelay:BuildProfile().name == "Rider1", "do not borrow a different character's surname")
print("Profile and guide exports include Forever surnames and keep Classic realms separate")
