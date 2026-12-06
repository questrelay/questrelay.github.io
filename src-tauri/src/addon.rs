use semver::Version;
use std::cmp::Ordering;
use std::fs;
use std::io::{self, BufRead, BufReader, Write};
use std::path::{Path, PathBuf};

pub const ADDON_NAME: &str = "QuestRelay_Guide";
pub const DATA_NAME: &str = "QuestRelay_Data";

const ADDON_TOC: &str = include_str!("../../addon/QuestRelay_Guide/QuestRelay_Guide.toc");
const ADDON_FILES: &[(&str, &str)] = &[
    ("Data-NOTICE.txt", include_str!("../../addon/QuestRelay_Guide/Data-NOTICE.txt")),
    ("Data-LICENSE.txt", include_str!("../../addon/QuestRelay_Guide/Data-LICENSE.txt")),
    (
        "Libs/LibStub/LibStub.lua",
        include_str!("../../addon/QuestRelay_Guide/Libs/LibStub/LibStub.lua"),
    ),
    (
        "Libs/LibDeflate/LibDeflate.lua",
        include_str!("../../addon/QuestRelay_Guide/Libs/LibDeflate/LibDeflate.lua"),
    ),
    ("LootWaypoints.lua", include_str!("../../addon/QuestRelay_Guide/LootWaypoints.lua")),
    ("Handins.lua", include_str!("../../addon/QuestRelay_Guide/Handins.lua")),
    ("Core.lua", include_str!("../../addon/QuestRelay_Guide/Core.lua")),
    ("ObjectiveMarkerTargets.lua", include_str!("../../addon/QuestRelay_Guide/ObjectiveMarkerTargets.lua")),
    ("Walking.lua", include_str!("../../addon/QuestRelay_Guide/Walking.lua")),
    ("RejoinTerrain.lua", include_str!("../../addon/QuestRelay_Guide/RejoinTerrain.lua")),
    ("Rejoin.lua", include_str!("../../addon/QuestRelay_Guide/Rejoin.lua")),
    ("Farms.lua", include_str!("../../addon/QuestRelay_Guide/Farms.lua")),
    ("WalkingMaps.lua", include_str!("../../addon/QuestRelay_Guide/WalkingMaps.lua")),
    ("DungeonData.lua", include_str!("../../addon/QuestRelay_Guide/DungeonData.lua")),
    ("DungeonEncounters.lua", include_str!("../../addon/QuestRelay_Guide/DungeonEncounters.lua")),
    ("Dungeons.lua", include_str!("../../addon/QuestRelay_Guide/Dungeons.lua")),
    ("DungeonFloorArt.lua", include_str!("../../addon/QuestRelay_Guide/DungeonFloorArt.lua")),
    ("DungeonFloor.lua", include_str!("../../addon/QuestRelay_Guide/DungeonFloor.lua")),
    ("DungeonMap.lua", include_str!("../../addon/QuestRelay_Guide/DungeonMap.lua")),
    ("DungeonPreviewArt.lua", include_str!("../../addon/QuestRelay_Guide/DungeonPreviewArt.lua")),
    ("DungeonPreviewSelection.lua", include_str!("../../addon/QuestRelay_Guide/DungeonPreviewSelection.lua")),
    ("DungeonPreview.lua", include_str!("../../addon/QuestRelay_Guide/DungeonPreview.lua")),
    ("DungeonWindow.lua", include_str!("../../addon/QuestRelay_Guide/DungeonWindow.lua")),
    ("UI.lua", include_str!("../../addon/QuestRelay_Guide/UI.lua")),
    ("Compass.lua", include_str!("../../addon/QuestRelay_Guide/Compass.lua")),
    ("Profile.lua", include_str!("../../addon/QuestRelay_Guide/Profile.lua")),
    ("TaxiFares.lua", include_str!("../../addon/QuestRelay_Guide/TaxiFares.lua")),
    ("Gear.lua", include_str!("../../addon/QuestRelay_Guide/Gear.lua")),
    ("Trainers.lua", include_str!("../../addon/QuestRelay_Guide/Trainers.lua")),
    ("Automation.lua", include_str!("../../addon/QuestRelay_Guide/Automation.lua")),
    ("Commands.lua", include_str!("../../addon/QuestRelay_Guide/Commands.lua")),
];
const DATA_TOC: &str = include_str!("../../addon/QuestRelay_Data/QuestRelay_Data.toc");
const ADDON_BINARY_FILES: &[(&str, &[u8])] = &[
    (
        "Media/Arrow.tga",
        include_bytes!("../../addon/QuestRelay_Guide/Media/Arrow.tga"),
    ),
    (
        "Media/Disc.tga",
        include_bytes!("../../addon/QuestRelay_Guide/Media/Disc.tga"),
    ),
    (
        "Media/DungeonPins.tga",
        include_bytes!("../../addon/QuestRelay_Guide/Media/DungeonPins.tga"),
    ),
];

