use std::fs;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

fn sanitize_scope(scope: &str) -> String {
    let cleaned: String = scope
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .take(80)
        .collect();
    if cleaned.is_empty() {
        "guest".to_string()
    } else {
        cleaned
    }
}

fn library_file_path(app: &AppHandle, scope: &str) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Não foi possível localizar a pasta de dados do app: {e}"))?;
    fs::create_dir_all(&dir)
        .map_err(|e| format!("Não foi possível criar a pasta de dados do app: {e}"))?;
    let safe = sanitize_scope(scope);
    Ok(dir.join(format!("library_{safe}.json")))
}

pub fn load_library(app: &AppHandle, scope: Option<&str>) -> Result<Option<String>, String> {
    let path = library_file_path(app, scope.unwrap_or("guest"))?;
    if !path.exists() {
        return Ok(None);
    }
    let content = fs::read_to_string(&path)
        .map_err(|e| format!("Erro ao ler biblioteca local: {e}"))?;
    Ok(Some(content))
}

pub fn save_library(app: &AppHandle, scope: Option<&str>, data: &str) -> Result<(), String> {
    let path = library_file_path(app, scope.unwrap_or("guest"))?;
    let tmp_path = path.with_extension("json.tmp");
    fs::write(&tmp_path, data)
        .map_err(|e| format!("Erro ao gravar arquivo temporário: {e}"))?;
    fs::rename(&tmp_path, &path).or_else(|_| {
        fs::write(&path, data).map_err(|e| format!("Erro ao salvar biblioteca local: {e}"))
    })?;
    Ok(())
}
