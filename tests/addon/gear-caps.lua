-- Compare two outfits using the character sheet the game exposes before the swap.
local folder = "addon/QuestRelay_Guide/"
local interface, class = 16001, "WARRIOR"
local gear, stats, types, levels = {}, {}, {}, {}
local hit, exp = "ITEM_MOD_HIT_RATING_SHORT", "ITEM_MOD_EXPERTISE_RATING_SHORT"
local ap, dps = "ITEM_MOD_ATTACK_POWER_SHORT", "ITEM_MOD_DAMAGE_PER_SECOND_SHORT"
local settings = {gearHitCap=true, warriorSpec="fury"}
QuestRelay, QuestRelayDB = {}, {settings=settings}
function GetBuildInfo() return "", "", "", interface end
function UnitClass() return class, class end
function GetInventoryItemLink(_,slot) return gear[slot] end
function GetItemInfo(link) return link, link, 3, levels[link], nil, nil, nil, nil, types[link] end
function GetItemStats(link) return stats[link] end
local function item(id, location, values, level)
  local link = "item:" .. id
  stats[link], types[link], levels[link] = values or {}, "INVTYPE_"..location, level or 60
  return link
end
local function near(a,b) assert(a and math.abs(a-b)<0.0001, tostring(a).." vs "..b) end
local hook
GameTooltip = {HookScript=function(_,_,fn) hook=fn end}
CR_HIT_MELEE, CR_HIT_RANGED, CR_HIT_SPELL, CR_EXPERTISE = 6, 7, 8, 24
local rating, mod, spellMod, cost, reads = {[6]=78,[7]=0,[8]=0,[24]=0}, 0, 0, 10, 0
function GetCombatRating(k) return rating[k] end
function GetCombatRatingBonus(k) reads=reads+1 return rating[k]/cost end
function GetHitModifier() return mod end
function GetSpellHitModifier() return spellMod end
dofile(folder .. "GearData.lua")
dofile(folder .. "Gear.lua")
settings.specByClass = {WARRIOR="removed"}
assert(QuestRelay:ActiveSpec()=="fury", "an obsolete selection falls back to a valid spec")
QuestRelay:SetActiveSpec("fury")
QuestRelay:SetActiveSpec("unknown")
assert(settings.specByClass.WARRIOR=="fury")
local function swap(link, slot, spec) return QuestRelay:ItemUpgrade(link,spec or "fury",slot) end
local function hitPreviews(link)
  local lines = {}
  hook({GetItem=function() return link,link end, AddDoubleLine=function() end,
    AddLine=function(_,line) if line:find("hit cap") then lines[#lines+1]=line end end})
  return table.concat(lines," ")
end
-- Lionheart Helm against Horns of Varrox. Check raw WoWSims Pre-BiS
-- equivalence points, the displayed percentages and the boss cap separately.
local helm = item(12640,"HEAD",{},61)
local horns = item(280076,"HEAD",{},62)
gear[1], rating[6] = horns, 60
local expected = {
  arms = {205.16, 48, 5.03}, fury = {136.68, 48, 1.69}, protection = {63.83, 43.53, 0.04},
}
for spec, values in pairs(expected) do
  near(QuestRelay:ItemScore(helm,spec),values[1])
  near(QuestRelay:ItemScore(horns,spec),values[2])
  for _,total in ipairs({60,70,80}) do
    rating[6] = total
    local gain, share = swap(helm,1,spec)
    local expectedGain = values[1]-values[2]-(total-60)*values[3]
    -- Fury and Protection presets measured Hit past the boss cap.
    -- The first 20, 10 or 0 rating on the helm can still prevent misses.
    if spec=="fury" then expectedGain=expectedGain+(80-total)*(4.14-1.69) end
    if spec=="protection" then expectedGain=expectedGain+(80-total)*(1.06-0.04) end
    near(gain,expectedGain)
    near(share,gain/values[2])
    assert(gain>0)
  end
end
rating[6] = 60
local result
hook({GetItem=function() return helm,helm end, IsEquippedItem=function() return false end,
  AddLine=function() end, AddDoubleLine=function(_,_,line) result=line:gsub("|c%x%x%x%x%x%x%x%x",""):gsub("|r","") end})
assert(result=="Arms +327%  Fury +287%  Protection +93%", result)
local shown = {}
for _,row in ipairs(QuestRelay:GearWeightRows("protection")) do shown[row[1]]=row[2] end
assert(shown["Hit below 8%"]=="1.06", "show the effective Protection hit weight")
gear[1], rating[6] = nil, 78
local old = item(990001,"FINGER",{[hit]=8})
local ring = item(990002,"FINGER",{[hit]=18})
local plain = item(990003,"FINGER")
local power = item(990004,"FINGER",{[ap]=10})
gear[11], gear[12] = old, plain
-- 78 total hit includes the 8 on the current ring. Only 2 more points help against a boss.
local gain, share = swap(ring,11)
near(gain,2*4.14)
near(share,2/8)
near(swap(plain,11),-8*4.14)
near(swap(ring,12),2*4.14)
assert(QuestRelay:ItemDeltas(ring,11)=="+10 Hit", "show the actual stat change")
function GetQuestItemLink(_,n) return n==1 and ring or power end
reads = 0
assert(QuestRelay:BestUpgrade(2,"fury")==2,"prefer useful attack power to excess hit")
assert(reads==1, "read melee hit once per reward list")
assert(QuestRelay:HitCapWarning():find("7.8%%") and QuestRelay:HitCapWarning():find("8.0%%"))
mod = 1
near(swap(ring,11),0)
near(swap(plain,11),0)
assert(not QuestRelay:HitCapWarning())
local lines, previews = {}, {}
reads = 0
hook({GetItem=function() return ring,ring end, IsEquippedItem=function() return false end,
  AddLine=function(_,line) if line:find("hit cap") then previews[#previews+1]=line end end,
  AddDoubleLine=function(_,_,line) lines[#lines+1]=line end})
assert(lines[1]:find("Fury.-0 pts") and lines[2]:find("Fury.-0 pts"),
  "the equipped and replacement hit are both capped, so there is no percentage baseline")
assert(#previews==2 and previews[1]:find("8.8% -> 9.8%",1,true) and previews[2]:find("8.8% -> 10.6%",1,true),
  "compare each ring independently, including the current hit modifier")
assert(reads==1, "both ring slots, all three specs and the warning share one reading")
mod, rating[6] = 0, 70
near(swap(ring,11),10*4.14)
assert(QuestRelay:BestUpgrade(2,"fury")==1, "a changed character sheet applies immediately")
rating[6], cost = 38, 5
near(swap(ring,12),2*4.14)
cost, rating[6] = 10, 50
-- Older test builds saved an enemy level. No old value can override the boss caps.
for level=0,3 do
  settings.gearEnemyLevel=level
  near(swap(ring,12),18*4.14)
  assert(QuestRelay:HitCapWarning():find("8.0%%"))
end
settings.gearEnemyLevel=0
class, rating[7] = "HUNTER", 78
near(swap(ring,12,"marksmanship"),2*1.32)
local trueaim = item(13255,"HAND",{},59)
-- A fixed +3% stays +3% even if the character sheet reports 5 rating per 1%.
rating[7], cost = 20, 5
near(swap(trueaim,10,"marksmanship"),15*1.32)
assert(hitPreviews(trueaim):find("Ranged 4.0% -> 7.0% (8% hit cap)",1,true))
cost = 10
class, rating[8], spellMod = "MAGE", 155, 1
local fire = QuestRelay.ForeverPresets["MAGE.fire"]
near(swap(ring,12,"fire"),5*fire.hit)
assert(hitPreviews(ring):find("Spells 16.5% -> 17.5% (17% hit cap)",1,true))
assert(QuestRelay:HitCapWarning():find("17.0%%"))
rating[8], spellMod = 169, 0
near(swap(ring,12,"fire"),fire.hit)
local eye = item(13968,"TRINKET",{},63)
-- Eye of the Beast gives 7% for 20s every 300s. Just 0.1% fits while active.
near(swap(eye,13,"fire"),14*fire.crit+fire.hit*20/300)
class = "PALADIN"
QuestRelay:SetActiveSpec("holy")
assert(not QuestRelay:HitCapWarning(), "healers with no hit weight should not chase spell hit")
class = "WARRIOR"
local expert = item(990005,"FINGER",{[exp]=20})
local weight = QuestRelay:WeightsFor("fury")[exp]
rating[24]=58
near(swap(expert,12),7*weight)
function GetExpertisePercent() return 6.5, 5.5 end
near(swap(expert,12),0)
local main = item(990006,"WEAPONMAINHAND",{[dps]=30})
local off = item(990007,"WEAPONOFFHAND",{[dps]=30})
gear[16],gear[17] = main,off
local newOff = item(990008,"WEAPONOFFHAND",{[dps]=30,[exp]=20})
near(swap(newOff,17),10*weight)
GetExpertisePercent = nil
rating[24] = 65
near(swap(expert,12),0)
near(swap(expert,12,"protection"),10*QuestRelay:WeightsFor("protection")[exp])
rating[24] = 140
near(swap(expert,12,"protection"),0)
rating[6] = 80
local partial = swap(ring,12)
near(partial,18*1.69)
near(swap(ring,12,"protection"),18*1.06/3)
rating[6] = 270
near(swap(ring,12),0)
near(swap(ring,12,"protection"),0)
gear[17] = item(990009,"SHIELD")
rating[6] = 80
near(swap(ring,12),0)
near(swap(ring,12,"protection"),0)
-- Removing both weapons frees rating. The new two-hander has no off-hand miss penalty.
gear[17] = off
stats[main][hit],stats[off][hit] = 10,15
local two = item(990010,"2HWEAPON",{[dps]=60,[hit]=45})
near(swap(two,16),60*12.59-30*(12.59+2.66))
gear[16],gear[17] = nil,nil
local gloves = item(15063,"HANDS",{},58)
gear[10] = gloves
local legs = item(15062,"LEGS")
local pants = item(990011,"LEGS")
rating[6] = 75
near(swap(legs,7),QuestRelay:ItemScore(legs,"fury")+5*4.14)
gear[7],rating[6] = legs,95
near(swap(pants,7),-QuestRelay:ItemScore(legs,"fury")-5*4.14)
assert(hitPreviews(pants):find("9.5% -> 7.5%",1,true),"include the lost Devilsaur set bonus in the preview")
rating[6],cost = 45,5
near(swap(pants,7),-QuestRelay:ItemScore(legs,"fury")-5*4.14)
assert(hitPreviews(pants):find("9.0% -> 7.0%",1,true))
rating[6],cost = 95,10
local before = reads
near(swap(power,12),10)
assert(reads==before,"no rating lookups for ordinary swaps")
-- Native Hit on any slot can put a shield user over the cap. Simulate a
-- 0.9% piece replacing 0.4% at 7.8%, then reverse the swap at 8.3%.
local savedGear = gear
for index, entry in ipairs({
  {"HEAD",1}, {"NECK",2}, {"SHOULDER",3}, {"CHEST",5}, {"ROBE",5}, {"WAIST",6},
  {"LEGS",7}, {"FEET",8}, {"WRIST",9}, {"HAND",10}, {"FINGER",11}, {"FINGER",12},
  {"TRINKET",13}, {"TRINKET",14}, {"CLOAK",15}, {"WEAPON",16}, {"WEAPONMAINHAND",16},
  {"2HWEAPON",16}, {"SHIELD",17}, {"HOLDABLE",17}, {"RANGED",18}, {"RANGEDRIGHT",18},
  {"THROWN",18}, {"RELIC",18},
}) do
  local kind, slot = unpack(entry)
  local a = item(991000+2*index,kind,{[hit]=4,[dps]=20})
  local b = item(991001+2*index,kind,{[hit]=9,[dps]=20})
  gear, rating[6] = {[slot]=a},78
  near(swap(b,slot,"protection"),2*1.06)
  gear[slot], rating[6] = b,83
  near(swap(a,slot,"protection"),-2*1.06)
end
gear, rating[6] = savedGear,95
interface = 11508
near(swap(ring,11),10*1.69)
interface = 16001
GetCombatRatingBonus,GetCombatRating=nil,nil
near(swap(ring,11),10*4.14)
assert(QuestRelay:HitCapWarning():find("2.8%%"), "estimate the ring and Devilsaur set bonus once")
-- The saved shield set had 31 Hit rating. When the API is unavailable,
-- the old raw preset showed Arms -57%, Fury -22%, Protection +19%.
local beads = item(22150,"NECK",{},63)
local jewel = item(11933,"NECK")
gear = {[2]=beads,[3]=item(13166,"SHOULDER",{},60),[14]=item(19120,"TRINKET",{},51),
  [17]=item(280063,"SHIELD"),[18]=item(12651,"RANGEDRIGHT",{},59)}
QuestRelay:SetActiveSpec("protection")
local function compareJewel()
  local text = {}
  hook({GetItem=function() return jewel,jewel end,
    AddDoubleLine=function(_,_,line) text[#text+1]=line:gsub("|c%x%x%x%x%x%x%x%x",""):gsub("|r","") end,
    AddLine=function(_,line) text[#text+1]=line end})
  return table.concat(text," ")
end
local secret={}
function issecretvalue(x) return x==secret end
function GetCombatRating() return secret end
function GetCombatRatingBonus() error("restricted") end
local value, ratio, estimate = swap(jewel,2,"protection")
near(value,17.84-25.13)
near(ratio,17.84/25.13-1)
assert(estimate)
local originalLink, scans = GetInventoryItemLink, 0
function GetInventoryItemLink(unit, slot)
  if slot == 3 then scans = scans + 1 end
  return originalLink(unit, slot)
end
local text = compareJewel()
assert(scans==1,"share one equipment estimate across all three Warrior specs")
assert(text:find("Arms ~-57%  Fury ~-51%  Protection ~-29%",1,true),text)
assert(text:find("3.1% -> 2.1%",1,true),text)
settings.gearHitCap = false
assert(compareJewel():find("Hit estimated from equipment",1,true))
function GetQuestItemLink() return jewel end
assert(not QuestRelay:BestUpgrade(1,"protection"), "no false upgrade for an automatic reward")
-- A new reading takes effect on the next hover, even if gear has not changed.
function GetCombatRating() return 90 end
scans = 0
text = compareJewel()
assert(scans==0,"a live rating skips the fallback scan")
assert(text:find("Protection +23%",1,true) and not text:find("estimated"),text)
function GetCombatRating() return nil end
gear[11] = item(991100,"FINGER",{[hit]=49})
mod=1
text = compareJewel()
assert(text:find("Protection ~+23%",1,true),text)
gear[11]="item:unknown"
local best,pending = QuestRelay:BestUpgrade(1,"protection")
assert(not best and pending,"a missing equipped item must not silently count as zero Hit")
assert(compareJewel():find("Hit unavailable",1,true))
gear[11] = nil
function GetInventoryItemID(_,slot) return slot==11 and 991100 or 0 end
assert(compareJewel():find("Hit unavailable",1,true), "occupied slot with an uncached link")
function GetInventoryItemID() return 0 end
assert(compareJewel():find("Protection ~-29%",1,true), "empty slots can return zero")
print("Gear caps: live ratings, slots, sets, dual wield, temporary effects and reward selection passed")
