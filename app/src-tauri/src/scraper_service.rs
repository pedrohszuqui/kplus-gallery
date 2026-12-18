use regex::Regex;
use reqwest::header::{HeaderMap, HeaderValue, ACCEPT, ACCEPT_LANGUAGE, USER_AGENT};
use scraper::{Html, Selector};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::time::Duration;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BookSearchResult {
    pub title: String,
    pub author: String,
    pub series: String,
    pub volume: String,
    pub cover: String,
    pub source: String,
    pub source_url: String,
    pub asin_isbn: String,
    #[serde(default)]
    pub total_chapters: Option<u32>,
    #[serde(default)]
    pub content_type: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BookMetadata {
    pub title: String,
    pub author: String,
    pub series: String,
    pub volume: String,
    pub cover: String,
    pub source: String,
    pub source_url: String,
    pub asin_isbn: String,
    #[serde(default)]
    pub total_chapters: Option<u32>,
    #[serde(default)]
    pub content_type: String,
}

fn build_http_client() -> Result<reqwest::Client, String> {
    let mut headers = HeaderMap::new();
    headers.insert(
        USER_AGENT,
        HeaderValue::from_static(
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36",
        ),
    );
    headers.insert(
        ACCEPT,
        HeaderValue::from_static(
            "text/html,application/xhtml+xml,application/xml;q=0.9,application/json;q=0.8,*/*;q=0.7",
        ),
    );
    headers.insert(
        ACCEPT_LANGUAGE,
        HeaderValue::from_static("en-US,en;q=0.9,pt-BR;q=0.8,pt;q=0.7"),
    );

    reqwest::Client::builder()
        .default_headers(headers)
        .timeout(Duration::from_secs(18))
        .redirect(reqwest::redirect::Policy::limited(10))
        .build()
        .map_err(|e| format!("Falha ao iniciar cliente HTTP: {e}"))
}

fn normalize_whitespace(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ").trim().to_string()
}

fn upgrade_goodreads_cover(url: &str) -> String {
    let trimmed = url.trim();
    if trimmed.is_empty() || trimmed.contains("nophoto") {
        return String::new();
    }
    let re = Regex::new(r"\._(?:SX|SY|UX|UY|CR)[0-9,]+_\.").unwrap();
    if re.is_match(trimmed) {
        re.replace(trimmed, "._SY475_.").to_string()
    } else {
        trimmed.to_string()
    }
}

fn upgrade_amazon_cover(url: &str) -> String {
    let trimmed = url.trim();
    if trimmed.is_empty() || trimmed.contains("transparent-pixel") {
        return String::new();
    }
    let re = Regex::new(r"\._[A-Za-z0-9_,]+_\.(jpg|jpeg|png|webp)").unwrap();
    if re.is_match(trimmed) {
        re.replace(trimmed, "._SL500_.$1").to_string()
    } else {
        trimmed.to_string()
    }
}

fn extract_series_and_volume(title: &str) -> (String, String) {
    // Pattern 1: Goodreads style "(Series Name, #2)" or "(Series Name #2)"
    let re_gr = Regex::new(r"\(([^()]+?)(?:,\s*|\s+)#(\d+(?:\.\d+)?)\)\s*$").unwrap();
    if let Some(cap) = re_gr.captures(title) {
        let series = normalize_whitespace(&cap[1]);
        let vol = cap[2].to_string();
        if !series.is_empty() {
            return (series, vol);
        }
    }

    // Pattern 2: Amazon style "(Series Name Book 2)" or "(Series Name, Book 2)" or "(Series Name Vol. 2)"
    let re_amz = Regex::new(
        r"(?i)\(([^()]+?)(?:,?\s+(?:Book|Vol\.?|Volume|Livro|Tomo)\s*#?\s*(\d+))\)",
    )
    .unwrap();
    if let Some(cap) = re_amz.captures(title) {
        let series = normalize_whitespace(&cap[1]);
        let vol = cap[2].to_string();
        if !series.is_empty() {
            return (series, vol);
        }
    }

    // Pattern 3: "Series Name: Book 2" or "Series Name Book 2"
    let re_inline = Regex::new(
        r"(?i)^([^:(\-]+?)(?::|\s)\s*(?:Book|Vol\.?|Volume|Livro)\s*#?\s*(\d+)\b",
    )
    .unwrap();
    if let Some(cap) = re_inline.captures(title) {
        let series = normalize_whitespace(&cap[1]);
        let vol = cap[2].to_string();
        if series.len() >= 3 && !series.to_lowercase().starts_with("book ") {
            return (series, vol);
        }
    }

    ("Avulso".to_string(), String::new())
}

fn parse_goodreads_series_label(text: &str) -> (String, String) {
    let cleaned = normalize_whitespace(text);
    if cleaned.is_empty() {
        return ("Avulso".to_string(), String::new());
    }
    let re = Regex::new(r"^(.+?)\s*#(\d+(?:\.\d+)?)\b").unwrap();
    if let Some(cap) = re.captures(&cleaned) {
        return (normalize_whitespace(&cap[1]), cap[2].to_string());
    }
    (cleaned, String::new())
}

fn parse_amazon_series_label(text: &str) -> (String, String) {
    let cleaned = normalize_whitespace(text);
    if cleaned.is_empty() {
        return ("Avulso".to_string(), String::new());
    }
    // "Book 2 of 4: Arcane Academy" or "Livro 2 de 4: Série X"
    let re_of = Regex::new(r"(?i)(?:Book|Livro|Vol\.?|Volume)\s+(\d+)(?:\s+(?:of|de)\s+\d+)?\s*[:\-–]\s*(.+)$").unwrap();
    if let Some(cap) = re_of.captures(&cleaned) {
        return (normalize_whitespace(&cap[2]), cap[1].to_string());
    }
    // "Part of: Arcane Academy (4 books)"
    let re_part = Regex::new(r"(?i)(?:Part of|Parte de):\s*([^(]+)").unwrap();
    if let Some(cap) = re_part.captures(&cleaned) {
        return (normalize_whitespace(&cap[1]), String::new());
    }
    (cleaned, String::new())
}

fn is_amazon_captcha(html: &str) -> bool {
    let lower = html.to_lowercase();
    lower.contains("validatecaptcha")
        || lower.contains("type the characters you see in this image")
        || lower.contains("digite os caracteres que você vê nesta imagem")
        || lower.contains("sorry, we just need to make sure you're not a robot")
        || lower.contains("api-services-support@amazon.com")
}

fn extract_asin_from_url(url: &str) -> String {
    let re = Regex::new(r"(?i)/(?:dp|gp/product|gp/aw/d)/([A-Z0-9]{10})(?:[/?#]|$)").unwrap();
    if let Some(cap) = re.captures(url) {
        return cap[1].to_uppercase();
    }
    String::new()
}

pub async fn search_books(query: &str, source: &str) -> Result<Vec<BookSearchResult>, String> {
    let q = query.trim();
    if q.is_empty() {
        return Err("Digite um título, autor, ISBN, ASIN ou cole uma URL.".to_string());
    }

    // If the user pasted a direct URL, fetch it directly and return as single result
    if q.starts_with("http://") || q.starts_with("https://") {
        let meta = fetch_book_from_url(q).await?;
        return Ok(vec![BookSearchResult {
            title: meta.title,
            author: meta.author,
            series: meta.series,
            volume: meta.volume,
            cover: meta.cover,
            source: meta.source,
            source_url: meta.source_url,
            asin_isbn: meta.asin_isbn,
            total_chapters: meta.total_chapters,
            content_type: meta.content_type,
        }]);
    }

    match source {
        "amazon" => search_amazon(q, "www.amazon.com").await,
        "amazon_br" => search_amazon(q, "www.amazon.com.br").await,
        "scribblehub" => search_scribblehub(q).await,
        "ao3" => search_ao3(q).await,
        _ => search_goodreads(q).await,
    }
}

fn primary_author_name(author: &str) -> String {
    normalize_whitespace(author.split(',').next().unwrap_or(author))
}

fn parse_volume_num(vol: &str) -> Option<f64> {
    let cleaned = vol.trim().trim_start_matches('#');
    cleaned.parse::<f64>().ok()
}

fn dedupe_results(items: Vec<BookSearchResult>) -> Vec<BookSearchResult> {
    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::new();
    for item in items {
        let key = if !item.asin_isbn.is_empty() {
            format!("asin:{}", item.asin_isbn.to_lowercase())
        } else if !item.source_url.is_empty() {
            format!("url:{}", item.source_url.split('?').next().unwrap_or(&item.source_url).to_lowercase())
        } else {
            format!("t:{}::{}", item.title.to_lowercase(), item.author.to_lowercase())
        };
        if seen.insert(key) {
            out.push(item);
        }
    }
    out
}

pub async fn search_next_in_series(
    series: &str,
    target_volume: &str,
    author: &str,
    source: &str,
) -> Result<Vec<BookSearchResult>, String> {
    let series_clean = normalize_whitespace(series);
    if series_clean.is_empty() || series_clean.eq_ignore_ascii_case("avulso") {
        return Err("Este livro não pertence a uma série.".to_string());
    }
    let author_primary = primary_author_name(author);
    let vol_clean = normalize_whitespace(target_volume);
    let target_num = parse_volume_num(&vol_clean);

    let mut combined: Vec<BookSearchResult> = Vec::new();

    match source {
        "amazon" | "amazon_br" => {
            let domain = if source == "amazon_br" { "www.amazon.com.br" } else { "www.amazon.com" };
            let q1 = if !vol_clean.is_empty() {
                format!("{series_clean} Book {vol_clean} {author_primary}")
            } else {
                format!("{series_clean} {author_primary}")
            };
            match search_amazon(&q1, domain).await {
                Ok(mut res) => combined.append(&mut res),
                Err(e) if combined.is_empty() => return Err(e),
                Err(_) => {}
            }
            if combined.len() < 4 && !vol_clean.is_empty() {
                let q2 = format!("{series_clean} {author_primary}");
                if let Ok(mut res) = search_amazon(&q2, domain).await {
                    combined.append(&mut res);
                }
            }
        }
        _ => {
            // Goodreads: combine exact next-volume query + series+author HTML search for full series coverage
            if !vol_clean.is_empty() {
                let q_exact = format!("{series_clean} #{vol_clean}");
                if let Ok(mut res) = search_goodreads(&q_exact).await {
                    combined.append(&mut res);
                }
            }
            let q_series = format!("{series_clean} {author_primary}");
            if let Ok(mut res) = search_goodreads_html(&q_series, None).await {
                combined.append(&mut res);
            }
            if combined.is_empty() {
                if let Ok(mut res) = search_goodreads(&q_series).await {
                    combined.append(&mut res);
                }
            }
        }
    }

    let mut results = dedupe_results(combined);
    let series_lower = series_clean.to_lowercase();
    let author_lower = author_primary.to_lowercase();

    // Rank: exact target volume in series > higher volumes in series > same series > author match
    results.sort_by_key(|r| {
        let title_l = r.title.to_lowercase();
        let ser_l = r.series.to_lowercase();
        let auth_l = r.author.to_lowercase();
        let in_series = ser_l.contains(&series_lower) || title_l.contains(&series_lower);
        let auth_match = !author_lower.is_empty() && auth_l.contains(&author_lower);
        let r_vol = parse_volume_num(&r.volume);

        let exact_vol = match (target_num, r_vol) {
            (Some(t), Some(v)) => (v - t).abs() < 0.01,
            _ => !vol_clean.is_empty() && (title_l.contains(&format!("#{vol_clean}")) || title_l.contains(&format!("book {vol_clean}"))),
        };
        let after_target = match (target_num, r_vol) {
            (Some(t), Some(v)) => v > t,
            _ => false,
        };

        let tier: i32 = if in_series && exact_vol {
            0
        } else if in_series && after_target {
            1
        } else if in_series && auth_match {
            2
        } else if in_series {
            3
        } else if auth_match {
            4
        } else {
            5
        };
        let vol_order = r_vol.map(|v| (v * 10.0) as i32).unwrap_or(9999);
        (tier, vol_order)
    });

    results.truncate(16);
    Ok(results)
}

pub async fn search_more_by_author(
    author: &str,
    source: &str,
) -> Result<Vec<BookSearchResult>, String> {
    let author_primary = primary_author_name(author);
    if author_primary.is_empty() {
        return Err("Autor não informado.".to_string());
    }

    let mut combined: Vec<BookSearchResult> = Vec::new();

    match source {
        "amazon" => {
            combined = search_amazon(&author_primary, "www.amazon.com").await?;
        }
        "amazon_br" => {
            combined = search_amazon(&author_primary, "www.amazon.com.br").await?;
        }
        _ => {
            if let Ok(mut res) = search_goodreads_html(&author_primary, Some("author")).await {
                combined.append(&mut res);
            }
            if combined.len() < 8 {
                if let Ok(mut res) = search_goodreads(&author_primary).await {
                    combined.append(&mut res);
                }
            }
        }
    }

    let mut results = dedupe_results(combined);
    let author_lower = author_primary.to_lowercase();
    results.sort_by_key(|r| {
        let a = r.author.to_lowercase();
        if a == author_lower {
            0
        } else if a.contains(&author_lower) {
            1
        } else {
            2
        }
    });
    results.truncate(20);
    Ok(results)
}

async fn search_goodreads(query: &str) -> Result<Vec<BookSearchResult>, String> {
    let client = build_http_client()?;
    let encoded = urlencoding::encode(query);
    let ac_url = format!("https://www.goodreads.com/book/auto_complete?format=json&q={encoded}");

    let mut results: Vec<BookSearchResult> = Vec::new();

    if let Ok(resp) = client.get(&ac_url).send().await {
        if resp.status().is_success() {
            if let Ok(items) = resp.json::<Vec<Value>>().await {
                for item in items.into_iter().take(12) {
                    let raw_title = item
                        .get("title")
                        .and_then(|v| v.as_str())
                        .or_else(|| item.get("bookTitleBare").and_then(|v| v.as_str()))
                        .unwrap_or("");
                    let title = normalize_whitespace(raw_title);
                    if title.is_empty() {
                        continue;
                    }
                    let author = item
                        .get("author")
                        .and_then(|a| a.get("name"))
                        .and_then(|v| v.as_str())
                        .map(normalize_whitespace)
                        .unwrap_or_default();
                    let raw_img = item
                        .get("imageUrl")
                        .and_then(|v| v.as_str())
                        .unwrap_or("");
                    let cover = upgrade_goodreads_cover(raw_img);
                    let book_path = item
                        .get("bookUrl")
                        .and_then(|v| v.as_str())
                        .unwrap_or("");
                    let source_url = if book_path.starts_with("http") {
                        book_path.to_string()
                    } else if !book_path.is_empty() {
                        format!("https://www.goodreads.com{book_path}")
                    } else {
                        String::new()
                    };
                    let (series, volume) = extract_series_and_volume(&title);
                    let clean_title = item
                        .get("bookTitleBare")
                        .and_then(|v| v.as_str())
                        .map(normalize_whitespace)
                        .filter(|s| !s.is_empty())
                        .unwrap_or(title);

                    results.push(BookSearchResult {
                        title: clean_title,
                        author,
                        series,
                        volume,
                        cover,
                        source: "goodreads".to_string(),
                        source_url,
                        asin_isbn: String::new(),
                        total_chapters: None,
                        content_type: String::new(),
                    });
                }
            }
        }
    }

    if !results.is_empty() {
        return Ok(results);
    }

    // Fallback to HTML search on Goodreads
    search_goodreads_html(query, None).await
}

async fn search_goodreads_html(
    query: &str,
    field: Option<&str>,
) -> Result<Vec<BookSearchResult>, String> {
    let client = build_http_client()?;
    let encoded = urlencoding::encode(query);
    let search_url = match field {
        Some(f) => format!("https://www.goodreads.com/search?q={encoded}&search_type=books&search%5Bfield%5D={f}"),
        None => format!("https://www.goodreads.com/search?q={encoded}"),
    };
    let html = client
        .get(&search_url)
        .send()
        .await
        .map_err(|e| format!("Erro de conexão com o Goodreads: {e}"))?
        .text()
        .await
        .map_err(|e| format!("Erro ao ler resposta do Goodreads: {e}"))?;

    let mut results: Vec<BookSearchResult> = Vec::new();
    let document = Html::parse_document(&html);
    let row_sel = Selector::parse("tr[itemtype='http://schema.org/Book']").unwrap();
    let title_sel = Selector::parse("a.bookTitle").unwrap();
    let author_sel = Selector::parse("a.authorName").unwrap();
    let img_sel = Selector::parse("img.bookCover").unwrap();

    for row in document.select(&row_sel).take(20) {
        let title_el = match row.select(&title_sel).next() {
            Some(el) => el,
            None => continue,
        };
        let raw_title = normalize_whitespace(&title_el.text().collect::<String>());
        if raw_title.is_empty() {
            continue;
        }
        let href = title_el.value().attr("href").unwrap_or("");
        let source_url = if href.starts_with("http") {
            href.to_string()
        } else if !href.is_empty() {
            format!("https://www.goodreads.com{href}")
        } else {
            String::new()
        };
        let authors: Vec<String> = row
            .select(&author_sel)
            .map(|a| normalize_whitespace(&a.text().collect::<String>()))
            .filter(|s| !s.is_empty())
            .collect();
        let cover = row
            .select(&img_sel)
            .next()
            .and_then(|i| i.value().attr("src"))
            .map(upgrade_goodreads_cover)
            .unwrap_or_default();
        let (series, volume) = extract_series_and_volume(&raw_title);

        results.push(BookSearchResult {
            title: raw_title,
            author: authors.join(", "),
            series,
            volume,
            cover,
            source: "goodreads".to_string(),
            source_url,
            asin_isbn: String::new(),
            total_chapters: None,
            content_type: String::new(),
        });
    }

    Ok(results)
}

async fn search_amazon(query: &str, domain: &str) -> Result<Vec<BookSearchResult>, String> {
    let client = build_http_client()?;

    // If user typed a direct ASIN (10 alphanumeric chars starting with B0 or digits), fetch direct page
    let asin_re = Regex::new(r"(?i)^(?:B0[A-Z0-9]{8}|\d{9}[\dX])$").unwrap();
    if asin_re.is_match(query.trim()) {
        let dp_url = format!("https://{domain}/dp/{}", query.trim().to_uppercase());
        if let Ok(meta) = fetch_amazon_book(&dp_url).await {
            return Ok(vec![BookSearchResult {
                title: meta.title,
                author: meta.author,
                series: meta.series,
                volume: meta.volume,
                cover: meta.cover,
                source: meta.source,
                source_url: meta.source_url,
                asin_isbn: meta.asin_isbn,
                total_chapters: meta.total_chapters,
                content_type: meta.content_type,
            }]);
        }
    }

    let encoded = urlencoding::encode(query);
    let url = format!("https://{domain}/s?k={encoded}&i=stripbooks");
    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("Erro de conexão com a Amazon ({domain}): {e}"))?;

    let status = resp.status();
    let html = resp
        .text()
        .await
        .map_err(|e| format!("Erro ao ler resposta da Amazon: {e}"))?;

    if status.as_u16() == 503 || is_amazon_captcha(&html) {
        return Err(
            "A Amazon solicitou verificação anti-robô para busca direta. Tente colar a URL do livro ou usar a busca pelo Goodreads."
                .to_string(),
        );
    }

    let document = Html::parse_document(&html);
    let card_sel = Selector::parse("div[data-component-type='s-search-result']").unwrap();
    let title_sel = Selector::parse("h2 span").unwrap();
    let link_sel = Selector::parse("h2 a.a-link-normal").unwrap();
    let img_sel = Selector::parse("img.s-image").unwrap();
    let meta_row_sel = Selector::parse(".a-row.a-size-base.a-color-secondary").unwrap();
    let author_link_sel = Selector::parse("a.a-size-base").unwrap();

    let mut results: Vec<BookSearchResult> = Vec::new();

    for card in document.select(&card_sel).take(12) {
        let asin = card.value().attr("data-asin").unwrap_or("").trim().to_string();
        if asin.is_empty() {
            continue;
        }
        let title = card
            .select(&title_sel)
            .map(|el| normalize_whitespace(&el.text().collect::<String>()))
            .find(|t| !t.is_empty())
            .unwrap_or_default();
        if title.is_empty() {
            continue;
        }

        let source_url = card
            .select(&link_sel)
            .next()
            .and_then(|a| a.value().attr("href"))
            .map(|href| {
                if href.starts_with("http") {
                    href.to_string()
                } else {
                    format!("https://{domain}/dp/{asin}")
                }
            })
            .unwrap_or_else(|| format!("https://{domain}/dp/{asin}"));

        let cover = card
            .select(&img_sel)
            .next()
            .and_then(|img| img.value().attr("src"))
            .map(upgrade_amazon_cover)
            .unwrap_or_default();

        // Try extracting author from metadata row
        let mut author = String::new();
        if let Some(row) = card.select(&meta_row_sel).next() {
            let linked_authors: Vec<String> = row
                .select(&author_link_sel)
                .map(|a| normalize_whitespace(&a.text().collect::<String>()))
                .filter(|s| {
                    !s.is_empty()
                        && !s.to_lowercase().contains("kindle")
                        && !s.to_lowercase().contains("audible")
                        && !s.to_lowercase().contains("paperback")
                        && !s.to_lowercase().contains("capa comum")
                        && !s.to_lowercase().contains("capa dura")
                })
                .collect();

            if !linked_authors.is_empty() {
                author = linked_authors.join(", ");
            } else {
                let row_text = normalize_whitespace(&row.text().collect::<String>());
                let re_by = Regex::new(r"(?i)(?:by|por)\s+([^|]+)").unwrap();
                if let Some(cap) = re_by.captures(&row_text) {
                    author = normalize_whitespace(&cap[1]);
                }
            }
        }

        let (series, volume) = extract_series_and_volume(&title);
        results.push(BookSearchResult {
            title,
            author,
            series,
            volume,
            cover,
            source: if domain.ends_with(".br") {
                "amazon_br".to_string()
            } else {
                "amazon".to_string()
            },
            source_url,
            asin_isbn: asin,
            total_chapters: None,
            content_type: String::new(),
        });
    }

    Ok(results)
}

