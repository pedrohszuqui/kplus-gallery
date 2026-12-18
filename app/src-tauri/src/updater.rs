use reqwest::header::{HeaderMap, HeaderValue, ACCEPT, USER_AGENT};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::time::Duration;
use tauri::AppHandle;

const RELEASES_API_URL: &str =
    "https://api.github.com/repos/pedrohszuqui/kplus-gallery/releases/latest";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppVersionInfo {
    pub version: String,
    pub platform: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: String,
    pub has_update: bool,
    pub release_name: String,
    pub release_notes: String,
    pub release_url: String,
    pub published_at: String,
    pub platform: String,
    pub asset_name: String,
    pub asset_url: String,
    pub asset_size: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateApplyResult {
    pub action: String,
    pub message: String,
    pub file_path: String,
}

pub fn current_platform() -> &'static str {
    #[cfg(target_os = "windows")]
    {
        return "windows";
    }
    #[cfg(target_os = "android")]
    {
        return "android";
    }
    #[cfg(not(any(target_os = "windows", target_os = "android")))]
    {
        return "other";
    }
}

pub fn get_app_version(app: &AppHandle) -> AppVersionInfo {
    AppVersionInfo {
        version: app.package_info().version.to_string(),
        platform: current_platform().to_string(),
    }
}

fn parse_semver(raw: &str) -> (u64, u64, u64) {
    let trimmed = raw.trim().trim_start_matches(['v', 'V']);
    let core = trimmed.split(['-', '+']).next().unwrap_or(trimmed);
    let mut parts = core.split('.');
    let major = parts.next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
    let minor = parts.next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
    let patch = parts.next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
    (major, minor, patch)
}

pub fn is_newer_version(latest: &str, current: &str) -> bool {
    parse_semver(latest) > parse_semver(current)
}

fn is_allowed_download_url(url: &str) -> bool {
    let trimmed = url.trim();
    if !trimmed.starts_with("https://") {
        return false;
    }
    let after_scheme = &trimmed["https://".len()..];
    let host = after_scheme
        .split(['/', '?', '#'])
        .next()
        .unwrap_or("")
        .to_lowercase();
    matches!(
        host.as_str(),
        "github.com"
            | "objects.githubusercontent.com"
            | "release-assets.githubusercontent.com"
            | "github-releases.githubusercontent.com"
    )
}

#[cfg(target_os = "windows")]
fn sanitize_filename(name: &str, fallback: &str) -> String {
    let cleaned: String = name
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '.' || *c == '-' || *c == '_')
        .take(120)
        .collect();
    if cleaned.is_empty() || cleaned.starts_with('.') {
        fallback.to_string()
    } else {
        cleaned
    }
}

fn pick_platform_asset(assets: &[Value], platform: &str) -> (String, String, u64) {
    let expected_ext = match platform {
        "windows" => ".exe",
        "android" => ".apk",
        _ => return (String::new(), String::new(), 0),
    };

    let mut best: Option<(i32, String, String, u64)> = None;

    for asset in assets {
        let name = asset
            .get("name")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim();
        let url = asset
            .get("browser_download_url")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim();
        let size = asset.get("size").and_then(|v| v.as_u64()).unwrap_or(0);

        if name.is_empty() || url.is_empty() {
            continue;
        }
        let lower = name.to_lowercase();
        if !lower.ends_with(expected_ext) {
            continue;
        }

        let mut score = 10;
        if platform == "windows" && lower.contains("windows") {
            score += 5;
        }
        if platform == "android" && (lower.contains("arm64") || lower.contains("android")) {
            score += 5;
        }

        let replace = match &best {
            None => true,
            Some((best_score, _, _, _)) => score > *best_score,
        };
        if replace {
            best = Some((score, name.to_string(), url.to_string(), size));
        }
    }

    match best {
        Some((_, name, url, size)) => (name, url, size),
        None => (String::new(), String::new(), 0),
    }
}

fn build_github_client(current_version: &str, timeout_secs: u64) -> Result<reqwest::Client, String> {
    let mut headers = HeaderMap::new();
    let ua = format!("GaleriaDeLivros-Updater/{current_version}");
    headers.insert(
        USER_AGENT,
        HeaderValue::from_str(&ua).unwrap_or_else(|_| HeaderValue::from_static("GaleriaDeLivros-Updater")),
    );
    headers.insert(
        ACCEPT,
        HeaderValue::from_static("application/vnd.github+json"),
    );

    reqwest::Client::builder()
        .default_headers(headers)
        .timeout(Duration::from_secs(timeout_secs))
        .redirect(reqwest::redirect::Policy::limited(10))
        .build()
        .map_err(|e| format!("Falha ao iniciar cliente HTTP: {e}"))
}

