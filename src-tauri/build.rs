use std::path::{Path, PathBuf};

fn main() {
    stand_in_for_mcp();
    // The icons are compiled into the binary (the Dock icon of `tauri dev`
    // among them), and cargo does not otherwise notice when one changes.
    println!("cargo:rerun-if-changed=icons");
    tauri_build::build()
}

/// The installers carry `kashshaf-mcp` beside the app (`bundle.externalBin`),
/// and tauri-build refuses to compile this crate unless
/// `binaries/kashshaf-mcp-<target>` exists. `tauri build` puts the real one
/// there first (`mcp/bundle.mjs`, the beforeBuildCommand). For everything else
/// (`cargo check`, the tests, `tauri dev`) this fills the gap: with the one
/// cargo already built in this target directory (`kashshaf-mcp-server`, named
/// apart so that the copy tauri-build makes here cannot overwrite it), else with an
/// empty file, which the app reports as "not installed".
fn stand_in_for_mcp() {
    let target = std::env::var("TARGET").unwrap_or_default();
    let ext = if target.contains("windows") { ".exe" } else { "" };
    let dir = Path::new(&std::env::var("CARGO_MANIFEST_DIR").unwrap_or_default()).join("binaries");
    let want = dir.join(format!("kashshaf-mcp-{target}{ext}"));
    println!("cargo:rerun-if-changed={}", want.display());
    if want.exists() {
        return;
    }
    let _ = std::fs::create_dir_all(&dir);
    // OUT_DIR is <target dir>/<profile>/build/<crate>-<hash>/out, or with
    // cargo's newer layout .../build/<crate>/<hash>/out: the profile folder is
    // the one that holds `build`, however deep that is.
    let built = std::env::var_os("OUT_DIR")
        .map(PathBuf::from)
        .and_then(|out| {
            out.ancestors()
                .find(|a| a.file_name().is_some_and(|n| n == "build"))
                .and_then(Path::parent)
                .map(|profile| profile.join(format!("kashshaf-mcp-server{ext}")))
        })
        .filter(|b| b.metadata().map(|m| m.len() > 0).unwrap_or(false));
    match built {
        Some(b) => {
            let _ = std::fs::copy(b, &want);
        }
        None => {
            let _ = std::fs::write(&want, b"");
            println!("cargo:warning=kashshaf-mcp is an empty stand-in; `npm run bundle:mcp` builds the real one");
        }
    }
}