pub async fn fetch_book_from_url(url: &str) -> Result<BookMetadata, String> {
    let trimmed = url.trim();
    if !(trimmed.starts_with("http://") || trimmed.starts_with("https://")) {
        return Err("URL inválida. Use um link completo começando com https://".to_string());
    }

    let lower = trimmed.to_lowercase();
    if lower.contains("goodreads.com") {
        fetch_goodreads_book(trimmed).await
    } else if lower.contains("amazon.") || lower.contains("a.co/") || lower.contains("amzn.") {
        fetch_amazon_book(trimmed).await
    } else if lower.contains("scribblehub.com") {
        fetch_scribblehub_fanfic(trimmed).await
    } else if lower.contains("archiveofourown.org")
        || lower.contains("ao3.org")
        || lower.contains("archiveofourown.gay")
    {
        fetch_ao3_fanfic(trimmed).await
    } else {
        Err("URL não reconhecida. Cole um link do Goodreads, Amazon, Scribble Hub ou AO3.".to_string())
    }
}

async fn fetch_goodreads_book(url: &str) -> Result<BookMetadata, String> {
    let client = build_http_client()?;
    let resp = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("Erro ao acessar Goodreads: {e}"))?;
    let final_url = resp.url().to_string();
    let html = resp
        .text()
        .await
        .map_err(|e| format!("Erro ao ler página do Goodreads: {e}"))?;

    let document = Html::parse_document(&html);

    let mut title = String::new();
    let mut authors: Vec<String> = Vec::new();
    let mut cover = String::new();
    let mut isbn = String::new();
    let mut series = "Avulso".to_string();
    let mut volume = String::new();

    // 1. Try JSON-LD structured data (very reliable on Goodreads)
    let ld_sel = Selector::parse("script[type='application/ld+json']").unwrap();
    for script in document.select(&ld_sel) {
        let raw = script.text().collect::<String>();
        if let Ok(val) = serde_json::from_str::<Value>(&raw) {
            if val.get("@type").and_then(|t| t.as_str()) == Some("Book") {
                if let Some(n) = val.get("name").and_then(|v| v.as_str()) {
                    title = normalize_whitespace(n);
                }
                if let Some(img) = val.get("image").and_then(|v| v.as_str()) {
                    cover = upgrade_goodreads_cover(img);
                }
                if let Some(i) = val.get("isbn").and_then(|v| v.as_str()) {
                    isbn = normalize_whitespace(i);
                }
                if let Some(auth_val) = val.get("author") {
                    if let Some(arr) = auth_val.as_array() {
                        for a in arr {
                            if let Some(name) = a.get("name").and_then(|v| v.as_str()) {
                                let clean = normalize_whitespace(name);
                                if !clean.is_empty() && !authors.contains(&clean) {
                                    authors.push(clean);
                                }
                            }
                        }
                    } else if let Some(name) = auth_val.get("name").and_then(|v| v.as_str()) {
                        let clean = normalize_whitespace(name);
                        if !clean.is_empty() {
                            authors.push(clean);
                        }
                    }
                }
                break;
            }
        }
    }

    // 2. HTML selectors for title, series, authors, cover
    if title.is_empty() {
        let h1_sel = Selector::parse("h1[data-testid='bookTitle'], h1#bookTitle").unwrap();
        if let Some(el) = document.select(&h1_sel).next() {
            title = normalize_whitespace(&el.text().collect::<String>());
        }
    }

    let series_sel = Selector::parse("h3.Text__italic a, h2#bookSeries a").unwrap();
    if let Some(el) = document.select(&series_sel).next() {
        let s_text = normalize_whitespace(&el.text().collect::<String>());
        let (parsed_s, parsed_v) = parse_goodreads_series_label(&s_text);
        if parsed_s != "Avulso" {
            series = parsed_s;
            volume = parsed_v;
        }
    }

    if authors.is_empty() {
        let auth_sel = Selector::parse("span[data-testid='name'], a.authorName span").unwrap();
        for el in document.select(&auth_sel).take(5) {
            let clean = normalize_whitespace(&el.text().collect::<String>());
            if !clean.is_empty() && !authors.contains(&clean) {
                authors.push(clean);
            }
        }
    }

    if cover.is_empty() {
        let og_sel = Selector::parse("meta[property='og:image']").unwrap();
        if let Some(el) = document.select(&og_sel).next() {
            if let Some(c) = el.value().attr("content") {
                cover = upgrade_goodreads_cover(c);
            }
        }
    }

    if series == "Avulso" && !title.is_empty() {
        let (s, v) = extract_series_and_volume(&title);
        series = s;
        volume = v;
    }

    if title.is_empty() {
        return Err("Não foi possível extrair os metadados desta página do Goodreads.".to_string());
    }

    Ok(BookMetadata {
        title,
        author: authors.join(", "),
        series,
        volume,
        cover,
        source: "goodreads".to_string(),
        source_url: final_url,
        asin_isbn: isbn,
        total_chapters: None,
        content_type: String::new(),
    })
}

