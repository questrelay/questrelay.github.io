time = os.time
SlashCmdList = {}
strmatch = string.match
dofile("addon/QuestRelay_Guide/Libs/LibStub/LibStub.lua")
dofile("addon/QuestRelay_Guide/Libs/LibDeflate/LibDeflate.lua")
dofile("addon/QuestRelay_Guide/Core.lua")
dofile("addon/QuestRelay_Guide/Commands.lua")
local player, realm = "Arin", "Test Realm"
function UnitName() return player end
function GetRealmName() return realm end
local lastMessage
function QuestRelay:Print(text) lastMessage = text end
function QuestRelay:RefreshAll() end
QuestRelay:InitDB()
QuestRelayGuides = {
  First = {name="First",id="old",character={name="Arin",realm="Test Realm"},steps={}},
  Other = {name="Other",id="alt",character={name="Borin",realm="Test Realm"},steps={}},
}
QuestRelayActive = "First"
QuestRelayDB.activeByCharacter["Arin-Test Realm"] = "First"
QuestRelayDB.activeByCharacter["Borin-Test Realm"] = "Other"
local raw = "QR1~Hillsbrad~20~30\ns1~travel~267~Hillsbrad~31~42~0~~Cross the bridge~"
assert(QuestRelay:ImportGuideString(raw))
assert(QuestRelay:GetGuide().name == "Hillsbrad", "import should immediately activate the guide for the current character")
local progress = QuestRelay:State()
progress.done.s1, progress.current, progress.browsing = true, "s1", true
QuestRelay:GetGuide().steps[1].detail = "An updated waypoint in this imported guide"
assert(QuestRelay:ImportGuideString(raw:gsub("\n","\r\n")))
assert(QuestRelay:State() == progress and progress.done.s1 and progress.browsing, "retrying the same import should preserve the player's position and marks")
QuestRelay:UseGuide("Other")
assert(QuestRelay:GetGuide().name == "Hillsbrad" and not lastMessage:find("Following", 1, true), "can't report following another character's guide")
assert(QuestRelayDB.activeByCharacter["Borin-Test Realm"] == "Other")
assert(QuestRelay:ImportGuideString(raw:gsub("Cross the bridge","Meet the courier")))
assert(not QuestRelay:State().done.s1, "a different itinerary may reuse the same step IDs")
player = "Borin"
assert(QuestRelay:GetGuide().name == "Other", "importing must preserve the other character's choice")
player = "Arin"
local original = QuestRelay:GetGuide()
local originalState = QuestRelay:State()
local text = QuestRelay:EncodeGuideText({name=original.name,startLevel=20,targetLevel=30,
  steps={{id="s1",kind="travel",title="Walk"},{id="s2",kind="talk",title="Speak"}}})
local header, first = text:match("^([^\n]+)\n([^\n]+)")
for _, incomplete in ipairs({header.."\n"..first, header.."\n"..first.."\nbroken", header.."\n"..first.."\n"..first}) do
  assert(not QuestRelay:ImportGuideString(incomplete), "truncated or duplicate rows must not replace a saved route")
  assert(QuestRelay:GetGuide() == original and QuestRelay:State() == originalState)
end
local function desktop(name, owner, id)
  return {name=name, character={name=owner, realm="Test Realm"}, libraryId=id, id=id.."/r1",
    steps={{id="s1", kind="travel", title="Cross "..id}}}
end
local arin, borin = desktop("Shared", "Arin", "a"), desktop("Shared", "Borin", "b")
local literal = desktop("Shared [Arin-Test Realm]", "Arin", "c")
QuestRelayGuides = { ["@@route:a"]=arin, ["@route:b"]=borin, [literal.name]=literal }
QuestRelayActive = "@route:b"
QuestRelayDB.activeByCharacter["Arin-Test Realm"] = "Shared" -- The old name-only preference.
QuestRelayDB.activeByCharacter["Borin-Test Realm"] = nil
assert(QuestRelay:GetGuide() == arin)
local ownProgress = QuestRelay:State()
ownProgress.done.s1 = true
player = "Borin"
assert(QuestRelay:GetGuide() == borin and not QuestRelay:State().done.s1)
QuestRelay:UseGuide("Shared")
assert(QuestRelay:GetGuide() == borin)
player = "Arin"
assert(QuestRelay:GetGuide() == arin and QuestRelay:State() == ownProgress)

