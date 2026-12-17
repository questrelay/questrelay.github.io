-- Exercise the actual compass frame and navigation updates with WoW world axes.
dofile("tests/addon/frames.lua")
dofile("addon/QuestRelay_Guide/Core.lua")
dofile("addon/QuestRelay_Guide/UI.lua")
dofile("addon/QuestRelay_Guide/Compass.lua")
QuestRelayDB = { settings = { compass = true } }
function GetLocale() return "enUS" end
local fly = { id = "fly", kind = "fly", title = "Fly to Booty Bay", detail = "From Kargath · about 6 min", zoneName = "Badlands", x = 5, y = 10 }
local steps, active = { fly }, fly
local pc, north, west, facing = 1, 0, 0, 0
local tc, tn, tw = 1, 0, -1200
local lookups = 0
function GetPlayerFacing() return facing end
function QuestRelay:RestorePosition() end
function QuestRelay:Steps() return steps end
function QuestRelay:CurrentStep() lookups = lookups + 1; return active end
function QuestRelay:Progress() error("A compass refresh must not enumerate every completed step") end
function QuestRelay:PlayerWorldPos() return pc, north, west end
function QuestRelay:MapForZone(zone) if zone == "Badlands" then return 3 end end
function QuestRelay:WorldPos(map, x, y)
  assert(map == 3 and x == 0.05 and y == 0.10, "guide coordinates must be normalized")
  return tc, tn, tw
end
function QuestRelay:SetWaypoint() end
local function contains(text, needle) return text and text:find(needle, 1, true) end
local function check(value, message) assert(value, message) end
QuestRelay:CreateCompass()
QuestRelay:RefreshCompass()
check(QuestRelay:FormatDistance(1200) == "1200 yd", "world units must be reported in yards")
check(QuestRelay.CompassDistance.text == "1200 yd" and QuestRelay.CompassDirection.text == "east", "dedicated distance and cardinal bearing")
check(QuestRelay.CompassArrow.shown and math.abs(QuestRelay.CompassArrow.rotation - 1.5 * math.pi) < .001, "relative bearing")
check(QuestRelay.CompassMain.text == fly.title and contains(QuestRelay.CompassSub.text, "Kargath") and contains(QuestRelay.CompassContext.text, "Board in Badlands"), "flight destination and boarding point")
check(QuestRelay.CompassCount.text == "Step 1 / 1", "step count")
do
  dofile("addon/QuestRelay_Guide/DungeonData.lua")
  active = {id="bind", kind="hearth", title="Set hearthstone: Undercity", zone=1497, zoneName="Undercity",
    x=67.74, y=37.89, detail="Bind with Norman in Undercity, then return to the route · Ride the outdoor stretch on the way to this stop."}
  QuestRelay:RefreshCompass()
  check(QuestRelay.CompassMain.text == active.title and QuestRelay.CompassSub.text == "Speak to Innkeeper Norman",
    "show the innkeeper beside the named destination on older guides")
  check(QuestRelay:DisplayStepDetail(active) == "Speak to Innkeeper Norman in Undercity, then return to the route · Ride the outdoor stretch on the way to this stop.",
    "keep approach instructions on the tracker")
  active = fly
  QuestRelay:RefreshCompass()
end
do
  local bag = {id="claw",kind="accept",item=16305,zoneName="Badlands",x=5,y=10,
    detail="For a dungeon · Use Sharptalon's Claw in your bags to accept the quest"}
  QuestRelay:UpdateCompassBearing(bag)
  check(QuestRelay.CompassDistance.text == "Use item" and QuestRelay.CompassDirection.text == "In your bags",
    "legacy bag steps should tell the player to use the item here")
  check(not QuestRelay.CompassArrow:IsShown() and not QuestRelay:StepPositionOnMap(bag,3),
    "bag actions have no compass arrow or destination pin")
  bag.detail = "Loot Sharptalon's Claw from Sharptalon to accept the quest"
  check(QuestRelay:StepPositionOnMap(bag,3) == .05, "the same item's physical source should keep its pin")
  QuestRelay:RefreshCompass()
end
do
  local original = QuestRelay.WorldPos
  local path = {{mapID=1415, x=.20, y=.50}, {mapID=1415, x=.21, y=.50}}
  function QuestRelay:WalkingTarget() return path[1], 1, path, nil, "approach" end
  function QuestRelay:WorldPos(map, x, y)
    if map == 1415 and x == .20 and y == .50 then return 1, 35, 0 end
    return original(self, map, x, y)
  end
  QuestRelay:RefreshCompass()
  check(QuestRelay.CompassDistance.text == "35 yd" and QuestRelay.CompassDirection.text == "Next turn",
    "the compass directs the player toward the next terrain corner")
  check(QuestRelay:DistanceTo(fly) == 1200 and not QuestRelay:IsNear(fly, 40), "reaching a corner must not complete an objective")
  function QuestRelay:WalkingTarget() return nil, nil, nil, "In transit" end
  QuestRelay:UpdateCompassBearing(fly)
  check(not QuestRelay.CompassArrow:IsShown() and QuestRelay.CompassDistance.text == "In transit", "hide walking directions while riding")
  QuestRelay.WorldPos, QuestRelay.WalkingTarget = original, nil
  QuestRelay:RefreshCompass()
