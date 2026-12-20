// Exercise the desktop UI with synthetic responses from the native SavedVariables reader.
import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { after, before, test } from "node:test";
import { firefox } from "playwright";
import { preview } from "vite";
import { addonProfileExport } from "../tests/addonProfileExport.mjs";

let server, browser;
before(async () => {
  server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  browser = await firefox.launch();
});
after(async () => { await browser?.close(); await server?.close(); });

test("route workers agree with the preview on mounts and the character's opening travel spell", async () => {
  const filename = (await readdir(new URL("../dist/assets/", import.meta.url))).find(name => name.startsWith("planner.worker-") && name.endsWith(".js"));
  assert.ok(filename);
  const page = await browser.newPage();
  try {
    await page.goto(server.resolvedUrls.local[0]);
    const generate = (spells, expectedBonus, departure = {}) => page.evaluate(({ filename, spells, expectedBonus, departure }) => new Promise((resolve, reject) => {
      const worker = new Worker(new URL("assets/" + filename, document.baseURI), { type: "module" });
      worker.onerror = event => { worker.terminate(); reject(new Error(event.message)); };
      worker.onmessage = ({ data }) => {
        if (data.type !== "error" && data.type !== "initial") return;
        worker.terminate();
        resolve(data.type === "error" ? data.message : {
          minutes: data.guide.summary.estimatedMinutes, first: data.guide.steps[0].title,
          spells: data.guide.steps.map(step => step.travelSpell).filter(Boolean),
        });
      };
      worker.postMessage({ type: "start", initial: true, terrainAvailable: true, groundMountBonus: expectedBonus, departureSpellId: departure.expectedId,
        dataRoot: new URL("data/forever", document.baseURI).href, request: {
          character: { source: "addon", race: 6, class: 1, level: 49, xp: 0, zone: 17, x: 44.46, y: 59.1,
            questsDone: [], questLog: [], professions: [], usableMountBuild: 71139, usableMountSpells: spells, ...departure.profile },
          preferences: { targetLevel: 50, professions: [], preferredZones: [], excludedZones: [], dungeons: [],
            mandatoryDungeons: [], reputationGoals: [], includeClassQuests: true },
        } });
    }), { filename, spells, expectedBonus, departure });
    assert.match(String(await generate([], 60)), /mount/i);
    assert.match(String(await generate([18990], 0)), /mount/i);
    assert.equal(typeof (await generate([18990], 60)).minutes, "number");
    assert.equal(typeof (await generate([], 0)).minutes, "number");
    const profile = { class: 7, zone: 33, x: 25.72, y: 15.81,
      questLog: [{ questId: 194, title: "Raptor Mastery", readyForTurnIn: true }],
      classTravel: { build: 71139, spellId: 2645, level: 49, active: true, canActivate: false, mana: 0, manaCost: 100, castMs: 3000 } };
    assert.match(String(await generate([], 0, { profile, expectedId: 0 })), /class travel/i);
    const trip = await generate([], 0, { profile, expectedId: 2645 });
    assert.equal(trip.first, "Fly to Booty Bay");
    assert.deepEqual(trip.spells, [2645]);
  } finally { await page.close(); }
});

const disk = { name: "Diskwarrior", level: 49, race: 6, class: 1 };
const pasted = { name: "Pastedmage", level: 35, race: 1, class: 8 };

for (const change of ["race", "class", "name", "case only"]) test(`the planner receives the correct quest history after editing the synced character (${change})`, async () => {
  const original = { name: "Warrior", realm: "Forever", playerGuid: "Player-1-AA", source: "addon", race: 6, class: 1, level: 49, xp: 350,
    questsDone: [677], questLog: [{ questId: 678, title: "Call to Arms" }], bagItems: { 4458: 1 }, professions: [{ id: 186, skill: 200 }],
    reputations: [{ id: 21, name: "Booty Bay", standing: 6, min: 9000, max: 21000, value: 9100 }],
    moneyCopper: 50000, diplomatRank: 3, zone: 33, x: 27, y: 77, hearth: "Booty Bay", zoneName: "Stranglethorn Vale" };
  const page = await browser.newPage();
  try {
    await page.addInitScript(profile => {
      localStorage.setItem("questrelay.v1.profile", JSON.stringify(profile));
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function(message, ...args) {
        if (message.request?.character) window.plannerCharacter = message.request.character;
        return post.call(this, message, ...args);
      };
    }, original);
    await page.goto(server.resolvedUrls.local[0] + "#/new");
    if (change === "name" || change === "case only") await page.getByLabel("Character name", { exact: true }).fill(change === "name" ? "Second" : "WARRIOR");
    else {
      await page.locator("#character-" + change).click();
      await page.getByRole("option", { name: change === "race" ? "Human" : "Druid", exact: true }).click();
    }
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.getByRole("tab", { name: /^Training/ }).click();
    const mining = page.getByRole("tabpanel", { name: /^Training/ }).getByRole("button", { name: "Mining", exact: true });
    await mining.waitFor();
    const skill = await mining.innerText();
    if (change === "case only") {
      assert.match(skill, /\b200\b/);
      assert.doesNotMatch(skill, /200\s*\/\s*0\b/);
    } else assert.doesNotMatch(skill, /\b200\b/);
    await page.getByRole("tab", { name: /Reputation/ }).click();
    if (change !== "case only") await page.getByText(/so the addon writes your reputation/).waitFor({ timeout: 4000 });
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.getByRole("button", { name: "Generate guide", exact: true }).click();
    await page.waitForFunction(() => !!window.plannerCharacter);
    const next = await page.evaluate(() => window.plannerCharacter);
    if (change === "case only") {
      assert.equal(next.name, "WARRIOR");
      assert.equal(next.playerGuid, original.playerGuid);
      assert.deepEqual(next.questsDone, [677]);
      assert.deepEqual(next.bagItems, original.bagItems);
      return;
    }
    assert.deepEqual(next.questsDone, []);
    assert.deepEqual(next.questLog, []);
    assert.deepEqual(next.professions, []);
    for (const field of ["playerGuid", "bagItems", "hearth", "x", "y", "moneyCopper", "diplomatRank"]) assert.equal(next[field], undefined, field);
    assert.equal(next.source, "manual");
    assert.equal(next.level, 49);
    assert.equal(next.zone, change === "race" ? 12 : 215);
    assert.equal(next.race, change === "race" ? 1 : 6);
    assert.equal(next.class, change === "class" ? 11 : 1);
    assert.equal(next.name, change === "name" ? "Second" : "Warrior");
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.profile")).questsDone), [677]);
  } finally { await page.close(); }
});
async function openWizard() {
  const page = await browser.newPage();
  await page.addInitScript(profile => {
    localStorage.setItem("questrelay.v1.settings", JSON.stringify({ onboardingDone: true }));
    window.diskResult = JSON.stringify(profile);
    window.__TAURI_INTERNALS__ = {
      invoke: async command => {
        if (command !== "read_profile") return null;
        if (window.diskError) throw new Error(window.diskError);
        return window.diskResult;
      },
    };
  }, disk);
  await page.goto(server.resolvedUrls.local[0] + "#/new");
  const sync = page.getByRole("button", { name: "From addon", exact: true });
  const name = page.getByLabel("Character name", { exact: true });
  await sync.click();
  await page.waitForFunction(expected => document.querySelector("#character-name")?.value === expected, disk.name);
  return { page, sync, name };
}

