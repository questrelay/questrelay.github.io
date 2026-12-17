QuestRelay = {}
local now, onTransition = 1000
function GetServerTime() return now end
function GetBuildInfo() return "1.60.1", "71309" end
function GetRealmName() return "Forever" end
function UnitGUID() return "Player-1-AC" end
C_AddOns = {GetAddOnMetadata=function() return "1.10.4" end}
function CreateFrame()
  return {RegisterEvent=function() end, SetScript=function(_, _, callback) onTransition=callback end}
end
dofile("addon/QuestRelay_Guide/Profile.lua")
local personal = {s="self", t=999, p=23, b="71309"}
MAUTTAB = {TRANSPORTSYNC={forever={[3]=personal, [4]={s="shared",t=1001,p=8,b="71309"}}}}
onTransition(nil,"PLAYER_ENTERING_WORLD")
assert(not QuestRelay:PassengerSnapshot())
now, personal.t = 1002, 1001.3
local snapshot = assert(QuestRelay:PassengerSnapshot())
assert(#snapshot.routes == 1 and snapshot.routes[1][1] == 3 and snapshot.realm == "Forever")
onTransition(nil,"SHARD_TRANSFER_IMMINENT")
now, personal.t = 1008, 1007
assert(not QuestRelay:PassengerSnapshot())
onTransition(nil,"SHARD_TRANSFER")
assert(not QuestRelay:PassengerSnapshot())
now, personal.t = 1011, 1010
assert(QuestRelay:PassengerSnapshot())
now = 1912
assert(not QuestRelay:PassengerSnapshot())

function QuestRelay:Professions() return {{id=393,name="Skinning",skill=125,max=150,bonus=10}} end
local function reached(target)
  local _, complete = QuestRelay:ProfessionProgressText({professionProgress=target})
  return complete
end
assert(reached({id=393,skill=125}) and not reached({id=393,skill=130}))
assert(reached({id=393,cap=150}) and not reached({id=393,cap=225}))
assert(not reached({id=182,skill=1}))
print("Passenger observations and live profession goals passed")

dofile("addon/QuestRelay_Guide/DungeonData.lua")
local queried = {}
IsPlayerSpell = function(id)
  queried[id] = true
  return id == 116 or id == 3275
end
local known = QuestRelay:KnownQuestSpells(8, {{id=129}})
local seen = {}
for _, id in ipairs(known) do seen[id]=true end
assert(seen[116] and seen[3275], "profile includes trained Frostbolt and Linen Bandage")
assert(not queried[78], "a mage's profile need not query warrior-only Heroic Strike")

-- A profession lesson, unlike a class review, requires learning a specific spell.
local function learned(title)
  return QuestRelay:LearnedRecipe({kind="train",title=title})
end
assert(learned("Learn Linen Bandage from Doctor"))
assert(not learned("Learn Heavy Linen Bandage from Doctor"))
assert(not learned("Learn an unknown formula from Doctor"))
local plans = "Get Plans: Imperial Plate Belt from Derotain Mudsipper"
assert(not learned(plans))
IsPlayerSpell = function(id) return id == 16647 end
assert(learned(plans), "exchanged plans must be read, not just in the player's bags")
