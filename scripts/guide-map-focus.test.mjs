// npm run build && npx playwright install firefox && node scripts/guide-map-focus.test.mjs
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { firefox } from "playwright";
import { preview } from "vite";

let server, browser, guide;

test("quest rewards open on demand, pause playback and return focus to the selected step's button", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  const steps = [
    { ...guide.steps[0], kind: "turnin", questId: 617, title: "Deliver the reeds" },
    guide.steps[1],
  ];
  await page.addInitScript(g => localStorage.setItem("questrelay.v1.guides", JSON.stringify([g])), { ...guide, steps });
  await page.goto(server.resolvedUrls.local[0] + "#/guide/" + guide.id);
  await page.getByRole("tab", { name: /^Steps/ }).click();
  const trigger = page.getByRole("button", { name: "Quest rewards", exact: true });
  const dialog = page.getByRole("dialog", { name: "Quest hand-in rewards" });
  const saved = () => page.evaluate(() => localStorage.getItem("questrelay.v1.progress"));
  const before = await saved();
  assert.equal(await trigger.count(), 1, "a quest step should offer its rewards on demand");
  assert.equal(await page.getByRole("region", { name: "Selected quest rewards" }).count(), 0);
  assert.equal(await page.getByText("Replay details", { exact: true }).count(), 0);
  await page.getByRole("combobox", { name: "Speed" }).selectOption("0.5");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await trigger.press("Enter");
  await dialog.getByRole("region", { name: "Selected quest rewards" }).getByText("Scorching Sash").waitFor();
  assert.ok(await dialog.evaluate(element => element.matches(":modal") && element.contains(document.activeElement)));
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.ok(await trigger.evaluate(button => button === document.activeElement));
  await page.getByRole("button", { name: "Play", exact: true }).waitFor();
  assert.equal(await page.getByRole("slider", { name: "Route step" }).inputValue(), "0");
  await trigger.click();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  assert.ok(await trigger.evaluate(button => button === document.activeElement));
  await trigger.click();
  await page.mouse.click(2, 2);
  await dialog.waitFor({ state: "hidden" });
  assert.ok(await trigger.evaluate(button => button === document.activeElement));
  await page.getByRole("button", { name: "Next", exact: true }).click();
  assert.equal(await trigger.count(), 0, "an unrelated step should omit the rewards button");
  assert.equal(await saved(), before);
});
before(async () => {
  server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  browser = await firefox.launch();
  const steps = [
    { id: "start", kind: "accept", title: "Report to Kargath", zone: 3, zoneName: "Badlands", x: 2.9, y: 45.6 },
    { id: "camp", kind: "collect", title: "Collect Singing Blue Crystals", zone: 33, zoneName: "Stranglethorn Vale", x: 41.55, y: 43.48 },
    { id: "finish", kind: "turnin", title: "Return to Booty Bay", zone: 33, zoneName: "Stranglethorn Vale", x: 27.1, y: 77.4 },
    { id: "note", kind: "note", title: "Route note", zone: 0, zoneName: "" },
  ];
  guide = { id: "map-focus", format: "questrelay", version: 1, edition: "forever", name: "Map focus test",
    createdAt: "2026-01-01T00:00:00Z", steps,
    character: { name: "Test warrior", source: "manual", race: 6, class: 1, level: 46, xp: 0,
      questsDone: [], questLog: [], professions: [] },
    preferences: { targetLevel: 47, excludedZones: [], preferredZones: [], professions: [], dungeons: [], reputationGoals: [] },
    summary: { startLevel: 46, targetLevel: 47, reachedLevel: 46, totalXp: 0, questCount: 1, stepCount: steps.length,
      estimatedMinutes: 15, zones: [], dungeons: 0, classQuests: 0, professions: [], reputations: [], levelCurve: [],
      xpBreakdown: { quests: 0, mobs: 0, dungeons: 0, exploration: 0 } } };
});
after(async () => { await browser?.close(); await server?.close(); });

async function openQuestRewards(page) {
  await page.getByRole("button", { name: "Quest rewards", exact: true }).click();
  await page.getByRole("dialog", { name: "Quest hand-in rewards" }).waitFor();
  return page.getByRole("region", { name: "Selected quest rewards" });
}

async function openHandInRewards(page, questId) {
  const saved = { ...guide, steps: [{ ...guide.steps[0], kind: "turnin", questId }] };
  await page.addInitScript(g => localStorage.setItem("questrelay.v1.guides", JSON.stringify([g])), saved);
  await page.goto(server.resolvedUrls.local[0] + "#/guide/" + saved.id);
  await page.getByRole("tab", { name: /^Steps/ }).click();
  return openQuestRewards(page);
}

async function reputationLines(rewards) {
  return rewards.locator(".quest-reward-stats").evaluate(stats =>
    Array.from(stats.querySelectorAll("small"), value => value.textContent));
}

async function checkCoins(rewards, denominations) {
  const coins = rewards.locator(".quest-reward-stats .quest-money-piece");
  assert.equal(await coins.count(), denominations.length);
  for (const [index, [amount, label]] of denominations.entries()) {
    const coin = coins.nth(index);
    await coin.getByText(amount, { exact: true }).waitFor();
    assert.ok((await coin.ariaSnapshot()).includes(label), `the coin should be announced as ${label}`);
    const source = await coin.locator("img").evaluate(async image => {
      await image.decode();
      if (image.alt !== "" || new URL(image.currentSrc).origin !== location.origin) {
        throw new Error("Coin artwork must be decorative and available locally");
      }
      return new URL(image.currentSrc).pathname;
    });
    assert.equal(source.split("/").pop(), label.split(" ").pop() + ".png");
  }
}

