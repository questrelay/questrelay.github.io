import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { firefox } from "playwright";
import { preview } from "vite";
import { addonProfileExport } from "../tests/addonProfileExport.mjs";
import { loadOfflinePlanner } from "./offline-planner.mjs";

let server, browser;
before(async () => {
  server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  browser = await firefox.launch();
});
after(async () => { await browser?.close(); await server?.close(); });

test("start and target level controls fit their contents on wide and wrapped forms", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.goto(server.resolvedUrls.local[0] + "#/new");
  const controls = page.locator(".character-editor .stepper");
  await controls.first().waitFor();
  for (const width of [1920, 1180, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    const boxes = await controls.evaluateAll(elements => elements.map(control => {
      const box = control.getBoundingClientRect();
      const [minus, plus] = control.querySelectorAll("button");
      return { y: box.y, width: box.width, leftGap: minus.getBoundingClientRect().left - box.left,
        rightGap: box.right - plus.getBoundingClientRect().right };
    }));
    assert.equal(boxes.length, 2);
    assert.equal(boxes[0].y, boxes[1].y, `Both levels should stay on one row at ${width}px`);
    for (const box of boxes) {
      assert.ok(Math.abs(box.rightGap - box.leftGap) < 1, `Uneven space around level buttons at ${width}px`);
      assert.ok(box.width <= 130, `Level control grew wider than its contents at ${width}px`);
    }
  }
});

test("the new guide editor and character preview center their icons in the circles", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.goto(server.resolvedUrls.local[0] + "#/new");
  await page.getByText("Character preview", { exact: true }).waitFor();
  for (const width of [1280, 1024, 390]) {
    await page.setViewportSize({ width, height: 800 });
    for (const selector of [".class-orb", ".preview-orb"]) {
      const { dx, dy, visible } = await page.locator(selector).evaluate(orb => {
        const circle = orb.getBoundingClientRect();
        const icon = orb.querySelector("svg").getBoundingClientRect();
        return {
          dx: icon.left + icon.width / 2 - (circle.left + circle.width / 2),
          dy: icon.top + icon.height / 2 - (circle.top + circle.height / 2),
          visible: icon.width > 0 && icon.height > 0,
        };
      });
      assert.ok(visible && Math.abs(dx) < 1 && Math.abs(dy) < 1,
        `${selector} icon at ${width}px should be centered, measured offset (${dx}, ${dy})`);
    }
  }
});

test("the welcome compass shares the center of all three rings", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.goto(server.resolvedUrls.local[0] + "#/dashboard");
  const art = page.locator(".empty-hero-art");
  await art.waitFor();
  for (const width of [1920, 1280, 1024, 721]) {
    await page.setViewportSize({ width, height: 900 });
    const [compass, ...rings] = await art.locator("svg, span").evaluateAll(elements => elements.map(el => {
      const box = el.getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    }));
    assert.equal(rings.length, 3);
    for (const ring of rings) {
      assert.ok(Math.abs(compass.x - ring.x) < 1 && Math.abs(compass.y - ring.y) < 1,
        `Welcome compass and ring centers differ at ${width}px`);
    }
  }
  await page.setViewportSize({ width: 720, height: 900 });
  assert.equal(await art.isVisible(), false);
});

test("the desktop sidebar toggle stays at the bottom, remembers its setting and supports the keyboard", async t => {
  const desktop = { width: 1280, height: 800 };
  const page = await browser.newPage({ viewport: desktop });
  t.after(() => page.close());
  await page.goto(server.resolvedUrls.local[0] + "#/dashboard");
  const sidebar = page.locator(".sidebar");
  const width = async () => (await sidebar.boundingBox()).width;
  const collapse = page.getByRole("button", { name: "Collapse sidebar", exact: true });
  const expand = page.getByRole("button", { name: "Expand sidebar", exact: true });
  async function assertToggleAtBottom(toggle) {
    for (const viewport of [desktop, { width: 1024, height: 480 }]) {
      await page.setViewportSize(viewport);
      const rail = await sidebar.boundingBox();
      const button = await toggle.boundingBox();
      const bottom = button.y + button.height;
      const gap = rail.y + rail.height - bottom;
      assert.ok(gap >= 0 && gap <= 24 && bottom <= viewport.height,
        `At ${viewport.width}×${viewport.height}, toggle ends at ${bottom}px with ${gap}px below it in the sidebar`);
    }
    await page.setViewportSize(desktop);
  }
  const navigation = sidebar.getByRole("navigation", { name: "Main navigation" });
  await navigation.waitFor();
  assert.ok(await collapse.isVisible(), "the expanded desktop sidebar offers a collapse button");
  assert.equal(await collapse.getAttribute("aria-expanded"), "true");
  const expandedWidth = await width();
  await assertToggleAtBottom(collapse);

  await collapse.focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  assert.ok(await collapse.evaluate(el => el === document.activeElement));
  await page.keyboard.press("Enter");
  await expand.waitFor();
  assert.ok(await expand.evaluate(el => el === document.activeElement));
  assert.equal(await expand.getAttribute("aria-expanded"), "false");
  const compactWidth = await width();
  assert.ok(compactWidth < expandedWidth);
  await assertToggleAtBottom(expand);
  assert.ok(await navigation.getByRole("button", { name: "My guides", exact: true }).isVisible());

  await page.reload();
  await expand.waitFor();
  assert.equal(await width(), compactWidth);
  await page.setViewportSize({ width: 1023, height: desktop.height });
  assert.equal(await expand.isVisible(), false);
  assert.equal(await collapse.isVisible(), false);
  assert.ok(await navigation.getByRole("button", { name: "My guides", exact: true }).isVisible());
  await page.setViewportSize(desktop);
  await expand.press("Space");
  await collapse.waitFor();
  assert.ok(await collapse.evaluate(el => el === document.activeElement));
  assert.equal(await width(), expandedWidth);
  await page.evaluate(() => {
    const key = "questrelay.v1.settings";
    const settings = JSON.parse(localStorage.getItem(key) || "{}");
    localStorage.setItem(key, JSON.stringify({ ...settings, compactSidebar: true }));
  });
  await page.reload();
  await expand.waitFor();
  assert.equal(await width(), compactWidth);
});

const guide = {
  id: "shared", format: "questrelay", version: 1, edition: "forever", name: "Shared guide",
  createdAt: "2026-01-01T00:00:00Z",
  character: { name: "Warrior", source: "manual", race: 6, class: 1, level: 46, xp: 0, questsDone: [], questLog: [], professions: [] },
  preferences: { targetLevel: 47, excludedZones: [], preferredZones: [], professions: [], dungeons: [], reputationGoals: [] },
  steps: ["Visit Kargath", "Return to Booty Bay"].map((title, index) => ({
    id: String(index), kind: "accept", zone: 33, zoneName: "Stranglethorn Vale", title,
  })),
  summary: { startLevel: 46, targetLevel: 47, reachedLevel: 46, totalXp: 0, questCount: 1, stepCount: 2,
    estimatedMinutes: 15, zones: [], dungeons: 0, classQuests: 0, professions: [], reputations: [], levelCurve: [],
    xpBreakdown: { quests: 0, mobs: 0, dungeons: 0, exploration: 0 } },
};

test("a synced surname follows the right character across old guides, search and the wizard", async t => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  t.after(() => page.close());
  const name = "Longfirstname Stonewalker";
  await page.addInitScript(({ original, name }) => {
    if (localStorage.getItem("questrelay.v1.guides")) return;
    const old = { ...original.character, source: "addon", name: "Longfirstname", realm: "", playerGuid: "Player-1-AA" };
    const other = { ...old, playerGuid: "Player-1-BB" };
    const guides = [{ ...original, character: old }, { ...original, id: "alt", name: "Other guide", character: other }];
    for (const [key, value] of Object.entries({ guides, active: original.id, profile: { ...old, name },
      otherProfiles: [{ ...other, name: "Longfirstname Wildhorn" }] })) {
      localStorage.setItem("questrelay.v1." + key, JSON.stringify(value));
    }
  }, { original: guide, name });
  await page.goto(server.resolvedUrls.local[0] + "#/guides");
  const roster = page.getByRole("region", { name: "Characters" });
  await roster.waitFor();
  assert.equal(await roster.getByRole("link").count(), 2);
  assert.equal(await page.locator(".character-meta strong").textContent(), name);
  assert.ok(await page.locator(".character-meta strong").evaluate(el => el.scrollWidth <= el.clientWidth));
  await page.getByPlaceholder(/Search guides or characters/).fill("Stonewalker");
  assert.equal(await page.locator(".guide-card").count(), 1);
  assert.match(await page.locator(".guide-card").innerText(), /Shared guide[\s\S]*Longfirstname Stonewalker/);
  await roster.getByText("Longfirstname Wildhorn", { exact: true }).click();
  assert.equal(await page.locator("main h1").textContent(), "Longfirstname Wildhorn");
  await page.reload();
  assert.equal(await page.locator("main h1").textContent(), "Longfirstname Wildhorn");
  await page.getByRole("navigation").getByRole("button", { name: "New guide" }).click();
  assert.equal(await page.getByLabel("Character name", { exact: true }).inputValue(), name);
  await page.getByRole("combobox", { name: "Saved character" }).click();
  await page.getByRole("option", { name: /Longfirstname Wildhorn/ }).click();
  assert.equal(await page.getByLabel("Character name", { exact: true }).inputValue(), "Longfirstname Wildhorn");
});

for (const desktop of [false, true]) test(`${desktop ? "Desktop" : "Web"} starts with characters and opens the chosen journey without changing the active guide`, async t => {
  const page = await browser.newPage({ viewport: desktop ? { width: 1280, height: 720 } : { width: 390, height: 844 } });
  t.after(() => page.close());
  await page.addInitScript(({ original, desktop }) => {
    if (desktop) window.__TAURI_INTERNALS__ = { invoke: async () => null };
    if (localStorage.getItem("questrelay.v1.guides")) return;
    const other = { ...original, id: "second", name: "The long road", character: { ...original.character, name: "Mara", realm: "Forever" } };
    const guides = [original, other, { ...other, id: "older", name: "Other route", createdAt: "2025-10-10T00:00:00Z" }];
    const progress = { second: { guideId: "second", level: 47, xp: 542, source: "manual", updatedAt: "2026-02-01T00:00:00Z",
      completed: ["0"], currentStepId: "1" } };
    if (desktop) localStorage.setItem("questrelay.v1.otherProfiles", JSON.stringify([
      { ...other.character, source: "addon", level: 48, xp: 178, updatedAt: "2026-03-01T00:00:00Z",
        equipment: [{ id: 9387, slot: 8, name: "Mara's boots" }], attributes: { agility: 107 } },
    ]));
    for (const [key, value] of Object.entries({ guides, progress, active: original.id, profile: original.character, settings: { onboardingDone: true } })) {
      localStorage.setItem("questrelay.v1." + key, JSON.stringify(value));
    }
  }, { original: guide, desktop });
  await page.goto(server.resolvedUrls.local[0]);
  const heading = page.getByRole("main").getByRole("heading", { level: 1 });
  assert.equal(await heading.textContent(), "My guides");
  const roster = page.getByRole("region", { name: "Characters" });
  const nav = page.getByRole("navigation", { name: "Main navigation" });
  assert.equal(await nav.getByRole("button", { name: "Dashboard" }).count(), 0);
  assert.equal(await roster.getByRole("link").count(), 2);
  const mara = roster.getByRole("link", { name: /Mara.*Forever/ });
  assert.match(await mara.innerText(), desktop ? /Level 48/i : /Level 47/i);
  assert.match(await mara.innerText(), /1 of 2 steps/);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  if (!desktop) await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await mara.press("Enter");
  const journey = page.getByRole("tabpanel", { name: "Journey" });
  await journey.getByRole("heading", { name: "Return to Booty Bay" }).waitFor();
  assert.equal(new URL(page.url()).hash, "#/guides/second");
  assert.equal(await nav.getByRole("button", { name: "My guides" }).getAttribute("aria-current"), "page");
  assert.match(await heading.innerText(), /Mara/);
  assert.ok((await heading.boundingBox()).y >= 0, "The selected character should be visible on arrival");
  assert.match(await journey.innerText(), /1 of 2 steps/);
  if (desktop) {
    assert.match(await journey.innerText(), /Level 48\s+178 \/ /);
    await journey.getByRole("button", { name: "Open guide" }).click();
    await page.getByRole("heading", { name: "The long road" }).waitFor();
    assert.match(await page.getByRole("main").innerText(), /1 of 2 steps done · level 48/);
    await page.getByRole("button", { name: "Back to journey" }).click({ timeout: 3500 });
  }
  await page.reload();
  await journey.getByRole("heading", { name: "Return to Booty Bay" }).waitFor();
  const character = page.getByRole("tabpanel", { name: "Character" });
  await page.getByRole("tab", { name: "Character", exact: true }).click();
  await character.waitFor();
  assert.equal(new URL(page.url()).hash, "#/guides/second/character");
  await page.reload();
  await character.waitFor();
  assert.match(await heading.innerText(), /Mara/);
  assert.equal(await page.locator(".character-chip").getByText("Mara", { exact: true }).count(), 1);
  if (desktop) {
    await character.getByRole("button", { name: /Feet.*Mara's boots/ }).waitFor();
    assert.match(await character.innerText(), /107/);
  } else {
    assert.match(await character.innerText(), /No equipment/i);
  }
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.ok(await page.getByRole("tablist").evaluate(tabs => tabs.scrollWidth <= tabs.clientWidth), "Show all four tabs on phones");
  await page.goBack();
  await journey.waitFor();
  const picker = page.getByRole("combobox", { name: "Character guide" });
  assert.equal(await picker.locator("option").count(), 2);
  await picker.selectOption("older");
  await journey.getByRole("heading", { name: "Visit Kargath" }).waitFor();
  await journey.getByRole("button", { name: "Mark current step done" }).click();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("questrelay.v1.progress")).older?.completed.length === 1);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.active"))), "shared");
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.profile")).name), "Warrior");
  await page.getByRole("button", { name: "Quest Relay home" }).click();
  await roster.waitFor();
  await page.getByRole("region", { name: "Saved guides" }).getByRole("link", { name: guide.name, exact: true }).click();
  await journey.getByRole("heading", { name: "Visit Kargath" }).waitFor();
  assert.match(await heading.innerText(), /Warrior/);
  assert.equal(new URL(page.url()).hash, "#/guides/shared");
  await page.goto(server.resolvedUrls.local[0] + "#/dashboard/second");
  await journey.getByRole("heading", { name: "Return to Booty Bay" }).waitFor();
  assert.equal(new URL(page.url()).hash, "#/guides/second");
});

