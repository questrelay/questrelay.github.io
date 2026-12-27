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
    AddLine=function(_,line) lines[#lines+1]=line end})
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
function GetQuestItemInfo() return "Item", 1, 1, 2, true end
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
assert(hitPreviews(trueaim):find("Ranged ~4.0% -> ~7.0%",1,true))
function GetRangedHitModifier() return 0 end
assert(hitPreviews(trueaim):find("Ranged 4.0% -> 7.0% (8% hit cap)",1,true))
do
  local gloves = item(19686,"HAND",{},65)
  settings.gearAttributes, gear[10] = true, gloves
  local lines = hitPreviews(trueaim)
  assert(lines:find("Ranged 4.0% -> 3.0%",1,true) and lines:find("-1% Hit",1,true),lines)
  -- Test a real zero rating with only the fixed percentage from Trueaim.
  gear[10], gear[11], rating[7] = trueaim, nil, 0
  function GetCombatRatingBonusForCombatRatingValue(_,n) return n/5 end
  lines = hitPreviews(gloves)
  assert(lines:find("Ranged ~3.0% -> ~4.0% (8% hit cap)",1,true) and lines:find("+1% Hit",1,true),lines)
  function GetRangedHitModifier() return 3 end
  lines = hitPreviews(gloves)
  assert(lines:find("Ranged 3.0% -> 4.0%",1,true) and lines:find("+1% Hit",1,true),lines)
  gear[11] = old
  GetRangedHitModifier = nil
  GetCombatRatingBonusForCombatRatingValue, settings.gearAttributes, gear[10], rating[7] = nil, nil, nil, 20
end
cost = 10
-- A retained ranged-only bonus loses room when shared Hit on another
-- item approaches the cap. Both equip orders must give the same sum.
do
  local saved = gear
  class = "PALADIN"
  local blackstone = item(17713,"FINGER",{},54)
  for _,spec in ipairs({"retribution","protection"}) do
    local w = QuestRelay.ForeverPresets["PALADIN."..spec]
    gear, rating[6], rating[7], rating[8] = {}, 50, 50, 50
    local glovesFirst = swap(trueaim,10,spec)
    local ringFirst = swap(blackstone,11,spec)
    gear[10] = trueaim -- +3% ranged, no change to rating
    local withGloves = swap(blackstone,11,spec)
    near(withGloves,ringFirst-w.rangedHitPercent)
    QuestRelay:SetActiveSpec(spec)
    assert(hitPreviews(blackstone):find("Ranged ~8.0% -> ~9.0%",1,true), "show the clipped ranged bonus")
    rating[6], rating[7], rating[8], mod, spellMod = 30, 30, 30, 1, 1
    function GetRangedHitModifier() return 4 end
    local lines = hitPreviews(blackstone)
    assert(lines:find("Ranged 7.0% -> 8.0%",1,true), lines)
    GetRangedHitModifier, mod, spellMod = nil, 0, 0
    gear[11], rating[6], rating[7], rating[8] = blackstone, 60, 60, 60
    near(swap(plain,11,spec),-withGloves)
    gear[10], rating[7] = nil, 60
    near(glovesFirst+withGloves,ringFirst+swap(trueaim,10,spec))
  end
  gear, class = saved, "HUNTER"
end
-- A melee-only modifier must not leak into a Hunter's ranged attacks.
rating[7], mod = 55, 3
function GetRangedHitModifier() return 1.5 end
near(swap(ring,12,"marksmanship"),10*1.32)
GetRangedHitModifier = nil
near(swap(ring,12,"marksmanship"),18*1.32)
interface, rating[7], mod = 11508, 30, 1
assert(QuestRelay:HitCapWarning():find("4.0%%"), "preserve the older client's shared hit modifier")
interface = 16001
mod = 0
class, rating[8], spellMod = "MAGE", 155, 1
local fire = QuestRelay.ForeverPresets["MAGE.fire"]
near(swap(ring,12,"fire"),5*fire.hit)
assert(hitPreviews(ring):find("Spells 16.5% -> 17.5% (17% hit cap)",1,true))
assert(QuestRelay:HitCapWarning():find("17.0%%"))
rating[8], spellMod = 169, 0
local spellModifier = GetSpellHitModifier
GetSpellHitModifier = nil
assert(hitPreviews(ring):find("Spells ~16.9% -> ~18.7%",1,true))
GetSpellHitModifier = spellModifier
near(swap(ring,12,"fire"),fire.hit)
local eye = item(13968,"TRINKET",{},63)
-- Eye of the Beast gives 7% for 20s every 300s. Just 0.1% fits while active.
near(swap(eye,13,"fire"),14*fire.crit+fire.hit*20/300)
function GetInventoryItemID(_,slot) return slot==13 and 13968 or 0 end
local _,_,_,trinketPending = swap(ring,12,"fire")
assert(trinketPending, "wait for a retained spell hit trinket whose link is loading")
gear[13], GetInventoryItemID = eye, nil
near(swap(ring,12,"fire"),fire.hit*(1-20/300))
-- With the Eye in use, its temporary +7% appears in the live spell
-- modifier alongside a permanent +1%. Don't also count it as gear.
do
  local active = {spellId=1287840}
  C_UnitAuras = {GetPlayerAuraBySpellID=function(id)
    if id == 1287840 then return active end
  end}
  rating[8], spellMod = 159, 8
  near(swap(ring,12,"fire"),fire.hit*(1-20/300))
  assert(hitPreviews(ring):find("Spells 16.9% -> 18.7%",1,true))
  near(swap(item(991202,"TRINKET"),13,"fire"),-14*fire.crit-fire.hit*20/300)
  settings.gearEstimateEffects = false
  near(swap(ring,12,"fire"),fire.hit)
  settings.gearEstimateEffects = true
  class, rating[6] = "SHAMAN", 159
  near(swap(ring,12,"enhancement"),QuestRelay:WeightsFor("enhancement").__spellHit*(1-20/300))
  class, rating[6] = "MAGE", 50
  -- An unrelated +8% modifier must never be mistaken for the trinket.
  active = nil
  near(swap(ring,12,"fire"),0)
  active = {spellId=1287842}
  near(swap(ring,12,"fire"),0)
  active = {spellId=1287840}
  function issecretvalue(value) return value==active end
  near(swap(ring,12,"fire"),0)
  issecretvalue = nil
  function C_UnitAuras.GetPlayerAuraBySpellID() error("restricted") end
  near(swap(ring,12,"fire"),0)
  C_UnitAuras, rating[8], spellMod = nil, 169, 0
end
gear[13] = nil
class = "PALADIN"
QuestRelay:SetActiveSpec("holy")
assert(not QuestRelay:HitCapWarning(), "healers with no hit weight should not chase spell hit")
class = "WARRIOR"
local expert = item(990005,"FINGER",{[exp]=20})
local weight = QuestRelay:WeightsFor("fury")[exp]
do
  -- A zero rating doesn't reveal the character's rating conversion.
  local saved,melee,previous = gear,rating[6],mod
  gear,rating[6],mod,cost={},0,6,5
  function GetCombatRatingBonusForCombatRatingValue(_,amount) return amount/5 end
  near(swap(ring,11),10*4.14)
  function GetExpertise() return 3 end
  near(swap(expert,11),17.5*weight)
  local read, bonus = GetCombatRating,GetCombatRatingBonus
  GetCombatRating,GetCombatRatingBonus,GetExpertise=nil,nil,nil
  gear[2]=item(991322,"NECK",{[exp]=25,[hit]=5})
  near(swap(ring,11),5*4.14)
  near(swap(expert,11),7.5*weight)
  GetCombatRating,GetCombatRatingBonus=read,bonus
  function GetCombatRatingBonusForCombatRatingValue() error("restricted") end
  gear,cost={},10
  near(swap(ring,11),18*4.14)
  GetCombatRatingBonusForCombatRatingValue=nil
  gear,rating[6],mod=saved,melee,previous
end
rating[24]=58
near(swap(expert,12),7*weight)
function GetExpertisePercent() return 6.5, 5.5 end
near(swap(expert,12),0)
local main = item(990006,"WEAPONMAINHAND",{[dps]=30})
local off = item(990007,"WEAPONOFFHAND",{[dps]=30})
gear[16],gear[17] = main,off
local newOff = item(990008,"WEAPONOFFHAND",{[dps]=30,[exp]=20})
-- Shared rating fills the remaining 1% on the off hand only. Changing
-- the source slot cannot change which hands benefit from those 10 points.
near(swap(newOff,17),10*0.45*weight)
near(swap(expert,12),swap(newOff,17))
-- Forever's PaperDollFrame_SetExpertise reads percentages directly from
-- GetExpertise, including bonuses that do not appear in combat ratings.
function GetExpertise() return 6.2,6.1,0 end
near(swap(expert,12),(3*0.55+4*0.45)*weight)
near(swap(newOff,17),swap(expert,12))
function GetExpertise() error("restricted") end
near(swap(expert,12),10*0.45*weight)
near(swap(newOff,17),swap(expert,12))
GetExpertise, GetExpertisePercent = nil, nil
do
  local hidden = {}
  function issecretvalue(value) return value==hidden end
  function GetExpertise() return 6.5,hidden end
  near(swap(expert,12),7*0.45*weight) -- hidden hand uses shared 58 rating
  function GetExpertise() return 5.8,hidden end
  local value,_,estimated=swap(expert,12)
  near(value,7*weight)
  assert(estimated, "an inferred off hand is an estimate even when both hands match")
  function GetExpertise() return hidden,5.5 end
  near(swap(newOff,17),(7*0.55+10*0.45)*weight)
  issecretvalue = nil
end
GetExpertise = nil
rating[24] = 65
do
  local trinket = item(272437,"TRINKET",{},65)
  for _, hands in ipairs({{6.5,0},{0,6.5},{0,0}}) do
    function GetExpertise() return unpack(hands) end
    near(swap(trinket,13),0)
    near(swap(trinket,13,"protection"),5.5*QuestRelay:WeightsFor("protection")[exp])
    rating[24] = 60
    near(swap(trinket,13),((hands[1]==0 and 0.55 or 0)+(hands[2]==0 and 0.45 or 0))*5*weight)
    rating[24] = 65
  end
  GetExpertise = nil
end
near(swap(expert,12),0)
near(swap(expert,12,"protection"),10*QuestRelay:WeightsFor("protection")[exp])
rating[24] = 140
near(swap(expert,12,"protection"),0)
-- Deathbone Guardian 5pc (spell 1213289) adds two percentage points
-- directly. A readable rating can still omit that bonus.
do
  local saved = gear
  local bonus = QuestRelay.ForeverSetBonuses[124][5]
  assert(bonus.fixedExpertise == 2, "Deathbone Guardian grants a fixed two percent")
  gear = {[6]=item(14620,"WAIST",{},61), [8]=item(14621,"FEET",{},61),
    [10]=item(14622,"HAND",{},61), [7]=item(14623,"LEGS",{},61)}
  local chest = item(14624,"CHEST",{},61)
  local empty = item(991203,"CHEST")
  function GetExpertise() error("restricted") end
  rating[24] = 45
  near(swap(chest,5),20*weight)
  gear[5] = chest
  near(swap(expert,12),0)
  near(swap(expert,12,"protection"),10*QuestRelay:WeightsFor("protection")[exp])
  gear[2], rating[24] = item(991204,"NECK",{[exp]=35}), nil
  near(swap(expert,12),10*weight) -- Full fallback counts the set once.
  gear[2], rating[24] = nil, 45
  function GetExpertise() return 6.5 end
  near(swap(empty,5),-20*weight)
  rating[24], cost = 20, 5
  function GetExpertise() return 6 end
  near(swap(empty,5),-10*weight)
  assert(QuestRelay:ItemDeltas(empty,5):find("-2% Expertise",1,true))
  gear[5], GetExpertise = nil, nil
  near(swap(chest,5),10*weight)
  assert(QuestRelay:ItemDeltas(chest,5):find("+2% Expertise",1,true))
  gear, cost, rating[24] = saved, 10, 140
end
rating[6] = 80
local partial = swap(ring,12)
near(partial,18*1.69)
near(swap(ring,12,"protection"),18*1.06/3)
rating[6] = 270
near(swap(ring,12),0)
near(swap(ring,12,"protection"),0)
-- The Forever character sheet displays its highest Hit, which can belong
-- to the off hand alone. Both modifiers already include shared bonuses.
local offBonus, offReads = 10, 0
function GetOffhandHitModifier() offReads=offReads+1 return mod+offBonus end
mod, rating[6], reads = 1, 41, 0
local dualPreview = hitPreviews(ring)
assert(dualPreview:find("Main hand 5.1% -> 6.9%",1,true),dualPreview)
assert(dualPreview:find("Off hand 15.1% -> 16.9%",1,true),dualPreview)
assert(dualPreview:find("8% specials",1,true) and dualPreview:find("27% auto attacks",1,true),dualPreview)
assert(reads==1 and offReads==1, "share main and off-hand readings across specs and ring slots")
near(swap(ring,12),18*4.14)
local warning = QuestRelay:HitCapWarning()
assert(warning:find("Main hand 5.1%",1,true) and warning:find("Off hand 15.1%",1,true),warning)
local beads = item(22150,"NECK",{},63)
local jewel = item(11933,"NECK")
gear[2] = beads
local lossPreview = hitPreviews(jewel)
assert(lossPreview:find("Main hand 5.1% -> 4.1%",1,true) and lossPreview:find("Off hand 15.1% -> 14.1%",1,true),lossPreview)
near(swap(jewel,2,"protection"),17.84-25.13)
gear[2] = nil
mod, rating[6] = 0, 75
near(swap(ring,12),5*4.14+13*1.69)
rating[6] = 165
local crossing = 1.69*(5+13*0.55)
near(swap(ring,12),crossing)
gear[12], rating[6] = ring, 183
near(swap(plain,12),-crossing)
gear[12], rating[6] = plain, 170
near(swap(ring,12),18*1.69*0.55)
assert(not QuestRelay:HitCapWarning(),"27% is an auto-attack limit, not a required Hit target")
offReads = 0
assert(QuestRelay:BestUpgrade(2,"fury")==1)
assert(offReads==1)
rating[6] = 265
near(swap(ring,12),5*1.69*0.55)
assert(QuestRelay:BestUpgrade(2,"fury")==2)
rating[6] = 270
near(swap(ring,12),0)
offBonus, rating[6] = 7, 170
near(swap(ring,12),18*1.69)
-- The off-hand-only bonus is measured in percent, even if rating scales.
offBonus, cost, rating[6] = 10, 5, 85
near(swap(ring,12),18*1.69*0.55)
cost = 10
-- Swapping a weapon for a shield (or back) changes the value of Hit on
-- retained items, even when neither the shield nor the weapon carries Hit.
rating[6] = 200
local shield = item(990009,"SHIELD")
local retained = (90+30*0.55)*1.69
local weaponScore = QuestRelay:ItemScore(off,"fury",17)
near(swap(shield,17),-weaponScore-retained)
local singlePreview = hitPreviews(shield)
assert(singlePreview:find("Off hand 30.0% -> none",1,true) and not singlePreview:find("27% auto",1,true),singlePreview)
gear[17] = shield
near(swap(off,17),weaponScore+retained)
local incoming = hitPreviews(off)
assert(incoming:find("Off hand none -> 30.0%",1,true) and incoming:find("27% auto",1,true),incoming)
offReads = 0
near(swap(ring,12),0)
assert(not hitPreviews(ring):find("Off hand") and offReads==0)
gear[17] = item(991200,"HOLDABLE")
near(swap(ring,12),0)
gear[17] = nil
function GetInventoryItemID(_, slot) return slot==17 and 990007 or 0 end
local _,_,_,loading = swap(ring,12)
assert(loading, "a weapon with a pending item link must not be treated as an empty slot")
GetInventoryItemID = nil
near(swap(ring,12),0)
gear[17] = off
local hidden = {}
function issecretvalue(value) return value==hidden end
function GetOffhandHitModifier() return hidden end
local fallback,_,approx = swap(ring,12)
near(fallback,18*1.69)
assert(approx and hitPreviews(ring):find("Off hand ~20.0%",1,true))
assert(hitPreviews(ring):find("Off-hand Hit estimated from the main hand.",1,true))
issecretvalue = nil
GetOffhandHitModifier = nil
gear[17] = shield
rating[6] = 80
near(swap(ring,12),0)
near(swap(ring,12,"protection"),0)
-- A shield's Expertise helps the attacking hand, even if the inactive
-- off hand has no Expertise on the character sheet.
function GetExpertisePercent() return 6.5,0 end
near(swap(item(990012,"SHIELD",{[exp]=20}),17),0)
near(swap(newOff,17),swap(off,17))
GetExpertisePercent = nil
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
gear[10] = nil
function GetInventoryItemID(_, slot) return slot==10 and 15063 or 0 end
local _,_,_,setPending = swap(legs,7)
assert(setPending, "wait for an equipped Devilsaur piece before counting its bonus")
gear[10], GetInventoryItemID = gloves, nil
near(swap(legs,7),QuestRelay:ItemScore(legs,"fury")+5*4.14)
gear[7] = legs -- Devilsaur adds a fixed 2% to the 75 rating
do
  local oldMod, oldRating = mod, rating[6]
  mod, rating[6] = 0,60
  local normal = swap(helm,1)
  function GetInventoryItemID(_, slot) return slot==10 and 15063 or 0 end
  near(swap(helm,1),normal)
  assert(hitPreviews(helm):find("~8.0% -> ~10.0%",1,true),"a valid link identifies the other set piece")
  GetInventoryItemID, mod, rating[6] = nil, oldMod, oldRating
end
do
  local saved = gear
  gear = {[7]=legs,[10]=gloves,[16]=item(998008,"WEAPONMAINHAND",{[dps]=30}),
          [17]=item(998009,"WEAPONOFFHAND",{[dps]=30})}
  mod,rating[6] = 2,0
  function GetOffhandHitModifier() return 0 end
  local lines=hitPreviews(pants)
  assert(lines:find("Off hand ~2.0% -> ~0.0%",1,true),lines)
  mod,rating[6] = 3,50
  lines=hitPreviews(pants)
  assert(lines:find("Main hand 8.0% -> 6.0%",1,true) and lines:find("Off hand ~7.0% -> ~5.0%",1,true),lines)
  assert(lines:find("Off-hand Hit estimated from equipment.",1,true),lines)
  GetOffhandHitModifier=nil
  gear,mod,rating[6] = saved,0,75
end
near(swap(pants,7),-QuestRelay:ItemScore(legs,"fury")-5*4.14)
assert(hitPreviews(pants):find("~9.5% -> ~7.5%",1,true),"include the lost Devilsaur set bonus in the preview")
rating[6],cost = 35,5
near(swap(pants,7),-QuestRelay:ItemScore(legs,"fury")-5*4.14)
assert(hitPreviews(pants):find("~9.0% -> ~7.0%",1,true))
rating[6],cost = 75,10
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
gear, rating[6] = savedGear,75
interface = 11508
near(swap(ring,11),10*1.69)
interface = 16001
GetCombatRatingBonus,GetCombatRating=nil,nil
do
  local saved = gear
  gear={[2]=item(991333,"NECK",{[hit]=60}),[7]=legs,[10]=gloves,[11]=plain}
  local level=levels[legs]
  levels[legs]=nil
  assert(select(4,swap(ring,11)),"a loading retained set piece can change the Hit rating estimate")
  levels[legs]=level
  near(swap(ring,11),0)
  gear=saved
end
near(swap(ring,11),10*4.14)
assert(QuestRelay:HitCapWarning():find("2.8%%"), "estimate the ring and Devilsaur set bonus once")
-- Fixed percentages are already in the character sheet modifier when
-- available. Losing the rating APIs must not count that bonus twice.
mod = 2
assert(QuestRelay:HitCapWarning():find("2.8%%"), "the modifier already includes Devilsaur")
mod = 3
assert(hitPreviews(pants):find("~3.8% -> ~1.8%",1,true), "keep the other 1% modifier")
class, spellMod, mod = "MAGE", 2, 0
assert(hitPreviews(pants):find("~2.8% -> ~0.8%",1,true), "spell hit from Devilsaur")
class, spellMod, gear[10] = "HUNTER", 0, trueaim
function GetRangedHitModifier() return 3 end
assert(QuestRelay:HitCapWarning():find("3.8%%"), "ranged-only equipment included in the modifier")
class, GetRangedHitModifier = "WARRIOR", nil
-- The saved shield set had 31 Hit rating. When the API is unavailable,
-- the old raw preset showed Arms -57%, Fury -22%, Protection +19%.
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
assert(text:find("~3.1% -> ~2.1%",1,true),text)
settings.gearHitCap = false
assert(compareJewel():find("Hit estimated from equipment",1,true))
function GetQuestItemLink() return jewel end
assert(not QuestRelay:BestUpgrade(1,"protection"), "no false upgrade for an automatic reward")
-- A new reading takes effect on the next hover, even if gear has not changed.
function GetCombatRating() return 90 end
function GetInventoryItemID(_,slot) return gear[slot] and tonumber(gear[slot]:match("item:(%d+)")) end
scans = 0
text = compareJewel()
assert(scans==0,"a live rating skips the fallback scan")
assert(text:find("Protection +23%",1,true) and not text:find("estimated"),text)
GetInventoryItemID = nil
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
GetInventoryItemID = nil
-- A restricted modifier cannot be silently treated as a known zero.
function GetCombatRating() return 78 end
function GetHitModifier() return secret end
gear, settings.gearHitCap = {}, true
local tentative,_,uncertain = swap(ring,12)
near(tentative,2*4.14)
assert(uncertain and hitPreviews(ring):find("Hit modifier unavailable",1,true))
function GetHitModifier() error("restricted") end
assert(hitPreviews(ring):find("Hit modifier unavailable",1,true))
GetHitModifier = nil
local blackstone = item(17713,"FINGER",{},54)
local missingPreview = hitPreviews(blackstone)
assert(missingPreview:find("~7.8% -> ~8.8%",1,true)
  and missingPreview:find("Hit modifier unavailable",1,true),missingPreview)
function GetHitModifier() return 0 end
local zeroPreview = hitPreviews(blackstone)
assert(zeroPreview:find("7.8% -> 8.8%",1,true)
  and not zeroPreview:find("Hit modifier unavailable",1,true),zeroPreview)
function GetHitModifier() return nil end
gear[7], gear[10] = legs, gloves
near(swap(ring,12),0)
assert(hitPreviews(pants):find("~9.8% -> ~7.8%",1,true), "a readable rating can still lack fixed bonuses")
gear = {}
-- If both expertise readings are hidden, use equipped ratings and the
-- usual boss caps, including the half weight for Protection after 6.5%.
GetHitModifier, settings.gearHitCap = nil, false
function GetCombatRating() return secret end
function GetExpertisePercent() error("restricted") end
local assistant = item(272437,"TRINKET",{},65)
gear[2] = item(990013,"NECK",{[exp]=54})
gear[13] = assistant
local capped,_,estimatedExpertise = swap(expert,12)
near(capped,0)
assert(estimatedExpertise and hitPreviews(expert):find("Expertise estimated from equipment.",1,true))
near(swap(expert,12,"protection"),10*QuestRelay:WeightsFor("protection")[exp])
near(swap(item(990014,"TRINKET"),13),-11*weight)
stats[gear[2]][hit] = secret
near(swap(expert,12),0)
stats[gear[2]][hit], stats[gear[2]][exp] = 78,secret
near(swap(ring,12),2*4.14)
assert(select(4,swap(expert,12)), "restricted native Expertise cannot count as zero")
gear[2] = "item:unknown"
local _,_,_,expertisePending = swap(expert,12)
assert(expertisePending and hitPreviews(expert):find("Expertise unavailable",1,true))
-- Two shields with no Hit keep the same attack table. Unrelated,
-- uncached equipment cannot change the score.
gear[17] = shield
near(swap(item(990015,"SHIELD",{[ap]=10}),17),10)
-- A failed inventory estimate in the first row must not poison the
-- independent live rating used for the next row of the same tooltip.
gear={[2]="item:989999",[11]=expert,[12]=ring}
function GetCombatRating(k) if k==6 then return 69 end end
function GetHitModifier() return 0 end
settings.gearHitCap=true
for i=1,2 do
  local lines=hitPreviews(power)
  assert(lines:find("Melee specials 6.9% -> 5.1%",1,true) and not lines:find("Hit unavailable",1,true),lines)
  assert(lines:find("Expertise unavailable",1,true),lines)
  gear[11],gear[12]=gear[12],gear[11]
end
print("Gear caps: live ratings, slots, sets, dual wield, temporary effects and reward selection passed")