test("Steps combines the searchable route and replay without changing the character's saved position", async t => {
  const page = await openGuide();
  t.after(() => page.close());
  await page.getByRole("tab", { name: /^Steps/ }).click();
  assert.equal(await page.getByRole("tab", { name: "Replay", exact: true }).count(), 0,
    "the guide should have a single Steps and Replay workspace");
  const rows = page.getByRole("region", { name: "Route steps" });
  const cursor = page.getByRole("slider", { name: "Route step" });
  const saved = () => page.evaluate(() => localStorage.getItem("questrelay.v1.progress"));
  const initial = await saved();
  await rows.getByRole("button", { name: guide.steps[1].title, exact: true }).click();
  assert.equal(await cursor.inputValue(), "1");
  const map = page.getByRole("img", { name: "Map of Stranglethorn Vale" });
  assert.equal(await map.locator(".map-pin.active text").textContent(), "2");
  await cursor.focus();
  await cursor.press("ArrowRight");
  assert.equal(await rows.locator(".step-row.previewed .step-title-button").innerText(), guide.steps[2].title);
  assert.equal(await map.locator(".map-pin.active text").textContent(), "3");
  assert.equal(await rows.locator(".step-row.previewed .step-number").innerText(), "3");
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  assert.equal(await cursor.inputValue(), "0");
  await page.getByRole("combobox", { name: "Speed", exact: true }).selectOption("0.5");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.waitForFunction(() => document.querySelector("input[aria-label='Route step']").value === "1");
  assert.equal(await map.locator(".map-pin.active text").textContent(), "2");
  await rows.getByRole("button", { name: guide.steps[2].title, exact: true }).click();
  await page.getByRole("button", { name: "Play", exact: true }).waitFor();
  assert.equal(await cursor.inputValue(), "2");
  assert.equal(await rows.getByRole("button", { name: guide.steps[0].title, exact: true }).getAttribute("aria-current"), "step");
  assert.equal(await saved(), initial);
  await page.getByRole("button", { name: "Make current step", exact: true }).click();
  await page.getByRole("button", { name: /Current step.*Return to Booty Bay/ }).waitFor();
  assert.equal(JSON.parse(await saved())[guide.id].currentStepId, "finish");
});

test("replay follows the mount on both maps and preserves the paused position and saved progress", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  const from = { zone: 17, x: 42, y: 79 };
  const steps = [
    { ...guide.steps[0], ...from, zoneName: "The Barrens", x: 44, walkFrom: from, rideApproach: true },
    { ...guide.steps[1], ...from, zoneName: "The Barrens", walkFrom: { ...from, x: 44 }, walkOnly: true },
  ];
  const saved = { ...guide, character: { ...guide.character, ...from, source: "addon",
    usableMountBuild: 71139, usableMountSpells: [18990] }, steps };
  await page.addInitScript(g => localStorage.setItem("questrelay.v1.guides", JSON.stringify([g])), saved);
  await page.goto(server.resolvedUrls.local[0] + "#/guide/" + saved.id);
  await page.getByRole("tab", { name: /^Steps/ }).click();
  const progress = () => page.evaluate(() => localStorage.getItem("questrelay.v1.progress"));
  const initial = await progress();
  const button = name => page.getByRole("button", { name, exact: true });
  const speed = page.getByRole("combobox", { name: "Speed" });
  assert.equal(await speed.inputValue(), "1");
  const marker = page.locator(".zone-map .replay-marker");
  const position = () => marker.getAttribute("transform", { timeout: 2000 });
  await speed.selectOption("4");
  await button("Play").click();
  const first = await position();
  assert.equal(await page.locator(".map-shell .map-legend").isVisible(), false,
    "the legend must not cover the player at a map edge");
  await page.locator(".replay-travel").getByText(/Riding.*60%/).waitFor({ timeout: 3000 });
  await page.waitForFunction(p => document.querySelector(".replay-marker")?.getAttribute("transform") !== p, first);
  await button("Pause").click();
  const paused = await position();
  assert.notEqual(paused, first);
  await page.getByRole("radio", { name: "Atlas" }).click();
  await page.locator(".world-map .replay-marker").waitFor({ timeout: 2000 });
  const dot = await page.locator(".replay-marker").boundingBox();
  assert.ok(dot.width >= 16, "the moving marker should remain legible at atlas scale");
  await page.getByRole("radio", { name: "Zone", exact: true }).click();
  await speed.selectOption("16");
  assert.equal(await position(), paused);
  await button("Play").click();
  await page.waitForFunction(p => document.querySelector(".replay-marker")?.getAttribute("transform") !== p, paused);
  await button("Reset").click();
  assert.equal(await marker.count(), 0);
  assert.equal(await page.locator(".map-shell .map-legend").isVisible(), true);
  await button("Next").click();
  await page.getByRole("slider", { name: "Route step" }).press("Home");
  await button("Play").click();
  await page.locator(".replay-travel").getByText(/Running/).waitFor({ timeout: 3500 });
  assert.equal(await page.getByRole("slider", { name: "Route step" }).inputValue(), "1");
  await button("Replay").waitFor({ timeout: 3500 });
  assert.equal(await progress(), initial);
});

test("a through flight traces the client waypoints, lands in the next zone and then runs to the objective", async t => {
  const page = await browser.newPage({ viewport: { width: 1024, height: 700 } });
  t.after(() => page.close());
  const steps = [{ ...guide.steps[0], kind: "fly", title: "Fly to Gadgetzan", zone: 17, zoneName: "The Barrens",
    x: 44.46, y: 59.1, flightTo: 40, detail: "From Camp Taurajo via Freewind Post · about 4 min",
    arrival: { zone: 440, x: 51.62, y: 25.52, z: 10.19 }, journeyDestination: { zone: 440, x: 72.79, y: 45.34, z: 2 } }];
  await page.addInitScript(g => localStorage.setItem("questrelay.v1.guides", JSON.stringify([g])), { ...guide, steps });
  await page.goto(server.resolvedUrls.local[0] + "#/guide/" + guide.id);
  await page.getByRole("tab", { name: /^Steps/ }).click();
  await page.getByRole("combobox", { name: "Speed" }).selectOption("64");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  const track = page.locator(".replay-track").first();
  await track.waitFor({ state: "attached", timeout: 2000 });
  assert.ok((await track.getAttribute("points")).split(" ").length > 10);
  await page.locator(".replay-travel").getByText(/Running/).waitFor({ timeout: 6000 });
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  const map = page.getByRole("img", { name: "Map of Tanaris" });
  assert.equal(await map.locator(".replay-marker").count(), 1);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
});