// The page and tab entrances translate their contents. Measure navigation from a settled layout.
async function waitForWizardLayout(page) {
  await page.locator(".wizard-page").evaluate(async wizard => {
    await document.fonts.ready;
    await Promise.all(wizard.getAnimations({ subtree: true })
      .filter(animation => ["page-in", "tab-in"].includes(animation.animationName))
      .map(animation => animation.finished));
  });
}

for (const regenerate of [false, true]) test(`${regenerate ? "Regenerate" : "New guide"} walks through all journey tabs in both directions`, async t => {
  const page = await browser.newPage({ viewport: { width: regenerate ? 390 : 1366, height: 768 } });
  t.after(() => page.close());
  if (regenerate) await page.addInitScript(saved => localStorage.setItem("questrelay.v1.guides", JSON.stringify([saved])), guide);
  await page.goto(server.resolvedUrls.local[0] + (regenerate ? "#/regenerate/shared" : "#/new"));
  const button = name => page.getByRole("button", { name, exact: true });
  const next = button("Continue"), back = button("Back");
  const tabs = ["Content", "Training", "Zones", "Dungeons", "Reputation"];
  const checkTab = async (name, moved = true) => {
    const selected = page.getByRole("tab", { selected: true, name: new RegExp("^" + name) });
    await selected.waitFor({ timeout: 3000 });
    await page.getByRole("tabpanel", { name: new RegExp("^" + name) }).waitFor({ timeout: 3000 });
    assert.equal(await button("Your journey").getAttribute("aria-current"), "step");
    if (moved) await page.waitForFunction(el => el === document.activeElement, await selected.elementHandle(), { timeout: 3000 });
    assert.ok(await selected.evaluate(el => {
      const r = el.getBoundingClientRect();
      const list = el.closest('[role="tablist"]').getBoundingClientRect();
      return r.left >= list.left && r.right <= list.right && r.top >= 0 && r.bottom <= innerHeight;
    }), name + " should be in view");
  };
  if (!regenerate) await next.click();
  await page.getByRole("tablist", { name: "Guide preferences" }).waitFor();
  await waitForWizardLayout(page);
  const batch = page.getByRole("combobox", { name: "Outdoor quest batch size" });
  await checkTab("Content", !regenerate);
  await batch.selectOption("6");
  for (const name of tabs.slice(1)) {
    await next.click();
    await checkTab(name);
  }
  await next.click();
  await button(regenerate ? "Regenerate guide" : "Generate guide").waitFor();
  assert.match(await page.locator(".review-card").filter({ hasText: "Quest pickups" }).innerText(), /6 quests per batch/);
  for (const name of [...tabs].reverse()) {
    await back.click();
    await checkTab(name);
  }
  assert.equal(await batch.inputValue(), "6");
  await back.click();
  await page.getByLabel("Character name", { exact: true }).waitFor();
  await next.click();
  await page.getByRole("tab", { name: /^Zones/ }).click();
  await next.press("Enter");
  await checkTab("Dungeons");
  await button("Generate").click();
  await button(regenerate ? "Regenerate guide" : "Generate guide").waitFor();
});

test("Quest pickups are editable only on Your journey for new and regenerated guides", async t => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  t.after(() => page.close());
  await page.addInitScript(saved => localStorage.setItem("questrelay.v1.guides", JSON.stringify([saved])),
    { ...guide, preferences: { ...guide.preferences, questBatchSize: 7, advancePickupReserve: 0 } });
  const url = server.resolvedUrls.local[0];
  const batch = page.getByRole("combobox", { name: "Outdoor quest batch size" });
  const reserve = page.getByRole("combobox", { name: "Advance pickup reserve" });
  const description = () => reserve.evaluate(select => document.getElementById(select.getAttribute("aria-describedby")).innerText);
  const values = async () => [await batch.inputValue({ timeout: 10000 }), await reserve.inputValue()];
  await page.goto(url + "#/new");
  await page.getByLabel("Character name", { exact: true }).waitFor();
  assert.equal(await page.locator(".quest-pickups").count(), 0);
  await page.getByRole("button", { name: "Your journey" }).click();
  assert.deepEqual(await values(), ["10", "10"]);
  assert.match(await description(), /30 of 40/);
  await page.setViewportSize({ width: 1024, height: 760 });
  await page.evaluate(() => document.fonts.ready);
  const [left, right] = await Promise.all([batch.boundingBox(), reserve.boundingBox()]);
  if (right.x > left.x + left.width) assert.ok(Math.abs(left.y - right.y) < 2, "Side-by-side pickup selectors stay aligned");
  await page.setViewportSize({ width: 320, height: 760 });
  assert.ok(await page.locator(".quest-pickups").evaluate(section => section.scrollWidth <= section.clientWidth));
  await page.setViewportSize({ width: 1280, height: 720 });
  await batch.selectOption("3");
  await reserve.selectOption("14");
  assert.match(await description(), /26 of 40/);
  assert.deepEqual(await values(), ["3", "14"]);
  await page.getByRole("button", { name: "Generate", exact: true }).click();
  const review = page.locator(".review-card").filter({ hasText: "Quest pickups" });
  assert.match(await review.innerText(), /3 quests per batch/);
  assert.match(await review.innerText(), /26 of 40/);
  await page.getByRole("button", { name: "Your journey" }).click();
  await reserve.selectOption("40");
  assert.match(await description(), /disabled/i);
  await page.getByRole("button", { name: "Character", exact: true }).click();
  assert.equal(await page.locator(".quest-pickups").count(), 0);
  await page.getByRole("button", { name: "Your journey" }).click();
  assert.deepEqual(await values(), ["3", "40"]);
  await page.getByRole("button", { name: "Reset pickups" }).click();
  assert.deepEqual(await values(), ["10", "10"]);
  await page.goto(url + "#/regenerate/shared");
  await page.reload();
  assert.deepEqual(await values(), ["7", "0"]);
  assert.match(await description(), /last free slot/i);
  await page.getByRole("button", { name: "Reset choices" }).click();
  assert.deepEqual(await values(), ["10", "10"]);
});

test("Rare mob quests default to off and can be reviewed, regenerated and reset", async t => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  t.after(() => page.close());
  await page.addInitScript(saved => localStorage.setItem("questrelay.v1.guides", JSON.stringify([saved])),
    { ...guide, preferences: { ...guide.preferences, includeRareQuests: true } });
  const url = server.resolvedUrls.local[0];
  const toggle = page.getByRole("switch", { name: /Include rare mob quests/ });
  await page.goto(url + "#/new");
  await page.getByRole("button", { name: "Your journey" }).click();
  assert.equal(await toggle.isChecked(), false);
  await toggle.click();
  assert.equal(await toggle.isChecked(), true);
  await page.getByRole("button", { name: "Generate", exact: true }).click();
  await page.getByText("Rare mob quests included", { exact: true }).waitFor();
  await page.goto(url + "#/regenerate/shared");
  await page.reload();
  assert.equal(await toggle.isChecked(), true);
  await page.getByRole("button", { name: "Reset choices" }).click();
  assert.equal(await toggle.isChecked(), false);
});

test("Starting position changes the regenerated route, survives reopening and stays separate from the addon profile", async t => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  t.after(() => page.close());
  const capture = { ...guide.character, race: 1, source: "addon", level: 4, zone: 1, zoneName: "Dun Morogh", x: 46, y: 53 };
  await page.addInitScript(saved => {
    if (localStorage.getItem("questrelay.v1.guides")) return;
    localStorage.setItem("questrelay.v1.guides", JSON.stringify([saved]));
    localStorage.setItem("questrelay.v1.profile", JSON.stringify(saved.character));
  }, { ...guide, character: capture, summary: { ...guide.summary, startLevel: 4, targetLevel: 5 },
    generationSettings: { workers: 1, budgetMs: 10000 } });
  const url = server.resolvedUrls.local[0] + "#/regenerate/shared";
  const button = name => page.getByRole("button", { name, exact: true });
  const dialog = page.getByRole("dialog", { name: "Choose a starting position" });
  const zone = dialog.getByLabel("Starting zone");
  const x = dialog.getByLabel("X", { exact: true });
  const y = dialog.getByLabel("Y", { exact: true });
  const apply = button("Use this start");
  const start = page.locator(".route-start-description");
  await page.goto(url);
  await button("Generate").click();
  assert.match(await start.innerText(), /Dun Morogh \(46, 53\)/);
  await button("Change start").click();
  await zone.selectOption("12");
  assert.ok(await apply.isDisabled(), "Changing maps clears the previous map's coordinates");
  const map = dialog.getByRole("img", { name: "Map of Elwynn Forest" });
  await map.evaluate(img => img.decode());
  const bounds = await map.boundingBox();
  await map.click({ position: { x: bounds.width * 0.25, y: bounds.height * 0.75 } });
  assert.ok(Math.abs(Number(await x.inputValue()) - 25) < 0.5);
  assert.ok(Math.abs(Number(await y.inputValue()) - 75) < 0.5);
  await dialog.locator(".start-pin").waitFor();
  await x.fill("101");
  assert.ok(await apply.isDisabled());
  await y.fill("");
  await x.fill("43.5");
  assert.ok(await apply.isDisabled());
  await y.fill("65.5");
  await apply.click();
  await button("Change start").click();
  await zone.selectOption("1519");
  await dialog.getByLabel("Landmark").selectOption({ label: "Flight point · Stormwind" });
  assert.equal(await x.inputValue(), "71.62");
  assert.equal(await y.inputValue(), "72.25");
  assert.ok(await apply.isEnabled());
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.match(await start.innerText(), /Elwynn Forest \(43.5, 65.5\)/);
  await button("Regenerate guide").click();
  await button("Apply & save").click({ timeout: 60000 });
  await page.getByRole("heading", { name: guide.name, exact: true }).waitFor();
  const [saved, profile] = await page.evaluate(() => [JSON.parse(localStorage.getItem("questrelay.v1.guides"))[0],
    JSON.parse(localStorage.getItem("questrelay.v1.profile"))]);
  const point = { zone: 12, x: 43.5, y: 65.5 };
  assert.deepEqual(saved.startPosition, point);
  const from = saved.steps.find(step => step.walkFrom)?.walkFrom;
  assert.deepEqual([from?.zone, from?.x, from?.y], [12, 43.5, 65.5]);
  for (const player of [profile, saved.character]) assert.deepEqual([player.zone, player.x, player.y], [1, 46, 53]);
  await page.goto(url);
  await page.reload();
  await button("Generate").click();
  assert.match(await start.innerText(), /Elwynn Forest \(43.5, 65.5\)/);
  await button("Reset start").click();
  assert.match(await start.innerText(), /Dun Morogh \(46, 53\)/);
  await page.goto(server.resolvedUrls.local[0] + "#/new");
  await button("Generate").click();
  assert.match(await start.innerText(), /Dun Morogh \(46, 53\)/, "A new guide defaults to the character location");
});

test("Starting position can replace a flight destination on a new guide and reset restores the landing requirement", async t => {
  const page = await browser.newPage({ viewport: { width: 1024, height: 640 } });
  t.after(() => page.close());
  await page.addInitScript(character => {
    localStorage.setItem("questrelay.v1.profile", JSON.stringify(character));
  }, { ...guide.character, source: "addon", onTaxi: true, zone: 215 });
  await page.goto(server.resolvedUrls.local[0] + "#/new");
  const button = name => page.getByRole("button", { name, exact: true });
  await button("Generate").click();
  assert.ok(await button("Generate guide").isDisabled());
  await button("Change start").click();
  await page.getByLabel("Starting zone").selectOption("215");
  await page.getByLabel("Landmark").selectOption({ index: 1 });
  await button("Use this start").click();
  assert.ok(await button("Generate guide").isEnabled());
  assert.equal(await page.getByText("Flight destination", { exact: true }).count(), 0);
  await button("Reset start").click();
  assert.ok(await button("Generate guide").isDisabled());
  await page.getByText("Flight destination", { exact: true }).waitFor();
});

test("Zones share previews and guide choices between the list and the interactive map", async t => {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1027 } });
  t.after(() => page.close());
  await page.addInitScript(guide => {
    localStorage.setItem("questrelay.v1.guides", JSON.stringify([guide]));
  }, { ...guide, preferences: { ...guide.preferences, preferredZones: [33], excludedZones: [45] } });
  await page.goto(server.resolvedUrls.local[0] + "#/regenerate/shared");
  const tab = page.getByRole("tab", { name: /^Zones/ });
  await tab.click();
  const panel = page.locator("#prefs-panel-zones");
  const list = panel.locator(".zone-grid");
  const map = panel.getByRole("group", { name: "Zone map" });
  const zone = (view, id) => view.locator(`[data-zone-id="${id}"]`);
  const ids = view => view.locator("[data-zone-id]").evaluateAll(els => els.map(el => el.dataset.zoneId).sort());
  await map.waitFor();
  assert.deepEqual(await ids(map), await ids(list));
  assert.ok((await map.boundingBox()).x > (await list.boundingBox()).x);
  assert.match(await zone(map, 33).getAttribute("aria-label"), /Preferred/);
  assert.match(await zone(map, 45).getAttribute("aria-label"), /Excluded/);
  const clear = panel.getByRole("button", { name: "Clear zone choices" });
  await clear.click();

  await zone(list, 440).hover();
  assert.ok(await zone(map, 440).evaluate(el => el.classList.contains("preview")));
  await zone(list, 440).click();
  await tab.hover();
  assert.equal(await map.locator(".preview").count(), 0);
  assert.match(await zone(map, 440).getAttribute("aria-label"), /Preferred/);
  await zone(map, 440).hover();
  assert.ok(await zone(list, 440).evaluate(el => el.classList.contains("preview")));
  assert.match(await panel.locator(".zone-map-status").innerText(), /Tanaris/);
  await zone(map, 440).click();
  assert.match(await zone(list, 440).getAttribute("aria-label"), /Excluded/);
  await zone(map, 440).press("Space");
  assert.match(await zone(list, 440).getAttribute("aria-label"), /Neutral/);
  await page.keyboard.press("ArrowRight");
  assert.equal(await zone(map, 440).evaluate(el => el === document.activeElement), false);
  await page.keyboard.press("ArrowLeft");
  assert.ok(await zone(map, 440).evaluate(el => el === document.activeElement));
  await page.keyboard.press("Tab");
  assert.ok(await map.evaluate(el => !el.contains(document.activeElement)), "Tab leaves the map in one step");

  const input = panel.getByPlaceholder(/Find a zone/);
  await input.fill("Ironforge");
  await zone(map, 1537).click();
  assert.match(await zone(list, 1537).getAttribute("aria-label"), /Preferred/);
  await zone(map, 16593).click();
  await zone(map, 16593).click();
  await page.getByRole("tab", { name: /^Dungeons/ }).click();
  await tab.click();
  assert.equal(await input.inputValue(), "Ironforge");
  await input.fill("");
  assert.match(await zone(list, 16593).getAttribute("aria-label"), /Excluded/);
  assert.match(await zone(map, 1537).getAttribute("aria-label"), /Preferred/);
  assert.match(await page.locator(".wizard-aside").innerText(), /Ironforge/);
  assert.match(await page.locator(".wizard-aside").innerText(), /Zephras Isle/);
  await page.setViewportSize({ width: 390, height: 800 });
  assert.ok((await map.boundingBox()).y > (await list.boundingBox()).y);
  assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth));
  await clear.click();
  assert.equal(await panel.locator("[data-zone-id]:is(.preferred, .excluded)").count(), 0);
});

