-- Real item comparisons that can change reward selection. Exercise the public
-- scoring paths with only the inventory and game API supplied by this fixture.
local folder = arg and arg[1] or "addon/QuestRelay_Guide/"
local class, worn, info, stats, rewards, rating
QuestRelay, QuestRelayDB, SlashCmdList = {}, {settings={}}, {}
function GetBuildInfo() return "", "", "", 16001 end
function UnitClass() return class, class end
function GetInventoryItemLink(_, slot) return worn[slot] end
function GetQuestItemLink(_, index) return rewards[index] end
function GetItemInfo(link)
  if info[link] then return link, link, 3, info[link][2], nil, nil, nil, nil, info[link][1] end
end
function GetItemStats(link) return stats[link] end
function GetCombatRating(index) return rating[index] or 0 end
function GetCombatRatingBonus(index) return GetCombatRating(index)/10 end
local tooltipHook
GameTooltip = {HookScript=function(_, _, callback) tooltipHook=callback end}
dofile(folder.."GearData.lua")
dofile(folder.."Gear.lua")
dofile(folder.."Commands.lua")

local function item(id, slot, values, level)
  local link = "item:"..id
  info[link] = {"INVTYPE_"..slot, level or (QuestRelay.ForeverGear[id] or QuestRelay.ForeverGearEffects[id]).level}
  stats[link] = values
  return link
end
local function near(value, expected)
  assert(value and math.abs(value - expected) < 0.0002, tostring(value).." expected "..expected)
end
local failed, total = 0, 0
local function check(name, role, test)
  total = total + 1
  class, worn, info, stats, rewards, rating = role, {}, {}, {}, {}, {}
  QuestRelayDB.settings = {}
  local ok, reason = pcall(test)
  if not ok then print(name, reason) failed = failed + 1 end
end