end
do
  local grind = { id = "s2", kind = "reputation", npc = 4723, npcName = "Foreman Cozzle",
    title = "Grind 660 Foreman Cozzle", zoneName = "Stranglethorn Vale",
    detail = "Booty Bay +16,500 rep. Kill rewards, rank caps and spillover use Classic VMaNGOS estimates." }
  local recorded, mixedKills, progress = 0, 1, QuestRelay.GrindKillProgress
  function QuestRelay:GrindKillProgress(step, target)
    if target then return mixedKills, target.count, target.name end
    if step == grind then return recorded, 660, step.npcName end
  end
  active, steps = grind, { fly, grind }
  QuestRelay:RefreshCompass()
  check(QuestRelay.CompassMain.text == "Kill Foreman Cozzle" and QuestRelay.CompassFocusCount.text == "0/660",
    "grinds show an action and the number killed out of the target")
  check(not QuestRelay.CompassSub:IsShown() and QuestRelay.CompassContext.text == "Stranglethorn Vale",
    "the zone stays visible without the planner explanation")
  recorded = 12
  QuestRelay:RefreshCompass()
  check(QuestRelay.CompassFocusCount.text == "12/660" and contains(grind.detail, "Booty Bay"), "refresh shows new progress and retains full guide notes")
  local liveFarm, current = QuestRelay.ReputationFarmProgress, 8995
  grind.reputationTarget = { faction = 21, points = 9000, name = "Booty Bay" }
  function QuestRelay:ReputationFarmProgress(s)
    if s.reputationTarget then return current, s.reputationTarget.points, s.reputationTarget.name end
  end
  QuestRelay:RefreshCompass()
  check(QuestRelay.CompassSub.text == "Booty Bay · 5 rep left · Friendly 5,995 to Honored" and QuestRelay.CompassFocusCount.text == "12/660",
    "a farm shows live standing across a rank boundary alongside its kill counter")
  current = nil
  QuestRelay:RefreshCompass()
  check(QuestRelay.CompassSub.text == "Booty Bay · Goal Honored", "an unavailable standing still shows the expected rank")
  active = { kind = "reputation", title = "Farm the camp", detail = grind.detail,
    killTargets = { {npc = 4723, name = "Foreman Cozzle", count = 1}, {npc = 674, name = "Miner", count = 5} } }
  QuestRelay:RefreshCompass()
  check(QuestRelay.CompassMain.text == active.title and not QuestRelay.CompassSub:IsShown(), "mixed farms show the camp action")
  check(QuestRelay.CompassRows[1].label.text == "Foreman Cozzle" and QuestRelay.CompassRows[1].count.text == "1/1"
    and QuestRelay.CompassRows[2].label.text == "Miner" and QuestRelay.CompassRows[2].count.text == "1/5", "mixed farms show every target's live quota")
  active.reputationTarget = { faction = 21, points = 7245, name = "Booty Bay" }
  current = 4510
  QuestRelay:RefreshCompass()
  check(QuestRelay.CompassSub.text == "Booty Bay · 2,735 rep left · Friendly 1,510 to 4,245" and QuestRelay.CompassRows[2].count.text == "1/5",
    "mixed farms show a shared reputation goal above the individual mobs")
  active = {
    kind = "reputation", title = "Farm Gadgetzan reputation in Stranglethorn Vale", zoneName = "Stranglethorn Vale",
    reputationTarget = { faction = 369, points = 6260, name = "Gadgetzan" },
    killTargets = {
      { npc = 2551, name = "Brutus", count = 12 }, { npc = 2547, name = "Ironpatch", count = 15 },
      { npc = 2549, name = "Garr Salthoof", count = 12 }, { npc = 2550, name = "Captain Stillwater", count = 12 },
      { npc = 2548, name = "Captain Keelhaul", count = 15 }, { npc = 4505, name = "Bloodsail Deckhand", count = 135 },
      { npc = 1563, name = "Bloodsail Swashbuckler", count = 12 }, { npc = 1564, name = "Bloodsail Warlock", count = 30 },
      { npc = 1565, name = "Bloodsail Sea Dog", count = 73 },
    },
    detail = "Brutus ×12 (12 rep/kill), Ironpatch ×15 (12 rep/kill), Garr Salthoof ×12 (12 rep/kill), "
      .. "Captain Stillwater ×12 (12 rep/kill), Captain Keelhaul ×15 (12 rep/kill), Bloodsail Deckhand ×135 (2.5 rep/kill), "
      .. "Bloodsail Swashbuckler ×12 (2.5 rep/kill), Bloodsail Warlock ×30 (2.5 rep/kill), Bloodsail Sea Dog ×73 (2.5 rep/kill).",
  }
  local settings = QuestRelayDB.settings
  local savedSize, savedWidth, savedFace = settings.compassFontSize, settings.compassWidth, settings.compassFontFace
  settings.compassFontSize, settings.compassWidth, settings.compassFontFace = 12, 530, "friz"
  current = 5206
  local kills = { [2551] = 3, [4505] = 8 }
  function QuestRelay:GrindKillProgress(step, target)
    if target then return kills[target.npc] or 0, target.count, target.name end
    return progress(self, step)
  end
  QuestRelay:RefreshCompass()
  check(QuestRelay.CompassMain.text == active.title and QuestRelay.CompassSub.text == "Gadgetzan · 1,054 rep left · Friendly 2,206 to 3,260",
    "the installed Gadgetzan step keeps its live reputation target")
  local named, crew = QuestRelay.CompassRows[1], QuestRelay.CompassRows[2]
  local header = QuestRelay.CompassFarmHeader
  check(header and header.label:IsVisible() and header.label.text == "Kill any mix"
    and header.killed:IsVisible() and header.killed.text == "Killed"
    and header.count:IsVisible() and header.count.text == "Est. kills left", "mixed farms explain their three columns once")
  check(contains(named.label.text, "Bloodsail") and named.killed.text == "3" and named.count.text == "88"
    and contains(crew.label.text, "Bloodsail") and not crew.label.text:match("^or ")
    and crew.killed.text == "8" and crew.count.text == "422",
    "the nine-target guide shows recorded kills and how many of each group alone would finish the step")
  check((not QuestRelay.CompassRows[3] or not QuestRelay.CompassRows[3].label:IsVisible()) and QuestRelay.CompassScroll:GetVerticalScrollRange() == 0,
    "both payout groups fit in the saved compass without scrolling")
  local farmRows = QuestRelay:CompassObjectives(active)
  check(farmRows[1].objective.need == 66 and farmRows[1].objective.farmKillsLeft == 88
    and farmRows[2].objective.need == 250 and farmRows[2].objective.farmKillsLeft == 422,
    "both groups retain numeric estimates and the suggested mix accounts for all nine mobs")
  for _, size in ipairs({ { 12, 530 }, { 22, 360 } }) do
    settings.compassFontSize, settings.compassWidth = size[1], size[2]
    QuestRelay:RefreshCompass()
    check(QuestRelay.Compass:GetWidth() <= size[2] and QuestRelay.CompassMain.fontSize == size[1], "farm tables honor the saved width and font size")
    local edges = {}
    local bottom = -select(5, QuestRelay.CompassSub:GetPoint()) + QuestRelay.CompassSub:GetHeight()
    for _, row in ipairs({ header, named, crew }) do
      local top = -select(5, row.label:GetPoint())
      check(top >= bottom, "each farm group clears the preceding text")
      local right = -1
      for _, key in ipairs({ "label", "killed", "count" }) do
        local cell = row[key]
        local _, _, _, x, y = cell:GetPoint()
        check(cell:IsVisible() and x > right and -y == top and cell:GetHeight() >= cell:GetStringHeight(),
          "the three table cells fit side by side and allow their text to wrap")
        right = x + cell:GetWidth()
        check(right <= QuestRelay.CompassBody:GetWidth() + 1 and cell.fontFace == "Fonts\\FRIZQT__.TTF",
          "each farm table cell uses the selected font and fits in the compass")
        if key ~= "label" then
          check(cell:GetJustifyH() == "RIGHT" and (not edges[key] or math.abs(edges[key] - right) <= 1),
            "each numeric column aligns to the right edge of its heading")
          check(row == header or cell:GetWidth() >= cell:GetStringWidth(), "each kill count fits on one line")
          edges[key] = right
        end
        bottom = math.max(bottom, top + cell:GetHeight())
      end
    end
    check(bottom <= QuestRelay.CompassBody:GetHeight() + 1, "the final farm group is reachable at both text sizes")
  end
  current = 6200
  QuestRelay:RefreshCompass()
  check(named.killed.text == "3" and named.count.text == "5" and crew.killed.text == "8" and crew.count.text == "24",
    "reputation from another source immediately lowers both estimates and preserves the kills recorded")
  current = nil
  QuestRelay:RefreshCompass()
  check(named.count.text == "3/66" and crew.count.text == "8/250", "an unavailable standing restores each group's planned quota")
  check(not header.label:IsVisible() and not header.killed:IsVisible() and not header.count:IsVisible()
    and not named.killed:IsVisible() and not crew.killed:IsVisible(), "the quota view clears the estimate header and recorded-kill column")
  QuestRelay.GrindKillProgress = progress

  active = { id="deadwood", kind="reputation", title="Farm Timbermaw Hold reputation in Felwood",
    reputationTarget={faction=576, name="Timbermaw Hold", points=1865},
    killTargets={{npc=7154, name="Deadwood Gardener", count=84}, {npc=7153, name="Deadwood Warrior", count=153},
      {npc=7155, name="Deadwood Pathfinder", count=56}},
    killGroups={{repPerKill=5, npcs={7154, 7153, 7155}}} }
  current = 1790
  settings.compassFontSize, settings.compassWidth = 12, 665
  QuestRelay:RefreshCompass()
  check(header.killed:IsVisible() and header.count:IsVisible() and named.killed.text == "0" and named.count.text == "15"
    and contains(named.label.text, "Deadwood Warrior") and not crew.label:IsVisible(),
    "the Deadwood row separates observed kills from the live estimate for a single payout")
  current = 1795
  QuestRelay:RefreshCompass()
  check(named.count.text == "14" and named.killed.text == "0", "gaining reputation alone never creates recorded kills")

  -- Older camps without payout data still need a readable, scrollable layout for every target.
  active = { kind = "reputation", title = "Farm the camp", killTargets = {} }
  for i, name in ipairs({"Scout", "Pathfinder", "Shadow Hunter", "Fire Caller", "Skullsplitter", "Bonecaster", "Mystic", "Witch Doctor"}) do
    active.killTargets[i] = { npc = 1100 + i, name = name, count = 12 + i }
  end
  local function checkFarmLayout(compact)
    local cells, lines, countEdges = {}, {}, {}
    local lineCount = 0
    for i, target in ipairs(active.killTargets) do
      local label, count = QuestRelay.CompassRows[i].label, QuestRelay.CompassRows[i].count
      check(label:IsVisible() and label.text == target.name and count:IsVisible() and count.text == "0/" .. target.count,
        "each target with an unknown payout keeps its live quota")
      local _, _, _, x, y = label:GetPoint()
      local _, _, _, countX, countY = count:GetPoint()
      local right = countX + count:GetWidth()
      local top, bottom = -y, -y + math.max(label:GetHeight(), count:GetHeight())
      check(x >= 0 and y == countY and x + label:GetWidth() < countX and right <= QuestRelay.CompassBody:GetWidth() + 1,
        "each label and count fit side by side inside the objective area")
      check(label:GetHeight() >= label:GetStringHeight() and count:GetWidth() >= count:GetStringWidth(),
        "the full target name and quota are readable")
      for _, cell in ipairs(cells) do
        check(bottom <= cell.top or cell.bottom <= top or right < cell.left or cell.right < x,
          "farm targets do not overlap neighboring names or counters")
      end
      cells[i] = { left = x, right = right, top = top, bottom = bottom }
      if not lines[y] then lines[y], lineCount = true, lineCount + 1 end
      if compact then
        check(label:GetStringHeight() == label.fontSize, "short target names stay on one line when there is room")
        check(not countEdges[x] or math.abs(countEdges[x] - right) <= 1, "farm quotas align down each column")
        countEdges[x] = right
      end
    end
    return lineCount
  end
  for _, choice in ipairs({ { 12, 530 }, { 11, 460 }, { 13, 560 } }) do
    settings.compassFontSize, settings.compassWidth = choice[1], choice[2]
    QuestRelay:RefreshCompass()
    check(checkFarmLayout(true) <= 4, "the farm uses the available width to show targets side by side")
    check(QuestRelay.CompassScroll:GetVerticalScrollRange() == 0 and not QuestRelay.CompassScroll.ScrollBar:IsShown(),
      "all eight targets are visible without scrolling")
    check(QuestRelay.Compass:GetWidth() <= choice[2] and QuestRelay.Compass:GetScale() == 1 and QuestRelay.CompassMain.fontSize == choice[1]
      and QuestRelay.CompassMain.fontFace == "Fonts\\FRIZQT__.TTF", "farm layout honors the chosen width, scale and font")
  end
  settings.compassFontSize, settings.compassWidth = 22, 360
  active.killTargets[3].name = "Shadow Hunter and the Skullsplitter officers of Stranglethorn Vale"
  QuestRelay:RefreshCompass()
  check(checkFarmLayout(false) > 4 and QuestRelay.Compass:GetWidth() <= 360 and QuestRelay.CompassMain.fontSize == 22,
    "large lettering and long names reflow the list within a narrow compass")
  local longLabel = QuestRelay.CompassRows[3].label
  check(longLabel:GetStringHeight() > longLabel.fontSize and longLabel:GetWidth() > QuestRelay.CompassBody:GetWidth() / 2,
    "a long target can wrap across a full row")
  active.killTargets[3].name = "Shadow Hunter"
  QuestRelay.ReputationFarmProgress = liveFarm
  active.reputationTarget = nil
  settings.compassFontSize, settings.compassWidth, settings.compassFontFace = savedSize, savedWidth, savedFace
  for i = 9, 32 do active.killTargets[i] = {npc = 1000 + i, name = "Camp mob " .. i, count = i} end
  QuestRelay:RefreshCompass()
  local range = QuestRelay.CompassScroll:GetVerticalScrollRange()
  check(range > 0 and QuestRelay.CompassScroll.ScrollBar:IsShown(), "a long farm target list can scroll")
  QuestRelay.CompassScroll:SetVerticalScroll(range)
  local last = QuestRelay.CompassRows[32]
  local bottom = -select(5, last.label:GetPoint()) + last.label:GetHeight()
  check(last.count.text == "0/32" and bottom - range <= QuestRelay.CompassScroll:GetHeight() + 1,
    "the last target and its quota can be brought fully into view")
  active = { kind = "collect", title = "Collect Heart of Mokk", detail = "Loot from Mokk the Savage · Quest: Stranglethorn Fever" }
  QuestRelay:RefreshCompass()
  check(QuestRelay.CompassSub.text == "Loot from Mokk the Savage", "only the useful pickup instruction is shown")
  for _, row in ipairs(QuestRelay.CompassRows) do
    check(not row.label:IsShown() and not row.count:IsShown() and (not row.killed or not row.killed:IsShown()), "leaving a farm clears every column")
  end
  check(QuestRelay.CompassScroll:GetVerticalScroll() == 0, "leaving a long farm clears its scroll offset")
  active = { kind = "note", title = "Reach level 60", detail = "The planner reached its search limit." }
  QuestRelay:RefreshCompass()
  check(not QuestRelay.CompassSub:IsShown() and not QuestRelay.CompassFocusCount:IsShown(), "notes do not show commentary or leftover progress")
  active, steps, QuestRelay.GrindKillProgress = fly, { fly }, progress
  QuestRelay:RefreshCompass()
  check(QuestRelay.CompassSub.text == "From Kargath", "flight boarding point is shown without time estimates")
