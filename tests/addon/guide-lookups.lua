-- luajit tests/addon/guide-lookups.lua
-- luajit -joff tests/addon/guide-lookups.lua --benchmark
QuestRelay = {}
time = os.time
function UnitName() return "Test" end
function GetRealmName() return "Realm" end
dofile("addon/QuestRelay_Guide/Core.lua")
local qr = QuestRelay
qr:InitDB()
local guide = { id = "long", name = "Route", character = { name = "Test", realm = "Realm" }, steps = {} }
for i = 1, 2000 do guide.steps[i] = { id = "s" .. i, title = "Step " .. i, kind = "travel" } end
QuestRelayActive, QuestRelayGuides = guide.name, { [guide.name] = guide }
local steps, state = guide.steps, qr:State()
local function position(completed)
  state.done, state.current, state.browsing = {}, nil, false
  for i = 1, completed do state.done[steps[i].id] = true end
  qr:CurrentStep()
end

-- Measure identical warmed queries, without UI drawing, frames or a live client.
if arg and arg[1] == "--benchmark" then
  local iterations = 100
  local function lookups()
    qr:CurrentStep(); qr:StepById("s1990"); qr:StepIndex("s1990")
    qr:FirstUndone(); qr:NextSteps(5); qr:Progress()
  end
  for _, completed in ipairs({ 0, 1989, 2000 }) do
    position(completed)
    local timings = {}
    for sample = 1, 5 do
      collectgarbage("collect")
      local start = os.clock()
      for i = 1, iterations do lookups() end
      timings[sample] = (os.clock() - start) * 1000 / iterations
    end
    table.sort(timings)
    local original, count = qr.GetGuide, 0
    function qr:GetGuide() count = count + 1; return original(self) end
    lookups()
    qr.GetGuide = original
    print(string.format("%d/2000 complete: %.4f ms, %d guide resolutions per six calls (median of 5 x %d)", completed, timings[3], count, iterations))
  end
  return
end

-- Verify on the real lookup path that revisiting each completed card never
-- re-resolves the guide or the character separately for every step.
local originalGetGuide, resolutions = qr.GetGuide, 0
function qr:GetGuide() resolutions = resolutions + 1; return originalGetGuide(self) end
for _, completed in ipairs({ 0, 1989, 2000 }) do
  position(completed)
  resolutions = 0
  local want = steps[completed + 1]
  assert(qr:CurrentStep() == want and qr:FirstUndone() == want)
  assert(qr:StepById("s1990") == steps[1990] and qr:StepIndex("s1990") == 1990)
  local upcoming = qr:NextSteps(5)
  assert(#upcoming == (want and 5 or 0) and upcoming[1] == steps[completed + 2])
  local done, total = qr:Progress()
  assert(done == completed and total == #steps)
  assert(resolutions < 25, "lookup cost grew with completed steps: " .. resolutions .. " guide resolutions")
end

-- The live progress table is shared with quest automation, manual navigation
-- and resets. A completed guide can become active again without replacing it.
state.done.s100, state.done.s103 = nil, nil
assert(qr:FirstUndone() == steps[100] and qr:CurrentStep() == steps[100])
assert(qr:Progress() == 1998 and qr:NextSteps(5)[1] == steps[103])
state.current, state.browsing = "s99", true
assert(qr:CurrentStep() == steps[99] and qr:NextSteps(5)[1] == steps[100])
state.done = { s3 = true, unknown = true, s4 = false }
state.browsing, state.current = false, "not-on-route"
assert(qr:Progress() == 1 and qr:CurrentStep() == steps[1])

-- Same-name, same-length list replacements include regenerated desktop guides
-- and legacy clipboard imports. Legacy numeric IDs retain their original type.
local replacement = { name = guide.name, steps = { { id = 3 }, { id = 2 }, { id = 2 } } }
QuestRelayDB.imported[guide.name] = replacement
QuestRelayDB.activeByCharacter[qr:GuidePlayerKey()] = guide.name
assert(qr:StepById(2) == replacement.steps[2] and qr:StepById("2") == nil)
assert(qr:State() ~= state and qr:FirstUndone() == replacement.steps[1])
replacement.steps = { { id = 2 }, { id = 1 }, { id = 3 } }
assert(qr:StepIndex(2) == 1 and qr:StepById(3) == replacement.steps[3])
replacement.steps[1], replacement.steps[3] = { id = 4 }, { id = 2 }
assert(qr:StepById(4) == replacement.steps[1] and qr:StepIndex(2) == 3 and qr:StepById(3) == nil)
QuestRelayDB.imported[guide.name] = nil
assert(qr:StepIndex("s1990") == 1990 and qr:State() == state)

-- A newly written desktop snapshot with the same route key retains the
-- progress object and applies the desktop's changed done flags on first use.
local written = { id = guide.id, name = guide.name, character = guide.character,
  steps = { { id = "s1990", done = true }, { id = "s2" } } }
QuestRelayGuides[guide.name] = written
assert(qr:State() == state and state.done.s1990 == true)
assert(qr:StepIndex("s1990") == 1 and qr:CurrentStep() == written.steps[2] and qr:Progress() == 1)
qr.RefreshAll = function() end
qr.Print = function() end
qr:Prev()
assert(qr:IsBrowsing() and qr:CurrentStep() == written.steps[1])
qr:Next()
assert(not qr:IsBrowsing() and qr:CurrentStep() == written.steps[2])
qr:MarkDone("s2", true)
assert(qr:CurrentStep() == nil and #qr:NextSteps(5) == 0 and qr:Progress() == 2)
qr:Unmark("s1990")
assert(qr:CurrentStep() == written.steps[1] and qr:Progress() == 1)
qr:ResetProgress()
assert(qr:CurrentStep() == written.steps[1] and qr:Progress() == 0 and qr:NextSteps(1)[1] == written.steps[2])
print("Guide lookups, mutable progress, browsing and replacements passed")
