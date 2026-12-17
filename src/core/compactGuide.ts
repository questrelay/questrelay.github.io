// Import older QRZ3 strings. Each step can reference an earlier action
// and a table of distinct paths after the rows (1-based indices).
// Keep in sync with expandGuideRows in Commands.lua.
const walkFields = [24, 25];
const instructionFields = [8, 9, 16]; // title, details, objective labels
const names = [[3, "\x01"], [7, "\x02"], [14, "\x03"]] as const; // zone, quest, NPC

function followingId(id: string) {
  return /^s\d{1,9}$/.test(id) ? "s" + (Number(id.slice(1)) + 1) : "";
}

function invalid(): never { throw new Error("Damaged compact guide."); }

function unpackPath(line: string) {
  if (!/^(1414|1415|2521):/.test(line)) invalid();
  const last = [0, 0];
  const points: string[] = [];
  let n = 0, shift = 0, axis = 0;
  for (let i = 5; i < line.length; i++) {
    const digit = line.charCodeAt(i) - 48;
    if (digit < 0 || digit > 63 || shift > 15 || points.length >= 2048) invalid();
    n += (digit & 31) << shift;
    if (digit >= 32) { shift += 5; continue; }
    last[axis] += n % 2 ? -(n + 1) / 2 : n / 2;
    if (last[axis] < 0 || last[axis] > 100000) invalid();
    if (axis === 1) points.push(last.join(","));
    axis = 1 - axis;
    n = shift = 0;
  }
  if (shift || axis || points.length < 2) invalid();
  return line.slice(0,5) + points.join(";");
}

export function expandGuideRows(text: string, budget: number): string {
  const [header, ...rows] = text.split("\n");
  const count = Number(header.split("~")[4]);
  if (!Number.isInteger(count) || count < 1 || count > rows.length || rows.length > 3 * count) invalid();
  const paths = rows.splice(count).map(unpackPath);
  let nextId = "";
  budget -= header.length;
  for (const [i, row] of rows.entries()) {
    const fields = row.split("~");
    const id = fields[0] || nextId;
    if (!id) invalid();
    nextId = followingId(id);
    if (fields.length === 2) {
      const ref = Number(fields[1]);
      if (!Number.isInteger(ref) || ref < 1 || ref > i) invalid();
      const previous = rows[ref - 1];
      rows[i] = id + previous.slice(previous.indexOf("~"));
    } else {
      if (fields.length < 10) invalid();
      fields[0] = id;
      for (const target of instructionFields) {
        if (!fields[target]) continue;
        for (const [source, token] of names) {
          if (!fields[target].includes(token)) continue;
          const name = fields[source];
          if (!name || /[\x01-\x03]/.test(name)) invalid();
          fields[target] = fields[target].replace(token, () => name);
          if (fields[target].includes(token)) invalid();
        }
      }
      for (const field of walkFields) {
        if (fields[field]) fields[field] = paths[Number(fields[field]) - 1] ?? invalid();
      }
      rows[i] = fields.join("~");
    }
    budget -= rows[i].length + 1;
    if (budget < 0) invalid();
  }
  return [header, ...rows].join("\n");
}