test("Zones stay under the pointer when the first choice adds a count on a compact desktop", async t => {
  const page = await browser.newPage({ viewport: { width: 1024, height: 600 } });
  t.after(() => page.close());
  await page.goto(server.resolvedUrls.local[0] + "#/new");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("tab", { name: /^Zones/ }).click();
  const panel = page.locator("#prefs-panel-zones");
  const tanaris = panel.locator('.zone-atlas [data-zone-id="440"]');
  await tanaris.waitFor();
  await waitForWizardLayout(page);
  await tanaris.hover();
  const before = await tanaris.boundingBox();
  await tanaris.click();
  assert.deepEqual(await tanaris.boundingBox(), before);
  await page.mouse.down();
  await page.mouse.up();
  assert.match(await tanaris.getAttribute("aria-label"), /Excluded/);
  assert.ok(await panel.evaluate(el => el.scrollHeight <= el.clientHeight));
});

test("Dungeons preview the precise entrance while selection stays on the cards", async t => {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1027 } });
  t.after(() => page.close());
  await page.addInitScript(guide => {
    localStorage.setItem("questrelay.v1.guides", JSON.stringify([guide]));
  }, { ...guide, preferences: { ...guide.preferences, dungeons: [10027, 10022], mandatoryDungeons: [10022] } });
  await page.goto(server.resolvedUrls.local[0] + "#/regenerate/shared");
  const tab = page.getByRole("tab", { name: /^Dungeons/ });
  await tab.click();
  const panel = page.locator("#prefs-panel-dungeons");
  const atlas = panel.getByRole("group", { name: "Dungeon locations" });
  const card = id => panel.locator(`.dungeon-choice[data-dungeon-id="${id}"]`);
  const pin = atlas.locator(".dungeon-location");
  const status = atlas.getByRole("status");
  const search = panel.getByPlaceholder(/Find a dungeon/);
  await atlas.waitFor();
  assert.ok((await atlas.boundingBox()).x > (await card(10027).boundingBox()).x);
  assert.equal(await atlas.locator("button, [role=button], [tabindex]").count(), 0);
  assert.equal(await atlas.locator(".dungeon-marker.mandatory").count(), 1);
  const direMaul = atlas.locator('.dungeon-marker[data-dungeon-id="10022"]');
  await direMaul.hover();
  assert.ok(await card(10022).evaluate(el => el.classList.contains("preview")));
  assert.equal(await panel.locator(".dungeon-choice.nearby").count(), 2);
  assert.match(await status.innerText(), /Feralas · 62\.9, 24\.9/);
  assert.match(await atlas.locator(".dungeon-inset img").getAttribute("src"), /1444\.webp$/);
  await tab.hover();
  assert.equal(await panel.locator(".dungeon-choice:is(.preview, .nearby)").count(), 0);
  assert.equal(await atlas.locator(".dungeon-inset").count(), 0);

  await search.fill("Dire Maul East");
  await direMaul.hover();
  assert.equal(await pin.getAttribute("data-dungeon-id"), "10027");
  assert.ok(await card(10027).evaluate(el => el.classList.contains("preview")));
  assert.equal(await search.inputValue(), "Dire Maul East");
  await search.fill("Dire Maul");
  assert.equal(await panel.locator(".dungeon-choice").count(), 3);
  await card(10027).hover();
  assert.match(await status.innerText(), /Feralas · 64\.9, 29\.4/);
  const east = await pin.getAttribute("transform");
  assert.equal(await atlas.locator('svg[aria-label="Kalimdor"] .dungeon-location').count(), 1);
  assert.match(await atlas.locator(".dungeon-inset img").getAttribute("src"), /1444\.webp$/);
  await card(10022).focus();
  assert.notEqual(await pin.getAttribute("transform"), east);
  assert.match(await status.innerText(), /Feralas · 62\.9, 24\.9/);
  await page.keyboard.press("Space");
  assert.equal(await atlas.locator(".dungeon-marker.mandatory").count(), 0);
  assert.equal(await atlas.locator(".dungeon-marker.selected").count(), 1, "East remains likely when North is cleared");

  await search.fill("Scarlet Monastery");
  assert.equal(await panel.locator(".dungeon-choice").count(), 4);
  const library = card(189303);
  await library.hover();
  assert.match(await status.innerText(), /Tirisfal Glades · 85\.4, 32\.5/);
  assert.equal(await atlas.locator('svg[aria-label="Eastern Kingdoms"] .dungeon-location').count(), 1);
  await library.click();
  await library.click();
  await tab.hover();
  assert.equal(await pin.count(), 0);
  assert.equal(await atlas.locator(".dungeon-inset").count(), 0);
  const marker = atlas.locator(".dungeon-marker.mandatory");
  const dot = await marker.boundingBox();
  await page.mouse.click(dot.x + dot.width / 2, dot.y + dot.height / 2);
  assert.equal(await marker.getAttribute("data-dungeon-id"), "189303");
  assert.equal(await pin.getAttribute("data-dungeon-id"), "189303");
  assert.match(await atlas.locator(".dungeon-inset img").getAttribute("src"), /1420\.webp$/);
  assert.ok(await library.evaluate(el => el.classList.contains("mandatory")));
  await panel.locator(".dungeon-legend").getByRole("button", { name: "Clear", exact: true }).click();
  assert.equal(await atlas.locator(".dungeon-marker:is(.mandatory, .selected)").count(), 0);

  await search.fill("");
  await page.setViewportSize({ width: 1280, height: 720 });
  const zg = atlas.locator('.dungeon-marker[data-dungeon-id="1977"]');
  const before = await zg.boundingBox();
  await zg.hover();
  assert.match(await status.innerText(), /Zul'Gurub/);
  assert.ok(await card(1977).evaluate(el => {
    const row = el.getBoundingClientRect(), list = el.parentElement.getBoundingClientRect();
    return el.classList.contains("preview") && row.top >= list.top - 1 && row.bottom <= list.bottom + 1;
  }));
  assert.deepEqual(await zg.boundingBox(), before);
});

function professionControls(panel, name) {
  const button = label => panel.getByRole("button", { name: label, exact: true });
  return {
    card: button(name), quests: button(name + " quests"), training: button(name + " skill target"),
    target: panel.getByRole("spinbutton", { name: name + " target skill", exact: true }),
    decrease: button(name + " decrease target skill"), increase: button(name + " increase target skill"),
  };
}

test("Training keeps profession cards and their independent options reachable by keyboard at desktop and mobile widths", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.goto(server.resolvedUrls.local[0] + "#/new");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  const content = page.getByRole("tabpanel", { name: "Content" });
  assert.equal(await professionControls(content, "Leatherworking").card.count(), 0, "Profession selection belongs in Training");
  await page.getByRole("tab", { name: "Content" }).press("ArrowRight");
  const panel = page.getByRole("tabpanel", { name: /^Training/ });
  const trainingTab = page.getByRole("tab", { name: /^Training/ });
  await page.waitForFunction(() => document.activeElement?.id === "prefs-tab-training");
  await page.keyboard.press("Tab");
  const routine = panel.getByRole("switch", { name: /Visit class trainers/ });
  if (await panel.evaluate(el => el === document.activeElement)) await page.keyboard.press("Tab");
  assert.ok(await routine.evaluate(el => el === document.activeElement));
  await page.keyboard.press("Space");
  assert.ok(await routine.isChecked());
  const p = professionControls(panel, "Leatherworking");
  const focused = locator => locator.evaluate(el => el === document.activeElement);
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    assert.equal(await p.card.getAttribute("aria-pressed"), "false");
    await p.card.press("Space");
    assert.equal(await p.card.getAttribute("aria-pressed"), "true");
    assert.equal(await p.quests.getAttribute("aria-pressed"), "true");
    assert.equal(await p.training.getAttribute("aria-pressed"), "false");
    assert.equal(await p.target.count(), 0);
    await page.keyboard.press("Tab");
    assert.ok(await focused(p.quests));
    await page.keyboard.press("Tab");
    assert.ok(await focused(p.training));
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    assert.ok(await focused(p.decrease));
    await page.keyboard.press("Space");
    await page.keyboard.press("Tab");
    assert.ok(await focused(p.target));
    assert.equal(await p.target.inputValue(), "299");
    await page.keyboard.press("Tab");
    assert.ok(await focused(p.increase));
    const bounds = await panel.boundingBox();
    for (const control of [p.quests, p.training, p.decrease, p.target, p.increase]) {
      const box = await control.boundingBox();
      assert.ok(box.x >= bounds.x && box.x + box.width <= Math.min(width, bounds.x + bounds.width) + 1,
        `A selected profession control extends outside Training at ${width}px`);
    }
    await p.quests.press("Space");
    assert.equal(await p.training.getAttribute("aria-pressed"), "true");
    await p.training.press("Space");
    assert.equal(await p.card.getAttribute("aria-pressed"), "false");
    assert.equal(await p.quests.count(), 0);
    assert.ok(await focused(p.card), "Hiding the last option should return keyboard focus to its profession card");
  }
  for (const viewport of [{ width: 1280, height: 720 }, { width: 1024, height: 600 }]) {
    await page.setViewportSize(viewport);
    const last = professionControls(panel, "First Aid").card;
    await last.press("Shift+Tab");
    await page.keyboard.press("Tab");
    assert.ok(await last.evaluate(el => el === document.activeElement));
    const field = await last.boundingBox();
    const reset = await page.getByRole("button", { name: "Reset choices" }).boundingBox();
    assert.ok(field.y >= 0 && field.y + field.height <= reset.y, `Focused profession overlaps footer at ${viewport.width}px`);
  }
  await trainingTab.press("ArrowLeft");
  await page.getByRole("tabpanel", { name: "Content" }).waitFor();
});

test("Training allows two distinct primary professions and all three secondary skills", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.goto(server.resolvedUrls.local[0] + "#/new");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("tab", { name: /^Training/ }).click();
  const panel = page.getByRole("tabpanel", { name: /^Training/ });
  const alchemy = professionControls(panel, "Alchemy");
  const smithing = professionControls(panel, "Blacksmithing");
  const enchanting = professionControls(panel, "Enchanting");

  await alchemy.card.click();
  await smithing.card.click();
  assert.ok(await panel.getByRole("status").filter({ hasText: /2 of 2 primary profession slots used/i }).isVisible());
  for (const name of ["Enchanting", "Engineering", "Inscription", "Jewelcrafting"]) {
    const { card } = professionControls(panel, name);
    assert.ok(await card.isDisabled(), `Two quest selections must also block ${name}`);
    await card.evaluate(button => button.click());
    assert.equal(await card.getAttribute("aria-pressed"), "false");
  }
  for (const name of ["Cooking", "Fishing", "First Aid"]) {
    const secondary = professionControls(panel, name);
    await secondary.card.click();
    await secondary.training.click();
  }
  for (const name of ["Cooking", "Fishing", "First Aid"]) {
    const secondary = professionControls(panel, name);
    assert.equal(await secondary.quests.getAttribute("aria-pressed"), "true");
    assert.equal(await secondary.training.getAttribute("aria-pressed"), "true");
  }
  await alchemy.training.click();
  await alchemy.quests.click();
  assert.ok(await enchanting.card.isDisabled(), "Skill-only Alchemy still uses its slot");
  await alchemy.training.press("Space");
  assert.ok(await enchanting.card.isEnabled(), "Removing the last active option releases the slot");
  assert.ok(await panel.getByRole("status").filter({ hasText: /1 of 2 primary profession slots used/i }).isVisible());
  await enchanting.card.click();
  assert.ok(await alchemy.card.isDisabled(), "The replacement profession now uses the available slot");
  assert.equal(await smithing.quests.getAttribute("aria-pressed"), "true");
});