async function openGuide(context) {
  const page = context ? await context.newPage() : await browser.newPage({ reducedMotion: "reduce" });
  await page.addInitScript(guide => localStorage.setItem("questrelay.v1.guides", JSON.stringify([guide])), guide);
  await page.goto(`${server.resolvedUrls.local[0]}#/guide/${guide.id}`);
  await page.getByRole("heading", { name: guide.name }).waitFor();
  return page;
}

test("clicking a zone map pin seeks the shared route preview and preserves saved progress", async t => {
  const page = await openGuide();
  t.after(() => page.close());
  await page.getByRole("tab", { name: /^Steps/ }).click();
  const rows = page.getByRole("region", { name: "Route steps" });
  const saved = () => page.evaluate(() => localStorage.getItem("questrelay.v1.progress"));
  const initial = await saved();
  await rows.getByRole("button", { name: guide.steps[1].title, exact: true }).click();
  const map = page.getByRole("img", { name: "Map of Stranglethorn Vale" });
  await map.locator(".map-pin").filter({ has: page.locator("text", { hasText: /^3$/ }) }).click();
  assert.equal(await page.getByRole("slider", { name: "Route step" }).inputValue(), "2");
  assert.equal(await rows.locator(".step-row.previewed .step-title-button").innerText(), guide.steps[2].title);
  assert.equal(await map.locator(".map-pin.active text").textContent(), "3");
  assert.equal(await saved(), initial);
});

test("a saved farm shows its opening standing and target when another character is synced", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  const saved = { ...guide, character: { ...guide.character, source: "addon", realm: "Ember",
    reputations: [{ id: 21, name: "Booty Bay", min: 3000, max: 9000, standing: 5, value: 8995 }] },
    steps: [{ ...guide.steps[0], kind: "reputation", title: "Farm Booty Bay reputation",
      reputationTarget: { faction: 21, name: "Booty Bay", points: 9000 } }] };
  await page.addInitScript(g => {
    localStorage.setItem("questrelay.v1.guides", JSON.stringify([g]));
    localStorage.setItem("questrelay.v1.active", JSON.stringify(g.id));
    localStorage.setItem("questrelay.v1.profile", JSON.stringify({ ...g.character, realm: "Ash",
      reputations: [{ ...g.character.reputations[0], value: 3000 }] }));
  }, saved);
  for (const view of ["guide/" + saved.id, "dashboard"]) {
    await page.goto(server.resolvedUrls.local[0] + "#/" + view);
    await page.getByText(/Booty Bay · At guide start Friendly 5,995 · Target Honored · 5 rep needed at start/).waitFor({timeout: 5000});
    if (view.startsWith("guide/")) {
      await page.getByRole("tab", { name: /^Steps/ }).click();
      await page.getByRole("button", { name: /Current step.*5 rep needed at start/i }).waitFor({timeout: 5000});
    }
  }
});

