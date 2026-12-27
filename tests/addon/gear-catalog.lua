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
assert(catalog[1830].dps == 11.4063, "match the recorded client rounding of Long Bastard Sword")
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
local weaponTypes = {[280012]=7, [999989]=15} -- Talon of Tor'Rel and the test dagger
function GetItemInfo(link)
  local subclass = weaponTypes[tonumber(link:match("item:(%d+)"))]
  return link, link, 3, levels[link], nil, nil, nil, nil, kinds[link], nil, nil, nil, subclass
end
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
do
  -- A random suffix changes the rolled stats, not the shield's intrinsic
  -- Block. GetItemStats can return just the extra Block from an enchant.
  local shield = "item:7495:0:0:0:0:0:12718"
  local function score(level, extra)
    kinds[shield],levels[shield] = "INVTYPE_SHIELD",level
    stats[shield]={ITEM_MOD_STAMINA_SHORT=7,ITEM_MOD_DEFENSE_SKILL_RATING_SHORT=1,
      ITEM_MOD_BLOCK_VALUE_SHORT=extra}
    return protection(shield)
  end
  local base = 7*1.15+0.32
  local armored = base + 1380*0.07
  near(score(44),armored+20*0.74)
  near(score(44,3),armored+23*0.74)
  near(score(44,20),armored+20*0.74)
  near(score(45,3),base+3*0.74)
  levels[shield],stats[shield],gear[17]=44,nil,shield
  local candidate=item(19321,"INVTYPE_SHIELD",60)
  local gain,_,_,waiting=QuestRelay:ItemUpgrade(candidate,"protection",17)
  assert(not gain and waiting,"a Defense line alone cannot replace a missing armor stat table")
  gear[17]=nil
  shield="item:7495:0:0:0:0:0:12718:0:0:0:0:0:1:999"
  near(score(44,3),base+3*0.74)
end
do
  local legs = item(278611,"INVTYPE_LEGS",65)
  for _, entry in ipairs({{"WARRIOR","fury",2.26},{"HUNTER","survival",0.87},{"MAGE","frost",0.5816}}) do
    class = entry[1]
    QuestRelayDB.settings.gearArea = 0
    local ordinary = QuestRelay:ItemScore(legs,entry[2])
    QuestRelayDB.settings.gearArea = 3
    near(QuestRelay:ItemScore(legs,entry[2])-ordinary,14*entry[3])
  end
  class, QuestRelayDB.settings.gearArea = "WARRIOR", 0
end
do
  local rune = item(21565,"INVTYPE_TRINKET",45)
  gear[13] = item(21568,"INVTYPE_TRINKET",25)
  assert(not QuestRelay:ItemUpgrade(rune,"protection",14), "two different rune trinkets share one equip limit")
  assert(QuestRelay:ItemUpgrade(rune,"protection",13), "a rune can replace the other rune")
  gear[13] = nil
end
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
function GetQuestItemInfo() return "Item", 1, 1, 2, true end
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
near(QuestRelay:ItemScore(bow,"marksmanship"),(92/2.9)*(2.63+2.9*0.21)+120.86/2.9+10*1.32)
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
-- Talon's +2 Weapon Damage is a separate bonus to physical attacks.
local talonMain = 16+41.3889*(5.17+1.95*1.8)+47.88*(1.8-2.8)+2*7.5
near(QuestRelay:ItemScore(talon,"fury"),talonMain)
stats[talon] = {ITEM_MOD_PHYSICAL_DAMAGE_DONE_SHORT=2}
near(QuestRelay:ItemScore(talon,"fury"),talonMain)
near(QuestRelay:ItemScore(talon,"arms",17),16+41.3889*2.45+2*4.69)
near(QuestRelay:ItemScore(talon,"protection",17),16*0.27+5*1.15+41.3889*0.375+2*1.34)
stats[talon] = nil
local badge = item(13965,"INVTYPE_TRINKET",63)
local eye = item(13968,"INVTYPE_TRINKET",63)
assert(QuestRelay:ItemScore(badge,"fury") > QuestRelay:ItemScore(eye,"fury"))
near(QuestRelay:ItemScore(badge,"fury"),14*2.26*(1+0.33333))
-- Blackhand's Breadth marks an enemy. The mark can increase offensive
-- spell crit, but it cannot make a heal on a friendly target crit.
for _, role in ipairs({{"PALADIN","holy"},{"PRIEST","holy"},{"PRIEST","discipline"},
                        {"SHAMAN","restoration"},{"DRUID","restoration"}}) do
  class = role[1]
  near(QuestRelay:ItemScore(badge,role[2]),0)
  near(QuestRelay:ItemUpgrade(badge,role[2],13),0)
end
class = "PRIEST"
near(QuestRelay:ItemScore(badge,"shadow"),14*0.99*0.33333)
class = "WARRIOR"
local active = item(21180,"INVTYPE_TRINKET",66)
local plain = item(999994,"INVTYPE_TRINKET",66)
stats[plain] = {} -- A loaded, statless item.
gear[13] = plain
local omitted = "Some special effects are not scored."
do
  class = "SHAMAN"
  local totem = item(263412,"INVTYPE_RELIC",10)
  stats[totem] = {}
  local text = hover(totem)
  assert(text:find("?",1,true) and text:find(omitted,1,true) and not text:find("=",1,true),text)
  class = "WARRIOR"
end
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
for _, id in ipairs({2802,10418,13164,13952,19345,284042}) do
  local effect = QuestRelay.ForeverGearEffects[id]
  assert(effect.average and effect.unscored, "partial effect "..id)
end
assert(hover(item(19345,"INVTYPE_TRINKET",76)):find(omitted,1,true), "Aegis armor excludes the heal")
near(QuestRelay.ForeverGearEffects[13952].average.dps,40.7/2+105*2/60)
do
  -- These stat buffs need hits from the sword. A ranged shot or heal won't trigger them.
  local sword = item(11817,"INVTYPE_WEAPONMAINHAND",56)
  local hex = item(278661,"INVTYPE_2HWEAPON",70)
  local elu = item(284042,"INVTYPE_WEAPONMAINHAND",52)
  class = "HUNTER"
  local score, estimated = QuestRelay:ItemScore(sword,"marksmanship")
  near(score,0)
  assert(not estimated)
  near(QuestRelay:ItemUpgrade(sword,"survival",16),0)
  class = "PALADIN"
  near(QuestRelay:ItemScore(hex,"holy"),16*2.0623)
  local ret = QuestRelay:ItemScore(hex,"retribution")
  class = "MAGE"
  near(QuestRelay:ItemScore(elu,"frost"),(8+2.77778)*0.2959) -- on-use Spirit
  class = "WARRIOR"
  local hammer = item(10626,"INVTYPE_2HWEAPON",50)
  local enrage = QuestRelay:ItemScore(hammer,"fury")
  local fury = QuestRelay:ItemScore(sword,"fury")
  QuestRelayDB.settings.gearEstimateEffects = false
  near(enrage-QuestRelay:ItemScore(hammer,"fury"),40.13387 + 2.36082*10*1.76)
  near(fury-QuestRelay:ItemScore(sword,"fury"),23.81137)
  class = "PALADIN"
  near(ret-QuestRelay:ItemScore(hex,"retribution"),14.7656*1.95)
  class, QuestRelayDB.settings.gearEstimateEffects = "WARRIOR", true