test("Training preserves the last valid skill, enforces learned primary slots and saves goals with the guide", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.addInitScript(guide => {
    if (!localStorage.getItem("questrelay.v1.guides")) {
      localStorage.setItem("questrelay.v1.guides", JSON.stringify([guide]));
    }
  }, { ...guide, character: { ...guide.character, race: 1, level: 4,
    professions: [{ id: 0, name: "Jewelcrafting", skill: 12, max: 75 },
      { id: 773, name: "Inscription", skill: 0, max: 0 }] },
    summary: { ...guide.summary, startLevel: 4, targetLevel: 5 }, generationSettings: { workers: 1, budgetMs: 10000 } });
  await page.goto(server.resolvedUrls.local[0] + "#/regenerate/shared");
  const tab = page.getByRole("tab", { name: /^Training/ });
  const panel = page.getByRole("tabpanel", { name: /^Training/ });
  const routine = panel.getByRole("switch", { name: /Visit class trainers/ });
  const alchemy = professionControls(panel, "Alchemy");
  const firstAid = professionControls(panel, "First Aid");
  const skinning = professionControls(panel, "Skinning");
  const jewelcrafting = professionControls(panel, "Jewelcrafting");
  await tab.click();
  await routine.check();
  assert.equal(await jewelcrafting.card.count(), 1, "Training includes learned professions without a verified skill route");
  await jewelcrafting.card.click();
  assert.equal(await jewelcrafting.quests.getAttribute("aria-pressed"), "true");
  assert.equal(await jewelcrafting.training.count(), 0);
  await jewelcrafting.quests.press("Space");
  assert.equal(await jewelcrafting.card.getAttribute("aria-pressed"), "false");
  await alchemy.card.click();
  assert.ok(await skinning.card.isDisabled(), "Learned Jewelcrafting and quest-only Alchemy fill the two slots");
  await alchemy.training.click();
  assert.ok(await jewelcrafting.card.isEnabled(), "A learned profession can still be configured at the limit");
  await alchemy.card.click();
  assert.equal(await alchemy.training.count(), 0);
  assert.ok(await skinning.card.isEnabled(), "Removing an unlearned profession frees its slot");
  await jewelcrafting.card.click();
  await alchemy.card.click();
  assert.equal(await alchemy.training.getAttribute("aria-pressed"), "false");
  await alchemy.training.click();
  await alchemy.quests.click();
  await firstAid.card.click();
  await firstAid.training.click();
  await firstAid.target.fill("3");
  await firstAid.target.press("Tab");

  const skill = alchemy.target;
  await skill.fill("1");
  await skill.press("Tab");
  assert.equal(await skill.inputValue(), "1");
  assert.ok(await alchemy.decrease.isDisabled());
  await alchemy.increase.click();
  assert.equal(await skill.inputValue(), "2");
  await skill.fill("300");
  await skill.press("Tab");
  assert.equal(await skill.inputValue(), "300");
  assert.ok(await alchemy.increase.isDisabled());
  await alchemy.decrease.click();
  assert.equal(await skill.inputValue(), "299");
  await skill.fill("6");
  await skill.press("Enter");
  assert.ok(await skill.evaluate(el => el === document.activeElement), "Committing the target keeps focus in the field");
  await page.keyboard.press("ArrowUp");
  assert.equal(await skill.inputValue(), "7");
  await alchemy.increase.click();
  assert.equal(await skill.inputValue(), "8", "The step button continues from the number just typed");
  for (const invalid of ["301", "0", "2.5", ""]) {
    await skill.fill("");
    if (invalid) await skill.pressSequentially(invalid);
    assert.equal(await skill.getAttribute("aria-invalid"), "true");
    const message = await skill.evaluate(el => el.getAttribute("aria-describedby")?.split(" ")
      .map(id => document.getElementById(id)?.textContent).join(" "));
    assert.match(message, /1.*300/);
    await skill.press("Tab");
    assert.equal(await skill.inputValue(), "8");
  }
  await page.getByRole("button", { name: "Generate", exact: true }).click();
  const review = page.locator(".review-card").filter({ has: page.getByText("Training", { exact: true }) });
  const choices = await review.innerText();
  assert.match(choices, /Class trainer visits/);
  assert.match(choices, /Alchemy 8/);
  assert.match(choices, /First Aid 3/);
  await page.getByRole("button", { name: "Regenerate guide", exact: true }).click();
  await page.getByRole("button", { name: "Apply & save", exact: true }).click({ timeout: 60000 });
  await page.getByRole("heading", { name: guide.name, exact: true }).waitFor();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.guides"))[0]);
  assert.deepEqual(saved.preferences.professions, [755, 129], "Learned Jewelcrafting quests and First Aid are saved alongside Alchemy training");
  assert.deepEqual(saved.preferences.professionTargets, [{ id: 171, target: 8 }, { id: 129, target: 3 }],
    "Editing a target preserves the order of the selected training stops");
  assert.ok(saved.steps.some(step => step.kind === "train" && /Warrior training/.test(step.title)));
  assert.ok(saved.steps.some(step => step.professionProgress?.id === 171 && step.professionProgress.skill === 8));
  assert.ok(saved.steps.some(step => step.professionProgress?.id === 129 && step.professionProgress.skill === 3));
  await page.goto(server.resolvedUrls.local[0] + "#/regenerate/shared");
  await page.reload();
  await tab.click();
  assert.ok(await routine.isChecked());
  assert.equal(await skill.inputValue(), "8");
  assert.equal(await firstAid.target.inputValue(), "3");
  assert.equal(await alchemy.quests.getAttribute("aria-pressed"), "false");
  assert.equal(await firstAid.quests.getAttribute("aria-pressed"), "true");
  assert.equal(await jewelcrafting.quests.getAttribute("aria-pressed"), "true");
  assert.ok(await skinning.card.isDisabled());
  await page.getByRole("button", { name: "Reset choices" }).click();
  assert.equal(await routine.isChecked(), false);
  for (const { card } of [alchemy, firstAid, skinning, jewelcrafting]) assert.equal(await card.getAttribute("aria-pressed"), "false");
  await skinning.card.click();
  assert.ok(await skinning.training.isEnabled());
});

test("Training reconciles legacy choices with the character's two learned professions on regeneration", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  const original = { ...guide, character: { ...guide.character, professions: [
    { id: 171, name: "Alchemy", skill: 10, max: 75 }, { id: 186, name: "Mining", skill: 12, max: 75 },
  ] }, preferences: { ...guide.preferences, professions: [164, 333, 171, 186, 185, 356, 129],
    professionTargets: [{ id: 202, target: 60 }, { id: 356, target: 90 }] } };
  await page.addInitScript(saved => localStorage.setItem("questrelay.v1.guides", JSON.stringify([saved])), original);
  await page.goto(server.resolvedUrls.local[0] + "#/regenerate/shared");
  await page.getByRole("tab", { name: /^Training/ }).click();
  const panel = page.getByRole("tabpanel", { name: /^Training/ });
  for (const name of ["Alchemy", "Mining", "Cooking", "Fishing", "First Aid"]) {
    assert.equal(await professionControls(panel, name).card.getAttribute("aria-pressed"), "true", name);
  }
  assert.equal(await professionControls(panel, "Fishing").target.inputValue(), "90");
  for (const name of ["Blacksmithing", "Enchanting", "Engineering"]) {
    const p = professionControls(panel, name);
    assert.equal(await p.card.getAttribute("aria-pressed"), "false", name);
    assert.ok(await p.card.isDisabled(), name);
    assert.equal(await p.target.count(), 0);
  }
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.guides"))[0]);
  assert.deepEqual(saved.preferences, original.preferences, "Opening the regeneration draft preserves the saved route");
});

test("Create my first guide imports a compressed addon route from the character paste field", async t => {
  const exported = { ...guide, name: "First saved route",
    character: { ...guide.character, professions: [{ id: 356, name: "Fishing", skill: 45, max: 75, bonus: 5 }] },
    preferences: { ...guide.preferences, dungeons: [209], mandatoryDungeons: [209],
      reputationGoals: [{ factionId: 21, target: "exalted" }], professions: [356, 773],
      professionTargets: [{ id: 129, target: 20 }, { id: 356, target: 60 }],
    },
  };
  const header = ["QR1", exported.name, 46, 47, 2, JSON.stringify(exported)].join("~");
  const rows = exported.steps.map(step => [step.id, step.kind, step.zone, step.zoneName, "", "", 0, "", step.title, ""].join("~"));
  const encoded = execFileSync("luajit", ["-e", `
    time = os.time; SlashCmdList = {}
    LibDeflate = dofile("addon/QuestRelay_Guide/Libs/LibDeflate/LibDeflate.lua")
    dofile("addon/QuestRelay_Guide/Core.lua"); dofile("addon/QuestRelay_Guide/Profile.lua"); dofile("addon/QuestRelay_Guide/Commands.lua")
    function QuestRelay:Print() end; function QuestRelay:RefreshAll() end
    QuestRelay:InitDB()
    local text = io.read("*a")
    assert(not QuestRelay:ImportGuideString(text), "wait for the player's character before saving an import")
    function UnitGUID(unit) if unit == "player" then return "Player-1-ABCD" end end
    function UnitName() return "Warrior" end
    assert(QuestRelay:ImportGuideString(text))
    local state = QuestRelay:State(); state.done["0"] = true; state.current = "1"
    function QuestRelay:ShowTextWindow(_, text) io.write(text) end
    SlashCmdList.QUESTRELAY("export")
  `], { input: [header, ...rows].join("\n"), encoding: "utf8", cwd: new URL("../", import.meta.url) });
  assert.match(encoded, /^QRZ1:/);
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.addInitScript(() => {
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function(message, ...args) {
      if (message.type === "start") sessionStorage.setItem("routeRegenerated", "1");
      return post.call(this, message, ...args);
    };
  });
  await page.goto(server.resolvedUrls.local[0] + "#/dashboard");
  await page.getByRole("button", { name: "Create my first guide", exact: true }).click();
  await page.getByRole("button", { name: /Paste.*(profile|guide|addon)/i }).click();
  const input = page.locator("textarea");
  const apply = page.getByRole("button", { name: "Import guide", exact: true });
  await input.fill(encoded.slice(0, Math.floor(encoded.length / 2)));
  await apply.click({ timeout: 3000 });
  await page.locator('[role="alert"], .toast.error').filter({ hasText: /guide|export/i }).first().waitFor();
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.guides") || "[]").length), 0);
  await input.fill(encoded);
  await apply.click();
  await page.getByRole("heading", { name: exported.name }).waitFor();
  await page.reload();
  await page.getByRole("heading", { name: exported.name }).waitFor();
  assert.match(await page.locator(".focus-step").innerText(), /Return to Booty Bay/);
  const state = await page.evaluate(() => {
    const [saved] = JSON.parse(localStorage.getItem("questrelay.v1.guides"));
    return { saved, progress: JSON.parse(localStorage.getItem("questrelay.v1.progress"))[saved.id],
      regenerated: sessionStorage.getItem("routeRegenerated") };
  });
  assert.deepEqual(state.saved.steps, exported.steps);
  assert.deepEqual(state.saved.preferences, exported.preferences);
  assert.deepEqual(state.progress.completed, ["0"]);
  assert.equal(state.progress.currentStepId, "1");
  assert.equal(state.regenerated, null);
  await page.goto(server.resolvedUrls.local[0] + "#/regenerate/" + state.saved.id);
  await page.getByRole("tab", { name: /^Training/ }).click();
  const panel = page.getByRole("tabpanel", { name: /^Training/ });
  const fishing = professionControls(panel, "Fishing");
  const aid = professionControls(panel, "First Aid");
  const inscription = professionControls(panel, "Inscription");
  assert.equal(await fishing.quests.getAttribute("aria-pressed"), "true");
  assert.equal(await fishing.target.inputValue(), "60");
  const skillText = /45\s*\/\s*75.*\+5/;
  assert.match(await fishing.card.innerText(), skillText);
  assert.match(await fishing.card.evaluate(el => el.getAttribute("aria-describedby")?.split(" ")
    .map(id => document.getElementById(id)?.textContent).join(" ")), skillText);
  assert.equal(await aid.quests.getAttribute("aria-pressed"), "false");
  assert.equal(await aid.target.inputValue(), "20");
  assert.equal(await inscription.quests.getAttribute("aria-pressed"), "true");
  assert.equal(await inscription.training.count(), 0);
});

test("an addon route opens at its saved step and keeps its generation options after refresh", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  const otherCharacter = { ...guide.character, name: "Explorer", race: 1, class: 8, source: "addon" };
  await page.addInitScript(profile => {
    if (!sessionStorage.getItem("seededProfile")) {
      localStorage.setItem("questrelay.v1.profile", JSON.stringify(profile));
      sessionStorage.setItem("seededProfile", "1");
    }
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function(message, ...args) {
      if (message.type === "start") sessionStorage.setItem("routeRegenerated", "1");
      return post.call(this, message, ...args);
    };
  }, otherCharacter);
  await page.goto(server.resolvedUrls.local[0] + "#/guides");
  const open = page.getByRole("button", { name: "Import from addon", exact: true });
  await open.click({ timeout: 5000 });
  const dialog = page.getByRole("dialog", { name: "Import from addon" });
  const input = dialog.getByRole("textbox", { name: "Guide string" });
  assert.ok(await input.evaluate(el => document.activeElement === el));
  await page.keyboard.press("Escape");
  assert.ok(await open.evaluate(el => document.activeElement === el));
  await open.click();
  await input.fill("an incomplete export");
  await dialog.getByRole("button", { name: "Import guide" }).click();
  await dialog.getByRole("alert").waitFor();
  assert.equal(await input.getAttribute("aria-invalid"), "true");
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.guides") || "[]").length), 0);
  const exported = { ...guide, name: "Route from the addon",
    preferences: { ...guide.preferences, dungeons: [209], mandatoryDungeons: [209], includeClassQuests: true,
      allowGroupQuests: true, preferredZones: [33], excludedZones: [45], reputationGoals: [{ factionId: 21, target: "exalted" }] } };
  const progress = { completed: ["0"], currentStepId: "1",
    identity: { name: "Traveler", realm: "Test Realm", level: 47, race: 6, class: 1, xp: 5 } };
  const header = ["QR1", exported.name, 46, 47, 2, JSON.stringify(exported), JSON.stringify(progress)].join("~");
  const rows = exported.steps.map(step => [step.id, step.kind, step.zone, step.zoneName, "", "", 0, "", step.title, ""].join("~"));
  await input.fill([header, ...rows].join("\n"));
  await dialog.getByRole("button", { name: "Import guide" }).click();
  const heading = page.getByRole("heading", { name: exported.name, exact: true });
  await heading.waitFor();
  assert.ok(await heading.evaluate(el => el === document.activeElement));
  assert.match(await page.locator(".focus-step").innerText(), /Return to Booty Bay/);
  await page.reload();
  await page.getByRole("heading", { name: exported.name, exact: true }).waitFor();
  await page.getByText("Imported progress from Traveler · Test Realm").waitFor();
  assert.match(await page.locator(".focus-step").innerText(), /Return to Booty Bay/);
  const saved = await page.evaluate(() => {
    const [guide] = JSON.parse(localStorage.getItem("questrelay.v1.guides"));
    return { guide, progress: JSON.parse(localStorage.getItem("questrelay.v1.progress"))[guide.id],
      regenerated: sessionStorage.getItem("routeRegenerated") };
  });
  assert.deepEqual(saved.guide.preferences, exported.preferences);
  assert.deepEqual(saved.guide.steps.map(s => s.title), exported.steps.map(s => s.title));
  assert.equal(saved.progress.currentStepId, "1");
  assert.deepEqual(saved.progress.completed, ["0"]);
  assert.equal(saved.regenerated, null);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.profile")).name), "Explorer");

  await page.getByRole("navigation").getByRole("button", { name: "My guides" }).click();
  await open.click();
  await input.fill(["QR1~Earlier route~46~47~2", ...rows].join("\n"));
  await dialog.getByRole("button", { name: "Import guide" }).click();
  await page.getByRole("heading", { name: "Earlier route" }).waitFor();
  await page.getByText("The original generation options are unavailable for this addon export.").waitFor();
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.guides")).length), 2);
});

test("regenerating an addon route with unknown race and class requires the player to choose both", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.addInitScript(guide => {
    localStorage.setItem("questrelay.v1.guides", JSON.stringify([{ ...guide, generationOptionsUnavailable: true,
      character: { ...guide.character, name: "Unknown character", race: 0, class: 0 } }]));
    localStorage.setItem("questrelay.v1.profile", JSON.stringify({ ...guide.character, name: "Another player", source: "addon" }));
  }, guide);
  await page.goto(server.resolvedUrls.local[0] + "#/regenerate/shared");
  await page.getByRole("heading", { name: "Who is leveling?" }).waitFor({ timeout: 5000 });
  const generate = page.getByRole("button", { name: "Generate", exact: true });
  assert.ok(await generate.isDisabled());
  assert.ok(await page.getByRole("button", { name: "Continue" }).isDisabled());
  assert.ok(await page.locator("#character-class").isDisabled());
  await page.locator("#character-race").click();
  await page.getByRole("option", { name: "Human", exact: true }).click();
  assert.ok(await generate.isDisabled(), "selecting just a race must not silently choose a class");
  await page.locator("#character-class").click();
  await page.getByRole("option", { name: "Mage", exact: true }).click();
  await generate.click();
  await page.getByRole("button", { name: "Regenerate guide", exact: true }).waitFor();
});