test("an exact quest search explains a closed Hammerfall pickup from the guide's starting log", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  const saved = { ...guide, character: { ...guide.character, source: "addon",
    questLog: [{ questId: 677, title: "Call to Arms" }] },
    steps: [{ ...guide.steps[0], title: "Collect 676 supplies" }] };
  await page.addInitScript(g => localStorage.setItem("questrelay.v1.guides", JSON.stringify([g])), saved);
  await page.goto(server.resolvedUrls.local[0] + "#/guide/" + saved.id);
  await page.getByRole("tab", { name: /^Steps/ }).click();
  const search = page.getByPlaceholder("Find a step or quest…");
  for (const query of ["The Hammer May Fall", "676", "#676"]) {
    await search.fill(query);
    const result = page.getByRole("region", { name: "Quest catalog matches" });
    await result.waitFor({ timeout: 3000 });
    assert.match(await result.innerText(), /The Hammer May Fall/);
    assert.match(await result.innerText(), /Call to Arms \(#677\) was already in the quest log/i);
    assert.match(await result.innerText(), /Quest giver · Tallow · Hillsbrad Foothills \(61\.9, 19\.6\)/);
    assert.match(await result.innerText(), /Turn-in · Drum Fel · Arathi Highlands \(74\.2, 33\.9\)/);
    assert.equal(await page.getByRole("button", { name: "Collect 676 supplies", exact: true }).count(), 0);
  }
  await search.fill("#339");
  await page.getByText(/The Green Hills of Stranglethorn \(#338\) must be in your quest log/).waitFor();
  await page.getByRole("button", { name: "Travel", exact: true }).click();
  assert.equal(await page.getByRole("region", { name: "Quest catalog matches" }).count(), 0);
});

test("quest search finds shared objectives and the dungeon run that earns the quest reward", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  const saved = { ...guide, steps: [
    { ...guide.steps[0], id:"walk-first", title:"Walk to the inn", kind:"travel" },
    { ...guide.steps[0], kind: "collect", title: "Collect supplies", questId: 4449, questName: "Caught!",
      objectiveRefs: [{questId:4449,index:2,name:"Silk Cloth"},{questId:617,index:1,name:"Akiris Reed"}] },
    { ...guide.steps[1], kind: "dungeon", title: "Run Razorfen Kraul", dungeonId:491,
      questRewards:[{ id:79360,name:"Elemental Aid",xp:100,money:0 }] },
    { ...guide.steps[0], id:"walk", title:"Walk to the inn", kind:"travel" },
  ] };
  await page.addInitScript(g => localStorage.setItem("questrelay.v1.guides", JSON.stringify([g])), saved);
  await page.goto(server.resolvedUrls.local[0] + "#/guide/" + saved.id);
  await page.getByRole("tab", {name:/^Steps/}).click();
  const rows = page.getByRole("region", {name:"Route steps"});
  const search = page.getByPlaceholder("Find a step or quest…");
  const numbers = rows.locator(".step-number");
  assert.deepEqual(await numbers.allInnerTexts(), ["1", "2", "3", "4"]);
  await page.getByRole("button", {name:"Travel",exact:true}).click();
  assert.equal(await rows.getByRole("button", {name:"Walk to the inn",exact:true}).count(), 2);
  assert.deepEqual(await numbers.allInnerTexts(), ["1", "4"], "repeated titles retain their original route positions");
  await rows.getByRole("button", {name:"Walk to the inn", description:"Step 4", exact:true}).click();
  assert.equal(await page.getByRole("slider", { name: "Route step" }).inputValue(), "3");
  await page.getByRole("button", {name:"Quests",exact:true}).click();
  await rows.getByText("Run Razorfen Kraul", {exact:true}).waitFor({timeout:5000});
  assert.equal(await rows.getByText("Walk to the inn", {exact:true}).count(), 0);
  for (const lookup of ["Akiris by the Bundle", "Silk Cloth", "#617", "Caught!"]) {
    await search.fill(lookup);
    await rows.getByText("Collect supplies", {exact:true}).waitFor();
    assert.equal(await rows.getByText("Run Razorfen Kraul", {exact:true}).count(), 0);
    assert.deepEqual(await numbers.allInnerTexts(), ["2"]);
  }
  await search.fill("Elemental Aid");
  await rows.getByRole("button", {name:"Run Razorfen Kraul",exact:true}).click();
  assert.deepEqual(await numbers.allInnerTexts(), ["3"]);
  assert.equal(await page.getByRole("slider", { name: "Route step" }).inputValue(), "2");
});

for (const width of [1440, 760, 390]) {
  test(`opening Steps resumes a long guide and Current step returns keyboard focus at ${width}px`, async t => {
    const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
    t.after(() => page.close());
    const steps = Array.from({ length: 240 }, (_, i) => ({
      ...guide.steps[i % 3], id: String(i), title: `Route objective ${i + 1}`,
    }));
    const route = { ...guide, steps, summary: { ...guide.summary, stepCount: steps.length } };
    const progress = { guideId: route.id, currentStepId: "179", completed: steps.slice(0, 179).map(s => s.id),
      level: 46, xp: 0, source: "addon", updatedAt: route.createdAt };
    await page.addInitScript(({ route, progress }) => {
      localStorage.setItem("questrelay.v1.guides", JSON.stringify([route]));
      localStorage.setItem("questrelay.v1.progress", JSON.stringify({ [route.id]: progress }));
    }, { route, progress });
    await page.goto(server.resolvedUrls.local[0] + "#/guide/" + route.id);
    const tab = page.getByRole("tab", { name: /^Steps/ });
    await tab.click();
    const rows = page.getByRole("region", { name: "Route steps" });
    const current = rows.getByRole("button", { name: "Route objective 180", exact: true });
    assert.equal(await page.getByRole("slider", { name: "Route step" }).inputValue(), "179");
    assert.equal(await rows.locator(".step-row.current .step-number").innerText(), "180");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      "the steps and replay panes should fit without sideways page scrolling");
    const visibleInList = () => current.evaluate(button => {
      const bounds = button.closest(".step-scroll").getBoundingClientRect();
      const target = button.getBoundingClientRect();
      return target.top >= bounds.top && target.bottom <= bounds.bottom;
    });
    assert.ok(await visibleInList(), "resuming should reveal the stored step inside its scroll pane");
    assert.ok(await tab.evaluate(button => button === document.activeElement), "opening the tab keeps keyboard focus");
    await rows.evaluate(list => { list.scrollTop = 0; });
    assert.equal(await visibleInList(), false);
    const banner = page.getByRole("button", { name: /Current step 180.*Route objective 180/ });
    await banner.focus();
    await banner.press("Enter");
    assert.ok(await visibleInList());
    assert.ok(await current.evaluate(button => button === document.activeElement));
    assert.deepEqual(await page.evaluate(id => JSON.parse(localStorage.getItem("questrelay.v1.progress"))[id], route.id), progress);
  });
}

test("neutral goals and legacy negative starting standings use the actual route gain", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  const saved = { ...guide, character: { ...guide.character, reputations: [
    { id: 87, name: "Bloodsail Buccaneers", standing: 3, value: -3000, min: -3000, max: 0 },
  ] }, summary: { ...guide.summary, reputations: [
    { factionId: 87, name: "Bloodsail Buccaneers", earned: -750, standing: "unfriendly", target: "neutral", targetPoints: 0, reached: false },
    { factionId: 21, name: "Booty Bay", startingPoints: -1000, earned: 0, standing: "neutral", target: "neutral", targetPoints: 0, reached: true },
  ] } };
  await page.addInitScript(g => localStorage.setItem("questrelay.v1.guides", JSON.stringify([g])), saved);
  await page.goto(`${server.resolvedUrls.local[0]}#/guide/${saved.id}`);
  await page.getByRole("tab", { name: "Insights" }).click();
  const bloodsail = page.locator(".reputation-result").filter({ hasText: "Bloodsail Buccaneers" });
  await bloodsail.waitFor();
  assert.equal(await bloodsail.getByRole("progressbar").getAttribute("aria-valuenow"), "75");
  assert.match(await bloodsail.innerText(), /750 rep short/);
  const bootyBay = page.locator(".reputation-result").filter({ hasText: "Booty Bay" });
  assert.equal(await bootyBay.getByRole("progressbar").getAttribute("aria-valuenow"), "100");
  assert.match(await bootyBay.innerText(), /1,000 rep gained/);
  await page.getByRole("button", { name: "Regenerate", exact: true }).click();
  await page.getByRole("tab", { name: /Reputation/ }).click();
  const picker = page.getByRole("combobox", { name: "Booty Bay target", exact: true });
  await picker.selectOption("neutral");
  assert.equal(await picker.inputValue(), "neutral");
});

test("Steps maps the preview waypoint and Overview maps the character's current step", async () => {
  const page = await openGuide();
  try {
    await page.getByRole("tab", { name: /^Steps/ }).click();
    await page.getByRole("button", { name: "Next", exact: true }).click();
    const map = page.locator("svg.world-map");
    assert.equal(await map.getAttribute("aria-label"), "Map of Stranglethorn Vale");
    assert.equal(await map.locator(".map-pin.active text").textContent(), "2");
    await page.getByRole("tab", { name: "Overview" }).click();
    await page.getByRole("button", { name: "Show on map" }).click();
    assert.equal(await map.getAttribute("aria-label"), "Map of Badlands");
    assert.equal(await map.locator(".map-pin.active text").textContent(), "1");
    await page.getByRole("tab", { name: "Overview" }).click();
    await page.getByRole("tab", { name: "Map", exact: true }).click();
    assert.equal(await map.getAttribute("aria-label"), "Route map of Azeroth");
  } finally { await page.close(); }
});