const DUNGEON_FLOOR_FILES: &[(&str, &[u8])] = include!(concat!(env!("OUT_DIR"), "/dungeon_floor_files.rs"));

const FOREVER_CLIENTS: &[&str] = &["_forever_", "_classic_beta_"];

fn is_client_dir(path: &Path) -> bool {
    path.join("Interface").is_dir() || path.join("WTF").is_dir() || path.join("WoW.exe").is_file()
}

pub fn client_in(root: &Path) -> Option<PathBuf> {
    for name in FOREVER_CLIENTS {
        let client = root.join(name);
        if client.is_dir() {
            return Some(client);
        }
    }
    // The player may have chosen the client folder itself.
    if let Some(name) = root.file_name().and_then(|n| n.to_str()) {
        if FOREVER_CLIENTS.contains(&name) && is_client_dir(root) {
            return Some(root.to_path_buf());
        }
    }
    if is_client_dir(root) && root.join("Interface").is_dir() {
        return Some(root.to_path_buf());
    }
    None
}

fn root_of(path: &Path) -> PathBuf {
    if path
        .file_name()
        .and_then(|n| n.to_str())
        .is_some_and(|n| FOREVER_CLIENTS.contains(&n))
    {
        return path.parent().unwrap_or(path).to_path_buf();
    }
    path.to_path_buf()
}

pub fn detect_wow_folder() -> Option<PathBuf> {
    if let Ok(explicit) = std::env::var("QUESTRELAY_WOW_DIR") {
        let path = PathBuf::from(explicit);
        if client_in(&path).is_some() {
            return Some(root_of(&path));
        }
    }
    let usual = [
        "Program Files (x86)/World of Warcraft",
        "Program Files/World of Warcraft",
        "World of Warcraft",
        "Games/World of Warcraft",
        "Jeux/World of Warcraft",
        "Blizzard/World of Warcraft",
        "Battle.net/World of Warcraft",
    ];
    let mut candidates: Vec<PathBuf> = Vec::new();
    if cfg!(windows) {
        for drive in b'C'..=b'Z' {
            let base = PathBuf::from(format!("{}:\\", drive as char));
            if base.is_dir() {
                for item in usual {
                    candidates.push(base.join(item));
                }
            }
        }
        if let Some(data) = std::env::var_os("ProgramData") {
            candidates.extend(battle_net_paths(&PathBuf::from(data).join("Battle.net/Agent/product.db")));
        }
    } else if cfg!(target_os = "macos") {
        candidates.push(PathBuf::from("/Applications/World of Warcraft"));
    } else if let Some(home) = std::env::var_os("HOME") {
        candidates.push(PathBuf::from(&home).join("Games/battlenet/drive_c/Program Files (x86)/World of Warcraft"));
        candidates.push(PathBuf::from(&home).join(".wine/drive_c/Program Files (x86)/World of Warcraft"));
    }
    for candidate in candidates {
        if client_in(&candidate).is_some() {
            return Some(candidate);
        }
    }
    None
}

