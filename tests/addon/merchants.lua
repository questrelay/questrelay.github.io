-- Exercise merchant automation through the events registered by the add-on.
dofile("tests/addon/frames.lua")
dofile("addon/QuestRelay_Guide/Core.lua")
local eventFrames, createFrame = {}, CreateFrame
CreateFrame = function(...)
  local frame = createFrame(...)
  function frame:RegisterEvent(event) eventFrames[event] = self end
  return frame
end
dofile("addon/QuestRelay_Guide/Automation.lua")
CreateFrame = createFrame
QuestRelay.Frame = CreateFrame("Frame")
MerchantFrame = CreateFrame("Frame")
DEFAULT_CHAT_FRAME = { AddMessage = function() end }
QuestRelayDB = { settings = { autoSellJunk = true } }
QuestRelay:InitDB()
local settings = QuestRelayDB.settings

local vendorRepairs, cost, canRepair, money = true, 125, true, 125
local repairs, sales
CanMerchantRepair = function() return vendorRepairs end
GetRepairAllCost = function() return cost, canRepair end
GetMoney = function() return money end
RepairAllItems = function(useGuildBank)
  assert(useGuildBank == nil or useGuildBank == false, "repairs must use the player's own money")
  repairs = repairs + 1
end

-- Each visit includes one saleable grey item in the backpack.
GetContainerNumSlots = function(bag) return bag == 0 and 1 or 0 end
GetContainerItemLink = function() return "item:7073" end
GetItemInfo = function() return "Broken Fang", nil, 0, nil, nil, nil, nil, nil, nil, nil, 6 end
GetContainerItemInfo = function() return 1, 1, false end
UseContainerItem = function() sales = sales + 1 end

local function visit(reason, expectedRepairs, expectedSales)
  repairs, sales = 0, 0
  MerchantFrame:Show()
  eventFrames.MERCHANT_SHOW:RunScript("OnEvent", "MERCHANT_SHOW")
  assert(repairs == expectedRepairs, reason .. ": expected " .. expectedRepairs .. " repairs, got " .. repairs)
  assert(sales == expectedSales, reason .. ": expected " .. expectedSales .. " junk sales, got " .. sales)
  MerchantFrame:Hide()
  if eventFrames.MERCHANT_CLOSED then eventFrames.MERCHANT_CLOSED:RunScript("OnEvent", "MERCHANT_CLOSED") end
end

