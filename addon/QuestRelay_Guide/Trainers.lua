-- Racial quest packets identify objective 1 and its trainer. Only four trainers
-- have a recorded service ID and price. See docs/riding-quests.md.
local ridingTrainers = {
  [97018]=4772, [97074]=4753, [97170]=4732, [97188]=7954, [97194]=4752,
  [97200]=7953, [97203]=4773, [97204]=3690, [97205]=265756,
}
local recordedFees = { [4773]=900000, [4753]=900000, [7953]=900000, [265756]=1000000 }
local ridingSpell = 33388
local visit

local function copper(amount)
  return type(amount) == "number" and not (issecretvalue and issecretvalue(amount))
    and amount >= 0 and amount <= 9007199254740991 and amount == math.floor(amount)
end

local function priceText(amount)
  return GetMoneyString and GetMoneyString(amount) or (amount .. " copper")
end

function QuestRelay:TrainingSettings()
  -- A realm name can briefly be empty. The stable player GUID keeps another
  -- character's spending allowance and pending transaction out of reach.
  local key = UnitGUID and UnitGUID("player")
  if not QuestRelayDB or (issecretvalue and issecretvalue(key)) or type(key) ~= "string"
    or not key:match("^Player%-%d+%-%x+$") then return end
  QuestRelayDB.trainingByCharacter = QuestRelayDB.trainingByCharacter or {}
  local settings = QuestRelayDB.trainingByCharacter[key]
  if not settings then
    settings = { enabled=false, allowance=0 }
    QuestRelayDB.trainingByCharacter[key] = settings
  end
  return settings
end

function QuestRelay:SetTrainingAllowance(amount)
  local settings = self:TrainingSettings()
  if not settings or settings.pending or not copper(amount) then return false end
  settings.allowance = amount
  return true
end

function QuestRelay:ResolveTrainingPayment(spent)
  local settings = self:TrainingSettings()
  if not settings or not settings.pending then return end
  if not spent then settings.allowance = settings.allowance + settings.pending.amount end
  settings.pending = nil
  -- Reconciliation must not retry the transaction in the open window.
  if visit then visit.attempted = true end
  if self.RefreshTrainingControls then self:RefreshTrainingControls() end
end

local function plannedTrainer(self, step)
  local lesson = step and step.trainerLesson
  local ref = lesson and step.objectives and #step.objectives == 1 and step.objectives[1]
  if not ref or step.kind ~= "talk" or ref.quest ~= step.quest or ref.index ~= 1
    or lesson.spellId ~= ridingSpell or lesson.trainerId ~= ridingTrainers[step.quest] or step.npc ~= lesson.trainerId
    or self:IsBrowsing() or self:IsDone(step.id) or step ~= self:CurrentStep() then return end
  return lesson.trainerId
end

local function serviceRow()
  if not (GetNumTrainerServices and GetTrainerServiceInfo and C_TooltipInfo and C_TooltipInfo.GetTrainerService
      and Enum and Enum.TooltipDataType and Enum.TooltipDataType.Spell ~= nil) then return end
  local found
  for index = 1, GetNumTrainerServices() do
    local tooltip = C_TooltipInfo.GetTrainerService(index)
    if tooltip and tooltip.type == Enum.TooltipDataType.Spell and tooltip.id == ridingSpell then
      if found then return end
      local name, status = GetTrainerServiceInfo(index)
      local cost = GetTrainerServiceCost and GetTrainerServiceCost(index)
      found = {index=index, name=name, status=status, cost=cost}
    end
  end
  return found
end

local function readRow()
  local ok, row = pcall(serviceRow)
  if ok then return row end
end

function QuestRelay:TrainerText(step)
  local trainer = plannedTrainer(self, step)
  if not trainer or not visit or self:InteractionNpcId() ~= trainer then return end
  local settings = self:TrainingSettings()
  if settings and settings.pending then return "Training payment pending: " .. priceText(settings.pending.amount) .. ". See Automation settings." end
  if self:QuestSpellKnown(ridingSpell) == true or self:QuestSpellKnown(33391) == true then
    return "Apprentice Riding learned. Check the quest for credit."
  end
  local row = readRow()
  if not row or not copper(row.cost) then return "Choose Apprentice Riding in the trainer window." end
  local trainerName = UnitName and UnitName("npc")
  local note = visit.notice
  if not note and not recordedFees[trainer] then note = "Select this lesson in the trainer window."
  elseif not note and row.status ~= "available" then note = "This lesson is unavailable." end
  return "Apprentice Riding" .. (trainerName and (" at " .. trainerName) or "") .. " · " .. priceText(row.cost) ..
    (note and (". " .. note) or "")
end

