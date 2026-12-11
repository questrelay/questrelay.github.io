-- Older itineraries can contain a pickup for a request-items interaction.
-- Keep the original IDs of the work, hand-ins and player-authored cards.
QuestRelay = QuestRelay or {}
local checked = setmetatable({}, {__mode="k"})

function QuestRelay:RepairDirectHandins(guide)
  if checked[guide] ~= nil or not QuestRelayDirectHandins then return end
  checked[guide] = false
  local steps = guide.steps or {}
  local pending, remove = {}, {}
  local diary, hunt, door, cabinetLoot, spare, oldDoor
  for i = #steps, 1, -1 do
    local s = steps[i]
    local q = QuestRelayDirectHandins[s.quest]
    if q and s.questName then
      if s.kind == "turnin" and (s.title == "Turn in: "..s.questName or s.title == q.title) then
        pending[s.quest] = true
        if q.zeroXP then s.xp = 0 end
        if q.title then s.title = q.title end
        if s.quest == 5058 then diary = s
        elseif s.quest == 5059 then door = s end
      elseif s.kind == "reputation" and (s.title == "Turn in "..s.questName or
          s.title == "Turn in "..s.questName.." ×"..(self:DeliveryCount(s) or "")) then
        pending[s.quest] = true
      elseif s.kind == "accept" and pending[s.quest] and s.title == "Accept: "..s.questName and s.detail == "From "..q.giver then
        remove[s], pending[s.quest] = true, nil
        if s.quest == 5059 then oldDoor = s end
      elseif s.kind == "collect" then
        local ref = s.objectives and #s.objectives == 1 and s.objectives[1]
        local item = ref and ref.quest == s.quest and q.items and q.items[ref.index]
        local quantity = tonumber((s.title or ""):match(" ×(%d+)$"))
        if not s.shoppingItem and item and (s.title == "Collect "..item[3]
            or (quantity and quantity > 0 and quantity <= item[2] and s.title == "Collect "..item[3].." ×"..quantity)
            or (s.quest == 5060 and s.npc == 10836)) then
          s.shoppingItem = {id=item[1], bagTarget=item[2]}
        end
        if s.shoppingItem then
          if s.quest == 5059 and s.shoppingItem.id == 12738 then hunt = s
          elseif s.quest == 5060 and s.shoppingItem.id == 12739 then cabinetLoot = s
          elseif s.quest == 5060 and s.shoppingItem.id == 12738 then spare = s end
        end
      end
    end
  end

  local prepareDiary = oldDoor and door
  if prepareDiary then
    diary = diary or {id=oldDoor.id.."/diary", kind="turnin", quest=5058, questName="Mrs. Dalson's Diary",
      title="Read Mrs. Dalson's Diary", zone=28, zoneName=door.zoneName, level=oldDoor.level, x=47.8, y=50.67, xp=0}
    diary.detail = "Read the diary on the barn floor at Dalson's Tears and finish its dialogue."
    diary.dalsonPreparation = true
    door.detail = "Use the Dalson Outhouse Key behind the barn. Defeat Farmer Dalson as he comes out and take his cabinet key upstairs in the farmhouse."
  end
  if diary and diary.dalsonPreparation and door then checked[guide] = {diary=diary.id, hunt=hunt and hunt.id, door=door.id} end
  if not next(remove) then return end
  local result, positions = {}, {}
  for i, s in ipairs(steps) do positions[s] = i end
  -- Keep a diary already scheduled earlier in the route. Otherwise insert it
  -- at the first use of the key. Keep the Farmer fight beside the opened door.
  local diaryPlaced, lootPlaced
  for _, s in ipairs(steps) do
    if prepareDiary and not diaryPlaced and (s == diary or s == hunt or s == door) then
      result[#result+1], diaryPlaced = diary, true
    end
    if not remove[s] and not (prepareDiary and s == diary) and not (lootPlaced and (s == cabinetLoot or s == spare)) then
      result[#result+1] = s
      if s == door and prepareDiary and cabinetLoot and positions[cabinetLoot] > positions[door] then
        cabinetLoot.title = "Defeat Farmer Dalson and loot the Dalson Cabinet Key"
        result[#result+1], lootPlaced = cabinetLoot, true
      end
    end
  end
  for i, s in ipairs(result) do
    if not positions[s] or steps[positions[s]-1] ~= result[i-1] then
      s.walkPath = nil
      if result[i-1] then result[i-1].arrivalPath = nil end
    end
  end
  local resume, following = {}, nil
  for i = #steps, 1, -1 do
    local s = steps[i]
    if remove[s] then
      resume[s.id] = following
    elseif lootPlaced and s == spare then
      resume[s.id] = cabinetLoot.id
    else
      following = s.id
    end
  end
  if prepareDiary then resume[oldDoor.id] = diary.id end
  local changes = checked[guide] or {}
  changes.resume = resume
  checked[guide] = changes
  guide.steps = result
end

function QuestRelay:SyncDirectHandins(guide, state)
  local ids = checked[guide]
  if not ids then return end
  if ids.resume and state.current then state.current = ids.resume[state.current] or state.current end
  if not ids.diary or state.browsing then return end
  if state.done[ids.door] then
    state.done[ids.diary] = true
    if ids.hunt then state.done[ids.hunt] = true end
    return
  end
  if not state.current or (state.current ~= ids.diary and state.current ~= ids.hunt and state.current ~= ids.door) then return end
  local cabinet = self.BagItemCount and (self:BagItemCount(12739) or 0) > 0
  local key = cabinet or (self.BagItemCount and (self:BagItemCount(12738) or 0) > 0)
  if key or (not state.done[ids.diary] and self:QuestTurnedIn(5058)) then state.done[ids.diary] = true end
  if key and ids.hunt then state.done[ids.hunt] = true end
  if cabinet then state.done[ids.door] = true end
  if not state.done[ids.diary] and (state.current == ids.door or (ids.hunt and state.current == ids.hunt)) then
    state.current = ids.diary
  end
end