pub async fn check_for_updates(app: &AppHandle) -> Result<UpdateCheckResult, String> {
    let current_version = app.package_info().version.to_string();
    let platform = current_platform();
    let client = build_github_client(&current_version, 20)?;

    let resp = client
        .get(RELEASES_API_URL)
        .send()
        .await
        .map_err(|e| format!("Não foi possível conectar ao GitHub: {e}"))?;

    let status = resp.status();
    if status.as_u16() == 403 || status.as_u16() == 429 {
        return Err(
            "Limite de consultas da API do GitHub atingido temporariamente. Tente novamente em alguns minutos."
                .to_string(),
        );
    }
    if !status.is_success() {
        return Err(format!("O GitHub retornou status HTTP {}.", status.as_u16()));
    }

    let json: Value = resp
        .json()
        .await
        .map_err(|e| format!("Resposta inválida da API do GitHub: {e}"))?;

    let tag_name = json
        .get("tag_name")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim();
    let latest_version = tag_name.trim_start_matches(['v', 'V']).to_string();
    if latest_version.is_empty() {
        return Err("Nenhuma versão publicada encontrada no GitHub Releases.".to_string());
    }

    let release_name = json
        .get("name")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| format!("v{latest_version}"));
    let release_notes = json
        .get("body")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    let release_url = json
        .get("html_url")
        .and_then(|v| v.as_str())
        .unwrap_or("https://github.com/pedrohszuqui/kplus-gallery/releases")
        .to_string();
    let published_at = json
        .get("published_at")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    let assets = json
        .get("assets")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();

    let (asset_name, asset_url, asset_size) = pick_platform_asset(&assets, platform);
    let has_update = is_newer_version(&latest_version, &current_version);

    Ok(UpdateCheckResult {
        current_version,
        latest_version,
        has_update,
        release_name,
        release_notes,
        release_url,
        published_at,
        platform: platform.to_string(),
        asset_name,
        asset_url,
        asset_size,
    })
}

