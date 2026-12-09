// Use the planner's corrected objective types, including conversations stored
// as creature credit in the raw quest table.
import { readFile } from "node:fs/promises";
import { loadOfflinePlanner } from "./offline-planner.mjs";

const server = await loadOfflinePlanner();
try {
  globalThis.fetch = async url => new Response(await readFile(new URL("../public/data/forever/" + String(url).split("/").at(-1), import.meta.url)));
  const { loadDataset } = await server.ssrLoadModule("/src/core/data.ts");
  const { objectiveMarkerTargets, objectiveMarkerItemDrops } = await server.ssrLoadModule("/src/core/objectiveMarkerTargets.ts");
  const world = await loadDataset();
  const rows = objectiveMarkerTargets(world);
  const itemDrops = objectiveMarkerItemDrops(world.items);
  const npcs = new Set(Object.values(itemDrops).flat());
  const lines = ["-- Generated from planner objectives and loot sources by scripts/objective-marker-targets.mjs.",
    "QuestRelay.ObjectiveMarkerTargets = {"];
  for (const [quest, entries] of Object.entries(rows)) {
    const fields = Object.entries(entries).map(([index, row]) => {
      const zones = Object.entries(row.dropsByZone ?? {}).map(([zone, drops]) => {
        for (const npc of drops) npcs.add(npc);
        return `[${zone}]={${drops.join(",")}}`;
      });
      const ids = row.kill ? `kill=${row.kill}` : `item=${row.item},drops={${zones.join(",")}}`;
      const text = row.text ? `text=${JSON.stringify(row.text)},` : "";
      return `[${index}]={name=${JSON.stringify(row.name)},${text}${ids}}`;
    });
    lines.push(`  [${quest}]={${fields.join(",")}},`);
  }
  lines.push("}", "QuestRelay.ObjectiveMarkerItemDrops = {");
  for (const [item, drops] of Object.entries(itemDrops)) lines.push(`  [${item}]={${drops.join(",")}},`);
  lines.push("}", "QuestRelay.ObjectiveMarkerNames = {");
  for (const id of [...npcs].sort((a, b) => a - b)) {
    const name = world.npcs[id]?.name;
    if (name) lines.push(`  [${id}]=${JSON.stringify(name)},`);
  }
  process.stdout.write([...lines, "}", ""].join("\n"));
} finally {
  await server.close();
}