local messages = {}
function QuestRelay:Print(text) messages[#messages+1] = text end
QuestRelay:PrintGuideList()
local stars = 0
for _, message in ipairs(messages) do if message:find("* ", 1, true) then stars = stars + 1 end end
assert(stars == 1)
QuestRelay:UseGuide(literal.name)
assert(QuestRelay:GetGuide() == literal, "a real display name wins over a generated command label")
local function labelFor(guide)
  for _, entry in ipairs(QuestRelay:GuideChoices()) do if entry.guide == guide then return entry.label end end
end
QuestRelay:UseGuide(labelFor(arin))
assert(QuestRelay:GetGuide() == arin and QuestRelay:State() == ownProgress)

local imported = "QR1~Shared~20~30\ns1~travel~267~Hillsbrad~31~42~0~~Visit the inn~"
QuestRelayGuideAliases = { Shared={"@@route:a", "@route:b"} }
arin.steps[1] = { id="s1", kind="travel", zone=267, x=31, y=42, title="Visit the inn", walkPath="267:0,0;100,100" }
assert(QuestRelay:ImportGuideString(imported))
local copy, copyProgress = QuestRelay:GetGuide(), QuestRelay:State()
assert(labelFor(copy) and copy ~= arin and copyProgress ~= ownProgress)
assert(copy.steps[1].walkPath == arin.steps[1].walkPath, "matching imports inherit geometry from the correct same-named desktop route")
QuestRelay:UseGuide(labelFor(arin))
assert(QuestRelay:GetGuide() == arin)
QuestRelay:UseGuide("Shared")
assert(QuestRelay:GetGuide() == arin and messages[#messages]:find("Several",1,true))
QuestRelay:UseGuide(labelFor(copy))
assert(QuestRelay:GetGuide() == copy and QuestRelay:State() == copyProgress)
QuestRelay:UseGuide(labelFor(arin))

-- The library ID survives a rename/regeneration or losing a same-name sibling.
local revised = desktop("Renamed", "Arin", "a")
revised.id = "a/r2"
QuestRelayGuides = {Renamed=revised, Shared=borin, [literal.name]=literal}
QuestRelayActive = "Shared"
assert(QuestRelay:GetGuide() == revised and not QuestRelay:State().done.s1)
player = "Borin"
assert(QuestRelay:GetGuide() == borin)

-- A personal clipboard import must retain each player's physical-item and kill
-- progress even when the other character later imports a different itinerary.
QuestRelayDB, QuestRelayGuides, QuestRelayActive = nil, {}, nil
QuestRelay:InitDB()
local herbs = "QR1~Gathering~10~20\ns1~collect~12~Elwynn Forest~40~50~0~~Collect Peacebloom~"
local wolves = herbs:gsub("Collect Peacebloom", "Collect Wolf Meat")
do
  local oldDB, oldGuides, oldActive = QuestRelayDB, QuestRelayGuides, QuestRelayActive
  local oldPlayer, oldRealm, oldGUID = player, realm, UnitGUID
  local warrior, alt = "Player-6801-00ABCDEF", "Player-6801-00112233"
  local guid = alt
  player, realm = "Newby", ""
  function UnitGUID(unit) if unit == "player" then return guid end end
  local snapshot = '{"replay":{"character":{"playerGuid":"'..alt..'"}},"character":{"name":"Newby","realm":"","taxiMenu":{"playerGuid":"'..alt..'"},"playerGuid":"'..warrior..'"}}'
  local disk={id="warrior/r1",libraryId="warrior",name="Warrior",character={name="Newby",realm=""},
    plannerSnapshot=snapshot,steps={{id="s1"},{id="s2"}}}
  local anonymous={name="Old route",steps={{id="old"}}}
  QuestRelayDB={imported={["Old route"]=anonymous,Warrior={name="Warrior",steps={{id="other"}}}},
    progress={["warrior/r1"]={current="s2",done={s1=true}}}}
  QuestRelayGuides, QuestRelayActive = {Warrior=disk}, "Warrior"
  QuestRelay:InitDB()
  assert(QuestRelay:GetGuide()==nil, "a same-name Forever alt must not follow the warrior or an unassigned old import")
  local firstMessage=#messages+1
  QuestRelay:PrintGuideList()
  for i=firstMessage,#messages do assert(not messages[i]:find("Newby",1,true), "/qr list must hide the other character's desktop guide") end
  QuestRelay:UseGuide("Warrior")
  assert(not QuestRelay:GetGuide(), "another character's named desktop guide cannot be selected")
  guid=warrior
  assert(QuestRelay:GetGuide()==disk and QuestRelay:CurrentStep().id=="s2" and QuestRelay:IsDone("s1"),
    "recover the original guide's owner and exact saved progress")
  local shortName = UnitName
  function RegionalUniqueNamesEnabled() return true end
  function UnitName() return player, "Tarrior" end
  firstMessage = #messages + 1
  QuestRelay:PrintGuideList()
  assert(table.concat(messages, "\n", firstMessage):find("Warrior [Newby Tarrior]",1,true),
    "display the full name on the matching older guide")
  UnitName, RegionalUniqueNamesEnabled = shortName, nil
  guid=nil
  assert(not QuestRelay:GetGuide(), "wait for a stable identity during login")
  guid=alt
  assert(QuestRelay:ImportGuideString(herbs))
  local altCopy=QuestRelay:GetGuide()
  QuestRelay:MarkDone("s1",true)
  guid=warrior
  assert(QuestRelay:GetGuide()==disk and QuestRelay:ImportGuideString(wolves) and not QuestRelay:IsDone("s1"))
  guid=alt
  assert(QuestRelay:GetGuide()==altCopy and QuestRelay:IsDone("s1"), "namesakes retain separate clipboard guides and cursors")
  guid=nil
  assert(not QuestRelay:ImportGuideString(wolves), "an import before character identification must not become account-wide")

  local template={name="Shared trip",id="same revision",steps={{id="a"},{id="b"}}}
  QuestRelayGuides, QuestRelayActive = {trip=template}, "trip"
  guid=alt
  QuestRelay:UseGuide("Shared trip")
  QuestRelay:MarkDone("a",true)
  guid=warrior
  QuestRelay:UseGuide("Shared trip")
  assert(QuestRelay:GetGuide()==template and not QuestRelay:IsDone("a"), "explicitly sharing an unassigned desktop guide keeps separate marks")
  guid=alt
  assert(QuestRelay:IsDone("a"))

  local lib=LibStub("LibDeflate")
  local function pack(text) return lib:EncodeForPrint(lib:CompressDeflate(text)) end
  local body=pack(herbs).."."..pack("[1,"..snapshot..",[],[]]")
  local oldImport={name="Gathering",steps={{id="s1"},{id="s2"}},plannerSnapshot=string.format("QRZ2:%08x:%s",lib:Adler32(body),body)}
  local oldMarks={done={s1=true},current="s2",grindKills={["Newby-"]={s1=3}}}
  QuestRelayDB={importsByCharacter={["Newby-"]={guides={Gathering=oldImport}, progress={Gathering=oldMarks}}},
    activeByCharacter={["Newby-"]={key="Gathering",imported=true}}}
  QuestRelayGuides, QuestRelayActive = {}, nil
  QuestRelay:InitDB()
  assert(not QuestRelay:GetGuide(), "logging in on the alt first must not claim an old name-keyed clipboard guide")
  guid=warrior
  assert(QuestRelay:GetGuide()==oldImport and QuestRelay:State()==oldMarks and QuestRelay:CurrentStep().id=="s2")
  guid=alt
  assert(not QuestRelay:GetGuide(), "only the identified owner inherits the old clipboard selection")
  local loose={name="Unassigned",steps={{id="s1"}}}
  QuestRelayDB.importsByCharacter["Newby-"].guides.Unassigned=loose
  assert(not QuestRelay:GetGuide())
  QuestRelay:UseGuide("Unassigned")
  assert(QuestRelay:GetGuide()==loose and QuestRelay:CharacterImports().guides.Unassigned==loose,
    "recover an older guide without identity by explicitly selecting it")
  QuestRelayDB, QuestRelayGuides, QuestRelayActive = oldDB, oldGuides, oldActive
  player, realm, UnitGUID = oldPlayer, oldRealm, oldGUID
end
player = "Arin"
assert(QuestRelay:ImportGuideString(herbs))
local herbGuide, herbState = QuestRelay:GetGuide(), QuestRelay:State()
QuestRelay:MarkDone("s1", true)
player = "Borin"
assert(QuestRelay:ImportGuideString(herbs))
assert(not QuestRelay:IsDone("s1"), "a new character cannot inherit the first character's collection")
assert(QuestRelay:ImportGuideString(wolves))
local wolfGuide = QuestRelay:GetGuide()
assert(wolfGuide.steps[1].title == "Collect Wolf Meat")
player = "Arin"
assert(QuestRelay:GetGuide() == herbGuide and QuestRelay:State() == herbState and QuestRelay:IsDone("s1"),
  "another character replacing their own same-named import must preserve the first guide and progress")
QuestRelay:UseGuide("Gathering")
assert(QuestRelay:GetGuide() == herbGuide)
player = "Borin"
assert(QuestRelay:GetGuide() == wolfGuide)

-- Prior versions saved one shared progress object. All characters who
-- selected the legacy import keep their last known marks and grind counters.
local saved = { done = { s1 = true }, current = "s1", browsing = true, kills = { s1 = 7 } }
QuestRelayDB = { imported = { Gathering = herbGuide }, progress = { Gathering = saved }, activeByCharacter = {
  ["Arin-Test Realm"] = "Gathering", ["Borin-Test Realm"] = { key = "Gathering", imported = true },
} }
QuestRelay:InitDB()
player = "Arin"
assert(QuestRelay:GetGuide() == herbGuide and QuestRelay:State().current == "s1")
QuestRelay:State().kills.s1, QuestRelay:State().done.s1 = 8, nil
player = "Borin"
assert(QuestRelay:GetGuide() == herbGuide and QuestRelay:State().browsing)
assert(QuestRelay:IsDone("s1") and QuestRelay:State().kills.s1 == 7)
assert(QuestRelay:ImportGuideString(wolves))
player = "Arin"
QuestRelay:InitDB()
assert(QuestRelay:GetGuide() == herbGuide and not QuestRelay:IsDone("s1") and QuestRelay:State().kills.s1 == 8)
player = "Newcomer"
assert(QuestRelay:ImportGuideString(herbs) and not QuestRelay:IsDone("s1"))

-- A legacy title-only preference can also point to a named guide on another
-- realm. Its owner retains the original position even if this player imports
-- the exact same clipboard content.
player, realm = "Arin", "Second Realm"
herbGuide.character, herbGuide.progressAssigned = { name = "Arin", realm = "Test Realm" }, nil
QuestRelayDB = { imported = { Gathering = herbGuide }, progress = { Gathering = saved },
  activeByCharacter = { ["Arin-Second Realm"] = "Gathering" } }
QuestRelay:InitDB()
assert(not QuestRelay:GetGuide())
assert(QuestRelay:ImportGuideString(herbs))
assert(QuestRelay:GetGuide() and QuestRelay:GetGuide() ~= herbGuide and not QuestRelay:IsDone("s1"),
  "an identical clipboard must still activate the importing character's own copy")
realm = "Test Realm"
assert(QuestRelay:GetGuide() == herbGuide and QuestRelay:IsDone("s1"), "preserve the named owner's legacy progress")
local legacyWool = QuestRelay:EncodeGuideText({
  name="Saved Wool route", startLevel=59, targetLevel=60,
  steps={{ id="wool", kind="turnin", quest=7791, title="Turn in: A Donation of Wool", xp=650, detail="Reward: 650 XP" }},
})
assert(QuestRelay:ImportGuideString(legacyWool))
local wool = QuestRelay:CurrentStep()
assert(wool.xp == 650 and wool.kind == "turnin" and wool.quest == 7791, "retain the original QR1 award for historical browsing")
UnitLevel = function() return 60 end
assert(QuestRelay:StepXpAllowance(wool) == 0 and QuestRelay:DisplayStepDetail(wool, 0) == "",
  "a pasted legacy guide must not promise XP on the player's pending max-level hand-in")
print("Guide import, duplicate names, character selection and progress passed")

local priced = {name="Payment export",startLevel=45,targetLevel=46,steps={
  {id="fee",kind="turnin",title="Turn in: Libram of Rumination",routePaymentCopper=300000},
  {id="free",kind="fly",title="Free flight",routePaymentCopper=0},
  {id="unknown",kind="fly",title="Manually chosen flight"},
}}
local priceText = QuestRelay:EncodeGuideText(priced)
assert(QuestRelay:ImportGuideString(priceText))
local imported = QuestRelay:GetGuide()
assert(imported.steps[1].routePaymentCopper == 300000 and imported.steps[2].routePaymentCopper == 0
  and imported.steps[3].routePaymentCopper == nil, "QR1 keeps exact prices, free travel and unknown fares distinct")
assert(QuestRelay:EncodeGuideText(imported) == priceText)

local stateBeforePriceUpdate = QuestRelay:State()
stateBeforePriceUpdate.done.fee = true
local withoutPrices = QuestRelay:EncodeGuideText({name=priced.name,startLevel=45,targetLevel=46,steps={
  {id="fee",kind="turnin",title="Turn in: Libram of Rumination"},
  {id="free",kind="fly",title="Free flight"},{id="unknown",kind="fly",title="Manually chosen flight"},
}})
assert(QuestRelay:ImportGuideString(withoutPrices))
assert(QuestRelay:State().done.fee and QuestRelay:GetGuide().steps[2].routePaymentCopper == 0,
  "importing an older copy of the same itinerary keeps prices and progress")
-- A saved clipboard guide from the previous release learns new prices without losing marks.
local old = QuestRelay:GetGuide()
old.steps[1].routePaymentCopper, old.steps[2].routePaymentCopper = nil, nil
old.importSignature = nil
assert(QuestRelay:ImportGuideString(priceText))
assert(QuestRelay:State().done.fee and QuestRelay:GetGuide().steps[1].routePaymentCopper == 300000,
  "refreshing prices on the same itinerary preserves its progress")

local restricted = QuestRelay:EncodeGuideText({name="Escort",steps={{id="walk",kind="travel",title="Walk with the courier",walkOnly=true}}})
assert(QuestRelay:ImportGuideString(restricted) and QuestRelay:GetGuide().steps[1].walkOnly,
  "a required walk must survive a clipboard round trip")
local restrictedGuide = QuestRelay:GetGuide()
QuestRelay:State().done.walk = true
restrictedGuide.steps[1].walkOnly, restrictedGuide.importSignature = nil, nil
assert(QuestRelay:ImportGuideString(restricted) and QuestRelay:State().done.walk and restrictedGuide.steps[1].walkOnly,
  "an updated walking restriction must preserve progress for the same itinerary")

-- The planner snapshot is opaque to WoW. Copy it back together with the
-- exporting character's actual marks, even when a later step is already done.
dofile("addon/QuestRelay_Guide/Profile.lua")
function UnitRace() return "Tauren", "Tauren", 6 end
function UnitClass() return "Warrior", "WARRIOR", 1 end
function UnitLevel() return 49 end
function UnitXP() return 3271 end
player, realm = "Arin", 'Test~"Realm'
local snap = [[{"name":"Travel\u007etest","preferences":{"targetLevel":60,"allowGroupQuests":true}}]]
local rows = "\nw1~travel~45~Arathi~11~20~0~~Depart~\nw2~talk~45~Arathi~22~30~0~~Speak~\nw3~travel~267~Hillsbrad~30~42~0~~Arrive~"
local basic = "QR1~Journey~49~60~3"
local share = basic .. "~" .. snap .. [[~{"completed":["w2"],"currentStepId":"w3"}]] .. rows
assert(QuestRelay:ImportGuideString(share))
local journey, marks = QuestRelay:GetGuide(), QuestRelay:State()
assert(journey.plannerSnapshot == snap, "WoW lost the planner's route and settings on clipboard import")
assert(not marks.done.w2 and QuestRelay:CurrentStep().id == "w1", "a shared export must not pre-complete someone else's steps")
marks.done.w1, marks.done.w3, marks.done.removed = true, true, true
marks.current = "w2"
local function unpackGuide()
  local copyText = QuestRelay:EncodeGuide()
  assert(copyText:match("^QRZ1:"))
  local lib = LibStub("LibDeflate")
  return lib:DecompressDeflate(lib:DecodeForPrint((copyText:sub(6):gsub("%s+", ""))))
end
local exported = unpackGuide()
local header = exported:match("^([^\n]+)")
assert(header:sub(1,#basic+#snap+2) == basic.."~"..snap.."~")
assert(not header:find('"capturedAt"',1,true), "missing client clock leaves the capture time unknown")
date = function(format)
  assert(format=="!%Y-%m-%dT%H:%M:%SZ")
  return "2026-12-05T01:20:00Z"
end
assert(unpackGuide():find('"capturedAt":"2026-12-05T01:20:00Z"',1,true), "export time protects the player's newer progress on a later sync")
assert(header:find('"completed":["w1","w3"]',1,true) and header:find([["currentStepId":"w2"]],1,true))
assert(header:find([["name":"Arin"]],1,true) and header:find([["realm":"Test\u007e\"Realm"]],1,true)
  and header:find('"race":6',1,true) and header:find('"class":1',1,true)
  and header:find('"level":49',1,true) and header:find('"xp":3271',1,true))
assert(not header:find("removed",1,true))
-- Even after a waypoint repair, the original clipboard can be re-imported
-- with different progress or without its planner snapshot without losing marks.
journey.steps[2].detail = "Corrected by the addon"
assert(QuestRelay:ImportGuideString(basic..rows) and QuestRelay:GetGuide()==journey and QuestRelay:State()==marks)
assert(journey.plannerSnapshot==snap and marks.done.w1 and marks.done.w3 and marks.current=="w2")
local changed = share:gsub("true", "false")
assert(QuestRelay:ImportGuideString(changed) and QuestRelay:GetGuide()==journey)
assert(journey.plannerSnapshot==snap:gsub("true","false") and marks.current=="w2")
player = "Borin"
assert(QuestRelay:ImportGuideString(exported))
assert(QuestRelay:GetGuide().plannerSnapshot==snap and QuestRelay:CurrentStep().id=="w1" and not QuestRelay:IsDone("w1"))
local legacy = basic:gsub("Journey","Older route")..rows
assert(QuestRelay:ImportGuideString(legacy))
assert(unpackGuide():match('^QR1~Older route~49~60~3~~{"completed":%[%]'), "legacy routes still export rows and live progress")
local olderDisk = QuestRelay:GetGuide()
olderDisk.minutes, olderDisk.quests = 134.5, 30
assert(unpackGuide():find('"summary":{"estimatedMinutes":134.5,"questCount":30}',1,true),
  "legacy desktop guides still know their total time and quest count")
print("Addon exports preserve the original planner snapshot and current player's progress")

local edited = { name="Edited itinerary", startLevel=42, targetLevel=50, steps={
  { id="e1", kind="dungeon", zone=3, title="Run Uldaman", dungeonId=1337 },
  { id="e2", kind="collect", zone=215, title="Buy supplies", personalNote="兩件 ~ 50%\r\n",
    shoppingItem={id=34,bagTarget=6}, vendorPurchase={npcId=12,itemId=34,bagTarget=6} },
  { id="e3", kind="talk", zone=215, title="Train", trainerLesson={trainerId=3690,spellId=33388} }
} }
local function editedText()
  return (QuestRelay:EncodeGuideText(edited):gsub("\n", "~~~3,1\n", 1))
end
assert(QuestRelay:ImportGuideString(editedText()))
local restored = QuestRelay:GetGuide()
assert(restored.steps[2].personalNote == edited.steps[2].personalNote and restored.steps[2].vendorPurchase.npcId == 12)
assert(restored.steps[1].dungeonId == 1337 and restored.steps[3].trainerLesson.spellId == 33388)
assert(QuestRelay:IsDone("e1") and QuestRelay:CurrentStep().id == "e3")
local savedState = QuestRelay:State()
savedState.current, savedState.done.e2 = "e3", true
edited.steps[2].personalNote = nil
restored.steps[1].detail = "Later map correction"
assert(QuestRelay:ImportGuideString(editedText()))
assert(QuestRelay:GetGuide() == restored and not restored.steps[2].personalNote and QuestRelay:State() == savedState)
local reexport = QuestRelay:EncodeGuide()
player = "Edited copy recipient"
assert(QuestRelay:ImportGuideString(reexport))
assert(QuestRelay:IsDone("e1") and QuestRelay:IsDone("e2") and QuestRelay:CurrentStep().id == "e3")
local completedCursor = QuestRelay:EncodeGuideText(edited):gsub("Edited itinerary", "Completed cursor")
completedCursor = completedCursor:gsub("\n", "~~~1,1\n", 1)
assert(QuestRelay:ImportGuideString(completedCursor))
QuestRelay:ResumeProgress()
assert(QuestRelay:CurrentStep().id == "e1" and QuestRelay:IsBrowsing(), "world entry must keep an explicitly selected completed card")
QuestRelay:SetCurrent("e2",true)
QuestRelay:ResumeProgress()
assert(not QuestRelay:IsBrowsing() and QuestRelay:CurrentStep().id == "e2")

local earlier = {name="Vendor visit",startLevel=1,targetLevel=2,steps={{id="v1",kind="collect",zone=215,title="Buy supplies"}}}
assert(QuestRelay:ImportGuideString(QuestRelay:EncodeGuideText(earlier)))
local merchantProgress = QuestRelay:State()
merchantProgress.done.v1 = true
earlier.steps[1].shoppingItem = {id=34,bagTarget=6}
earlier.steps[1].vendorPurchase = {npcId=12,itemId=34,bagTarget=6}
assert(QuestRelay:ImportGuideString(QuestRelay:EncodeGuideText(earlier)))
assert(QuestRelay:State() == merchantProgress and QuestRelay:IsDone("v1") and QuestRelay:GetGuide().steps[1].shoppingItem.id == 34)
print("Edited copies retain notes, service targets, cursor and completion through export and reimport")

do
  local lib = LibStub("LibDeflate")
  local function pack(s) return lib:EncodeForPrint(lib:CompressDeflate(s)) end
  local function envelope(body) return string.format("QRZ2:%08x:%s",lib:Adler32(body),body) end
  local packedRows = pack(basic .. rows)
  local residual = pack('{"preferences":{"targetLevel":60}}')
  local compact = envelope(packedRows .. "." .. residual)
  -- Clipboard wrapping can split the checksum, either stream or its separator.
  local wrapped = compact:sub(1,5) .. compact:sub(6):gsub("(......)", "%1 \r\n")
  local inflate, inflations = lib.DecompressDeflate, 0
  lib.DecompressDeflate = function(self,data)
    inflations = inflations + 1
    return inflate(self,data)
  end
  assert(QuestRelay:ImportGuideString(wrapped), "accept a compact two-stream guide")
  lib.DecompressDeflate = inflate
  assert(inflations == 1, "the addon only inflates the playable rows")
  local guide, state = QuestRelay:GetGuide(), QuestRelay:State()
  assert(guide.plannerSnapshot == compact and #guide.steps == 3 and guide.steps[2].title == "Speak")
  state.done.w1, state.current = true, "w2"
  assert(QuestRelay:ImportGuideString(compact) and QuestRelay:GetGuide() == guide and QuestRelay:State() == state)
  assert(state.done.w1 and state.current == "w2")
  assert(unpackGuide():find(compact,1,true), "preserve the original route for a website re-export")

  local checksum = compact:sub(1,14)
  local function changeFirst(s) return (s:sub(1,1) == "a" and "b" or "a") .. s:sub(2) end
  for _, invalid in ipairs({
    checksum .. changeFirst(packedRows) .. "." .. residual,
    checksum .. packedRows .. "." .. changeFirst(residual),
    envelope(packedRows .. "."), envelope("." .. residual),
    envelope(packedRows .. "." .. residual .. ".a"), envelope(packedRows .. ".a+"),
    envelope(pack(share) .. "." .. residual),
    envelope(pack("WAY1" .. basic:sub(4) .. rows) .. "." .. residual),
    envelope(pack(basic .. rows:match("^(\n[^\n]+)")) .. "." .. residual),
  }) do
    assert(not QuestRelay:ImportGuideString(invalid), "reject a damaged or malformed compact guide")
    assert(QuestRelay:GetGuide() == guide and QuestRelay:State() == state and guide.plannerSnapshot == compact)
  end
  local revised = envelope(packedRows .. "." .. pack('{"preferences":{"targetLevel":59}}'))
  assert(QuestRelay:ImportGuideString(revised) and guide.plannerSnapshot == revised and QuestRelay:State() == state)
  assert(state.done.w1 and state.current == "w2", "updated planner data must keep local progress")
end
print("Compact clipboard imports verify both streams, keep the planner copy and preserve progress")
UnitGUID = function(unit) if unit == "player" then return "Player-1-ABCDEF" end end
assert(unpackGuide():find('"playerGuid":"Player-1-ABCDEF"',1,true), "export the actual player's ID even for a guide from another character")

do
  dofile("addon/QuestRelay_Guide/Walking.lua")
  local lib = LibStub("LibDeflate")
  local function packet(text)
    local body = lib:EncodeForPrint(lib:CompressDeflate(text))
    return ("QRZ3:%08x:%s"):format(lib:Adler32(body), body)
  end
  local header = "QR1~Path dictionary~1~60~3"
  local row = "s41~travel~14~Durotar~30~40~0~~Cross the bridge~Walk"..string.rep("~",15).."1~1"
  local compact = header.."\n"..row.."\n~1\nedited~1\n1414:002414"
  local copy = packet(compact)
  assert(QuestRelay:ImportGuideString(copy), "accept compact paths, action references and implicit IDs")
  local g, state = QuestRelay:GetGuide(), QuestRelay:State()
  local path = "1414:0,0;1,2;0,4"
  assert(#g.steps==3 and g.steps[2].id=="s42" and g.steps[3].id=="edited")
  assert(g.steps[3].walkPath==path and g.steps[2].arrivalPath==path and g.steps[2].title=="Cross the bridge")
  state.done.s41, state.current = true, "s42"
  local line = row:sub(1,-4)..path.."~"..path
  local plain = table.concat({header, line, line:gsub("^s41","s42"), (line:gsub("^s41","edited"))}, "\n")
  assert(QuestRelay:ImportGuideString(plain) and QuestRelay:State()==state and state.done.s41)
  assert(QuestRelay:ImportGuideString(copy) and QuestRelay:State()==state and state.current=="s42")
  local named = "QR1~Path dictionary~1~60~1\ns1~turnin~14~Durotar~30~40~9~Quest 50%~Finish \002~Meet \003 in \001~0~0~0~42~NPC 7%~0~9:1:\002"
  assert(QuestRelay:ImportGuideString(packet(named)))
  local first = QuestRelay:GetGuide().steps[1]
  assert(first.title == "Finish Quest 50%" and first.detail == "Meet NPC 7% in Durotar" and first.objectives[1].name == "Quest 50%")
  assert(not QuestRelay:ImportGuideString(packet(named:gsub("Finish", "\002"))))
  assert(QuestRelay:ImportGuideString(copy))
  g, state = QuestRelay:GetGuide(), QuestRelay:State()
  state.done.s41, state.current = true, "s42"
  for _,bad in ipairs({
    copy:sub(1,-2), packet(compact:gsub("~1\nedited", "~2\nedited")),
    packet(compact:gsub("~1~1\n", "~1~2\n")), packet(compact.."o"),
    packet(compact:gsub("002414","102414")), packet(compact:gsub("1414:","9999:")),
    packet(compact:gsub("s41~","~")), packet(compact:gsub("002414","00241")),
  }) do
    assert(not QuestRelay:ImportGuideString(bad), "reject damaged paths, checksums and forward references")
    assert(QuestRelay:GetGuide()==g and QuestRelay:State()==state and state.done.s41)
  end
  print("Compact trails and repeated actions preserve the original guide and marks")
end

do
  dofile("tests/addon/frames.lua")
  local lib = LibStub("LibDeflate")
  local rows = {"QR1~Long route~1~60~2127"}
  for i=1,2127 do
    rows[#rows+1] = ("s%d~travel~1~Zone~1~2~0~~Visit stop %d~Walk to location %d"):format(i,i*2039,i*6781)
  end
  local packed = lib:CompressDeflate(table.concat(rows,"\n"), {level=1})
  local text = "QRZ1:" .. lib:EncodeForPrint(packed)
  assert(#text > 32000)
  local nativeCalls = 0
  Enum = {CompressionMethod={Deflate=0}}
  C_EncodingUtil = {DecompressString=function(data,kind)
    assert(kind == 0 and data == packed)
    nativeCalls = nativeCalls + 1
    if nativeCalls == 1 then error("native decoding unavailable") end
    return lib:DecompressDeflate(data)
  end}
  local before = QuestRelay:GetGuide()
  QuestRelay:ShowImport()
  local dialog = QuestRelay.ImportFrame
  local function click(name)
    for _, child in ipairs(dialog.children) do
      if child.kind=="Button" and child:GetText()==name then return child:RunScript("OnClick") end
    end
    error("Missing "..name)
  end
  local function begin()
    dialog.edit:SetText(text)
    dialog.edit:RunScript("OnTextChanged",true)
    click("Import")
    assert(dialog:IsVisible() and QuestRelay:GetGuide()==before, "defer large imports until the next frame")
    dialog:RunScript("OnUpdate",0)
    assert(dialog:IsVisible() and QuestRelay:GetGuide()==before, "never install a partial route")
  end
  begin()
  click("Clear")
  for i=1,100 do dialog:RunScript("OnUpdate",0) end
  assert(QuestRelay:GetGuide()==before, "clearing a pending import cancels it")
  begin()
  for i=1,200 do dialog:RunScript("OnUpdate",0) end
  assert(nativeCalls==2 and not dialog:IsVisible() and #QuestRelay:Steps()==2127)
  assert(QuestRelay:Steps()[2127].id=="s2127")
  print("Large guide pastes yield between batches, cancel safely and use native decompression")
end
