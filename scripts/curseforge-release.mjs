import { execFileSync } from "node:child_process";
import { appendFile, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const api = "https://wow.curseforge.com/api";
const project = 1855798;
const forever = { name: "1.60.1", type: 88568, interface: "16001" };

export function releaseInfo(version, tag = "") {
  const match = /^(\d+\.\d+\.\d+)(?:-(alpha|beta)\.\d+)?$/.exec(version);
  if (!match) throw new Error(`Invalid addon version ${version}.`);
  if (tag && tag !== `addon-v${version}`) {
    throw new Error(`Tag ${tag} does not match addon version ${version}.`);
  }
  return { fileName: `QuestRelay-${version}-Forever.zip`, channel: match[2] || "release" };
}

async function prepare(directory, tag) {
  const toc = await readFile("addon/QuestRelay_Guide/QuestRelay_Guide.toc", "utf8");
  const interfaces = /^## Interface:[ \t]*(.+)$/m.exec(toc)?.[1].split(",").map(id => id.trim());
  if (!interfaces?.includes(forever.interface)) throw new Error("The addon TOC must support WoW Forever.");
  const version = /^## Version:[ \t]*(\S+)/m.exec(toc)?.[1];
  const { fileName } = releaseInfo(version, tag);
  // For a lightweight tag Git returns the tagged commit's message. Annotated tags carry release notes.
  const notesCommand = tag
    ? ["for-each-ref", "--format=%(contents:subject)%0a%0a%(contents:body)", `refs/tags/${tag}`]
    : ["log", "-1", "--format=%s"];
  const changelog = execFileSync("git", notesCommand, { encoding: "utf8" }).trim();
  if (!changelog) throw new Error("The addon release tag has no release notes.");
  const args = ["scripts/package-addon.py", "--curseforge", join(directory, fileName)];
  execFileSync("python", args, { stdio: "inherit" });
  execFileSync("python", [...args, "--check"], { stdio: "inherit" });
  await writeFile(join(directory, "release.json"), JSON.stringify({ version, changelog }));
}

export async function submit({ version, changelog, zip, token, tag = "", publish = false, request = fetch }) {
  if (publish && !tag) throw new Error("Publishing requires an addon release tag.");
  const { fileName, channel } = releaseInfo(version, tag);
  if (!token) throw new Error("Missing CurseForge release token.");
  if (!changelog?.trim() || !zip?.size) throw new Error("The release requires a ZIP and changelog.");
  const options = { headers: { "X-Api-Token": token, Accept: "application/json" }, redirect: "error" };
  const lookup = await request(`${api}/game/versions`, { ...options, signal: AbortSignal.timeout(30_000) });
  if (!lookup.ok) throw new Error(`CurseForge version lookup returned HTTP ${lookup.status}.`);
  const matches = (await lookup.json()).filter(v => v.name === forever.name && v.gameVersionTypeID === forever.type);
  if (matches.length !== 1 || !Number.isSafeInteger(matches[0].id)) {
    throw new Error(`Expected one CurseForge game version for WoW Forever ${forever.name}.`);
  }
  const metadata = {
    displayName: `Quest Relay ${version}`,
    changelog, changelogType: "markdown", releaseType: channel, gameVersions: [matches[0].id],
  };
  const form = new FormData();
  form.set("metadata", JSON.stringify(metadata));
  form.set("file", zip, fileName);
  if (!publish) return `Preview verified ${fileName} for WoW Forever ${forever.name} (game version ID ${matches[0].id}).`;
  const response = await request(`${api}/projects/${project}/upload-file`, {
    ...options, method: "POST", body: form, signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) throw new Error(`CurseForge upload returned HTTP ${response.status}.`);
  const { id } = await response.json();
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error("CurseForge did not return a valid file ID.");
  return `CurseForge accepted ${fileName} as ${channel}. File ID ${id}.`;
}

if (import.meta.main) {
  const [command, directory, tag = ""] = process.argv.slice(2);
  if (!directory || !["prepare", "preview", "publish"].includes(command)) {
    throw new Error("Usage: curseforge-release.mjs <prepare|preview|publish> <directory> [addon-tag]");
  }
  if (command === "prepare") {
    await prepare(directory, tag);
  } else {
    const release = JSON.parse(await readFile(join(directory, "release.json"), "utf8"));
    const { fileName } = releaseInfo(release.version, tag);
    const zip = new Blob([await readFile(join(directory, fileName))], { type: "application/zip" });
    const message = await submit({ ...release, tag, zip, publish: command === "publish", token: process.env.CURSEFORGE_TOKEN });
    console.log(message);
    if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, message + "\n");
  }
}