async function viewCharacter(page, name) {
  await page.getByRole("navigation").getByRole("button", { name: "My guides" }).click();
  await page.getByRole("region", { name: "Characters" }).getByRole("link", { name: new RegExp(name) }).click();
}

test("a pasted surname survives a later first-name-only sync and fits the character page on phones", async t => {
  const { page, sync, name } = await openWizard();
  t.after(() => page.close());
  const full = { ...disk, name: "Windtraveler Stonewalker", playerGuid: "Player-1-CC", realm: "",
    updatedAt: "2026-12-01T10:00:00Z" };
  await page.getByRole("button", { name: "Paste profile" }).click();
  const paste = page.getByLabel(/copy the profile string/i);
  await paste.fill(addonProfileExport(full));
  await page.getByRole("button", { name: "Import profile" }).click();
  await paste.waitFor({ state: "hidden" });
  assert.equal(await name.inputValue(), full.name);
  await page.evaluate(report => { window.diskResult = JSON.stringify(report); },
    { ...full, name: "Windtraveler", level: 50, updatedAt: "2026-12-02T10:00:00Z" });
  await sync.click();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("questrelay.v1.profile")).level === 50);
  await page.reload();
  assert.equal(await name.inputValue(), full.name);
  await viewCharacter(page, full.name);
  await page.setViewportSize({ width: 320, height: 760 });
  await page.getByRole("button", { name: "Create guide for " + full.name }).waitFor();
  assert.equal(await page.locator("main h1").textContent(), full.name);
  assert.ok(await page.evaluate(async () => {
    await document.fonts.ready;
    return document.documentElement.scrollWidth <= innerWidth;
  }), "The full name and create button must fit without horizontal scrolling");
});

test("equipment follows the selected character, including empty slots, duplicate rings and legacy profiles", async t => {
  const { page, sync } = await openWizard();
  t.after(() => page.close());
  const boots = "Revelosh's Boots of the Beast";
  const ring = { id: 12001, name: "Test ring", quality: 2 };
  const snapshot = { ...disk, equippedGear: [9387, ring.id, ring.id], attributes: { strength: 218, health: 5343 },
    equipment: [{ id: 9387, slot: 8, name: boots, quality: 3, icon: 132589, sellCopper: 8087,
      lines: [{ text: "Feet", right: "Plate" }, { text: "+6 Strength" }, { text: "Durability 65 / 65" }] },
      { ...ring, slot: 11 }, { ...ring, slot: 12 }] };
  await page.evaluate(profile => { window.diskResult = JSON.stringify(profile); }, snapshot);
  await sync.click();
  const panel = page.getByRole("region", { name: "Equipment" });
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("questrelay.v1.profile"))?.equipment?.length === 3);
  assert.equal(await panel.count(), 0);
  await viewCharacter(page, disk.name);
  const feet = panel.getByRole("button", { name: /Feet.*Revelosh/ });
  await feet.waitFor({ timeout: 5000 });
  assert.equal(await feet.locator(".quest-reward-item-icon").count(), 1);
  assert.equal(await panel.getByRole("button", { name: /Test ring/ }).count(), 2);
  assert.match(await panel.innerText(), /218/);
  assert.match(await panel.innerText(), /Empty/i);
  const tip = page.getByRole("tooltip");
  await feet.hover();
  await tip.waitFor({ timeout: 2500 });
  assert.match(await tip.innerText(), /Plate/);
  assert.match(await tip.innerText(), /\+6 Strength/);
  assert.match(await tip.innerText(), /65 \/ 65/);
  await page.keyboard.press("Escape");
  assert.equal(await tip.count(), 0);
  await page.mouse.move(0, 0);
  await feet.focus();
  await tip.waitFor({ timeout: 2500 });
  await page.setViewportSize({ width: 360, height: 750 });
  await feet.click();
  const bounds = await tip.boundingBox();
  assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 360 && bounds.y >= 0 && bounds.y + bounds.height <= 750);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.getByRole("navigation").getByRole("button", { name: "New guide" }).click();
  await page.getByRole("button", { name: "Custom character", exact: true }).click();
  assert.equal(await tip.count(), 0);
  assert.equal(await feet.count(), 0);
  await page.getByRole("button", { name: "Paste profile" }).click();
  await page.getByLabel(/copy the profile string/i).fill(addonProfileExport({ ...pasted, equippedGear: [777777] }));
  await page.getByRole("button", { name: "Import profile" }).click();
  await page.getByRole("button", { name: "Import profile" }).waitFor({ state: "hidden" });
  await viewCharacter(page, pasted.name);
  await panel.getByText("Item 777777", { exact: true }).waitFor({ timeout: 5000 });
  assert.doesNotMatch(await panel.innerText(), /Revelosh|Test ring/);
  assert.match(await panel.innerText(), /sync|addon/i);
});