check("Red Silk Bandanas", "ROGUE", function()
  worn[16], worn[17] = item(2908,"WEAPONMAINHAND"), item(2225,"WEAPON")
  rewards = {item(2074,"WEAPON"), item(2089,"WEAPON")}
  near(QuestRelay:ItemUpgrade(rewards[2],"combat",16),-8.796346)
  near(QuestRelay:ItemUpgrade(rewards[2],"combat",17),13.856046)
  near(QuestRelay:ItemUpgrade(rewards[2],"combat"),13.856046)
  assert(QuestRelay:BestUpgrade(2,"combat")==1)
  local label
  QuestRelay:RewardMark({questRelayMark={SetText=function(_,v) label=v end}}, rewards[2],"combat")
  assert(label:find("+95%",1,true), label)
  QuestRelay:SetActiveSpec("combat")
  GameTooltip = {GetItem=function() return "Scrimshaw Dagger",rewards[2] end}
  function QuestRelay:Print(text) label=text end
  SlashCmdList.QUESTRELAY("gear")
  assert(label:find("28.506",1,true) and label:find("Off hand",1,true), label)
end)
check("Unknown occupied weapon type", "WARRIOR", function()
  worn[16] = "item:19323"
  rewards = {item(11862,"FINGER"),item(11863,"WEAPONOFFHAND"),item(11864,"2HWEAPON")}
  local pick, pending = QuestRelay:BestUpgrade(3,"fury")
  assert(not pick and pending)
  stats[worn[16]] = {ITEM_MOD_STRENGTH_SHORT=17}
  assert(not QuestRelay:ItemUpgrade(rewards[3],"fury"))
end)
check("Bone-Bladed Weapons", "WARRIOR", function()
  worn[16] = item(19323,"2HWEAPON")
  rewards = {item(11862,"FINGER"),item(11863,"WEAPONOFFHAND"),item(11864,"2HWEAPON")}
  assert(QuestRelay:BestUpgrade(3,"fury")==1)
  assert(not QuestRelay:ItemUpgrade(item(15466,"SHIELD"),"protection"))
  assert(not QuestRelay:ItemUpgrade(rewards[2],"fury",17))
end)
check("Bronze Dragonflight signets", "WARRIOR", function()
  worn[11], worn[12], rating[6] = item(21205,"FINGER"),item(11862,"FINGER"),10
  local ring = item(21200,"FINGER")
  near(QuestRelay:ItemUpgrade(ring,"fury"),-53.6)
  assert(not QuestRelay:ItemUpgrade(ring,"fury",12))
end)
check("Undermine trinkets share a limit", "WARRIOR", function()
  worn[13] = item(272437,"TRINKET")
  local tank = item(272440,"TRINKET")
  assert(not QuestRelay:ItemUpgrade(tank,"protection",14))
  near(QuestRelay:ItemUpgrade(tank,"protection"),-19.6)
end)
check("Unchanged timed spell hit loses value at cap", "MAGE", function()
  worn[13], worn[11], rating[8] = item(13968,"TRINKET"),item(13345,"FINGER"),160
  near(QuestRelay:ItemUpgrade(item(17713,"FINGER"),"fire",11),-0.6674667)
end)
check("Warrior does not benefit from timed spell hit", "WARRIOR", function()
  worn[13], worn[11], rating[8] = item(13968,"TRINKET"),item(13345,"FINGER"),160
  near(QuestRelay:ItemUpgrade(item(17713,"FINGER"),"fury",11),20+41.4)
end)
check("Ranged-only Hit uses the ranged cap independently", "PALADIN", function()
  local gloves = item(13255,"HAND")
  local plain = item(990101,"HAND",{},60)
  for _, spec in ipairs({"retribution","protection"}) do
    local weight = QuestRelay.ForeverPresets["PALADIN."..spec].rangedHitPercent
    local rest = QuestRelay:ItemScore(gloves,spec) - 3*weight
    worn[10], rating[6], rating[7], rating[8] = plain, 0, 80, 0
    near(QuestRelay:ItemUpgrade(gloves,spec),rest)
    rating[6], rating[7], rating[8] = 80, 75, 170
    near(QuestRelay:ItemUpgrade(gloves,spec),rest+0.5*weight)
    worn[10], rating[7] = gloves, 105
    near(QuestRelay:ItemUpgrade(plain,spec),-rest-0.5*weight)
  end
end)
check("Capped Hit has a zero baseline for percentage comparisons", "WARRIOR", function()
  worn[13], rating[6] = item(278990,"TRINKET"),91
  local gain, ratio = QuestRelay:ItemUpgrade(item(990103,"TRINKET",{ITEM_MOD_STRENGTH_SHORT=8},60),"protection",13)
  near(gain,4.96)
  assert(not ratio,"expected a point gain from zero, got ratio "..tostring(ratio))
end)
for _, profile in ipairs({
  {"PALADIN","retribution",0.129}, {"PALADIN","protection",0.283}, {"SHAMAN","enhancement",0.345},
  {"ROGUE","combat",0.132}, {"ROGUE","assassination",0.162}, {"ROGUE","subtlety",0.082},
}) do
  local className, spec, share = unpack(profile)
  check("Hit ring with Eye of the Beast on "..spec, className, function()
    worn[13], rating[6], rating[8] = item(13968,"TRINKET"),110,110
    local ring = item(23018,"FINGER")
    local w = QuestRelay.ForeverPresets[className.."."..spec]
    local expected = (w.sta or 0)*24 + (w.armor or 0)*140 + 10*w.hit*share*(1-20/300)
    near(QuestRelay:ItemUpgrade(ring,spec,11),expected)
    worn[11], rating[6], rating[8] = ring,120,120
    near(QuestRelay:ItemUpgrade(item(13345,"FINGER"),spec,11),QuestRelay:ItemScore("item:13345",spec)-expected)
    -- The same two swaps in either order should result in the same total.
    local ringB, trinketB = item(17713,"FINGER"), item(11122,"TRINKET")
    worn[11],rating[6],rating[8] = "item:13345",160,160
    local a = QuestRelay:ItemUpgrade(ringB,spec,11)
    local b = QuestRelay:ItemUpgrade(trinketB,spec,13)
    worn[11],rating[6],rating[8] = ringB,170,170
    a = a + QuestRelay:ItemUpgrade(trinketB,spec,13)
    worn[11],worn[13],rating[6],rating[8] = "item:13345",trinketB,160,160
    near(a,b + QuestRelay:ItemUpgrade(ringB,spec,11))
  end)