test("the Steps map follows completed steps and leaves a replay preview when returning to the list", async t => {
  const page = await openGuide();
  t.after(() => page.close());
  const stepsTab = page.getByRole("tab", { name: /^Steps/ });
  const rows = page.getByRole("region", { name: "Route steps" });
  await stepsTab.click();
  await rows.getByRole("button", { name: guide.steps[1].title, exact: true }).click();
  await page.getByRole("img", { name: "Map of Stranglethorn Vale" }).waitFor();
  await rows.getByRole("button", { name: `Mark ${guide.steps[1].title} done`, exact: true }).click();
  await page.getByRole("button", { name: /Current step.*Report to Kargath/ }).waitFor();
  await page.getByRole("img", { name: "Map of Badlands" }).waitFor({ timeout: 5000 });
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("img", { name: "Map of Stranglethorn Vale" }).waitFor();
  await page.getByRole("tab", { name: "Map", exact: true }).click();
  await stepsTab.click();
  await page.getByRole("img", { name: "Map of Badlands" }).waitFor({ timeout: 5000 });
});

test("reward cards use the guide character's race and label conditional standing at hand-in", async t => {
  for (const [race, faction] of [[95, "High Order"], [96, "Windshapers"]]) {
    const page = await browser.newPage();
    t.after(() => page.close());
    const saved = { ...guide, character: { ...guide.character, race }, steps: [
      { ...guide.steps[0], kind: "turnin", questId: 96996, title: "Turn in: Your First Riding Galestrider" },
      { ...guide.steps[1], kind: "dungeon", title: "Recorded rewards", questRewards: [
        { id: 96996, name: "Your First Riding Galestrider", xp: 0, money: 0 },
        { id: 10, name: "The Scrimshank Redemption", xp: 1400, money: 6600 },
      ] },
    ] };
    await page.addInitScript(g => localStorage.setItem("questrelay.v1.guides", JSON.stringify([g])), saved);
    await page.goto(server.resolvedUrls.local[0] + "#/guide/" + saved.id);
    await page.getByRole("tab", { name: /^Steps/ }).click();
    const rewards = await openQuestRewards(page);
    assert.deepEqual(await reputationLines(rewards), [`+25 ${faction}`]);
    await page.keyboard.press("Escape");
    await page.getByRole("region", { name: "Route steps" }).getByRole("button", { name: "Recorded rewards", exact: true }).click();
    await openQuestRewards(page);
    const picker = rewards.getByRole("combobox", { name: "Quest rewards for" });
    await picker.selectOption("10");
    await rewards.getByText("+50 Steamwheedle Cartel (if below Revered at hand-in)", { exact: true }).waitFor();
    assert.ok((await reputationLines(rewards)).includes("+100 Gadgetzan"));
    await picker.selectOption("96996");
    assert.deepEqual(await reputationLines(rewards), [`+25 ${faction}`]);
  }
});

test("Old Fire-Eye shows whole-point ranges for allied shares and its exact Earthen Ring payout", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  const saved = { ...guide, character: { ...guide.character, race: 5, class: 2, level: 26 },
    steps: [{ ...guide.steps[0], kind: "turnin", questId: 95140, questName: "Old Fire-Eye", title: "Turn in: Old Fire-Eye" }] };
  await page.addInitScript(g => localStorage.setItem("questrelay.v1.guides", JSON.stringify([g])), saved);
  await page.goto(server.resolvedUrls.local[0] + "#/guide/" + saved.id);
  await page.getByRole("tab", { name: /^Steps/ }).click();
  const rewards = await openQuestRewards(page);
  assert.deepEqual(await reputationLines(rewards), [
    "+56–57 Horde (if below Revered at hand-in)", "+168–169 Undercity", "+112–113 Orgrimmar",
    "+56–57 Thunder Bluff", "+56–57 Darkspear Trolls", "+150 Earthen Ring",
  ]);
});

test("a saved Diplomat rank shows the adjusted Scrimshank payout and the cartel's standing limit", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  const saved = { ...guide, character: { ...guide.character, race: 6, source: "addon", diplomatRank: 5 },
    steps: [{ ...guide.steps[0], kind: "turnin", questId: 10, questName: "The Scrimshank Redemption", title: "Turn in: The Scrimshank Redemption" }] };
  await page.addInitScript(g => localStorage.setItem("questrelay.v1.guides", JSON.stringify([g])), saved);
  await page.goto(server.resolvedUrls.local[0] + "#/guide/" + saved.id);
  await page.getByRole("tab", { name: /^Steps/ }).click();
  const card = await openQuestRewards(page);
  await card.getByText("Reputation · Diplomat +10%", { exact: true }).waitFor();
  const payouts = await reputationLines(card);
  assert.ok(payouts.includes("+110 Gadgetzan"));
  assert.ok(payouts.includes("+55 Steamwheedle Cartel (if below Revered at hand-in)"));
});

