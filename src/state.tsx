import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { addonStatus as fetchAddonStatus, installAddon as writeAddon, isDesktop, readProfile, saveTextFile, pickTextFile } from "./core/desktop";
import { loadDataset } from "./core/data";
import { routeTimerExpired } from "./core/questTimers";
import { applyProfile, createProgress, defaultSettings, latestSnapshot, makeId, olderThanGuideProgress, progressAfterRegeneration, progressFraction, retainBreadcrumbHistory } from "./core/guide";
import { changeLibrary, readLibrary, withLibraryLock, type GuideLibrary } from "./core/libraryTransactions";
import { questItemRequirements } from "./core/questItems";
import { GUIDE_ADDON_VERSION, parseProfile } from "./core/addon";
import { characterRoster, resolveCharacterNames, snapshotKey, type JourneySection, type RosterEntry } from "./core/characterRoster";
import { addsSurname, isPlayerGuid, sameCharacterName } from "./core/characterName";
import { characterLocationKey, compatibleCharacters, lastCharacterLocation, recordCharacterLocation, sameCharacterIdentity, type CharacterLocations } from "./core/characterLocations";

import {
  loadActiveGuideId,
  loadCharacterLocations,
  loadGuides,
  loadLibraryEpoch,
  loadOtherProfiles,
  loadProfile,
  loadProgressMap,
  loadSettings,
  saveCharacterLocations,
  persistBackup,
  saveProfile,
  saveSettings,
  storageKeys,
  type Backup,
} from "./core/storage";
import type { AddonStatus, AppSettings, CharacterProfile, Dataset, Guide, GuideProgress } from "./core/types";

export type Route =
  | { page: "setup" }
  | { page: "welcome" }
  | { page: "journey"; id?: string; section: JourneySection }
  | { page: "character"; key: string }
  | { page: "new" }
  | { page: "regenerate"; id: string }
  | { page: "guides" }
  | { page: "guide"; id: string }
  | { page: "reputation" }
  | { page: "addon" }
  | { page: "settings" };

interface Toast {
  id: number;
  message: string;
  tone: "info" | "success" | "error";
}

interface AppContextValue {
  dataset: Dataset | null;
  dataLoading: boolean;
  dataProgress: number;
  dataError: string | null;
  settings: AppSettings;
  setSettings: (next: AppSettings) => Promise<boolean>;
  guides: Guide[];
  roster: RosterEntry[];
  restoreBackup: (backup: Backup) => Promise<boolean>;
  activeId: string | null;
  setActiveId: (id: string | null) => Promise<boolean>;
  activeGuide: Guide | null;
  progressMap: Record<string, GuideProgress>;
  activeProgress: GuideProgress | null;
  updateProgress: (guideId: string, updater: (progress: GuideProgress) => GuideProgress) => void;
  profile: CharacterProfile | null;
  setProfile: (profile: CharacterProfile, options?: { silent?: boolean }) => Promise<{ character: CharacterProfile; saved: boolean } | null>;
  characterLocation: (character: CharacterProfile) => string | undefined;
  savedCharacterLocations: CharacterLocations;
  addon: AddonStatus | null;
  addonBusy: boolean;
  refreshAddon: () => Promise<void>;
  syncAddon: () => Promise<void>;
  syncProfile: (options?: { silent?: boolean }) => Promise<CharacterProfile | null>;
  route: Route;
  navigate: (path: string) => void;
  /** Asked before leaving a page with unsaved work. Return false to stay. */
  setNavigationGuard: (guard: (() => Promise<boolean>) | null) => void;
  toasts: Toast[];
  notify: (message: string, tone?: Toast["tone"]) => void;
  dismissToast: (id: number) => void;
  addGuide: (guide: Guide, origin: "generated" | "copy") => Promise<boolean>;
  saveEditedCopy: (source: Guide, draft: Guide, epoch: string | null, atStart: GuideProgress, structural: boolean) => Promise<Guide | null>;
  removeGuide: (id: string) => Promise<boolean>;
  libraryEpoch: string | null;
  replaceGuide: (original: Guide, next: Guide, originalEpoch: string | null, profileAtStart: CharacterProfile | null) => Promise<Guide | null>;
  exportGuideFile: (guide: Guide) => Promise<void>;
  importGuideFile: () => Promise<Guide | null>;
  importAddonRoute: (text: string) => Promise<Guide>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [settings, setSettingsState] = useState<AppSettings>(() => loadSettings(defaultSettings()));
  const [libraryEpoch, setLibraryEpoch] = useState(loadLibraryEpoch);
  const [savedGuides, setGuidesState] = useState<Guide[]>(() => loadGuides());
  const [activeId, setActiveIdState] = useState<string | null>(() => loadActiveGuideId());
  const [progressMap, setProgressMapState] = useState<Record<string, GuideProgress>>(() => loadProgressMap());
  const [savedProfile, setProfileState] = useState<CharacterProfile | null>(() => loadProfile());
  const [savedOthers, setOtherProfiles] = useState(loadOtherProfiles);
  const { guides, profile, otherProfiles } = useMemo(() => resolveCharacterNames(savedGuides, savedProfile, savedOthers),
    [savedGuides, savedProfile, savedOthers]);
  const roster = useMemo(() => characterRoster(guides, profile ? [profile, ...otherProfiles] : otherProfiles, activeId, progressMap),
    [guides, profile, otherProfiles, activeId, progressMap]);
  const [savedCharacterLocations, setCharacterLocationsState] = useState(loadCharacterLocations);
  const [dataset, setDataset] = useState<Dataset | null>(null);
  const [dataLoading, setDataLoading] = useState(true);
  const [dataProgress, setDataProgress] = useState(0);
  const [dataError, setDataError] = useState<string | null>(null);
  const [addon, setAddon] = useState<AddonStatus | null>(null);
  const [addonBusy, setAddonBusy] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [requestedRoute, setRoute] = useState(() => parseRoute(canonicalRouteHash()));
  const route: Route = requestedRoute ?? { page: roster.length ? "guides" : "welcome" };
  const navigationGuard = useRef<(() => Promise<boolean>) | null>(null);
  const pendingNavigation = useRef<Promise<boolean> | null>(null);
  const navigationAttempt = useRef(0);
  const lastHash = useRef(typeof window === "undefined" ? "" : window.location.hash);
  const historyIndex = useRef(0);
  const toastId = useRef(0);
  const lastProfile = useRef<{ dir: string; raw: string; parsed: CharacterProfile } | null>(null);
  const profileRequest = useRef(0);
  const explicitProfileRead = useRef(false);
  const lastFollowedProfile = useRef(activeId ? profile : null);