end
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
do
  -- Champion's Battlegear. Earthstrike and Wrath of Cenarius depend entirely on effects.
  local mark = {SetText=function(self,text) self.text=text end}
  local button = {questRelayMark=mark}
  assert(hover(plain):find(omitted,1,true),"disclose the disabled effect on the displaced item")
  gear[13] = plain
  assert(hover(force):find(omitted,1,true),"Force of Will still scores Defense when its prevention estimate is off")
  for _,reward in ipairs({active,item(21190,"INVTYPE_FINGER",66)}) do
    local text = hover(reward)
    assert(text:find(omitted,1,true) and text:find("?",1,true),text)
    QuestRelay:RewardMark(button,reward,"fury",{},true)
    assert(mark.text:find("?",1,true),"a disabled special effect is not a tie")
  end
  QuestRelayDB.settings.gearEstimateEffects = true
  QuestRelay:RewardMark(button,active,"fury",{},true)
  assert(mark.text:find("~+46.67 pts",1,true),mark.text)
  gear[13] = active
end
local main,off = item(12940,"INVTYPE_WEAPONMAINHAND",63),item(12939,"INVTYPE_WEAPONOFFHAND",63)
local two = item(999995,"INVTYPE_2HWEAPON",63)
stats[two] = {ITEM_MOD_DAMAGE_PER_SECOND_SHORT=30}
gear[16], gear[17] = main, nil
-- Isolate the set bonus from the change to dual wielding.
local withSet = QuestRelay:ItemUpgrade(off,"fury",17)
local effect = QuestRelay.ForeverGearEffects[12939]
local set = effect.set
effect.set = nil
near(withSet - QuestRelay:ItemUpgrade(off,"fury",17),50)
effect.set = set
gear[17] = off
near(QuestRelay:ItemUpgrade(off,"fury",17),0)
near(QuestRelay:ItemUpgrade(two,"fury"),QuestRelay:ItemScore(two,"fury")-QuestRelay:ItemScore(main,"fury")-withSet)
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
do
  local gauntlets = item(21998,"INVTYPE_HAND",55)
  local grips = item(13963,"INVTYPE_HAND",60)
  gear[10] = gauntlets
  assert(hover(grips):find(omitted,1,true),"losing the four-piece healing proc must be disclosed")
  gear[10] = grips
  assert(hover(gauntlets):find(omitted,1,true),"gaining the four-piece healing proc must be disclosed")
  gear[9] = nil
  assert(not hover(gauntlets):find(omitted,1,true),"an unchanged proc should not warn")
  local n = 0
  for key, bonuses in pairs(QuestRelay.ForeverSetBonuses) do
    if key < 0 then
      assert(bonuses[4].unscored and bonuses[2] and bonuses[6] and bonuses[8])
      n = n+1
    end
  end
  assert(n==9)
end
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

-- Reconcile alternate representations per reader, before filling any gaps
-- from the older API or the catalog. Never combine the same two sources twice.
local modern = {}
C_Item = {GetItemStats=function(link) return modern[link] end}
C_TooltipInfo, gear[11], gear[13] = nil, nil, nil
class = "PRIEST"
local sp, heal, combined = "ITEM_MOD_SPELL_DAMAGE_DONE_SHORT", "ITEM_MOD_SPELL_HEALING_DONE_SHORT", "ITEM_MOD_SPELL_POWER_SHORT"
stats[power], modern[power] = {[sp]=33,[heal]=33}, {[combined]=39}
near(QuestRelay:ItemScore(power,"holy"),39)
near(QuestRelay:ItemScore(power,"shadow"),39)
modern[power], stats[power] = {[sp]=37}, {[combined]=35}
near(QuestRelay:ItemScore(power,"shadow"),37)
near(QuestRelay:ItemScore(power,"holy"),35)
stats[power] = nil
near(QuestRelay:ItemScore(power,"holy"),33)
modern[power] = {[heal]=40}
near(QuestRelay:ItemScore(power,"shadow"),33)
do
  -- Life Channeling Necklace has 70 healing and 6 mp5. The +6 Spell
  -- Power enchant adds to that healing even on a partial native read.
  local neck = "item:23058:8218:::::::60"
  kinds[neck], levels[neck] = "INVTYPE_NECK", 92
  for _, readings in ipairs({
    {}, {{}}, {{ITEM_MOD_MANA_REGENERATION_SHORT=6}},
    {{[combined]=6}}, {{[combined]=6}, {[heal]=70}}, {{[heal]=70}, {[combined]=6}},
    {{[combined]=6,[heal]=70}}, {{[sp]=6,[heal]=76}}, {{[heal]=76}, {[combined]=6}},
  }) do
    modern[neck], stats[neck] = readings[1], readings[2]
    near(QuestRelay:ItemUpgrade(neck,"holy",2),76+6*0.6)
    near(QuestRelay:ItemScore(neck,"shadow"),6+6*0.01)
    assert(QuestRelay:ItemDeltas(neck,2)=="+6 Spell Damage, +76 Spell Healing, +6 Mana per 5 sec")
  end
  levels[neck], modern[neck], stats[neck] = 93, {[combined]=6}, nil
  near(QuestRelay:ItemScore(neck,"holy"),6)
  class = "DRUID"
  local atiesh = "item:22632:8211:::::::60"
  kinds[atiesh], levels[atiesh], modern[atiesh] = "INVTYPE_2HWEAPON", 90, {[combined]=55}
  near(QuestRelay:ItemScore(atiesh,"restoration"),355+28*1.5617+27*1.0787)
  class = "PRIEST"