test("only a complete 19-item legacy profile has unambiguous slot positions", async t => {
  const { page, sync } = await openWizard();
  t.after(() => page.close());
  const ids = Array.from({ length: 19 }, (_, i) => 900000 + i);
  ids[3] = 38;
  const update = async equippedGear => {
    await page.evaluate(profile => { window.diskResult = JSON.stringify(profile); }, { ...disk, equippedGear });
    await sync.click();
    await page.waitForFunction(count => JSON.parse(localStorage.getItem("questrelay.v1.profile"))?.equippedGear?.length === count, equippedGear.length);
    await viewCharacter(page, disk.name);
  };
  await update(ids);
  const panel = page.getByRole("region", { name: "Equipment" });
  await panel.getByRole("button", { name: /Shirt.*Recruit's Shirt/ }).waitFor({ timeout: 5000 });
  assert.equal(await panel.getByRole("button", { name: /Tabard.*900018/ }).count(), 1);
  assert.match(await panel.innerText(), /update the addon/i);
  await page.getByRole("navigation").getByRole("button", { name: "New guide" }).click();
  await update(ids.slice(1));
  await panel.locator(".equipment-legacy").waitFor({ timeout: 5000 });
  assert.equal(await panel.getByRole("button", { name: /Shirt.*Recruit/ }).count(), 0);
  assert.equal(await panel.getByRole("button", { name: /Recruit's Shirt/ }).count(), 1);
});

test("synced alts without guides keep their own profile after a restart", async () => {
  const { page } = await openWizard();
  try {
    await page.getByRole("button", { name: "Paste profile" }).click();
    const paste = page.getByLabel(/copy the profile string/i);
    await paste.fill(addonProfileExport(pasted));
    await page.getByRole("button", { name: "Import profile" }).click();
    await paste.waitFor({ state: "hidden" });
    await page.goto(server.resolvedUrls.local[0]);
    await page.reload();
    const roster = page.getByRole("region", { name: "Characters" });
    await roster.waitFor({ timeout: 5000 });
    assert.match(await roster.innerText(), /Pastedmage/);
    await roster.getByText("Diskwarrior", { exact: true }).click();
    await page.getByText(/quests completed/i).filter({ visible: true }).first().waitFor();
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.profile")).name), pasted.name);
    await page.getByRole("button", { name: "Create guide for Diskwarrior" }).click();
    const name = page.getByLabel("Character name", { exact: true });
    await name.waitFor();
    assert.equal(await name.inputValue(), disk.name);
  } finally { await page.close(); }
});

test("From addon restores the disk character after another profile was pasted", async () => {
  const { page, sync, name } = await openWizard();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  try {
    await page.getByRole("button", { name: "Paste profile" }).click();
    const paste = page.getByLabel(/copy the profile string/i);
    await paste.fill(addonProfileExport(pasted));
    // Another tab may own storage when the player presses Import.
    const lock = "questrelay.v1.library";
    await page.evaluate(lock => new Promise(ready => {
      void navigator.locks.request(lock, () => new Promise(release => { window.releaseImport = release; ready(); }));
    }), lock);
    await page.getByRole("button", { name: "Import profile" }).click();
    await page.waitForFunction(async lock => (await navigator.locks.query()).pending.some(request => request.name === lock), lock);
    assert.equal(await name.inputValue(), disk.name);
    const savedName = () => page.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.profile")).name);
    assert.equal(await savedName(), disk.name);
    await page.evaluate(() => window.releaseImport());
    await paste.waitFor({ state: "hidden" });
    assert.equal(await name.inputValue(), pasted.name);
    assert.equal(await savedName(), pasted.name);
    assert.deepEqual(await page.locator(".toast.error").allTextContents(), []);
    await sync.click();
    await sync.waitFor();
    assert.equal(await name.inputValue(), disk.name);
    assert.equal(await savedName(), disk.name);
    assert.deepEqual(await page.locator(".toast.error").allTextContents(), []);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test("a failed disk read remains an error when retried", async () => {
  const { page, sync, name } = await openWizard();
  try {
    await page.evaluate(() => { window.diskResult = "{bad profile"; });
    await sync.click();
    await page.getByText(/SyntaxError/).first().waitFor();
    await sync.click();
    await sync.waitFor();
    assert.equal(await page.getByText(/SyntaxError/).count(), 2);
    assert.equal(await name.inputValue(), disk.name);
    await page.evaluate(() => { window.diskError = "Cannot read the saved profile"; });
    await sync.click();
    await page.getByText(/Cannot read the saved profile/).first().waitFor({ timeout: 3000 });
  } finally { await page.close(); }
});

test("an incomplete profile paste leaves the current character intact and can be corrected", async () => {
  const { page, name } = await openWizard();
  try {
    await page.getByRole("button", { name: "Paste profile" }).click();
    const field = page.getByLabel(/copy the profile string/i);
    const full = addonProfileExport(pasted);
    await field.fill(full.slice(0, Math.floor(full.length / 2)));
    await page.getByRole("button", { name: "Import profile" }).click();
    await page.locator(".toast.error").filter({ hasText: "/qr profile" }).waitFor();
    assert.equal(await name.inputValue(), disk.name);
    await field.fill(full);
    await page.getByRole("button", { name: "Import profile" }).click();
    await field.waitFor({ state: "hidden" });
    assert.equal(await name.inputValue(), pasted.name);
  } finally { await page.close(); }
});

const savedCharacter = { ...disk, realm: "Forever", level: 47, source: "addon", xp: 0,
  zone: 3, zoneName: "Badlands", x: 40, y: 40, hearth: "Kargath", questsDone: [], questLog: [],
  professions: [{ id: 186, name: "Mining", rank: 200 }], updatedAt: "2026-01-02T12:00:00Z" };
const savedGuide = {
  id: "original", format: "questrelay", version: 1, edition: "forever", name: "Warrior route",
  createdAt: savedCharacter.updatedAt, character: savedCharacter, steps: [],
  preferences: { targetLevel: 55, professions: [], preferredZones: [], excludedZones: [], dungeons: [], reputationGoals: [] },
  summary: { startLevel: 47, targetLevel: 55, questCount: 0, estimatedMinutes: 0, zones: [], professions: [],
    levelCurve: [], xpBreakdown: { quests: 0 } },
};

for (const viaLibrary of [false, true]) {
  test(`desktop setup keeps the chosen goal when creating a guide ${viaLibrary ? "after reopening My guides" : "immediately"}`, async t => {
    const page = await browser.newPage();
    t.after(() => page.close());
    await page.addInitScript(character => {
      window.__TAURI_INTERNALS__ = { invoke: async () => null };
      if (!localStorage.getItem("questrelay.v1.profile")) localStorage.setItem("questrelay.v1.profile", JSON.stringify(character));
    }, { ...savedCharacter, level: 58 });
    await page.goto(server.resolvedUrls.local[0]);
    await page.getByRole("button", { name: "Character", exact: true }).click();
    const target = page.locator(".field").filter({ has: page.getByText("Target level", { exact: true }) });
    await target.getByRole("button", { name: "Decrease" }).click();
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.getByText(/level 58 to 59/).waitFor();
    const create = page.getByRole("button", { name: viaLibrary ? "Create your first guide" : "Create my first guide", exact: true });
    if (viaLibrary) {
      await page.getByRole("button", { name: "Finish setup" }).click();
      await page.waitForURL("**/#/guides");
      await page.reload();
    }
    await create.click();
    await page.getByRole("heading", { name: "Build your route" }).waitFor();
    assert.equal(await target.locator(".stepper-value").textContent(), "59");
    if (viaLibrary) return;
    await page.getByRole("button", { name: "Generate", exact: true }).click();
    await page.getByLabel(/Route search workers/).selectOption("1");
    await page.getByRole("button", { name: "Generate guide", exact: true }).click();
    await page.getByRole("button", { name: "Save guide", exact: true }).click({ timeout: 60000 });
    await page.getByText(/level 58–59 · created/).waitFor();
  });
}

test("desktop setup displays a save error and can finish after retrying", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.addInitScript(() => {
    window.__TAURI_INTERNALS__ = { invoke: async () => null };
    window.failSetupWrite = "profile";
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key === "questrelay.v1." + window.failSetupWrite) throw new DOMException("Storage full", "QuotaExceededError");
      return write.call(this, key, value);
    };
  });
  await page.goto(server.resolvedUrls.local[0]);
  await page.getByRole("button", { name: "Ready", exact: true }).click();
  const finish = page.getByRole("button", { name: "Finish setup" });
  await finish.click();
  await page.getByText(/Could not save the character profile/).waitFor({ timeout: 5000 });
  assert.equal(await page.evaluate(() => Boolean(JSON.parse(localStorage.getItem("questrelay.v1.settings"))?.onboardingDone)), false);
  await page.evaluate(() => { window.failSetupWrite = "settings"; });
  await finish.click();
  await page.getByText(/Could not save settings/).waitFor({ timeout: 5000 });
  assert.ok(await finish.isVisible());
  await page.evaluate(() => { window.failSetupWrite = null; });
  await finish.click();
  await page.waitForURL("**/#/guides");
});

test("desktop setup keeps a manually chosen game folder when automatic detection finishes later", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.addInitScript(() => {
    window.__TAURI_INTERNALS__ = { invoke: async command => {
      if (command === "detect_wow_folder") return new Promise(resolve => { window.finishDetection = resolve; });
      return null;
    } };
  });
  await page.goto(server.resolvedUrls.local[0]);
  await page.getByRole("button", { name: "Game folder", exact: true }).click();
  await page.waitForFunction(() => typeof window.finishDetection === "function");
  const folder = "D:\\Games\\World of Warcraft";
  await page.getByRole("textbox").fill(folder);
  await page.waitForFunction(dir => JSON.parse(localStorage.getItem("questrelay.v1.settings"))?.wowDir === dir, folder);
  await page.evaluate(() => window.finishDetection("C:\\World of Warcraft"));
  await page.getByRole("button", { name: "Ready", exact: true }).click();
  assert.equal(await page.locator(".ready-list").getByText(folder, { exact: true }).count(), 1);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.settings")).wowDir), folder);
});

test("My guides keeps each character's last known location when a name is reused", async () => {
  const first = { ...savedCharacter, playerGuid: "Player-1-A1" };
  const replacement = { ...first, playerGuid: "Player-1-B2", zone: 1638, zoneName: "Thunder Bluff", updatedAt: "2026-02-03T12:00:00Z" };
  const moved = { ...first, zoneName: "Tanaris", zone: 440, updatedAt: "2026-01-05T12:00:00Z" };
  const guides = [{ ...savedGuide, name: "First journey", character: first },
    { ...savedGuide, id: "replacement", name: "Second journey", character: replacement }];
  const page = await browser.newPage();
  try {
    await page.addInitScript(({ guides, moved }) => {
      if (localStorage.getItem("questrelay.v1.guides")) return;
      for (const [key, value] of Object.entries({ guides, profile: moved, settings: { onboardingDone: true } })) {
        localStorage.setItem("questrelay.v1." + key, JSON.stringify(value));
      }
    }, { guides, moved });
    await page.goto(server.resolvedUrls.local[0] + "#/guides");
    const card = name => page.getByRole("article").filter({ has: page.getByRole("link", { name }) });
    async function checkLocations() {
      await page.getByRole("region", { name: "Saved guides" }).waitFor();
      await card("First journey").getByText("Last known location: Tanaris", { exact: true }).waitFor({ timeout: 4000 });
      await card("Second journey").getByText("Last known location: Thunder Bluff", { exact: true }).waitFor({ timeout: 4000 });
    }
    await checkLocations();
    await page.reload();
    await checkLocations();
    for (const [name, zone] of [["First journey", "Tanaris"], ["Second journey", "Thunder Bluff"]]) {
      await card(name).getByRole("link", { name }).click();
      await page.getByRole("tabpanel", { name: "Journey" }).waitFor();
      await page.getByRole("tab", { name: "Character" }).click();
      await page.getByRole("tabpanel", { name: "Character" }).waitFor();
      assert.ok((await page.locator("main").innerText()).includes("Last known location: " + zone));
      await page.getByRole("main").getByRole("button", { name: "My guides" }).click();
    }
  } finally { await page.close(); }
});

async function openSavedWizard(route, profile, original = savedGuide) {
  const page = await browser.newPage();
  await page.addInitScript(({ guide, profile }) => {
    for (const [key, value] of Object.entries({ guides: [guide], active: guide.id, profile })) {
      localStorage.setItem("questrelay.v1." + key, JSON.stringify(value));
    }
  }, { guide: original, profile });
  await page.goto(server.resolvedUrls.local[0] + "#/" + route);
  if (route.startsWith("regenerate/")) await page.getByRole("button", { name: "Character", exact: true }).click();
  await page.getByLabel("Character name", { exact: true }).waitFor();
  return page;
}

test("regenerating a saved guide restores its search settings and saves changes with the new route", async () => {
  const original = { ...savedGuide, generationSettings: { workers: 1, budgetMs: 480000 } };
  const page = await openSavedWizard("regenerate/original", savedCharacter, original);
  try {
    const review = page.getByRole("button", { name: "Generate", exact: true });
    await review.click();
    const duration = page.getByRole("slider", { name: /Time to improve/ });
    assert.equal(await duration.inputValue(), "480");
    assert.equal(await page.getByLabel(/Route search workers/).inputValue(), "1");
    await duration.press("Home");
    await duration.press("ArrowRight");
    await page.getByRole("button", { name: "Regenerate guide", exact: true }).click();
    await page.getByRole("button", { name: "Apply & save" }).click({ timeout: 60000 });
    await page.getByRole("button", { name: "Regenerate", exact: true }).click();
    await review.click();
    assert.equal(await duration.inputValue(), "20");
    assert.equal(await page.getByLabel(/Route search workers/).inputValue(), "1");
  } finally { await page.close(); }
});

async function checkCharacterIcons(row, race, cls) {
  const icons = await row.locator("img").evaluateAll(images => Promise.all(images.map(async image => {
    await image.decode();
    const { width, height } = image.getBoundingClientRect();
    return { file: image.currentSrc.split("/").pop(), visible: image.checkVisibility() && width >= 20 && height >= 20, alt: image.alt };
  })));
  assert.deepEqual(icons, [race, cls].map(name => ({ file: name + ".webp", visible: true, alt: "" })));
}

test("New guide switches between saved characters and a clean custom draft without following a different guide", async t => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  t.after(() => page.close());
  const mage = { ...savedCharacter, ...pasted, realm: "East", zone: 12, zoneName: "Elwynn Forest", hearth: "Goldshire",
    questsDone: [62, 83], questLog: [{ questId: 76, title: "The Jasperlode Mine" }], professions: [], xp: 174 };
  const other = { ...mage, realm: "West", level: 28, questsDone: [], questLog: [], hearth: "Stormwind" };
  const alt = { ...savedGuide, id: "mage", name: "Mage route", character: { ...mage, level: 22, updatedAt: "2025-10-01T12:00:00Z" },
    preferences: { ...savedGuide.preferences, questBatchSize: 4, includeRareQuests: true } };
  const solo = { ...savedGuide, id: "solo", character: { ...savedCharacter, name: "Solo", source: "manual", level: 23 } };
  await page.addInitScript(values => {
    for (const [k, v] of Object.entries(values)) localStorage.setItem("questrelay.v1." + k, JSON.stringify(v));
  }, { guides: [savedGuide, alt, { ...alt, id: "second" }, solo], profile: savedCharacter, otherProfiles: [mage, other],
    active: savedGuide.id, progress: { solo: { guideId: "solo", completed: [], currentStepId: null, level: 31, xp: 222,
      source: "addon", updatedAt: "2026-01-05T15:00:00Z" } } });
  await page.goto(server.resolvedUrls.local[0]);
  await page.getByRole("navigation").getByRole("button", { name: "New guide" }).click();
  const picker = page.getByRole("combobox", { name: "Saved character", exact: true });
  const custom = page.getByRole("button", { name: "Custom character", exact: true });
  const name = page.getByLabel("Character name", { exact: true });
  const batch = page.getByRole("combobox", { name: "Outdoor quest batch size" });
  const levels = () => page.locator(".character-levels .stepper-value").allTextContents();
  await name.waitFor();
  const savedData = () => page.evaluate(() => ["profile", "otherProfiles", "active", "guides", "progress"]
    .map(key => localStorage.getItem("questrelay.v1." + key)));
  const before = await savedData();
  assert.ok(await picker.isVisible());
  await checkCharacterIcons(picker, "tauren", "warrior");
  assert.match(await picker.innerText(), /Diskwarrior/);
  const list = page.getByRole("listbox", { name: "Saved character" });
  const choose = async pattern => {
    await picker.click();
    await list.getByRole("option", { name: pattern }).click();
    await list.waitFor({ state: "hidden" });
  };
  await picker.click();
  await list.waitFor();
  assert.equal(await list.getByRole("option").count(), 4);
  await checkCharacterIcons(list.getByRole("option", { name: /Diskwarrior/ }), "tauren", "warrior");
  await checkCharacterIcons(list.getByRole("option", { name: /Pastedmage.*East/ }), "human", "mage");
  await checkCharacterIcons(list.getByRole("option", { name: /Pastedmage.*West/ }), "human", "mage");
  await checkCharacterIcons(list.getByRole("option", { name: /Solo/ }), "tauren", "warrior");
  await page.keyboard.press("Escape");
  await list.waitFor({ state: "hidden" });
  // Finish the initial entrance animation before measuring the character picker.
  const controls = await picker.evaluateHandle(async picker => {
    const page = picker.closest(".wizard-page");
    await Promise.all(page.getAnimations().map(animation => animation.finished));
    return { page, picker, field: page.querySelector("#character-name"), top: picker.getBoundingClientRect().top };
  });
  const checkStableForm = async () => {
    const state = await controls.evaluate(({ page, picker, field, top }) => ({
      page: page.isConnected, picker: picker.isConnected, field: field.isConnected,
      moved: Math.abs(picker.getBoundingClientRect().top - top) > 1,
    }));
    assert.deepEqual(state, { page: true, picker: true, field: true, moved: false });
  };
  await picker.press("ArrowDown");
  assert.equal(await name.inputValue(), "Pastedmage");
  await checkStableForm();
  await checkCharacterIcons(picker, "human", "mage");
  assert.ok(await picker.evaluate(element => element === document.activeElement));
  assert.deepEqual(await levels(), ["35", "55"]);
  assert.equal(await batch.count(), 0);
  assert.match(await page.locator(".profile-note").innerText(), /2 completed quests · 1 in log/);
  assert.match(await page.locator(".profile-sync-card").innerText(), /level 35/);
  await choose(/Pastedmage.*West/);
  assert.deepEqual(await levels(), ["28", "60"]);
  assert.match(await page.locator(".profile-note").innerText(), /Stormwind/);
  assert.equal(await batch.count(), 0);
  await choose(/Solo/);
  assert.deepEqual(await levels(), ["31", "55"]);
  await checkStableForm();
  await choose(/Pastedmage.*East/);
  await checkStableForm();
  await page.setViewportSize({ width: 360, height: 780 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await custom.click();
  assert.equal(await picker.locator("img").count(), 0);
  assert.equal(await name.inputValue(), "");
  assert.deepEqual(await levels(), ["1", "60"]);
  assert.equal(await batch.count(), 0);
  assert.equal(await page.locator(".profile-sync-card").count(), 0);
  assert.doesNotMatch(await page.locator(".profile-note").innerText(), /Synced|Goldshire|Stormwind|Kargath/);
  await name.fill("Scout");
  await page.getByRole("button", { name: "Your journey" }).click();
  assert.equal(await batch.inputValue(), "10");
  assert.equal(await page.getByRole("switch", { name: /Include rare mob quests/ }).getAttribute("aria-checked"), "false");
  await page.getByRole("button", { name: "Character", exact: true }).click();
  assert.equal(await name.inputValue(), "Scout");
  await choose(/Diskwarrior/);
  await checkCharacterIcons(picker, "tauren", "warrior");
  assert.equal(await name.inputValue(), "Diskwarrior");
  assert.deepEqual(await savedData(), before);
  await page.goto(server.resolvedUrls.local[0] + "#/regenerate/original");
  await page.getByRole("button", { name: "Character", exact: true }).click();
  assert.equal(await picker.count(), 0);
  assert.equal(await custom.count(), 0);
});

test("the saved character picker and start level both use the newer guide snapshot", async t => {
  const page = await openSavedWizard("new", { ...savedCharacter, level: 44, updatedAt: "2026-01-01T12:00:00Z" });
  t.after(() => page.close());
  const picker = page.getByRole("combobox", { name: "Saved character" });
  assert.match(await picker.innerText(), /Level 47/);
  assert.equal(await page.locator(".character-levels .stepper-value").first().textContent(), "47");
  assert.match(await page.locator(".profile-sync-card").innerText(), /level 47/);
});

test("the guide generator saves a separate route for the chosen character and keeps the synced alt", async t => {
  const alt = { ...savedCharacter, ...pasted, questsDone: [62], zone: 12, zoneName: "Elwynn Forest" };
  const original = { ...savedGuide, generationSettings: { workers: 1, budgetMs: 10000 },
    preferences: { ...savedGuide.preferences, questBatchSize: 6 } };
  const page = await openSavedWizard("new", alt, original);
  t.after(() => page.close());
  const picker = page.getByRole("combobox", { name: "Saved character" });
  const button = name => page.getByRole("button", { name, exact: true });
  const guideName = page.getByRole("textbox", { name: /Guide name/ });
  await button("Generate").click();
  await guideName.fill("Mage draft");
  await button("Change start").click();
  const start = page.getByRole("dialog", { name: "Choose a starting position" });
  await start.getByLabel("X", { exact: true }).fill("43.5");
  await start.getByLabel("Y", { exact: true }).fill("65.5");
  await button("Use this start").click();
  await button("Reset start").waitFor();
  await button("Character").click();
  await button("Paste profile or guide").click();
  await page.locator(".inline-import").waitFor();
  await picker.click();
  await page.getByRole("option", { name: /Diskwarrior/ }).click();
  assert.equal(await page.locator(".inline-import").count(), 0);
  await button("Generate").click();
  assert.equal(await guideName.inputValue(), "");
  assert.equal(await button("Reset start").count(), 0);
  assert.match(await page.locator(".route-start-description").innerText(), /Badlands/);
  await page.getByRole("button", { name: "Generate guide", exact: true }).click();
  await page.getByRole("button", { name: "Save guide", exact: true }).click({ timeout: 60_000 });
  await page.getByRole("button", { name: "Regenerate", exact: true }).click();
  await page.getByRole("button", { name: "Character", exact: true }).click();
  assert.equal(await page.getByLabel("Character name", { exact: true }).inputValue(), savedCharacter.name);
  assert.match(await page.locator(".profile-note").innerText(), /0 completed quests/);
  await button("Your journey").click();
  assert.equal(await page.getByRole("combobox", { name: "Outdoor quest batch size" }).inputValue(), "6");
  await page.getByRole("navigation").getByRole("button", { name: "My guides" }).click();
  await page.getByRole("link", { name: original.name, exact: true }).waitFor();
  assert.equal(await page.locator(".guide-card").count(), 2);
  const roster = page.getByRole("region", { name: "Characters" });
  await checkCharacterIcons(roster.getByRole("link", { name: /Diskwarrior/ }), "tauren", "warrior");
  await checkCharacterIcons(roster.getByRole("link", { name: new RegExp(alt.name) }), "human", "mage");
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.profile")).name), alt.name);
});

test("a custom draft stays independent of background sync, even with the same name", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  const profile = { ...savedCharacter, race: 1, class: 1, questsDone: [62], bagItems: { 4458: 1 } };
  await page.addInitScript(p => {
    localStorage.setItem("questrelay.v1.profile", JSON.stringify(p));
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function(message, ...args) {
      if (message.request?.character) window.requestSent = message.request;
      return post.call(this, message, ...args);
    };
  }, profile);
  await page.goto(server.resolvedUrls.local[0] + "#/new");
  await page.getByLabel("Character name", { exact: true }).waitFor();
  const custom = page.getByRole("button", { name: "Custom character", exact: true });
  assert.ok(await custom.isVisible());
  await custom.click();
  await page.getByLabel("Character name", { exact: true }).fill(profile.name);
  await page.evaluate(next => {
    const key = "questrelay.v1.profile";
    localStorage.setItem(key, JSON.stringify(next));
    window.dispatchEvent(new StorageEvent("storage", { key, storageArea: localStorage }));
  }, { ...profile, level: 51 });
  await page.locator(".character-chip").getByText("51", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Generate", exact: true }).click();
  await page.getByRole("button", { name: "Generate guide", exact: true }).click();
  await page.waitForFunction(() => !!window.requestSent);
  const { character } = await page.evaluate(() => window.requestSent);
  assert.deepEqual([character.name, character.source, character.level], [profile.name, "manual", 1]);
  assert.deepEqual([character.questsDone, character.questLog, character.professions], [[], [], []]);
  assert.ok(!character.bagItems && !character.hearth && !character.realm);
});

test("a new guide starts with the synced alt when the active guide belongs to another character", async () => {
  const alt = { ...savedCharacter, ...pasted, zone: 12, zoneName: "Elwynn Forest", professions: [] };
  const page = await openSavedWizard("new", alt);
  try {
    assert.equal(await page.getByLabel("Character name").inputValue(), alt.name);
    assert.deepEqual(await page.locator(".stepper-value").allTextContents(), [String(alt.level), "60"]);
    assert.match(await page.locator(".profile-note").innerText(), /Elwynn Forest/);
  } finally { await page.close(); }
});

test("a newer dungeon snapshot can clear the old bind, location, and professions", async () => {
  const { hearth, x, y, ...character } = savedCharacter;
  const page = await openSavedWizard("regenerate/original", { ...character, zone: 1337, zoneName: "Uldaman",
    professions: [], level: 48, updatedAt: "2026-01-03T12:00:00Z" });
  try {
    assert.equal(await page.locator(".stepper-value").first().textContent(), "48");
    const note = await page.locator(".profile-note").innerText();
    assert.match(note, /0 professions/);
    assert.match(note, /Uldaman/);
    assert.doesNotMatch(note, /Kargath|Badlands/);
  } finally { await page.close(); }
});

test("regeneration keeps a newer guide snapshot when the cached sync predates it", async () => {
  const page = await openSavedWizard("regenerate/original", { ...savedCharacter, level: 44, zone: 1,
    zoneName: "Dun Morogh", updatedAt: "2026-01-01T12:00:00Z" });
  try {
    assert.equal(await page.locator(".stepper-value").first().textContent(), "47");
    assert.match(await page.locator(".profile-note").innerText(), /Badlands/);
  } finally { await page.close(); }
});

test("regeneration and profile import keep a confirmed Call to Arms turn-in across a partial history export", async () => {
  const original = { ...savedGuide, character: { ...savedCharacter, questsDone: [677, 822], bagItems: { 4458: 1 } } };
  const recent = { ...savedCharacter, level: 48, questsDone: [655], bagItems: {}, questLog: [{ questId: 672, title: "Raising Spirits" }],
    updatedAt: "2026-01-03T12:00:00Z" };
  const page = await openSavedWizard("regenerate/original", recent, original);
  try {
    await page.getByText(/2 completed quests · 1 in log/).waitFor();
    await page.getByRole("button", { name: "Paste profile" }).click();
    const field = page.getByLabel(/copy the profile string/i);
    await field.fill(addonProfileExport(recent));
    await page.getByRole("button", { name: "Import profile" }).click();
    await field.waitFor({ state: "hidden" });
    const saved = await page.evaluate(() => ({
      profile: JSON.parse(localStorage.getItem("questrelay.v1.profile")),
      guides: JSON.parse(localStorage.getItem("questrelay.v1.guides")),
    }));
    assert.deepEqual(saved.profile.questsDone, [655, 677]);
    assert.deepEqual(saved.profile.bagItems, {});
    assert.deepEqual(saved.profile.questLog.map(q => q.questId), [672]);
    assert.deepEqual(saved.guides, [original]);
  } finally { await page.close(); }
});

async function checkExpiredNewGuide(queuedSave) {
  const page = await browser.newPage();
  try {
    await page.route("**/data/forever/quests.json", async route => {
      const response = await route.fetch();
      await route.fulfill({ json: (await response.json()).filter(q => q.id === 3364 || q.id === 3365) });
    });
    await page.route("**/data/forever/dungeons.json", route => route.fulfill({ json: [] }));
    await page.addInitScript(() => {
      // Exercise the real same-thread planner on a shared controllable clock.
      window.Worker = undefined;
      const now = Date.now.bind(Date);
      window.timerTestAge = 0;
      Date.now = () => now() + window.timerTestAge;
      localStorage.setItem("questrelay.v1.profile", JSON.stringify({source:"addon",name:"Dwarf",realm:"Forever",
        race:3,class:1,level:5,xp:0,zone:1,x:28.81,y:66.42,questsDone:[],professions:[],
        questLog:[{questId:3364,title:"Scalding Mornbrew Delivery",readyForTurnIn:true,timeLeftSeconds:120}],
        bagItems:{10439:1},updatedAt:new Date().toISOString()}));
    });
    await page.goto(server.resolvedUrls.local[0] + "#/new");
    await page.getByRole("button", { name: "Generate", exact: true }).click();
    await page.getByRole("button", { name: "Generate guide", exact: true }).click();
    await page.getByText("Turn in: Scalding Mornbrew Delivery", {exact:true}).first().waitFor();
    await page.getByRole("button", {name:"Pause",exact:true}).click();
    if (queuedSave) {
      const key = "questrelay.v1.library";
      await page.evaluate(key => new Promise(ready => {
        void navigator.locks.request(key, () => new Promise(release => {
          window.releaseTimedSave = release;
          ready();
        }));
      }), key);
      await page.getByRole("button", {name:"Save guide",exact:true}).click();
      await page.waitForFunction(async key => (await navigator.locks.query()).pending.some(lock => lock.name === key), key);
      await page.evaluate(() => { window.timerTestAge = 180_000; window.releaseTimedSave(); });
    } else {
      await page.evaluate(() => { window.timerTestAge = 180_000; });
      await page.getByRole("button", {name:/^(Save guide|Refresh route)$/}).click();
    }
    await page.getByText("A timed hand-in can no longer be reached. Updating the route for review.").waitFor();
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.guides") || "[]").length), 0);
    await page.getByRole("button", {name:"Save guide",exact:true}).click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem("questrelay.v1.guides") || "[]").length === 1);
    const [saved] = await page.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.guides")));
    assert(!saved.steps.some(s => s.questId === 3364 || s.questId === 3365));
  } finally { await page.close(); }
}

test("an expired delivery in a paused preview is recalculated before the player can save it", () => checkExpiredNewGuide(false));
test("a new guide that expires while waiting to save is recalculated before entering the library", () => checkExpiredNewGuide(true));

test("Reputation keeps the synced character's goals when another guide is active", async () => {
  const reputation = (id, name) => ({ id, name, standing: 5, min: 3000, max: 9000, value: 3600 });
  const horde = { ...savedCharacter, name: "Rowan", realm: "Ember", race: 6, class: 1, playerGuid: "Player-1-A1",
    reputations: [reputation(81, "Thunder Bluff"), reputation(21, "Booty Bay")] };
  const alliance = { ...horde, realm: "Ash", race: 1, class: 8, playerGuid: "Player-2-B2",
    reputations: [reputation(72, "Stormwind"), reputation(21, "Booty Bay")] };
  const ambiguous = { ...horde, realm: undefined, playerGuid: undefined };
  const thirdRealm = { ...horde, realm: "Cinder", playerGuid: "Player-3-D4" };
  const recreated = { ...horde, playerGuid: "Player-1-C3" };
  const guide = (id, name, character, factionId) => ({ ...savedGuide, id, name, character,
    preferences: { ...savedGuide.preferences, reputationGoals: [{ factionId, target: "exalted" }] } });
  const guides = [guide("horde", "Ember deliveries", horde, 81), guide("alliance", "Ash deliveries", alliance, 72)];
  const page = await browser.newPage();
  try {
    await page.addInitScript(({ guides, profile }) => {
      for (const [key, value] of Object.entries({ guides, profile, active: "horde", settings: { onboardingDone: true } })) {
        localStorage.setItem("questrelay.v1." + key, JSON.stringify(value));
      }
      window.__TAURI_INTERNALS__ = { invoke: async command => command === "read_profile" ? window.diskResult : null };
    }, { guides, profile: horde });
    await page.goto(server.resolvedUrls.local[0] + "#/guides");
    const otherGuide = page.getByRole("article").filter({ has: page.getByRole("link", { name: "Ash deliveries" }) });
    await otherGuide.getByRole("button", { name: "Follow this guide" }).click();
    await otherGuide.getByRole("button", { name: "Active" }).waitFor();
    await page.goto(server.resolvedUrls.local[0] + "#/reputation");
    const filter = page.getByRole("button", { name: "Only goals" });
    await filter.click();
    const results = page.getByRole("region", { name: "Faction results" });
    assert.deepEqual(await results.locator("strong").allTextContents(), ["Thunder Bluff"]);
    await page.getByRole("tab", { name: "Guide goals" }).click();
    await page.getByRole("heading", { name: "Ember deliveries" }).waitFor({ timeout: 3000 });
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("questrelay.v1.active"))), "alliance");

    async function sync(character) {
      await page.evaluate(profile => { window.diskResult = JSON.stringify(profile); }, character);
      await page.getByRole("button", { name: "Sync now" }).click();
      await page.waitForFunction(expected => {
        const profile = JSON.parse(localStorage.getItem("questrelay.v1.profile"));
        return (profile.realm ?? "") === (expected.realm ?? "") && (profile.playerGuid ?? "") === (expected.playerGuid ?? "");
      }, character);
    }
    await sync(alliance);
    await page.getByRole("heading", { name: "Ash deliveries" }).waitFor();
    for (const character of [recreated, thirdRealm, ambiguous]) {
      await sync(character);
      await page.getByText("No matching guide", { exact: true }).waitFor({ timeout: 3000 });
      assert.equal(await page.getByRole("tab", { name: "Guide goals" }).count(), 0);
      assert.equal(await filter.isDisabled(), true);
      assert.equal(await filter.getAttribute("aria-pressed"), "false");
      assert.deepEqual(await results.locator("strong").allTextContents(), ["Booty Bay", "Thunder Bluff"]);
    }
  } finally { await page.close(); }
});
