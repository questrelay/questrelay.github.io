-- Real item comparisons that can change reward selection. Exercise the public
-- scoring paths with only the inventory and game API supplied by this fixture.
local folder = arg and arg[1] or "addon/QuestRelay_Guide/"
local class, worn, info, stats, rewards, rating
QuestRelay, QuestRelayDB, SlashCmdList = {}, {settings={}}, {}
function GetBuildInfo() return "", "", "", 16001 end
function UnitClass() return class, class end
function GetInventoryItemLink(_, slot) return worn[slot] end
function GetQuestItemInfo() return "Item", 1, 1, 2, true end
function GetQuestItemLink(_, index) return rewards[index] end
function GetItemInfo(link)
  if info[link] then return link, link, 3, info[link][2], nil, nil, nil, nil, info[link][1], nil, nil, nil, info[link][3] end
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
  C_Item, GetInventoryItemID, issecretvalue, UnitHealthMax, UnitLevel = nil,nil,nil,nil,nil
  CanDualWield, QuestRelay.QuestSpellKnown = nil,nil
  GetHitModifier, GetRangedHitModifier, GetExpertise = nil, nil, nil
  if not ok then print(name, reason) failed = failed + 1 end
end

check("Red Silk Bandanas", "ROGUE", function()
  worn[16], worn[17] = item(2908,"WEAPONMAINHAND"), item(2225,"WEAPON")
  rewards = {item(2074,"WEAPON"), item(2089,"WEAPON")}
  -- The dagger's actual DPS is (12 + 23) / (2 * 1.8).
  near(QuestRelay:ItemUpgrade(rewards[2],"combat",16),-8.796111)
  near(QuestRelay:ItemUpgrade(rewards[2],"combat",17),13.856111)
  near(QuestRelay:ItemUpgrade(rewards[2],"combat"),13.856111)
  assert(QuestRelay:BestUpgrade(2,"combat")==1)
  C_Item = {GetItemInfo=function(link)
    if link == rewards[1] then return link,link,2,19,nil,nil,nil,nil,"" end
    return GetItemInfo(link)
  end}
  assert(QuestRelay:BestUpgrade(2,"combat")==1, "a missing slot and class must not hide the better weapon")
  C_Item = nil
  local label
  QuestRelay:RewardMark({questRelayMark={SetText=function(_,v) label=v end}}, rewards[2],"combat")
  assert(label:find("+95%",1,true), label)
  QuestRelay:SetActiveSpec("combat")
  GameTooltip = {GetItem=function() return "Scrimshaw Dagger",rewards[2] end}
  function QuestRelay:Print(text) label=text end
  SlashCmdList.QUESTRELAY("gear")
  assert(label:find("28.51",1,true) and label:find("Off hand",1,true), label)
end)
check("Shy-Rotam cannot win by dropping Thrash Blade's Weaponmaster bonus while loading", "WARRIOR", function()
  worn[16], worn[17] = item(17705,"WEAPON"), item(12939,"WEAPONOFFHAND")
  rewards = {item(15782,"WEAPON"),item(15783,"WEAPON")}
  info[worn[16]][3],info[worn[17]][3],info[rewards[1]][3],info[rewards[2]][3]=7,7,7,15
  local function verify()
    near(QuestRelay:ItemUpgrade(rewards[1],"arms",16),-116.369715)
    near(QuestRelay:ItemUpgrade(rewards[1],"arms",17),-9.911260)
    local choice, pending = QuestRelay:BestUpgrade(2,"arms")
    assert(not choice and not pending)
  end
  verify()
  local secret = {}
  function issecretvalue(x) return x==secret end
  C_Item={GetItemInfo=function(link)
    local out = {GetItemInfo(link)}
    if link == worn[16] then out[13] = secret end
    return unpack(out,1,13)
  end}
  verify()
  info[worn[16]][3] = nil
  local choice, pending = QuestRelay:BestUpgrade(2,"arms")
  assert(not choice and pending, "wait for the worn weapon's type")
  C_Item.GetItemInfoInstant=function() return 17705,nil,nil,"INVTYPE_WEAPON",nil,2,7 end
  verify()
end)
check("Shy-Rotam cannot trade away Mutilate for a slightly higher sword score", "ROGUE", function()
  worn[16],worn[17]=item(7947,"WEAPON"),item(17752,"WEAPON")
  rewards={item(15782,"WEAPON"),item(15783,"WEAPON")}
  info[worn[16]][3],info[worn[17]][3],info[rewards[1]][3],info[rewards[2]][3]=15,15,7,15
  local rank
  function QuestRelay:QuestSpellKnown(id) return id==rank end
  assert(QuestRelay:BestUpgrade(2,"assassination")==1)
  for _,spell in ipairs({399956,1241582,1241584}) do
    rank=spell
    assert(QuestRelay:BestUpgrade(2,"assassination")==2, "keep both daggers for Mutilate")
    assert(QuestRelay:ItemUpgrade(rewards[1],"combat"))
    assert(not QuestRelay:ItemUpgrade(rewards[1],"assassination",17))
  end
  local warning = false
  tooltipHook({GetItem=function()return "Beaststalker Blade",rewards[1] end, AddDoubleLine=function() end,
    AddLine=function(_,text) if text:find("Mutilate",1,true) then warning = true end end})
  assert(warning,"explain the missing Assassination score")
  info[rewards[2]][3] = nil
  local pick, pending = QuestRelay:BestUpgrade(2,"assassination")
  assert(not pick and pending, "wait for the weapon type before excluding a dagger")
  info[rewards[2]][3] = 15
  function QuestRelay:QuestSpellKnown(id)
    if id == 399956 then error("temporarily restricted") end
    return false
  end
  pick,pending = QuestRelay:BestUpgrade(2,"assassination")
  assert(not pick and pending, "a restricted Mutilate rank can change which weapon wins")
  function QuestRelay:QuestSpellKnown(id)
    if id ~= 399956 then return id==1241582 end
  end
  assert(QuestRelay:BestUpgrade(2,"assassination")==2, "one learned rank is sufficient")
  worn[16]=rewards[1]
  assert(QuestRelay:ItemUpgrade(rewards[1],"assassination",17),"there is no dagger pair to break")
end)
check("Unknown occupied weapon type", "WARRIOR", function()
  worn[16] = "item:19323"
  rewards = {item(11862,"FINGER"),item(11863,"WEAPONOFFHAND"),item(11864,"2HWEAPON")}
  local pick, pending = QuestRelay:BestUpgrade(3,"fury")
  assert(not pick and pending)
  stats[worn[16]] = {ITEM_MOD_STRENGTH_SHORT=17}
  assert(not QuestRelay:ItemUpgrade(rewards[3],"fury"))
end)
check("A complete legacy item level can rescue an incomplete modern one", "WARRIOR", function()
  local ring = item(12985,"FINGER",{},22)
  for _,level in ipairs({false,0}) do
    C_Item={GetItemInfo=function(link)
      return link,link,3,level or nil,nil,nil,nil,nil,"INVTYPE_FINGER"
    end}
    near(QuestRelay:ItemUpgrade(ring,"protection",11),1.28)
  end
end)
check("Partial Beads of Ogre Might readings cannot reverse the Imperial Jewel decision", "WARRIOR", function()
  local beads,jewel = item(22150,"NECK"),item(11933,"NECK")
  worn[2],rating[6],rewards = beads,51,{jewel}
  stats[beads]={ITEM_MOD_STAMINA_SHORT=7,ITEM_MOD_ATTACK_POWER_SHORT=24}
  local cached=info[beads]
  for _,level in ipairs({false,0}) do
    info[beads]={"INVTYPE_NECK",level or nil}
    local choice,pending = QuestRelay:BestUpgrade(1,"protection")
    assert(not choice and pending, "wait for the equipped necklace's Hit")
    worn[2]=jewel
    assert(select(4,QuestRelay:ItemUpgrade(beads,"protection")), "wait for the offered necklace too")
    worn[2]=beads
  end
  info[beads]=nil
  assert(select(4,QuestRelay:ItemUpgrade(jewel,"protection")))
  info[beads]=cached
  near(QuestRelay:ItemUpgrade(jewel,"protection"),-7.29)
  -- The slot ID and link must agree before a choice can be made.
  worn[2]=item(10824,"NECK")
  near(QuestRelay:ItemUpgrade(jewel,"protection"),9.23)
  function GetInventoryItemID(_,slot) if slot==2 then return 22150 end end
  local pick, pending = QuestRelay:BestUpgrade(1,"protection")
  assert(not pick and pending,"an old link must not turn a downgrade into an automatic choice")
  worn[2]=beads
  near(QuestRelay:ItemUpgrade(jewel,"protection"),-7.29)
end)
check("An equipped item waiting for its link is never an empty upgrade slot", "WARRIOR", function()
  local beads, jewel = item(22150,"NECK"),item(11933,"NECK")
  rewards, rating[6] = {jewel},51
  local missing, id = 2, 22150
  function GetInventoryItemID(_,slot) return slot==missing and id or 0 end
  local choice, pending = QuestRelay:BestUpgrade(1,"protection")
  assert(not choice and pending,"wait for Beads of Ogre Might before choosing Imperial Jewel")
  local read = GetInventoryItemLink
  function GetInventoryItemLink() error("restricted") end
  local ok,_,wait = pcall(QuestRelay.BestUpgrade,QuestRelay,1,"protection")
  GetInventoryItemLink = read
  assert(ok and wait, "a restricted slot should defer a choice")
  worn[2]=beads
  near(QuestRelay:ItemUpgrade(jewel,"protection"),-7.29)
  missing, id = 12, 21205
  local score,_,_,waiting = QuestRelay:ItemUpgrade(item(21200,"FINGER"),"fury",11)
  assert(not score and waiting,"check the unique group of a ring in the other slot")
  missing, id = 17, 19321
  worn[16] = item(5267,"WEAPON")
  local gain,_,_,loading = QuestRelay:ItemUpgrade(item(18531,"2HWEAPON"),"protection")
  assert(not gain and loading,"a two-hander cannot ignore a loading shield")
  missing, id = 2, 0
  worn[2]=nil
  near(QuestRelay:ItemUpgrade(jewel,"protection"),17.84)
  GetInventoryItemID = nil
end)
check("Bone-Bladed Weapons", "WARRIOR", function()
  worn[16] = item(19323,"2HWEAPON")
  rewards = {item(11862,"FINGER"),item(11863,"WEAPONOFFHAND"),item(11864,"2HWEAPON")}
  assert(QuestRelay:BestUpgrade(3,"fury")==1)
  assert(not QuestRelay:ItemUpgrade(item(15466,"SHIELD"),"protection"))
  assert(not QuestRelay:ItemUpgrade(rewards[2],"fury",17))
end)
check("A known link can still be waiting for a set or proc item level", "WARRIOR", function()
  local pants, gloves = item(15062,"LEGS"),item(15063,"HAND")
  local save = info[pants]
  worn[7],info[pants],rewards = pants,nil,{gloves}
  stats[pants] = {ITEM_MOD_ATTACK_POWER_SHORT=46}
  local pick,pending = QuestRelay:BestUpgrade(1,"fury")
  assert(not pick and pending,"wait for the second Devilsaur piece before deciding")
  info[pants] = save
  near(QuestRelay:ItemUpgrade(gloves,"fury"),QuestRelay:ItemScore(gloves,"fury")+20*4.14)
  local justice = item(11815,"TRINKET")
  worn[13],info[justice],worn[16] = justice,nil,item(279908,"WEAPON")
  local value,_,_,loading = QuestRelay:ItemUpgrade(item(22317,"WEAPON"),"fury",16)
  assert(not value and loading,"wait for the retained Hand of Justice")
end)
check("A retained Eye with an unknown item level can change a ring decision", "MAGE", function()
  local eye = item(13968,"TRINKET")
  worn[13],info[eye],rating[8] = eye,nil,160
  local value,_,_,pending = QuestRelay:ItemUpgrade(item(23018,"FINGER"),"fire",11)
  assert(not value and pending,"wait for Eye of the Beast to load")
end)
check("A trained dual wielder can replace a shield with a one-handed reward", "WARRIOR", function()
  worn[16],worn[17],rating[6] = item(279908,"WEAPON"),item(19321,"SHIELD"),80
  rewards = {item(2089,"WEAPON"),item(11862,"FINGER")}
  function CanDualWield() return false end
  assert(QuestRelay:BestUpgrade(2,"fury")==2)
  function CanDualWield() return true end
  assert(QuestRelay:BestUpgrade(2,"fury")==1)
  local gain,_,_,_,label = QuestRelay:ItemUpgrade(rewards[1],"fury")
  assert(gain>0 and label=="Off hand")
  worn[17]=nil
  CanDualWield = nil
  function QuestRelay:QuestSpellKnown(id) return id==674 end
  assert(QuestRelay:BestUpgrade(2,"fury")==1)
  worn[16]=item(18531,"2HWEAPON")
  assert(not QuestRelay:ItemUpgrade(rewards[1],"fury",17))
  worn[16]=item(279908,"WEAPON")
  function CanDualWield() error("unavailable") end
  assert(not QuestRelay:ItemUpgrade(rewards[1],"fury",17))
  worn[17]=item(19321,"SHIELD")
  rewards={item(10823,"WEAPON"),item(10824,"NECK"),item(270081,"FINGER")}
  local choice,pending=QuestRelay:BestUpgrade(3,"fury")
  assert(not choice and pending,"Bring the Light must wait for the off-hand comparison")
  assert(QuestRelay:ItemUpgrade(rewards[1],"fury",16),"the main-hand comparison is independent")
  function CanDualWield() return true end
  assert(QuestRelay:BestUpgrade(3,"fury")==1)
  function CanDualWield() return false end
  assert(QuestRelay:BestUpgrade(3,"fury")==2)
end)
check("Bone-Bladed Weapons respects untrained dual wield", "WARRIOR", function()
  worn[16]=item(279908,"WEAPON")
  rewards={item(11862,"FINGER"),item(11863,"WEAPONOFFHAND"),item(11864,"2HWEAPON")}
  function CanDualWield() return false end
  assert(not QuestRelay:ItemUpgrade(rewards[2],"fury",17))
  assert(QuestRelay:BestUpgrade(3,"fury")~=2)
  assert(QuestRelay:ItemUpgrade(item(19321,"SHIELD"),"protection",17))
  function CanDualWield() return true end
  assert(QuestRelay:BestUpgrade(3,"fury")==2)
  function CanDualWield() error("unavailable") end
  function QuestRelay:QuestSpellKnown() return false end
  assert(not QuestRelay:ItemUpgrade(rewards[2],"fury",17),"an unavailable check cannot unlock the off hand")
  QuestRelay.QuestSpellKnown=nil
  local pick,waiting = QuestRelay:BestUpgrade(3,"fury")
  assert(not pick and waiting,"wait for a restricted dual wield check with no fallback")
end)
check("Shared Expertise gives the same final score via gloves, off-hand or shield", "WARRIOR", function()
  local plain, expert, shield = item(13984,"WEAPON"),item(18392,"WEAPONOFFHAND"),item(19321,"SHIELD")
  local gloves, edgemaster = item(15063,"HAND"),item(14551,"HAND")
  worn[16],worn[17],worn[10] = item(279908,"WEAPON"),plain,gloves
  info[worn[16]][3],info[plain][3],info[expert][3] = 0,15,15
  function CanDualWield() return true end
  function GetExpertise()
    local value = rating[24]/10
    return value+1,worn[17]==shield and 0 or value
  end
  for _,spec in ipairs({"arms","fury","protection"}) do
    for _,base in ipairs({45,55,60,65,130,135,140}) do
      local total=0
      local function change(slot,link)
        rating[24]=base+(worn[17]==expert and 5 or 0)+(worn[10]==edgemaster and 10 or 0)
        total=total+QuestRelay:ItemUpgrade(link,spec,slot)
        worn[slot]=link
      end
      change(17,expert)
      change(10,edgemaster)
      change(17,plain)
      change(10,gloves)
      near(total,0)
      change(17,expert)
      change(17,shield)
      change(10,edgemaster)
      change(17,plain)
      change(10,gloves)
      near(total,0)
    end
  end
end)
check("Shared non-rating Expertise survives a shield to dagger swap", "WARRIOR", function()
  local shield, dagger = item(2445,"SHIELD"), item(18392,"WEAPONOFFHAND")
  worn[16],worn[17],rating[6],rating[24] = item(279908,"WEAPON"),shield,80,65
  info[worn[16]][3],info[dagger][3] = 0,15
  function CanDualWield() return true end
  function GetExpertise()
    local both = rating[24]/10 + 2
    return both, both
  end
  local gain,_,estimated = QuestRelay:ItemUpgrade(dagger,"protection",17)
  worn[17], rating[24] = dagger,70
  local reverse = QuestRelay:ItemUpgrade(shield,"protection",17)
  near(gain+reverse,0)
  assert(estimated and gain<0 and reverse>0)
end)
check("A positive off-hand Expertise bonus survives a shield swap", "WARRIOR", function()
  local shield, dagger = item(2445,"SHIELD"), item(18392,"WEAPONOFFHAND")
  worn[16], rating[6] = item(2163,"WEAPON"),10
  info[worn[16]][3],info[dagger][3] = 15,15
  function CanDualWield() return true end
  for _,spec in ipairs({"arms","fury","protection"}) do
    for _,base in ipairs({50,55,60,65,125,130,135,140}) do
      for _,main in ipairs({true,false}) do
        function GetExpertise()
          local shared = rating[24]/10
          return shared+(main and 1 or 0),shared+(main and 0 or 1)
        end
        worn[17],rating[24] = dagger,base+5
        local gain = QuestRelay:ItemUpgrade(shield,spec,17)
        worn[17],rating[24] = shield,base
        local reverse,_,estimated = QuestRelay:ItemUpgrade(dagger,spec,17)
        near(gain+reverse,0)
        assert(estimated)
      end
    end
  end
end)
check("Natural Precision applies to an inactive hand only inside the flask's zones", "WARRIOR", function()
  local shield, dagger = item(19321,"SHIELD"), item(18392,"WEAPONOFFHAND")
  worn[16],rating[6] = item(279908,"WEAPON"),80
  info[worn[16]][3],info[dagger][3] = 0,15
  function CanDualWield() return true end
  local area, active, shared, mainOnly
  local previous, auras = QuestRelay.PlayerPos, C_UnitAuras
  function QuestRelay:PlayerPos() return "zone",nil,nil,area end
  C_UnitAuras = {GetPlayerAuraBySpellID=function(id)
    if active and id==1293742 then return {spellId=id} end
  end}
  function GetExpertise()
    local total = rating[24]/10 + shared
    return total+mainOnly, worn[17]==shield and 0 or total
  end
  local failure
  for _,zone in ipairs({616,16597,16871,1637}) do
    area = zone
    for _,buff in ipairs({true,false}) do
      active = buff
      shared = active and area~=1637 and 2 or 0
      for _,extra in ipairs({0,1}) do
        mainOnly = extra
        for _,spec in ipairs({"arms","fury","protection"}) do
          for _,base in ipairs({40,60,120,135}) do
            worn[17],rating[24] = shield,base
            local gain = QuestRelay:ItemUpgrade(dagger,spec,17)
            worn[17],rating[24] = dagger,base+5
            local reverse = QuestRelay:ItemUpgrade(shield,spec,17)
            if math.abs(gain+reverse) > 0.0001 then failure = failure or {spec,area,shared,base,gain,reverse} end
          end
        end
      end
    end
  end
  area,active = 616,true
  worn[17],rating[24] = shield,0
  function GetExpertise() return 0,0 end
  local sheet = {}
  QuestRelay:ItemUpgrade(dagger,"fury",17,sheet)
  QuestRelay.PlayerPos, C_UnitAuras = previous, auras
  assert(sheet.expertiseEstimated, "a zero reading contradicting the active flask needs an estimate")
  assert(not failure, failure and table.concat(failure," "))
end)
check("Expertise estimates survive partial character sheets", "WARRIOR", function()
  local shield,dagger = item(19321,"SHIELD"),item(18392,"WEAPONOFFHAND")
  worn[16]=item(279908,"WEAPON")
  function CanDualWield() return true end
  local read,bonus=GetCombatRating,GetCombatRatingBonus
  for _,mode in ipairs({"live","hidden rating","hidden hand","both hidden"}) do
    rating[24],worn[17] = 60,shield
    worn[2]=item(990099,"NECK",{ITEM_MOD_EXPERTISE_RATING_SHORT=60},60)
    function GetCombatRating(i)
      if i==24 and (mode=="hidden rating" or mode=="both hidden") then return end
      return read(i)
    end
    function GetCombatRatingBonus(i)
      local amount=GetCombatRating(i)
      if amount then return amount/10 end
    end
    function GetExpertise()
      local val=rating[24]/10
      if mode=="hidden hand" or mode=="both hidden" then return val+1 end
      return val+1,worn[17]==shield and 0 or val
    end
    local gain=QuestRelay:ItemUpgrade(dagger,"fury",17)
    worn[17],rating[24]=dagger,65
    local reverse=QuestRelay:ItemUpgrade(shield,"fury",17)
    GetCombatRating,GetCombatRatingBonus = read,bonus
    near(gain,491.4291996)
    near(gain+reverse,0)
  end
end)
check("Zero Expertise readings cannot erase the equipped rating at the cap", "WARRIOR", function()
  worn[16],worn[10],worn[7] = item(280059,"2HWEAPON"),item(14551,"HAND"),item(13498,"LEGS")
  worn[15],worn[1] = item(278446,"CLOAK"),item(278315,"HEAD")
  rewards = {item(272437,"TRINKET")}
  function GetExpertise() return 0,0 end
  near(QuestRelay:ItemUpgrade(rewards[1],"fury"),0)
  local best, waiting = QuestRelay:BestUpgrade(1,"fury")
  assert(not best and not waiting)
  info[worn[15]] = nil
  assert(select(2,QuestRelay:BestUpgrade(1,"fury")),"wait for the missing Expertise reading")
end)
check("An inactive Expertise zero cannot override equipped rating while the API loads", "WARRIOR", function()
  worn[16], worn[17] = item(4548,"WEAPON"), item(18392,"WEAPONOFFHAND")
  worn[2] = item(992499,"NECK",{ITEM_MOD_EXPERTISE_RATING_SHORT=53},60)
  local read,bonus=GetCombatRating,GetCombatRatingBonus
  rewards = {item(272437,"TRINKET")}
  for _,hands in ipairs({{6.8,0},{0,6.8},{0,0}}) do
    GetCombatRating,GetCombatRatingBonus = nil,nil
    function GetExpertise() return unpack(hands) end
    local result = QuestRelay:ItemUpgrade(rewards[1],"fury")
    local best, waiting = QuestRelay:BestUpgrade(1,"fury")
    GetCombatRating,GetCombatRatingBonus = read,bonus
    near(result,0)
    assert(not best and not waiting)
  end
end)
check("Frying Pan is held, not swung, with Hand of Justice", "WARRIOR", function()
  local pan, frill = item(280317,"HOLDABLE"), item(991609,"HOLDABLE",{},5)
  worn[13], worn[16], worn[17] = item(11815,"TRINKET"), item(279908,"WEAPON"), item(280012,"WEAPON")
  local gain = QuestRelay:ItemUpgrade(frill,"fury",17)
  near(QuestRelay:ItemUpgrade(pan,"fury",17),gain)
  worn[17]=pan
  near(QuestRelay:ItemUpgrade(frill,"fury",17),0)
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
check("Unique trinkets with different IDs must replace each other", "WARRIOR", function()
  worn[13] = item(18706,"TRINKET")
  local offer = item(19024,"TRINKET")
  assert(not QuestRelay:ItemUpgrade(offer,"protection",14))
  near(QuestRelay:ItemUpgrade(offer,"protection"),QuestRelay:ItemUpgrade(offer,"protection",13))
end)
check("A live limit also applies to a signet outside the packaged catalog", "WARRIOR", function()
  local old = item(21205,"FINGER")
  local new = item(234016,"FINGER",{ITEM_MOD_STRENGTH_SHORT=1},60)
  worn[11] = old
  local reads = {}
  C_Item = {GetItemUniqueness=function(link)
    reads[link]=(reads[link] or 0)+1
    if link==new or link==old then return 10001,1 end
  end}
  local sheet = {}
  local gain,_,_,pending = QuestRelay:ItemUpgrade(new,"fury",12,sheet)
  assert(not gain and not pending,"a second signet in the same live category is not legal")
  assert(QuestRelay:ItemUpgrade(new,"fury",11,sheet))
  assert(not QuestRelay:ItemUpgrade(new,"arms",12,sheet))
  assert(reads[old]==1 and reads[new]==1,"reuse item categories within the same tooltip")
  for _,byID in ipairs({false,true}) do
    local function limit(link) if link==old then return 1 end end
    if byID then
      C_Item = {GetItemUniquenessByID=function(link) return false,"Signet",limit(link),10001 end}
    else
      C_Item = {GetItemUniqueness=function(link) return 10001,limit(link) end}
    end
    assert(not QuestRelay:ItemUpgrade(new,"fury",12),"the first ring supplies the missing category limit")
    assert(QuestRelay:ItemUpgrade(new,"fury",11))
  end
  C_Item = {GetItemUniqueness=function() return 10001,nil end,
    GetItemUniquenessByID=function() return false,"Signet",1,nil end}
  assert(not QuestRelay:ItemUpgrade(new,"fury",12),"different readers can supply the shared group and its limit")
  assert(QuestRelay:ItemUpgrade(new,"fury",11))
  worn[11] = new
  C_Item = {GetItemUniquenessByID=function() return true end}
  assert(not QuestRelay:ItemUpgrade(new,"fury",12),"respect an individual unique item")
  assert(QuestRelay:ItemUpgrade(new,"fury",11)==0)
end)
check("A single signet can supply the live half of a catalog limit", "WARRIOR", function()
  local old = item(21205,"FINGER")
  local new = item(234017,"FINGER",{ITEM_MOD_STRENGTH_SHORT=18,ITEM_MOD_STAMINA_SHORT=8,
    ITEM_MOD_HIT_RATING_SHORT=10},60)
  rating[6] = 10
  for _,byName in ipairs({false,true}) do
    if byName then
      C_Item = {GetItemUniquenessByID=function(link)
        if link==new then return false,"Signet Ring of the Bronze Dragonflight",1 end
      end}
    else
      C_Item = {GetItemUniqueness=function(link) if link==new then return 475,1 end end}
    end
    for _,candidate in ipairs({new,old}) do
      local other = candidate==new and old or new
      for _,slot in ipairs({11,12}) do
        worn[slot],worn[23-slot],rewards[1] = other,nil,candidate
        local legal = QuestRelay:ItemUpgrade(candidate,"fury",slot)
        assert(legal,"replacing a signet is legal")
        assert(not QuestRelay:ItemUpgrade(candidate,"fury",23-slot),"cannot wear two signets")
        assert((QuestRelay:BestUpgrade(1,"fury")==1)==(legal>0),"only count the legal replacement")
      end
    end
  end
end)
check("Paired equip limits join name-only and ID-only readings", "WARRIOR", function()
  local new = item(234017,"FINGER",{ITEM_MOD_STRENGTH_SHORT=18,ITEM_MOD_STAMINA_SHORT=8,
    ITEM_MOD_HIT_RATING_SHORT=10},60)
  rating[6] = 10
  for _,old in ipairs({item(234034,"FINGER",{ITEM_MOD_STRENGTH_SHORT=24,ITEM_MOD_STAMINA_SHORT=13,
      ITEM_MOD_HIT_RATING_SHORT=10},80),item(21205,"FINGER")}) do
    worn[11],rewards[1] = old,new
    for _,numeric in ipairs({new,old}) do
      local name = old=="item:21205" and numeric==new and "Bronzedrachenschwarm" or "Signet Ring of the Bronze Dragonflight"
      C_Item = {GetItemUniqueness=function(link) if link==numeric then return 475,1 end end,
        GetItemUniquenessByID=function(link) if link~=numeric then return false,name,1 end end}
      assert(QuestRelay:ItemUpgrade(new,"fury",11)<0)
      assert(not QuestRelay:ItemUpgrade(new,"fury",12),"the second ring is not a legal upgrade")
      assert(not QuestRelay:BestUpgrade(1,"fury"))
    end
    if old=="item:21205" then
      C_Item = {GetItemUniquenessByID=function() return false,"Bronzedrachenschwarm" end}
      assert(not QuestRelay:ItemUpgrade(new,"fury",12),"a localized label still shares the catalog limit")
      assert(not QuestRelay:BestUpgrade(1,"fury"))
    end
  end
end)
check("Live family limits and individual uniqueness apply together", "WARRIOR", function()
  -- Simulate mixed-slot categories without assigning them to the catalog.
  local ring,neck = item(21205,"FINGER"),item(11933,"NECK")
  C_Item = {GetItemUniqueness=function() return 7123,1 end}
  worn[2],rewards[1] = neck,ring
  assert(not QuestRelay:ItemUpgrade(ring,"fury"),"both ring slots must respect a retained necklace")
  assert(not QuestRelay:BestUpgrade(1,"fury"))
  worn[2],worn[11] = nil,ring
  assert(not QuestRelay:ItemUpgrade(neck,"fury"))
  assert(QuestRelay:ItemUpgrade(ring,"fury",11)==0)
  local trinket = item(11810,"TRINKET")
  worn[11],worn[13],worn[14] = nil,trinket,item(11122,"TRINKET")
  C_Item = {GetItemUniquenessByID=function(link)
    if link==trinket then return true,"Test category",2,708 end
  end}
  assert(not QuestRelay:ItemUpgrade(trinket,"protection",14),"a two-piece family may contain a unique item")
  assert(QuestRelay:ItemUpgrade(trinket,"protection",13)==0)
end)
check("A named one-item category can outlive its numeric ID", "WARRIOR", function()
  local old = item(21205,"FINGER")
  local new = item(234016,"FINGER",{ITEM_MOD_STRENGTH_SHORT=1},60)
  worn[11], rewards[1] = old, new
  local hidden = {}
  function issecretvalue(value) return value == hidden end
  for _,known in ipairs({old,new}) do
    for _,numeric in ipairs({false,true}) do
      C_Item = {GetItemUniquenessByID=function(link)
        if link == known then return false,"Signet",1,10001 end
        return false,"Signet",1,hidden
      end}
      if numeric then
        C_Item.GetItemUniqueness=function(link) if link == known then return 10001,1 end end
      end
      assert(not QuestRelay:ItemUpgrade(new,"fury",12),"a second signet is still prohibited")
      assert(QuestRelay:ItemUpgrade(new,"fury",11)<0,"replacing the first signet is legal")
      assert(not QuestRelay:BestUpgrade(1,"fury"),"the second slot cannot create a false upgrade")
    end
  end
  C_Item = {GetItemUniquenessByID=function(link)
    return false,"Signet",1,link==old and 10001 or 10002
  end}
  assert(QuestRelay:ItemUpgrade(new,"fury",12)>0,"distinct known categories can share a label")
  C_Item.GetItemUniquenessByID=function() return false,"Signet",2,nil end
  assert(QuestRelay:ItemUpgrade(new,"fury",12)>0,"the second signet is allowed with a two-item limit")
  for _,name in ipairs({"",hidden}) do
    C_Item.GetItemUniquenessByID=function() return false,name,1,nil end
    assert(QuestRelay:ItemUpgrade(new,"fury",12)>0,"unreadable category names do not match")
  end
end)
check("Shared armor limits apply to retained pieces and allow replacements", "DRUID", function()
  worn[7],worn[10] = item(273884,"LEGS"),item(273885,"HAND")
  local shoulders,legs = item(273886,"SHOULDER"),item(273888,"LEGS")
  local gain,_,_,pending = QuestRelay:ItemUpgrade(shoulders,"balance")
  assert(not gain and not pending,"third limited piece cannot be equipped")
  assert(QuestRelay:ItemUpgrade(legs,"balance"))
  rewards={shoulders}
  assert(not QuestRelay:BestUpgrade(1,"balance"))
  worn[10] = nil
  function GetInventoryItemID(_,s) return s==10 and 273885 or nil end
  local value,_,_,loading = QuestRelay:ItemUpgrade(shoulders,"balance")
  assert(not value and loading,"do not guess about a retained piece while loading")
  GetInventoryItemID=nil
  assert(QuestRelay:ItemUpgrade(shoulders,"balance"))
  C_Item={GetItemUniqueness=function() return 708,1 end}
  assert(not QuestRelay:ItemUpgrade(shoulders,"balance"))
  assert(QuestRelay:ItemUpgrade(legs,"balance"))
  C_Item={GetItemUniquenessByID=function() return false,"Artisan's Tier",1,708 end}
  assert(not QuestRelay:ItemUpgrade(shoulders,"balance"),"honor a lower live limit from the ID API")
  assert(QuestRelay:ItemUpgrade(legs,"balance"))
  for _,limit in ipairs({1,2}) do
    C_Item = {
      GetItemUniqueness=function() return 708,limit end,
      GetItemUniquenessByID=function() return false,"Artisan's Tier",3-limit,708 end,
    }
    assert(not QuestRelay:BestUpgrade(1,"balance"),"respect the tighter of two live limits for the same category")
    assert(QuestRelay:ItemUpgrade(legs,"balance"))
    -- Only one reading agrees with the recorded group. Ignore the
    -- other category's cap, whichever API reported it.
    C_Item.GetItemUniqueness = function() return 709,3-limit end
    C_Item.GetItemUniquenessByID = function() return false,"Artisan's Tier",limit,708 end
    assert((QuestRelay:BestUpgrade(1,"balance")==1)==(limit==2),"use the live limit for the recorded category")
    C_Item.GetItemUniqueness = function() return 708,limit end
    C_Item.GetItemUniquenessByID = function() return false,"Other",3-limit,709 end
    assert((QuestRelay:BestUpgrade(1,"balance")==1)==(limit==2),"an unrelated category cannot override the limit")
  end
  local hidden = {}
  function issecretvalue(v) return v==hidden end
  for _,byID in ipairs({false,true}) do
    local function count(link) return link==worn[7] and 1 or hidden end
    if byID then
      C_Item={GetItemUniquenessByID=function(link) return false,"Artisan's Tier",count(link),708 end}
    else
      C_Item={GetItemUniqueness=function(link) return 708,count(link) end}
    end
    assert(not QuestRelay:ItemUpgrade(shoulders,"balance"),"the worn piece still reports the lower category limit")
    assert(not QuestRelay:BestUpgrade(1,"balance"),"do not claim a second limited item as an upgrade")
    assert(QuestRelay:ItemUpgrade(legs,"balance"),"replacing the limited piece is still legal")
  end
  C_Item={GetItemUniquenessByID=function() return false,"Artisan's Tier",1,hidden end}
  assert(not QuestRelay:ItemUpgrade(shoulders,"balance"),"the catalog can supply a hidden group for a live limit")
  C_Item.GetItemUniqueness=function() return 708,hidden end
  assert(not QuestRelay:ItemUpgrade(shoulders,"balance"),"a separate limit read must not get lost")
  C_Item.GetItemUniqueness=function() return 0,nil end
  assert(not QuestRelay:ItemUpgrade(shoulders,"balance"),"category zero cannot override a known armor group")
  assert(QuestRelay:ItemUpgrade(legs,"balance"))
end)
check("A live armor category covers pieces missing from the catalog", "DRUID", function()
  worn[7],worn[10] = item(273884,"LEGS"),item(273885,"HAND")
  local shoulders,legs = item(273886,"SHOULDER"),item(273888,"LEGS")
  local catalog = QuestRelay.ForeverEquipCategory
  rewards = {shoulders}
  for _,missing in ipairs({273886,273884,273885}) do
    local family = catalog[missing]
    catalog[missing] = nil
    local unknown = "item:"..missing
    for _,byID in ipairs({false,true}) do
      if byID then
        C_Item = {GetItemUniquenessByID=function(link)
          if link==unknown then return false,"Artisan's Tier",2,family end
        end}
      else
        C_Item = {GetItemUniqueness=function(link) if link==unknown then return family,2 end end}
      end
      assert(not QuestRelay:ItemUpgrade(shoulders,"balance"),"third piece with missing category entry "..missing)
      assert(not QuestRelay:BestUpgrade(1,"balance"),"the third piece must not be recommended")
      assert(QuestRelay:ItemUpgrade(legs,"balance"),"replacing the current legs is still legal")
    end
    catalog[missing] = family
  end
end)
check("Live armor labels fill gaps without merging distinct category IDs", "PALADIN", function()
  worn[7],worn[10] = item(273916,"LEGS"), item(273917,"HAND")
  local shoulders,legs = item(273918,"SHOULDER"),item(273912,"LEGS")
  rewards = {shoulders}
  local catalog, hidden = QuestRelay.ForeverEquipCategory, {}
  function issecretvalue(value) return value == hidden end
  for _,missing in ipairs({273918,273916,273917}) do
    local family, unknown = catalog[missing], "item:"..missing
    catalog[missing] = nil
    for _,reported in ipairs({hidden,709}) do
      for _,silent in ipairs({false,worn[7],worn[10],shoulders}) do
        C_Item = {GetItemUniquenessByID=function(link)
          if link==silent and link~=unknown then return end
          return false,"Artisan's Tier",2,link==unknown and reported or family
        end}
        if reported==hidden then
          assert(not QuestRelay:BestUpgrade(1,"protection"),"name-only third piece "..missing)
        else
          assert(QuestRelay:ItemUpgrade(shoulders,"protection"),"different live categories with the same label")
        end
        assert(QuestRelay:ItemUpgrade(legs,"protection"),"existing legs can be replaced")
      end
    end
    catalog[missing] = family
  end
end)
check("A limit on either copy prevents a duplicate ring", "WARRIOR", function()
  local ring = item(234016,"FINGER",{ITEM_MOD_STRENGTH_SHORT=12},60)
  local copy = ring..":0"
  info[copy],stats[copy],worn[11],rewards[1]=info[ring],stats[ring],copy,ring
  for _,readable in ipairs({ring,copy}) do
    for _,unique in ipairs({true,false}) do
      C_Item = {
        GetItemUniqueness=function(link) if link==readable and not unique then return 10001,1 end end,
        GetItemUniquenessByID=function(link) if link==readable and unique then return true end end,
      }
      assert(not QuestRelay:ItemUpgrade(ring,"fury",12),"the second slot would hold an illegal duplicate")
      near(QuestRelay:ItemUpgrade(ring,"fury",11),0)
      assert(not QuestRelay:BestUpgrade(1,"fury"),"a legal replacement is a tie")
    end
  end
end)
check("Secret player health is safe when rating resistances", "WARRIOR", function()
  local gear = item(273884,"LEGS")
  local base=QuestRelay:ItemScore(gear,"protection")
  QuestRelayDB.settings.gearResistance=4
  function UnitLevel() return 60 end
  function UnitHealthMax() return 6000 end
  assert(QuestRelay:ItemScore(gear,"protection")>base)
  function issecretvalue(value) return value==6000 end
  near(QuestRelay:ItemScore(gear,"protection"),base)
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
    worn[10] = gloves -- the fixed 3% is separate from the 75 rating
    near(QuestRelay:ItemUpgrade(plain,spec),-rest-0.5*weight)
  end
end)
check("Round exact half percentages after subtracting item scores", "PRIEST", function()
  rating[8],worn[11] = 55,item(17713,"FINGER")
  local gain, share = QuestRelay:ItemUpgrade(item(13345,"FINGER"),"shadow",11)
  near(share,0.035)
  assert(QuestRelay:GearChangeText(gain,share)=="+4%")
  assert(QuestRelay:GearChangeText(-41.52,-41.52/48)=="-87%")
  assert(QuestRelay:GearChangeText(gain,0.03499999)=="+3%")
end)
check("Score points round at the cent and half-cent boundaries", "ROGUE", function()
  worn[7] = item(4909,"LEGS")
  local change = QuestRelay:ItemUpgrade(item(15202,"LEGS"),"combat",7)
  near(change,0.01)
  assert(QuestRelay:GearChangeText(change)=="+0.01 pts")
  assert(QuestRelay:GearChangeText(-change)=="-0.01 pts")
  assert(QuestRelay:GearChangeText(0.00999999)=="+<0.01 pts")
  assert(QuestRelay:GearChangeText(14.745)=="+14.75 pts")
  assert(QuestRelay:GearChangeText(-24.575)=="-24.58 pts")
end)
check("Small negative scores have a sign without rounding to negative zero", "MAGE", function()
  local link = item(990105,"NECK",{ITEM_MOD_SPIRIT_SHORT=5,ITEM_MOD_HASTE_RATING_SHORT=2},60)
  QuestRelay:SetActiveSpec("fire")
  local message, tooltip, printMessage = nil, GameTooltip, QuestRelay.Print
  GameTooltip = {GetItem=function() return "Neck",link end}
  function QuestRelay:Print(text) message=text end
  SlashCmdList.QUESTRELAY("gear")
  GameTooltip, QuestRelay.Print = tooltip, printMessage
  assert(message:find("swap score -<0.01, gain -<0.01 pts",1,true),message)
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
-- For every build, the same final equipment must have the same value
-- regardless of whether the ring or the trinket was swapped first.
for name in pairs(QuestRelay.ForeverPresets) do
  local job, spec = name:match("^(%u+)%.(.+)$")
  check("Cap crossings and retained trinkets for "..name, job, function()
    local ring, eye = item(23018,"FINGER"),item(13968,"TRINKET")
    local oldRing, oldTrinket = item(13345,"FINGER"),item(11122,"TRINKET")
    local function equip(link,slot,change)
      local gain = assert(QuestRelay:ItemUpgrade(link,spec,slot))
      worn[slot] = link
      for i=6,8 do rating[i]=rating[i]+change end
      return gain
    end
    for _,base in ipairs({0,51,70,75,80,95,155,160,165,170,195,265,270}) do
      worn[11],worn[13],rating[6],rating[7],rating[8] = oldRing,oldTrinket,base,base,base
      local net = equip(ring,11,10)
      net = net + equip(eye,13,0)
      net = net + equip(oldRing,11,-10)
      net = net + equip(oldTrinket,13,0)
      near(net,0)
    end
  end)
end
check("A Hunter cannot Auto Shot with thrown weapons", "HUNTER", function()
  worn[18]=item(16622,"RANGED")
  rewards={item(20814,"THROWN"),item(287075,"THROWN")}
  for _,spec in ipairs({"beastmastery","marksmanship","survival"}) do
    near(QuestRelay:ItemScore(rewards[1],spec),0)
    near(QuestRelay:ItemScore(rewards[2],spec),14*0.34)
    assert(QuestRelay:ItemUpgrade(rewards[2],spec)<0)
    assert(not QuestRelay:BestUpgrade(2,spec))
    near(QuestRelay:ItemScore(item(990110,"THROWN",{ITEM_MOD_AGILITY_SHORT=5},60),spec),5)
  end
end)
check("The gear command uses the same localized armor slot as the tooltip", "HUNTER", function()
  local gloves = item(13255,"HAND")
  worn[10], rating[7] = item(15063,"HAND"), 50
  local slot, message
  local previous = INVTYPE_HAND
  INVTYPE_HAND = "Hands"
  GameTooltip = {GetItem=function() return "Trueaim Gauntlets",gloves end,
    AddLine=function() end, AddDoubleLine=function(_,label) slot=label end}
  function QuestRelay:Print(text) message=text end
  tooltipHook(GameTooltip)
  SlashCmdList.QUESTRELAY("gear")
  INVTYPE_HAND = previous
  assert(slot=="Hands" and message:find(": "..slot..", ilvl 59",1,true) and message:find("+82%",1,true),message)
end)
check("A faster starter bow cannot win on endgame attack frequency alone", "HUNTER", function()
  local short, kolkar, recurve = item(2505,"RANGED"), item(286729,"RANGED"), item(2507,"RANGED")
  local scoped = "item:2505:30"
  info[scoped] = info[short]
  for _, spec in ipairs({"survival","marksmanship","beastmastery"}) do
    worn[18], rewards = kolkar, {short,recurve}
    assert(QuestRelay:ItemUpgrade(short,spec)<0)
    assert(QuestRelay:BestUpgrade(2,spec)==2)
    local score, estimated = QuestRelay:ItemScore(short,spec)
    assert(estimated)
    near(QuestRelay:ItemScore(scoped,spec)-score,2.63/2+0.21)
  end
end)
check("A Sniper Scope can reverse the upgrade from Thorium Rifle to Smokey's launcher", "HUNTER", function()
  local rifle, scope = item(15995,"RANGEDRIGHT"), "item:15995:664"
  local launcher = item(16992,"RANGEDRIGHT")
  worn[18], info[scope] = rifle, info[rifle]
  local plain = QuestRelay:ItemUpgrade(launcher,"marksmanship")
  assert(plain > 0)
  local extra = 7 * (2.63 / 2.5 + 0.21)
  for _, dps in ipairs({0,24.2,27}) do
    stats[scope] = {ITEM_MOD_DAMAGE_PER_SECOND_SHORT=dps}
    worn[18] = rifle
    near(QuestRelay:ItemUpgrade(scope,"marksmanship"),extra)
    worn[18] = scope
    near(QuestRelay:ItemUpgrade(launcher,"marksmanship"),plain-extra)
    assert(QuestRelay:ItemUpgrade(launcher,"marksmanship") < 0)
  end
end)
check("Either stat reader can report a scoped weapon's live DPS", "HUNTER", function()
  local scope, spec = "item:15995:664", "marksmanship"
  info[scope],worn[18] = info[item(15995,"RANGEDRIGHT")],scope
  rewards[1] = item(17717,"RANGEDRIGHT")
  local live = {ITEM_MOD_DAMAGE_PER_SECOND_SHORT=28}
  stats[scope] = live
  local gain = QuestRelay:ItemUpgrade(rewards[1],spec)
  assert(gain < 0)
  for _,partial in ipairs({0,24.2,27}) do
    local base = {ITEM_MOD_DAMAGE_PER_SECOND_SHORT=partial}
    for _,modern in ipairs({live,base}) do
      stats[scope] = modern==live and base or live
      C_Item = {GetItemStats=function(link) if link==scope then return modern end end}
      near(QuestRelay:ItemUpgrade(rewards[1],spec),gain)
      assert(not QuestRelay:BestUpgrade(1,spec))
    end
  end
end)
check("Striking contributes damage only to the enchanted hand", "ROGUE", function()
  local dagger, enchanted = item(7947,"WEAPON"), "item:7947:1897"
  info[enchanted] = info[dagger]
  local hidden = {}
  function issecretvalue(v) return v == hidden end
  for _, hand in ipairs({16,17}) do
    local extra = (hand==16 and 10.57 or 2.93)*5/1.7
    for _,damage in ipairs({0,5}) do
      stats[enchanted] = {ITEM_MOD_DAMAGE_PER_SECOND_SHORT=30.3, ITEM_MOD_PHYSICAL_DAMAGE_DONE_SHORT=damage}
      near(QuestRelay:ItemScore(enchanted,"combat",hand)-QuestRelay:ItemScore(dagger,"combat",hand),extra)
      if damage == 5 then
        C_Item = {GetItemStats=function(link)
          if link == enchanted then return {ITEM_MOD_PHYSICAL_DAMAGE_DONE_SHORT=hidden} end
        end}
        near(QuestRelay:ItemScore(enchanted,"combat",hand),QuestRelay:ItemScore(dagger,"combat",hand)+extra)
        stats[enchanted] = {ITEM_MOD_DAMAGE_PER_SECOND_SHORT=30.3}
        near(QuestRelay:ItemScore(enchanted,"combat",hand),QuestRelay:ItemScore(dagger,"combat",hand)+extra)
        C_Item = nil
      end
    end
  end
end)
check("Scopes and Falcon's Call grant fixed Hit and consume room under the cap", "HUNTER", function()
  local rifle, scope = item(18282,"RANGEDRIGHT"),"item:18282:2523"
  info[scope],worn[18] = info[rifle],rifle
  QuestRelay:SetActiveSpec("survival")
  for _, n in ipairs({10,60,80}) do
    rating[7] = n
    near(QuestRelay:ItemUpgrade(scope,"survival"),math.min(30,80-n)*1.32)
  end
  assert(QuestRelay:ItemDeltas(scope,18):find("+3%% Hit"))
  rating[7],worn[18] = 60,scope
  near(QuestRelay:ItemUpgrade(rifle,"survival"),-20*1.32)
  local helm, falcon = item(278436,"HEAD"),"item:278436:2586"
  info[falcon],worn[1] = info[helm],helm
  local capped = QuestRelay:ItemUpgrade(falcon,"survival")
  assert(QuestRelay:ItemDeltas(falcon,1):find("+1%% Hit"))
  rating[7] = 10
  near(QuestRelay:ItemUpgrade(falcon,"survival")-capped,13.2)
end)
check("Trueaim fills the ranged Hit cap even if the modifier API is missing or reads zero", "HUNTER", function()
  local gloves, plain = item(13255,"HAND"),item(15063,"HAND")
  local old, new = item(11862,"FINGER"),item(17713,"FINGER")
  local function swap(slot,link)
    local gain=QuestRelay:ItemUpgrade(link,"marksmanship",slot)
    worn[slot]=link
    rating[7]=worn[11]==new and 70 or 60
    return gain
  end
  for _,mode in ipairs({"absent","zero","live"}) do
    if mode~="absent" then
      function GetRangedHitModifier() return mode=="live" and worn[10]==gloves and 3 or 0 end
    end
    worn[10],worn[11],rating[7]=plain,old,60
    local first=swap(10,gloves)
    local second=swap(11,new)
    near(second,-4*0.34)
    local third=swap(10,plain)
    near(first+second+third+swap(11,old),0)
  end
end)
check("Shared AP also raises the ranged total on a fixed enchanted shoulder", "HUNTER", function()
  local shoulder = "item:12927:2606"
  info[shoulder] = {"INVTYPE_SHOULDER",61}
  stats[shoulder] = {ITEM_MOD_ATTACK_POWER_SHORT=60}
  local shared = QuestRelay:ItemScore(shoulder,"marksmanship")
  stats[shoulder].ITEM_MOD_RANGED_ATTACK_POWER_SHORT = 60
  near(QuestRelay:ItemScore(shoulder,"marksmanship"),shared)
  local hidden = {}
  function issecretvalue(value) return value == hidden end
  stats[shoulder].ITEM_MOD_RANGED_ATTACK_POWER_SHORT = hidden
  near(QuestRelay:ItemScore(shoulder,"marksmanship"),shared)
  stats[shoulder].ITEM_MOD_RANGED_ATTACK_POWER_SHORT = 66
  near(QuestRelay:ItemScore(shoulder,"marksmanship"),shared + 6*0.34)
end)
check("Shared attack power on a rolled shoulder enchant also benefits ranged attacks", "HUNTER", function()
  local shoulder = "item:15686:2606:0:0:0:0:12733"
  info[shoulder], worn[3] = {"INVTYPE_SHOULDER",63}, shoulder
  local mantle = item(16679,"SHOULDER")
  for _,ap in ipairs({72,42,30}) do
    for _,rap in ipairs({72,42,30,0}) do
      stats[shoulder] = {ITEM_MOD_ATTACK_POWER_SHORT=ap,ITEM_MOD_RANGED_ATTACK_POWER_SHORT=rap}
      near(QuestRelay:ItemUpgrade(mantle,"marksmanship"),-6.34)
    end
  end
  stats[shoulder] = {ITEM_MOD_ATTACK_POWER_SHORT=80}
  near(QuestRelay:ItemUpgrade(mantle,"marksmanship"),-6.34-8*0.34)
  local secret, partial = {}, {}
  function issecretvalue(v) return v == secret end
  C_Item = {GetItemStats=function(link) if link==shoulder then return partial end end}
  for _,ap in ipairs({42,30,72}) do
    for _,modern in ipairs({true,false}) do
      partial = {RESISTANCE0_NAME=modern and secret or 253,ITEM_MOD_ATTACK_POWER_SHORT=ap}
      stats[shoulder] = {RESISTANCE0_NAME=modern and 253 or secret,ITEM_MOD_ATTACK_POWER_SHORT=ap}
      near(QuestRelay:ItemUpgrade(mantle,"marksmanship"),-6.34)
    end
  end
  C_Item,issecretvalue = nil,nil
  info[shoulder][2] = 64
  stats[shoulder] = {ITEM_MOD_ATTACK_POWER_SHORT=42}
  near(QuestRelay:ItemUpgrade(mantle,"marksmanship"),3.86)
  local plain = "item:15686:0:::::12733"
  info[plain],worn[3] = {"INVTYPE_SHOULDER",63},plain
  stats[plain] = {ITEM_MOD_ATTACK_POWER_SHORT=50}
  near(QuestRelay:ItemUpgrade(mantle,"marksmanship"),3.86-8*0.34)
end)
check("The armor on a rolled shoulder survives an AP-only read", "PALADIN", function()
  local shoulder = "item:15686:2606:0:0:0:0:12733"
  info[shoulder], worn[3] = {"INVTYPE_SHOULDER",63}, shoulder
  rewards[1] = item(14806,"SHOULDER")
  for _,armor in ipairs({253,0}) do
    stats[shoulder] = {RESISTANCE0_NAME=armor,ITEM_MOD_ATTACK_POWER_SHORT=72,ITEM_MOD_RANGED_ATTACK_POWER_SHORT=72}
    near(QuestRelay:ItemUpgrade(rewards[1],"protection"),-50.6451)
    assert(not QuestRelay:BestUpgrade(1,"protection"))
  end
end)
check("A fixed enchanted hammer and the Well-used Sword tie", "ROGUE", function()
  local mace = "item:781:250"
  info[mace] = {"INVTYPE_WEAPONMAINHAND",9,4}
  worn[16], rewards[1] = mace,item(1008,"WEAPONMAINHAND")
  info[rewards[1]][3] = 7
  assert(QuestRelay:ItemUpgrade(rewards[1],"combat",16)==0)
  assert(not QuestRelay:BestUpgrade(1,"combat"))
end)
check("Striking can tie the DPS of a different speed weapon", "ROGUE", function()
  local mace = "item:15225:1897:::::12740"
  info[mace] = {"INVTYPE_WEAPONMAINHAND",33,4}
  worn[16], worn[17], rewards[1] = mace, item(17752,"WEAPON"), item(271804,"WEAPONMAINHAND")
  info[worn[17]][3], info[rewards[1]][3] = 15, 4
  stats[mace] = {ITEM_MOD_DAMAGE_PER_SECOND_SHORT=17.0,ITEM_MOD_STAMINA_SHORT=3}
  for _,dps in ipairs({51/2.7,18.9,18.89,18.889,18.8889}) do
    stats[rewards[1]] = {ITEM_MOD_DAMAGE_PER_SECOND_SHORT=dps}
    local change = QuestRelay:ItemUpgrade(rewards[1],"combat",16)
    assert(change == 0, tostring(change))
    assert(not QuestRelay:ItemDeltas(rewards[1],16):find("DPS"))
    assert(not QuestRelay:BestUpgrade(1,"combat"))
  end
end)
check("A small DPS advantage over enchanted Eluvi'ana is still an upgrade", "ROGUE", function()
  local sword, dagger = "item:276188:805",item(5093,"WEAPON")
  info[sword],info[dagger][3] = {"INVTYPE_WEAPON",15,7},15
  worn[16],rewards[1] = sword,dagger
  near(QuestRelay:ItemUpgrade(dagger,"combat",16),0.12435294)
  assert(QuestRelay:BestUpgrade(1,"combat")==1)
  worn[16] = dagger
  near(QuestRelay:ItemUpgrade(sword,"combat",16),-0.12435294)
end)
check("Rounding the catalog DPS a second time cannot erase a scope", "HUNTER", function()
  local plain, scoped = item(18482,"RANGEDRIGHT"),"item:18482:664"
  info[scoped],worn[18],rewards[1] = info[plain],scoped,plain
  for _,dps in ipairs({27.954,27.955,27.9545,61.5/2.2}) do
    stats[scoped] = {ITEM_MOD_DAMAGE_PER_SECOND_SHORT=dps}
    near(QuestRelay:ItemUpgrade(plain,"marksmanship"),-7*(2.63/2.2+0.21))
    assert(not QuestRelay:BestUpgrade(1,"marksmanship"))
  end
end)
check("A scoped Archstrike Bow ties Screeching Bow", "HUNTER", function()
  local bow = "item:15289:30:::::12740"
  info[bow] = {"INVTYPE_RANGED",65}
  worn[18], rewards[1] = bow,item(18729,"RANGED")
  -- The last two values are single-precision copies of the three-decimal
  -- base DPS and scoped total respectively.
  for _,dps in ipairs({0,30.217391,30.2174,30.2,30.7,30.216999053955,30.652000427246}) do
    stats[bow] = {ITEM_MOD_DAMAGE_PER_SECOND_SHORT=dps}
    stats[rewards[1]] = {ITEM_MOD_DAMAGE_PER_SECOND_SHORT=30.65}
    assert(QuestRelay:ItemUpgrade(rewards[1],"marksmanship",18)==0)
    assert(not QuestRelay:BestUpgrade(1,"marksmanship"))
  end
end)
check("Rounding Swiftwind DPS cannot reverse the Highland Bow upgrade", "HUNTER", function()
  local crossbow = item(13038,"RANGEDRIGHT")
  worn[18], rewards[1] = crossbow, item(19114,"RANGED")
  for _,dps in ipairs({21.25,21.3,21.2}) do
    stats[crossbow] = {ITEM_MOD_DAMAGE_PER_SECOND_SHORT=dps}
    near(QuestRelay:ItemUpgrade(rewards[1],"marksmanship"),0.102)
    assert(QuestRelay:BestUpgrade(1,"marksmanship")==1)
  end
  stats[crossbow] = {ITEM_MOD_DAMAGE_PER_SECOND_SHORT=21.4}
  assert(QuestRelay:ItemUpgrade(rewards[1],"marksmanship")<0, "preserve a distinct live total")
  for _,dps in ipairs({21.25,21.3,21.2}) do
    C_Item = {GetItemStats=function(link)
      if link==crossbow then return {ITEM_MOD_DAMAGE_PER_SECOND_SHORT=dps} end
    end}
    assert(not QuestRelay:BestUpgrade(1,"marksmanship"), "the second reader can supply a distinct live total")
  end
end)
check("A random bow's scope applies to the equipped cap and to swaps", "HUNTER", function()
  local bow, scope = "item:15296:0:::::12722","item:15296:2523:::::12722"
  info[bow] = {"INVTYPE_RANGED",63}
  info[scope] = info[bow]
  stats[bow] = {ITEM_MOD_DAMAGE_PER_SECOND_SHORT=50/1.7,ITEM_MOD_STRENGTH_SHORT=6,ITEM_MOD_STAMINA_SHORT=6}
  stats[scope] = stats[bow]
  worn[18],worn[11],rating[7] = scope,item(11862,"FINGER"),50
  local ring = item(17713,"FINGER")
  near(QuestRelay:ItemUpgrade(ring,"marksmanship",11),-1.36)
  C_TooltipInfo = {GetHyperlink=function() return {lines={{leftText="Speed 1.70"}}} end}
  local loss = QuestRelay:ItemUpgrade(bow,"marksmanship")
  C_TooltipInfo = nil
  near(loss,-30*1.32)
end)
check("A Hawkeye Bow scope counts once on a known roll", "HUNTER", function()
  local bow, scope = "item:15296:0:::::12722","item:15296:664:::::12722"
  info[bow] = {"INVTYPE_RANGED",63}
  info[scope] = info[bow]
  stats[bow] = {ITEM_MOD_DAMAGE_PER_SECOND_SHORT=29.4,ITEM_MOD_STRENGTH_SHORT=6,ITEM_MOD_STAMINA_SHORT=6}
  worn[18] = bow
  for _,dps in ipairs({50/1.7,29.4,57/1.7,33.5}) do
    stats[scope] = {ITEM_MOD_DAMAGE_PER_SECOND_SHORT=dps,ITEM_MOD_STRENGTH_SHORT=6,ITEM_MOD_STAMINA_SHORT=6}
    near(QuestRelay:ItemUpgrade(scope,"marksmanship"),7*(2.63/1.7+0.21))
  end
  stats[scope] = nil
  assert(select(4,QuestRelay:ItemUpgrade(scope,"marksmanship")))
end)
check("Reduced caster damage uses the weapon's actual suffix", "WARRIOR", function()
  local normal, caster = "item:15257:1897:::::12721","item:15257:1897:::::12911"
  info[normal], info[caster] = {"INVTYPE_2HWEAPON",62,8},{"INVTYPE_2HWEAPON",62,8}
  stats[normal], stats[caster] = {},{}
  local one = select(3,QuestRelay:ItemScore(normal,"arms",16))
  local two = select(3,QuestRelay:ItemScore(caster,"arms",16))
  near(one and one.ITEM_MOD_DAMAGE_PER_SECOND_SHORT,110.5/2.2)
  near(two and two.ITEM_MOD_DAMAGE_PER_SECOND_SHORT,84/2.2)
end)
check("An identified weapon roll can still gain Defense from its inventory tooltip", "WARRIOR", function()
  local sword = "item:15257:1897:::::12911"
  worn[16], rewards[1] = sword, item(19106,"2HWEAPON")
  info[sword] = {"INVTYPE_2HWEAPON",62,8}
  stats[sword] = {ITEM_MOD_DAMAGE_PER_SECOND_SHORT=84/2.2}
  local baseline = QuestRelay:ItemUpgrade(rewards[1],"protection",16)
  local previous = C_TooltipInfo
  C_TooltipInfo = {GetHyperlink=function(link)
    if link==sword then return {lines={{leftText="Loading..."}}} end
  end}
  local best, pending = QuestRelay:BestUpgrade(1,"protection")
  C_TooltipInfo.GetInventoryItem = function(_,slot)
    if slot==16 then return {hyperlink=sword,lines={{leftText="Equip: Increased Defense +3."}}} end
  end
  local ready = QuestRelay:BestUpgrade(1,"protection")
  local gain = QuestRelay:ItemUpgrade(rewards[1],"protection",16)
  C_TooltipInfo = previous
  assert(not best and pending,"do not commit to a choice while the only tooltip is still loading")
  assert(ready==1,"an equipment tooltip resolves the upgrade even if the item link is still loading")
  near(gain,baseline-3*0.32)
end)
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
check("Zero Hit readings cannot erase rating on the equipped outfit", "WARRIOR", function()
  worn[1], worn[2], worn[10] = item(12640,"HEAD"), item(18404,"NECK"), item(19686,"HAND")
  worn[11], worn[12] = item(17713,"FINGER"), item(11862,"FINGER")
  worn[13], worn[15], worn[18] = item(278990,"TRINKET"), item(3475,"CLOAK"), item(12651,"RANGED")
  local ring = item(13098,"FINGER")
  rating[6] = 90
  local live, ratio, _, _, slot = QuestRelay:ItemUpgrade(ring,"fury")
  assert(slot=="Ring top" and live>0)
  rating[6] = 0
  local sheet = {}
  local gain, share, estimated, _, replacement = QuestRelay:ItemUpgrade(ring,"fury",nil,sheet)
  near(gain,live)
  near(share,ratio)
  assert(estimated and replacement==slot and sheet.equippedHit)
  near(sheet.melee.total,9)
  info[worn[15]] = nil
  assert(select(4,QuestRelay:ItemUpgrade(ring,"fury")),"wait for missing Hit data during a zero read")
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
check("A zero bonus read cannot erase positive Hit rating", "WARRIOR", function()
  worn[16], worn[17], worn[1] = item(5267,"WEAPON"),item(13015,"WEAPON"),item(12620,"HEAD")
  rewards[1], rating[6] = item(18479,"HEAD"), 80
  local bonus = GetCombatRatingBonus
  near(QuestRelay:ItemUpgrade(rewards[1],"fury"), -9.5)
  function GetCombatRatingBonus(index) return index == 6 and 0 or bonus(index) end
  function GetCombatRatingBonusForCombatRatingValue(_,n) return n / 10 end
  local gain, pick = QuestRelay:ItemUpgrade(rewards[1],"fury"), QuestRelay:BestUpgrade(1,"fury")
  GetCombatRatingBonus, GetCombatRatingBonusForCombatRatingValue = bonus, nil
  near(gain, -9.5)
  assert(not pick)
end)
check("Dual wield to two-handed at 9% hit", "WARRIOR", function()
  worn[16], worn[17], worn[11] = item(5267,"WEAPON"),item(13015,"WEAPON"),item(19384,"FINGER")
  rating[6] = 90
  local maul = item(18531,"2HWEAPON")
  local atNine = QuestRelay:ItemUpgrade(maul,"fury")
  rating[6] = 80
  local atEight = QuestRelay:ItemUpgrade(maul,"fury")
  near(atEight-atNine,10*1.69)
  assert(atEight<0, "WoWSims favors keeping these two weapons for Fury")
end)
check("Painweaver Band cannot discard dual-wield Physical Damage on a ring", "WARRIOR", function()
  worn[16],worn[17] = item(279908,"WEAPON"),item(280012,"WEAPON")
  info[worn[16]][3],info[worn[17]][3] = 0,7
  worn[11],worn[12],rating[6] = item(21189,"FINGER"),item(19384,"FINGER"),90
  local painweaver = item(13098,"FINGER")
  local baseline = 4*7.28 + 10*5.03/3
  local gain,share,_,_,slot = QuestRelay:ItemUpgrade(painweaver,"arms")
  near(gain,12+14*2.32-baseline)
  near(share,gain/baseline)
  assert(gain<0 and slot=="Ring top")
  near(QuestRelay:ItemScore(worn[11],"arms"),4*4.69+10*5.03)
end)
check("Dual wield changes shared damage on the retained sword, ring and gloves once", "WARRIOR", function()
  local talon, off = item(280012,"WEAPON"),item(12939,"WEAPONOFFHAND")
  info[talon][3],info[off][3] = 7,7
  local shield, maul = item(19321,"SHIELD"),item(18531,"2HWEAPON")
  worn[16],worn[17],worn[11],worn[10],rating[6] = talon,shield,item(21189,"FINGER"),item(13255,"HAND"),60
  local sword = 16+41.3889*(5.23+3.61*1.8)+126.10*(1.8-2.8)+159.79
  local other = 41.3889*2.45-22.91*(1.8-1.7)+63.49
  near(QuestRelay:ItemScore(talon,"arms",16),sword+2*7.28)
  local gain = QuestRelay:ItemUpgrade(off,"arms",17)
  near(gain,other+(2+4+1)*(7.28-4.69))
  worn[17]=off
  near(QuestRelay:ItemUpgrade(shield,"arms",17),-gain)
  near(QuestRelay:ItemUpgrade(maul,"arms",16),
    QuestRelay:ItemScore(maul,"arms",16)-sword-other-2*7.28-(4+1)*(7.28-4.69))
  worn[17]=shield
  near(QuestRelay:ItemUpgrade(maul,"arms",16),QuestRelay:ItemScore(maul,"arms",16)-sword-2*4.69)
end)
check("Sword of Zeal's estimated Physical Damage follows the current setup", "WARRIOR", function()
  local zeal, off, shield = item(6622,"WEAPONMAINHAND"),item(12939,"WEAPONOFFHAND"),item(19321,"SHIELD")
  info[zeal][3],info[off][3] = 7,7
  worn[16],worn[17] = zeal,shield
  local sheet = {}
  local arms = QuestRelay:ItemUpgrade(off,"arms",17,sheet)
  local protection = QuestRelay:ItemUpgrade(off,"protection",17,sheet)
  near(protection,QuestRelay:ItemUpgrade(off,"protection",17))
  QuestRelayDB.settings.gearEstimateEffects = false
  near(arms-QuestRelay:ItemUpgrade(off,"arms",17),3.93469*(7.28-4.69))
  near(protection-QuestRelay:ItemUpgrade(off,"protection",17),3.93469*(1.41-1.34))
end)
check("With confirmed ratings only a change in Physical Damage weight needs the retained ring", "WARRIOR", function()
  local talon, off, dagger = item(280012,"WEAPON"),item(12939,"WEAPONOFFHAND"),item(5267,"WEAPON")
  info[talon][3],info[off][3],info[dagger][3] = 7,7,15
  worn[16],worn[11],rating[6] = talon,"item:21189",60
  assert(select(4,QuestRelay:ItemUpgrade(off,"fury",17)), "cannot confirm zero Expertise during a setup change")
  rating[24] = 10
  assert(select(4,QuestRelay:ItemUpgrade(off,"arms",17)))
  assert(QuestRelay:ItemUpgrade(off,"fury",17))
  worn[17]=dagger
  assert(QuestRelay:ItemUpgrade(off,"arms",17))
  worn[17]=item(19321,"SHIELD")
  local ring = item(21189,"FINGER")
  local baseline = QuestRelay:ItemUpgrade(off,"arms",17)
  local sheet, reads = {}, 0
  C_Item = {GetItemStats=function(link)
    if link==ring then
      reads=reads+1
      return {ITEM_MOD_PHYSICAL_DAMAGE_DONE_SHORT=5}
    end
  end}
  near(QuestRelay:ItemUpgrade(off,"arms",17,sheet),baseline+7.28-4.69)
  assert(QuestRelay:ItemUpgrade(off,"protection",17,sheet))
  assert(reads==1,"use the same equipment for retained Block and Physical Damage")
end)
check("Pre-raid Arms favors a two-hander and Fury favors the pair", "WARRIOR", function()
  local main,off = item(22378,"WEAPON"),item(18737,"WEAPON")
  info[main][3],info[off][3] = 7,0
  worn[16],worn[17],rating[6] = main,off,80
  for _,id in ipairs({12784,18520,13167,18759,18531}) do
    local two = item(id,"2HWEAPON")
    assert(QuestRelay:ItemUpgrade(two,"arms")>0)
    assert(QuestRelay:ItemUpgrade(two,"fury")<0)
  end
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
check("Warrior one-hand swaps value both weapons and the hand that uses them", "WARRIOR", function()
  local cleaver, talon, fist = item(279908,"WEAPON"),item(280012,"WEAPON"),item(22317,"WEAPON")
  info[cleaver][3],info[talon][3],info[fist][3] = 0,7,13 -- axe, sword, fist
  worn[16], worn[17], rating[6] = cleaver,talon,51
  local function scores()
    local rows = {}
    tooltipHook({GetItem=function() return "Lefty's Brass Knuckle",fist end, AddLine=function() end,
      AddDoubleLine=function(_,hand,text) rows[hand]=text:gsub("|c%x%x%x%x%x%x%x%x",""):gsub("|r","") end})
    return rows
  end
  local first = scores()
  -- The slower Cleaver wins the main hand. Talon and Lefty's are close in
  -- the off hand. Removing raid buffs reversed their order in WoWSims.
  local gain, share, estimated = QuestRelay:ItemUpgrade(fist,"fury",17)
  assert(estimated and math.abs(share)<0.03,first["Off hand"])
  assert(QuestRelay:ItemUpgrade(fist,"fury",16)<0,first["Main hand"])
  assert(first["Off hand"]:find("Arms ~-",1,true),first["Off hand"])
  assert(first["Off hand"]:find("Protection ~-12%",1,true),first["Off hand"])
  local _,_,_,_,bestHand = QuestRelay:ItemUpgrade(fist,"fury")
  assert(bestHand=="Off hand")
  worn[17] = fist
  near(QuestRelay:ItemUpgrade(talon,"fury",17),-gain)
  worn[16],worn[17] = talon,cleaver
  local second = scores()
  assert(second["Off hand"]:find("Arms ~+",1,true),second["Off hand"])
  assert(second["Off hand"]:find("Fury ~+2%",1,true),second["Off hand"])
  assert(second["Off hand"]:find("Protection ~-5%",1,true),second["Off hand"])
  assert(QuestRelay:ItemUpgrade(fist,"fury",16)<0,second["Main hand"])
  for _,spec in ipairs({"arms","fury","protection"}) do
    near(QuestRelay:ItemUpgrade(cleaver,spec,17),0)
  end
  -- A one-handed weapon used with a shield keeps its usual preset.
  worn[17] = item(19321,"SHIELD")
  near(QuestRelay:ItemUpgrade(fist,"protection",16),
    QuestRelay:ItemScore(fist,"protection",16)-QuestRelay:ItemScore(talon,"protection",16))
end)
check("Fury off-hand scores agree before and after equipping", "WARRIOR", function()
  local axe, sword = item(871,"WEAPON"), item(12939,"WEAPONOFFHAND")
  worn[16], worn[17] = item(279908,"WEAPON"), axe
  QuestRelay:SetActiveSpec("fury")
  local message
  GameTooltip = {GetItem=function() return "Dal'Rend's Tribal Guardian",sword end,
    IsEquippedItem=function() return worn[17]==sword end}
  function QuestRelay:Print(text) message=text end
  local old = select(6,QuestRelay:ItemUpgrade(axe,"fury",17))
  local gain, share, _, _, _, projected = QuestRelay:ItemUpgrade(sword,"fury",17)
  SlashCmdList.QUESTRELAY("gear")
  assert(message:find("~+5%",1,true) and message:find(string.format("swap score ~%.2f,",projected),1,true),message)
  worn[17] = sword
  SlashCmdList.QUESTRELAY("gear")
  assert(message:find("Equipped") and message:find(string.format("score ~%.2f",projected),1,true),message)
  local change, _, approximate = QuestRelay:ItemUpgrade(sword,"fury",17)
  assert(change==0 and not approximate)
  local equipped = select(6,QuestRelay:ItemUpgrade(sword,"fury",17))
  local reverse, reverseShare, _, _, _, restored = QuestRelay:ItemUpgrade(axe,"fury",17)
  near(old,168.017217+324.52*(53/1.5)/40)
  near(equipped,151.880889+324.52)
  near(gain,21.724339)
  near(projected,equipped)
  near(restored,old)
  near(gain,equipped-old)
  near(share,gain/old)
  near(reverse,-gain)
  near(reverseShare,reverse/equipped)
end)
check("Gear diagnostics distinguish the swap with Dal'Rend's set bonus from the equipped item", "WARRIOR", function()
  worn[16], worn[17] = item(12940,"WEAPONMAINHAND"), item(871,"WEAPON")
  local sword, message = item(12939,"WEAPONOFFHAND")
  QuestRelay:SetActiveSpec("fury")
  GameTooltip = {GetItem=function() return "Tribal Guardian",sword end}
  function QuestRelay:Print(text) message=text end
  SlashCmdList.QUESTRELAY("gear")
  assert(message:find("swap score ~526.40,",1,true),message)
  worn[17]=sword
  SlashCmdList.QUESTRELAY("gear")
  assert(message:find("Equipped") and message:find("score ~476.40",1,true) and not message:find("swap score"),message)
end)
check("Arms Weaponmaster grants armor ignore only once", "WARRIOR", function()
  local function weapon(id,subclass)
    local link = item(id,"WEAPON",{ITEM_MOD_DAMAGE_PER_SECOND_SHORT=40},60)
    info[link][3] = subclass
    QuestRelay.ForeverGear[id]={level=60,speed=1.8,dps=40}
    return link
  end
  local mace, fist = weapon(993201,4),weapon(993202,13)
  worn[16],worn[17] = weapon(993203,4),fist
  near(QuestRelay:ItemUpgrade(mace,"arms",17),0)
  worn[16] = weapon(993204,13)
  near(QuestRelay:ItemUpgrade(mace,"arms",17),63.01)
  near(QuestRelay:ItemUpgrade(mace,"fury",17),0)
  -- A weak second mace cannot reduce the stronger mace's existing bonus.
  local weakMace, weakFist = weapon(993205,4), weapon(993206,13)
  stats[weakMace].ITEM_MOD_DAMAGE_PER_SECOND_SHORT = 25
  stats[weakFist].ITEM_MOD_DAMAGE_PER_SECOND_SHORT = 25
  worn[16],worn[17] = weakFist,mace
  near(QuestRelay:ItemUpgrade(weakMace,"arms",16),0)
  worn[16],worn[17] = weakMace,fist
  near(QuestRelay:ItemUpgrade(mace,"arms",17),63.01*(1-25/40))
end)
check("Arms keeps Serenity's armor reduction with Swiftstrike Cudgel", "WARRIOR", function()
  local fang, serenity = item(9467,"WEAPON"), item(12781,"WEAPON")
  local cudgel = item(11964,"WEAPONMAINHAND")
  info[fang][3], info[serenity][3], info[cudgel][3] = 15,4,4
  worn[16],worn[17],rewards = fang,serenity,{cudgel}
  near(QuestRelay:ItemUpgrade(cudgel,"arms",16),7.466024)
  assert(QuestRelay:BestUpgrade(1,"arms")==1)
  worn[16],rating[6] = cudgel,8
  near(QuestRelay:ItemUpgrade(fang,"arms",16),-7.466024)
end)
check("Equipping a useful off-hand weapon cannot devalue a retained fist weapon", "WARRIOR", function()
  local sword,shield = item(12939,"WEAPONOFFHAND"),item(19321,"SHIELD")
  info[sword][3] = 7
  for _,entry in ipairs({{22317,13},{279908,0},{280012,7},{5267,15},{11684,4}}) do
    local main = item(entry[1],"WEAPONMAINHAND")
    info[main][3] = entry[2]
    for _,spec in ipairs({"arms","fury"}) do
      worn[16],worn[17] = main,nil
      local adding = QuestRelay:ItemUpgrade(sword,spec,17)
      assert(adding>0, spec.." incorrectly loses points by filling an empty off hand with a sword")
      worn[17]=sword
      local removing, share = QuestRelay:ItemUpgrade(shield,spec,17)
      near(removing,-adding)
      near(share,-1)
    end
  end
end)
check("Returning to the original weapons through a shield or a two-hander gives zero net points", "WARRIOR", function()
  local axe, fist = item(279908,"WEAPON"),item(22317,"WEAPON")
  local sword, shield, maul = item(12939,"WEAPONOFFHAND"),item(19321,"SHIELD"),item(18531,"2HWEAPON")
  info[axe][3],info[fist][3],info[sword][3] = 0,13,7
  for _,spec in ipairs({"arms","fury","protection"}) do
    worn[16],worn[17] = axe,sword
    local function equip(link,slot)
      local gain = assert(QuestRelay:ItemUpgrade(link,spec,slot))
      worn[slot] = link
      if link==maul then worn[17]=nil end
      return gain
    end
    local net = equip(fist,16)
    net = net+equip(shield,17)
    net = net+equip(axe,16)
    net = net+equip(sword,17)
    near(net,0)
    net = equip(maul,16)
    net = net+equip(fist,16)
    net = net+equip(sword,17)
    net = net+equip(axe,16)
    near(net,0)
  end
end)
check("Hit and shield swaps give the same total in either order", "WARRIOR", function()
  local sword,shield = item(12939,"WEAPONOFFHAND"),item(19321,"SHIELD")
  local ring,other = item(19384,"FINGER"),item(13345,"FINGER")
  worn[16],worn[13] = item(12940,"WEAPONMAINHAND"),item(11815,"TRINKET")
  info[worn[16]][3],info[sword][3] = 7,7
  for _,spec in ipairs({"arms","fury","protection"}) do
    for _,base in ipairs({51,75,80,160,195,265,270}) do
      worn[11],worn[17],rating[6] = other,sword,base
      local net = QuestRelay:ItemUpgrade(ring,spec,11)
      worn[11],rating[6] = ring,base+10
      net = net + QuestRelay:ItemUpgrade(shield,spec,17)
      worn[17] = shield
      net = net + QuestRelay:ItemUpgrade(other,spec,11)
      worn[11],rating[6] = other,base
      near(net + QuestRelay:ItemUpgrade(sword,spec,17),0)
    end
  end
end)
check("Resistance uses the health of each outfit", "WARRIOR", function()
  local helm, enchanted = item(21999,"HEAD"), "item:21999:1503"
  info[enchanted],worn[1] = info[helm],helm
  near(QuestRelay:ItemUpgrade(enchanted,"protection"),150*0.115)
  near(QuestRelay:ItemUpgrade(enchanted,"fury"),0)
  worn[1] = nil
  local shield, replacement = item(12602,"SHIELD"), item(18673,"SHIELD")
  local chest, hydralick = item(12618,"CHEST"), item(13067,"CHEST")
  local hp = 4370
  function UnitHealthMax() return hp end
  function UnitLevel() return 60 end
  local function swap(slot,old,new,before,after)
    worn[slot],hp = old,before
    local gain = assert(QuestRelay:ItemUpgrade(new,"protection",slot))
    worn[slot],hp = new,after
    near(QuestRelay:ItemUpgrade(old,"protection",slot),-gain)
    return gain
  end
  QuestRelayDB.settings.gearResistance = 2
  local shields = swap(17,shield,replacement,4370,4460)
  worn[17] = nil
  local armor = swap(5,chest,hydralick,5000,4940)
  assert(armor < 0, "a loss of Stamina also reduces the value of Fire Resistance")
  near(swap(17,shield,replacement,5010,5100),shields + (90*10-640*8)*0.115/523)
  worn[5],worn[17] = nil,nil
  assert(swap(11,item(18879,"FINGER"),item(18399,"FINGER"),6500,6340)<0)
  -- Defias Enforcer retains 10 Fire Resistance at two pieces and
  -- gains 15 Stamina at three, for a net gain of six Stamina.
  worn[11],worn[1],worn[3] = nil,item(287019,"HEAD"),item(276741,"SHOULDER")
  local defias = item(287020,"CHEST")
  local fire = swap(5,hydralick,defias,5000,5060)
  QuestRelayDB.settings.gearResistance = 0
  near(fire-swap(5,hydralick,defias,5000,5060),(10*5060-20*5000)*0.115/523)
end)
check("Average Stamina and resistance on retained trinkets", "WARRIOR", function()
  local hp,auras = 7440,C_UnitAuras
  function UnitHealthMax() return hp end
  function UnitLevel() return 60 end
  local heart,mark = item(11811,"TRINKET"),item(17774,"TRINKET")
  worn[13],worn[14],worn[17] = heart,item(23042,"TRINKET"),item(12602,"SHIELD")
  QuestRelayDB.settings.gearResistance = 2
  local gain = QuestRelay:ItemUpgrade(mark,"protection",13)
  near(gain,0.21911)
  worn[13] = mark
  near(QuestRelay:ItemUpgrade(heart,"protection",13),-gain)
  local ring,fire = item(18879,"FINGER"),item(18399,"FINGER")
  worn[11] = ring
  local withFire = QuestRelay:ItemUpgrade(fire,"protection",11)
  QuestRelayDB.settings.gearResistance = 0
  local plain = QuestRelay:ItemUpgrade(fire,"protection",11)
  near(withFire-plain,((hp+57.2727-160)*15-160*(13+6.66667+8))*0.115/523)
  QuestRelayDB.settings.gearResistance = 2
  hp = hp+210
  C_UnitAuras = {GetPlayerAuraBySpellID=function(id) if id==21970 then return {spellId=id} end end}
  near(QuestRelay:ItemUpgrade(fire,"protection",11),withFire)
  QuestRelayDB.settings.gearEstimateEffects = false
  near(QuestRelay:ItemUpgrade(fire,"protection",11)-plain,((7440-160)*15-160*(13+8))*0.115/523)
  C_UnitAuras = auras
end)
check("Blackcrow versus Unsophisticated Hand Cannon across the boss hit cap", "WARRIOR", function()
  function GetHitModifier() return 0 end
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
  function GetHitModifier() return 0 end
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
  near(QuestRelay:ItemUpgrade(rewards[1],"fury"),-132.884764)
  info[greatsword][2] = 63
  local pick, pending = QuestRelay:BestUpgrade(1,"fury")
  assert(not pick and pending, "wait for missing weapon DPS on a different edition")
end)
check("Right-column speed", "WARRIOR", function()
  worn[16] = item(15257,"2HWEAPON",{ITEM_MOD_STRENGTH_SHORT=17},62)
  C_TooltipInfo = {GetInventoryItem=function()
    return {lines={{leftText="84 - 127 Damage",rightText="Speed 2.20"}}}
  end}
  local gain = QuestRelay:ItemUpgrade(item(11864,"2HWEAPON"),"fury")
  C_TooltipInfo = nil
  near(gain,-132.884764)
  for i,display in ipairs({"48.0","47.95","47.955","48.00","49.3"}) do
    local link = "item:15257:0:0:0:0:0:0:"..i
    worn[16], info[link], stats[link] = link, {"INVTYPE_2HWEAPON",62}, {ITEM_MOD_STRENGTH_SHORT=17}
    C_TooltipInfo = {GetInventoryItem=function()
      return {lines={{leftText="84 - 127 Damage",rightText="Speed 2.20"},
                     {leftText="("..display.." damage per second)"}}}
    end}
    local compared = QuestRelay:ItemUpgrade(item(11864,"2HWEAPON"),"fury")
    C_TooltipInfo = nil
    -- 48.0 is a rounded representation of this weapon, 48.00 is distinct.
    local exact = (84+127)/(2*2.20)
    near(compared, i<=3 and gain or gain-(tonumber(display)-exact)*12.59)
  end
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
check("Into the Scarlet Monastery does not reward inactive Block Value", "WARRIOR", function()
  worn[16] = item(251533,"2HWEAPON")
  rewards = {item(6802,"WEAPON"),item(6803,"HOLDABLE"),item(10711,"NECK")}
  near(QuestRelay:ItemScore(rewards[3],"protection"),19.72)
  near(QuestRelay:ItemUpgrade(rewards[3],"protection"),13.8)
  near(QuestRelay:ItemUpgrade(rewards[1],"protection"),15.139152)
  assert(QuestRelay:BestUpgrade(3,"protection")==1)
  assert(QuestRelay:ItemDeltas(rewards[3],2):find("+8 Block Value",1,true))
  worn[16],worn[17] = item(279908,"WEAPON"),item(280012,"WEAPON")
  local seal = item(18466,"TRINKET")
  near(QuestRelay:ItemUpgrade(seal,"protection",13),0)
  worn[17] = item(19321,"SHIELD")
  near(QuestRelay:ItemUpgrade(seal,"protection",13),22.2)
  local maul = item(18531,"2HWEAPON")
  local base = QuestRelay:ItemUpgrade(maul,"protection")
  worn[13] = seal
  near(QuestRelay:ItemUpgrade(maul,"protection"),base-22.2)
end)
check("Shield swaps activate retained Block once, including timed bonuses", "PALADIN", function()
  local shield, held, scarab = item(19321,"SHIELD"),item(6803,"HOLDABLE"),item(23040,"TRINKET")
  local weapon = item(280022,"WEAPON")
  worn[16],worn[17] = weapon,held
  local base = QuestRelay:ItemScore(shield,"protection")-QuestRelay:ItemScore(held,"protection")
  near(QuestRelay:ItemUpgrade(shield,"protection"),base+12*9.6195)
  near(QuestRelay:ItemUpgrade(scarab,"protection",13),0)
  for _, enabled in ipairs({true,false}) do
    QuestRelayDB.settings.gearEstimateEffects = enabled
    worn[13],worn[17] = scarab,held
    local block = 15*3.4787+(23+12+(enabled and 39.16667 or 0))*9.6195
    local gain,_,estimated = QuestRelay:ItemUpgrade(shield,"protection")
    near(gain,base+block)
    assert((not not estimated)==enabled)
    worn[17] = shield
    near(QuestRelay:ItemUpgrade(held,"protection"),-gain)
    near(QuestRelay:ItemUpgrade(item(11122,"TRINKET"),"protection",13),-block+12*9.6195)
  end
end)
check("A shield changes both retained and newly activated Block set bonuses", "PALADIN", function()
  -- Exercise a mixed threshold with the same percentage format as set 474.
  local function piece(id, slot)
    QuestRelay.ForeverGearEffects[id] = {level=60,set=992420}
    return item(id,slot,{},60)
  end
  QuestRelay.ForeverSetBonuses[992420] = {[2]={blockPercent=2},[3]={bv=5,sta=3}}
  local shield,ring = piece(992421,"SHIELD"),piece(992422,"FINGER")
  local held,plain = item(992423,"HOLDABLE",{},60),item(992424,"FINGER",{},60)
  worn[2],worn[17] = piece(992425,"NECK"),held
  near(QuestRelay:ItemUpgrade(ring,"protection",11),0)
  worn[11]=ring
  local total = 10*3.4787 + 5*9.6195 + 3*0.1451
  near(QuestRelay:ItemUpgrade(shield,"protection"),total)
  worn[17]=shield
  near(QuestRelay:ItemUpgrade(held,"protection"),-total)
  near(QuestRelay:ItemUpgrade(plain,"protection",11),-5*9.6195-3*0.1451)
end)
check("Only shield-dependent scores wait for missing Block data", "WARRIOR", function()
  worn[16] = item(279908,"WEAPON")
  local seal, shield, other = item(18466,"TRINKET"),item(19321,"SHIELD"),item(11631,"SHIELD")
  function GetInventoryItemID(_,slot) return slot==17 and 19321 or 0 end
  assert(select(4,QuestRelay:ItemUpgrade(seal,"protection",13)))
  near(QuestRelay:ItemUpgrade(seal,"fury",13),0)
  GetInventoryItemID=nil
  worn[13] = item(992410,"TRINKET",nil,60)
  assert(select(4,QuestRelay:ItemUpgrade(shield,"protection",17)))
  worn[17] = other
  assert(QuestRelay:ItemUpgrade(shield,"protection",17))
  worn[17] = nil
  stats[worn[13]]={ITEM_MOD_BLOCK_VALUE_SHORT=8}
  function issecretvalue(value) return value==8 end
  assert(select(4,QuestRelay:ItemUpgrade(shield,"protection",17)))
  issecretvalue=nil
  near(QuestRelay:ItemUpgrade(shield,"protection",17),QuestRelay:ItemScore(shield,"protection")+8*0.74)
end)
check("Small and negative score changes", "WARRIOR", function()
  assert(QuestRelay:GearChangeText(-1.25,nil) == "-1.25 pts")
  assert(QuestRelay:GearChangeText(0.003,nil) == "+<0.01 pts")
  assert(QuestRelay:GearChangeText(-0.1,-0.002) == "-<1%")
  assert(QuestRelay:GearChangeText(0,0) == "0%")
end)
check("Smokey's Lighter has no standalone damage weight for Arms", "WARRIOR", function()
  local lighter = item(13171,"TRINKET",{})
  QuestRelay:SetActiveSpec("arms")
  local message, tooltip, printMessage = nil, GameTooltip, QuestRelay.Print
  GameTooltip = {GetItem=function() return "Smokey's Lighter", lighter end}
  function QuestRelay:Print(text) message=text end
  worn[13], worn[14] = item(280060,"TRINKET"), item(19120,"TRINKET")
  local rows = {}
  GameTooltip.AddLine=function() end
  GameTooltip.AddDoubleLine=function(_,label,text) rows[label]=text:gsub("|c%x%x%x%x%x%x%x%x",""):gsub("|r","") end
  tooltipHook(GameTooltip)
  for _,slot in ipairs({"Trinket top","Trinket bot"}) do
    assert(rows[slot]:find("Arms ?",1,true),rows[slot])
  end
  SlashCmdList.QUESTRELAY("gear")
  assert(message:find("effect",1,true) and not message:find("100%%") and not message:find("score 0",1,true),message)
  for _,slot in ipairs({false,14,13}) do
    worn[13],worn[14] = nil,nil
    if slot then worn[slot] = lighter end
    SlashCmdList.QUESTRELAY("gear")
    assert(message:find("effect",1,true) and not message:find("score 0",1,true),message)
    if slot then
      local label = slot == 13 and "Trinket top" or "Trinket bot"
      assert(message:find("Equipped, "..label..", ilvl 61",1,true),message)
    else
      assert(not message:find("Equipped",1,true),message)
    end
  end
  local force = item(11810,"TRINKET")
  worn[14] = item(18406,"TRINKET")
  QuestRelay:SetActiveSpec("protection")
  GameTooltip.GetItem = function() return "Force of Will",force end
  SlashCmdList.QUESTRELAY("gear")
  assert(message:find("gain",1,true) and message:find("effect",1,true),message)
  GameTooltip, QuestRelay.Print = tooltip, printMessage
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
  assert(message:find("swap score ~1.83,",1,true),message)
  QuestRelayDB.settings.gearEstimateEffects=false
  tooltipHook(GameTooltip)
  assert(lines["Trinket bot"]:find("Protection +1.28 pts",1,true),lines["Trinket bot"])
end)
check("The gear command and marks reject stale item data and label estimates", "WARRIOR", function()
  local force = item(11810,"TRINKET",{})
  local carrot = item(11122,"TRINKET",{},44)
  worn[13],worn[14] = carrot,carrot
  C_Item = {GetItemInfo=function() return GetItemInfo(carrot) end}
  local link, mark, message = force
  GameTooltip = {GetItem=function() return "Hovered",link end}
  QuestRelay:SetActiveSpec("protection")
  function QuestRelay:Print(text) message=text end
  QuestRelay:RewardMark({questRelayMark={SetText=function(_,v) mark=v end}},force,"protection")
  assert(mark:find("~+1.83 pts",1,true),mark)
  worn[13] = force
  SlashCmdList.QUESTRELAY("gear")
  assert(message:find(force,1,true) and message:find("score ~1.83",1,true),message)
  QuestRelayDB.settings.gearEstimateEffects=false
  SlashCmdList.QUESTRELAY("gear")
  assert(message:find("score 1.28",1,true),message)
  link = item(998007,"TRINKET",{ITEM_MOD_STRENGTH_SHORT=8},1)
  info[link][2] = nil
  SlashCmdList.QUESTRELAY("gear")
  assert(message:find("ilvl ?",1,true) and message:find("+4.96 pts",1,true),message)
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
check("Hand of Justice can trigger from either weapon, Ironfoe only from its own hand", "WARRIOR", function()
  local justice, ironfoe = item(11815,"TRINKET"), item(11684,"WEAPONMAINHAND")
  local quick, slow = item(5267,"WEAPON"), item(279908,"WEAPON")
  local shield, two = item(19321,"SHIELD"), item(18531,"2HWEAPON")
  worn[16],worn[17] = ironfoe,shield
  local single = QuestRelay:ItemScore(justice,"fury")
  local weapon = QuestRelay:ItemScore(ironfoe,"fury",16)
  local function expected(speed)
    local interval = 100/(1/2.4 + (speed and 1/speed or 0))
    return 12 + 43.5417*2.4/(interval+2)*12.59
  end
  near(single,expected())
  worn[17] = quick
  near(QuestRelay:ItemScore(justice,"fury"),expected(1.5))
  near(QuestRelay:ItemScore(ironfoe,"fury",16),weapon)
  for _,swap in ipairs({{slow,17},{shield,17},{two,16}}) do
    local gear,slot = unpack(swap)
    worn[13],worn[16],worn[17] = nil,ironfoe,quick
    local without = QuestRelay:ItemUpgrade(gear,"fury",slot)
    worn[13] = justice
    local with = QuestRelay:ItemUpgrade(gear,"fury",slot)
    worn[slot] = gear
    if gear==two then worn[17]=nil end
    near(with-without, QuestRelay:ItemScore(justice,"fury")-expected(1.5))
  end
end)
check("Retained bonus swings use the speed of a live-only weapon in either hand", "ROGUE", function()
  local justice, blade = item(11815,"TRINKET"),item(17705,"WEAPON")
  local main, off = item(5267,"WEAPON"),item(10823,"WEAPON")
  local sword = item(990902,"WEAPONMAINHAND",{ITEM_MOD_DAMAGE_PER_SECOND_SHORT=43.5},60)
  local dagger = item(990903,"WEAPONOFFHAND",{ITEM_MOD_DAMAGE_PER_SECOND_SHORT=35},60)
  C_TooltipInfo = {GetHyperlink=function(link)
    return {lines={{rightText=link==sword and "Speed 2.40" or "Speed 1.40"}}}
  end}
  worn[13],worn[16],worn[17],rewards = justice,main,off,{sword}
  -- Justice goes from 19.18660 to 21.44925 points on top of the sword's 3.20167.
  local gain = QuestRelay:ItemUpgrade(sword,"combat",16)
  local pick = QuestRelay:BestUpgrade(1,"combat")
  worn[16] = sword
  local reverse = QuestRelay:ItemUpgrade(main,"combat",16)
  worn[16] = main
  local oldJustice = QuestRelay:ItemScore(justice,"combat")
  local offGain = QuestRelay:ItemUpgrade(dagger,"combat",17)
  worn[17] = dagger
  local offExpected = QuestRelay:ItemScore(dagger,"combat",17) - QuestRelay:ItemScore(off,"combat",17)
    + QuestRelay:ItemScore(justice,"combat") - oldJustice
  worn[17] = blade
  local both = QuestRelay:ItemUpgrade(sword,"combat",16)
  C_TooltipInfo = nil
  near(gain,5.464319)
  assert(pick==1,"retaining Hand of Justice must not turn this upgrade into a downgrade")
  near(reverse,-gain)
  near(offGain,offExpected)
  near(both,12.563534)
end)
check("Retained Hand of Justice waits for two-handed speed", "WARRIOR", function()
  worn[13],worn[16] = item(11815,"TRINKET"),item(279908,"WEAPON")
  local sword = item(990904,"2HWEAPON",{ITEM_MOD_DAMAGE_PER_SECOND_SHORT=40},62)
  C_TooltipInfo = {GetHyperlink=function() end}
  local gain,_,_,pending = QuestRelay:ItemUpgrade(sword,"fury",16)
  QuestRelayDB.settings.gearEstimateEffects = false
  local plain = QuestRelay:ItemUpgrade(sword,"fury",16)
  QuestRelayDB.settings.gearEstimateEffects = true
  function C_TooltipInfo.GetHyperlink() return {lines={{rightText="Speed 2.40"}}} end
  local loaded = QuestRelay:ItemUpgrade(sword,"fury",16)
  C_TooltipInfo = nil
  assert(not gain and pending,"wait for main-hand swing damage before valuing bonus attacks")
  near(plain,79.108)
  near(loaded,79.0064278)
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
check("Blackhand's Breadth and Eye of the Beast give different types of Crit", "SHAMAN", function()
  QuestRelay:SetActiveSpec("enhancement")
  local physical, magical = item(13965,"TRINKET"), item(13968,"TRINKET")
  worn[13] = item(11810,"TRINKET")
  local function checkCrit(link, expected)
    local delta = QuestRelay:ItemDeltas(link,13)
    assert(delta:find(expected,1,true) and not delta:find("14 Crit"),delta)
  end
  checkCrit(physical,"+1% Melee and Ranged Crit")
  checkCrit(magical,"+1% Spell Crit")
  worn[13] = physical
  checkCrit(magical,"-1% Melee and Ranged Crit")
  checkCrit(magical,"+1% Spell Crit")
  assert(QuestRelay:ItemDeltas(physical,13)==nil)
end)
check("Vindicator's Battlegear shows Block chance separately from Crit rating", "WARRIOR", function()
  QuestRelay:SetActiveSpec("protection")
  worn[5] = item(19822,"CHEST")
  local change = QuestRelay:ItemDeltas(item(19823,"WAIST"),6)
  assert(change:find("+2% Block Chance",1,true) and change:find("+14 Crit",1,true),change)
end)
check("Long stat differences include lost set bonuses", "WARRIOR", function()
  worn[7], worn[10] = item(15062,"LEGS"), item(15063,"HAND")
  QuestRelay:SetActiveSpec("fury")
  local change = QuestRelay:ItemDeltas(item(16732,"LEGS"),7)
  assert(change:find("-2% Hit",1,true),change)
end)
check("Equipped rings and duplicate bag copies have different diagnostics", "WARRIOR", function()
  worn[11],worn[12] = item(13098,"FINGER"),item(11862,"FINGER")
  QuestRelay:SetActiveSpec("fury")
  local message, equipped = nil, true
  GameTooltip = {GetItem=function() return "Painweaver Band",worn[11] end,
    IsEquippedItem=function() return equipped end}
  function QuestRelay:Print(text) message=text end
  SlashCmdList.QUESTRELAY("gear")
  assert(message:find("Ring top") and message:find("Equipped") and not message:find("+82%",1,true),message)
  equipped=false
  SlashCmdList.QUESTRELAY("gear")
  assert(message:find("Ring bot") and message:find("+82%",1,true),message)
  GameTooltip.IsEquippedItem=nil
  SlashCmdList.QUESTRELAY("gear")
  assert(message:find("Equipped") and not message:find("+82%",1,true),message)
  local alias="|Hitem:13098::::::::60|h[Painweaver Band]|h"
  info[alias]=info[worn[11]]
  GameTooltip.GetItem=function() return "Painweaver Band",alias end
  GameTooltip.GetOwner=function() return {GetID=function() return 11 end} end
  for _,mode in ipairs({"absent","equipped","bag"}) do
    if mode~="absent" then GameTooltip.IsEquippedItem=function() return mode=="equipped" end end
    SlashCmdList.QUESTRELAY("gear")
    if mode=="bag" then assert(message:find("Ring bot") and message:find("+82%",1,true),message)
    else assert(message:find("Ring top") and message:find("Equipped"),message) end
  end
  for _,link in ipairs({"item:13098:8218","item:13098::::::142","item:13098::::::::::::1:42"}) do
    info[link]=info[worn[11]]
    assert(not QuestRelay:IsEquipped(link,GameTooltip),"preserve enchant, suffix and bonus differences")
  end
end)
check("Runed Ring can report just its permanent power or its healing roll", "PRIEST", function()
  local ring = "item:862:0:::::13054"
  info[ring],worn[11],worn[12] = {"INVTYPE_FINGER",50},ring,item(19147,"FINGER")
  rewards[1] = item(12543,"FINGER")
  for _,value in ipairs({16,7,9}) do
    stats[ring] = {ITEM_MOD_SPELL_POWER_SHORT=value}
    near(QuestRelay:ItemUpgrade(rewards[1],"holy"),-12.55)
    assert(not QuestRelay:BestUpgrade(1,"holy"))
  end
end)
check("Runed Ring's hidden base power cannot borrow the roll twice", "PRIEST", function()
  local ring, secret = "item:862:0:::::13054", {}
  info[ring], worn[11] = {"INVTYPE_FINGER",50},item(19147,"FINGER")
  function issecretvalue(value) return value == secret end
  local full = {ITEM_MOD_SPELL_POWER_SHORT=16,ITEM_MOD_SPELL_HEALING_DONE_SHORT=17}
  for _,base in ipairs({7,secret}) do
    local partial = {ITEM_MOD_SPELL_POWER_SHORT=base,ITEM_MOD_SPELL_DAMAGE_DONE_SHORT=9,
      ITEM_MOD_SPELL_HEALING_DONE_SHORT=26}
    for _,pair in ipairs({{partial,full},{full,partial}}) do
      C_Item = {GetItemStats=function(link) if link==ring then return pair[1] end end}
      stats[ring] = pair[2]
      near(QuestRelay:ItemUpgrade(ring,"holy",11),0)
    end
  end
end)
check("Ribsplitter has both base and rolled attack power", "HUNTER", function()
  local axe = "item:12527:0:::::13022"
  info[axe],worn[16],worn[17] = {"INVTYPE_WEAPON",53,0},axe,item(10837,"WEAPON")
  rewards[1] = item(10823,"WEAPON")
  for _,value in ipairs({32,10,22}) do
    stats[axe] = {ITEM_MOD_ATTACK_POWER_SHORT=value}
    near(QuestRelay:ItemUpgrade(rewards[1],"marksmanship"),-3.4)
    assert(not QuestRelay:BestUpgrade(1,"marksmanship"))
  end
end)
check("Drakeclaw Band has both base and rolled Defense", "WARRIOR", function()
  local ring = "item:10795:0:::::13027"
  info[ring],worn[11],worn[12] = {"INVTYPE_FINGER",54},ring,item(12548,"FINGER")
  rewards[1] = item(11824,"FINGER")
  for _,value in ipairs({7,4,3}) do
    stats[ring] = {ITEM_MOD_DEFENSE_SKILL_RATING_SHORT=value}
    near(QuestRelay:ItemUpgrade(rewards[1],"protection"),-0.91)
    assert(not QuestRelay:BestUpgrade(1,"protection"))
  end
end)
check("The Solstice Staff healing roll includes the amount beyond shared power", "PRIEST", function()
  local staff = "item:15278:0:0:0:0:0:12919"
  info[staff], worn[16] = {"INVTYPE_2HWEAPON",60,10}, staff
  rewards[1] = item(18082,"2HWEAPON")
  for _,bonus in ipairs({65,0}) do
    stats[staff] = {ITEM_MOD_INTELLECT_SHORT=26,ITEM_MOD_SPELL_POWER_SHORT=33,ITEM_MOD_SPELL_HEALING_DONE_SHORT=bonus}
    near(QuestRelay:ItemUpgrade(rewards[1],"holy"),-49.60)
    assert(not QuestRelay:BestUpgrade(1,"holy"))
  end
end)
check("A random weapon's healing enchant survives a partial shared Spell Power read", "PALADIN", function()
  local blade, candidate = "item:15257:8212:::::12721",item(22208,"2HWEAPON")
  info[blade] = {"INVTYPE_2HWEAPON",62,8}
  worn[16] = blade
  local partial = {ITEM_MOD_AGILITY_SHORT=17,ITEM_MOD_STAMINA_SHORT=17,ITEM_MOD_SPELL_POWER_SHORT=34}
  local full = {ITEM_MOD_AGILITY_SHORT=17,ITEM_MOD_STAMINA_SHORT=17,ITEM_MOD_SPELL_DAMAGE_DONE_SHORT=34,
    ITEM_MOD_SPELL_HEALING_DONE_SHORT=100}
  stats[blade] = full
  local baseline = QuestRelay:ItemUpgrade(candidate,"holy")
  assert(baseline<0)
  for _, pair in ipairs({{partial,full},{full,partial},{partial,partial}}) do
    C_Item = {GetItemStats=function(link) if link==blade then return pair[1] end end}
    stats[blade] = pair[2]
    near(QuestRelay:ItemUpgrade(candidate,"holy"),baseline)
  end
end)
check("An omitted Strength enchant cannot turn Demonslayer into an upgrade", "WARRIOR", function()
  local blade, candidate = "item:15257:8215:::::12721",item(13044,"2HWEAPON")
  info[blade] = {"INVTYPE_2HWEAPON",62,8}
  worn[16] = blade
  local values = {ITEM_MOD_AGILITY_SHORT=17,ITEM_MOD_STAMINA_SHORT=17,
    ITEM_MOD_DAMAGE_PER_SECOND_SHORT=105.5/2.2,ITEM_MOD_STRENGTH_SHORT=25}
  stats[blade] = values
  local full = QuestRelay:ItemUpgrade(candidate,"arms")
  assert(full<0)
  values.ITEM_MOD_STRENGTH_SHORT = nil
  near(QuestRelay:ItemUpgrade(candidate,"arms"),full)
  values.ITEM_MOD_STRENGTH_SHORT = 42
  local bear = "item:15257:8215:::::12722"
  worn[16],info[bear],stats[bear] = bear,info[blade],values
  values.ITEM_MOD_AGILITY_SHORT = nil
  local expected = QuestRelay:ItemUpgrade(candidate,"arms")
  for _,component in ipairs({17,25}) do
    C_Item = {GetItemStats=function(link)
      if link==bear then return {ITEM_MOD_STRENGTH_SHORT=component} end
    end}
    near(QuestRelay:ItemUpgrade(candidate,"arms"),expected)
  end
  C_Item, worn[16] = nil, blade
  stats[blade] = nil
  assert(select(4,QuestRelay:ItemUpgrade(candidate,"arms")), "an enchant cannot replace an unread roll")
end)
check("A fixed enchant percentage cannot replace a hidden permanent rating", "PALADIN", function()
  local shield, hidden = "item:7495:863:::::12718", {}
  info[shield] = {"INVTYPE_SHIELD",44}
  stats[shield] = {ITEM_MOD_BLOCK_RATING_SHORT=hidden}
  function issecretvalue(value) return value == hidden end
  assert(not QuestRelay:ItemScore(shield,"protection"))
  stats[shield].ITEM_MOD_BLOCK_RATING_SHORT = 10
  assert(QuestRelay:ItemScore(shield,"protection"))
end)
check("An equipped random shield uses its inventory Defense for both readings", "WARRIOR", function()
  local shield, hover = "item:7495:0:0:0:0:0:12718:17:60","item:7495::::::12718:17:60"
  worn[17] = shield
  info[shield] = {"INVTYPE_SHIELD",44}
  info[hover], stats[shield], stats[hover] = info[shield], {}, {}
  C_TooltipInfo = {GetInventoryItem=function(_,slot)
    if slot==17 then return {id=7495,hyperlink=shield,lines={{leftText="Equip: Increased Defense +3."}}} end
  end}
  QuestRelay:SetActiveSpec("protection")
  local gain,_,_,_,_,score = QuestRelay:ItemUpgrade(hover,"protection",17)
  local delta = QuestRelay:ItemDeltas(hover,17)
  C_TooltipInfo = nil
  near(gain,0)
  -- The confirmed Eagle roll has 7 Stamina in addition to the Block
  -- and the inventory tooltip's Defense.
  near(score,20*0.74+3*0.32+7*1.15+1380*0.07)
  assert(not delta or not delta:find("Defense"),delta)
end)
check("An equipped copy still loading cannot borrow the other ring's slot", "WARRIOR", function()
  local ring, message, ownerSlot = item(13098,"FINGER")
  GameTooltip = {GetItem=function() return "Painweaver Band", ring end, IsEquippedItem=function() return true end,
    GetOwner=function() return {GetID=function() return ownerSlot end} end}
  function QuestRelay:Print(text) message=text end
  function GetInventoryItemID(_,slot) if slot==11 or slot==12 then return 13098 end end
  for _,slot in ipairs({11,12}) do
    worn[11], worn[12] = ring, ring
    ownerSlot, worn[slot] = slot, nil
    SlashCmdList.QUESTRELAY("gear")
    assert(message:find("Equipped") and not message:find("Ring "),message)
    ownerSlot = nil
    SlashCmdList.QUESTRELAY("gear")
    assert(message:find("Equipped") and not message:find("Ring "),message)
    ownerSlot,worn[slot] = slot,ring
    SlashCmdList.QUESTRELAY("gear")
    assert(message:find(slot==11 and "Ring top" or "Ring bot"),message)
  end
end)
check("Identical equipped weapons use the hovered hand", "ROGUE", function()
  local link, message, ownerSlot = item(7947,"WEAPON"), nil, 17
  worn[16], worn[17], info[link][3] = link, link, 15
  QuestRelay:SetActiveSpec("combat")
  GameTooltip = {GetItem=function() return "Ebon Shiv", link end, IsEquippedItem=function() return true end,
    GetOwner=function() return {GetID=function() return ownerSlot end} end}
  function QuestRelay:Print(text) message=text end
  for _, slot in ipairs({17,16}) do
    ownerSlot = slot
    SlashCmdList.QUESTRELAY("gear")
    local _,_,_,_,label,score = QuestRelay:ItemUpgrade(link,"combat",slot)
    assert(message:find(label,1,true) and message:find(string.format("%.2f",score),1,true),message)
  end
  ownerSlot=9
  SlashCmdList.QUESTRELAY("gear")
  assert(message:find("Equipped") and not message:find("hand"),message)
  GameTooltip.GetOwner=nil
  SlashCmdList.QUESTRELAY("gear")
  assert(message:find("Equipped") and not message:find("hand"),message)
  worn[16] = nil
  function CanDualWield() return true end
  SlashCmdList.QUESTRELAY("gear")
  assert(message:find("Equipped, Off hand") and message:find("score"),message)
end)
check("An identical bag copy has an estimated score and exact zero gain", "WARRIOR", function()
  worn[16],worn[17] = item(7947,"WEAPON"),item(12939,"WEAPONOFFHAND")
  QuestRelay:SetActiveSpec("fury")
  local message, equipped
  GameTooltip = {GetItem=function() return "Ebon Shiv",worn[16] end,
    IsEquippedItem=function() return equipped end}
  function QuestRelay:Print(text) message=text end
  equipped = true
  SlashCmdList.QUESTRELAY("gear")
  local score = assert(message:match("score (~[%d.]+)"),message)
  equipped = false
  SlashCmdList.QUESTRELAY("gear")
  assert(message:find("swap score "..score..", gain 0",1,true),message)
end)
check("An outgoing proc affects the gain estimate separately from the incoming score", "WARRIOR", function()
  worn[13],worn[14],rating[6] = item(11810,"TRINKET"),item(19120,"TRINKET"),60
  local link, message = item(18406,"TRINKET")
  QuestRelay:SetActiveSpec("protection")
  GameTooltip = {GetItem=function() return "Onyxia Blood Talisman",link end}
  function QuestRelay:Print(text) message=text end
  SlashCmdList.QUESTRELAY("gear")
  assert(message:find("swap score 5.05, gain ~+3.22 pts",1,true),message)
end)
check("Gear diagnostics warn about untrained weapons", "WARRIOR", function()
  worn[16] = item(768,"WEAPON")
  local link, message = item(280068,"WEAPONMAINHAND")
  info[worn[16]][3], info[link][3] = 0, 13
  QuestRelay:SetActiveSpec("fury")
  GameTooltip = {GetItem=function() return "Fist",link end}
  function QuestRelay:Print(text) message=text end
  C_PlayerInfo = {CanUseItem=function(id) return id~=280068 end}
  SlashCmdList.QUESTRELAY("gear")
  C_PlayerInfo = nil
  assert(message:find("Cannot equip right now.",1,true) and message:find("gain"),message)
end)
check("A level requirement from a second item read still allows an upgrade for later", "WARRIOR", function()
  worn[16],rewards[1] = item(768,"WEAPON"),item(280068,"WEAPONMAINHAND")
  info[worn[16]][3], info[rewards[1]][3] = 0, 13
  local legacy = GetItemInfo
  C_Item = {GetItemInfo=legacy}
  function UnitLevel() return 10 end
  function GetItemInfo(link)
    local data = {legacy(link)}
    if link == rewards[1] then data[5] = 60 end
    return unpack(data,1,13)
  end
  local offer = QuestRelay:RewardChoice(1)
  local best = QuestRelay:BestUpgrade(1,"fury")
  GetItemInfo = legacy
  assert(offer and offer.usable and best == 1)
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