fn battle_net_paths(db: &Path) -> Vec<PathBuf> {
    let Ok(bytes) = fs::read(db) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for run in bytes.split(|b| !(0x20..0x7f).contains(b)) {
        let Ok(text) = std::str::from_utf8(run) else {
            continue;
        };
        if !text.contains("World of Warcraft") {
            continue;
        }
        let bytes = text.as_bytes();
        let start = bytes
            .windows(3)
            .position(|w| w[0].is_ascii_alphabetic() && w[1] == b':' && (w[2] == b'/' || w[2] == b'\\'));
        if let Some(start) = start {
            let path = text[start..].replace('/', "\\");
            out.push(PathBuf::from(path));
        }
    }
    out
}

pub enum InstallMode {
    WithGuide,
    Repair,
}

/// Find a previous copy by its declared profile globals and guide modules.
/// The data addon can also have survived a manual removal of the guide addon.
fn previous_addon(addons: &Path) -> io::Result<Option<PathBuf>> {
    for entry in fs::read_dir(addons)? {
        let entry = entry?;
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if name.eq_ignore_ascii_case(ADDON_NAME) || name.eq_ignore_ascii_case(DATA_NAME) {
            continue;
        }
        let Some((prefix, kind)) = name.rsplit_once('_') else { continue };
        if !matches!(kind, "Guide" | "Data") || !entry.path().is_dir() {
            continue;
        }
        let bytes = match fs::read(entry.path().join(format!("{name}.toc"))) {
            Ok(toc) => toc,
            Err(e) if e.kind() == io::ErrorKind::NotFound => continue,
            Err(e) => return Err(e),
        };
        let toc = String::from_utf8_lossy(&bytes);
        let has_module = |module| toc.lines().any(|line| line.trim() == module);
        let matches = if kind == "Guide" {
            has_module("Core.lua") && has_module("Profile.lua") && toc.lines().any(|line| {
                line.strip_prefix("## SavedVariables:").is_some_and(|variables| {
                    variables.split(',').any(|v| v.trim() == format!("{prefix}ProfileJSON"))
                        && variables.split(',').any(|v| v.trim() == format!("{prefix}DB"))
                })
            })
        } else {
            has_module("Guides.lua") && toc.lines().any(|line| {
                line.trim() == format!("## Title: {prefix} Data") || line.trim() == "## Title: Quest Relay Data"
            }) && {
                use std::io::Read;
                let mut header = Vec::new();
                match fs::File::open(entry.path().join("Guides.lua")) {
                    Ok(file) => { file.take(8192).read_to_end(&mut header)?; }
                    Err(e) if e.kind() == io::ErrorKind::NotFound => continue,
                    Err(e) => return Err(e),
                }
                let header = String::from_utf8_lossy(&header);
                header.lines().any(|s| s.starts_with(&format!("{prefix}DataVersion =")))
                    && header.lines().any(|s| s.starts_with(&format!("{prefix}Active =")))
            }
        };
        if matches {
            return Ok(Some(entry.path()));
        }
    }
    Ok(None)
}

fn toc_version(toc: &str) -> Option<Version> {
    toc.lines().find_map(|line| {
        let (key, value) = line
            .trim_start_matches('\u{feff}')
            .trim()
            .strip_prefix("##")?
            .split_once(':')?;
        if key.trim().eq_ignore_ascii_case("version") {
            Version::parse(value.trim()).ok()
        } else {
            None
        }
    })
}