for (const [chosenClass, dungeons] of [["Mage", [718]], ["Paladin", [209, 718]]]) {
  test(`skipping the journey tab uses only the ${chosenClass}'s valid saved choices`, async t => {
    const page = await browser.newPage();
    t.after(() => page.close());
    const settings = { ...guide.preferences, dungeons: [2437, 209, 718], mandatoryDungeons: [2437, 209],
      reputationGoals: [{ factionId: 76, target: "exalted" }, { factionId: 21, target: "honored" }],
      preferredZones: [33], excludedZones: [45], professions: [164], allowGroupQuests: true };
    await page.addInitScript(({ guide, settings }) => {
      localStorage.setItem("questrelay.v1.guides", JSON.stringify([{ ...guide, preferences: settings }]));
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function(message, ...args) {
        if (message.type === "start") window.startedPreferences = message.request.preferences;
        return post.call(this, message, ...args);
      };
    }, { guide, settings });
    await page.goto(server.resolvedUrls.local[0] + "#/regenerate/shared");
    await page.getByRole("button", { name: "Character", exact: true }).click();
    await page.locator("#character-race").click();
    await page.getByRole("option", { name: "Human", exact: true }).click();
    await page.locator("#character-class").click();
    await page.getByRole("option", { name: chosenClass, exact: true }).click();
    await page.getByRole("button", { name: "Generate", exact: true }).click();
    const worldReview = await page.getByText("World", { exact: true }).locator("..").innerText();
    const factionReview = await page.locator(".review-card").filter({ hasText: "Reputation" }).innerText();
    await page.getByRole("button", { name: "Regenerate guide", exact: true }).click();
    await page.waitForFunction(() => !!window.startedPreferences);
    const request = await page.evaluate(() => window.startedPreferences);
    assert.deepEqual(request.dungeons, dungeons);
    assert.deepEqual(request.mandatoryDungeons, dungeons.filter(id => id === 209));
    assert.deepEqual(request.reputationGoals, [{ factionId: 21, target: "honored" }]);
    for (const option of ["preferredZones", "excludedZones", "professions", "allowGroupQuests"])
      assert.deepEqual(request[option], settings[option]);
    assert.match(worldReview, new RegExp(dungeons.length + " dungeons selected"));
    assert.match(factionReview, /1 selected/);
  });
}

async function selectJsonFile(page, button, name, contents) {
  // Headless Firefox cancels an intercepted native chooser before Playwright
  // can supply a file. Let setInputFiles dispatch the browser's change event.
  await page.evaluate(() => {
    const nativeClick = HTMLInputElement.prototype.click;
    HTMLInputElement.prototype.click = function () {
      if (this.type !== "file") return nativeClick.call(this);
      HTMLInputElement.prototype.click = nativeClick;
      this.hidden = true;
      this.dataset.testPicker = "";
      document.body.append(this);
    };
  });
  await button.click();
  const input = page.locator("input[data-test-picker]");
  await input.setInputFiles({ name, mimeType: "application/json", buffer: Buffer.from(contents) });
  await input.evaluate(el => el.remove());
}

test("loading reports finished files and recovers a saved guide after a failed download", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.addInitScript(guide => {
    if (!sessionStorage.getItem("seededLibrary")) {
      localStorage.setItem("questrelay.v1.guides", JSON.stringify([guide]));
      sessionStorage.setItem("seededLibrary", "1");
    }
  }, guide);
  let release;
  const blocked = new Promise(resolve => { release = resolve; });
  let attempts = 0;
  await page.route("**/data/forever/quests.json", async route => {
    if (++attempts > 1) return route.continue();
    await blocked;
    return route.fulfill({ status: 503, body: "Temporarily unavailable" });
  });
  await page.goto(server.resolvedUrls.local[0] + "#/guide/shared");
  try {
    await page.waitForFunction(() => {
      const value = Number(document.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow"));
      return value > 0 && value < 100;
    });
  } finally { release(); }
  await page.getByRole("heading", { name: "Could not start" }).waitFor();
  await page.getByRole("button", { name: "Retry loading game data" }).click();
  await page.getByRole("heading", { name: guide.name, exact: true }).waitFor();
  assert.equal(attempts, 2);
});

async function twoTabs(t, { withoutWebLocks = false, guides = [guide] } = {}) {
  const context = await browser.newContext();
  t.after(() => context.close());
  // Register before the application listener so a suspended tab can be modeled
  // consistently in engines that dispatch storage events directly to Window.
  await context.addInitScript(() => window.addEventListener("storage", event => {
    if (window.delayStorageEvents) event.stopImmediatePropagation();
  }));
  if (withoutWebLocks) await context.addInitScript(() => Object.defineProperty(navigator, "locks", { value: undefined }));
  const first = await context.newPage();
  await first.goto(server.resolvedUrls.local[0]);
  await first.evaluate(gs => localStorage.setItem("questrelay.v1.guides", JSON.stringify(gs)), guides);
  await first.reload();
  const second = await context.newPage();
  await Promise.all([first, second].map(async page => {
    await page.goto(server.resolvedUrls.local[0] + "#/guide/shared");
    await page.getByRole("tab", { name: /^Steps/ }).click();
  }));
  return [first, second];
}

test("edit a saved copy, recover from a storage failure and resume its notes and cursor in the addon", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.goto(server.resolvedUrls.local[0]);
  await page.evaluate(g => {
    localStorage.setItem("questrelay.v1.guides", JSON.stringify([g]));
    localStorage.setItem("questrelay.v1.active", JSON.stringify(g.id));
    const progress = { guideId: g.id, completed: [], currentStepId: "1", level: 46, xp: 0, source: "manual", updatedAt: g.createdAt };
    localStorage.setItem("questrelay.v1.progress", JSON.stringify({[g.id]:progress}));
  }, guide);
  await page.goto(server.resolvedUrls.local[0] + "#/guide/shared");
  await page.reload();
  await page.getByRole("tab", { name: /^Steps/ }).click();
  await page.getByRole("button", { name: "Edit a copy" }).click();
  const dialog = page.getByRole("dialog", {name:"Edit a copy"}), note = "Wait ~ here 50%\n持ち物";
  const field = dialog.getByRole("textbox", {name:"My note"});
  await field.fill("discard this");
  await dialog.getByRole("button", {name:"Undo"}).click();
  assert.equal(await field.inputValue(), "");
  await field.fill(note);
  await page.evaluate(() => {
    const previous = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key === "questrelay.v1.guides") { Storage.prototype.setItem = previous; throw new DOMException("Storage full", "QuotaExceededError"); }
      previous.call(this, key, value);
    };
  });
  await dialog.getByRole("button", {name:"Save edited copy"}).click();
  await dialog.getByText(/could not be saved/i).waitFor();
  assert.equal(await field.inputValue(), note);
  await dialog.getByRole("button", {name:"Save edited copy"}).click();
  await page.getByRole("heading", {name:"Shared guide (edited)",exact:true}).waitFor();
  const copyId = page.url().split("/").at(-1);
  assert.notEqual(copyId, guide.id);
  await page.reload();
  await page.getByRole("tab", {name:/^Steps/}).click();
  assert.equal(await page.locator(".step-personal-note").innerText(), "My note " + note);
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.active"))), guide.id);
  await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { configurable:true, value:{
    writeText: text => { window.copiedGuide = text; return Promise.resolve(); }
  } }));
  await page.getByRole("button", { name: "Copy addon string", exact:true }).click();
  await page.waitForFunction(() => window.copiedGuide?.startsWith("QRZ2:"));
  const transferred = await page.evaluate(() => window.copiedGuide);
  const reexported = execFileSync("luajit", ["-e", `
    time=os.time; SlashCmdList={}; LibDeflate=dofile("addon/QuestRelay_Guide/Libs/LibDeflate/LibDeflate.lua")
    dofile("addon/QuestRelay_Guide/Core.lua"); dofile("addon/QuestRelay_Guide/Profile.lua"); dofile("addon/QuestRelay_Guide/Commands.lua")
    function UnitName() return "Warrior" end; function GetRealmName() return "Test" end
    function QuestRelay:RefreshAll() end; function QuestRelay:Print() end
    QuestRelay:InitDB(); assert(QuestRelay:ImportGuideString(io.read("*a")))
    assert(QuestRelay:CurrentStep().id=="1"); assert(QuestRelay:CurrentStep().personalNote:match("Wait ~ here 50%%"))
    io.write(QuestRelay:EncodeGuide())
  `], {input:transferred, encoding:"utf8"});
  assert.match(reexported, /^QRZ1:/);
  const offline = await loadOfflinePlanner();
  t.after(() => offline.close());
  const { readAddonRoute } = await offline.ssrLoadModule("/src/core/addon.ts");
  const restored = readAddonRoute(reexported);
  assert.equal(restored.progress.currentStepId, "1");
  assert.equal(restored.guide.steps.find(step => step.id === "1").personalNote, note);
  assert.deepEqual(restored.guide.preferences, readAddonRoute(transferred).guide.preferences);
  await page.goto(server.resolvedUrls.local[0] + "#/guide/shared");
  await page.getByRole("tab", { name: /^Steps/ }).click();
  assert.equal(await page.locator(".step-personal-note").count(), 0);
});

test("save and reload a reordered Northshire route, and reject a stale structural copy", async t => {
  const offline = await loadOfflinePlanner();
  t.after(() => offline.close());
  const [{ loadDataset, setDataRoot }, { emptyCharacter, defaultPreferences }, { planRoute }, { unpack }] =
    await Promise.all(["/src/core/data.ts", "/src/core/guide.ts", "/src/core/planner.ts", "/src/core/storageMigration.ts"]
      .map(file => offline.ssrLoadModule(file)));
  setDataRoot(new URL("data/forever", server.resolvedUrls.local[0]).href);
  const world = await loadDataset();
  const original = await planRoute(world, { name: "Northshire errands",
    character: { ...emptyCharacter(1, 1, 1), zone: 12, x: 48, y: 43 }, preferences: defaultPreferences(3) });
  const source = { ...original, id: "shared" };
  const [page, concurrent] = await twoTabs(t, { guides: [source] });
  await page.getByRole("button", { name: "Follow this guide" }).click();
  await page.getByText("Now following this guide.").waitFor();

  async function openEditor(tab) {
    await tab.getByRole("button", { name: "Edit a copy" }).click();
    return tab.getByRole("dialog", { name: "Edit a copy" });
  }
  async function edit(dialog, questId, operation) {
    await dialog.getByRole("button", { name: "Change quest order" }).click();
    const quests = dialog.getByRole("combobox", { name: "Quest block" });
    await quests.selectOption(String(questId));
    await dialog.getByRole("button", { name: operation }).click();
    await quests.waitFor({ state: "hidden" });
  }
  const dialog = await openEditor(page);
  await edit(dialog, 333, "Exclude quest");
  await edit(dialog, 33, "Move later");
  await dialog.getByRole("heading", { name: "Changed stops" }).waitFor();
  await dialog.getByRole("button", { name: "Save edited copy" }).click();
  await page.getByRole("heading", { name: "Northshire errands (edited)", exact: true }).waitFor();
  const copyId = page.url().split("/").at(-1);
  await page.reload();
  await page.getByRole("tab", { name: /^Steps/ }).click();
  const library = async () => JSON.parse(unpack(await page.evaluate(() => localStorage.getItem("questrelay.v1.guides"))));
  const [untouched, copy] = await library();
  assert.deepEqual(untouched.steps, source.steps.map(step => JSON.parse(JSON.stringify(step))));
  assert.equal(copy.id, copyId);
  const beforeMove = source.steps.filter(s => s.kind === "turnin" && s.questId !== 333).map(s => s.questId);
  const afterMove = copy.steps.filter(s => s.kind === "turnin").map(s => s.questId);
  assert.equal(afterMove.indexOf(33), beforeMove.indexOf(33) + 1);
  assert.deepEqual(afterMove.filter(id => id !== 33), beforeMove.filter(id => id !== 33));
  assert.ok(copy.steps.every(s => s.questId !== 333));
  assert.equal(copy.summary.reachedLevel, 3);
  assert.notEqual(copy.summary.estimatedMinutes, source.summary.estimatedMinutes);
  const progress = await page.evaluate(id => JSON.parse(localStorage.getItem("questrelay.v1.progress"))[id], copyId);
  assert.equal(progress.currentStepId, copy.steps[0].id);
  assert.equal(await page.locator(".replay-position strong").innerText(), copy.steps[0].title);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.active"))), source.id);

  // Check the real browser transfer through the game's parser, including each destination.
  await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
    writeText: text => { window.copiedGuide = text; return Promise.resolve(); },
  } }));
  await page.getByRole("button", { name: "Copy addon string" }).click();
  await page.waitForFunction(() => window.copiedGuide?.startsWith("QRZ2:"));
  const payload = await page.evaluate(() => window.copiedGuide);
  const rows = execFileSync("luajit", ["-e", [
    'time=os.time; SlashCmdList={}; LibDeflate=dofile("addon/QuestRelay_Guide/Libs/LibDeflate/LibDeflate.lua")',
    'dofile("addon/QuestRelay_Guide/Core.lua"); dofile("addon/QuestRelay_Guide/Walking.lua"); dofile("addon/QuestRelay_Guide/Commands.lua")',
    'function UnitName() return "Player" end; function GetRealmName() return "Test" end',
    'function QuestRelay:Print() end; function QuestRelay:RefreshAll() end',
    'QuestRelay:InitDB(); assert(QuestRelay:ImportGuideString(io.read("*a")))',
    'print(QuestRelay:CurrentStep().id)',
    'for _, s in ipairs(QuestRelay:GetGuide().steps) do print(s.id, s.kind, s.quest, s.zone, s.x or "", s.y or "") end',
  ].join("\n")], { input: payload, encoding: "utf8" }).trimEnd().split(/\r?\n/);
  assert.equal(rows.shift(), progress.currentStepId);
  assert.deepEqual(rows.map(line => line.split("\t")),
    copy.steps.map(s => [s.id, s.kind, s.questId ?? 0, s.zone, s.x ?? "", s.y ?? ""].map(String)));

  const stale = await openEditor(concurrent);
  await edit(stale, 333, "Exclude quest");
  await page.goto(server.resolvedUrls.local[0] + "#/guide/shared");
  await page.getByRole("tab", { name: /^Steps/ }).click();
  await page.getByRole("button", { name: "Mark " + source.steps[0].title + " done", exact: true }).click();
  await page.waitForFunction(id => JSON.parse(localStorage.getItem("questrelay.v1.progress")).shared?.completed.includes(id), source.steps[0].id);
  await stale.getByRole("button", { name: "Save edited copy" }).click();
  await stale.getByText(/could not be saved/i).waitFor();
  assert.equal((await library()).length, 2);
});