end
check("Pending ranged speed", "HUNTER", function()
  worn[18] = item(15296,"RANGED",{ITEM_MOD_DAMAGE_PER_SECOND_SHORT=50/1.7},63)
  assert(not QuestRelay:ItemUpgrade(item(16622,"RANGED"),"marksmanship"))
end)
check("Uncached equipped bow", "HUNTER", function()
  local bow = "item:15296::::::12722"
  worn[18] = bow
  stats[bow] = { ITEM_MOD_DAMAGE_PER_SECOND_SHORT=50/1.7, ITEM_MOD_STRENGTH_SHORT=6, ITEM_MOD_STAMINA_SHORT=6 }
  local _,_,_,pending = QuestRelay:ItemUpgrade(item(16622,"RANGED"),"marksmanship")
  assert(pending, "wait for the bow's type and speed before valuing a ranged swap")
end)
check("Off-hand type affects ring hit", "WARRIOR", function()
  worn[11], worn[12], rating[6] = item(11862,"FINGER"),item(19384,"FINGER"),80
  worn[16], worn[17] = item(5267,"WEAPON"),"item:13015"
  local ring = item(17713,"FINGER")
  local _,_,_,pending = QuestRelay:ItemUpgrade(ring,"fury",11)
  assert(pending, "wait for the off-hand type to determine dual wield")
  worn[17] = item(13015,"WEAPON")
  near(QuestRelay:ItemUpgrade(ring,"fury",11),12.9)
end)
check("Wildkin of Elune", "HUNTER", function()
  worn[18] = "item:16996"
  rewards = {item(16622,"RANGED"),item(16623,"NECK")}
  local best, pending = QuestRelay:BestUpgrade(2,"marksmanship")
  assert(not best and pending)
  worn[18] = item(16996,"RANGED")
  assert(QuestRelay:BestUpgrade(2,"marksmanship")==2)
end)
check("Charge-limited effect", "WARRIOR", function()
  for _, id in ipairs({272438,18370}) do
    local effect = QuestRelay.ForeverGearEffects[id]
    assert(effect.unscored and not effect.average)
  end
end)
check("Dual wield to two-handed at 9% hit", "WARRIOR", function()
  worn[16], worn[17], worn[11] = item(5267,"WEAPON"),item(13015,"WEAPON"),item(19384,"FINGER")
  rating[6] = 90
  local maul = item(18531,"2HWEAPON")
  near(QuestRelay:ItemUpgrade(maul,"fury"), 3.290945-10*1.69)
  rating[6] = 80
  near(QuestRelay:ItemUpgrade(maul,"fury"),3.290945)
end)
check("Dual wield Fury below and above the special hit cap", "WARRIOR", function()
  worn[16], worn[17] = item(5267,"WEAPON"),item(13015,"WEAPON")
  worn[1] = item(12620,"HEAD")
  local helm = item(18479,"HEAD")
  -- Two full simulations independently favor Carrion Scorpid at 7%.
  rating[6] = 70
  near(QuestRelay:ItemUpgrade(helm,"fury"),10*4.14-12*2.2)
  rating[6] = 75
  near(QuestRelay:ItemUpgrade(helm,"fury"),5*(4.14+1.69)-12*2.2)
  rating[6] = 80
  near(QuestRelay:ItemUpgrade(helm,"fury"),10*1.69-12*2.2)
  rating[6] = 270
  near(QuestRelay:ItemUpgrade(helm,"fury"),-12*2.2)
end)
check("Blackcrow versus Unsophisticated Hand Cannon across the boss hit cap", "WARRIOR", function()
  local bow = item(12651,"RANGEDRIGHT")
  local gun = item(18460,"RANGEDRIGHT")
  worn[17], worn[18] = item(19321,"SHIELD"), bow
  local line
  local function compare(total)
    rating[6] = total
    tooltipHook({GetItem=function() return "Unsophisticated Hand Cannon",gun end, AddLine=function() end,
      AddDoubleLine=function(_,_,text) line=text:gsub("|c%x%x%x%x%x%x%x%x",""):gsub("|r","") end})
    return QuestRelay:ItemUpgrade(gun,"protection")
  end
  -- 6% from other gear. All 9 Hit on the crossbow help against a boss.
  local gain, share = compare(69)
  assert(line=="Arms -65%  Fury -58%  Protection -56%",line)
  near(gain,4.96-11.22)
  near(share,4.96/11.22-1)
  near(compare(80),4.96-11.22)
  near(compare(85),4.96-(1.68+4*1.06))
  near(compare(89),4.96-1.68)
  -- Reversing the swap at 6% must give the same number of points back.
  worn[18],rating[6] = gun,60
  near(QuestRelay:ItemUpgrade(bow,"protection"),-gain)
  rewards = {gun,bow}
  assert(QuestRelay:BestUpgrade(2,"protection")==2)
  rating[6] = 80
  assert(not QuestRelay:BestUpgrade(2,"protection"))
end)
check("Optional Hit preview when replacing Blackcrow", "WARRIOR", function()
  QuestRelay:SetActiveSpec("protection")
  worn[17], worn[18], rating[6] = item(19321,"SHIELD"), item(12651,"RANGEDRIGHT"),80
  local gun = item(18460,"RANGEDRIGHT")
  local function preview()
    local lines = {}
    tooltipHook({GetItem=function() return "Unsophisticated Hand Cannon",gun end,
      AddLine=function(_,line) lines[#lines+1]=line end, AddDoubleLine=function() end})
    return table.concat(lines," ")
  end
  assert(not preview():find("hit cap"))
  QuestRelayDB.settings.gearHitCap = true
  local text = preview()
  assert(text:find("Melee specials 8.0% -> 7.1% (8% hit cap)",1,true),text)
  rating[6] = 89
  text = preview()
  assert(text:find("8.9% -> 8.0%",1,true),text)
end)
check("Missing weapon data", "WARRIOR", function()
  local greatsword = "item:15257::::::12722"
  worn[16] = greatsword
  rewards[1] = item(11864,"2HWEAPON")
  assert(not QuestRelay:ItemUpgrade(rewards[1],"fury"), "an unreadable slot is occupied")
  info[greatsword] = {"INVTYPE_2HWEAPON",62}
  stats[greatsword] = {ITEM_MOD_STRENGTH_SHORT=17}
  local pick, pending = QuestRelay:BestUpgrade(1,"fury")
  assert(not pick and pending, "wait for missing weapon DPS")
end)
check("Right-column speed", "WARRIOR", function()
  worn[16] = item(15257,"2HWEAPON",{ITEM_MOD_STRENGTH_SHORT=17},62)
  C_TooltipInfo = {GetInventoryItem=function()
    return {lines={{leftText="84 - 127 Damage",rightText="Speed 2.20"}}}
  end}
  local gain = QuestRelay:ItemUpgrade(item(11864,"2HWEAPON"),"fury")
  C_TooltipInfo = nil
  near(gain,-132.884391)
end)
check("Shadow damage on live-only items", "PRIEST", function()
  local staff = item(289297,"2HWEAPON",{ITEM_MOD_INTELLECT_SHORT=18, ITEM_MOD_MANA_REGENERATION_SHORT=4,
    ITEM_MOD_SHADOW_DAMAGE_DONE_SHORT=40, ITEM_MOD_DAMAGE_PER_SECOND_SHORT=40.5},40)
  near(QuestRelay:ItemScore(staff,"shadow"),44.72)
  local other = item(18609,"2HWEAPON",{ITEM_MOD_SHADOW_DAMAGE_DONE_SHORT=69})
  near(QuestRelay:ItemScore(other,"shadow"),77.13)
end)
check("Live physical damage takes priority", "ROGUE", function()
  local ring = item(21189,"FINGER",{ITEM_MOD_PHYSICAL_DAMAGE_DONE_SHORT=5})
  near(QuestRelay:ItemScore(ring,"combat"),5*7.97+10*2.42+8*0.01)
end)
check("Intrinsic shield block", "WARRIOR", function()
  worn[17] = item(11631,"SHIELD")
  near(QuestRelay:ItemUpgrade(item(13205,"SHIELD"),"protection"),3.51)
  local shield = item(19321,"SHIELD")
  for _, bv in ipairs({0,25,66}) do
    stats[shield] = bv>0 and {ITEM_MOD_BLOCK_VALUE_SHORT=bv} or {}
    near(QuestRelay:ItemScore(shield,"protection"),2291*0.07+14*1.15+66*0.74)
  end
end)
check("Small and negative score changes", "WARRIOR", function()
  assert(QuestRelay:GearChangeText(-1.25,nil) == "-1.25 pts")
  assert(QuestRelay:GearChangeText(0.003,nil) == "+<0.01 pts")
  assert(QuestRelay:GearChangeText(-0.1,-0.002) == "-<1%")
  assert(QuestRelay:GearChangeText(0,0) == "0%")
end)
check("Force of Will versus Carrot on a Stick", "WARRIOR", function()
  worn[13], worn[14] = item(280060,"TRINKET"), item(11122,"TRINKET")
  local force = item(11810,"TRINKET")
  local gain, share = QuestRelay:ItemUpgrade(force,"protection",14)
  near(gain,1.83263)
  assert(share == nil, "the equipped trinket has zero combat score")
  local lines, mark, message = {}
  GameTooltip = {
    GetItem=function() return "Force of Will",force end,
    IsEquippedItem=function() return false end, AddLine=function() end,
    AddDoubleLine=function(_,label,text) lines[label]=text:gsub("|c%x%x%x%x%x%x%x%x",""):gsub("|r","") end,
  }
  tooltipHook(GameTooltip)
  assert(lines["Trinket top"]:find("Protection ~-74%",1,true),lines["Trinket top"])
  assert(lines["Trinket bot"]=="Arms 0 pts  Fury 0 pts  Protection ~+1.83 pts",lines["Trinket bot"])
  QuestRelay:RewardMark({questRelayMark={SetText=function(_,v) mark=v end}},force,"protection")
  assert(mark:find("~+1.83 pts",1,true),mark)
  QuestRelay:SetActiveSpec("protection")
  function QuestRelay:Print(text) message=text end
  SlashCmdList.QUESTRELAY("gear")
  assert(message:find("Trinket bot",1,true) and message:find("~+1.83 pts",1,true),message)
  QuestRelayDB.settings.gearEstimateEffects=false
  tooltipHook(GameTooltip)
  assert(lines["Trinket bot"]:find("Protection +1.28 pts",1,true),lines["Trinket bot"])
end)
check("Force of Will versus Tuft and Rune", "WARRIOR", function()
  worn[13], worn[14], rating[6] = item(280060,"TRINKET"), item(19120,"TRINKET"), 60
  local force = item(11810,"TRINKET")
  local base = 4*0.32
  local reduced = base + 0.07*20*2.5*10/(30+1/0.03)
  local tuft = 11*0.62 + 12*5*15/300*0.09
  local rune = 14*0.27 + 7*1.06
  local gain, share, estimated = QuestRelay:ItemUpgrade(force,"protection",13)
  near(gain, reduced-tuft)
  near(share, reduced/tuft-1)
  assert(estimated and not QuestRelay.ForeverGearEffects[280060].unscored)
  near(QuestRelay:ItemUpgrade(force,"protection",14),reduced-rune)
  QuestRelayDB.settings.gearEstimateEffects = false
  near(QuestRelay:ItemUpgrade(force,"protection",13),base-11*0.62)
end)
check("Damage prevented vs health regeneration", "PALADIN", function()
  local force = item(11810,"TRINKET")
  local on = QuestRelay:ItemScore(force,"protection")
  QuestRelayDB.settings.gearEstimateEffects = false
  assert(on>QuestRelay:ItemScore(force,"protection"))
end)
check("Fury bonus swings use the main-hand damage", "WARRIOR", function()
  worn[16], worn[17] = item(12940,"WEAPONMAINHAND"),item(10823,"WEAPON")
  local axe = item(871,"WEAPON")
  assert(QuestRelay:ItemUpgrade(axe,"fury",17)>0)
  worn[17] = axe
  local faster = item(5267,"WEAPON")
  local delta = QuestRelay:ItemUpgrade(faster,"fury",16)
  QuestRelayDB.settings.gearEstimateEffects = false
  assert(math.abs(delta - QuestRelay:ItemUpgrade(faster,"fury",16))>0.01,"an unchanged proc depends on the swapped weapon")
end)
check("Devilsaur two-piece ranged hit", "HUNTER", function()
  worn[7], worn[10],rating[7] = item(15062,"LEGS"), item(19686,"HAND"),20
  near(QuestRelay:ItemUpgrade(item(15063,"HAND"),"marksmanship"),11.7)
end)
check("Spell crit on hybrid builds", "SHAMAN", function()
  local eye = item(13968,"TRINKET")
  QuestRelayDB.settings.gearEstimateEffects = false
  near(QuestRelay:ItemScore(eye,"enhancement"),40.74)
  local helm = item(278611,"HEAD")
  -- This helm grants 1% crit to all three channels. Count only one rating equivalent.
  near(QuestRelay:ItemScore(helm,"enhancement"),26*2.2+17*2.21+40.74)
  QuestRelayDB.settings.gearEstimateEffects = true
  rating[6],rating[8] = 80,170
  near(QuestRelay:ItemUpgrade(eye,"enhancement"),40.74)
  rating[8] = 0
  assert(QuestRelay:ItemUpgrade(eye,"enhancement")>40.74)
end)
check("Magister's three-piece", "MAGE", function()
  worn[6], worn[9], worn[10] = item(16682,"WAIST"), item(16683,"WRIST"), item(13253,"HAND")
  near(QuestRelay:ItemUpgrade(item(16684,"HAND"),"frost"),6.4979)
end)
check("Imperial Plate three-piece", "WARRIOR", function()
  worn[9], worn[8], worn[6] = item(12425,"WRIST"),item(12426,"FEET"),item(19051,"WAIST")
  near(QuestRelay:ItemUpgrade(item(12424,"WAIST"),"arms"),30.5)
end)
check("Gear diagnostics", "WARRIOR", function()
  worn[1] = item(280076,"HEAD")
  QuestRelay:SetActiveSpec("fury")
  local link = item(12640,"HEAD")
  local message
  GameTooltip = {GetItem=function() return "Lionheart Helm",link end}
  function QuestRelay:Print(text) message=text end
  SlashCmdList.QUESTRELAY("gear")
  assert(message:find("287%",1,true), message)
end)
assert(failed == 0,failed.." gear swap failures")
print(total.." gear comparisons and reward regressions passed")