local function eligiblePurchase(self, settings, step, trainer)
  local ceiling = recordedFees[trainer]
  if not ceiling or not copper(step.routePaymentCopper) or step.routePaymentCopper <= 0
    or self:InteractionNpcId() ~= trainer or self:QuestSpellKnown(ridingSpell) ~= false
    or self:QuestSpellKnown(33391) == true then return end
  -- A returning warlock can earn this exact credit by summoning its Felsteed.
  if UnitClass and select(2, UnitClass("player")) == "WARLOCK" and self:QuestSpellKnown(5784) ~= false then return end
  local info, logIndex = self:QuestLogEntry(step.questName, step.quest)
  if not logIndex or not info or info.questID ~= step.quest or self:QuestReadyForTurnIn(step.quest,info,logIndex) then return end
  local objectives = self:QuestObjectives(step.quest,logIndex)
  if #objectives ~= 1 or objectives[1].index ~= 1 or objectives[1].done ~= false then return end
  local row = readRow()
  if not row or row.status ~= "available" or not copper(row.cost) or row.cost < 1 then return end
  if row.cost > ceiling or row.cost > step.routePaymentCopper then
    visit.notice = "Price exceeds the verified guide limit."
    return
  end
  if not copper(settings.allowance) or row.cost > settings.allowance then
    visit.notice = "Training allowance is too low."
    return
  end
  local money = GetMoney and GetMoney()
  local reserve = self:NextRoutePayment(step)
  if not copper(money) or money - row.cost < (reserve or 0) then
    visit.notice = "Insufficient funds after reserving the next guide payment."
    return
  end
  return row
end

local function hideTrainButton(self)
  if self.TrainLessonButton then self.TrainLessonButton:Hide() end
end

function QuestRelay:TrainerPurchaseBlocked(addon, operation)
  if addon ~= "QuestRelay_Guide" or (operation ~= "BuyTrainerService" and operation ~= "BuyTrainerService()") then return end
  local settings = self:TrainingSettings()
  if not visit or not settings or not settings.pending or settings.pending ~= visit.pending then return end
  self:ResolveTrainingPayment(false)
  visit.notice = "Select Apprentice Riding and click Train."
  if visit.hardware or not ClassTrainerFrame then return end
  if not self.TrainLessonButton then
    local button = CreateFrame("Button",nil,ClassTrainerFrame,"UIPanelButtonTemplate")
    button:SetSize(175,24)
    button:SetPoint("TOPLEFT",ClassTrainerFrame,"BOTTOMLEFT",6,-2)
    button:SetText("Train Apprentice Riding")
    button:SetScript("OnClick",function()
      button:Hide()
      if visit and visit.needsClick then self:UpdateTrainer("HARDWARE_CLICK") end
      self:RefreshAll()
    end)
    self.TrainLessonButton = button
  end
  visit.needsClick = true
  self.TrainLessonButton:Show()
end

function QuestRelay:UpdateTrainer(event)
  if event == "TRAINER_CLOSED" or event == "PLAYER_ENTERING_WORLD" then
    local review = visit and visit.review
    visit = nil
    hideTrainButton(self)
    if event == "TRAINER_CLOSED" and review and review == self:CurrentStep()
        and not self:IsBrowsing() and not self:IsDone(review.id) then self:MarkDone(review.id, true) end
    return
  end
  if event == "TRAINER_SHOW" then
    visit = {}
    hideTrainButton(self)
    local step = self:CurrentStep()
    if self:IsClassReview(step) and not self:IsBrowsing() and self:InteractionNpcId() == step.npc then
      visit.review = step
    end
  end
  local settings = self:TrainingSettings()
  if not settings then return end
  if settings.pending then
    if visit and visit.pending == settings.pending and self:QuestSpellKnown(settings.pending.spellId) == true then
      self:ResolveTrainingPayment(true)
    end
    return
  end
  if not visit then return end
  local clicked = event == "HARDWARE_CLICK" and visit.needsClick
  if (visit.attempted and not clicked) or settings.enabled ~= true or not BuyTrainerService then return end
  visit.notice = nil
  local step = self:CurrentStep()
  local trainer = plannedTrainer(self, step)
  if not trainer then return end
  local row = eligiblePurchase(self, settings, step, trainer)
  if not row then return end
  local latest = eligiblePurchase(self, settings, step, trainer)
  if not latest or latest.index ~= row.index or latest.cost ~= row.cost or plannedTrainer(self,step) ~= trainer then return end
  visit.attempted = true
  visit.hardware, visit.needsClick = clicked, nil
  settings.pending = {spellId=ridingSpell, amount=row.cost, trainer=trainer, step=step.id, guide=self:GuideKey(self:GetGuide())}
  settings.allowance = settings.allowance - row.cost
  visit.pending = settings.pending
  local ok = pcall(BuyTrainerService,row.index)
  if not ok then self:TrainerPurchaseBlocked("QuestRelay_Guide","BuyTrainerService") end
end
