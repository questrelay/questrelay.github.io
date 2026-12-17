import type { AddonStatus, Dataset, Guide, GuideProgress } from "./types";
import type { QuestItemRequirements } from "./questItems";
import { DATA_ADDON_TOC, addonClipboard, crlf, guideToLua } from "./addon";
import { prepareAddonGuides } from "./addonWalks";

export function isDesktop(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function confirmAction(message: string): Promise<boolean> {
  try {
    // The desktop dialog plugin replaces the browser's boolean with a Promise.
    return (await window.confirm(message)) === true;
  } catch {
    return false;
  }
}

async function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke: tauriInvoke } = await import("@tauri-apps/api/core");
  return tauriInvoke<T>(command, args);
}

export async function pickWowFolder(current?: string): Promise<string | null> {
  if (!isDesktop()) return null;
  const { open } = await import("@tauri-apps/plugin-dialog");
  const selected = await open({ directory: true, multiple: false, title: "Choose your World of Warcraft folder", defaultPath: current || undefined });
  return typeof selected === "string" ? selected : null;
}

export async function detectWowFolder(): Promise<string | null> {
  if (!isDesktop()) return null;
  try {
    return await invoke<string | null>("detect_wow_folder");
  } catch {
    return null;
  }
}

export async function addonStatus(wowDir?: string): Promise<AddonStatus> {
  if (!isDesktop()) {
    return {
      found: false,
      wowDir: null,
      client: null,
      addonInstalled: false,
      dataWrittenAt: null,
      profileFound: false,
      profilePath: null,
      message: "Addon installation is available in the desktop app. In the browser, use the guide import string or download the data addon.",
    };
  }
  return invoke<AddonStatus>("addon_status", { wowDir: wowDir ?? null });
}

export async function copyAddonGuide(guide: Guide, dataset: Dataset, progress?: GuideProgress) {
  const copies = prepareAddonGuides([guide], dataset).then(([prepared]) => addonClipboard(prepared, progress));
  const clipboard = navigator.clipboard;
  // Reserve the clipboard while the click still has user activation in WebKit.
  if (typeof ClipboardItem !== "undefined" && clipboard.write) {
    const contents = copies.then(({ text }) => new Blob([text], { type: "text/plain" }));
    await clipboard.write([new ClipboardItem({ "text/plain": contents })]);
  } else {
    await clipboard.writeText((await copies).text);
  }
  const { text, full } = await copies;
  if (full) return { game: text, full };
}

// Automatic progress sync and explicit writes may overlap while preparing terrain.
// Finish each disk write before the next snapshot can replace it.
let pendingAddonWrite = Promise.resolve();
type InstallResult = { installed: boolean; path: string | null; message: string };

export function installAddon(guides: Guide[], activeId: string | null, progress: Record<string, GuideProgress>,
  wowDir?: string, questItems?: QuestItemRequirements, dataset?: Dataset | null): Promise<InstallResult> {
  const write = pendingAddonWrite.then(async () => {
    const prepared = dataset ? await prepareAddonGuides(guides, dataset) : guides;
    const lua = guideToLua(prepared, activeId, progress, questItems);
    if (isDesktop()) return invoke<InstallResult>("install_addon", { wowDir: wowDir ?? null, lua });
    downloadText("Guides.lua", lua, "text/plain");
    downloadText("QuestRelay_Data.toc", crlf(DATA_ADDON_TOC), "text/plain");
    return {
      installed: false,
      path: null,
      message: "Downloaded the data addon files. Put QuestRelay_Data in Interface/AddOns, and install QuestRelay_Guide from the addon folder.",
    };
  });
  pendingAddonWrite = write.then(() => {}, () => {});
  return write;
}

export async function installGuideAddonFiles(wowDir?: string): Promise<{ installed: boolean; path: string | null; message: string }> {
  if (!isDesktop()) {
    downloadAddonZip();
    return { installed: false, path: null, message: "Downloaded the addon zip. Extract QuestRelay_Guide and QuestRelay_Data into Interface/AddOns." };
  }
  return invoke("install_addon_files", { wowDir: wowDir ?? null });
}

export function downloadAddonZip(): void {
  const link = document.createElement("a");
  link.href = `${import.meta.env.BASE_URL}addon/QuestRelay_Addon.zip`;
  link.download = "QuestRelay_Addon.zip";
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export async function readProfile(wowDir?: string): Promise<string | null> {
  if (!isDesktop()) return null;
  return invoke<string | null>("read_profile", { wowDir: wowDir ?? null });
}

export async function openPath(path: string): Promise<void> {
  if (!isDesktop()) return;
  const { openPath: open } = await import("@tauri-apps/plugin-opener");
  await open(path);
}

export async function saveTextFile(defaultName: string, contents: string, filters?: { name: string; extensions: string[] }[]): Promise<boolean> {
  if (!isDesktop()) {
    downloadText(defaultName, contents, "application/json");
    return true;
  }
  const { save } = await import("@tauri-apps/plugin-dialog");
  const path = await save({ defaultPath: defaultName, filters });
  if (!path) return false;
  await invoke("write_text_file", { path, contents });
  return true;
}

export async function pickTextFile(filters?: { name: string; extensions: string[] }[]): Promise<string | null> {
  if (!isDesktop()) return pickTextFileWeb(filters);
  const { open } = await import("@tauri-apps/plugin-dialog");
  const path = await open({ multiple: false, filters });
  if (typeof path !== "string") return null;
  return invoke<string>("read_text_file", { path });
}

export function downloadText(filename: string, text: string, mime = "text/plain"): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function pickTextFileWeb(filters?: { name: string; extensions: string[] }[]): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    if (filters?.[0]?.extensions?.length) input.accept = filters[0].extensions.map((e) => `.${e}`).join(",");
    input.oncancel = () => resolve(null);
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(null);
        return;
      }
      file.text().then(resolve, reject);
    };
    input.click();
  });
}