end
do
  -- Partial reads can be just the enchant, just the base, or part of
  -- the total. Benediction and Spellblasting both have 65 damage.
  local enchanted = "item:22631:8211:::::::60"
  kinds[enchanted], levels[enchanted] = "INVTYPE_2HWEAPON", 90
  gear[16] = item(18608,"INVTYPE_2HWEAPON",75)
  local reads = {{[combined]=55},{[sp]=120},{[heal]=300},{[combined]=55,[sp]=120},
    {[combined]=55,[heal]=300},{[combined]=55,[sp]=120,[heal]=300},{[sp]=175,[heal]=355}}
  for _, first in ipairs(reads) do
    for _, second in ipairs(reads) do
      modern[enchanted], stats[enchanted] = first, second
      near(QuestRelay:ItemUpgrade(enchanted,"holy"),163.45)
      near(QuestRelay:ItemScore(enchanted,"shadow"),175+28*0.26)
    end
  end
  -- The extra healing can arrive separately from the shared power.
  for _, bonus in ipairs({120,175}) do
    modern[enchanted], stats[enchanted] = {[heal]=180}, {[combined]=bonus}
    for i=1,2 do
      near(QuestRelay:ItemUpgrade(enchanted,"holy"),163.45)
      near(QuestRelay:ItemScore(enchanted,"shadow"),175+28*0.26)
      modern[enchanted], stats[enchanted] = stats[enchanted], modern[enchanted]
    end
  end
  local benediction = "item:18608:7662:::::::60"
  local mighty = "item:22631:8212:::::::60"
  kinds[mighty], levels[mighty] = "INVTYPE_2HWEAPON", 90
  modern[mighty], stats[mighty] = {[sp]=34,[heal]=280}, {[sp]=154,[heal]=400}
  near(QuestRelay:ItemScore(mighty,"holy"),400+28*0.35+27*0.3)
  kinds[benediction], levels[benediction] = "INVTYPE_2HWEAPON", 75
  modern[benediction] = {[combined]=65}
  near(QuestRelay:ItemScore(benediction,"holy"),274.45)
  near(QuestRelay:ItemScore(benediction,"shadow"),138.06)
  local worn = "item:18608:8211:::::::60"
  kinds[worn], levels[worn], gear[16] = "INVTYPE_2HWEAPON", 75, worn
  local augur = item(21275,"INVTYPE_2HWEAPON",catalog[21275].level)
  near(QuestRelay:ItemUpgrade(augur,"holy",16),-44.05)
  modern[worn] = {ITEM_MOD_INTELLECT_SHORT=31}
  near(QuestRelay:ItemUpgrade(augur,"holy",16),-44.05)
  local healing = "item:18608:2505:::::::60"
  kinds[healing], levels[healing] = "INVTYPE_2HWEAPON", 75
  modern[healing] = {[heal]=55,[sp]=19}
  near(QuestRelay:ItemScore(healing,"holy"),264.45)
  near(QuestRelay:ItemScore(healing,"shadow"),92.06)
  -- An unrecognized live value or a bonus-list variant must not pick up
  -- the base-and-enchant totals.
  modern[healing] = {[heal]=260,[sp]=96}
  near(QuestRelay:ItemScore(healing,"holy"),274.45)
  near(QuestRelay:ItemScore(healing,"shadow"),104.06)
  for _, pair in ipairs({
    {{[sp]=84},{[heal]=260},274.45,92.06},
    {{[heal]=250},{[sp]=96},264.45,104.06},
    {{[sp]=19},{[heal]=260,[sp]=96},274.45,104.06},
  }) do
    modern[healing], stats[healing] = pair[1], pair[2]
    for i=1,2 do
      near(QuestRelay:ItemScore(healing,"holy"),pair[3])
      near(QuestRelay:ItemScore(healing,"shadow"),pair[4])
      modern[healing], stats[healing] = stats[healing], modern[healing]
    end
  end
  local variant = "item:22631:8211:0:0:0:0:0:0:60:0:0:0:1:42"
  kinds[variant], levels[variant], modern[variant] = "INVTYPE_2HWEAPON", 90, {[combined]=55}
  near(QuestRelay:ItemScore(variant,"holy"),55)
  gear[16] = nil
end
do
  -- Gauntlets of the Sea give 18 damage and 6 healing. Healing Power
  -- adds 12 and 35. The combined result can be 30 power and 11 healing.
  local gloves = "item:8346:2617:::::::60"
  kinds[gloves], levels[gloves] = "INVTYPE_HAND", 46
  -- The two sources can each report their own shared amount, 6 + 12.
  -- The complete reader must agree with both visible remainders.
  local secret = {}
  function issecretvalue(value) return value == secret end
  gear[10] = item(8346,"INVTYPE_HAND",46)
  for _,partial in ipairs({{[sp]=12},{[heal]=23},{[sp]=12,[heal]=23}}) do
    partial[combined] = secret
    modern[gloves], stats[gloves] = partial,{[sp]=30,[heal]=41}
    for i=1,2 do
      near(QuestRelay:ItemUpgrade(gloves,"holy",10),35)
      near(QuestRelay:ItemUpgrade(gloves,"shadow",10),12)
      modern[gloves],stats[gloves]=stats[gloves],modern[gloves]
    end
  end
  gear[10], issecretvalue = nil, nil
  for _,other in ipairs({{[combined]=30},{[sp]=30,[heal]=41},{[combined]=30,[heal]=11}}) do
    modern[gloves], stats[gloves] = {[heal]=11},other
    for i=1,2 do
      near(QuestRelay:ItemScore(gloves,"holy"),41)
      near(QuestRelay:ItemScore(gloves,"shadow"),30)
      modern[gloves],stats[gloves]=stats[gloves],modern[gloves]
    end
  end
end
-- A single reader can also expose two genuinely additive bonuses.
do
  local gloves = item(8346,"INVTYPE_HAND",46)
  for _, partial in ipairs({{[sp]=12},{[heal]=6}}) do
    modern[gloves], stats[gloves] = {[combined]=6}, partial
    for i=1,2 do
      near(QuestRelay:ItemScore(gloves,"shadow"),18)
      near(QuestRelay:ItemScore(gloves,"holy"),6)
      modern[gloves], stats[gloves] = stats[gloves], modern[gloves]
    end
  end
end
do
  -- Prophetic Aura grants 24 healing, 10 Stamina and 4 MP5. Losing the
  -- MP5 changes which helm wins by 2.4 points for Holy.
  local band = "item:13390:2590"
  local halo = item(280918,"INVTYPE_HEAD",70)
  kinds[band], levels[band], gear[1] = "INVTYPE_HEAD",61,band
  local sta, mp5 = "ITEM_MOD_STAMINA_SHORT","ITEM_MOD_MANA_REGENERATION_SHORT"
  for _,read in ipairs({{}, {[heal]=24}, {[sta]=10}, {[sta]=20,[mp5]=4,[sp]=15,[heal]=39}}) do
    modern[band] = read
    near(QuestRelay:ItemUpgrade(halo,"holy",1),-0.30)
    assert(QuestRelay:ItemDeltas(halo,1):find("+2 Stamina",1,true))
  end
  gear[1] = nil