end
function QuestRelay:Prev() self.lastNav = "prev" end
function QuestRelay:Next() self.lastNav = "next" end
QuestRelay.CompassPrev:RunScript("OnClick"); check(QuestRelay.lastNav == "prev", "previous")
QuestRelay.CompassNext:RunScript("OnClick"); check(QuestRelay.lastNav == "next", "next")

do
  local frame = QuestRelay.Compass
  check(frame.kind == "Button" and frame:GetScript("OnClick"), "the compass itself must accept waypoint clicks")
  local restore, remember = QuestRelay.RestoreStepWaypoint, QuestRelay.RememberPosition
  local restores, moves, saves = 0, 0, 0
  function QuestRelay:RestoreStepWaypoint() restores = restores + 1 end
  function frame:StartMoving() moves = moves + 1 end
  function frame:StopMovingOrSizing() end
  function QuestRelay:RememberPosition(f, key)
    check(f == frame and key == "compassPoint", "only save the position of the compass frame")
    saves = saves + 1
  end
  frame:RunScript("OnClick", "RightButton")
  frame:RunScript("OnClick", "LeftButton")
  QuestRelay.CompassPrev:RunScript("OnClick", "LeftButton")
  QuestRelay.CompassNext:RunScript("OnClick", "LeftButton")
  frame:RunScript("OnDragStart", "LeftButton"); frame:RunScript("OnDragStop")
  check(restores == 1 and moves == 1 and saves == 1, "dragging and the step buttons are independent of restoring a waypoint")
  QuestRelayDB.settings.locked = true
  frame:RunScript("OnDragStart", "LeftButton"); frame:RunScript("OnDragStop")
  frame:RunScript("OnClick", "LeftButton")
  check(restores == 2 and moves == 1 and saves == 1, "locked compasses still accept clicks without moving")
  QuestRelayDB.settings.locked = nil
  QuestRelay.RestoreStepWaypoint, QuestRelay.RememberPosition = restore, remember