test("long addon strings copy the full guide once without a version picker", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.addInitScript(template => {
    const steps = Array.from({length:2127}, (_, i) => ({id:"s"+i, kind:"talk", zone:33,
      zoneName:"Stranglethorn Vale", title:"Visit camp "+(i*1234567), detail:"Speak to Scout "+(i*29323),
      x:20+(i%10), y:32,
      personalNote:"Stop "+(i*389243), time:i*3.14}));
    localStorage.setItem("questrelay.v1.guides", JSON.stringify([{...template, steps}]));
    localStorage.setItem("questrelay.v1.active", JSON.stringify(template.id));
    window.copies = [];
    Object.defineProperty(navigator, "clipboard", { configurable:true, value:{
      writeText: async text => { window.copies.push(text); }
    } });
  }, guide);
  await page.goto(server.resolvedUrls.local[0]+"#/guide/shared");
  await page.getByRole("button",{name:"Copy addon string"}).click();
  await page.waitForFunction(() => window.copies.length > 0);
  const copies = await page.evaluate(() => window.copies);
  assert.equal(copies.length, 1);
  const [full] = copies;
  assert.equal(full.slice(0, 5), "QRZ2:");
  assert.ok(full.length > 16000);
  await page.getByText(/Addon string copied/).waitFor();
  assert.equal(await page.getByRole("dialog",{name:"Copy guide to WoW"}).count(), 0);
  const offline = await loadOfflinePlanner();
  t.after(() => offline.close());
  const { decodeGuide } = await offline.ssrLoadModule("/src/core/addon.ts");
  const snapshot = JSON.parse(decodeGuide(full).plannerSnapshot);
  assert.deepEqual(snapshot.character, guide.character);
  assert.deepEqual(snapshot.preferences, guide.preferences);
  assert.equal(snapshot.steps.length, 2127);

  // Replay the one clipboard string through the game's paste handler.
  const result = execFileSync("luajit", ["-e", `
    time=os.time; SlashCmdList={}; dofile("tests/addon/frames.lua")
    LibDeflate=dofile("addon/QuestRelay_Guide/Libs/LibDeflate/LibDeflate.lua")
    dofile("addon/QuestRelay_Guide/Core.lua"); dofile("addon/QuestRelay_Guide/Walking.lua")
    dofile("addon/QuestRelay_Guide/Commands.lua")
    function UnitName() return "Warrior" end; function GetRealmName() return "Test" end
    function QuestRelay:RefreshAll() end; function QuestRelay:Print() end
    QuestRelay:InitDB()
    local copy=io.read("*a")
    QuestRelay:ShowImport()
    local frame=QuestRelay.ImportFrame
    for i=1,#copy do frame.edit:RunScript("OnChar",copy:sub(i,i)) end
    frame.edit:RunScript("OnUpdate",0)
    frame.edit:RunScript("OnUpdate",0)
    for _,b in ipairs(frame.children) do if b:GetText()=="Import" then b:RunScript("OnClick") end end
    for i=1,200 do if not frame:IsShown() then break end; frame:RunScript("OnUpdate",0) end
    assert(not frame:IsShown(),frame.status:GetText())
    local g=QuestRelay:GetGuide()
    assert(#g.steps==2127 and g.steps[2127].personalNote=="Stop "..(2126*389243))
    assert(g.plannerSnapshot==copy:gsub("%s+",""))
    io.write(QuestRelay:EncodeGuide())
  `], {input:full,encoding:"utf8"});
  assert.deepEqual(JSON.parse(decodeGuide(result).plannerSnapshot), snapshot);
});

test("compare two long saved guides, swap them and keep the library read-only", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.goto(server.resolvedUrls.local[0] + "#/guides");
  await page.evaluate(template => {
    const steps = Array.from({ length: 1500 }, (_, i) => ({ id: "s" + i, kind: "turnin",
      questId: 10000 + i, title: "Delivery " + i, zone: 1, zoneName: "Dun Morogh" }));
    const base = { ...template, id: "baseline", name: "Morning route", steps };
    const revised = { ...base, id: "candidate", name: "Afternoon route", steps: [
      { ...steps[0], title: "Extra delivery", questId: 1 }, ...steps
    ].map((step, i) => ({ ...step, id: "s" + i })) };
    const older = { ...base, id: "older", name: "Older addon route", generationOptionsUnavailable: true,
      summary: { ...base.summary, estimatedMinutes: 0, reputations: [] } };
    localStorage.setItem("questrelay.v1.guides", JSON.stringify([base, revised, older]));
    localStorage.setItem("questrelay.v1.active", JSON.stringify(base.id));
  }, guide);
  await page.reload();
  const stored = () => page.evaluate(() => ["guides", "active", "progress"].map(key => localStorage.getItem("questrelay.v1." + key)));
  const before = await stored();
  const compare = page.getByRole("button", { name: "Compare", exact: true });
  await compare.focus();
  await page.keyboard.press("Enter");
  const baseline = page.getByRole("combobox", { name: "Baseline guide" });
  const candidate = page.getByRole("combobox", { name: "Candidate guide" });
  assert.equal(await baseline.inputValue(), "baseline");
  assert.equal(await candidate.inputValue(), "candidate");
  await page.getByText("Extra delivery", { exact: true }).waitFor();
  assert.equal(await page.getByText("Added", { exact: true }).count(), 1);
  await page.getByRole("button", { name: "Swap guides" }).click();
  assert.equal(await baseline.inputValue(), "candidate");
  assert.equal(await page.getByText("Removed", { exact: true }).count(), 1);
  await page.setViewportSize({ width: 390, height: 800 });
  const sides = await page.locator(".comparison-overview > section").evaluateAll(elements => elements.map(el => {
    const { top, bottom, width } = el.getBoundingClientRect();
    return { top, bottom, width };
  }));
  assert.equal(sides.length, 2);
  assert.ok(sides[1].top >= sides[0].bottom && sides.every(side => side.width < 390));
  await candidate.selectOption("older");
  const side = page.getByRole("region", { name: "Candidate route", exact: true });
  await side.getByRole("heading", { name: "Older addon route" }).waitFor();
  assert.equal(await side.getByText("Predicted duration").locator("..").locator("dd").innerText(), "Unknown");
  assert.equal(await side.getByText("Reputation goals").locator("..").locator("dd").innerText(), "Unknown");
  assert.deepEqual(await stored(), before);
});

for (const withoutWebLocks of [false, true]) {
  test(`two tabs retain simultaneous completions and additions using ${withoutWebLocks ? "IndexedDB" : "Web Locks"}`, async t => {
    const [a, b] = await twoTabs(t, { withoutWebLocks });
    if (!withoutWebLocks) {
      // Hold the origin lock until both clicks have actually arrived; each was
      // made while both tabs still showed the original uncompleted steps.
      await a.evaluate(() => new Promise(ready => {
        void navigator.locks.request("questrelay.v1.library", () => new Promise(release => {
          window.releaseLibraryLock = release;
          ready();
        }));
      }));
    } else {
      // Keep an older-webview transaction active while both tabs queue behind it.
      await a.evaluate(() => new Promise(ready => {
        const open = indexedDB.open("questrelay.v1.library");
        open.onsuccess = () => {
          const tx = open.result.transaction("lock", "readwrite");
          const store = tx.objectStore("lock");
          let held = true;
          window.releaseLibraryLock = () => { held = false; };
          const wait = () => { if (held) store.get(0).onsuccess = wait; };
          store.get(0).onsuccess = () => { ready(); wait(); };
          tx.oncomplete = () => open.result.close();
        };
      }));
    }
    await Promise.all([a, b].map((page, i) =>
      page.getByRole("button", { name: `Mark ${guide.steps[i].title} done`, exact: true }).click()));
    if (!withoutWebLocks) {
      await a.waitForFunction(async () =>
        (await navigator.locks.query()).pending.filter(lock => lock.name === "questrelay.v1.library").length >= 2);
    }
    await a.evaluate(() => window.releaseLibraryLock());
    for (const page of [a, b]) await page.getByText("2 done", { exact: true }).waitFor({ timeout: 15000 });
    await Promise.all([a, b].map(page => page.getByRole("button", { name: "Clone", exact: true }).click()));
    for (const page of [a, b]) {
      await page.goto(server.resolvedUrls.local[0] + "#/guides");
      await page.locator("article.guide-card").nth(2).waitFor();
      assert.equal(await page.locator("article.guide-card").count(), 3);
    }
  });
}

test("a tab with delayed storage events cannot recreate progress for a deleted guide", async t => {
  const [a, b] = await twoTabs(t);
  // Model a suspended tab then a click already dispatched against its old route.
  await b.evaluate(() => window.delayStorageEvents = true);
  a.once("dialog", d => d.accept());
  await a.getByRole("button", { name: "Delete guide" }).click();
  await a.getByText("No guides yet", { exact: true }).waitFor();
  await b.getByRole("button", { name: "Mark Visit Kargath done" }).click();
  await b.getByRole("heading", { name: "Guide not found" }).waitFor({ timeout: 15000 });
  assert.deepEqual(await b.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.progress"))), {});
});

test("Done & next only completes the step the player saw in a delayed tab", async t => {
  const [a, b] = await twoTabs(t);
  for (const page of [a, b]) await page.getByRole("tab", { name: "Overview" }).click();
  await b.evaluate(() => window.delayStorageEvents = true);
  await a.getByRole("button", { name: "Done & next" }).click();
  await a.getByRole("heading", { name: "Return to Booty Bay" }).waitFor();
  await b.getByRole("heading", { name: "Visit Kargath" }).waitFor();
  await b.getByRole("button", { name: "Done & next" }).click();
  await b.waitForFunction(() => document.querySelector(".guide-progress-head h2")?.textContent !== "Visit Kargath");
  assert.equal(await b.locator(".guide-progress-head h2").textContent(), "Return to Booty Bay");
});

test("deleting the final desktop guide also removes that route from the data addon", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.addInitScript(guide => {
    localStorage.setItem("questrelay.v1.settings", JSON.stringify({ addonInstalled: true, onboardingDone: true }));
    localStorage.setItem("questrelay.v1.guides", JSON.stringify([guide]));
    window.addonWrites = [];
    window.__TAURI_INTERNALS__ = { invoke: async (command, args) => {
      if (command === "install_addon") {
        window.addonWrites.push(args.lua);
        return { installed: true, message: "Written" };
      }
      return null;
    } };
  }, guide);
  await page.goto(server.resolvedUrls.local[0] + "#/guide/shared");
  await page.getByRole("tab", { name: /^Steps/ }).click();
  await page.waitForFunction(() => window.addonWrites.some(lua => lua.includes("Visit Kargath")));
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Delete guide" }).click();
  await page.getByText("No guides yet", { exact: true }).waitFor();
  await page.waitForFunction(() => window.addonWrites.at(-1)?.includes("QuestRelayActive = nil"), undefined, { timeout: 5000 });
  assert.doesNotMatch(await page.evaluate(() => window.addonWrites.at(-1)), /Visit Kargath/);
});

test("a clone queued before Reset everything finishes cannot repopulate the cleared library", async t => {
  const [settings, library] = await twoTabs(t);
  await settings.goto(server.resolvedUrls.local[0] + "#/settings");
  await settings.getByRole("tab", { name: "Data & backups" }).click();
  // Queue the two UI actions in a reproducible order, before either tab sees the reset.
  await library.evaluate(() => new Promise(held => {
    void navigator.locks.request("questrelay.v1.library", () => new Promise(release => {
      window.releaseLibraryLock = release;
      held();
    }));
  }));
  settings.once("dialog", dialog => dialog.accept());
  await settings.getByRole("button", { name: "Reset everything" }).click();
  const waitForQueued = count => library.waitForFunction(async n =>
    (await navigator.locks.query()).pending.filter(lock => lock.name === "questrelay.v1.library").length >= n, count);
  await waitForQueued(1);
  await library.getByRole("button", { name: "Clone", exact: true }).click();
  await waitForQueued(2);
  await library.evaluate(() => window.releaseLibraryLock());
  await settings.waitForURL("**/#/");
  await library.getByRole("heading", { name: "Guide not found" }).waitFor();
  const fresh = await library.context().newPage();
  await fresh.goto(server.resolvedUrls.local[0] + "#/guides");
  await fresh.getByRole("heading", { name: "My guides", exact: true }).waitFor();
  assert.equal(await fresh.locator("article.guide-card").count(), 0);
  await selectJsonFile(fresh, fresh.getByRole("button", { name: "Import file", exact: true }), "guide.json", JSON.stringify(guide));
  await fresh.locator("article.guide-card").first().waitFor();
  assert.equal(await fresh.locator("article.guide-card").count(), 1);
});