  // Older guides can supply a location even if the character hasn't synced since the upgrade.
  const knownLocations = useMemo(() => dataset
    ? guides.reduce((known, guide) => recordCharacterLocation(known, guide.character, dataset), savedCharacterLocations)
    : savedCharacterLocations, [dataset, guides, savedCharacterLocations]);
  const characterLocation = (character: CharacterProfile) =>
    dataset ? lastCharacterLocation(knownLocations, character, dataset) : undefined;

  const dismissToast = useCallback((id: number) => {
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback((message: string, tone: Toast["tone"] = "info") => {
    const id = ++toastId.current;
    setToasts((list) => [...list, { id, message, tone }]);
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), 4200);
  }, []);

  const setNavigationGuard = useCallback((guard: (() => Promise<boolean>) | null) => {
    navigationGuard.current = guard;
    pendingNavigation.current = null;
  }, []);

  const changeRoute = useCallback(async (target: string, fromHistory: boolean) => {
    const attempt = ++navigationAttempt.current;
    const guard = navigationGuard.current;
    if (target !== lastHash.current && guard) {
      const decision = pendingNavigation.current ??= guard();
      const allowed = await decision;
      if (pendingNavigation.current === decision) pendingNavigation.current = null;
      if (attempt !== navigationAttempt.current) return;
      if (!allowed || guard !== navigationGuard.current) {
        if (window.location.hash !== lastHash.current) {
          const targetIndex = window.history.state?.questRelayIndex;
          if (typeof targetIndex === "number" && targetIndex !== historyIndex.current) {
            window.history.go(historyIndex.current - targetIndex);
          } else {
            window.history.replaceState({ questRelayIndex: historyIndex.current }, "", lastHash.current || "#/");
          }
        }
        return;
      }
    }

    if (fromHistory || window.location.hash === target) {
      // Back/Forward already moved the address bar. Tag new hash links so a declined Back can be undone.
      if (window.location.hash !== target || target === lastHash.current) return;
      historyIndex.current = window.history.state?.questRelayIndex ?? historyIndex.current + 1;
      window.history.replaceState({ ...window.history.state, questRelayIndex: historyIndex.current }, "", canonicalRouteHash(target) || window.location.href);
    } else {
      historyIndex.current = (window.history.state?.questRelayIndex ?? historyIndex.current) + 1;
      window.history.pushState({ questRelayIndex: historyIndex.current }, "", canonicalRouteHash(target));
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
    lastHash.current = window.location.hash;
    setRoute(parseRoute(lastHash.current));
  }, []);

  useEffect(() => {
    historyIndex.current = window.history.state?.questRelayIndex ?? historyIndex.current;
    lastHash.current = canonicalRouteHash();
    window.history.replaceState({ ...window.history.state, questRelayIndex: historyIndex.current }, "", lastHash.current || window.location.href);
    const onHash = () => { void changeRoute(window.location.hash, true); };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [changeRoute]);

  const navigate = useCallback((path: string) => {
    const target = path.startsWith("#") ? path : `#/${path.replace(/^\/+/, "")}`;
    void changeRoute(new URL(target, window.location.href).hash, false);
  }, [changeRoute]);

  useEffect(() => {
    let cancelled = false;
    setDataLoading(true);
    loadDataset((fraction) => {
      if (!cancelled) setDataProgress(fraction);
    })
      .then((data) => {
        if (!cancelled) {
          setDataset(data);
          if (!data.terrain) notify("Outdoor terrain could not be loaded. Walking times are estimates. Reopen Quest Relay to retry.", "info");
          setDataLoading(false);
          setDataProgress(1);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setDataError(String(error));
          setDataLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [notify]);

  // Restore replaces the whole snapshot, including settings and character data.
  // Queue these writes under the same lock, and discard an edit from before a restore.
  const saveField = useCallback((write: () => void, recover: () => void, label: string) => {
    return withLibraryLock(() => {
      if (loadLibraryEpoch() !== libraryEpoch) {
        recover();
        return false;
      }
      write();
      return true;
    }).catch(() => {
      recover();
      notify(`Could not save ${label}. Local storage may be full or unavailable.`, "error");
      return false;
    });
  }, [libraryEpoch, notify]);

  const setSettings = useCallback((next: AppSettings) => {
    const changes = Object.fromEntries(Object.entries(next).filter(([key, value]) => settings[key as keyof AppSettings] !== value));
    setSettingsState(next);
    return saveField(() => {
      const merged = { ...loadSettings(defaultSettings()), ...changes };
      saveSettings(merged);
      setSettingsState(displayed => displayed === next ? merged : displayed);
    }, () => setSettingsState(loadSettings(defaultSettings())), "settings");
  }, [saveField, settings]);

  useEffect(() => {
    if (!dataset || !profile) return;
    saveField(() => {
      const saved = loadCharacterLocations();
      const next = recordCharacterLocation(saved, profile, dataset);
      if (next !== saved) {
        saveCharacterLocations(next);
        setCharacterLocationsState(next);
      }
    }, () => setCharacterLocationsState(loadCharacterLocations()), "the character location");
  }, [dataset, profile, saveField]);

  const applyLibrary = useCallback(({ guides, active, progress }: GuideLibrary) => {
    setGuidesState(guides);
    setActiveIdState(active);
    setProgressMapState(progress);
  }, []);

  const applyStoredBackupFields = useCallback(() => {
    const restored = loadProfile();
    // A backup stores the player's explicit active guide, which can belong to
    // a different character than the last synced profile.
    lastFollowedProfile.current = restored;
    setProfileState(restored);
    setOtherProfiles(loadOtherProfiles());
    setSettingsState(loadSettings(defaultSettings()));
    setCharacterLocationsState(loadCharacterLocations());
  }, []);

  useEffect(() => {
    const keys = storageKeys();
    let cancelled = false;
    let timer: number | undefined;
    const fields = new Set<string | null>();
    const refresh = (key: string | null) => {
      fields.add(key);
      if (timer !== undefined) return;
      timer = window.setTimeout(() => {
        timer = undefined;
        const changes = new Set(fields);
        fields.clear();
        const changed = (field: string) => changes.has(null) || changes.has(field);
        void withLibraryLock(() => {
          if (cancelled) return;
          if (changed(keys.guides) || changed(keys.active) || changed(keys.progress) || changed(keys.libraryEpoch)) {
            applyLibrary(readLibrary());
            setLibraryEpoch(loadLibraryEpoch());
          }
          if (changes.has(keys.libraryEpoch) || loadLibraryEpoch() !== libraryEpoch) applyStoredBackupFields();
          else {
            if (changed(keys.settings)) setSettingsState(loadSettings(defaultSettings()));
            if (changed(keys.profile)) setProfileState(loadProfile());
            if (changed(keys.otherProfiles)) setOtherProfiles(loadOtherProfiles());
            if (changed(keys.characterLocations)) setCharacterLocationsState(loadCharacterLocations());
          }
        }).catch(() => { /* A failed read must preserve the currently displayed library. */ });
      }, 0);
    };
    const onStorage = (event: StorageEvent) => {
      if (event.storageArea !== localStorage) return;
      // A quota-limited migration may still be using its original namespace.
      const field = event.key?.match(/^[a-z][a-z0-9-]*\.v1\.(guides|active|progress|settings|profile|otherProfiles|characterLocations|libraryEpoch)$/)?.[1];
      if (event.key === null || field) refresh(field ? keys[field as keyof typeof keys] : null);
    };
    const onPageShow = (event: PageTransitionEvent) => { if (event.persisted) refresh(null); };
    window.addEventListener("storage", onStorage);
    window.addEventListener("pageshow", onPageShow);
    // Close the gap between the initial render and subscription.
    refresh(null);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [applyLibrary, applyStoredBackupFields, libraryEpoch]);

  const saveLibrary = useCallback(async (edit: (current: GuideLibrary) => GuideLibrary | null, errorMessage: string,
    expectedEpoch = libraryEpoch, timedStartBy?: number) => {
    try {
      let expired = false;
      const { library, epoch, accepted } = await changeLibrary(expectedEpoch, current => {
        // A second tab can hold the library lock past a hand-in deadline.
        expired = timedStartBy != null && routeTimerExpired({ timedStartBy });
        return expired ? null : edit(current);
      });
      if (epoch !== libraryEpoch) applyStoredBackupFields();
      setLibraryEpoch(epoch);
      applyLibrary(library);
      if (accepted) return library;
      if (!expired) notify("This guide changed in another tab. Its latest version is now shown.", "info");
    } catch {
      notify(errorMessage, "error");
    }
    return null;
  }, [applyLibrary, applyStoredBackupFields, libraryEpoch, notify]);

  const setActiveId = useCallback(async (id: string | null) =>
    Boolean(await saveLibrary(current => id === null || current.guides.some(g => g.id === id)
      ? { ...current, active: id } : null, "Could not save the active guide. Local storage may be full or unavailable.")),
  [saveLibrary]);

  const restoreBackup = useCallback(async (backup: Backup) => {
    try {
      await withLibraryLock(() => {
        persistBackup(backup);
        setLibraryEpoch(loadLibraryEpoch());
        applyLibrary(backup);
        applyStoredBackupFields();
      });
      return true;
    } catch {
      notify("Could not restore the backup. Local storage may be full or unavailable.", "error");
      return false;
    }
  }, [applyLibrary, applyStoredBackupFields, notify]);

  const updateProgress = useCallback(
    (guideId: string, updater: (progress: GuideProgress) => GuideProgress) => {
      const shown = guides.find(g => g.id === guideId);
      if (!shown) return;
      void saveLibrary(current => {
        const guide = current.guides.find(g => g.id === guideId);
        if (!guide || guide.routeRevision !== shown.routeRevision) return null;
        const snapshot = roster.find(row => row.guides.includes(shown))?.profile;
        const existing = current.progress[guideId] ?? createProgress(guide, profileForGuide(current.guides, snapshot ?? null, guide));
        return { ...current, progress: { ...current.progress, [guideId]: updater(existing) } };
      }, "Could not save guide progress. Local storage may be full or unavailable.");
    },
    [guides, roster, saveLibrary],
  );

  const setProfile = useCallback(
    async (report: CharacterProfile, options?: { silent?: boolean }, diskRead?: number) => {
      if (diskRead === undefined) {
        // A player explicitly chose a character while a background disk read could still be in flight.
        profileRequest.current++;
        explicitProfileRead.current = false;
      }
      try {
        return await withLibraryLock(() => {
          if (diskRead !== undefined && diskRead !== profileRequest.current) return null;
          const epoch = loadLibraryEpoch();
          const library = readLibrary();
          if (epoch !== libraryEpoch) {
            applyStoredBackupFields();
            applyLibrary(library);
            setLibraryEpoch(epoch);
            if (!options?.silent) notify("The library changed in another tab. Import the profile again to use it.");
            return null;
          }
          const current = loadProfile();
          const key = snapshotKey(report);
          // Compare an alt's incoming capture against its own last sync even after switching characters.
          const stored = current && snapshotKey(current) === key ? current
            : loadOtherProfiles().find(p => snapshotKey(p) === key) ?? current;
          const guide = guideForProfile(library.guides, report, library.active);
          const previous = guide && library.progress[guide.id];
          let character = report;
          if (guide) character = latestSnapshot(guide.character, character);
          const canShareStored = stored && (sameCharacterIdentity(stored, report) ||
              (guide && sameCharacter(stored, report) && guideForProfile(library.guides, stored, library.active)?.id === guide.id)) &&
            ((stored.playerGuid && report.playerGuid) || knownPlayerGuids(library.guides, report, stored).size <= 1);
          if (stored && canShareStored) {
            character = latestSnapshot(stored, character);
          }
          const usedReport = character === report;
          const selectedStored = character === stored;
          for (const evidence of [guide?.character, canShareStored ? stored : null, report]) {
            if (!evidence) continue;
            if (dataset) character = retainBreadcrumbHistory(dataset, character, evidence);
            // A newer export made with an older addon must not erase a known surname.
            if (addsSurname(character, evidence)) character = { ...character, name: evidence.name };
          }
          const duplicate = JSON.stringify(current) === JSON.stringify(character);
          const alreadyApplied = (duplicate || selectedStored) && previous?.profileCapturedAt !== undefined;
          if (!alreadyApplied && guide && previous && olderThanGuideProgress(guide, previous, character)) {
            if (!options?.silent) notify(`The saved guide has newer progress for ${report.name}. Import a fresh addon profile.`);
            return null;
          }
          let progress: GuideLibrary["progress"] | undefined;
          // A repeated export must also respect steps the player reopened manually after syncing.
          if (guide && dataset && usedReport && !alreadyApplied) {
            const start = previous ?? createProgress(guide);
            const next = applyProfile(dataset, guide, start, character);
            if (next !== start) progress = { ...library.progress, [guide.id]: next };
          }
          if (!duplicate || progress) {
            const others = saveProfile(duplicate ? undefined : character, progress);
            if (others) setOtherProfiles(others);
          }
          setProfileState(character);
          applyLibrary({ ...library, progress: progress ?? library.progress });
          if (!options?.silent) {
            if (!usedReport) notify(`Kept the newer profile for ${character.name} · level ${character.level}.`);
            else if (duplicate) notify(`Profile is already up to date: ${character.name} · level ${character.level}.`);
          }
          return { character, saved: !duplicate && usedReport };
        });
      } catch {
        if (!options?.silent) notify("Could not save the character profile. Local storage may be full or unavailable.", "error");
        return null;
      }
    },
    [applyLibrary, applyStoredBackupFields, dataset, libraryEpoch, notify],
  );

  const activeGuide = useMemo(() => guides.find((g) => g.id === activeId) ?? null, [guides, activeId]);
  const activeProgress = useMemo(() => {
    if (!activeGuide) return null;
    return progressMap[activeGuide.id] ?? createProgress(activeGuide, profileForGuide(guides, profile, activeGuide));
  }, [activeGuide, guides, progressMap, profile]);

  // When the synced character changes, follow that character's guide. A manual guide
  // choice is left alone until the next profile sync.
  useEffect(() => {
    if (!profile) return;
    const last = lastFollowedProfile.current;
    lastFollowedProfile.current = profile;
    if (last && sameCharacterIdentity(last, profile) && (last.playerGuid === profile.playerGuid ||
        knownPlayerGuids(guides, profile, last).size <= 1)) return;
    const match = guideForProfile(guides, profile, activeId);
    if (match && match.id !== activeId) setActiveId(match.id);
  }, [activeId, guides, profile, setActiveId]);

  const refreshAddon = useCallback(async () => {
    if (!isDesktop()) {
      setAddon(await fetchAddonStatus());
      return;
    }
    setAddonBusy(true);
    try {
      const status = await fetchAddonStatus(settings.wowDir || undefined);
      setAddon(status);
    } finally {
      setAddonBusy(false);
    }
  }, [settings.wowDir]);

  const writeLibrary = useCallback(async (allowEmpty = false) => {
    const current = await withLibraryLock(() => {
      const library = readLibrary();
      const { guides } = resolveCharacterNames(library.guides, loadProfile(), loadOtherProfiles());
      return { ...library, guides };
    });
    if (!allowEmpty && !current.guides.length) return null;
    return writeAddon(current.guides, current.active, current.progress, settings.wowDir || undefined,
      dataset ? questItemRequirements(dataset) : undefined, dataset);
  }, [dataset, settings.wowDir]);

  const syncAddon = useCallback(async () => {
    setAddonBusy(true);
    try {
      const result = await writeLibrary();
      if (!result) {
        notify("Create a guide first.", "error");
        return;
      }
      if (result.installed) {
        setSettings({ ...settings, addonInstalled: true, addonVersion: GUIDE_ADDON_VERSION });
        notify("Guides written to the game's addon folder.", "success");
      } else {
        notify(result.message, "info");
      }
      await refreshAddon();
    } catch (error) {
      notify(String(error), "error");
    } finally {
      setAddonBusy(false);
    }
  }, [notify, refreshAddon, setSettings, settings, writeLibrary]);

  useEffect(() => () => {
    profileRequest.current++;
    explicitProfileRead.current = false;
  }, [settings.wowDir]);

  const syncProfile = useCallback(async (options?: { silent?: boolean }): Promise<CharacterProfile | null> => {
    if (!isDesktop()) {
      if (!options?.silent) notify("In the browser, paste the profile from /qr profile in the Addon page.", "info");
      return null;
    }
    if (!dataset || (options?.silent && explicitProfileRead.current)) return null;
    const request = ++profileRequest.current;
    explicitProfileRead.current = !options?.silent;
    try {
      const raw = await readProfile(settings.wowDir || undefined);
      if (request !== profileRequest.current) return null;
      if (!raw) {
        if (!options?.silent) {
          notify(
            "No addon profile found yet. Log in with the addon installed, then type /reload (or log out) once so WoW writes the profile file.",
            "info",
          );
        }
        return null;
      }
      const cached = lastProfile.current;
      const unchanged = cached?.dir === settings.wowDir && cached.raw === raw;
      if (unchanged && options?.silent) return null;
      const parsed = unchanged ? cached.parsed : parseProfile(raw, dataset);
      const result = await setProfile(parsed, options, request);
      if (!result || request !== profileRequest.current) return null;
      lastProfile.current = { dir: settings.wowDir, raw, parsed };
      if (result.saved) notify(`Synced ${result.character.name} · level ${result.character.level}.`, "success");
      return result.character;
    } catch (error) {
      if (request === profileRequest.current && !options?.silent) notify(String(error), "error");
      return null;
    } finally {
      if (request === profileRequest.current) explicitProfileRead.current = false;
    }
  }, [dataset, notify, setProfile, settings.wowDir]);

  useEffect(() => {
    if (!isDesktop()) {
      fetchAddonStatus().then(setAddon).catch(() => undefined);
      return;
    }
    if (!settings.wowDir) return;
    const id = window.setTimeout(() => {
      refreshAddon();
    }, 400);
    return () => window.clearTimeout(id);
  }, [refreshAddon, settings.wowDir]);

  useEffect(() => {
    if (!isDesktop() || !settings.wowDir) return;
    let cancelled = false;
    const run = async () => {
      if (cancelled) return;
      await syncProfile({ silent: true });
    };
    const first = window.setTimeout(run, 1200);
    const interval = window.setInterval(run, 45_000);
    return () => {
      cancelled = true;
      window.clearTimeout(first);
      window.clearInterval(interval);
    };
  }, [settings.wowDir, syncProfile]);

  useEffect(() => {
    if (!isDesktop() || !settings.addonInstalled || !dataset || !guides.length) return;
    const id = window.setTimeout(() => {
      writeLibrary().catch((error) => console.warn("Could not sync addon", error));
    }, 900);
    return () => window.clearTimeout(id);
  }, [activeId, dataset, guides, progressMap, settings.addonInstalled, writeLibrary]);

  const saveGuide = useCallback(async (candidate: Guide, origin: "generated" | "import" | "copy", importedProgress?: GuideProgress) => {
    const library = await saveLibrary(current => {
      if (current.guides.some(g => g.id === candidate.id)) return null;
      let guide = candidate;
      if (origin === "import") {
        // The addon indexes guides by name, including two imports of the same file.
        const used = new Set(current.guides.map(g => g.name.trim().toLowerCase()));
        const base = guide.name.trim() || "Imported guide";
        let name = base;
        for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base} (${i})`;
        guide = { ...guide, name };
      }
      const guides = [guide, ...current.guides];
      return { guides, active: guide.id,
        progress: { ...current.progress, [guide.id]: importedProgress ?? createProgress(guide, profileForGuide(guides, profile, guide)) } };
    }, "Could not save the guide library. Local storage may be full or unavailable.", undefined,
      origin === "generated" ? candidate.timedStartBy : undefined);
    if (!library) return null;
    if (isDesktop() && settings.addonInstalled)
      writeLibrary().catch(() => undefined);
    return library.guides[0];
  }, [profile, saveLibrary, settings.addonInstalled, writeLibrary]);

  const addGuide = useCallback(async (guide: Guide, origin: "generated" | "copy") =>
    Boolean(await saveGuide(guide, origin)), [saveGuide]);

  const saveEditedCopy = useCallback(async (source: Guide, draft: Guide, epoch: string | null, atStart: GuideProgress, structural: boolean) => {
    const id = makeId();
    const check = structural ? (await import("./core/routeEditing")).structuralProgressIssue : undefined;
    const library = await saveLibrary(current => {
      const stored = current.guides.find(g => g.id === source.id);
      if (!stored || stored.routeRevision !== source.routeRevision || stored.createdAt !== source.createdAt) return null;
      const latest = current.progress[source.id] ?? createProgress(stored, profileForGuide(current.guides, profile, stored));
      if (check && (latest.currentStepId !== atStart.currentStepId || latest.level !== atStart.level || latest.xp !== atStart.xp ||
        latest.completed.length !== atStart.completed.length || JSON.stringify(latest.completed) !== JSON.stringify(atStart.completed) ||
        check(stored, draft, latest))) return null;
      const visibleName = (value: string) => value.replace(/[~\s]+/g, " ").trim();
      const used = new Set(current.guides.map(g => visibleName(g.name).toLowerCase()));
      const base = visibleName(source.name) + " (edited)";
      let name = base;
      for (let n = 2; used.has(name.toLowerCase()); n++) name = base + " " + n;
      const guide: Guide = { ...draft, id, routeRevision: undefined, editedCopy: true, editedFromId: stored.editedFromId ?? stored.id,
        name, createdAt: new Date().toISOString() };
      const marks = new Set(latest.completed);
      const next = structural && latest.currentStepId === stored.steps.find(s => !marks.has(s.id))?.id
        ? guide.steps.find(s => !marks.has(s.id))?.id ?? null : latest.currentStepId;
      const progress = { ...latest, guideId: id, currentStepId: next, completed: [...latest.completed] };
      return { ...current, guides: [...current.guides, guide], progress: { ...current.progress, [id]: progress } };
    }, "Could not save the edited copy. Check available storage and try again.", epoch, structural ? draft.timedStartBy : undefined);
    if (!library && structural && routeTimerExpired(draft)) {
      throw new Error(draft.timedStartReason === "sailing" ? "The sailing estimate has expired. Regenerate the guide before editing its order."
        : "The timed hand-in window has expired. Sync your current quest log and regenerate the guide before editing its order.");
    }
    return library?.guides.find(g => g.id === id) ?? null;
  }, [profile, saveLibrary]);

  const removeGuide = useCallback(async (id: string) => {
    const shown = guides.find(g => g.id === id);
    const library = await saveLibrary(current => {
      const stored = current.guides.find(g => g.id === id);
      if (!stored || !shown || stored.routeRevision !== shown.routeRevision) return null;
      const remaining = current.guides.filter(g => g.id !== id);
      const progress = { ...current.progress };
      delete progress[id];
      return { guides: remaining, active: current.active === id ? remaining[0]?.id ?? null : current.active, progress };
    }, "Could not save the guide library. Local storage may be full or unavailable.");
    if (library && !library.guides.length && isDesktop() && settings.addonInstalled) {
      // An explicitly deleted last guide must also leave the generated data
      // addon. Opening the app on an empty library alone should preserve it.
      try { await writeLibrary(true); }
      catch { notify("Guide deleted locally. Could not clear it from the game folder.", "error"); }
    }
    return Boolean(library);
  }, [guides, notify, saveLibrary, settings.addonInstalled, writeLibrary]);

  const replaceGuide = useCallback(async (original: Guide, next: Guide, originalEpoch: string | null, profileAtStart: CharacterProfile | null) => {
    if (!dataset) return null;
    const { id } = original;
    const library = await saveLibrary(current => {
      const stored = current.guides.find(g => g.id === id);
      if (!stored || stored.routeRevision !== original.routeRevision) return null;
      const updated: Guide = { ...next, id, routeRevision: next.id, name: stored.name, createdAt: stored.createdAt };
      const guides = current.guides.map(g => g.id === id ? updated : g);
      const matching = (snapshot: CharacterProfile | null) =>
        snapshot && guideForProfile(guides, snapshot, id)?.id === id ? snapshot : null;
      const progress = progressAfterRegeneration(dataset, updated, matching(profileAtStart), matching(loadProfile()));
      return { ...current, guides, progress: { ...current.progress, [id]: progress } };
    }, "Could not save the guide library. Local storage may be full or unavailable.", originalEpoch, next.timedStartBy);
    if (!library) return null;
    if (isDesktop() && settings.addonInstalled)
      writeLibrary().catch(() => undefined);
    return library.guides.find(g => g.id === id) ?? null;
  }, [dataset, saveLibrary, settings.addonInstalled, writeLibrary]);

  const exportGuideFile = useCallback(
    async (guide: Guide) => {
      try {
        const { GUIDE_FILE_SUFFIX, guideToFile } = await import("./core/addon");
        const ok = await saveTextFile(`${safeName(guide.name)}${GUIDE_FILE_SUFFIX}`, guideToFile(guide), [{ name: "Quest Relay guide", extensions: ["json"] }]);
        if (ok) notify("Guide exported.", "success");
      } catch (error) {
        notify(`Could not export the guide. ${String(error)}`, "error");
      }
    },
    [notify],
  );

  const importGuideFile = useCallback(async (): Promise<Guide | null> => {
    try {
      const text = await pickTextFile([{ name: "Quest Relay guide", extensions: ["json"] }]);
      if (text === null) return null;
      if (!text.trim()) throw new Error("The guide file is empty.");
      const { guideFromFile } = await import("./core/addon");
      const guide = guideFromFile(text);
      const imported = await saveGuide(guide, "import");
      if (!imported) return null;
      notify(`Imported ${imported.name}.`, "success");
      return imported;
    } catch (error) {
      notify(String(error), "error");
      return null;
    }
  }, [notify, saveGuide]);

  const importAddonRoute = useCallback(async (text: string) => {
    const { readAddonRoute } = await import("./core/addon");
    const { guide, progress } = readAddonRoute(text);
    const saved = await saveGuide(guide, "import", progress);
    if (!saved) throw new Error("Could not save this guide. Check your library and try again.");
    return saved;
  }, [saveGuide]);

  const value: AppContextValue = {
    dataset,
    dataLoading,
    dataProgress,
    dataError,
    settings,
    setSettings,
    guides,
    roster,
    restoreBackup,
    activeId,
    setActiveId,
    activeGuide,
    progressMap,
    activeProgress,
    updateProgress,
    profile,
    setProfile,
    characterLocation,
    savedCharacterLocations,
    addon,
    addonBusy,
    refreshAddon,
    syncAddon,
    syncProfile,
    route,
    navigate,
    setNavigationGuard,
    toasts,
    notify,
    dismissToast,
    addGuide,
    saveEditedCopy,
    removeGuide,
    libraryEpoch,
    replaceGuide,
    exportGuideFile,
    importGuideFile,
    importAddonRoute,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const value = useContext(AppContext);
  if (!value) throw new Error("useApp must be used inside AppProvider");
  return value;
}

export function useActiveProgress(): number {
  const { activeGuide, activeProgress } = useApp();
  return activeGuide && activeProgress ? progressFraction(activeGuide, activeProgress) : 0;
}

function canonicalRouteHash(hash = typeof window === "undefined" ? "" : window.location.hash): string {
  if (!isDesktop() && /^#\/?setup\/?$/.test(hash)) return "#/";
  // Keep old character bookmarks pointing to the same guide.
  return hash.replace(/^#\/?dashboard\/(.+)/, "#/guides/$1");
}

function parseRoute(hash: string): Route | null {
  const path = hash.replace(/^#\/?/, "").replace(/\/$/, "");
  if (!path) return null;
  if (path === "dashboard") return { page: "journey", section: "journey" };
  const selected = /^guides\/([^/]+)(?:\/(character|map|insights))?$/.exec(path);
  if (selected) return { page: "journey", id: decodeURIComponent(selected[1]), section: (selected[2] ?? "journey") as JourneySection };
  if (path.startsWith("characters/")) return { page: "character", key: decodeURIComponent(path.slice(11)) };
  if (path === "setup") return { page: "setup" };
  if (path === "new") return { page: "new" };
  if (path === "guides") return { page: "guides" };
  if (path.startsWith("guide/")) return { page: "guide", id: decodeURIComponent(path.slice(6)) };
  if (path.startsWith("regenerate/")) return { page: "regenerate", id: decodeURIComponent(path.slice(11)) };
  if (path === "reputation") return { page: "reputation" };
  if (path === "addon") return { page: "addon" };
  if (path === "settings") return { page: "settings" };
  return null;
}

function safeName(name: string): string {
  return name.replace(/[^\w -]+/g, "").trim().replace(/\s+/g, "-").toLowerCase() || "guide";
}

export function sameCharacter(a: CharacterProfile, b: CharacterProfile): boolean {
  if (!sameCharacterName(a, b) || !compatibleCharacters(a, b)) return false;
  const realmA = (a.realm ?? "").trim().toLowerCase();
  const realmB = (b.realm ?? "").trim().toLowerCase();
  return !realmA || !realmB || realmA === realmB;
}

/** A legacy export can identify a character only until two game IDs fit its name, realm and class. */
function knownPlayerGuids(guides: Guide[], profile: CharacterProfile, other?: CharacterProfile) {
  const key = characterLocationKey(profile.name, profile.realm);
  const ids = new Set<string>();
  function observe(c: CharacterProfile) {
    if (c?.source === "addon" && c.playerGuid && c.race === profile.race && c.class === profile.class &&
        characterLocationKey(c.name, c.realm) === key) ids.add(c.playerGuid);
  }
  observe(profile);
  if (other) observe(other);
  for (const guide of guides) observe(guide.character);
  return ids;
}

export function profileForGuide(guides: Guide[], profile: CharacterProfile | null, guide: Guide): CharacterProfile | null {
  return profile && guideForProfile(guides, profile, guide.id)?.id === guide.id ? profile : null;
}

export function guideForProfile(guides: Guide[], profile: CharacterProfile, activeId: string | null): Guide | undefined {
  const nameKey = characterLocationKey(profile.name);
  const profileKey = characterLocationKey(profile.name, profile.realm);
  if (!profileKey) return undefined;

  if (isPlayerGuid(profile.playerGuid)) {
    const confirmed = guides.filter(g => g.character.playerGuid === profile.playerGuid && sameCharacterIdentity(g.character, profile));
    if (confirmed.length) return confirmed.find(g => g.id === activeId) ?? confirmed[0];
  }
  const namesakes = guides.filter(guide => characterLocationKey(guide.character?.name) === nameKey);
  if (profileKey !== nameKey) {
    const exact = namesakes.filter(guide => sameCharacterIdentity(guide.character, profile));
    if (knownPlayerGuids(namesakes, profile).size > 1) return undefined;
    if (exact.length) return exact.find(guide => guide.id === activeId) ?? exact[0];
  }

  // An edited copy represents the same opening character, including on legacy realm-less profiles.
  const guide = namesakes.find(g => g.id === activeId) ?? namesakes[0];
  if (!guide) return undefined;
  const origin = (g: Guide) => (g.editedCopy && g.editedFromId) || g.id;
  if (namesakes.some(g => origin(g) !== origin(guide) || g.character.playerGuid !== guide.character.playerGuid ||
      characterLocationKey(g.character.name, g.character.realm) !== characterLocationKey(guide.character.name, guide.character.realm) ||
      g.character.race !== guide.character.race || g.character.class !== guide.character.class)) return undefined;
  if (!compatibleCharacters(guide.character, profile)) return undefined;
  const guideKey = characterLocationKey(guide.character.name, guide.character.realm);
  return guideKey && (guideKey === nameKey || profileKey === nameKey) ? guide : undefined;
}