end

do
  local original = C_QuestLog
  local name = "The Sleeper Has Awakened"
  C_QuestLog = {GetNumQuestLogEntries=function() return 1 end, GetInfo=function() return {questID=5321,title=name,isFailed=true} end}
  for _, kind in ipairs({"explore","turnin"}) do
    active = {id="kerlonian", kind=kind, quest=5321, questName=name, title="Continue the escort", zoneName="Badlands", x=5, y=10}
    QuestRelay:RefreshCompass()
    check(QuestRelay.CompassMain.text == "Restart " .. name and not QuestRelay.Compass.navigationStep
      and not QuestRelay.CompassArrow:IsShown(), "a failed attempt cannot navigate to the escort endpoint or hand-in")
  end
  local followers = QuestRelay.FollowerQuests
  QuestRelay.FollowerQuests = {[5321]=true}
  C_QuestLog.GetInfo = function() return {questID=5321,title=name} end
  C_QuestLog.ReadyForTurnIn = function() return false end
  QuestRelay:RefreshCompass()
  check(QuestRelay.CompassMain.text == "Finish " .. name and not QuestRelay.Compass.navigationStep,
    "a guide containing only the old hand-in cannot send a retaken, unfinished escort to the recipient")
  C_QuestLog.ReadyForTurnIn = function() return true end
  QuestRelay:RefreshCompass()
  check(QuestRelay.CompassMain.text == active.title and QuestRelay.Compass.navigationStep == active,
    "the live client restores the original hand-in as soon as it becomes ready")
  QuestRelay.FollowerQuests = followers
  C_QuestLog.GetInfo = function() return {questID=5321,title=name,isFailed=true} end
  active.kind, active.objectives = "explore", {{quest=5321,index=1},{quest=4491,index=1}}
  QuestRelay:RefreshCompass()
  check(QuestRelay.CompassMain.text == active.title, "a failed primary does not hide independent work in a shared card")
  C_QuestLog, active = original, fly
  QuestRelay:RefreshCompass()