end
local staff = item(22631,"INVTYPE_2HWEAPON",90)
for _,key in ipairs({sp,heal}) do
  modern[staff], stats[staff] = {[combined]=120,[key]=0}, {[sp]=120,[heal]=300}
  for i=1,2 do
    near(QuestRelay:ItemScore(staff,"holy"),300+28*0.35+27*0.3)
    near(QuestRelay:ItemScore(staff,"shadow"),120+28*0.26)
    modern[staff],stats[staff] = stats[staff],modern[staff]
  end
end
modern[staff],stats[staff] = {[combined]=0,[sp]=0,[heal]=0, ITEM_MOD_INTELLECT_SHORT=0}, nil
near(QuestRelay:ItemScore(staff,"holy"),300+28*0.35+27*0.3)
modern[staff], stats[staff] = {[heal]=120}, {[sp]=120,[heal]=300}
near(QuestRelay:ItemScore(staff,"holy"),300+28*0.35+27*0.3)
stats[staff] = nil
modern[staff] = {[heal]=180}
near(QuestRelay:ItemScore(staff,"holy"),300+28*0.35+27*0.3)
modern[staff], stats[staff] = {[heal]=180}, {[combined]=120}
near(QuestRelay:ItemScore(staff,"holy"),300+28*0.35+27*0.3)
stats[staff] = nil
modern[staff] = {[combined]=120,[heal]=180}
near(QuestRelay:ItemScore(staff,"holy"),300+28*0.35+27*0.3)
near(QuestRelay:ItemScore(staff,"shadow"),120+28*0.26)
-- A partial reading of Atiesh's shared 120 still leaves 180 healing.
modern[staff] = {[combined]=120}
near(QuestRelay:ItemScore(staff,"holy"),300+28*0.35+27*0.3)
near(QuestRelay:ItemScore(staff,"shadow"),120+28*0.26)
-- Both readers agree on the shared amount. A separately reported live
-- healing bonus takes precedence over the base item's 180.
for _,partial in ipairs({{[heal]=320},{[sp]=128}}) do
  stats[staff] = partial
  for i=1,2 do
    near(QuestRelay:ItemScore(staff,"holy"),(partial[heal] or 300)+28*0.35+27*0.3)
    near(QuestRelay:ItemScore(staff,"shadow"),(partial[sp] or 120)+28*0.26)
    modern[staff],stats[staff] = stats[staff],modern[staff]
  end
end
stats[staff] = {[sp]=120,[heal]=320}
near(QuestRelay:ItemScore(staff,"holy"),320+28*0.35+27*0.3)
near(QuestRelay:ItemScore(staff,"shadow"),120+28*0.26)
stats[staff] = {[combined]=120,[heal]=200}
near(QuestRelay:ItemScore(staff,"holy"),320+28*0.35+27*0.3)
near(QuestRelay:ItemScore(staff,"shadow"),120+28*0.26)
modern[staff][heal] = 190
near(QuestRelay:ItemScore(staff,"holy"),310+28*0.35+27*0.3)
modern[staff], stats[staff] = {[combined]=120}, {[combined]=100,[heal]=200}
near(QuestRelay:ItemScore(staff,"holy"),300+28*0.35+27*0.3)
-- One reader has only damage, the other only shared power. Neither
-- reports Atiesh's extra healing, which makes it an upgrade over Benediction.
gear[16] = item(18608,"INVTYPE_2HWEAPON",75)
modern[staff], stats[staff] = {[sp]=120}, {[combined]=120}
for i=1,2 do
  near(QuestRelay:ItemUpgrade(staff,"holy"),108.45)
  near(QuestRelay:ItemScore(staff,"shadow"),120+28*0.26)
  modern[staff], stats[staff] = stats[staff], modern[staff]
end
gear[16] = nil
stats[staff][heal] = 200
near(QuestRelay:ItemScore(staff,"holy"),320+28*0.35+27*0.3)
modern[staff][heal] = 310
near(QuestRelay:ItemScore(staff,"holy"),310+28*0.35+27*0.3)
stats[staff] = nil
class = "MAGE"
stats[cold] = {ITEM_MOD_FROST_DAMAGE_DONE_SHORT=13}
modern[cold] = {ITEM_MOD_SPELL_DAMAGE_DONE_FROST_SHORT=16}
near(QuestRelay:ItemScore(cold,"frost"),16)
class = "WARRIOR"
modern[talisman] = {ITEM_MOD_FIRE_RESISTANCE_SHORT=30}
stats[talisman] = {RESISTANCE2_NAME=20}
near(protection(talisman)-ordinary,30*5000/(8*63+19)*0.115)

-- Numeric keys observed in Forever's stat and tooltip scans must still
-- work on a link with no matching base row. Override only the selected target.
local plate = item(22197,"INVTYPE_WAIST",69)
modern[plate] = {ITEM_MOD_SPELL_RESISTANCE_ALL_SCHOOLS_SHORT=5}
near(protection(plate),5*5000/(8*63+19)*0.115)
QuestRelayDB.settings.gearResistance = 0
local mace = item(21407,"INVTYPE_WEAPONMAINHAND",71)
modern[mace] = {ITEM_MOD_MELEE_ATTACK_POWER_SHORT=140,ITEM_MOD_DAMAGE_PER_SECOND_SHORT=24.2308}
class = "DRUID"
near(QuestRelay:ItemScore(mace,"feral"),24.2308*2.1684497515228793+140*0.24484098279105812)
class = "HUNTER"
local tigerbane = item(1465,"INVTYPE_WEAPON",38)
modern[tigerbane] = {ITEM_MOD_ATTACK_POWER_SHORT=10,ITEM_MOD_ATTACK_POWER_VS_BEAST_SHORT=12}
QuestRelayDB.settings.gearTarget = 1
near(QuestRelay:ItemScore(tigerbane,"survival"),22*0.34)
modern[tigerbane] = {ITEM_MOD_ATTACK_POWER_SHORT=10,ITEM_MOD_RANGED_ATTACK_POWER_SHORT=10}
near(QuestRelay:ItemScore(tigerbane,"survival"),19*0.34)
stats[tigerbane], modern[tigerbane] = modern[tigerbane], {ITEM_MOD_ATTACK_POWER_SHORT=12}
near(QuestRelay:ItemScore(tigerbane,"survival"),21*0.34)
QuestRelayDB.settings.gearTarget = 2
near(QuestRelay:ItemScore(tigerbane,"survival"),12*0.34)
local ghara = item(278504,"INVTYPE_NECK",76)
modern[ghara] = {ITEM_MOD_ATTACK_POWER_VS_UNDEAD_SHORT=51, ITEM_MOD_SPELL_DAMAGE_VS_UNDEAD_SHORT=30}
QuestRelayDB.settings.gearTarget = 8
near(QuestRelay:ItemScore(ghara,"survival"),51*0.34)
class = "PRIEST"
near(QuestRelay:ItemScore(ghara,"shadow"),30)
near(QuestRelay:ItemScore(ghara,"holy"),0)
QuestRelayDB.settings.gearTarget = 0
near(QuestRelay:ItemScore(ghara,"shadow"),0)