test("restoring a backup protects its progress against pending edits to the same guide ID", async t => {
  const [a, b] = await twoTabs(t);
  await b.evaluate(() => window.delayStorageEvents = true);
  const restored = { ...guide, name: "Restored guide" };
  const other = { ...guide, id: "other", name: "Second guide", character: { ...guide.character, name: "Other warrior" } };
  const backup = {
    format: "questrelay.backup", version: 1, exportedAt: guide.createdAt, guides: [restored, other], active: guide.id,
    progress: { shared: { guideId: guide.id, completed: ["1"], currentStepId: "0", level: 46, xp: 0,
      updatedAt: guide.createdAt, source: "manual" } },
    settings: { wowDir: "", addonInstalled: false, addonVersion: null, onboardingDone: false, theme: "slate", compactSidebar: false },
    profile: other.character,
  };
  await a.goto(server.resolvedUrls.local[0] + "#/settings");
  await a.getByRole("tab", { name: "Data & backups" }).click();
  await selectJsonFile(a, a.getByRole("button", { name: "Restore backup" }), "backup.json", JSON.stringify(backup));
  await a.getByText("Backup restored.", { exact: true }).waitFor();
  await b.getByRole("button", { name: "Mark Visit Kargath done" }).click();
  await b.getByRole("heading", { name: "Restored guide" }).waitFor();
  await b.getByText("1 done", { exact: true }).waitFor();
  assert.equal(await b.evaluate(() => document.documentElement.dataset.theme), "slate");
  assert.equal(await a.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.active"))), guide.id);
  assert.deepEqual(await b.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.progress")).shared.completed), ["1"]);
  await b.getByRole("button", { name: "Mark Visit Kargath done" }).click();
  await b.getByText("2 done", { exact: true }).waitFor();
  await a.goto(server.resolvedUrls.local[0] + "#/guide/shared");
  await a.getByRole("tab", { name: /^Steps/ }).click();
  await a.getByText("2 done", { exact: true }).waitFor();
});

test("a backup exported from a stale tab includes the other tab's latest completion", async t => {
  const [a, b] = await twoTabs(t);
  await a.goto(server.resolvedUrls.local[0] + "#/settings");
  await a.getByRole("tab", { name: "Data & backups" }).click();
  await a.evaluate(() => window.delayStorageEvents = true);
  await b.getByRole("button", { name: "Mark Visit Kargath done" }).click();
  await b.getByText("1 done", { exact: true }).waitFor();
  const downloaded = a.waitForEvent("download");
  await a.getByRole("button", { name: "Export backup" }).click();
  const file = await downloaded;
  const backup = JSON.parse(await readFile(await file.path(), "utf8"));
  assert.deepEqual(backup.progress.shared.completed, ["0"]);
  assert.equal(backup.guides[0].id, guide.id);
});

test("empty guide and backup files report the selected file and preserve the library", async t => {
  const [page] = await twoTabs(t);
  for (const [location, action, error] of [
    ["guides", "Import file", "The guide file is empty."],
    ["settings", "Restore backup", "The backup file is empty."],
  ]) {
    await page.goto(server.resolvedUrls.local[0] + "#/" + location);
    if (location === "settings") await page.getByRole("tab", { name: "Data & backups" }).click();
    await selectJsonFile(page, page.getByRole("button", { name: action, exact: true }), "empty.json", "");
    await page.getByText(error, { exact: false }).waitFor();
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.guides"))[0].id), guide.id);
  }
});

async function previewReplacement(page, candidate = guide, steps = [
  { ...candidate.steps[0], kind: "turnin", questId: 617, title: "Turn in Akiris by the Bundle" },
  { ...candidate.steps[1], questId: 572, title: "Accept Mok'thardin's Enchantment" },
]) {
  // Give the UI a reproducible new route whose step IDs collide with the old route.
  await page.addInitScript(guide => {
    window.Worker = class {
      postMessage(msg) {
        if (msg.initial) setTimeout(() => this.onmessage?.({ data: { type: "initial", score: {},
          guide: { ...guide, character: msg.request.character },
        } }), 0);
      }
      terminate() {}
    };
  }, { ...candidate, id: "candidate", steps });
  await page.goto(server.resolvedUrls.local[0] + "#/regenerate/shared");
  await page.reload();
  await page.getByRole("button", { name: "Generate", exact: true }).click();
  await page.getByRole("button", { name: "Regenerate guide", exact: true }).click();
  await page.getByRole("button", { name: "Apply & save" }).waitFor({ timeout: 10000 });
}

test("a timed regeneration that expires waiting for another tab preserves the saved guide", async t => {
  const [wizard, other] = await twoTabs(t);
  await wizard.addInitScript(() => {
    const now = Date.now.bind(Date);
    window.timerOffset = 0;
    Date.now = () => now() + window.timerOffset;
  });
  await previewReplacement(wizard, { ...guide, timedStartBy: Date.now() + 180_000 });
  const key = "questrelay.v1.library";
  await other.evaluate(key => new Promise(ready => {
    void navigator.locks.request(key, () => new Promise(release => {
      window.releaseSave = release;
      ready();
    }));
  }), key);
  await wizard.getByRole("button", { name: "Apply & save" }).click();
  await wizard.waitForFunction(async key => (await navigator.locks.query()).pending.some(lock => lock.name === key), key);
  await wizard.evaluate(() => { window.timerOffset = 240_000; });
  await other.evaluate(() => window.releaseSave());
  await wizard.getByText("A timed hand-in can no longer be reached. Updating the route for review.").waitFor({ timeout: 8000 });
  assert.deepEqual(await other.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.guides"))), [guide]);
});

test("the preview and saved guide identify auction-dependent projections and supplies", async t => {
  const [page] = await twoTabs(t);
  const candidate = { ...guide, steps: [{ ...guide.steps[0], kind: "collect", title: "Buy Golden Rod at the auction house",
    auctionPurchase: true, shoppingItem: { id: 11128, quantity: 1, bagTarget: 1 } }],
    summary: { ...guide.summary, reachedLevel: 47,
      reputations: [{ factionId: 2586, name: "Azeroth Commerce Authority", target: "friendly", targetPoints: 3000,
        earned: 3000, standing: "friendly", reached: true }] } };
  await previewReplacement(page, candidate, candidate.steps);
  await page.getByText(/1\/1 reputation goals projected/).waitFor();
  async function checkSupplies() {
    await page.getByText("Auction purchases depend on live listings", { exact: true }).click();
    await page.getByRole("list", { name: "Planned auction purchases" }).getByText("1 × Golden Rod").waitFor();
  }
  await checkSupplies();
  await page.getByRole("button", { name: "Apply & save" }).click();
  await page.getByRole("heading", { name: guide.name, exact: true }).waitFor();
  await checkSupplies();
  await page.getByRole("tab", { name: "Insights", exact: true }).click();
  await page.getByText("Projected", { exact: true }).waitFor();
  await checkSupplies();
});

test("mixed reputation goals distinguish synced, pre-auction and projected standings after refresh", async t => {
  const [page] = await twoTabs(t);
  const reached = { target: "friendly", targetPoints: 3000, standing: "friendly", earned: 3000, reached: true };
  const candidate = { ...guide, summary: { ...guide.summary, reachedLevel: 47, reputations: [
    { ...reached, factionId: 47, name: "Ironforge", startingPoints: 3100, earned: 3100, sources: [] },
    { ...reached, factionId: 72, name: "Stormwind", startingPoints: 2950,
      sources: [{ key: "delivery/7796", name: "Additional Runecloth", points: 50 }] },
    { ...reached, factionId: 2586, name: "Azeroth Commerce Authority", startingPoints: 2925,
      sources: [{ key: "delivery/94221", name: "Craftsman's Writ: Golden Rod", points: 75 }] },
  ] }, steps: [
    { ...guide.steps[0], id: "cloth", kind: "reputation", questId: 7796, deliveryCount: 1, title: "Turn in Additional Runecloth" },
    { ...guide.steps[0], id: "auction", kind: "collect", title: "Buy Golden Rod at the auction house",
      shoppingItem: { id: 11128, bagTarget: 1, quantity: 1 } },
    { ...guide.steps[0], id: "writ", kind: "reputation", questId: 94221, deliveryCount: 1, title: "Turn in Craftsman's Writ: Golden Rod" },
  ] };
  await previewReplacement(page, candidate, candidate.steps);
  await page.getByText(/2\/3 reputation goals reached · 1 projected/).waitFor();
  await page.getByText("Reputation goal details").click();
  const timing = page.getByRole("list", { name: "Reputation goal timing" });
  await timing.getByText("Ironforge · Met at start").waitFor();
  await timing.getByText("Stormwind · Before auctions").waitFor();
  await timing.getByText("Azeroth Commerce Authority · Projected").waitFor();
  await page.getByRole("button", { name: "Apply & save" }).click();
  await page.getByRole("heading", { name: guide.name, exact: true }).waitFor();
  await page.reload();
  await page.getByRole("tab", { name: "Insights", exact: true }).click();
  await page.getByText("Met at start", { exact: true }).waitFor();
  await page.getByText("Before auctions", { exact: true }).waitFor();
  await page.getByText("Projected", { exact: true }).waitFor();
});

test("the search preview identifies each unmet route setting before saving", async t => {
  const [page] = await twoTabs(t);
  await previewReplacement(page, { ...guide, preferences: { ...guide.preferences, mandatoryDungeons: [718] },
    summary: { ...guide.summary, reputations: [
      { factionId: 68, name: "Undercity", target: "exalted", targetPoints: 42000, earned: 41650, standing: "revered", reached: false },
      { factionId: 21, name: "Booty Bay", target: "honored", targetPoints: 9000, earned: 9000, standing: "honored", reached: true },
    ] } });
  await page.getByText("3 unfinished goals", { exact: true }).click({ timeout: 4_000 });
  const list = page.getByRole("list", { name: "Unfinished route goals" });
  await list.getByText(/Level 46 of 47/).waitFor();
  await list.getByText(/Wailing Caverns/).waitFor();
  await list.getByText(/Undercity.*350 rep short of Exalted/).waitFor();
  assert.equal(await list.getByText(/Booty Bay/).count(), 0);
  await page.getByRole("button", { name: "Stop searching", exact: true }).click();
  await list.waitFor();
});

test("regeneration measures variation search time separately from the initial route and pauses", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.addInitScript(guide => {
    localStorage.setItem("questrelay.v1.guides", JSON.stringify([guide]));
    const now = Date.now.bind(Date);
    window.clockOffset = 0;
    Date.now = () => now() + window.clockOffset;
    window.Worker = class {
      postMessage(message) {
        if (!message.initial) return;
        this.onmessage({ data: { type: "ready" } });
        window.finishFirstRoute = () => this.onmessage({ data: { type: "initial", guide, score: {} } });
      }
      terminate() {}
    };
  }, guide);
  await page.goto(server.resolvedUrls.local[0] + "#/regenerate/shared");
  await page.getByRole("button", { name: "Generate", exact: true }).click();
  await page.getByRole("button", { name: "Regenerate guide", exact: true }).click();
  await page.waitForFunction(() => Boolean(window.finishFirstRoute));
  await page.evaluate(() => { window.clockOffset += 35_000; });
  await page.getByText(/Building the first route · 3[5-9]s/).waitFor({ timeout: 4_000 });
  assert.equal(await page.getByText(/^Search time /).count(), 0);
  await page.evaluate(() => window.finishFirstRoute());
  await page.getByText(/^Search time [0-5]s of 120s/).waitFor();
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await page.evaluate(() => { window.clockOffset += 40_000; });
  await page.getByRole("button", { name: "Resume", exact: true }).click();
  await page.getByText(/last improvement [0-8]s ago/).waitFor({ timeout: 4_000 });
  await page.getByRole("button", { name: "Stop searching", exact: true }).click();
  await page.getByRole("button", { name: "Apply & save", exact: true }).waitFor();
});

test("a failed search only asks to discard a running search or a generated guide", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  // Keep the first worker pending until we're ready to exercise the fallback.
  // The real local planner then fails either before or after returning a guide.
  await page.addInitScript(() => {
    window.Worker = class {
      postMessage(msg) {
        if (msg.initial) {
          this.onmessage({ data: { type: "ready" } });
          window.failWorker = () => this.onerror({ message: "worker unavailable" });
        }
      }
      terminate() {}
    };
  });
  for (const asset of ["quests", "dungeons"]) {
    await page.route("**/data/forever/" + asset + ".json", route => route.fulfill({ json: [] }));
  }
  const prompts = [];
  let allow = false;
  page.on("dialog", async dialog => {
    prompts.push(dialog.message());
    if (allow) await dialog.accept();
    else await dialog.dismiss();
  });
  const generate = async (resultsBeforeFailure = 0) => {
    await page.goto(server.resolvedUrls.local[0] + "#/new");
    await page.getByRole("button", { name: "Generate", exact: true }).click();
    await page.getByRole("button", { name: "Generate guide", exact: true }).click();
    await page.waitForFunction(() => typeof window.failWorker === "function");
    await page.evaluate(count => {
      const native = Crypto.prototype.randomUUID.bind(crypto);
      crypto.randomUUID = () => {
        if (count-- > 0) return native();
        throw new Error("injected guide ID error");
      };
    }, resultsBeforeFailure);
  };
  const fail = async () => {
    await page.evaluate(() => { window.failWorker(); delete window.failWorker; });
    await page.getByText(/injected guide ID error/).waitFor();
  };
  const unloadAllowed = () => page.evaluate(() => window.dispatchEvent(new Event("beforeunload", { cancelable: true })));
  const cancel = page.getByRole("button", { name: "Cancel", exact: true });
  const guides = page.getByRole("navigation").getByRole("button", { name: "My guides" });

  await generate();
  await cancel.click();
  assert.equal(prompts.length, 1);
  assert.equal(await unloadAllowed(), false);
  await fail();
  const canLeaveAfterFailure = await unloadAllowed();
  await cancel.click();
  assert.equal(prompts.length, 1);
  assert.equal(canLeaveAfterFailure, true);
  await page.getByText("What should the route include?", { exact: true }).waitFor();

  await generate();
  await fail();
  await guides.click();
  assert.equal(prompts.length, 1);
  await page.waitForURL("**/#/guides");

  await generate(1);
  await fail();
  await page.getByRole("button", { name: "Save guide", exact: true }).waitFor();
  assert.equal(await unloadAllowed(), false);
  await page.getByRole("button", { name: "Back to setup", exact: true }).click();
  assert.equal(prompts.length, 2);
  await page.getByRole("button", { name: "Save guide", exact: true }).waitFor();
  allow = true;
  await guides.click();
  await page.waitForURL("**/#/guides");
  assert.equal(prompts.length, 3);
});

async function importGameProfile(page, character) {
  await page.bringToFront();
  const url = server.resolvedUrls.local[0] + "#/addon";
  if (page.url() !== url) await page.goto(url);
  await page.getByRole("tab", { name: "Character profile" }).click();
  const field = page.getByLabel(/copy the profile string/i);
  const exportText = addonProfileExport(character);
  await field.click();
  await field.fill(exportText);
  assert.equal(await field.inputValue(), exportText);
  await page.getByRole("button", { name: "Import profile" }).click();
  await page.waitForFunction(() => document.querySelector("#addon-profile-paste")?.value === "");
  await page.evaluate(() => navigator.locks.request("questrelay.v1.library", () => {}));
}

test("sync follows a recreated character's guide without transferring Hammerfall history to an ambiguous legacy export", async t => {
  const p = { ...guide.character, realm: "Forever", source: "addon", playerGuid: "Player-1-A1",
    questsDone: [677], updatedAt: "2026-11-01T00:00:00Z" };
  const replacement = { ...p, playerGuid: "Player-1-B2", questsDone: [], updatedAt: "2026-11-03T00:00:00Z" };
  const [page] = await twoTabs(t, { guides: [{ ...guide, character: p },
    { ...guide, id: "new", name: "New journey", character: replacement }] });
  await importGameProfile(page, p);
  const active = id => page.waitForFunction(id => JSON.parse(localStorage.getItem("questrelay.v1.active")) === id, id, { timeout: 4000 });
  await active("shared");
  await importGameProfile(page, replacement);
  await active("new");
  await importGameProfile(page, { ...p, updatedAt: "2026-11-04T00:00:00Z" });
  await active("shared");
  const before = await page.evaluate(() => localStorage.getItem("questrelay.v1.progress"));
  await importGameProfile(page, { ...replacement, playerGuid: undefined, updatedAt: "2026-11-05T00:00:00Z" });
  const snapshot = await page.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.profile")));
  assert.deepEqual(snapshot.questsDone, []);
  assert.equal(snapshot.playerGuid, undefined);
  assert.equal(await page.evaluate(() => localStorage.getItem("questrelay.v1.progress")), before);
  await page.goto(server.resolvedUrls.local[0] + "#/regenerate/shared");
  await page.getByText("Adjust your route", { exact: true }).waitFor();
});

for (const supersededBy of ["a later read", "a WoW folder change"]) {
  test(`a desktop profile read waiting for storage is discarded after ${supersededBy}`, async t => {
    const page = await browser.newPage();
    t.after(() => page.close());
    await page.addInitScript(guide => {
      localStorage.setItem("questrelay.v1.settings", JSON.stringify({ onboardingDone: true }));
      localStorage.setItem("questrelay.v1.profile", JSON.stringify({ ...guide.character, name: "Current character" }));
      window.readCount = 0;
      window.__TAURI_INTERNALS__ = { invoke: async command => {
        if (command !== "read_profile") return null;
        return ++window.readCount === 1 ? JSON.stringify({ ...guide.character, name: "Old install" }) : null;
      } };
    }, guide);
    await page.goto(server.resolvedUrls.local[0] + "#/addon");
    await page.getByRole("tab", { name: "Character profile" }).click();
    const key = "questrelay.v1.library";
    await page.evaluate(key => new Promise(ready => {
      void navigator.locks.request(key, () => new Promise(release => { window.releaseProfileLock = release; ready(); }));
    }), key);
    const sync = page.getByRole("button", { name: "Sync now" });
    await sync.click();
    await page.waitForFunction(async key => window.readCount === 1 && (await navigator.locks.query()).pending.some(lock => lock.name === key), key);
    if (supersededBy === "a later read") {
      await sync.click();
      await page.getByText(/No addon profile found yet/).waitFor();
    } else {
      await page.goto(server.resolvedUrls.local[0] + "#/settings");
      await page.getByLabel("World of Warcraft folder").fill("F:\\Another WoW");
    }
    await page.evaluate(async key => { window.releaseProfileLock(); await navigator.locks.request(key, () => {}); }, key);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.profile")).name), "Current character");
  });
}

test("old game exports cannot replace newer XP, bags or quest logs when imported in a stale tab", async t => {
  const steps = [{ ...guide.steps[0], questId: 643 }, guide.steps[1]];
  const [first, stale] = await twoTabs(t, { guides: [{ ...guide, steps }] });
  await stale.evaluate(() => window.delayStorageEvents = true);
  const latest = { ...guide.character, realm: "Forever", level: 49, xp: 1000, bagItems: { 4458: 1 },
    questLog: [{ questId: 643, title: "Sigil of Arathor" }], updatedAt: "2026-12-01T12:00:00Z" };
  const read = page => page.evaluate(() => ({
    profile: JSON.parse(localStorage.getItem("questrelay.v1.profile")),
    progress: JSON.parse(localStorage.getItem("questrelay.v1.progress")).shared,
  }));
  await importGameProfile(first, latest);
  assert.deepEqual((await read(first)).progress.completed, ["0"]);
  await first.goto(server.resolvedUrls.local[0] + "#/guide/shared");
  await first.getByRole("tab", { name: /^Steps/ }).click();
  await first.getByRole("button", { name: "Mark Visit Kargath not done" }).click();
  await first.getByRole("button", { name: "Mark Visit Kargath done" }).waitFor();
  const saved = await read(first);
  assert.equal(saved.progress.xp, 1000);
  assert.deepEqual(saved.progress.completed, []);
  for (const difference of [
    { level: 48, xp: 60000, updatedAt: "2026-11-30T10:00:00Z" },
    { level: 49, xp: 100, updatedAt: "2026-12-01T11:00:00Z" },
    { level: 49, xp: 3000, updatedAt: "2026-12-01T11:00:00Z" },
    { level: 49, xp: 100, updatedAt: undefined },
    { level: 49, xp: 1000, updatedAt: undefined },
  ]) {
    await importGameProfile(stale, { ...latest, ...difference, bagItems: {}, questLog: [] });
    assert.deepEqual(await read(stale), saved);
  }
  await importGameProfile(first, latest);
  assert.deepEqual(await read(first), saved);
  await importGameProfile(first, { ...latest, level: 50, xp: 20, bagItems: {}, questLog: [], updatedAt: "2026-12-01T14:00:00Z" });
  const advanced = await read(first);
  assert.deepEqual([advanced.progress.level, advanced.progress.xp], [50, 20]);
  assert.deepEqual(advanced.profile.bagItems, {});
  assert.deepEqual(advanced.profile.questLog, []);
});

test("switching back to an unguided alt with an older export keeps its latest level and XP", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  const first = { ...guide.character, realm: "Home", level: 49, xp: 1000, updatedAt: "2026-12-01T12:00:00Z" };
  await importGameProfile(page, first);
  await importGameProfile(page, { ...first, name: "Other" });
  await importGameProfile(page, { ...first, level: 44, xp: 100, updatedAt: "2026-11-01T12:00:00Z" });
  const restored = await page.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.profile")));
  assert.deepEqual([restored.name, restored.level, restored.xp], ["Warrior", 49, 1000]);
});