end
local reads = lookups
tw, facing = -10, nil
QuestRelay.Compass:RunScript("OnUpdate", 0.2)
check(not QuestRelay.CompassArrow.shown and QuestRelay.CompassDistance.text == "10 yd" and QuestRelay.CompassDirection.text == "east", "unknown facing retains absolute distance and bearing")
check(reads == lookups, "movement tick should only update navigation")
tw, facing = -2, 0
QuestRelay.Compass:RunScript("OnUpdate", 0.2)
check(not QuestRelay.CompassArrow.shown and QuestRelay.CompassDirection.text == "At boarding point", "boarding is distinct from arrival at the flight destination")
fly.kind = "travel"
QuestRelay:RefreshCompass()
check(not QuestRelay.CompassArrow.shown and QuestRelay.CompassDirection.text == "Arrived", "no arbitrary bearing on arrival")
fly.kind = "fly"
tc = 2
QuestRelay:RefreshCompass()
check(not QuestRelay.CompassArrow.shown and QuestRelay.CompassDistance.text == "Position unavailable" and contains(QuestRelay.CompassDirection.text, "continent"), "cross-continent navigation")
check(contains(QuestRelay.CompassContext.text, "Badlands"), "boarding destination on a different continent")
tc, pc = 1, nil
QuestRelay:RefreshCompass()
check(not QuestRelay.CompassArrow.shown and QuestRelay.CompassDistance.text == "Position unavailable", "missing player position")
pc = 1
for _, value in ipairs({false, "invalid", -2, 101}) do
  fly.x = value or nil
  QuestRelay:RefreshCompass()
  check(not QuestRelay.CompassArrow.shown and QuestRelay.CompassDistance.text == "Position unavailable", "missing or invalid target")
end
active = nil
QuestRelay:RefreshCompass()
check(not QuestRelay.Compass.shown, "no active step")
for _, scale in ipairs({0.75, 1, 1.5}) do
  QuestRelay.Compass = nil
  QuestRelayDB.settings.compassScale = scale
  active, fly.x, pc = fly, 5, nil
  QuestRelay:CreateCompass()
  QuestRelay:RefreshCompass()
  local frame = QuestRelay.Compass
  check(frame:GetHeight() >= 60 and frame:GetHeight() <= 90, "a short travel instruction stays compact")
  check(frame:GetScale() == scale, "saved compass scale")
  check(QuestRelay.CompassDistance:GetStringHeight() <= frame:GetHeight() / 2, "unavailable label fits at configured scale")
end

local caught = { id = "s28", kind = "kill", quest = 4449, questName = "Caught!", title = "Kill Dark Iron Geologist ×8",
  zoneName = "Searing Gorge", detail = "Quest: Caught!" }