do
  -- Gharalis' Nightmare has an effects record but no unconditional
  -- stats. The necklace enchant still grants 6 Spell Power.
  local neck = "item:278504:8218:::::::60"
  local alternative = item(281321,"INVTYPE_NECK",32)
  kinds[neck], levels[neck], gear[2] = "INVTYPE_NECK", 75, neck
  for _, readings in ipairs({{}, {modern[ghara]}, {nil,modern[ghara]},
      {{[combined]=6}}, {modern[ghara],{[combined]=6}}, {{[sp]=6,[heal]=6}}}) do
    modern[neck], stats[neck] = readings[1], readings[2]
    QuestRelayDB.settings.gearTarget = 0
    near(QuestRelay:ItemUpgrade(alternative,"holy",2),-3)
    near(QuestRelay:ItemScore(neck,"shadow"),6)
    QuestRelayDB.settings.gearTarget = 8
    near(QuestRelay:ItemScore(neck,"shadow"),36)
    near(QuestRelay:ItemScore(neck,"holy"),6)
  end
  QuestRelayDB.settings.gearTarget = 0
  gear[2], modern[neck], stats[neck] = nil, {[combined]=9}, nil
  near(QuestRelay:ItemScore(neck,"holy"),9)
  levels[neck], modern[neck] = 76, {}
  near(QuestRelay:ItemScore(neck,"holy"),0)
end

class = "WARRIOR"
do
  local boots = item(273646,"INVTYPE_FEET",27)
  gear[8] = item(2149,"INVTYPE_FEET",27)
  for _, armor in ipairs({43,143,-100,50}) do
    modern[boots] = {RESISTANCE0_NAME=armor}
    near(QuestRelay:ItemUpgrade(boots,"protection",8),armor==50 and -0.15 or -0.64)
  end
  local kit = "item:273646:8481"
  kinds[kit],levels[kit] = "INVTYPE_FEET",27
  for _, armor in ipairs({43,143,-100,-84,159,16,59}) do
    modern[kit] = {RESISTANCE0_NAME=armor}
    near(QuestRelay:ItemUpgrade(kit,"protection",8),2.78)
    assert(QuestRelay:ItemDeltas(kit,8):find("-64 Armor",1,true))
  end
  for _,partial in ipairs({-100,-84,143,159}) do
    modern[kit],stats[kit] = {RESISTANCE0_NAME=partial},{RESISTANCE0_NAME=59}
    near(QuestRelay:ItemUpgrade(kit,"protection",8),2.78)
    modern[kit],stats[kit] = stats[kit],modern[kit]
    near(QuestRelay:ItemUpgrade(kit,"protection",8),2.78)
  end
  stats[kit] = nil
  gear[8] = nil
end
do
  -- The Immovable Object with Greater Stamina. The enchant changes the
  -- live total but leaves the shield's intrinsic block intact.
  local shield = "item:19321:1886:::::::60"
  kinds[shield], levels[shield] = "INVTYPE_SHIELD", 60
  for _, block in ipairs({25,66,41}) do
    modern[shield] = {ITEM_MOD_STAMINA_SHORT=23, ITEM_MOD_BLOCK_VALUE_SHORT=block}
    near(protection(shield),23*1.15+2291*0.07+66*0.74)
  end
  local candidate = item(18673,"INVTYPE_SHIELD",60)
  gear[17] = item(18696,"INVTYPE_SHIELD",62)
  modern[candidate],stats[candidate] = {ITEM_MOD_BLOCK_VALUE_SHORT=38},{ITEM_MOD_BLOCK_VALUE_SHORT=50}
  for i=1,2 do
    near(QuestRelay:ItemUpgrade(candidate,"protection",17),-4.16)
    modern[candidate],stats[candidate] = stats[candidate],modern[candidate]
  end
  gear[17] = nil
  local hidden={}
  function issecretvalue(value) return value==hidden end
  modern[shield]={ITEM_MOD_BLOCK_VALUE_SHORT=hidden}
  near(protection(shield),23*1.15+2291*0.07+66*0.74)
  local fixed = item(12602,"INVTYPE_SHIELD",QuestRelay.ForeverGear[12602].level)
  local normal = assert(protection(fixed))
  modern[fixed]={ITEM_MOD_BLOCK_VALUE_SHORT=hidden}
  near(protection(fixed),normal)
  local roll="item:7495:0:0:0:0:0:12718"
  modern[roll]={ITEM_MOD_BLOCK_VALUE_SHORT=hidden}
  assert(not protection(roll),"the intrinsic block cannot stand in for a hidden random bonus")
  issecretvalue=nil
  -- A rolled shield can report intrinsic, bonus or total Block.
  gear[17] = roll
  for _, reads in ipairs({{23,3},{20,3},{20,23},{nil,23},{nil,3}}) do
    modern[roll] = reads[1] and {ITEM_MOD_BLOCK_VALUE_SHORT=reads[1]}
    stats[roll] = {ITEM_MOD_BLOCK_VALUE_SHORT=reads[2],RESISTANCE0_NAME=1380,
      ITEM_MOD_STAMINA_SHORT=7,ITEM_MOD_DEFENSE_SKILL_RATING_SHORT=1}
    for i=1,2 do
      near(QuestRelay:ItemUpgrade(item(4129,"INVTYPE_SHIELD",44),"protection",17),1)
      modern[roll], stats[roll] = stats[roll], modern[roll]
    end
  end
  gear[17] = nil
  modern[shield]={ITEM_MOD_STAMINA_SHORT=23,ITEM_MOD_BLOCK_VALUE_SHORT=66}
  -- A positive random property and a bonus list must both exclude the base.
  for _, link in ipairs({"item:19321:1886:::::17::60","item:19321:1886:::::::60::::1:999"}) do
    kinds[link], levels[link], modern[link] = "INVTYPE_SHIELD", 60, modern[shield]
    near(protection(link),23*1.15+66*0.74)
  end
