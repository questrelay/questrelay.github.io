dofile("tests/addon/frames.lua")
dofile("addon/QuestRelay_Guide/Core.lua")
dofile("addon/QuestRelay_Guide/DungeonData.lua")
dofile("addon/QuestRelay_Guide/DungeonEncounters.lua")

local first = {id="s150", kind="dungeon", title="Run Zul'Farrak", rewards={{id=2768}, {id=2770}, {id=2846}, {id=2936}}}
local later = {id="s911", kind="dungeon", title=first.title, dungeonId=1176, rewards={{id=2865}}}
local guide = {id="test", steps={first, later}}
local state = {current=first.id, done={}}
function QuestRelay:GetGuide() return guide end
function QuestRelay:State() return state end

local map, instanceType = 209, "party"
GetInstanceInfo = function() return "Localized instance name", instanceType, 1, "", 5, 0, false, map end
local function match(id) return QuestRelay:CurrentDungeonEncounterStep(id) end

assert(match(600) == first, "the actual legacy run title has no dungeonId")
assert(match(594) == nil, "Gahz'rilla is an optional encounter")
map = 70
assert(match(600) == nil and match(554) == nil, "the boss, instance and route must all agree")
map = 209
instanceType = "none"
assert(match(600) == nil, "a dungeon ID outside a party instance cannot count")
instanceType = "party"
state.browsing = true
assert(match(600) == nil, "browsing cannot earn run credit")
state.browsing = false
state.done[first.id] = true
assert(match(600) == nil and state.current == first.id, "a duplicate cannot select another run")
state.current = later.id
assert(match(600) == later, "a later visit may credit only its own active card")
later.dungeonId = 1337
assert(match(600) == nil, "a legacy title cannot override an explicit dungeon ID")

local step = {id="current", kind="dungeon"}
guide.steps = {step}
state.current = step.id
local function run(area, world, encounter)
  map = world
  step.title = "Run " .. QuestRelay.InstanceDungeonNames[area]
  step.dungeonId = area
  return match(encounter)
end
for _, fixture in ipairs({
  {722,129,2785}, {1337,70,554}, {491,47,2778}, {721,90,2772}, {721,90,382}, {719,48,2910},
  {209,33,2755}, {1581,36,2747}, {717,34,2760}, {718,43,592}, {2437,389,2735}, {2100,349,429},
  {1477,109,493}, {1477,109,3584}, {1584,230,2790}, {2057,289,2801},
  {16544,2959,3303}, {16611,2999,3354}, {16732,2998,3482}, {16919,3065,3496},
  {16550,2970,3479}, {16842,3039,3451}, {16620,2994,3409}, {16554,2974,3334}, {16667,3001,3502},
  {189302,189,2779}, {189303,189,447}, {189304,189,448}, {189305,189,450},
}) do
  assert(run(unpack(fixture)) == step, "final encounter " .. fixture[3] .. " on map " .. fixture[2])
end
assert(run(10027,429,346) == step and run(10022,429,368) == step, "East and North use their own bosses")
assert(run(10026,429,346) == step, "the lower East floor shares Alzzin the Wildshaper")
assert(run(10023,429,361) == step and run(10025,429,361) == step, "both West route areas share Prince Tortheldrin")
assert(run(10027,429,361) == nil, "a different wing's boss shares the instance map")
assert(run(189303,189,450) == nil and run(189304,189,447) == nil, "Scarlet wings have separate final bosses")
local floor = 304
C_Map = {GetBestMapForUnit = function() return floor end}
IsInInstance = function() return true end
UnitIsDeadOrGhost = function() return false end
assert(QuestRelay:CurrentDungeonWing() == 189304 and QuestRelay:InsidePlannedDungeon(step))
floor = 303
assert(QuestRelay:CurrentDungeonWing() == 189303 and not QuestRelay:InsidePlannedDungeon(step),
  "the active Armory card only recognizes the player inside its own wing")
run(10023,429,361)
floor = 238
assert(QuestRelay:InsidePlannedDungeon(step), "all West floors belong to the same run")
floor = 239
assert(not QuestRelay:InsidePlannedDungeon(step))
run(10025,429,361)
step.title = "Run Dire Maul"
assert(match(361) == step, "an older West route retains its physical wing ID")
assert(run(2557,429,346) == nil, "the generic Dire Maul area covers several wings")
step.dungeonId = nil
assert(match(346) == nil, "the identical legacy wing titles are ambiguous")
assert(run(796,189,450) == nil and run(1583,229,275) == nil and run(2017,329,484) == nil,
  "one wing cannot complete an unspecified multi-wing visit")
assert(run(1176,209,600) == step)
instanceType = "raid"
assert(match(600) == nil)
assert(run(16871,3052,3490) == step and run(16597,2981,3349) == step)
instanceType = "party"
step.title = "Travel to Zul'Farrak"
assert(match(600) == nil)
step.title, step.kind = first.title, "turnin"
assert(match(600) == nil)
step.kind = "dungeon"

issecretvalue = function(value) return value == 99999 end
assert(match(99999) == nil)
map = 99999
assert(match(600) == nil)
GetInstanceInfo = function() error("unavailable during loading") end
assert(match(600) == nil)
GetInstanceInfo = nil
assert(match(600) == nil)
print("Final encounters identify only the matching current dungeon run and wing")