visit("older settings switch automatic repairs and junk sales off", 0, 0)
settings.autoRepair, settings.autoSellJunk = true, true
visit("the player turns both on", 1, 1)
settings.autoRepair = false
visit("auto-repair disabled", 0, 1)
settings.autoRepair = "false"
QuestRelay:InitDB()
visit("malformed repair setting", 0, 1)
settings.autoRepair, settings.autoSellJunk = true, false
vendorRepairs = false
visit("merchant does not offer repairs", 0, 0)
vendorRepairs, canRepair = true, false
visit("no repairable gear", 0, 0)
canRepair = nil
visit("repair eligibility unknown", 0, 0)
canRepair, cost = true, 0
visit("zero repair bill", 0, 0)
cost = -1
visit("invalid negative repair bill", 0, 0)
cost = nil
visit("unknown repair bill", 0, 0)
cost, money = 125, 124
visit("one copper short", 0, 0)
money = nil
visit("unknown personal funds", 0, 0)
money = 125
visit("exact personal funds with junk selling disabled", 1, 0)
settings.autoSellJunk, money = true, 200
visit("return visit with repairs and junk selling enabled", 1, 1)
local timers, messages = {}, {}
C_Timer = { After = function(_, run) timers[#timers + 1] = run end }
QuestRelay.Print = function(_, msg) messages[#messages + 1] = msg end
local function fire(event)
  if eventFrames[event] then eventFrames[event]:RunScript("OnEvent", event) end
end
local function open()
  MerchantFrame:Show()
  fire("MERCHANT_SHOW")
end
local function close()
  MerchantFrame:Hide()
  fire("MERCHANT_CLOSED")
end
local function flush()
  local ready = timers
  timers = {}
  for _, run in ipairs(ready) do run() end
end

-- The sale request precedes the server's updated coin balance. More money
-- events can arrive while the repair quote still shows the original bill.
repairs, sales, money, canRepair = 0, 0, 119, false
open()
flush()
assert(sales == 1 and repairs == 0, "sale should be requested while the bill is unaffordable")
money = 122
fire("PLAYER_MONEY")
assert(repairs == 0, "partial sale proceeds do not cover the bill")
money, canRepair = 125, true
fire("PLAYER_MONEY")
assert(repairs == 1, "sale proceeds must pay for repairs during the same visit")
fire("PLAYER_MONEY")
fire("MERCHANT_SHOW")
flush()
close()
assert(repairs == 1 and sales == 1 and #messages == 2, "one sale and repair announcement per visit")
assert(messages[1]:match("Sold") and messages[2]:match("Repairing"), "no premature skipped-repair announcement")

-- Closing and reopening before the delayed sale cannot act on the new visit.
repairs, sales, money, messages = 0, 0, 100, {}
open()
close()
vendorRepairs = false
open()
money = 150
fire("PLAYER_MONEY")
table.remove(timers, 1)()
assert(sales == 0, "timer from the closed merchant cannot sell at a different shop")
flush()
close()
assert(repairs == 0 and sales == 1, "old visit must neither repair nor sell at the next merchant")

-- A quote still unpaid when leaving should explain the failure exactly once.
vendorRepairs, sales, money, messages = true, 0, 100, {}
open()
flush()
fire("PLAYER_MONEY")
fire("PLAYER_MONEY")
close()
close()
assert(repairs == 0 and #messages == 2 and messages[2]:match("125 copper"), "one unpaid bill notification")
money = 200
fire("PLAYER_MONEY")
assert(repairs == 0, "closed shops cannot repair")

-- Respect disabling repairs or a manual repair while waiting for coins.
for _, manualRepair in ipairs({false, true}) do
  cost, money, settings.autoRepair, messages = 125, 100, true, {}
  open()
  flush()
  if manualRepair then cost = 0 else settings.autoRepair = false end
  money = 200
  fire("PLAYER_MONEY")
  close()
  assert(repairs == 0 and #messages == 1, "do not request or announce a charge after disabling or manual repair")
end

-- A manual sale can cover the same bill with automatic junk sales disabled.
cost, money, settings.autoSellJunk, messages = 125, 100, false, {}
open()
flush()
money = 125
fire("PLAYER_MONEY")
close()
assert(repairs == 1 and #messages == 1 and messages[1]:match("Repairing"), "use personal funds from manual sales")

-- Merchant visits use the real selected guide and live progress. The player
-- can also repair manually with Blizzard's own button during the same visit.
time = os.time
function UnitGUID(unit) if unit == "player" then return "Player-1-ABCD" end end
local function useGuide(steps)
  local guide = { name="Route costs", id="reserves", character={playerGuid="Player-1-ABCD"}, steps=steps }
  QuestRelayGuides = { [guide.name] = guide }
  QuestRelayActive = guide.name
  local state = QuestRelay:State()
  state.done, state.current, state.browsing = {}, nil, false
  return state
end
local function row(id, kind, detail, cost)
  return {id=id, kind=kind, title=id, detail=detail or "", routePaymentCopper=cost}
end
local function protected(steps, purse, expected, reason)
  useGuide(steps)
  cost, money, repairs, messages = 125, purse, 0, {}
  open()
  fire("PLAYER_MONEY")
  close()
  assert(repairs == 0, reason .. " must keep the next guide payment available")
  assert(#messages == 1 and messages[1]:find(expected, 1, true), reason .. " must name the reservation once")
end
protected({row("Book a flight", "fly", "", 500)}, 624, "Book a flight", "fare within one copper of the threshold")
local quotedFlight = row("Quoted taxi", "fly", "Base fare 7s", 700)
quotedFlight.quotedFare = 500
protected({quotedFlight}, 624, "500 copper", "native quoted fare takes precedence over a fallback base fare")
protected({row("Walk to the trainer", "travel"), row("Accept: Learning to Ride", "accept"), row("Learn Apprentice Riding", "talk", "", 900000)}, 900000,
  "Learn Apprentice Riding", "walking to a riding fee")
protected({row("Turn in: Cap of the Scarlet Savant", "turnin", "To an NPC · Pay 50g")}, 500000, "Cap of the Scarlet Savant", "historical hand-in")
protected({row("Learn Apprentice Riding", "talk", "Pay 90 gold in the training window · Quest: Training")}, 900000,
  "Learn Apprentice Riding", "historical trainer")
protected({row("Buy Alterac Swiss", "collect", "Quest: Clamlette Surprise · Budget 1g 44s before vendor discounts")}, 14400,
  "Buy Alterac Swiss", "historical vendor")
protected({row("Take the zeppelin", "transport"),row("Fly to Booty Bay", "fly", "From Grom'gol · Base fare 5s")}, 500,
  "Fly to Booty Bay", "historic flight fare")

local browsing = useGuide({row("Gather ore", "collect"), row("Later flight", "fly", "", 500)})
browsing.current, browsing.browsing = "Later flight", true
cost, money, repairs, messages = 125, 125, 0, {}
open(); close()
assert(repairs == 1, "previewing a future payment must not reserve its price")
local bought = row("Buy supplies", "collect", "", 500)
bought.shoppingItem = { id=2320, bagTarget=5 }
useGuide({bought})
QuestRelay.BagItemCount = function(_, id) assert(id == 2320); return 5 end
cost, money, repairs, messages = 125, 125, 0, {}
open(); close()
assert(repairs == 1, "a vendor objective already paid in game cannot reserve coins twice")
QuestRelay.BagItemCount = nil
local state = useGuide({row("Flight", "fly", "", 500)})
cost, money, repairs, messages = 125, 624, 0, {}
open()
money = 625
fire("PLAYER_MONEY")
fire("PLAYER_MONEY")
close()
assert(repairs == 1 and #messages == 1 and messages[1]:match("Repairing"), "sell junk and repair while keeping the exact fare")
state.done.Flight = true
cost, money, repairs, messages = 125, 125, 0, {}
open(); close()
assert(repairs == 1, "a completed payment cannot reserve coins")

local optional = row("Optional supplies","collect","",500)
optional.optional = true
for _, rows in ipairs({
  {row("Unquoted flight","fly","From town · about 5 min"),row("On landing","turnin","",50)},
  {row("Unpriced auction","collect","Quest · Budget 20g (ask at auction)")},
  {optional},
  {row("Gather ore","collect","A cave"),row("Distant flight","fly","",500)},
  {row("Get the reward","turnin","From NPC"),row("Future trainer","use","",500)},
  {row("Unknown local price","collect","Loot · Pay attention to 10g in a quest description")},
}) do
  useGuide(rows)
  cost, money, repairs, messages = 125, 125, 0, {}
  open(); close()
  assert(repairs == 1 and #messages == 1, "ordinary repairs should proceed outside an immediate known payment")
end
useGuide({row("Paid hand-in","turnin","",200)})
cost, money, repairs, messages = 125, 200, 0, {}
open()
assert(repairs == 0)
RepairAllItems(false) -- player clicks the native repair button
cost, money = 0, 75
fire("PLAYER_MONEY")
close()
assert(repairs == 1 and #messages == 0, "manual repair remains under the player's control")
print("Merchant repairs and junk sales passed")
local shopping = row("Buy cloth", "collect", "", 50)
shopping.npc, shopping.shoppingItem = 123, {id=42,bagTarget=5}
shopping.vendorPurchase = {npcId=123,itemId=42,bagTarget=5}
useGuide({shopping})
local merchant = 123
UnitGUID = function(unit) return unit == "player" and "Player-1-ABCD" or unit == "npc" and ("Creature-0-1-0-0-"..merchant.."-1") end
GetMerchantNumItems = function() return 1 end
GetMerchantItemID = function() return 42 end
local stock = {name="Cloth",price=25,stackCount=2,numAvailable=-1}
C_MerchantFrame = {GetItemInfo=function() return stock end}
QuestRelay.BagItemCount = function() return 2 end
open()
local text = assert(QuestRelay:MerchantShoppingText(shopping))
assert(text:find("3 needed",1,true) and text:find("2 lots",1,true) and text:find("50",1,true), text)
stock.numAvailable, stock.hasExtendedCost = 0,true
fire("MERCHANT_UPDATE")
text = assert(QuestRelay:MerchantShoppingText(shopping))
assert(text:find("out of stock",1,true) and text:find("additional cost",1,true), text)
local tokenOffer = {name="Cloth",stackCount=2,price=0,hasExtendedCost=true,numAvailable=-1,isPurchasable=true}
stock.isPurchasable,stock.numAvailable = false,-1
assert(QuestRelay:MerchantShoppingText(shopping):find("unavailable",1,true), "locked stock must be identified")
GetMerchantNumItems = function() return 2 end
C_MerchantFrame.GetItemInfo = function(i) return i == 1 and stock or tokenOffer end
text = assert(QuestRelay:MerchantShoppingText(shopping))
assert(text:find("currency or items",1,true) and not text:find("0 copper",1,true) and not text:find("unavailable",1,true),
  "an available barter offer must beat a locked offer and disclose its non-coin cost")
merchant = 456
assert(not QuestRelay:MerchantShoppingText(shopping), "another shop can sell the same item")
merchant,shopping.vendorPurchase = 123,nil
assert(not QuestRelay:MerchantShoppingText(shopping), "loot/auction/bundle targets are not vendor purchases")
close()