local log = { { text = "Silk Cloth: 6/15" }, { text = "0/8 Dark Iron Geologist slain" } }
C_QuestLog = {
  GetNumQuestLogEntries = function() return 1 end,
  GetInfo = function() return { title = "Caught!", questID = 4449 } end,
  GetQuestObjectives = function() return log end,
}
steps = {}
for i = 1, 2245 do steps[i] = { id = "s" .. i } end
active, steps[28] = caught, caught
QuestRelay:RefreshCompass()
local cloth = QuestRelay.CompassRows[1]
check(contains(QuestRelay.CompassContext.text, "Caught!") and contains(QuestRelay.CompassContext.text, "Searing Gorge"), "quest and zone in header")
check(QuestRelay.CompassMain.text == "Kill Dark Iron Geologist" and QuestRelay.CompassFocusCount.text == "0/8", "current task has its own single live counter")
check(cloth.label:IsVisible() and cloth.label.text == "Silk Cloth" and cloth.count.text == "6/15", "other quest objective and count visible on the compass")
check(QuestRelay.CompassMain.fontSize == 13 and cloth.label.fontSize == 12 and QuestRelay.CompassContext.fontSize == 11, "distinct, restrained text sizes")
check(QuestRelay.CompassMain.fontFace == "Fonts\\ARIALN.TTF" and cloth.label.fontFace == QuestRelay.CompassMain.fontFace, "clean HUD typeface on English clients")
check(QuestRelay.CompassCount.text == "Step 28 / 2245" and QuestRelay.CompassCount:GetWidth() >= QuestRelay.CompassCount:GetStringWidth(), "large step counter stays on one line")
check(QuestRelay.CompassScroll:GetVerticalScrollRange() == 0, "both Caught! counters fit without scrolling")
local caughtWidth = QuestRelay.Compass:GetWidth()
check(caughtWidth < QuestRelay:CompassWidth() and QuestRelay.Compass:GetHeight() >= 78, "a short quest fits its contents inside the chosen width limit")
local function checkCountGap(label, counter)
  local x = select(4, counter:GetPoint())
  check(x >= label:GetStringWidth() and x - label:GetStringWidth() <= 14, "each count sits beside its own label")
end
checkCountGap(QuestRelay.CompassMain, QuestRelay.CompassFocusCount)
checkCountGap(cloth.label, cloth.count)
local contextX = select(4, QuestRelay.CompassContext:GetPoint())
local bodyX = select(4, QuestRelay.CompassScroll:GetPoint())
check(contextX == bodyX, "quest context and instruction share their left edge")
QuestRelay.Compass:RunScript("OnUpdate", 0.2)
check(QuestRelay.Compass:GetWidth() == caughtWidth, "movement cannot change panel width")
local defaultHeight = QuestRelay.Compass:GetHeight()
QuestRelayDB.settings.compassWidth = 360
QuestRelay:RefreshCompass()
check(QuestRelay.Compass:GetWidth() == 360 and QuestRelay.CompassMain.fontSize == 13, "panel width is independent of font size")
check(QuestRelay.CompassScroll:GetVerticalScrollRange() == 0 and cloth.count.text == "6/15", "both counters fit the narrow width")
QuestRelayDB.settings.compassWidth = 700
UIParent:SetWidth(720)
QuestRelay:RefreshCompass()
check(QuestRelay.Compass:GetWidth() <= UIParent:GetWidth() / QuestRelay.Compass:GetScale() - 12, "custom width fits the scaled viewport")
check(QuestRelayDB.settings.compassWidth == 700, "a small viewport preserves the preferred width")
QuestRelayDB.settings.compassWidth = nil
UIParent:SetWidth(1024)
QuestRelay:RefreshCompass()
check(QuestRelay.Compass:GetHeight() == defaultHeight, "restoring width restores the layout")
log[1].text = "Silk Cloth: 9/15"
QuestRelay:RefreshCompass()
check(cloth.count.text == "9/15" and QuestRelay.CompassRows[1] == cloth, "live change updates existing row")
local twoRows = QuestRelay.Compass:GetHeight()
QuestRelayDB.settings.compassFontFace = "friz"
QuestRelayDB.settings.compassTextScale = 0.85
QuestRelay:RefreshCompass()
check(QuestRelay.CompassMain.fontFace == "Fonts\\FRIZQT__.TTF" and cloth.count.fontFace == "Fonts\\FRIZQT__.TTF",
  "changing the compass typeface restyles the headline and the existing quest counter")
check(QuestRelay.CompassMain.fontSize == 11 and cloth.label.fontSize == 10 and QuestRelay.Compass:GetWidth() <= caughtWidth
  and QuestRelay.Compass:GetHeight() == twoRows, "smaller lettering preserves compass size for a normal quest")
caught.title = "Defeat the attackers"
caught.objectives = { { quest = 4449, index = 1, name = "Dark Iron Geologist" } }
QuestRelay:RefreshCompass()
check(not QuestRelay.CompassFocusCount:IsShown() and cloth.label.text == "Dark Iron Geologist slain"
  and cloth.count.text == "0/8" and QuestRelay.CompassRows[2].label.text == "Silk Cloth", "generic instructions keep both named quest objectives")
caught.title = "Kill Dark Iron Geologist ×8"
for i = 3, 15 do log[i] = { text = string.rep("Very long objective ", 5) .. i .. ": 2/3" } end
QuestRelay:RefreshCompass()
check(QuestRelay.Compass:GetHeight() > twoRows and QuestRelay.CompassScroll:GetVerticalScrollRange() > 0, "long objective lists can scroll")
check(QuestRelay.Compass:GetWidth() == QuestRelay:CompassWidth() and QuestRelay.Compass:GetWidth() > caughtWidth
  and QuestRelay.CompassRows[3].label.fontSize == 10, "long objectives use the available width and inherit the chosen lettering")
check(QuestRelay.CompassRows[3].label.fontFace == "Fonts\\FRIZQT__.TTF", "new objective labels inherit the selected typeface")
QuestRelayDB.settings.compassTextScale = 1.2
QuestRelay:RefreshCompass()
check(QuestRelay.CompassRows[3].label.fontSize == 15 and QuestRelay.CompassMain.fontSize == 16, "existing rows respond to text size changes")
QuestRelay.CompassScroll:RunScript("OnMouseWheel", -1)
check(QuestRelay.CompassScroll:GetVerticalScroll() > 0 and QuestRelay.CompassPrev:IsVisible(), "scroll retains access to navigation")
active = fly
QuestRelay:RefreshCompass()
check(not cloth.label:IsShown() and not cloth.count:IsShown() and not QuestRelay.CompassFocusCount:IsShown(), "switching steps clears old counters")
check(QuestRelay.CompassScroll:GetVerticalScroll() == 0 and not QuestRelay.CompassScroll.ScrollBar:IsShown(), "travel resets list scrolling")

