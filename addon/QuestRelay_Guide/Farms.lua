-- WoW can hide the AFK flag during instance transitions. Pause timing until
-- it is readable, without ever testing a secret boolean or losing kill credit.
function QuestRelay:ShouldPauseForAFK()
  if not UnitIsAFK then return false end
  local ok, afk = pcall(UnitIsAFK, "player")
  if not ok or (issecretvalue and issecretvalue(afk)) then return true end
  return afk
end

-- Time successive credited kills. This includes the preceding corpse's loot,
-- moving to the next target and short recovery breaks, even on dry streaks.
-- The anchor lives only in memory. Never save the victim GUID or clock time.
function QuestRelay:ObserveFarmKill(step, id, guid, previous)
  if not QuestRelayCharacterDB or not UnitLevel or self:IsBrowsing() or self:IsDone(step.id) then return end
  if (IsInGroup and IsInGroup()) or (IsInRaid and IsInRaid())
      or (GetNumSubgroupMembers and GetNumSubgroupMembers() > 0)
      or (IsInInstance and IsInInstance()) or (UnitOnTaxi and UnitOnTaxi("player"))
      or (UnitIsDeadOrGhost and UnitIsDeadOrGhost("player")) or self:ShouldPauseForAFK() then return end
  -- Reputation kills have already passed the active farm's credit checks.
  if step.kind ~= "reputation" then
    local markers = self.NpcMarkerIndex and self:NpcMarkerIndex()
    if not markers or not markers.byId[id] then return end
  end
  local name, _, _, zone = self:PlayerPos()
  if zone and zone ~= step.zone or not zone and (not step.zoneName or name ~= step.zoneName) then return end
  local level, now = UnitLevel("player"), GetTime()
  if type(level) ~= "number" or level < 1 or level > 60 then return end
  self.lastFarmKill = {step=step, guid=guid, at=now, level=level}
  if not previous or previous.step ~= step or previous.level ~= level then return end
  local ms = math.floor((now - previous.at) * 1000 + 0.5)
  if ms < 2000 or ms > 90000 then return end
  local rows = QuestRelayCharacterDB.farmSamples
  if type(rows) ~= "table" then rows = {}; QuestRelayCharacterDB.farmSamples = rows end
  if #rows >= 40 then table.remove(rows, 1) end
  rows[#rows + 1] = {npcId=id, level=level, ms=ms}
end

-- Farm metadata is numeric only and bounded, including in shared guide strings.
local lastEncoded, lastInfo
local function coord(a, b)
  a,b=tonumber(a),tonumber(b)
  if a and b and a<=10000 and b<=10000 then return {x=a/10000,y=b/10000} end
end

function QuestRelay:DecodeFarmInfo(encoded)
  if not encoded or type(encoded)~="string" or #encoded>1600 then return end
  if encoded==lastEncoded then return lastInfo end
  lastEncoded,lastInfo=encoded,nil
  local map,ids,rate,spawns,alt=encoded:match("^(%d+)/([%d,]+)/(%d+)/([%d,;]+)/(.*)$")
  map,rate=tonumber(map),tonumber(rate)
  if not map or map<1 or map>10000000 or rate<1 or rate>10000000 then return end
  local info={map=map,rate=rate,ids={},points={}}
  for id in (ids..","):gmatch("([^,]*),") do
    id=tonumber(id)
    if not id or id<1 or id>10000000 or #info.ids>=24 then return end
    info.ids[#info.ids+1]=id
  end
  for pair in (spawns..";"):gmatch("([^;]*);") do
    local point=coord(pair:match("^(%d+),(%d+)$"))
    if not point or #info.points>=96 then return end
    info.points[#info.points+1]=point
  end
  if alt~="" then
    local x,y,travel,estimate=alt:match("^(%d+),(%d+),(%d+),(%d+)$")
    local point=coord(x,y)
    if not point or tonumber(travel)>86400 or tonumber(estimate)<1 or tonumber(estimate)>10000000 then return end
    point.travel,point.rate=tonumber(travel),tonumber(estimate)
    info.alt=point
  end
  lastInfo=info
  return info
end

local function killFarm(step)
  return step and step.kind=="reputation" and step.reputationTarget and
    (step.killTargets or step.killTarget or step.killGroups)
end

local function trackingActive(self, step)
  local now = GetTime()
  if self.farmDisplayStep ~= step or not self.farmDisplayChecked or now-self.farmDisplayChecked >= 1 then
    self.farmDisplayDone = not self:FarmTrackingActive(step)
    self.farmDisplayStep,self.farmDisplayChecked = step,now
  end
  return not self.farmDisplayDone
end

function QuestRelay:ActiveFarmArea(step)
  if not killFarm(step) then return end
  local info=self:DecodeFarmInfo(step.farmInfo)
  if info and trackingActive(self,step) then
    info.bounds=info.bounds or self:WalkMapBounds(info.map)
    return info
  end
end

-- Read actual standing deltas while the player is on-site. A baseline on
-- entry/resume excludes logouts, taxis, AFK time and gains during a detour.
local function campAt(self,step,info)
  if self:ShouldPauseForAFK() or (UnitOnTaxi and UnitOnTaxi("player")) or
     (UnitIsDeadOrGhost and UnitIsDeadOrGhost("player")) or (IsInInstance and IsInInstance()) then return end
  local instance,north,west=self:PlayerWorldPos()
  if not north or not west then return end
  if not info then
    if not step.x or not step.y then return end
    local map=self:MapForZone(step.zoneName, step.zone)
    local id,n,w=self:WorldPos(map,step.x/100,step.y/100)
    if instance==id and n and w and (north-n)^2+(west-w)^2<=200^2 then return "planned" end
    return
  end
  local bounds=info.bounds or self:WalkMapBounds(info.map)
  if not bounds or bounds.id~=instance then return end
  info.bounds=bounds
  local function distance2(point)
    return (west-bounds.west-point.x*bounds.width)^2+(north-bounds.north-point.y*bounds.height)^2
  end
  for _,point in ipairs(info.points) do if distance2(point)<=100^2 then return "planned" end end
  if info.alt and distance2(info.alt)<=175^2 then return "alternative" end
end

local function newSession(step,info)
  return {step=step,ids=info and info.ids or {step.reputationTarget.faction},elapsed=0,
    lastValues={},total={},history={},names={}}
end

function QuestRelay:SampleFarm(step)
  if not killFarm(step) or not trackingActive(self,step) then self.farmSession=nil; return end
  local info=self:DecodeFarmInfo(step.farmInfo)
  local session=self.farmSession
  if not session or session.step~=step then
    session=newSession(step,info)
    self.farmSession=session
  end
  local now=GetTime()
  if session.checked and now-session.checked<1 then return end
  session.checked=now
  local camp=campAt(self,step,info)
  if not camp then session.last=nil; return end
  if session.camp and camp~=session.camp then
    session=newSession(step,info)
    self.farmSession=session
  end
  local interval=session.last and now-session.last
  session.camp,session.last,session.checked=camp,now,now
  if interval and interval>10 then interval=nil end
  session.elapsed=session.elapsed+(interval or 0)
  for _,id in ipairs(session.ids) do
    local standing,name=self:LiveFactionStanding(id)
    local old=session.lastValues[id]
    if interval and standing and old then session.total[id]=(session.total[id] or 0)+standing-old end
    session.lastValues[id],session.names[id]=standing,name or session.names[id]
  end
  local rows=session.history
  if not rows[1] or session.elapsed-rows[#rows].elapsed>=5 then
    local snapshot={elapsed=session.elapsed}
    for _,id in ipairs(session.ids) do snapshot[id]=session.total[id] or 0 end
    rows[#rows+1]=snapshot
    while #rows>1 and rows[2].elapsed<=session.elapsed-600 do table.remove(rows,1) end
  end
end

local function minutes(seconds)
  return math.max(1,math.ceil(seconds/60)).." min"
end

local function number(value)
  return (tostring(math.floor(math.abs(value)+.5)):reverse():gsub("(%d%d%d)","%1,"):reverse():gsub("^,",""))
end

function QuestRelay:FarmRateText(step)
  if not killFarm(step) then return end
  local info=self:DecodeFarmInfo(step.farmInfo)
  local session=self.farmSession
  local goal=step.reputationTarget
  local current=self:ReputationFarmProgress(step)
  if not current or current>=goal.points then return end
  local remaining=goal.points-current
  local main,details=nil,{}
  local rate
  if session and session.step==step then
    local base=session.history[1]
    local elapsed=base and session.elapsed-base.elapsed or 0
    if elapsed>=30 then
      local primary=session.total[goal.faction] or 0
      rate=(primary-(base[goal.faction] or 0))*3600/elapsed
      main=(session.last and "Measured" or "Paused").."  "..number(math.max(0,rate)).." rep/h"
      if rate>0 then main=main.."  ·  "..minutes(remaining*3600/rate).." left" end
      for _,id in ipairs(session.ids) do
        local delta=session.total[id] or 0
        if delta~=0 or id==goal.faction then
          local recent=(delta-(base[id] or 0))*3600/elapsed
          details[#details+1]=(session.names[id] or ("Faction "..id)).."  "..(delta>=0 and "+" or "-")..
            number(delta).."  ·  "..(recent<0 and "-" or "")..number(recent).." rep/h"
        end
      end
    end
  end
  local atAlternative=session and session.step==step and session.camp=="alternative"
  if info then
    local planned=atAlternative and info.alt and info.alt.rate or info.rate
    if not main then main="Estimated  "..number(planned).." rep/h  ·  "..minutes(remaining*3600/planned).." left" end
    if info.alt and not atAlternative then
      local alt=info.alt
      local away=alt.travel+remaining*3600/alt.rate
      local stay=rate or planned
      details[#details+1]=string.format("Nearby camp (%.1f, %.1f)  ·  estimated %s rep/h",alt.x*100,alt.y*100,number(alt.rate))
      details[#details+1]="Move  "..minutes(away).." including "..minutes(alt.travel).." travel"..
        (stay>0 and ("  ·  Stay  "..minutes(remaining*3600/stay)..(rate and " measured" or " estimated")) or "  ·  No recent gains here")
    end
  end
  return main,table.concat(details,"\n")
end

-- Each translucent disc is centered on a recorded spawn. Disjoint clusters
-- stay separate, including pirates on different ships.
local world,mini={dots={}},{dots={}}
local function hide(view)
  if view.frame then view.frame:Hide() end
end

function QuestRelay:FarmStandingChanged(step)
  self.farmDisplayChecked = nil
  if not killFarm(step) then return end
  if not trackingActive(self,step) then
    hide(world)
    hide(mini)
  end
  self:SampleFarm(step)
end

local function begin(view,parent,level)
  if not view.frame then view.frame=CreateFrame("Frame",nil,parent) end
  if view.frame:GetParent()~=parent then view.frame:SetParent(parent) end
  view.frame:ClearAllPoints()
  view.frame:SetAllPoints(parent)
  view.frame:SetFrameLevel(level)
  view.frame:Show()
  view.used=0
end

local function dot(view,anchor,x,y,rx,ry)
  if rx<.2 or ry<.2 then return end
  view.used=view.used+1
  local texture=view.dots[view.used]
  if not texture then
    texture=view.frame:CreateTexture(nil,"ARTWORK")
    texture:SetTexture("Interface\\AddOns\\QuestRelay_Guide\\Media\\Disc")
    texture:SetVertexColor(.31,.86,.68,.40)
    view.dots[view.used]=texture
  end
  texture:ClearAllPoints()
  texture:SetPoint("CENTER",view.frame,anchor,x,y)
  texture:SetSize(2*rx,2*ry)
  texture:Show()
end

local function finish(view)
  for i=view.used+1,#view.dots do view.dots[i]:Hide() end
end

function QuestRelay:DrawWorldFarm(step,canvas,map,width,height,scale)
  local info=self:ActiveFarmArea(step)
  if not info or not canvas or not info.bounds then return hide(world) end
  if world.info==info and world.map==map and world.canvas==canvas and world.width==width and
      world.height==height and world.scale==scale then world.frame:Show(); return end
  local src=info.bounds
  local ox,oy,sx,sy=0,0,1,1
  if info.map~=map then
    if map==947 then
      if not (C_Map and C_Map.GetMapRectOnMap) then return hide(world) end
      local left,right,top,bottom=C_Map.GetMapRectOnMap(info.map,map)
      if not left or not right or not top or not bottom or right<=left or bottom<=top then return hide(world) end
      ox,oy,sx,sy=left,top,right-left,bottom-top
    else
      local target=self:WalkMapBounds(map)
      if not target or target.id~=src.id then return hide(world) end
      ox,oy=(src.west-target.west)/target.width,(src.north-target.north)/target.height
      sx,sy=src.width/target.width,src.height/target.height
    end
  end
  begin(world,canvas,9989)
  world.info,world.map,world.canvas,world.width,world.height,world.scale=info,map,canvas,width,height,scale
  local rx=math.max(2/scale,20*math.abs(sx*width/src.width))
  local ry=math.max(2/scale,20*math.abs(sy*height/src.height))
  for _,point in ipairs(info.points) do
    local x,y=(ox+sx*point.x)*width,(oy+sy*point.y)*height
    dot(world,"TOPLEFT",x,-y,math.min(rx,x,width-x),math.min(ry,y,height-y))
  end
  finish(world)
end

function QuestRelay:DrawMinimapFarm(step,radius)
  local info=radius and self:ActiveFarmArea(step)
  if not info or not info.bounds or (IsInInstance and IsInInstance()) or (UnitOnTaxi and UnitOnTaxi("player")) then return hide(mini) end
  local b=info.bounds
  local id,north,west=self:PlayerWorldPos()
  if id~=b.id or not north or not west then return hide(mini) end
  local heading=0
  if GetCVar and GetCVar("rotateMinimap")=="1" then heading=GetPlayerFacing and GetPlayerFacing() end
  local width,height=Minimap:GetWidth(),Minimap:GetHeight()
  if not heading or width<=0 or height<=0 then return hide(mini) end
  if mini.info==info and mini.north==north and mini.west==west and mini.radius==radius and
      mini.heading==heading and mini.width==width and mini.height==height then mini.frame:Show(); return end
  mini.info,mini.north,mini.west,mini.radius,mini.heading,mini.width,mini.height=info,north,west,radius,heading,width,height
  begin(mini,Minimap,Minimap:GetFrameLevel()+1)
  local cos,sin=math.cos(heading),math.sin(heading)
  local sx,sy=width/(2*radius),height/(2*radius)
  for _,point in ipairs(info.points) do
    local dx,dy=west-b.west-point.x*b.width,b.north+point.y*b.height-north
    local r=math.min(20,radius-math.sqrt(dx*dx+dy*dy))
    if r>0 then dot(mini,"CENTER",(dx*cos+dy*sin)*sx,(dy*cos-dx*sin)*sy,r*sx,r*sy) end
  end
  finish(mini)
end