fn install_file(path: &Path, bytes: &[u8], missing_only: bool) -> io::Result<()> {
    if missing_only && path.is_file() {
        return Ok(());
    }
    let parent = path.parent().expect("addon files have a parent directory");
    fs::create_dir_all(parent)?;
    let mut pending = tempfile::NamedTempFile::new_in(parent)?;
    pending.write_all(bytes)?;
    if missing_only {
        match pending.persist_noclobber(path) {
            Ok(_) => {}
            Err(e) if e.error.kind() == io::ErrorKind::AlreadyExists && path.is_file() => {}
            Err(e) => return Err(e.error),
        }
    } else {
        pending.persist(path)?;
    }
    Ok(())
}

pub fn write_addon_files(addons: &Path, mode: InstallMode) -> Result<(), String> {
    if let Some(client) = addons.parent().and_then(Path::parent) {
        if client.join("QuestRelay-migration-pending").is_dir() {
            return Err("An addon migration is in progress. If it was interrupted, close WoW and run migrate-addon.py with --recover before writing a guide.".into());
        }
    }
    if let Some(previous) = previous_addon(addons).map_err(|e| format!("Could not inspect installed addons: {e}"))? {
        return Err(format!("An earlier guide installation was found at {}. Close WoW and run migrate-addon.py from the Quest Relay release before installing or writing guides.", previous.display()));
    }
    let dir = addons.join(ADDON_NAME);
    let toc = "QuestRelay_Guide.toc";
    let bundled = toc_version(ADDON_TOC).ok_or("The bundled addon version is invalid.")?;
    let missing_only = match fs::read_to_string(dir.join(toc)) {
        Ok(installed) => match toc_version(&installed).map(|v| v.cmp_precedence(&bundled)) {
            Some(Ordering::Greater) => return Ok(()),
            Some(Ordering::Less) => false,
            _ => matches!(mode, InstallMode::WithGuide),
        },
        Err(e) if e.kind() == io::ErrorKind::NotFound => false,
        Err(e) => return Err(format!("Could not read {toc}: {e}")),
    };

    // Update the version last, so an interrupted upgrade is retried in full.
    let files = ADDON_FILES.iter()
        .map(|&(name, body)| (name, body.as_bytes()))
        .chain(ADDON_BINARY_FILES.iter().copied())
        .chain(DUNGEON_FLOOR_FILES.iter().copied())
        .chain(std::iter::once((toc, ADDON_TOC.as_bytes())));
    for (name, body) in files {
        install_file(&dir.join(name), body, missing_only)
            .map_err(|e| format!("Could not install {name}: {e}"))?;
    }
    Ok(())
}

pub fn write_data_addon(addons: &Path, lua: &str) -> Result<PathBuf, String> {
    let dir = addons.join(DATA_NAME);
    fs::create_dir_all(&dir).map_err(|e| format!("Could not create {}: {e}", dir.display()))?;
    install_file(&dir.join(format!("{DATA_NAME}.toc")), DATA_TOC.as_bytes(), false)
        .map_err(|e| format!("Could not write the data TOC: {e}"))?;
    // Commit the player's guide last. A failed manifest update keeps the previous route.
    let guides = dir.join("Guides.lua");
    install_file(&guides, lua.as_bytes(), false).map_err(|e| format!("Could not write the guide data: {e}"))?;
    Ok(guides)
}

/// WoW names SavedVariables after the addon folder, so the guide addon writes
/// `QuestRelay_Guide.lua`. The file lives either per account or per character, so
/// look for any `QuestRelay*.lua` under `SavedVariables` and keep the one that
/// carries a profile.
fn profile_assignment(path: &Path) -> io::Result<Option<String>> {
    let mut input = BufReader::new(fs::File::open(path)?);
    let mut line = String::new();
    while input.read_line(&mut line)? != 0 {
        let value = line.trim_start().strip_prefix("QuestRelayProfileJSON")
            .and_then(|rest| rest.trim_start().strip_prefix('='));
        if value.is_some_and(|value| value.trim_start().starts_with('"')) {
            // A Lua string can continue over an escaped physical newline.
            while line.trim_end_matches(['\r', '\n']).ends_with('\\') {
                if input.read_line(&mut line)? == 0 { break; }
            }
            if !line.trim_end().ends_with('"') {
                return Err(io::Error::new(io::ErrorKind::InvalidData, "incomplete saved character profile"));
            }
            return Ok(Some(line.trim().to_owned()));
        }
        line.clear();
    }
    Ok(None)
}