QuestRelayDB.settings.compassFontSize = 22
for _, choice in ipairs({
  { "morpheus", "Fonts\\MORPHEUS.ttf" }, { "skurri", "Fonts\\skurri.ttf" },
  { "arial", "Fonts\\ARIALN.TTF" }, { "friz", "Fonts\\FRIZQT__.TTF" },
  { "unknown", "Fonts\\ARIALN.TTF" }, { "auto", "Fonts\\ARIALN.TTF" },
}) do
  QuestRelayDB.settings.compassFontFace = choice[1]
  QuestRelay:RefreshCompass()
  for _, text in ipairs({ QuestRelay.CompassMain, QuestRelay.CompassDistance, QuestRelay.CompassDirection, QuestRelay.CompassSub,
      QuestRelay.CompassFocusCount, QuestRelay.CompassContext, QuestRelay.CompassCount, cloth.label, cloth.count,
      QuestRelay.CompassPrev.label, QuestRelay.CompassNext.label }) do
    check(text.fontFace == choice[2], "live compass typeface " .. choice[1] .. " applies to every text role")
  end
end
check(QuestRelay.CompassMain.fontSize == 22 and cloth.label.fontSize == 20 and QuestRelay.CompassContext.fontSize == 19
  and QuestRelay.CompassPrev.label.fontSize == 19, "explicit size overrides the old multiplier and preserves relative sizes")
QuestRelayDB.settings.compassWidth = 360
QuestRelay:RefreshCompass()
for _, button in ipairs({ QuestRelay.CompassPrev, QuestRelay.CompassNext }) do
  check(button:GetWidth() >= button.label:GetStringWidth() + 8, "large navigation labels fit their buttons")
end
local contextTop = -select(5, QuestRelay.CompassContext:GetPoint())
check(contextTop >= 5 + QuestRelay.CompassNext:GetHeight(), "at a narrow width the quest header clears the large navigation controls")

do
  local frame, disc = QuestRelay.Compass, QuestRelay.CompassDisc
  local distance, direction = QuestRelay.CompassDistance, QuestRelay.CompassDirection
  local columnWidth = select(4, QuestRelay.CompassScroll:GetPoint()) - 12
  local function checkCentered(inset, withArrow)
    local _, _, _, textLeft, textY = distance:GetPoint()
    local dirAnchor, relativeTo, relativePoint, dx, dy = direction:GetPoint()
    check(dirAnchor == "TOPLEFT" and relativeTo == distance and relativePoint == "BOTTOMLEFT" and dx == 0,
      "navigation labels form a vertical stack")
    local left, right = textLeft, textLeft + math.max(math.min(distance:GetWidth(), distance:GetStringWidth()),
      math.min(direction:GetWidth(), direction:GetStringWidth()))
    local top, bottom = -textY, -textY + distance:GetStringHeight()
    if direction:GetText() ~= "" then bottom = bottom - dy + direction:GetStringHeight() end
    check(disc:IsShown() == withArrow and QuestRelay.CompassArrow:IsShown() == withArrow, "only a visible arrow reserves its disc")
    if withArrow then
      check(distance:GetJustifyH() == "LEFT" and direction:GetJustifyH() == "LEFT", "bearings line up beside the arrow")
      local _, _, _, iconLeft, iconY = disc:GetPoint()
      check(iconLeft + disc:GetWidth() < textLeft, "disc clears the distance label")
      left, top = iconLeft, math.min(top, -iconY - disc:GetHeight() / 2)
      bottom = math.max(bottom, -iconY + disc:GetHeight() / 2)
    else
      for _, label in ipairs({ distance, direction }) do
        check(label:GetJustifyH() == "CENTER" and math.abs(textLeft + label:GetWidth() / 2 - columnWidth / 2) <= 1,
          "each text-only navigation line is centered within the column")
      end
      right = textLeft + distance:GetWidth()
    end
    check(left > 0 and math.abs(left - (columnWidth - right)) <= 1, "visible navigation has equal side margins")
    check(top >= inset and math.abs((top - inset) - (frame:GetHeight() - bottom)) <= 1,
      "visible navigation has equal space above and below")
  end

  local settings = QuestRelayDB.settings
  local savedSize, savedWidth, savedDetail = settings.compassFontSize, settings.compassWidth, fly.detail
  local savedPC, savedNorth, savedWest, savedFacing = pc, tn, tw, facing
  settings.compassFontSize, settings.compassWidth = 13, 460
  active, pc, tw, facing = fly, 1, -10, 0
  QuestRelay:RefreshCompass()
  checkCentered(0, true)
  local shortHeight = frame:GetHeight()
  fly.detail = string.rep("Follow the road to Booty Bay. ", 60)
  QuestRelay:RefreshCompass()
  check(frame:GetHeight() > shortHeight, "long directions expand the panel")
  checkCentered(0, true)

  facing = nil
  frame:RunScript("OnUpdate", 0.2)
  checkCentered(0, false)

  settings.compassFontSize, settings.compassWidth, pc = 22, 360, nil
  QuestRelay:RefreshCompass()
  check(distance:GetStringHeight() > distance.fontSize, "large unavailable-position label wraps")
  checkCentered(5 + QuestRelay.CompassNext:GetHeight(), false)
  pc, tn, tw, facing = 1, -12345, -12345, 0
  frame:RunScript("OnUpdate", 0.2)
  check(direction:GetStringHeight() > direction.fontSize, "a large diagonal bearing wraps beside the arrow")
  checkCentered(5 + QuestRelay.CompassNext:GetHeight(), true)
  settings.compassFontSize, settings.compassWidth, fly.detail = savedSize, savedWidth, savedDetail
  pc, tn, tw, facing = savedPC, savedNorth, savedWest, savedFacing
  QuestRelay:RefreshCompass()