test("shared quest rewards show each quest, its recorded payout, and guaranteed versus choice items", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  const saved = { ...guide, steps: [
    { ...guide.steps[0], kind: "collect", title: "Collect supplies", questId: 4449, questName: "Caught!",
      objectiveRefs: [{ questId: 4449, index: 2, name: "Silk Cloth" }, { questId: 617, index: 1, name: "Akiris Reed" }] },
    { ...guide.steps[1], kind: "dungeon", title: "Run the dungeon", questRewards: [
      { id: 55, name: "Morbent Fel", xp: 123, money: 17503 },
      { id: 799999, name: "Archived quest", xp: 0, money: -5000 },
    ] },
  ] };
  await page.addInitScript(g => localStorage.setItem("questrelay.v1.guides", JSON.stringify([g])), saved);
  await page.goto(server.resolvedUrls.local[0] + "#/guide/" + saved.id);
  await page.getByRole("tab", { name: /^Steps/ }).click();
  const rewards = await openQuestRewards(page);
  const picker = rewards.getByRole("combobox", { name: "Quest rewards for" });
  await picker.selectOption({ label: "Akiris by the Bundle" }, { timeout: 5000 });
  await rewards.getByText("Scorching Sash", { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Next reward", exact: true }).click();
  assert.equal(await page.getByRole("slider", { name: "Route step" }).inputValue(), "1");
  assert.equal(await page.locator(".step-row.previewed .step-title-button").innerText(), "Run the dungeon");
  await openQuestRewards(page);
  await rewards.getByText("123", { exact: true }).waitFor();
  await checkCoins(rewards, [["1g", "1 gold"], ["75s", "75 silver"], ["3c", "3 copper"]]);
  const torch = rewards.getByRole("group", { name: "Guaranteed items" })
    .getByRole("article", { name: "Torch of Holy Flame", exact: true });
  await rewards.getByRole("group", { name: "Choose one" }).getByText("Sparkmetal Coif").waitFor();
  await torch.getByText("+5 Spirit", { exact: true }).waitFor();
  assert.match(await torch.innerText(), /armor of target by 50/i);
  await picker.selectOption({ label: "Archived quest" });
  assert.equal(await rewards.getByRole("article").count(), 0, "the archived quest must not inherit the previous quest's cards");
  await rewards.getByText("0", { exact: true }).waitFor();
  await rewards.getByText("Fee", { exact: true }).waitFor();
  await checkCoins(rewards, [["-50s", "-50 silver"]]);
  assert.equal(await rewards.getByText("No item rewards.", { exact: true }).count(), 0);
});

test("a capped character sees zero upcoming quest XP and can inspect an earlier completed payout", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  const route = { ...guide, steps: [
    { ...guide.steps[0], kind: "turnin", questId: 617, title: "Earlier hand-in", level: 49, xp: 123 },
    { ...guide.steps[1], kind: "dungeon", title: "Upcoming dungeon", level: 50,
      questRewards: [{ id: 55, name: "Morbent Fel", xp: 2500, money: 0 }] },
  ] };
  await page.addInitScript(route => {
    localStorage.setItem("questrelay.v1.guides", JSON.stringify([route]));
    localStorage.setItem("questrelay.v1.progress", JSON.stringify({ [route.id]: { guideId: route.id,
      completed: ["start"], currentStepId: "camp", level: 60, xp: 0, updatedAt: route.createdAt, source: "addon" } }));
  }, route);
  await page.goto(server.resolvedUrls.local[0] + "#/guide/" + route.id);
  await page.getByRole("tab", { name: /^Steps/ }).click();
  const rewards = await openQuestRewards(page);
  await rewards.getByText("0", { exact: true }).waitFor({ timeout: 5000 });
  await page.keyboard.press("Escape");
  await page.getByRole("region", { name: "Route steps" }).getByRole("button", { name: "Earlier hand-in", exact: true }).click();
  await openQuestRewards(page);
  await rewards.getByText("123", { exact: true }).waitFor();
});

test("same-named Call to Arms hand-ins can be inspected individually on a narrow screen", async t => {
  const page = await browser.newPage({ viewport: { width: 390, height: 680 }, hasTouch: true, reducedMotion: "reduce" });
  t.after(() => page.close());
  const route = { ...guide, steps: [{ ...guide.steps[0], kind: "dungeon", title: "Return to Hammerfall",
    questRewards: [{ id: 678, name: "Call to Arms", xp: 100 }, { id: 679, name: "Call to Arms", xp: 150, money: 5000 }] }] };
  await page.addInitScript(g => localStorage.setItem("questrelay.v1.guides", JSON.stringify([g])), route);
  await page.goto(server.resolvedUrls.local[0] + "#/guide/" + route.id);
  await page.getByRole("tab", { name: /^Steps/ }).click();
  const map = page.locator("svg.world-map");
  await map.waitFor();
  const mapBefore = await map.boundingBox();
  const rewards = await openQuestRewards(page);
  const dialog = page.getByRole("dialog", { name: "Quest hand-in rewards" });
  const picker = rewards.getByRole("combobox", { name: "Quest rewards for" });
  assert.deepEqual(await picker.evaluate(select => Array.from(select.options, option => option.label)),
    ["Call to Arms (#678)", "Call to Arms (#679)"]);
  assert.equal(await picker.inputValue(), "678");
  await checkCoins(rewards, []);
  await picker.focus();
  await picker.press("End");
  await picker.press("Enter");
  assert.equal(await picker.inputValue(), "679");
  await rewards.getByText("Silent Hunter", { exact: true }).waitFor();
  await rewards.getByText("Skullsplitter", { exact: true }).waitFor();
  const art = rewards.getByRole("article").locator(".quest-reward-item-icon");
  assert.equal(await art.count(), 2, "both Call to Arms reward choices should show their item artwork");
  const appearances = await art.evaluateAll(async icons => Promise.all(icons.map(async icon => {
    const style = getComputedStyle(icon);
    const image = new Image();
    image.src = /^url\("?(.*?)"?\)$/.exec(style.backgroundImage)?.[1] ?? "";
    await image.decode();
    const rect = icon.getBoundingClientRect();
    if (new URL(image.currentSrc).origin !== location.origin || rect.width === 0 || rect.height === 0) {
      throw new Error("Expected visible, locally packaged item artwork");
    }
    return [image.currentSrc, style.backgroundPosition].join(" ");
  })));
  assert.equal(new Set(appearances).size, 2, "Silent Hunter and Skullsplitter should have distinct illustrations");
  await checkCoins(rewards, [["50s", "50 silver"]]);
  assert.ok(await dialog.evaluate(el => {
    const rect = el.getBoundingClientRect();
    return rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight;
  }), "reward details and their Close button should fit on a phone");
  const mapOpen = await map.boundingBox();
  assert.ok(Math.abs(mapBefore.height - mapOpen.height) < 0.5, "viewing quest rewards must preserve the map height");

  const dagger = rewards.getByRole("article", { name: "Silent Hunter", exact: true });
  const axe = rewards.getByRole("article", { name: "Skullsplitter", exact: true });
  await dagger.getByText("+7 Agility", { exact: true }).waitFor();
  await axe.getByText("+15 Strength", { exact: true }).waitFor();
  const first = await dagger.boundingBox(), second = await axe.boundingBox();
  assert.ok(first.y + first.height <= second.y + 1, "the two item cards should stack on a phone");
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1),
    "all item stats should fit the width of the mobile popup");
});