fn collect_profiles(dir: &Path, depth: usize, out: &mut Vec<(PathBuf, std::time::SystemTime)>) {
    if depth > 4 {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        if kind.is_dir() {
            collect_profiles(&path, depth + 1, out);
        } else if kind.is_file() && dir.ends_with("SavedVariables") &&
            path.file_name().and_then(|name| name.to_str()).is_some_and(|name| name.starts_with("QuestRelay") && name.ends_with(".lua")) {
            if let Ok(modified) = entry.metadata().and_then(|meta| meta.modified()) {
                out.push((path, modified));
            }
        }
    }
}

pub fn read_latest_profile(client: &Path) -> Result<Option<(PathBuf, String)>, String> {
    let accounts = client.join("WTF").join("Account");
    let mut found = Vec::new();
    collect_profiles(&accounts, 0, &mut found);
    found.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    for (path, _) in found {
        match profile_assignment(&path) {
            Ok(Some(text)) => return Ok(Some((path, text))),
            Ok(None) => continue,
            Err(error) if error.kind() == io::ErrorKind::NotFound => continue,
            Err(error) => return Err(format!("Could not read {}: {error}", path.display())),
        }
    }
    Ok(None)
}

pub fn find_profile(client: &Path) -> Option<PathBuf> {
    read_latest_profile(client).ok().flatten().map(|(path, _)| path)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("questrelay-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn route_write_installs_upgrades_and_repairs_missing_files() {
        let root = scratch("route-write");
        let addons = root.join("Interface").join("AddOns");
        fs::create_dir_all(&addons).unwrap();
        let write = |lua: &str| {
            crate::install_addon(Some(root.display().to_string()), lua.into()).unwrap();
        };
        let dir = addons.join(ADDON_NAME);
        let toc = dir.join("QuestRelay_Guide.toc");
        let ui = dir.join("UI.lua");
        let arrow = dir.join("Media").join("Arrow.tga");
        write("first route");
        assert_eq!(fs::read_to_string(&toc).unwrap(), ADDON_TOC);
        for entry in ADDON_TOC.lines().map(str::trim).filter(|line| line.ends_with(".lua")) {
            assert!(dir.join(entry.replace('\\', "/")).is_file(), "Missing addon module {entry}");
        }
        let bundled_ui = fs::read(&ui).unwrap();
        let bundled_arrow = fs::read(&arrow).unwrap();
        let floor = dir.join("Media/DungeonFloors/230.blp");
        assert!(fs::read(&floor).unwrap().starts_with(b"BLP2"));
        let orgrimmar = dir.join("Media/DungeonPreview/1454.blp");
        assert!(fs::read(&orgrimmar).unwrap().starts_with(b"BLP2"));
        fs::write(&toc, "## Version: 0.0.1\n").unwrap();
        fs::write(&ui, "older tracker").unwrap();
        write("second route");
        assert_eq!(fs::read(&ui).unwrap(), bundled_ui);
        assert_eq!(fs::read_to_string(&toc).unwrap(), ADDON_TOC);

        fs::write(&ui, "same-version hotfix").unwrap();
        fs::remove_file(&arrow).unwrap();
        fs::remove_file(&floor).unwrap();
        write("third route");
        assert_eq!(fs::read_to_string(&ui).unwrap(), "same-version hotfix");
        assert_eq!(fs::read(&arrow).unwrap(), bundled_arrow);
        assert!(floor.is_file());
        assert_eq!(fs::read_to_string(addons.join(DATA_NAME).join("Guides.lua")).unwrap(), "third route");
        crate::install_addon_files(Some(root.display().to_string())).unwrap();
        assert_eq!(fs::read(&ui).unwrap(), bundled_ui);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn interrupted_upgrade_keeps_old_manifest_until_retry_completes() {
        let root = scratch("retry-companion");
        let dir = root.join("Interface").join("AddOns").join(ADDON_NAME);
        let blocked = dir.join("Media").join("Arrow.tga");
        fs::create_dir_all(&blocked).unwrap();
        let toc = dir.join("QuestRelay_Guide.toc");
        let older = "## Version: 0.0.0\n";
        fs::write(&toc, older).unwrap();
        let write = || crate::install_addon(Some(root.display().to_string()), "retry route".into());
        assert!(write().is_err());
        assert_eq!(fs::read_to_string(&toc).unwrap(), older);
        fs::remove_dir(&blocked).unwrap();
        write().unwrap();
        assert_eq!(fs::read_to_string(&toc).unwrap(), ADDON_TOC);
        assert!(blocked.is_file());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_previous_guide_or_data_addon_must_be_migrated_before_writing() {
        let root = tempfile::tempdir().unwrap();
        let addons = root.path().join("Interface/AddOns");
        let previous = addons.join("Previous_Guide");
        fs::create_dir_all(&previous).unwrap();
        fs::write(previous.join("Previous_Guide.toc"),
            "## SavedVariables: PreviousDB, PreviousProfileJSON\nCore.lua\nProfile.lua\n").unwrap();
        let write = || crate::install_addon(Some(root.path().display().to_string()), "new guide".into());
        assert!(write().err().unwrap().contains("migrate-addon.py"));
        assert!(!addons.join(ADDON_NAME).exists());

        fs::remove_dir_all(previous).unwrap();
        let data = addons.join("Previous_Data");
        fs::create_dir_all(&data).unwrap();
        fs::write(data.join("Previous_Data.toc"), "## Title: Quest Relay Data\nGuides.lua\n").unwrap();
        let old = "PreviousDataVersion = \"0.0.2\"\nPreviousActive = \"Hero\"\n";
        fs::write(data.join("Guides.lua"), old).unwrap();
        assert!(write().err().unwrap().contains("migrate-addon.py"));
        assert_eq!(fs::read_to_string(data.join("Guides.lua")).unwrap(), old);
        assert!(!addons.join(DATA_NAME).exists());
        fs::remove_dir_all(data).unwrap();
        fs::create_dir(root.path().join("QuestRelay-migration-pending")).unwrap();
        assert!(write().err().unwrap().contains("--recover"));
        assert!(!addons.join(ADDON_NAME).exists());
    }

    #[test]
    fn failed_manifest_write_preserves_the_players_existing_guide() {
        let root = tempfile::tempdir().unwrap();
        let folder = root.path().join(DATA_NAME);
        let manifest = folder.join(format!("{DATA_NAME}.toc"));
        fs::create_dir_all(&manifest).unwrap();
        let guides = folder.join("Guides.lua");
        fs::write(&guides, "original guide").unwrap();
        assert!(write_data_addon(root.path(), "replacement").is_err());
        assert_eq!(fs::read_to_string(&guides).unwrap(), "original guide");
        fs::remove_dir(&manifest).unwrap();
        write_data_addon(root.path(), "replacement").unwrap();
        assert_eq!(fs::read_to_string(guides).unwrap(), "replacement");
    }

    #[test]
    fn writing_a_guide_or_repairing_never_downgrades_a_newer_addon() {
        let root = scratch("newer-companion");
        let addons = root.join("Interface").join("AddOns");
        let dir = addons.join(ADDON_NAME);
        fs::create_dir_all(&dir).unwrap();
        let toc = dir.join("QuestRelay_Guide.toc");
        let newer = "## Version: 10.2.0-beta.3\nUI.lua\n";
        fs::write(&toc, newer).unwrap();
        fs::write(dir.join("UI.lua"), "future tracker").unwrap();
        crate::install_addon(Some(root.display().to_string()), "new route".into()).unwrap();
        crate::install_addon_files(Some(root.display().to_string())).unwrap();
        assert_eq!(fs::read_to_string(&toc).unwrap(), newer);
        assert_eq!(fs::read_to_string(dir.join("UI.lua")).unwrap(), "future tracker");
        assert!(!dir.join("Media").exists(), "do not mix files from different versions");
        assert_eq!(fs::read_to_string(addons.join(DATA_NAME).join("Guides.lua")).unwrap(), "new route");
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn finds_the_profile_named_after_the_addon_folder() {
        let client = scratch("account-profile");
        let saved = client.join("WTF").join("Account").join("123#1").join("SavedVariables");
        fs::create_dir_all(&saved).unwrap();
        fs::write(
            saved.join("QuestRelay_Guide.lua"),
            "QuestRelayDB = {}\nQuestRelayProfileJSON = \"{}\"\n",
        )
        .unwrap();
        // A file without a profile must not be picked up.
        fs::write(saved.join("QuestRelay_Data.lua"), "return true\n").unwrap();

        let found = find_profile(&client).expect("the account profile should be found");
        assert_eq!(found, saved.join("QuestRelay_Guide.lua"));
        let _ = fs::remove_dir_all(&client);
    }

    #[test]
    fn finds_a_profile_written_per_character() {
        let client = scratch("character-profile");
        let saved = client
            .join("WTF")
            .join("Account")
            .join("123#1")
            .join("70")
            .join("Hero-Realm")
            .join("SavedVariables");
        fs::create_dir_all(&saved).unwrap();
        let profile = saved.join("QuestRelay_Guide.lua");
        fs::write(&profile, "QuestRelayProfileJSON = \"{}\"\n").unwrap();

        assert_eq!(find_profile(&client).as_deref(), Some(profile.as_path()));
        let _ = fs::remove_dir_all(&client);
    }

    #[test]
    fn returns_none_without_a_profile() {
        let client = scratch("no-profile");
        fs::create_dir_all(client.join("WTF").join("Account").join("123#1")).unwrap();
        assert!(find_profile(&client).is_none());
        let _ = fs::remove_dir_all(&client);
    }

    #[test]
    fn only_transfers_the_profile_assignment_to_the_planner() {
        let client = tempfile::tempdir().unwrap();
        fs::create_dir_all(client.path().join("Interface/AddOns")).unwrap();
        let saved = client.path().join("WTF/Account/123/SavedVariables");
        fs::create_dir_all(&saved).unwrap();
        let assignment = "QuestRelayProfileJSON = \"{\\\"name\\\":\\\"Hero\\\"}\"";
        let body = format!("QuestRelayDB = {{\n  [\"guide\"] = \"{}\",\n}}\n{}\r\nQuestRelayProgress = {{}}\n",
            "guide step ".repeat(50_000), assignment);
        fs::write(saved.join("QuestRelay_Guide.lua"), body).unwrap();
        assert_eq!(crate::read_profile(Some(client.path().display().to_string())).unwrap().as_deref(), Some(assignment));
    }

    #[test]
    fn ignores_mentions_of_the_variable_and_files_outside_savedvariables() {
        let client = tempfile::tempdir().unwrap();
        let account = client.path().join("WTF/Account/123");
        let saved = account.join("SavedVariables");
        fs::create_dir_all(&saved).unwrap();
        fs::write(saved.join("QuestRelay_Data.lua"), "-- QuestRelayProfileJSON is recorded by the addon\n").unwrap();
        fs::write(account.join("QuestRelay_Copy.lua"), "QuestRelayProfileJSON = \"{}\"\n").unwrap();
        assert!(find_profile(client.path()).is_none());
    }
}
