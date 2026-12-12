use std::{env, fs, path::Path};

fn main() {
    let mut textures = Vec::new();
    for folder in ["DungeonFloors", "DungeonPreview"] {
        let directory = format!("../addon/QuestRelay_Guide/Media/{folder}");
        println!("cargo:rerun-if-changed={directory}");
        for entry in fs::read_dir(directory).expect("bundled dungeon map textures") {
            let path = entry.expect("dungeon texture entry").path();
            if path.extension().and_then(|v| v.to_str()) == Some("blp") {
                let map = path
                    .file_stem()
                    .and_then(|v| v.to_str())
                    .unwrap()
                    .parse::<u32>()
                    .expect("dungeon texture filenames must be numeric map IDs");
                textures.push(format!("Media/{folder}/{map}.blp"));
            }
        }
    }
    textures.sort_unstable();
    let mut files = String::from("&[\n");
    for name in textures {
        files.push_str(&format!(
            "({name:?}, include_bytes!(concat!(env!(\"CARGO_MANIFEST_DIR\"), \"/../addon/QuestRelay_Guide/{name}\")) as &[u8]),\n"
        ));
    }
    files.push(']');
    fs::write(
        Path::new(&env::var_os("OUT_DIR").unwrap()).join("dungeon_floor_files.rs"),
        files,
    )
    .expect("write dungeon texture manifest");

    // The desktop app installs every Lua module the toc loads.
    let toc_path = "../addon/QuestRelay_Guide/QuestRelay_Guide.toc";
    println!("cargo:rerun-if-changed={toc_path}");
    let toc = fs::read_to_string(toc_path).expect("guide addon toc");
    let mut modules = String::from("&[\n");
    for entry in toc.lines().map(str::trim).filter(|line| !line.starts_with('#') && line.ends_with(".lua")) {
        let name = entry.replace('\\', "/");
        println!("cargo:rerun-if-changed=../addon/QuestRelay_Guide/{name}");
        modules.push_str(&format!(
            "({name:?}, include_str!(concat!(env!(\"CARGO_MANIFEST_DIR\"), \"/../addon/QuestRelay_Guide/{name}\"))),\n"
        ));
    }
    modules.push(']');
    fs::write(Path::new(&env::var_os("OUT_DIR").unwrap()).join("addon_modules.rs"), modules)
        .expect("write addon module manifest");
    tauri_build::build()
}
