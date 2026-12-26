dofile("tests/addon/frames.lua")
dofile("addon/QuestRelay_Guide/Core.lua")
dofile("addon/QuestRelay_Guide/Walking.lua")
dofile("addon/QuestRelay_Guide/Farms.lua")
dofile("addon/QuestRelay_Guide/WalkingMaps.lua")
local step={id="camp",kind="reputation",zoneName="A",x=10,y=50,
  reputationTarget={faction=369,name="Gadgetzan",points=200},killTarget=20,npc=1,
  farmInfo="1434/369,21/600/1000,5000;1100,5000/5000,5000,120,1800"}
local current=step
local now,x,y,values=0,.1,.5,{[369]=100,[21]=2995}
local standingReads=0
function QuestRelay:CurrentStep() return current end
function QuestRelay:Steps() return {step} end
function QuestRelay:StepIndex() return 1 end
function QuestRelay:IsDone() return false end
function QuestRelay:MapForZone() return 1434 end
function QuestRelay:WorldPos(map, px, py) if map==1434 then return 0,-py*3000,-px*3000 end end
function QuestRelay:PlayerWorldPos() return 0,-y*3000,-x*3000 end
function GetTime() return now end
C_Reputation={GetFactionDataByID=function(id)
  standingReads=standingReads+1
  return {name=id==21 and "Booty Bay" or "Gadgetzan",currentStanding=values[id]}
end}
C_Minimap={GetViewRadius=function() return 100 end}
QuestRelayDB={settings={mapRoute=false,minimapRoute=false,worldFarmAreas=true,minimapFarmAreas=true},imported={},progress={}}
assert(QuestRelay:DecodeFarmInfo(step.farmInfo) and not QuestRelay:DecodeFarmInfo("1434/369/600/10001,5000/"))
QuestRelay:SampleFarm(step)
for i=1,12 do
  now=i*5
  if i==12 then values[369],values[21]=110,3015 end -- spillover crossed Neutral into Friendly
  QuestRelay:SampleFarm(step)
end
local main,details=QuestRelay:FarmRateText(step)
assert(main:find("600 rep/h",1,true) and main:find("9 min",1,true),main)
assert(details:find("Booty Bay",1,true) and details:find("1,200 rep/h",1,true) and details:find("2 min travel",1,true),details)
-- A protected false cannot be used as evidence that the player is active.
UnitIsAFK = function() return false end
issecretvalue = function(value) return value == false end
now=62; values[369]=115; QuestRelay:SampleFarm(step)
assert((QuestRelay:FarmRateText(step)):find("Paused",1,true),"restricted AFK status pauses camp timing")
issecretvalue = nil
now=64; values[369]=120; QuestRelay:SampleFarm(step)
local resumed=QuestRelay:FarmRateText(step)
assert(resumed:find("Measured",1,true) and resumed:find("600 rep/h",1,true),
  "resuming must exclude time and reputation from the restricted interval")
local canvas=CreateFrame("Frame",nil,UIParent)
canvas:SetSize(800,400)
QuestRelay:RefreshWorldWalk(canvas,1434,800,400,1)
QuestRelay:RefreshMinimapWalk()
local function shownSpawns(view)
  local count=0
  local function scan(f)
    for _,c in ipairs(f.children) do
      if c:IsVisible() then
        if c.texture and c.texture[1]=="Interface\\AddOns\\QuestRelay_Guide\\Media\\Disc" then count=count+1 else scan(c) end
      end
    end
  end
  scan(view)
  return count
end
assert(shownSpawns(canvas)==2 and shownSpawns(Minimap)==2,"Current camp spawns should survive the end of its walking trail")
local readsBefore=standingReads
QuestRelayDB.settings.mapRoute,QuestRelayDB.settings.minimapRoute=true,true
for _=1,10 do
  QuestRelay:RefreshWorldWalk(canvas,1434,800,400,1)
  QuestRelay:UpdateMinimapWalk()
end
assert(standingReads==readsBefore,"Repeated redraws must share cached standing across both maps")
QuestRelayDB.settings.worldFarmAreas=false
QuestRelay:RefreshWorldWalk(canvas,1434,800,400,1)
assert(shownSpawns(canvas)==0 and shownSpawns(Minimap)==2,"Farm layers have independent switches")
QuestRelayDB.settings.worldFarmAreas=true
QuestRelay:RefreshWorldWalk(canvas,1434,800,400,1)
x,y=.8,.9
now=65; QuestRelay:SampleFarm(step)
now=100; values[369]=120; QuestRelay:SampleFarm(step)
assert((QuestRelay:FarmRateText(step)):find("Paused",1,true),"Off-site rewards must not inflate camp rate")
values[369]=200
QuestRelay:FarmStandingChanged(step)
assert(shownSpawns(canvas)==0 and shownSpawns(Minimap)==0,"A standing event should remove the completed farm before the next map tick")
QuestRelay:RefreshWorldWalk(canvas,1434,800,400,1)
QuestRelay:RefreshMinimapWalk()
assert(shownSpawns(canvas)==0 and shownSpawns(Minimap)==0,"Reaching the target must clear both maps")
function QuestRelay:IsDone() return true end
function QuestRelay:IsBrowsing() return true end
x,y=.1,.5
now=110; values[369]=150
QuestRelay:FarmStandingChanged(step)
QuestRelay:RefreshWorldWalk(canvas,1434,800,400,1)
QuestRelay:RefreshMinimapWalk()
assert(shownSpawns(canvas)==2 and shownSpawns(Minimap)==2 and QuestRelay.farmSession,
  "a revisited farm below its standing goal still shows spawns and measures gains")
now=115; values[369]=200
QuestRelay:FarmStandingChanged(step)
assert(shownSpawns(canvas)==0 and shownSpawns(Minimap)==0 and not QuestRelay.farmSession,
  "both maps and the rate session stop once the revisited goal is met")
print("Camp coverage, live gains, ETA, travel comparisons and off-site pauses passed")
