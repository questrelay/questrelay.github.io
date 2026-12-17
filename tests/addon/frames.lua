-- Lightweight WoW frames for standalone addon tests. Font measurement approximates
-- wrapping at the assigned width; positions and visual styling are recorded.
local api = {}
local function frame(kind, name, parent)
  local f = setmetatable({
    kind = kind, name = name, parent = parent, scripts = {}, points = {}, children = {},
    shown = true, width = 0, height = 0, scale = 1, fontSize = 12, text = "",
  }, { __index = api })
  if name then _G[name] = f end
  if parent then table.insert(parent.children, f) end
  return f
end

function CreateFrame(kind, name, parent, template)
  local f = frame(kind, name, parent)
  if template == "UIPanelScrollFrameTemplate" or template == "UIPanelInputScrollFrameTemplate" then
    f.ScrollBar = frame("Slider", name and name .. "ScrollBar", f)
  end
  if template == "UIPanelInputScrollFrameTemplate" then
    f.EditBox = frame("EditBox", nil, f)
    f.CharCount = frame("FontString", nil, f)
    f:SetScrollChild(f.EditBox)
  end
  return f
end
function api:CreateFontString(name) return frame("FontString", name, self) end
function api:CreateTexture(name) return frame("Texture", name, self) end
function api:GetName() return self.name end
function api:GetParent() return self.parent end
function api:SetParent(p) self.parent = p end
function api:SetPoint(...) self.points[#self.points + 1] = {...} end
function api:GetPoint(i) return (unpack or table.unpack)(self.points[i or 1] or {}) end
function api:ClearAllPoints() self.points = {} end
function api:SetSize(w, h) self.width, self.height = w, h end
function api:SetWidth(w) self.width = w end
function api:SetHeight(h) self.height = h end
function api:GetWidth() return self.width end
function api:GetHeight() return self.height end
function api:SetScale(s) self.scale = s end
function api:GetScale() return self.scale end
function api:GetEffectiveScale() return self.scale * (self.parent and self.parent:GetEffectiveScale() or 1) end
function api:SetFontString(label) self.fontString = label end
function api:GetFontString() return self.fontString end
function api:SetText(text)
  self.text = text or ""
  if self.fontString then self.fontString:SetText(self.text) end
end
function api:GetText() return self.text end
function api:GetNumLetters() return #self.text end
function api:SetMaxBytes(n) self.maxBytes=n end
function api:SetFont(face, size) self.fontFace, self.fontSize = face, size; return true end
function api:SetJustifyH(align) self.justifyH = align end
function api:GetJustifyH() return self.justifyH end
function api:GetStringWidth() return #self.text * self.fontSize / 2 end
function api:GetStringHeight()
  if self.text == "" then return 0 end
  local count = 0
  for line in (self.text .. "\n"):gmatch("(.-)\n") do
    local width = self.width > 0 and self.width or math.huge
    count = count + math.max(1, math.ceil(#line * self.fontSize / 2 / width))
  end
  return self.fontSize * count
end
function api:SetScript(event, callback) self.scripts[event] = callback end
function api:GetScript(event) return self.scripts[event] end
function api:RunScript(event, ...) if self.scripts[event] then return self.scripts[event](self, ...) end end
function api:RegisterForClicks(...)
  self.clicks = {}
  for _, click in ipairs({...}) do self.clicks[click] = true end
end
function api:SetShown(show) self.shown = not not show end
function api:Show() self.shown = true end
function api:Hide() self.shown = false end
function api:IsShown() return self.shown end
function api:IsVisible() return self.shown and (not self.parent or self.parent:IsVisible()) end
function api:SetMinMaxValues(low, high) self.min, self.max = low, high end
function api:SetValue(value)
  local changed = self.value ~= value
  self.value = value
  if self.kind == "Slider" and changed then self:RunScript("OnValueChanged", value) end
end
function api:SetChecked(checked) self.checked = checked end
function api:GetChecked() return self.checked end
function api:GetValue() return self.value end
function api:SetScrollChild(child) self.scrollChild = child end
function api:GetVerticalScrollRange() return math.max(0, self.scrollChild.height - self.height) end
function api:SetVerticalScroll(value) self.scroll = value end
function api:GetVerticalScroll() return self.scroll or 0 end
function api:SetRotation(value) self.rotation = value end
function api:SetTexture(...) self.texture = {...} end
function api:SetTexCoord(...) self.texCoord = {...} end
function api:SetVertexColor(...) self.vertexColor = {...} end
function api:SetTextColor(...) self.textColor = {...} end
function api:SetAlpha(value) self.alpha = value end
function api:GetAlpha() return self.alpha or 1 end
function api:GetFrameLevel() return self.frameLevel or 1 end
function api:SetFrameLevel(value) self.frameLevel = value end
for _, method in ipairs({
  "SetAllPoints", "SetBackdrop", "SetBackdropColor", "SetBackdropBorderColor", "SetBlendMode",
  "SetFrameStrata", "SetClampedToScreen", "SetMovable", "EnableMouse", "RegisterForDrag",
  "RegisterEvent", "SetFixedFrameStrata", "SetHighlightTexture", "SetTextInsets",
  "SetJustifyV", "SetWordWrap", "SetNonSpaceWrap", "SetStatusBarTexture", "SetStatusBarColor",
  "EnableMouseWheel", "UpdateScrollChildRect", "SetOrientation", "SetValueStep", "SetObeyStepOnDrag",
  "SetMultiLine", "SetAutoFocus", "SetFocus", "HighlightText", "SetFontObject", "SetMaxLetters",
  "SetPushedTexture", "SetShadowOffset",
}) do api[method] = function() end end

UIParent = frame("Frame", "UIParent")
UIParent:SetSize(1024, 768)
Minimap = frame("Frame", "Minimap", UIParent)
Minimap:SetSize(140, 140)