async fn fetch_amazon_book(url: &str) -> Result<BookMetadata, String> {
    let client = build_http_client()?;
    let resp = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("Erro ao acessar Amazon: {e}"))?;

    let status = resp.status();
    let final_url = resp.url().to_string();
    let html = resp
        .text()
        .await
        .map_err(|e| format!("Erro ao ler página da Amazon: {e}"))?;

    if status.as_u16() == 503 || is_amazon_captcha(&html) {
        return Err(
            "A Amazon exibiu verificação anti-robô ao carregar esta página. Tente buscar o mesmo livro pelo Goodreads ou preencha os campos manualmente."
                .to_string(),
        );
    }

    let document = Html::parse_document(&html);

    // Title
    let title_sel = Selector::parse("#productTitle, #ebooksProductTitle").unwrap();
    let mut title = document
        .select(&title_sel)
        .next()
        .map(|el| normalize_whitespace(&el.text().collect::<String>()))
        .unwrap_or_default();

    if title.is_empty() {
        let og_title = Selector::parse("meta[property='og:title']").unwrap();
        if let Some(el) = document.select(&og_title).next() {
            if let Some(c) = el.value().attr("content") {
                title = normalize_whitespace(c);
            }
        }
    }

    // Authors
    let mut authors: Vec<String> = Vec::new();
    let auth_sel = Selector::parse("#bylineInfo .author a.a-link-normal, #bylineInfo .contributorNameID").unwrap();
    for el in document.select(&auth_sel) {
        let name = normalize_whitespace(&el.text().collect::<String>());
        let lower = name.to_lowercase();
        if !name.is_empty()
            && !lower.contains("visit amazon")
            && !lower.contains("visite a página")
            && !lower.contains("search results")
            && !authors.contains(&name)
        {
            authors.push(name);
        }
    }

    // Series & Volume
    let mut series = "Avulso".to_string();
    let mut volume = String::new();
    let series_sel = Selector::parse(
        "#rpi-attribute-book_details-series .rpi-attribute-value, #seriesBulletWidget_feature_div a, #seriesBulletWidget_feature_div",
    )
    .unwrap();
    for el in document.select(&series_sel) {
        let txt = normalize_whitespace(&el.text().collect::<String>());
        if !txt.is_empty() {
            let (s, v) = parse_amazon_series_label(&txt);
            if s != "Avulso" {
                series = s;
                volume = v;
                break;
            }
        }
    }
    if series == "Avulso" && !title.is_empty() {
        let (s, v) = extract_series_and_volume(&title);
        series = s;
        volume = v;
    }

    // Cover
    let mut cover = String::new();
    let img_sel = Selector::parse("#landingImage, #ebooksImgBlkFront, #imgBlkFront").unwrap();
    if let Some(img) = document.select(&img_sel).next() {
        if let Some(hires) = img.value().attr("data-old-hires") {
            if !hires.trim().is_empty() {
                cover = upgrade_amazon_cover(hires);
            }
        }
        if cover.is_empty() {
            if let Some(dyn_json) = img.value().attr("data-a-dynamic-image") {
                if let Ok(Value::Object(map)) = serde_json::from_str::<Value>(dyn_json) {
                    if let Some((best_url, _)) = map.into_iter().max_by_key(|(_, dims)| {
                        dims.as_array()
                            .and_then(|a| a.first())
                            .and_then(|v| v.as_u64())
                            .unwrap_or(0)
                    }) {
                        cover = upgrade_amazon_cover(&best_url);
                    }
                }
            }
        }
        if cover.is_empty() {
            if let Some(src) = img.value().attr("src") {
                if src.starts_with("http") {
                    cover = upgrade_amazon_cover(src);
                }
            }
        }
    }

    if cover.is_empty() {
        let og_img = Selector::parse("meta[property='og:image']").unwrap();
        if let Some(el) = document.select(&og_img).next() {
            if let Some(c) = el.value().attr("content") {
                cover = upgrade_amazon_cover(c);
            }
        }
    }

    let asin = extract_asin_from_url(&final_url);

    if title.is_empty() {
        return Err("Não foi possível extrair os metadados desta página da Amazon.".to_string());
    }

    Ok(BookMetadata {
        title,
        author: authors.join(", "),
        series,
        volume,
        cover,
        source: if final_url.contains("amazon.com.br") {
            "amazon_br".to_string()
        } else {
            "amazon".to_string()
        },
        source_url: final_url,
        asin_isbn: asin,
        total_chapters: None,
        content_type: String::new(),
    })
}