end
for _, link in ipairs({force, "item:11810::::::::60::::1:9999"}) do
  kinds[link], levels[link] = "INVTYPE_TRINKET", link==force and 61 or 60
  stats[link] = {ITEM_MOD_DEFENSE_SKILL_RATING_SHORT=4}
  near(protection(link),4*0.32)
end
for _, level in ipairs({0,false}) do
  levels[force] = level or nil
  near(protection(force),4*0.32)
end
levels[force] = 60
print("Gear inputs: native priority, spell, resistance, feral, enemy and variant bonuses passed")

-- Unknown weapons may have only a speed line until the next frame.
local weapon = item(999989,"INVTYPE_WEAPON",60)
stats[weapon] = {ITEM_MOD_DAMAGE_PER_SECOND_SHORT=40}
modern[weapon] = {ITEM_MOD_DAMAGE_PER_SECOND_SHORT=0}
near(QuestRelay:ItemScore(weapon,"fury"),40*12.59)
stats[weapon], modern[weapon] = nil, nil
local frame, tries = 1, 0
function GetTime() return frame end
C_TooltipInfo = {GetHyperlink=function()
  tries = tries+1
  return {lines={{leftText=frame==1 and "Loading" or "80 - 120 Damage", rightText="Speed 2.50"}}}
end}
assert(not QuestRelay:ItemScore(weapon,"fury"))
assert(not QuestRelay:ItemScore(weapon,"arms"))
assert(tries==1, "share the incomplete scan for one frame")
frame = 2
near(QuestRelay:ItemScore(weapon,"fury"),40*(5.17+1.95*2.5)-47.88*0.3)
assert(select(4,QuestRelay:ItemUpgrade(weapon,"fury",16)), "tooltip DPS alone cannot decide a reward")
stats[weapon]={}
assert(QuestRelay:ItemUpgrade(weapon,"fury",16),"a confirmed empty table permits tooltip DPS")
frame = 3
near(QuestRelay:ItemScore(weapon,"arms"),40*(5.23+3.61*2.5)-126.1*0.3)
assert(tries==2, "cache the completed weapon reading")
local pendingSpeed = item(999980,"INVTYPE_WEAPON",60)
stats[pendingSpeed] = {ITEM_MOD_DAMAGE_PER_SECOND_SHORT=40}
function C_TooltipInfo.GetHyperlink()
  return {id=999980,lines={{leftText="80 - 120 Damage",rightText=frame==4 and "Speed 2.50" or ""}}}
end
local uncertain,_,_,waiting = QuestRelay:ItemUpgrade(pendingSpeed,"fury",16)
assert(not uncertain and waiting,"known weapon DPS alone is insufficient while the swing speed is loading")
frame = 4
near(QuestRelay:ItemUpgrade(pendingSpeed,"fury",16),40*(5.17+1.95*2.5)-47.88*0.3)
GetTime, C_TooltipInfo = nil, nil