pub async fn download_and_apply_update(
    app: &AppHandle,
    asset_url: &str,
    asset_name: &str,
) -> Result<UpdateApplyResult, String> {
    if !is_allowed_download_url(asset_url) {
        return Err("URL de download não autorizada (use apenas GitHub Releases).".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        let current_version = app.package_info().version.to_string();
        let client = build_github_client(&current_version, 240)?;

        let resp = client
            .get(asset_url)
            .header(ACCEPT, HeaderValue::from_static("application/octet-stream"))
            .send()
            .await
            .map_err(|e| format!("Falha ao baixar atualização: {e}"))?;

        if !resp.status().is_success() {
            return Err(format!(
                "Erro ao baixar arquivo do GitHub (HTTP {}).",
                resp.status().as_u16()
            ));
        }

        let bytes = resp
            .bytes()
            .await
            .map_err(|e| format!("Erro ao ler bytes da atualização: {e}"))?;

        if bytes.len() < 100_000 {
            return Err("Arquivo baixado parece incompleto ou corrompido.".to_string());
        }

        return apply_windows_update(app, &bytes, asset_name);
    }

    #[cfg(target_os = "android")]
    {
        let _ = (app, asset_name);
        return Ok(UpdateApplyResult {
            action: "open_browser".to_string(),
            message: "Abrindo download oficial no navegador do Android…".to_string(),
            file_path: asset_url.to_string(),
        });
    }

    #[cfg(not(any(target_os = "windows", target_os = "android")))]
    {
        let _ = (app, asset_url, asset_name);
        Err("Atualização automática suportada apenas no Windows e Android.".to_string())
    }
}

#[cfg(target_os = "windows")]
fn apply_windows_update(
    app: &AppHandle,
    bytes: &[u8],
    asset_name: &str,
) -> Result<UpdateApplyResult, String> {
    use std::fs;
    use std::os::windows::process::CommandExt;
    use std::path::PathBuf;
    const CREATE_NO_WINDOW: u32 = 0x08000000;

    if bytes.len() < 2 || &bytes[0..2] != b"MZ" {
        return Err("O arquivo baixado não é um executável Windows válido (.exe).".to_string());
    }

    let current_exe = std::env::current_exe()
        .map_err(|e| format!("Não foi possível localizar o executável atual: {e}"))?;
    let exe_dir = current_exe
        .parent()
        .ok_or_else(|| "Diretório do executável inválido.".to_string())?;

    let safe_name = sanitize_filename(asset_name, "GaleriaDeLivros-CloudSync-Windows.exe");
    let staged_in_dir = exe_dir.join(format!("{safe_name}.update.exe"));

    if fs::write(&staged_in_dir, bytes).is_ok() {
        let pid = std::process::id();
        let bat_path = std::env::temp_dir().join(format!("galeria_update_{pid}.cmd"));
        let current_str = current_exe.to_string_lossy().replace('"', "");
        let staged_str = staged_in_dir.to_string_lossy().replace('"', "");

        let script = format!(
            "@echo off\r\n\
             setlocal\r\n\
             set \"SRC={staged_str}\"\r\n\
             set \"DST={current_str}\"\r\n\
             for /L %%i in (1,1,25) do (\r\n\
               timeout /t 1 /nobreak >nul\r\n\
               move /Y \"%SRC%\" \"%DST%\" >nul 2>&1\r\n\
               if not exist \"%SRC%\" goto launch\r\n\
             )\r\n\
             :launch\r\n\
             if exist \"%DST%\" start \"\" \"%DST%\"\r\n\
             del \"%~f0\" >nul 2>&1\r\n"
        );

        fs::write(&bat_path, script)
            .map_err(|e| format!("Erro ao preparar script de atualização: {e}"))?;

        std::process::Command::new("cmd.exe")
            .args(["/C", &bat_path.to_string_lossy()])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("Erro ao iniciar atualização automática: {e}"))?;

        let app_clone = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(650));
            app_clone.exit(0);
        });

        Ok(UpdateApplyResult {
            action: "restarting".to_string(),
            message: "Atualização baixada! Reiniciando o aplicativo para aplicar a nova versão…"
                .to_string(),
            file_path: current_exe.to_string_lossy().to_string(),
        })
    } else {
        // Fallback when running from a read-only directory: save to temp and launch new binary
        let fallback_path: PathBuf = std::env::temp_dir().join(&safe_name);
        fs::write(&fallback_path, bytes)
            .map_err(|e| format!("Não foi possível salvar a atualização: {e}"))?;

        std::process::Command::new(&fallback_path)
            .spawn()
            .map_err(|e| format!("Erro ao abrir nova versão: {e}"))?;

        Ok(UpdateApplyResult {
            action: "launched_new".to_string(),
            message: format!(
                "Nova versão salva e aberta a partir de {}.",
                fallback_path.to_string_lossy()
            ),
            file_path: fallback_path.to_string_lossy().to_string(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn test_semver_compare() {
        assert!(is_newer_version("v2.3.0", "2.2.0"));
        assert!(is_newer_version("2.10.0", "2.3.0"));
        assert!(is_newer_version("3.0.0", "2.9.9"));
        assert!(!is_newer_version("v2.3.0", "2.3.0"));
        assert!(!is_newer_version("2.2.0", "2.3.0"));
    }

    #[test]
    fn test_allowed_urls() {
        assert!(is_allowed_download_url(
            "https://github.com/pedrohszuqui/kplus-gallery/releases/download/v2.3.0/app.exe"
        ));
        assert!(is_allowed_download_url(
            "https://objects.githubusercontent.com/github-production-release-asset/123"
        ));
        assert!(!is_allowed_download_url("http://github.com/evil.exe"));
        assert!(!is_allowed_download_url("https://evil.example.com/app.exe"));
    }

    #[test]
    fn test_pick_platform_asset() {
        let assets = vec![
            json!({
                "name": "GaleriaDeLivros-CloudSync-Android-arm64.apk",
                "browser_download_url": "https://github.com/pedrohszuqui/kplus-gallery/releases/download/v2.3.0/GaleriaDeLivros-CloudSync-Android-arm64.apk",
                "size": 9500000
            }),
            json!({
                "name": "GaleriaDeLivros-CloudSync-Windows.exe",
                "browser_download_url": "https://github.com/pedrohszuqui/kplus-gallery/releases/download/v2.3.0/GaleriaDeLivros-CloudSync-Windows.exe",
                "size": 6300000
            }),
        ];
        let (win_name, _, win_size) = pick_platform_asset(&assets, "windows");
        assert_eq!(win_name, "GaleriaDeLivros-CloudSync-Windows.exe");
        assert_eq!(win_size, 6300000);

        let (and_name, _, and_size) = pick_platform_asset(&assets, "android");
        assert_eq!(and_name, "GaleriaDeLivros-CloudSync-Android-arm64.apk");
        assert_eq!(and_size, 9500000);
    }
}