test("opening a hand-in shows complete reward choices side by side, and one Escape closes the popup", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  const rewards = await openHandInRewards(page, 679);
  const choices = rewards.getByRole("group", { name: "Choose one" });
  const dagger = choices.getByRole("article", { name: "Silent Hunter", exact: true });
  const axe = choices.getByRole("article", { name: "Skullsplitter", exact: true });
  await dagger.getByText("+7 Agility", { exact: true }).waitFor({ timeout: 5000 });
  await axe.getByText("+15 Strength", { exact: true }).waitFor();
  await axe.getByText("+4 Stamina", { exact: true }).waitFor();
  assert.match(await dagger.innerText(), /29\s*[-–]\s*54 Damage/i);
  assert.match(await dagger.innerText(), /Speed 1\.80/);
  assert.match(await axe.innerText(), /70\s*[-–]\s*105 Damage/i);
  assert.match(await axe.innerText(), /Speed 2\.90/);
  const first = await dagger.boundingBox(), second = await axe.boundingBox();
  assert.ok(Math.abs(first.y - second.y) < 2 && first.x + first.width <= second.x + 1,
    "both choices should be available in one row on desktop");
  assert.equal(await choices.getByRole("button").count(), 0, "stats should be readable as content without activating items");
  await page.keyboard.press("Escape");
  await rewards.waitFor({ state: "hidden" });
  assert.ok(await page.getByRole("button", { name: "Quest rewards", exact: true }).evaluate(el => el === document.activeElement));
});

test("an uncatalogued reward item still shows its item number and stack size", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.route("**/quests.json", async request => {
    const quests = await (await request.fetch()).json();
    quests.find(quest => quest.id === 679).rewardItems.push({ id: 999999, count: 3, choice: false });
    await request.fulfill({ json: quests });
  });
  const rewards = await openHandInRewards(page, 679);
  const guaranteed = rewards.getByRole("group", { name: "Guaranteed items" });
  await guaranteed.getByText("Item 999999", { exact: true }).waitFor();
  await guaranteed.getByText("×3", { exact: true }).waitFor();
  assert.equal(await guaranteed.locator("img").count(), 0, "an unknown item should not create a broken image");
  assert.equal(await guaranteed.getByRole("button").count(), 0);
});

test("a mount missing from the planner's item catalog shows its name, riding requirement and use effect", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  const rewards = await openHandInRewards(page, 96994);
  const horn = rewards.getByRole("article", { name: "Horn of the Black Wolf", exact: true });
  await horn.waitFor();
  assert.match(await horn.innerText(), /Requires\s+Wolf Riding/i);
  assert.match(await horn.innerText(), /summons and dismisses a rideable black wolf/i);
});

test("The Darkmoon Faire awards five tickets as currency", async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  const rewards = await openHandInRewards(page, 7905);
  const currency = rewards.getByRole("group", { name: "Currency", exact: true });
  await currency.getByText("Darkmoon Prize Ticket", { exact: true }).waitFor({ timeout: 5000 });
  await currency.getByText("×5", { exact: true }).waitFor();
  assert.equal(await rewards.getByRole("group", { name: "Guaranteed items" }).count(), 0);
  assert.equal(await rewards.getByRole("button", { name: /ticket/i }).count(), 0);
});

for (const [questId, name, effect] of [
  [5063, "Cap of the Scarlet Savant", /critical strike by 2\.0%/i],
  [5067, "Leggings of Arcana", /magical spells and effects by up to 27/i],
  [5068, "Breastplate of Bloodthirst", /chance to hit by 1\.0%/i],
]) {
  test(`Forever reward stats for ${name}`, async t => {
    const page = await browser.newPage();
    t.after(() => page.close());
    const rewards = await openHandInRewards(page, questId);
    const item = rewards.getByRole("article", { name, exact: true });
    await item.waitFor();
    const text = await item.innerText();
    assert.doesNotMatch(text, /Classic reference/i);
    assert.match(text, effect);
  });
}

test("a long set item's bonuses scroll with the rewards popup on a small screen", async t => {
  const page = await browser.newPage({ viewport: { width: 390, height: 520 }, reducedMotion: "reduce" });
  t.after(() => page.close());
  const rewards = await openHandInRewards(page, 9095);
  const robe = rewards.getByRole("article", { name: "Frostfire Robe", exact: true });
  await robe.getByText("138 Armor", { exact: true }).waitFor();
  const bonus = robe.getByText(/generate no threat/i);
  await bonus.waitFor();
  const dialog = page.getByRole("dialog", { name: "Quest hand-in rewards" });
  const bounds = await dialog.boundingBox();
  assert.ok((await bonus.boundingBox()).y >= bounds.y + bounds.height, "the last set bonus should require scrolling");
  await rewards.getByRole("button", { name: "Close", exact: true }).focus();
  await page.keyboard.press("End");
  await page.waitForFunction(line => {
    const box = line.getBoundingClientRect(), popup = line.closest("dialog").getBoundingClientRect();
    return box.top >= popup.top && box.bottom <= popup.bottom;
  }, await bonus.elementHandle(), { timeout: 5000 });
  assert.ok(await robe.evaluate(el => el.scrollHeight <= el.clientHeight + 1), "each item should use the popup's scrollbar");
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
});