/* ===================== SCRIBBLE HUB & AO3 FANFIC SCRAPERS ===================== */

fn is_cloudflare_challenge(html: &str) -> bool {
    let lower = html.to_lowercase();
    lower.contains("just a moment...")
        || lower.contains("cf-browser-verification")
        || lower.contains("attention required! | cloudflare")
        || lower.contains("enable javascript and cookies to continue")
        || lower.contains("/cdn-cgi/challenge-platform/")
}

fn parse_chapter_count_str(text: &str) -> Option<u32> {
    let cleaned = text.replace(',', "");
    let re = Regex::new(r"(\d+)").unwrap();
    re.captures(&cleaned)
        .and_then(|c| c[1].parse::<u32>().ok())
        .filter(|&n| n > 0)
}

fn slug_to_title(slug: &str) -> String {
    slug.trim_matches('/')
        .split('-')
        .filter(|w| !w.is_empty())
        .map(|w| {
            let mut chars = w.chars();
            match chars.next() {
                None => String::new(),
                Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

fn extract_scribblehub_id_and_slug(url: &str) -> (String, String) {
    let re_series = Regex::new(r"(?i)/series/(\d+)(?:/([^/?#]+))?").unwrap();
    if let Some(cap) = re_series.captures(url) {
        let id = cap[1].to_string();
        let slug = cap.get(2).map(|m| m.as_str().to_string()).unwrap_or_default();
        return (id, slug);
    }
    let re_read = Regex::new(r"(?i)/read/(\d+)-([^/?#]+)").unwrap();
    if let Some(cap) = re_read.captures(url) {
        return (cap[1].to_string(), cap[2].to_string());
    }
    (String::new(), String::new())
}

fn extract_ao3_work_id(url: &str) -> String {
    let re = Regex::new(r"(?i)/works/(\d+)").unwrap();
    re.captures(url)
        .map(|c| c[1].to_string())
        .unwrap_or_default()
}

fn parse_ao3_series_position(text: &str) -> (String, String) {
    let cleaned = normalize_whitespace(text);
    let re = Regex::new(r"(?i)Part\s+(\d+(?:\.\d+)?)\s+of\s+(.+)$").unwrap();
    if let Some(cap) = re.captures(&cleaned) {
        return (normalize_whitespace(&cap[2]), cap[1].to_string());
    }
    (String::new(), String::new())
}

fn parse_ao3_work_html(html: &str, canonical_url: &str, work_id: &str) -> Result<BookMetadata, String> {
    let document = Html::parse_document(html);

    let title_sel = Selector::parse("h2.title.heading, .preface h2.title").unwrap();
    let mut title = document
        .select(&title_sel)
        .next()
        .map(|el| normalize_whitespace(&el.text().collect::<String>()))
        .unwrap_or_default();

    if title.is_empty() {
        let og_sel = Selector::parse("meta[property='og:title']").unwrap();
        if let Some(el) = document.select(&og_sel).next() {
            if let Some(c) = el.value().attr("content") {
                title = normalize_whitespace(c)
                    .trim_end_matches(" - Archive of Our Own")
                    .to_string();
            }
        }
    }

    let mut authors: Vec<String> = Vec::new();
    let auth_sel = Selector::parse("h3.byline.heading a[rel='author'], .preface .byline a[rel='author']").unwrap();
    for el in document.select(&auth_sel) {
        let name = normalize_whitespace(&el.text().collect::<String>());
        if !name.is_empty() && !authors.contains(&name) {
            authors.push(name);
        }
    }
    if authors.is_empty() {
        let byline_sel = Selector::parse("h3.byline.heading, .preface .byline").unwrap();
        if let Some(el) = document.select(&byline_sel).next() {
            let txt = normalize_whitespace(&el.text().collect::<String>());
            if !txt.is_empty() {
                authors.push(txt);
            }
        }
    }

    let mut series = "Avulso".to_string();
    let mut volume = String::new();
    let series_pos_sel = Selector::parse("dd.series span.position").unwrap();
    if let Some(el) = document.select(&series_pos_sel).next() {
        let pos_txt = normalize_whitespace(&el.text().collect::<String>());
        let (s, v) = parse_ao3_series_position(&pos_txt);
        if !s.is_empty() {
            series = s;
            volume = v;
        }
    }
    if series == "Avulso" {
        let fandom_sel = Selector::parse("dd.fandom.tags a.tag").unwrap();
        if let Some(el) = document.select(&fandom_sel).next() {
            let fandom = normalize_whitespace(&el.text().collect::<String>());
            if !fandom.is_empty() {
                series = fandom;
            }
        }
    }

    let chap_sel = Selector::parse("dl.stats dd.chapters, dd.chapters").unwrap();
    let total_chapters = document
        .select(&chap_sel)
        .next()
        .and_then(|el| parse_chapter_count_str(&el.text().collect::<String>()));

    let mut cover = String::new();
    let og_img = Selector::parse("meta[property='og:image']").unwrap();
    if let Some(el) = document.select(&og_img).next() {
        if let Some(c) = el.value().attr("content") {
            let lower_c = c.to_lowercase();
            if !lower_c.contains("ao3_logos") && !lower_c.contains("logo_42") && c.starts_with("http") {
                cover = c.trim().to_string();
            }
        }
    }

    if title.is_empty() {
        return Err("Não foi possível extrair os dados desta fanfic no AO3.".to_string());
    }

    Ok(BookMetadata {
        title,
        author: if authors.is_empty() {
            "Anonymous".to_string()
        } else {
            authors.join(", ")
        },
        series,
        volume,
        cover,
        source: "ao3".to_string(),
        source_url: canonical_url.to_string(),
        asin_isbn: if work_id.is_empty() {
            String::new()
        } else {
            format!("AO3-{work_id}")
        },
        total_chapters,
        content_type: "fanfic".to_string(),
    })
}

async fn fetch_ao3_fanfic(url: &str) -> Result<BookMetadata, String> {
    let client = build_http_client()?;
    let work_id = extract_ao3_work_id(url);
    let canonical_url = if !work_id.is_empty() {
        format!("https://archiveofourown.org/works/{work_id}")
    } else {
        url.split('?').next().unwrap_or(url).to_string()
    };
    let fetch_url = if !work_id.is_empty() {
        format!("https://archiveofourown.org/works/{work_id}?view_adult=true")
    } else if url.contains('?') {
        format!("{url}&view_adult=true")
    } else {
        format!("{url}?view_adult=true")
    };

    let resp = client
        .get(&fetch_url)
        .send()
        .await
        .map_err(|e| format!("Erro ao acessar o AO3: {e}"))?;

    let status = resp.status();
    if status.as_u16() == 429 {
        return Err(
            "O AO3 limitou temporariamente as requisições (429). Aguarde alguns segundos ou preencha os dados manualmente."
                .to_string(),
        );
    }

    let html = resp
        .text()
        .await
        .map_err(|e| format!("Erro ao ler página do AO3: {e}"))?;

    if html.contains("This work is only available to registered users of the Archive") {
        return Err(
            "Esta fanfic do AO3 é restrita a usuários logados no site. Preencha título, autor e capítulos manualmente — o link já foi detectado."
                .to_string(),
        );
    }

    parse_ao3_work_html(&html, &canonical_url, &work_id)
}

fn parse_ao3_search_html(html: &str) -> Vec<BookSearchResult> {
    let document = Html::parse_document(html);
    let item_sel = Selector::parse("ol.work.index.group > li.work.blurb.group, li.work.blurb").unwrap();
    let title_sel = Selector::parse("h4.heading a[href*='/works/']").unwrap();
    let author_sel = Selector::parse("h4.heading a[rel='author']").unwrap();
    let fandom_sel = Selector::parse("h5.fandoms.heading a.tag").unwrap();
    let series_sel = Selector::parse("ul.series li").unwrap();
    let chap_sel = Selector::parse("dl.stats dd.chapters").unwrap();

    let mut results = Vec::new();

    for item in document.select(&item_sel).take(15) {
        let title_el = match item.select(&title_sel).next() {
            Some(el) => el,
            None => continue,
        };
        let title = normalize_whitespace(&title_el.text().collect::<String>());
        if title.is_empty() {
            continue;
        }
        let href = title_el.value().attr("href").unwrap_or("");
        let work_id = extract_ao3_work_id(href);
        let source_url = if !work_id.is_empty() {
            format!("https://archiveofourown.org/works/{work_id}")
        } else if href.starts_with("http") {
            href.to_string()
        } else if !href.is_empty() {
            format!("https://archiveofourown.org{href}")
        } else {
            String::new()
        };

        let authors: Vec<String> = item
            .select(&author_sel)
            .map(|a| normalize_whitespace(&a.text().collect::<String>()))
            .filter(|s| !s.is_empty())
            .collect();

        let mut series = "Avulso".to_string();
        let mut volume = String::new();
        if let Some(ser_el) = item.select(&series_sel).next() {
            let ser_txt = normalize_whitespace(&ser_el.text().collect::<String>());
            let (s, v) = parse_ao3_series_position(&ser_txt);
            if !s.is_empty() {
                series = s;
                volume = v;
            }
        }
        if series == "Avulso" {
            if let Some(f_el) = item.select(&fandom_sel).next() {
                let fandom = normalize_whitespace(&f_el.text().collect::<String>());
                if !fandom.is_empty() {
                    series = fandom;
                }
            }
        }

        let total_chapters = item
            .select(&chap_sel)
            .next()
            .and_then(|el| parse_chapter_count_str(&el.text().collect::<String>()));

        results.push(BookSearchResult {
            title,
            author: if authors.is_empty() {
                "Anonymous".to_string()
            } else {
                authors.join(", ")
            },
            series,
            volume,
            cover: String::new(),
            source: "ao3".to_string(),
            source_url,
            asin_isbn: if work_id.is_empty() {
                String::new()
            } else {
                format!("AO3-{work_id}")
            },
            total_chapters,
            content_type: "fanfic".to_string(),
        });
    }

    results
}

async fn search_ao3(query: &str) -> Result<Vec<BookSearchResult>, String> {
    let client = build_http_client()?;
    let encoded = urlencoding::encode(query);
    let url = format!("https://archiveofourown.org/works/search?work_search%5Bquery%5D={encoded}");

    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("Erro de conexão com o AO3: {e}"))?;

    if resp.status().as_u16() == 429 {
        return Err(
            "O AO3 limitou temporariamente as requisições (429). Tente novamente em alguns segundos ou cole o link direto da fanfic."
                .to_string(),
        );
    }

    let html = resp
        .text()
        .await
        .map_err(|e| format!("Erro ao ler busca do AO3: {e}"))?;

    Ok(parse_ao3_search_html(&html))
}

fn parse_scribblehub_series_html(
    html: &str,
    canonical_url: &str,
    sh_id: &str,
    slug: &str,
) -> Result<BookMetadata, String> {
    let document = Html::parse_document(html);

    let title_sel = Selector::parse("div.fic_title, h1.fic_title").unwrap();
    let mut title = document
        .select(&title_sel)
        .next()
        .map(|el| normalize_whitespace(&el.text().collect::<String>()))
        .unwrap_or_default();

    if title.is_empty() {
        let og_title = Selector::parse("meta[property='og:title']").unwrap();
        if let Some(el) = document.select(&og_title).next() {
            if let Some(c) = el.value().attr("content") {
                let cleaned = normalize_whitespace(c);
                title = cleaned
                    .trim_end_matches(" | Scribble Hub")
                    .trim()
                    .to_string();
            }
        }
    }
    if title.is_empty() && !slug.is_empty() {
        title = slug_to_title(slug);
    }

    let auth_sel = Selector::parse("span.auth_name_fic, a.auth_name_fic, .fic_author a[href*='/profile/']").unwrap();
    let author = document
        .select(&auth_sel)
        .next()
        .map(|el| normalize_whitespace(&el.text().collect::<String>()))
        .unwrap_or_default();

    let mut cover = String::new();
    let img_sel = Selector::parse("div.fic_image img").unwrap();
    if let Some(img) = document.select(&img_sel).next() {
        if let Some(src) = img.value().attr("src") {
            if src.starts_with("http") {
                cover = src.trim().to_string();
            }
        }
    }
    if cover.is_empty() {
        let og_img = Selector::parse("meta[property='og:image']").unwrap();
        if let Some(el) = document.select(&og_img).next() {
            if let Some(c) = el.value().attr("content") {
                if c.starts_with("http") {
                    cover = c.trim().to_string();
                }
            }
        }
    }

    let toc_sel = Selector::parse("span.cnt_toc").unwrap();
    let mut total_chapters = document
        .select(&toc_sel)
        .next()
        .and_then(|el| parse_chapter_count_str(&el.text().collect::<String>()));

    if total_chapters.is_none() {
        let st_sel = Selector::parse("span.st_item").unwrap();
        let re_ch = Regex::new(r"(?i)(\d[\d,]*)\s*Chapters?").unwrap();
        for el in document.select(&st_sel) {
            let txt = normalize_whitespace(&el.text().collect::<String>());
            if let Some(cap) = re_ch.captures(&txt) {
                total_chapters = parse_chapter_count_str(&cap[1]);
                if total_chapters.is_some() {
                    break;
                }
            }
        }
    }

    if title.is_empty() {
        return Err("Não foi possível extrair os metadados desta página do Scribble Hub.".to_string());
    }

    Ok(BookMetadata {
        title,
        author,
        series: "Avulso".to_string(),
        volume: String::new(),
        cover,
        source: "scribblehub".to_string(),
        source_url: canonical_url.to_string(),
        asin_isbn: if sh_id.is_empty() {
            String::new()
        } else {
            format!("SH-{sh_id}")
        },
        total_chapters,
        content_type: "fanfic".to_string(),
    })
}

async fn fetch_scribblehub_fanfic(url: &str) -> Result<BookMetadata, String> {
    let client = build_http_client()?;
    let (sh_id, slug) = extract_scribblehub_id_and_slug(url);
    let canonical_url = if !sh_id.is_empty() && !slug.is_empty() {
        format!("https://www.scribblehub.com/series/{sh_id}/{slug}/")
    } else if !sh_id.is_empty() {
        format!("https://www.scribblehub.com/series/{sh_id}/")
    } else {
        url.to_string()
    };

    let resp = client
        .get(&canonical_url)
        .send()
        .await
        .map_err(|e| format!("Erro ao acessar Scribble Hub: {e}"))?;

    let status = resp.status();
    let final_url = resp.url().to_string();
    let html = resp
        .text()
        .await
        .map_err(|e| format!("Erro ao ler página do Scribble Hub: {e}"))?;

    if status.as_u16() == 403 || status.as_u16() == 503 || is_cloudflare_challenge(&html) {
        return Err(
            "O Scribble Hub ativou proteção anti-robô (Cloudflare). Os dados básicos do link foram preenchidos — complete autor e capítulos abaixo."
                .to_string(),
        );
    }

    parse_scribblehub_series_html(&html, &final_url, &sh_id, &slug)
}

fn parse_scribblehub_search_html(html: &str) -> Vec<BookSearchResult> {
    let document = Html::parse_document(html);
    let box_sel = Selector::parse("div.search_main_box").unwrap();
    let title_sel = Selector::parse("div.search_title a").unwrap();
    let img_sel = Selector::parse("div.search_img img").unwrap();
    let stats_sel = Selector::parse("div.search_stats").unwrap();
    let auth_sel = Selector::parse("a[href*='/profile/']").unwrap();
    let re_ch = Regex::new(r"(?i)(\d[\d,]*)\s*Chapters?").unwrap();

    let mut results = Vec::new();
    for card in document.select(&box_sel).take(15) {
        let title_el = match card.select(&title_sel).next() {
            Some(el) => el,
            None => continue,
        };
        let title = normalize_whitespace(&title_el.text().collect::<String>());
        if title.is_empty() {
            continue;
        }
        let href = title_el.value().attr("href").unwrap_or("").trim().to_string();
        let (sh_id, _) = extract_scribblehub_id_and_slug(&href);
        let cover = card
            .select(&img_sel)
            .next()
            .and_then(|img| img.value().attr("src"))
            .filter(|s| s.starts_with("http"))
            .unwrap_or("")
            .to_string();
        let author = card
            .select(&auth_sel)
            .next()
            .map(|el| normalize_whitespace(&el.text().collect::<String>()))
            .unwrap_or_default();

        let total_chapters = card.select(&stats_sel).next().and_then(|el| {
            let txt = normalize_whitespace(&el.text().collect::<String>());
            re_ch
                .captures(&txt)
                .and_then(|c| parse_chapter_count_str(&c[1]))
        });

        results.push(BookSearchResult {
            title,
            author,
            series: "Avulso".to_string(),
            volume: String::new(),
            cover,
            source: "scribblehub".to_string(),
            source_url: href,
            asin_isbn: if sh_id.is_empty() {
                String::new()
            } else {
                format!("SH-{sh_id}")
            },
            total_chapters,
            content_type: "fanfic".to_string(),
        });
    }

    results
}

async fn search_scribblehub(query: &str) -> Result<Vec<BookSearchResult>, String> {
    let client = build_http_client()?;
    let encoded = urlencoding::encode(query);
    let url = format!("https://www.scribblehub.com/?s={encoded}&post_type=fictionposts");

    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("Erro de conexão com o Scribble Hub: {e}"))?;

    let status = resp.status();
    let html = resp
        .text()
        .await
        .map_err(|e| format!("Erro ao ler busca do Scribble Hub: {e}"))?;

    if status.as_u16() == 403 || status.as_u16() == 503 || is_cloudflare_challenge(&html) {
        return Err(
            "O Scribble Hub bloqueou a busca automática (Cloudflare). Cole a URL direta da fanfic ou preencha os campos manualmente."
                .to_string(),
        );
    }

    Ok(parse_scribblehub_search_html(&html))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_ao3_work_html() {
        let html = r#"
        <html><body>
          <dl class="work meta group">
            <dd class="fandom tags"><a class="tag">Worm - Wildbow</a></dd>
            <dd class="series"><span class="position">Part 2 of <a href="/series/99">Parahuman Chronicles</a></span></dd>
            <dl class="stats"><dd class="chapters">34/?</dd></dl>
          </dl>
          <div class="preface group">
            <h2 class="title heading">  Escalation Protocol </h2>
            <h3 class="byline heading"><a rel="author" href="/users/test">TaylorFan</a></h3>
          </div>
        </body></html>
        "#;
        let meta = parse_ao3_work_html(html, "https://archiveofourown.org/works/12345678", "12345678")
            .expect("should parse ao3 work");
        assert_eq!(meta.title, "Escalation Protocol");
        assert_eq!(meta.author, "TaylorFan");
        assert_eq!(meta.series, "Parahuman Chronicles");
        assert_eq!(meta.volume, "2");
        assert_eq!(meta.total_chapters, Some(34));
        assert_eq!(meta.source, "ao3");
        assert_eq!(meta.asin_isbn, "AO3-12345678");
        assert_eq!(meta.content_type, "fanfic");
    }

    #[test]
    fn test_parse_scribblehub_series_html() {
        let html = r#"
        <html><body>
          <div class="fic_image"><img src="https://cdn.scribblehub.com/images/12/test.jpg" /></div>
          <div class="fic_title">Arcane Reincarnation</div>
          <span class="auth_name_fic">NyxWriter</span>
          <span class="cnt_toc">128</span>
        </body></html>
        "#;
        let meta = parse_scribblehub_series_html(
            html,
            "https://www.scribblehub.com/series/555123/arcane-reincarnation/",
            "555123",
            "arcane-reincarnation",
        )
        .expect("should parse scribblehub");
        assert_eq!(meta.title, "Arcane Reincarnation");
        assert_eq!(meta.author, "NyxWriter");
        assert_eq!(meta.cover, "https://cdn.scribblehub.com/images/12/test.jpg");
        assert_eq!(meta.total_chapters, Some(128));
        assert_eq!(meta.source, "scribblehub");
        assert_eq!(meta.asin_isbn, "SH-555123");
        assert_eq!(meta.content_type, "fanfic");
    }

    #[test]
    fn test_url_helpers() {
        assert_eq!(
            extract_scribblehub_id_and_slug("https://www.scribblehub.com/read/98765-my-cool-fic/chapter/111/"),
            ("98765".to_string(), "my-cool-fic".to_string())
        );
        assert_eq!(slug_to_title("my-cool-fic"), "My Cool Fic");
        assert_eq!(
            extract_ao3_work_id("https://archiveofourown.org/works/44556677/chapters/889900"),
            "44556677"
        );
        assert_eq!(parse_chapter_count_str("1,245/?"), Some(1245));
    }
}