-- Knowing an item level does not mean the client has returned its stats.
-- A missing worn item must not turn a downgrade into a free upgrade.
local uncached = item(999990,"INVTYPE_FINGER",50)
gear[11] = uncached
local gain,_,_,pending = QuestRelay:ItemUpgrade(ring,"protection",11)
assert(not gain and pending, "the worn ring's stat table is not available yet")
stats[uncached] = {}
near(QuestRelay:ItemUpgrade(ring,"protection",11),1.28)
stats[uncached] = {ITEM_MOD_STAMINA_SHORT=10}
near(QuestRelay:ItemUpgrade(ring,"protection",11),1.28-11.5)
local secret = {}
function issecretvalue(value) return value == secret end
do
  -- A restricted alternate representation must not hide a complete read.
  class = "PRIEST"
  modern[power], stats[power] = {[combined]=39}, {[sp]=secret,[heal]=secret}
  near(QuestRelay:ItemUpgrade(power,"holy",12),39)
  assert(QuestRelay:ItemDeltas(power,12)=="+39 Spell Power")
  modern[power], stats[power] = {[combined]=secret}, {[sp]=37,[heal]=35}
  near(QuestRelay:ItemScore(power,"shadow"),37)
  near(QuestRelay:ItemScore(power,"holy"),35)
  levels[power], stats[power] = 67, {[sp]=37}
  assert(not QuestRelay:ItemScore(power,"holy"),"one channel cannot replace hidden Spell Power on a variant")
  levels[power] = 66
  modern[power], stats[power] = {[sp]=secret,[heal]=secret}, {[combined]=39}
  near(QuestRelay:ItemScore(power,"holy"),39)
  stats[power] = nil
  near(QuestRelay:ItemScore(power,"holy"),33)
  -- In the same reader, extra healing on top of Spell Power is additive.
  modern[power] = {[combined]=39,[heal]=secret}
  assert(not QuestRelay:ItemScore(power,"holy"),"wait for hidden additional healing")
  local necklace = "item:23058:8218:::::::60"
  levels[necklace], kinds[necklace] = 92, "INVTYPE_NECK"
  modern[necklace], stats[necklace] = {[combined]=secret,[heal]=secret}, {[sp]=6,[heal]=76}
  for i=1,2 do
    near(QuestRelay:ItemScore(necklace,"holy"),79.6)
    modern[necklace], stats[necklace] = stats[necklace], modern[necklace]
  end
  for _, partial in ipairs({{[heal]=180},{[sp]=120,[heal]=180},{[sp]=120,[heal]=120},
      {[sp]=secret,[heal]=300}}) do
    modern[staff], stats[staff] = partial, {[combined]=120,[heal]=secret}
    for i=1,2 do
      near(QuestRelay:ItemScore(staff,"holy"),300+28*0.35+27*0.3)
      near(QuestRelay:ItemScore(staff,"shadow"),120+28*0.26)
      modern[staff], stats[staff] = stats[staff], modern[staff]
    end
  end
  -- The split totals on Priest Atiesh account for the same 120 shared
  -- Spell Power and 180 extra healing, regardless of which reader has them.
  modern[staff], stats[staff] = {[combined]=secret,[heal]=180}, {[sp]=120,[heal]=300}
  for i=1,2 do
    near(QuestRelay:ItemScore(staff,"holy"),300+28*0.35+27*0.3)
    near(QuestRelay:ItemScore(staff,"shadow"),120+28*0.26)
    modern[staff], stats[staff] = stats[staff], modern[staff]
  end
  stats[staff][heal] = 310
  assert(not QuestRelay:ItemScore(staff,"holy"),"inconsistent totals cannot explain hidden Spell Power")
  stats[staff][heal] = nil
  assert(not QuestRelay:ItemScore(staff,"holy"),"a single total cannot confirm hidden Spell Power")
  stats[staff] = {[combined]=120}
  near(QuestRelay:ItemScore(staff,"holy"),300+28*0.35+27*0.3)
  local enchanted = "item:22631:8211:::::::60"
  local augur, blessed = "item:21275:8211", "item:18608:2505"
  kinds[augur],levels[augur] = "INVTYPE_2HWEAPON",79
  kinds[blessed],levels[blessed] = "INVTYPE_2HWEAPON",75
  gear[16] = augur
  for _,part in ipairs({{[combined]=secret,[heal]=231},{[combined]=secret,[sp]=65,[heal]=231}}) do
    modern[blessed],stats[blessed] = part,{[combined]=65}
    for i=1,2 do
      near(QuestRelay:ItemUpgrade(blessed,"holy"),-10.95)
      modern[blessed],stats[blessed] = stats[blessed],modern[blessed]
    end
  end
  local mighty = "item:22631:8212:::::::60"
  gear[16] = enchanted
  modern[enchanted], stats[enchanted] = {[combined]=secret,[heal]=300},{[combined]=120}
  for i=1,2 do
    near(QuestRelay:ItemUpgrade(mighty,"holy"),45)
    modern[enchanted], stats[enchanted] = stats[enchanted], modern[enchanted]
  end
  gear[16] = nil
  for _, link in ipairs({staff,enchanted}) do
    local bonus = link==staff and 0 or 55
    gear[16] = item(18608,"INVTYPE_2HWEAPON",75)
    local partials = {{[combined]=secret,[heal]=secret},{[combined]=120+bonus,[heal]=secret}}
    if bonus > 0 then
      partials[#partials+1] = {[combined]=secret,[sp]=120,[heal]=secret}
      partials[#partials+1] = {[combined]=secret,[heal]=300}
      partials[#partials+1] = {[combined]=bonus,[sp]=120,[heal]=secret}
    end
    for _, partial in ipairs(partials) do
      modern[link], stats[link] = partial, {[sp]=120+bonus,[heal]=300+bonus}
      for i=1,2 do
        near(QuestRelay:ItemUpgrade(link,"holy"),108.45+bonus)
        near(QuestRelay:ItemScore(link,"shadow"),120+bonus+28*0.26)
        modern[link], stats[link] = stats[link], modern[link]
      end
    end
    gear[16] = nil
    for _,powerRead in ipairs({false,secret,bonus}) do
      modern[link], stats[link] = {[combined]=powerRead or nil,[heal]=180}, {[sp]=120+bonus,[heal]=300+bonus}
      for i=1,2 do
        near(QuestRelay:ItemScore(link,"holy"),300+bonus+28*0.35+27*0.3)
        near(QuestRelay:ItemScore(link,"shadow"),120+bonus+28*0.26)
        modern[link],stats[link]=stats[link],modern[link]
      end
    end
  end
  modern[staff], stats[staff] = nil, nil
  modern[power], class = nil, "WARRIOR"
end
do
  -- Only a matching item level or a second native reading can supply a
  -- hidden bonus against the selected enemy. Other enemies are irrelevant.
  local apVs, spVs = "ITEM_MOD_ATTACK_POWER_VS_UNDEAD_SHORT", "ITEM_MOD_SPELL_DAMAGE_VS_UNDEAD_SHORT"
  class, QuestRelayDB.settings.gearTarget = "HUNTER", 8
  modern[ghara] = {[apVs]=secret, [spVs]=30}
  local change,_,_,waiting = QuestRelay:ItemUpgrade(ghara,"survival",2)
  assert(not change and waiting, "missing Undead Attack Power cannot be counted as zero")
  gear[2] = locket
  assert(not QuestRelay:ItemDeltas(ghara,2), "a pending replacement must not show the loss of every worn stat")
  gear[2] = nil
  stats[ghara] = {[apVs]=51}
  near(QuestRelay:ItemUpgrade(ghara,"survival",2),51*0.34)
  modern[ghara] = {ITEM_MOD_ATTACK_POWER_SHORT=secret}
  assert(not QuestRelay:ItemScore(ghara,"survival"), "Undead Attack Power cannot replace hidden base AP")
  class, stats[ghara], modern[ghara] = "PRIEST", nil, {[apVs]=51,[spVs]=secret}
  assert(not QuestRelay:ItemScore(ghara,"shadow"), "missing Undead Spell Damage cannot be counted as zero")
  QuestRelayDB.settings.gearTarget = 2
  near(QuestRelay:ItemScore(ghara,"shadow"),0)
  QuestRelayDB.settings.gearTarget, levels[ghara] = 8, 75
  near(QuestRelay:ItemScore(ghara,"shadow"),30)
  modern[ghara] = {[apVs]=secret, [spVs]=secret}
  class = "HUNTER"
  near(QuestRelay:ItemScore(ghara,"survival"),51*0.34)
  class, QuestRelayDB.settings.gearTarget = "WARRIOR", 0
end
-- Hidden aliases have to wait just like the corresponding canonical stat.
modern[uncached] = {ITEM_MOD_DEFENSE_RATING_SHORT=secret}
gain,_,_,pending = QuestRelay:ItemUpgrade(ring,"protection",11)
assert(not gain and pending, "do not ignore hidden Defense reported under an alias")
stats[uncached].ITEM_MOD_DEFENSE_SKILL_RATING_SHORT = 3
near(QuestRelay:ItemUpgrade(ring,"protection",11),1.28-11.5-3*0.32)
stats[uncached].ITEM_MOD_DEFENSE_SKILL_RATING_SHORT = nil
modern[uncached] = {ITEM_MOD_FROST_DAMAGE_DONE_SHORT=secret}
class = "MAGE"
assert(not QuestRelay:ItemScore(uncached,"frost"), "a hidden Frost Damage alias is not a zero")
stats[uncached].ITEM_MOD_SPELL_DAMAGE_DONE_FROST_SHORT = 13
near(QuestRelay:ItemScore(uncached,"frost"),13)
stats[uncached].ITEM_MOD_SPELL_DAMAGE_DONE_FROST_SHORT = nil
class = "WARRIOR"
modern[uncached] = {ITEM_MOD_STAMINA_SHORT=secret}
modern[ring] = {ITEM_MOD_DEFENSE_SKILL_RATING_SHORT=secret}
near(QuestRelay:ItemUpgrade(ring,"protection",11),1.28-11.5)
stats[uncached] = {ITEM_MOD_STRENGTH_SHORT=1}
gain,_,_,pending = QuestRelay:ItemUpgrade(ring,"protection",11)
assert(not gain and pending, "do not compare a partial reading without the hidden Stamina")
modern[uncached] = secret
near(QuestRelay:ItemUpgrade(ring,"protection",11),1.28-0.62)
modern[uncached] = nil
function C_Item.GetItemInfo() error("item cache unavailable") end
near(QuestRelay:ItemUpgrade(ring,"protection",11),1.28-0.62)
GetItemInfo = nil
gain,_,_,pending = QuestRelay:ItemUpgrade(ring,"protection",11)
assert(not gain and pending, "wait for item details when no reader is available")
function C_Item.GetItemInfo(link)
  return link, link, 3, secret, nil, nil, nil, nil, kinds[link]
end
gain,_,_,pending = QuestRelay:ItemUpgrade(ring,"protection",11)
assert(not gain and pending, "a restricted level cannot confirm the base item")
print("Gear inputs: pending reads, real zeroes and restricted stats passed")

-- Class-specific registrations live outside the common WoWSims set files.
gear, C_Item, QuestRelayDB.settings = {}, {}, {}
function GetItemInfo(link) return link, link, 4, levels[link], nil, nil, nil, nil, kinds[link] end
local function piece(id, kind) return item(id, "INVTYPE_"..kind, catalog[id].level) end
local bonuses = QuestRelay.ForeverSetBonuses
assert(bonuses[124][5].expertise==20 and bonuses[124][5].fixedExpertise==2)
for _,id in ipairs({273916,273917,273918,273919,280937,280938,280939,280940,280941,280942}) do
  assert(QuestRelay.ForeverGearEffects[id].set==2108, "Justice Battleplate piece "..id)
end
assert(not bonuses[2108][4].fixedExpertise and not bonuses[2108][3] and not bonuses[2108][5])
class = "PALADIN"
local tank = QuestRelay.ForeverPresets["PALADIN.protection"]
gear[17] = piece(19321,"SHIELD") -- the shoulder comparison includes Block Value
gear[1] = piece(280937,"HEAD")
local gloves = piece(273917,"HAND")
near(QuestRelay:ItemUpgrade(gloves,"protection",10)-protection(gloves),7*tank.def)
gear[10], gear[5] = gloves, piece(280941,"CHEST")
local shoulders = piece(280942,"SHOULDER")
near(QuestRelay:ItemUpgrade(shoulders,"protection",3)-protection(shoulders),12*tank.expertise)
gear[3] = shoulders
local replacement = item(999970,"INVTYPE_SHOULDER",70)
stats[replacement] = {}
near(QuestRelay:ItemUpgrade(replacement,"protection",3),-protection(shoulders)-12*tank.expertise)

class, gear = "MAGE", {[1]=piece(280455,"HEAD"),[5]=piece(280450,"CHEST"),[3]=piece(280454,"SHOULDER")}
local manaGloves = piece(280451,"HAND")
for _,target in ipairs({2,4}) do
  QuestRelayDB.settings.gearTarget = target
  near(QuestRelay:ItemUpgrade(manaGloves,"fire",10)-QuestRelay:ItemScore(manaGloves,"fire"),
    14+(target==4 and 21 or 0))
end
class, gear = "WARRIOR", {[1]=piece(280904,"HEAD")}
local gloryBoots = piece(280900,"FEET")
near(QuestRelay:ItemUpgrade(gloryBoots,"fury",8)-QuestRelay:ItemScore(gloryBoots,"fury"),10*1.76)
gear[5], gear[8] = piece(280902,"CHEST"), gloryBoots
local gloryGloves = piece(280899,"HAND")
for _,target in ipairs({4,6}) do
  QuestRelayDB.settings.gearTarget = target
  near(QuestRelay:ItemUpgrade(gloryGloves,"fury",10)-QuestRelay:ItemScore(gloryGloves,"fury"),
    24+(target==6 and 36 or 0))
end
assert(bonuses[479][2].mp5==4 and bonuses[480][2].heal==22 and bonuses[482][2].power==12)
assert(bonuses[344][2].power==23 and bonuses[389][2].sta==20 and bonuses[389][6].power==23)
assert(bonuses[539][2].heal==44 and bonuses[2076][6].sp==15)
print("Gear sets: Justice, Deathbone, Manaflare, Glory, Zul'Gurub and PvP thresholds passed")

-- Display net damage and healing, including shared Spell Power on either
-- side of the swap. Collapse equal changes to one line.
class, gear, QuestRelayDB.settings = "PRIEST", {[11]=piece(274746,"FINGER")}, {}
stats[power] = nil
assert(QuestRelay:ItemDeltas(power,11)=="+27 Spell Damage, +15 Spell Healing")
gear[11] = piece(7553,"FINGER")
stats[gear[11]] = {[heal]=13,[sp]=13}
assert(QuestRelay:ItemDeltas(power,11)=="+20 Spell Power")
stats[gear[11]] = {[combined]=13,[heal]=20}
assert(QuestRelay:ItemDeltas(power,11)=="+20 Spell Damage")
class, gear = "MAGE", {[1]=piece(280455,"HEAD"),[5]=piece(280450,"CHEST"),[3]=piece(280454,"SHOULDER")}
local manaBoots = piece(280452,"FEET")
QuestRelayDB.settings.gearTarget = 4
assert(QuestRelay:ItemDeltas(manaBoots,8)=="+16 Stamina, +13 Intellect, +63 Spell Damage, +42 Spell Healing, +74 Armor, +8 Nature Resistance")
gear[8] = manaBoots
local plainBoots = item(999971,"INVTYPE_FEET",70)
stats[plainBoots] = {}
assert(QuestRelay:ItemDeltas(plainBoots,8)=="-16 Stamina, -13 Intellect, -63 Spell Damage, -42 Spell Healing, -74 Armor, -8 Nature Resistance")

-- Glass Shooter gives both attacks 12 AP. The Mithril Heavy-bore Rifle's
-- 14 ranged AP adds only two points to the Hunter's shots.
class, gear = "HUNTER", {[18]=piece(9456,"RANGEDRIGHT")}
local rifle = piece(10510,"RANGEDRIGHT")
assert(QuestRelay:ItemDeltas(rifle,18)=="-12 Melee Attack Power, +2 Ranged Attack Power, +2.2 DPS")
gear[18] = piece(13138,"RANGEDRIGHT")
assert(QuestRelay:ItemDeltas(rifle,18)=="-14 Melee Attack Power, -2.1 DPS")
print("Gear changes: net spell, conditional set and ranged attack stats passed")
