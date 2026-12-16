// Add certified, directed quest and taxi-station legs to the geometric mask produced
// by mount-terrain.py. Reuse the planner's actual path and floor selection.
// node scripts/mount-stations.mjs path/to/mask.bin public/data/forever
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { deflateSync, inflateSync } from "node:zlib";
import { loadOfflinePlanner } from "./offline-planner.mjs";

const [maskPath, directory] = process.argv.slice(2);
const server = await loadOfflinePlanner();
const readJSON = async (name) => JSON.parse(await readFile(join(directory, name + ".json"), "utf8"));
const buffer = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
try {
  const { TerrainRouter } = await server.ssrLoadModule("/src/core/terrain.ts");
  const { GroundMountTerrain, mountRuns } = await server.ssrLoadModule("/src/core/groundMountTerrain.ts");
  const { floorKey } = await server.ssrLoadModule("/src/core/terrainSearch.ts");
  const { CELL_YARDS } = await server.ssrLoadModule("/src/core/terrainGraph.ts");
  const base = await readFile(maskPath),
    graph = await readFile(join(directory, "terrain.bin"));
  assert.equal(base.subarray(0, 4).toString(), "QRM3");
  const mask = new GroundMountTerrain(buffer(base));
  // Offline sampling follows the same directed gate route and floor choices
  // that a generated guide draws. No candidate paths are expanded in workers.
  class MountSampler extends TerrainRouter {
    locate(point) {
      return this.ends(point, point)?.a;
    }

    eligibleYards(start, end) {
      if (!this.index.canReach(start.tile.map, start.area, end.area) || this.straight(start, end)) return [0, 0];
      const walk = this.search.walk(start, end, true);
      const floors = walk && this.search.path(start, end, walk);
      if (!floors) return [0, 0];
      const { longest, prefix } = mountRuns(floors, mask);
      return [longest, prefix].map(({ cost }) => Math.min(65535, Math.floor((cost * CELL_YARDS) / 10)));
    }
  }
  const terrain = new MountSampler(
    buffer(graph),
    new Map((await readJSON("zones")).map((z) => [z.id, z])),
    mask,
  );
  const points = new Map();
  function gather(values) {
    if (!values || typeof values !== "object") return;
    if (values.zone && Number.isFinite(values.x) && Number.isFinite(values.y)) {
      let zone = points.get(values.zone);
      if (!zone) {
        zone = new Map();
        points.set(values.zone, zone);
      }
      zone.set([values.x, values.y, values.z].join("/"), values);
    }
    for (const child of Object.values(values)) gather(child);
  }
  const quests = await readJSON("quests");
  gather(quests);
  for (const file of [
    "npcs",
    "objects",
    "items",
    "dungeons",
    "repeatables",
    "mobReputation",
    "inns",
    "flight",
  ])
    gather(await readJSON(file));
  // A pair of directed certificates is keyed by the two exact sampled floors.
  // Keep pairs that fail the proof in this map during construction as well,
  // so shared quest contacts and common objectives never repeat the search.
  const groups = new Map();
  function consider(a, b) {
    if (!a || !b || a.tile.map !== b.tile.map) return;
    const first = floorKey(a), second = floorKey(b);
    if (first === second) return;
    const [start, end, startId, endId] = first < second ? [a, b, first, second] : [b, a, second, first];
    let entries = groups.get(startId);
    if (!entries) groups.set(startId, (entries = new Map()));
    if (entries.has(endId)) return;
    entries.set(endId, [terrain.eligibleYards(start, end), terrain.eligibleYards(end, start)]);
  }
  const stations = new Set();
  for (const station of (await readJSON("flight")).points) {
    const floor = terrain.locate(station);
    if (!floor || stations.has(floorKey(floor))) continue;
    stations.add(floorKey(floor));
    for (const p of points.get(station.zone)?.values() ?? []) consider(floor, terrain.locate(p));
  }

  // These are actual transitions within a quest. Alternative sources serving
  // the same objective are choices, rather than successive destinations.
  const located = (p) => p?.zone && Number.isFinite(p.x) && Number.isFinite(p.y);
  const contact = (p) => p ? [p, ...(p.locations ?? [])] : [];
  const floors = (choices) => choices.filter(located).map((p) => terrain.locate(p)).filter(Boolean);
  const byId = new Map(quests.map((q) => [q.id, q]));
  for (const quest of quests) {
    const pickup = floors(contact(quest.start));
    const stops = [pickup, ...quest.objectives.map((o) => floors(o.locations ?? [])), floors(contact(quest.end))];
    for (const previous of [...quest.preAll, ...quest.preAny]) {
      for (const turnin of floors(contact(byId.get(previous)?.end))) {
        for (const next of pickup) consider(turnin, next);
      }
    }
    for (let i = 0; i < stops.length; i++) {
      for (let j = i + 1; j < stops.length; j++) {
        for (const from of stops[i]) for (const to of stops[j]) consider(from, to);
      }
    }
  }

  const sections = [];
  let directed = 0;
  for (const [id, entries] of groups) {
    const useful = [...entries].filter(([, [out, back]]) => Math.max(out[0], back[0]) > 63).sort((a, b) => a[0] - b[0]);
    if (!useful.length) continue;
    const block = Buffer.alloc(6 + 12 * useful.length);
    block.writeUInt32LE(id, 0);
    block.writeUInt16LE(useful.length, 4);
    useful.forEach(([dest, [out, back]], i) => {
      const at = 6 + 12 * i;
      block.writeUInt32LE(dest, at);
      block.writeUInt16LE(out[0], at + 4);
      block.writeUInt16LE(back[0], at + 6);
      block.writeUInt16LE(out[1], at + 8);
      block.writeUInt16LE(back[1], at + 10);
    });
    sections.push({ id, block });
    directed += useful.length * 2;
  }
  const num = Buffer.alloc(2);
  num.writeUInt16LE(sections.length);
  const packed = deflateSync(
    Buffer.concat([
      inflateSync(base.subarray(4)),
      createHash("sha256").update(graph).digest(),
      num,
      ...sections.sort((a, b) => a.id - b.id).map((s) => s.block),
    ]),
    { level: 9 },
  );
  const output = Buffer.concat([Buffer.from("QRM5"), packed]);
  await writeFile(resolve(directory, "ground-mounts.bin"), output);
  console.log(`${sections.length} floor groups, ${directed} directions, ${output.length} total packed bytes`);
} finally {
  await server.close();
}
