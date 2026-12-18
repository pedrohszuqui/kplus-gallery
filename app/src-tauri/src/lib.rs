mod scraper_service;
mod storage;
mod updater;

use scraper_service::{BookMetadata, BookSearchResult};
use tauri::AppHandle;
use updater::{AppVersionInfo, UpdateApplyResult, UpdateCheckResult};

#[tauri::command]
async fn search_books(query: String, source: String) -> Result<Vec<BookSearchResult>, String> {
    scraper_service::search_books(&query, &source).await
}

#[tauri::command]
async fn search_next_in_series(
    series: String,
    target_volume: String,
    author: String,
    source: String,
) -> Result<Vec<BookSearchResult>, String> {
    scraper_service::search_next_in_series(&series, &target_volume, &author, &source).await
}

#[tauri::command]
async fn search_more_by_author(
    author: String,
    source: String,
) -> Result<Vec<BookSearchResult>, String> {
    scraper_service::search_more_by_author(&author, &source).await
}

#[tauri::command]
async fn fetch_book_metadata(url: String) -> Result<BookMetadata, String> {
    scraper_service::fetch_book_from_url(&url).await
}

#[tauri::command]
fn load_library(app: AppHandle, scope: Option<String>) -> Result<Option<String>, String> {
    storage::load_library(&app, scope.as_deref())
}

#[tauri::command]
fn save_library(app: AppHandle, scope: Option<String>, data: String) -> Result<(), String> {
    storage::save_library(&app, scope.as_deref(), &data)
}

#[tauri::command]
fn get_app_version(app: AppHandle) -> AppVersionInfo {
    updater::get_app_version(&app)
}

#[tauri::command]
async fn check_for_updates(app: AppHandle) -> Result<UpdateCheckResult, String> {
    updater::check_for_updates(&app).await
}

#[tauri::command]
async fn download_and_apply_update(
    app: AppHandle,
    asset_url: String,
    asset_name: String,
) -> Result<UpdateApplyResult, String> {
    updater::download_and_apply_update(&app, &asset_url, &asset_name).await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            search_books,
            search_next_in_series,
            search_more_by_author,
            fetch_book_metadata,
            load_library,
            save_library,
            get_app_version,
            check_for_updates,
            download_and_apply_update,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