test("buttons and the mouse wheel reach deep zone zoom with selectable pins aligned to the artwork", async t => {
  const page = await openGuide();
  t.after(() => page.close());
  await page.getByRole("tab", { name: /^Steps/ }).click();
  const rows = page.getByRole("region", { name: "Route steps" });
  await rows.getByRole("button", { name: guide.steps[1].title, exact: true }).click();
  const map = page.getByRole("img", { name: "Map of Stranglethorn Vale" });
  const zoom = page.getByRole("group", { name: "Map zoom" });
  const zoomIn = zoom.getByRole("button", { name: "Zoom in" });
  const level = zoom.locator(".map-zoom-level");
  const fittedWidth = (await map.boundingBox()).width;
  // The Forever zone spans 6,381.25 world yards. MapUtils allows a 533⅓-yard
  // terrain tile to occupy 920 pixels at maximum magnification.
  const expected = Math.round(100 * Math.max(6, 920 * 6381.25 / ((1600 / 3) * fittedWidth)));
  await zoomIn.click();
  assert.equal(await level.innerText(), "122%");
  for (let i = 0; i < 50 && await zoomIn.isEnabled(); i++) await zoomIn.click();
  const maximum = await level.innerText();
  assert.equal(maximum, `${expected}%`);
  assert.ok(await zoomIn.isDisabled(), "zoom-in should stop at the limit");

  await rows.getByRole("button", { name: guide.steps[2].title, exact: true }).click();
  const pin = map.locator('[data-step-id="finish"] circle');
  assert.ok(await pin.evaluate(circle => {
    const rect = circle.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    return hit?.closest("[data-step-id]") === circle.parentElement;
  }), "selecting a distant step should reveal its pin at maximum zoom");
  assert.equal(await level.innerText(), maximum);
  await zoom.getByRole("button", { name: "Reset zoom" }).click();
  assert.equal(await map.locator(".map-terrain-overlay").count(), 0);
  await rows.getByRole("button", { name: guide.steps[1].title, exact: true }).click();
  const before = await pin.boundingBox();
  const x = Math.round(before.x + before.width / 2);
  const y = Math.round(before.y + before.height / 2);
  const artwork = map.locator("image").first();
  const cursorPosition = () => artwork.evaluate((image, p) => {
    const r = image.getBoundingClientRect();
    return [(p.x - r.x) / r.width, (p.y - r.y) / r.height];
  }, { x, y });
  const beforeWheel = await cursorPosition();
  await page.mouse.move(x, y);
  await map.dispatchEvent("wheel", { deltaY: -3, deltaMode: 1, clientX: x, clientY: y });
  await zoom.getByText("122%", { exact: true }).waitFor();
  for (let i = 0; i < 50 && await zoomIn.isEnabled(); i++) await page.mouse.wheel(0, -600);
  await zoom.getByText(maximum, { exact: true }).waitFor({ timeout: 5000 });
  const tiles = map.locator(".map-terrain-overlay image");
  assert.ok(await tiles.count() > 0, "Stranglethorn Vale should show original terrain when zoomed in");
  await tiles.evaluateAll(images => Promise.all(images.map(tile => {
    const image = new Image();
    image.src = tile.getAttribute("href");
    return image.decode();
  })));

  const after = await pin.boundingBox();
  assert.ok(Math.abs(after.width - before.width) < 1, "the pin should retain its screen size");
  const afterWheel = await cursorPosition();
  assert.ok(beforeWheel.every((value, axis) => Math.abs(value - afterWheel[axis]) < 0.0001),
    "the map coordinate under the wheel cursor should stay fixed");
  const artworkPosition = await artwork.evaluate((image, step) => {
    const r = image.getBoundingClientRect();
    return { x: r.x + r.width * step.x / 100, y: r.y + r.height * step.y / 100 };
  }, guide.steps[2]);
  assert.ok(Math.abs(after.x + after.width / 2 - artworkPosition.x) < 1 &&
    Math.abs(after.y + after.height / 2 - artworkPosition.y) < 1,
  "the Booty Bay pin should stay at (27.1%, 77.4%) on the zoomed artwork");
  await map.locator('[data-step-id="finish"]').click();
  assert.equal(await page.getByRole("slider", { name: "Route step" }).inputValue(), "2");
});

test("the atlas can zoom past continent scale over a zone and open its map from the pin", async t => {
  const page = await openGuide();
  t.after(() => page.close());
  await page.getByRole("tab", { name: /^Steps/ }).click();
  await page.getByRole("radio", { name: "Atlas" }).click();
  const atlas = page.getByRole("img", { name: "Route map of Azeroth" });
  const circle = atlas.locator(".map-pin[data-zone-id='3'] circle");
  const before = await circle.boundingBox();
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  for (let i = 0; i < 16; i++) await page.mouse.wheel(0, -100);
  await page.waitForFunction(() => Number.parseInt(document.querySelector(".map-zoom-level").textContent) > 1200);
  const after = await circle.boundingBox(), canvas = await atlas.boundingBox();
  const x = after.x + after.width / 2, y = after.y + after.height / 2;
  assert.ok(x >= canvas.x && x <= canvas.x + canvas.width && y >= canvas.y && y <= canvas.y + canvas.height);
  await page.mouse.click(x, y);
  await page.getByRole("img", { name: "Map of Badlands" }).waitFor();
});

test("a regenerated guide with the same number of steps opens replay at its own start", async () => {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  try {
    const page = await openGuide(context);
    await page.getByRole("tab", { name: /^Steps/ }).click();
    await page.getByRole("button", { name: "Next", exact: true }).click();
    const cursor = page.getByRole("slider", { name: "Route step" });
    assert.equal(await cursor.inputValue(), "1");
    const writer = await page.context().newPage();
    await writer.goto(server.resolvedUrls.local[0]);
    const storeGuide = g => localStorage.setItem("questrelay.v1.guides", JSON.stringify([g]));
    const renamed = { ...guide, name: "Renamed route" };
    await writer.evaluate(storeGuide, renamed);
    await page.getByRole("heading", { name: renamed.name }).waitFor();
    assert.equal(await cursor.inputValue(), "1");
    const regenerated = { ...renamed, name: "Regenerated route", routeRevision: "replacement", steps: [...guide.steps].reverse() };
    await writer.evaluate(storeGuide, regenerated);
    await page.getByRole("heading", { name: regenerated.name }).waitFor();
    assert.equal(await cursor.inputValue(), "0");
    assert.match(await page.locator(".replay-position").innerText(), /Route note/);
  } finally { await context.close(); }
});