test("older timestamps on another realm still switch the active character and guide", async t => {
  const home = { ...guide, character: { ...guide.character, realm: "Home" } };
  const away = { ...guide, id: "away", character: { ...guide.character, realm: "Away" } };
  const [page] = await twoTabs(t, { guides: [home, away] });
  await importGameProfile(page, { ...home.character, level: 49, xp: 1000, updatedAt: "2026-12-01T12:00:00Z" });
  await importGameProfile(page, { ...away.character, level: 48, xp: 800, updatedAt: "2026-11-01T12:00:00Z" });
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("questrelay.v1.active")) === "away");
  const progress = await page.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.progress")));
  assert.deepEqual([progress.shared.level, progress.shared.xp], [49, 1000]);
  assert.deepEqual([progress.away.level, progress.away.xp], [48, 800]);
});

test("an older import can establish a permanent turn-in without replaying its old progress or quest log", async t => {
  const steps = [{ ...guide.steps[0], questId: 672 }, guide.steps[1]];
  const [page, oldTab] = await twoTabs(t, { guides: [{ ...guide, steps }] });
  await oldTab.evaluate(() => window.delayStorageEvents = true);
  const latest = { ...guide.character, realm: "Forever", level: 49, xp: 1000, questsDone: [655], bagItems: { 4458: 2 },
    questLog: [{ questId: 672, title: "Raising Spirits" }], updatedAt: "2026-12-01T12:00:00Z" };
  await importGameProfile(page, latest);
  await page.goto(server.resolvedUrls.local[0] + "#/guide/shared");
  await page.getByRole("tab", { name: /^Steps/ }).click();
  await page.getByRole("button", { name: "Mark Visit Kargath not done" }).click();
  await page.getByRole("button", { name: "Mark Visit Kargath done" }).waitFor();
  const state = p => p.evaluate(() => ({
    profile: JSON.parse(localStorage.getItem("questrelay.v1.profile")), progress: JSON.parse(localStorage.getItem("questrelay.v1.progress")),
  }));
  const before = await state(page);
  const older = { ...latest, level: 48, xp: 60000, questsDone: [822], bagItems: {},
    questLog: [{ questId: 678, title: "Call to Arms" }], updatedAt: "2026-11-01T12:00:00Z" };
  await importGameProfile(oldTab, older);
  const enriched = { ...before, profile: { ...before.profile, questsDone: [655, 677] } };
  assert.deepEqual(await state(oldTab), enriched);
  await oldTab.getByText(/Kept the newer profile/).waitFor();
  await importGameProfile(page, latest);
  assert.deepEqual(await state(page), enriched);
  await importGameProfile(page, { ...latest, questLog: [{ questId: 676, title: "The Hammer May Fall" }], updatedAt: "2026-12-02T12:00:00Z" });
  const contradicted = await state(page);
  assert.deepEqual(contradicted.profile.questsDone, [655]);
  await importGameProfile(oldTab, older);
  assert.deepEqual(await state(oldTab), contradicted);
});

test("a legacy Call to Arms completion keeps Tallow's offer closed after a newer partial import and reload", async t => {
  const [page, oldTab] = await twoTabs(t);
  const recent = { ...guide.character, realm: "Forever", level: 49, questsDone: [655],
    questLog: [], updatedAt: "2026-12-01T12:00:00Z" };
  await importGameProfile(page, recent);
  await importGameProfile(oldTab, { ...recent, level: 48, questsDone: ["Call to Arms"],
    updatedAt: "2026-11-01T12:00:00Z" });
  await page.reload();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.profile")));
  assert.deepEqual(saved.questsDone, [655, 677]);
  assert.equal(saved.updatedAt, recent.updatedAt);
});

test("abandoning the first hunt after a conflicting original addon export leaves Tallow available", async t => {
  const [page] = await twoTabs(t);
  const original = JSON.parse(await readFile(new URL("../tests/fixtures/legacy-guessed-quest-profile.json", import.meta.url), "utf8"));
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.profile")));
  await importGameProfile(page, original);
  await page.reload();
  assert.equal((await stored()).questLog[0].reportedQuestId, 679);
  const recent = { ...original, zone: 267, bagItems: {}, questsDone: [655], questLog: [], updatedAt: "2026-12-01T12:00:00Z" };
  await importGameProfile(page, recent);
  assert.deepEqual((await stored()).questsDone, [655]);
});

test("the guide wizard uses the retained imported snapshot and still permits manual level edits", async t => {
  const [page] = await twoTabs(t);
  const latest = { ...guide.character, realm: "Forever", level: 49, xp: 1000,
    questLog: [{ questId: 643, title: "Sigil of Arathor" }], updatedAt: "2026-12-01T12:00:00Z" };
  await importGameProfile(page, latest);
  await page.goto(server.resolvedUrls.local[0] + "#/new");
  await page.getByText(/Horde · level 49 to/).waitFor();
  await page.getByRole("button", { name: "Decrease", exact: true }).first().click();
  await page.getByText(/Horde · level 48 to/).waitFor();
  await page.getByRole("button", { name: "Paste profile" }).click();
  const older = { ...latest, level: 47, xp: 55000, questLog: [], updatedAt: undefined };
  await page.getByLabel(/copy the profile string/i).fill(addonProfileExport(older));
  await page.getByRole("button", { name: "Import profile" }).click();
  await page.getByText(/Horde · level 49 to/).waitFor();
  await page.getByText(/1 in log/).waitFor();
});

test("saving a regenerated route follows a newer profile from the other tab using the replacement quest IDs", async t => {
  const [wizard, other] = await twoTabs(t);
  await other.getByRole("button", { name: "Mark Return to Booty Bay done" }).click();
  await other.getByText("1 done", { exact: true }).waitFor();
  await previewReplacement(wizard);
  const latest = { ...guide.character, realm: "Forever", level: 47, xp: 177, questsDone: [617], updatedAt: "2026-12-01T10:00:00Z" };
  await importGameProfile(other, latest);
  await wizard.getByRole("button", { name: "Apply & save" }).click();
  await wizard.waitForURL("**/#/guide/shared");
  const progress = await wizard.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.progress")).shared);
  assert.deepEqual(progress.completed, ["0"]);
  assert.equal(progress.currentStepId, "1");
  assert.equal(progress.level, 47);
  assert.equal(progress.xp, 177);
});

test("regenerating leaves the other tab's guide and progress intact when a profile's realm is ambiguous", async t => {
  const namesake = { ...guide, id: "namesake", name: "Another realm",
    character: { ...guide.character, realm: "Other realm" } };
  const [wizard, other] = await twoTabs(t, { guides: [guide, namesake] });
  await previewReplacement(wizard);
  await other.goto(server.resolvedUrls.local[0] + "#/guide/namesake");
  await other.getByRole("button", { name: "Follow this guide" }).click();
  await other.getByRole("tab", { name: /^Steps/ }).click();
  await other.getByRole("button", { name: "Mark Return to Booty Bay done" }).click();
  await other.getByText("1 done", { exact: true }).waitFor();
  const otherProgress = await other.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.progress")).namesake);
  await importGameProfile(other, { ...guide.character, level: 47, questsDone: [617], updatedAt: "2026-12-01T10:00:00Z" });
  await wizard.getByRole("button", { name: "Apply & save" }).click();
  await wizard.waitForURL("**/#/guide/shared");
  const progress = await wizard.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.progress")));
  assert.deepEqual(progress.shared.completed, []);
  assert.equal(progress.shared.level, 46);
  assert.deepEqual(progress.namesake, otherProgress);
  assert.equal(await other.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.active"))), namesake.id);
  await other.goto(server.resolvedUrls.local[0] + "#/guide/namesake");
  await other.getByRole("tab", { name: /^Steps/ }).click();
  await other.getByText("1 done", { exact: true }).waitFor();
  await other.getByRole("heading", { name: namesake.name, exact: true }).waitFor();
});

test("a wizard predating another tab's backup restore cannot overwrite the restored player's route", async t => {
  const [wizard, other] = await twoTabs(t);
  await previewReplacement(wizard);
  const restored = { ...guide, name: "Restored alt", character: { ...guide.character, name: "Alt" } };
  const backup = { format: "questrelay.backup", version: 1, exportedAt: guide.createdAt,
    guides: [restored], active: guide.id, progress: { shared: { guideId: guide.id, completed: ["1"],
      currentStepId: "0", level: 46, xp: 0, updatedAt: guide.createdAt, source: "manual" } },
    settings: { wowDir: "", addonInstalled: false, addonVersion: null, onboardingDone: false, theme: "slate", compactSidebar: false },
    profile: restored.character };
  await other.goto(server.resolvedUrls.local[0] + "#/settings");
  await other.getByRole("tab", { name: "Data & backups" }).click();
  await selectJsonFile(other, other.getByRole("button", { name: "Restore backup" }), "backup.json", JSON.stringify(backup));
  await other.getByText("Backup restored.", { exact: true }).waitFor();
  await wizard.waitForFunction(() => document.documentElement.dataset.theme === "slate");
  await wizard.getByRole("button", { name: "Apply & save" }).click();
  await wizard.getByRole("button", { name: "Export unsaved route" }).waitFor({ timeout: 3000 });
  const stored = await other.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.guides"))[0]);
  assert.equal(stored.character.name, "Alt");
  assert.equal(stored.routeRevision, undefined);
  assert.deepEqual(await other.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.progress")).shared.completed), ["1"]);
});