end

-- On a localized client, selecting Automatic or an unavailable file restores the inherited face.
local savedLocale, savedStandard, savedSettings = GetLocale, STANDARD_TEXT_FONT, QuestRelayDB.settings
function GetLocale() return "koKR" end
STANDARD_TEXT_FONT = "Fonts\\2002.TTF"
QuestRelayDB.settings = { compass = true, compassFontFace = "morpheus", compassFontSize = 9 }
QuestRelay.Compass = nil
QuestRelay:CreateCompass()
check(QuestRelay.CompassMain.fontFace == "Fonts\\MORPHEUS.ttf" and QuestRelay.CompassMain.fontSize == 9,
  "recreating the compass loads the saved typeface and size")
QuestRelayDB.settings.compassFontFace = "auto"
QuestRelay:RefreshCompass()
check(QuestRelay.CompassMain.fontFace == STANDARD_TEXT_FONT and QuestRelay.CompassNext.label.fontFace == STANDARD_TEXT_FONT,
  "automatic typeface restores the localized font after a live change")
local setFont = QuestRelay.CompassMain.SetFont
function QuestRelay.CompassMain:SetFont(face, size, flags)
  if face == "Fonts\\skurri.ttf" then return false end
  return setFont(self, face, size, flags)
end
QuestRelayDB.settings.compassFontFace, QuestRelayDB.settings.compassFontSize = "skurri", 17
QuestRelay:RefreshCompass()
check(QuestRelay.CompassMain.fontFace == STANDARD_TEXT_FONT and QuestRelay.CompassMain.fontSize == 17,
  "an unavailable font still applies the chosen size using the locale font")
GetLocale, STANDARD_TEXT_FONT, QuestRelayDB.settings = savedLocale, savedStandard, savedSettings
-- The normal #4120 turn-in is at Talo Thornhoof outdoors. Its map target must
-- remain separate from the nearby, physically observed Dire Maul portal.
dofile("addon/QuestRelay_Guide/DungeonData.lua")
dofile("addon/QuestRelay_Guide/Walking.lua")
dofile("addon/QuestRelay_Guide/Profile.lua")
local handin = {kind="turnin", quest=4120, zone=357, zoneName="Feralas", x=76.18,y=43.83}
local world, build, z, ghost = 429, "71139", -3.4647, false
local n, w = -65.6559, 159.561
function IsInInstance() return true, "party" end
function GetInstanceInfo() return "Dire Maul","party",1,"",5,0,false,world end
function GetRealZoneText() return "Dire Maul" end
function GetBuildInfo() return "1.60.1",build end
function UnitPosition() return n,w,z,429 end
function UnitIsDeadOrGhost() return ghost end
facing = 0
QuestRelay:UpdateCompassBearing(handin)
check(QuestRelay.CompassDistance.text == "10 yd" and QuestRelay.CompassDirection.text == "Exit portal"
  and QuestRelay.CompassArrow:IsShown(), "Direct the player to the verified inside trigger at this return portal")
check(math.abs(QuestRelay.CompassArrow.rotation-math.atan2(.306,9.6901))<.001, "Aim at the trigger from the chamber side")
check(QuestRelay:DistanceTo(handin)==nil and not QuestRelay:IsNear(handin,40), "The portal cannot complete Talo's outdoor hand-in")
n,w,z = -55.9658,159.867,-3.46206
QuestRelay:UpdateCompassBearing(handin)
check(QuestRelay.CompassDirection.text=="Exit portal" and not QuestRelay.CompassArrow:IsShown(), "A player on the trigger gets a label")
local function noDoor(step)
  QuestRelay:UpdateCompassBearing(step or handin)
  check(not QuestRelay.CompassArrow:IsShown() and QuestRelay.CompassDirection.text~="Exit portal", "Never guess an indoor route")
end
z=z+8; noDoor(); z=z-8
world=189; noDoor(); world=429
build="99999"; noDoor(); build="71139"
ghost=true; noDoor(); ghost=false
noDoor({kind="dungeon",zone=357,x=58,y=33})
noDoor({kind="hearth",zone=357,x=76,y=43})

-- A dungeon contact can inherit its outdoor entrance pin in both old and
-- current exports. Even at a real portal the player must stay for this NPC.
noDoor({kind="turnin",quest=7643,zone=357,x=59,y=31})
noDoor({kind="accept",zone=357,x=59,y=31,detail="Inside Dire Maul · From Lorekeeper Lydros"})
noDoor({kind="travel",zone=357,x=59,y=31,title="Travel to Dire Maul"})
issecretvalue=function(value) return value==z end
noDoor(); issecretvalue=nil
n,w,z=-65.6559,159.561,-3.4647
QuestRelay:UpdateCompassBearing({kind="fly",zone=357,x=75.41,y=44.38})
check(QuestRelay.CompassDirection.text=="Exit portal","Use the same observed portal before boarding a flight outdoors")
GetPlayerFacing=function() error("facing unavailable") end
QuestRelay:UpdateCompassBearing(handin)
check(QuestRelay.CompassDistance.text == "10 yd" and not QuestRelay.CompassArrow:IsShown(), "A restricted heading can still show portal distance")
print("Compass bearings, objective layout and verified dungeon exits passed")
