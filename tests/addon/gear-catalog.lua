-- Exercise the shipped catalog through the same score, comparison and reward paths as WoW.
local folder = "addon/QuestRelay_Guide/"
local manifest = {}
for file in io.lines(folder .. "QuestRelay_Guide.toc") do manifest[#manifest+1] = file end
assert(table.concat(manifest,"\n"):find("GearData.lua\nGear.lua",1,true), "load the catalog before scoring")
local interface, class = 11508, "WARRIOR"
function GetBuildInfo() return "", "", "", interface end
function UnitClass() return class, class end
function UnitLevel() return 60 end
function UnitHealthMax() return 5000 end
QuestRelay, QuestRelayDB = {}, {settings={gearAttributes=true}}
dofile(folder .. "GearData.lua")
assert(not QuestRelay.ForeverGear, "other clients must not load Forever stats")
interface = 16001
dofile(folder .. "GearData.lua")
local catalog = QuestRelay.ForeverGear
local count = 0
for id, row in pairs(catalog) do
  assert(type(id) == "number" and row.level > 0 and next(row))
  assert(not row.dps or row.speed > 0)
  count = count + 1
end
assert(count > 9000 and catalog[11810].def == 4 and catalog[12985].def == 4)
assert(catalog[21994].def == 7 and catalog[21996].def == 3 and catalog[22000].def == 5)
assert(catalog[19321].bv == 25, "exclude a shield's intrinsic block value")
assert(catalog[22630].power == 150, "exclude Atiesh's party aura")
assert(catalog[278926].def == 9 and catalog[278926].bv == 23)
assert(catalog[12752].crit == 28 and catalog[12756].power == 27 and catalog[12757].hit == 10,
  "use the verified Forever quest rewards")
assert(catalog[3235].spi == -3 and catalog[274380].sta == -6 and catalog[274380].spi == -6)
assert(catalog[18352].bv == 24 and catalog[18352].armor == 2089, "the 38 intrinsic block is separate")
assert(catalog[22080].mp5 == 6 and catalog[22080].crit == 14 and catalog[22009].hit == 20)
assert(catalog[1364].armor == 31 and catalog[1411].dps == 3.3333 and catalog[1411].speed == 3)
assert(catalog[281268].armor == 1)
assert(catalog[273646].armor == 43, "143 base armor minus the 100 armor penalty")
assert(not catalog[11976] and catalog[13965].meleeCrit and not catalog[13965].crit,
  "no random roll or attack-specific crit as generic stats")
assert(catalog[873].power == 60 and catalog[18406].def == 8, "keep independently confirmed client stats")

local gear, stats, levels, kinds = {}, {}, {}, {}
local reads, displayed, hook = 0, 0
local function item(id, kind, level)
  local link = "|cff0070dd|Hitem:"..id..":0|h[Item]|h|r"
  kinds[link], levels[link] = kind, level
  return link
end
function GetInventoryItemLink(_,slot) return gear[slot] end
function GetItemInfo(link) return link, link, 3, levels[link], nil, nil, nil, nil, kinds[link] end
function GetItemStats(link) return stats[link] end
C_TooltipInfo = {GetHyperlink=function()
  reads = reads + 1
  return {lines={{leftText="Equip: Increased Defense +17."}}}
end}
GameTooltip = {HookScript=function(_,_,callback) hook=callback end}
dofile(folder .. "Gear.lua")
local function near(a,b) assert(a and math.abs(a-b)<0.0001, tostring(a).." vs "..b) end
local ring = item(12985,"INVTYPE_FINGER",22)
local belt = item(11703,"INVTYPE_WAIST",55)
local hammer = item(7946,"INVTYPE_WEAPON",49)
local other = item(9538,"INVTYPE_FINGER",37)
local force = item(11810,"INVTYPE_TRINKET",60)
local function protection(link) return QuestRelay:ItemScore(link,"protection") end
near(protection(ring),4*0.32)
near(protection(belt),6*0.62+12*1.15+4*0.32+484*0.07)
near(protection(hammer),7*1.15+4*0.32+29.0625*1.39)
local base, estimate = protection(force)
assert(estimate, "the prevention estimate is valued at the tank preset's HP5 weight")
near(base,1.28+0.07*20*2.5*10/(30+1/0.03))
QuestRelayDB.settings.gearEstimateEffects = false
near(protection(force)-QuestRelay:ItemScore(force,"fury"),1.28)
QuestRelayDB.settings.gearEstimateEffects = true
local locket = item(279870,"INVTYPE_NECK",24)
near(protection(locket),6*1.15-3*0.62)
stats[locket] = {ITEM_MOD_STRENGTH_SHORT=-3}
near(protection(locket),6*1.15-3*0.62)
near(protection(item(1364,"INVTYPE_CHEST",5)),31*0.07)
near(protection(item(274386,"INVTYPE_TRINKET",58)),16*0.07)
local manaRing = item(19038,"INVTYPE_FINGER",48)
near(protection(manaRing),0)
near(QuestRelay:ItemScore(item(11815,"INVTYPE_TRINKET",58),"fury"),12)
class = "PRIEST"
near(QuestRelay:ItemScore(manaRing,"holy"),4*0.6)
local power = item(19147,"INVTYPE_FINGER",66)
near(QuestRelay:ItemScore(power,"holy"),33)
near(QuestRelay:ItemScore(power,"shadow"),33)
stats[power] = {ITEM_MOD_SPELL_POWER_SHORT=39}
near(QuestRelay:ItemScore(power,"holy"),39)
local book = item(13315,"INVTYPE_HOLDABLE",61)
stats[book] = {ITEM_MOD_SPELL_DAMAGE_DONE_SHORT=10}
near(QuestRelay:ItemScore(book,"holy"),5*0.3+17)
class = "WARRIOR"
gear[11], gear[12] = ring, other
assert(QuestRelay:ItemDeltas(other,11)=="+10 Stamina, -1 Defense")
local worn = {ITEM_MOD_STAMINA_SHORT=20}
stats[other] = worn
C_Item = {GetItemStats=function(link)
  if link==other then return {ITEM_MOD_DEFENSE_RATING_SHORT=6,ITEM_MOD_STRENGTH_SHORT=2} end
end}
near(protection(other),20*1.15+2*0.62+6*0.32)
assert(QuestRelay:ItemDeltas(other,11)=="+2 Strength, +20 Stamina, +2 Defense")
assert(not worn.ITEM_MOD_STRENGTH_SHORT and catalog[9538].sta==10, "never mutate either source")
function GetQuestItemLink(_,index) return index==1 and ring or other end
assert(not QuestRelay:BestUpgrade(2,"protection"), "both unique ring rewards are already equipped")
gear[12] = nil
assert(QuestRelay:BestUpgrade(2,"protection")==2)
local function hover(link)
  local lines = {}
  hook({GetItem=function() return link,link end, IsEquippedItem=function() return false end,
    AddLine=function(_,text) lines[#lines+1]=text end, AddDoubleLine=function(_,_,text) lines[#lines+1]=text end}, {lines={
      setmetatable({}, {__index=function() displayed=displayed+1 return "Defense: +17" end})
    }})
  return table.concat(lines, " ")
end
hover(hammer)
hover(ring)
hover(item(999991,"",20))
assert(reads==0 and displayed==0, "no visible or hidden tooltip parsing for catalogued equipment")

-- Unknown items with full native stats must not depend on an English client either.
local unknown = item(999998,"INVTYPE_FINGER",47)
stats[unknown] = {ITEM_MOD_DEFENSE_SKILL_RATING_SHORT=2}
hover(unknown)
near(protection(unknown),2*0.32)
assert(reads==0 and displayed==0)
local missing = item(999999,"INVTYPE_FINGER",47)
near(protection(missing),17*0.32)
assert(reads==1)

-- Never assume a base row describes a different edition, item level or random roll.
levels[ring] = 25
near(protection(ring),17*0.32)
levels[ring] = catalog[12985].level -- Restore the equipped ring before the later full-outfit comparisons.
local rolled = "item:12985:0:0:0:0:0:-17:0:60"
local bonus = "item:12985::::::::60::::1:9999"
for _,link in ipairs({rolled,bonus}) do
  kinds[link], levels[link] = "INVTYPE_FINGER",22
  near(protection(link),17*0.32)
end
assert(not catalog[11968], "a random-enchantment ring has no fixed roll")
print("Gear catalog: "..count.." items, live stat priority, fallback and variant checks passed")

-- The same numeric stats should use the character's resource and spec.
local probe = item(999993,"INVTYPE_TRINKET",50)
catalog[999993] = {level=50} -- no fallback Defense from the synthetic tooltip
local mapped = { preset=0, simulation=0, model=0 }
local function contribution(spec, stat)
  stats[probe] = {}
  local before = QuestRelay:ItemScore(probe,spec)
  stats[probe] = {["ITEM_MOD_"..stat.."_SHORT"]=10}
  return QuestRelay:ItemScore(probe,spec)-before
end
for _,c in ipairs({"WARRIOR","ROGUE","PRIEST","MAGE","WARLOCK","DRUID","PALADIN","HUNTER","SHAMAN"}) do
  class = c
  for _,spec in ipairs(QuestRelay:ClassSpecs()) do
    local preset = assert(QuestRelay.ForeverPresets[c.."."..spec.key], c.."."..spec.key)
    local source = preset.source or "preset"
    mapped[source] = mapped[source]+1
    near(contribution(spec.key,"MANA_REGENERATION"),10*(preset.mp5 or 0))
    near(contribution(spec.key,"STAMINA"),10*(preset.sta or 0))
    near(contribution(spec.key,"DEFENSE_SKILL_RATING"),10*(preset.def or 0))
    near(contribution(spec.key,"SPELL_HEALING_DONE"),10*(preset.heal or 0))
    near(contribution(spec.key,"HASTE_RATING"),10*(preset.haste or 0))
    local prefixes = {preset="WoWSims ", simulation="Simulated with WoWSims · ", model="Estimated · "}
    assert(QuestRelay:WeightLabel(spec.key) == prefixes[source]..preset.label)
    assert(#QuestRelay:GearWeightRows(spec.key) > 0)
    if spec.key=="protection" then
      assert(contribution(spec.key,"CRIT_RATING")>0 and contribution(spec.key,"BLOCK_VALUE")>0)
    end
  end
end
assert(mapped.preset==17 and mapped.simulation==9 and mapped.model==1)
class = "DRUID"
near(contribution("restoration","SPELL_HEALING_DONE"),10)
assert(contribution("restoration","SPIRIT")>0 and contribution("restoration","MANA")>0)
class = "PALADIN"
assert(contribution("protection","DODGE_RATING")>0 and contribution("protection","PARRY_RATING")>0)
near(contribution("holy","HIT_RATING"),0)
class = "WARLOCK"
assert(contribution("affliction","SPELL_DAMAGE_DONE_SHADOW")>contribution("destruction","SPELL_DAMAGE_DONE_SHADOW"))
class = "HUNTER"
local bow = item(18388,"INVTYPE_RANGED",62)
near(QuestRelay:ItemScore(bow,"marksmanship"),31.7241*(2.63+2.9*0.21)+120.86/2.9+10*1.32)
near(contribution("beastmastery","ATTACK_POWER"),3.4)
stats[probe]={ITEM_MOD_ATTACK_POWER_SHORT=10,ITEM_MOD_RANGED_ATTACK_POWER_SHORT=10}
near(QuestRelay:ItemScore(probe,"survival"),3.4)
class = "PALADIN"
near(QuestRelay:ItemScore(item(13255,"INVTYPE_HAND",59),"retribution"),3*2.5)
class = "DRUID"
local cat = item(9414,"INVTYPE_LEGS",47)
near(QuestRelay:ItemScore(cat,"feral"),18*0.6773983732451883+11*0.021392051970249+4.8381787077522524)
class = "ROGUE"
near(contribution("combat","DAMAGE_DONE"),79.7)
class = "PRIEST"
near(contribution("shadow","HASTE_RATING"),-0.9)
near(contribution("holy","SPELL_DAMAGE_DONE"),0)
near(contribution("holy","STAMINA"),0)
class = "WARRIOR"
assert(contribution("arms","EXPERTISE_RATING")>0 and contribution("fury","EXPERTISE_RATING")>0)
near(contribution("fury","BLOCK_VALUE"),0)
assert(catalog[278987].def==9 and catalog[278987].expertise==12)
local talon = item(280012,"INVTYPE_WEAPON",63)
near(QuestRelay:ItemScore(talon,"fury"),16+41.3889*12.59)
local badge = item(13965,"INVTYPE_TRINKET",63)
local eye = item(13968,"INVTYPE_TRINKET",63)
assert(QuestRelay:ItemScore(badge,"fury") > QuestRelay:ItemScore(eye,"fury"))
near(QuestRelay:ItemScore(badge,"fury"),14*2.26*(1+0.33333))
local active = item(21180,"INVTYPE_TRINKET",66)
local plain = item(999994,"INVTYPE_TRINKET",66)
gear[13] = plain
local omitted = "Some special effects are not scored."
local lighter = item(13171,"INVTYPE_TRINKET",61)
near(QuestRelay:ItemScore(lighter,"arms"),0)
assert(hover(lighter):find(omitted,1,true),"a damage trinket cannot use main-hand EP")
gear[13] = lighter
assert(hover(plain):find(omitted,1,true),"a retained weapon weight cannot value a discarded trinket")
gear[13] = plain
local cup = item(273137,"INVTYPE_TRINKET",22)
assert(hover(cup):find(omitted,1,true) and not QuestRelay.ForeverGearEffects[273137].average,
  "seated drinking is excluded and disclosed")
gear[13] = cup
assert(hover(plain):find(omitted,1,true),"warn when replacing a trinket with an unscored effect")
gear[13] = plain
assert(hover(active):find("~",1,true) and not hover(active):find(omitted,1,true))
assert(QuestRelay.ForeverGearEffects[7682].unscored, "Torturing Poker's stacking effect needs combat history")
near(QuestRelay.ForeverGearEffects[13952].average.dps,40.7/2+105*2/60)
local increase,_,estimated = QuestRelay:ItemUpgrade(active,"fury",13)
near(increase,280*20/120)
assert(estimated, "on-use effect has a visible estimate")
gear[13] = active
local decrease,_,losing = QuestRelay:ItemUpgrade(plain,"fury",13)
near(decrease,-increase)
assert(losing, "the displaced trinket's cooldown is estimated too")
local proc = item(754,"INVTYPE_WEAPON",47)
local procGain,_,marked = QuestRelay:ItemUpgrade(proc,"fury",16)
assert(marked and procGain>0, "a measured chance on hit adds estimated DPS")
QuestRelayDB.settings.gearEstimateEffects = false
near(procGain-QuestRelay:ItemUpgrade(proc,"fury",16),30/60*12.59)
near(QuestRelay:ItemScore(active,"fury"),0)
QuestRelayDB.settings.gearEstimateEffects = true
local main,off = item(12940,"INVTYPE_WEAPONMAINHAND",63),item(12939,"INVTYPE_WEAPONOFFHAND",63)
local two = item(999995,"INVTYPE_2HWEAPON",63)
stats[two] = {ITEM_MOD_DAMAGE_PER_SECOND_SHORT=30}
gear[16], gear[17] = main, nil
local offAlone = QuestRelay:ItemScore(off,"fury",17)
near(QuestRelay:ItemUpgrade(off,"fury",17),offAlone+50)
gear[17] = off
near(QuestRelay:ItemUpgrade(off,"fury",17),0)
near(QuestRelay:ItemUpgrade(two,"fury"),QuestRelay:ItemScore(two,"fury")-QuestRelay:ItemScore(main,"fury")-offAlone-50)
gear[16],gear[17] = nil,nil
local hero = item(21995,"INVTYPE_FEET",catalog[21995].level)
for slot,id in pairs({[6]=21994,[9]=21996,[5]=21997,[10]=21998,[1]=21999}) do
  gear[slot] = item(id,"INVTYPE_CHEST",catalog[id].level)
end
-- Without live ratings the equipped chest contributes 1% Hit. The boots'
-- next 1% is below the cap, independently of the six-piece bonus.
local bootScore = 20*2.2 + 10*4.14
near(QuestRelay:ItemUpgrade(hero,"fury"),bootScore+40)
gear[1]=item(226860,"INVTYPE_HEAD",60)
near(QuestRelay:ItemUpgrade(hero,"fury"),bootScore)
for _,slot in ipairs({1,5,6,9,10}) do gear[slot]=nil end
local justice = item(11815,"INVTYPE_TRINKET",58)
local unequipped = QuestRelay:ItemScore(justice,"fury")
gear[16]=main
assert(QuestRelay:ItemScore(justice,"fury")>unequipped,"extra attacks use the equipped weapon")
gear[16]=nil
local razor = item(809,"INVTYPE_WEAPON",catalog[809].level)
local _,_,periodic = QuestRelay:ItemUpgrade(razor,"fury",16)
assert(periodic,"periodic weapon damage is estimated")
local seal = item(13209,"INVTYPE_TRINKET",61)
local neutral = QuestRelay:ItemScore(seal,"fury")
QuestRelayDB.settings.gearTarget = 8
near(QuestRelay:ItemScore(seal,"fury"),neutral+78)
QuestRelayDB.settings.gearTarget = 2
near(QuestRelay:ItemScore(seal,"fury"),neutral)
local talisman = item(18406,"INVTYPE_TRINKET",65)
local ordinary = protection(talisman)
QuestRelayDB.settings.gearResistance = 2
QuestRelayDB.settings.gearEnemyLevel = 0
near(protection(talisman)-ordinary,catalog[18406].fireRes*5000/(8*63+19)*0.115)
class = "MAGE"
near(contribution("fire","EXPERTISE_RATING"),0)
assert(QuestRelay:ItemScore(eye,"fire") > QuestRelay:ItemScore(badge,"fire"))
local fire = QuestRelay.ForeverPresets["MAGE.fire"]
near(QuestRelay:ItemScore(badge,"fire"),14*fire.crit*5*20/300)
local meteor = item(21891,"INVTYPE_TRINKET",75)
near(QuestRelay:ItemScore(meteor,"fire"),421/180*fire.effectDps)
QuestRelayDB.settings.gearEstimateEffects = false
near(QuestRelay:ItemScore(meteor,"fire"),0)
near(QuestRelay:ItemScore(badge,"fire"),0)
QuestRelayDB.settings.gearEstimateEffects = true
local cold = item(942,"INVTYPE_FINGER",52)
assert(QuestRelay:ItemScore(cold,"frost")>QuestRelay:ItemScore(cold,"fire"))
local reed = item(12930,"INVTYPE_TRINKET",60)
near(QuestRelay:ItemScore(reed,"arcane"),15)
QuestRelayDB.settings.gearArea = 5
near(QuestRelay:ItemScore(reed,"arcane"),30)
class = "WARRIOR"
print("Gear scoring: class weights, effect estimates, conditions, swaps and set thresholds passed")
