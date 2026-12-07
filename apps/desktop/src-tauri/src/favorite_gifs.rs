//! Разбор ссылок для ручного добавления GIF в избранное «Quality of Life» (`gifs.js`).
//!
//! При добавлении по ссылке страницу (Tenor, Giphy, Imgur и другие сайты)
//! клиент разбирает по Open Graph и Twitter — тем же способом, которым Stoat
//! строит встраивания. Запросы идут через WinHTTP ([`crate::http`]), поэтому
//! этот разбор поддерживается только в Windows desktop-клиенте.

// без WinHTTP разбор ссылок нужен только тестам
#![cfg_attr(not(windows), allow(dead_code))]

use std::sync::LazyLock;

use regex::Regex;
use serde::Serialize;
use url::Url;

use crate::{CmdResult, CommandError};

/// Самая длинная ссылка.
const MAX_URL: usize = 4096;
/// Максимальный размер загружаемого файла-превью.
const MAX_MEDIA: usize = 48 * 1024 * 1024;
/// Столько читается от страницы: теги Open Graph — в её начале.
const MAX_PAGE: usize = 2 * 1024 * 1024;
/// Заголовки запроса страницы — как у перехода по ссылке в браузере.
const PAGE_HEADERS: &str =
    "Accept: text/html,application/xhtml+xml,image/*,video/*;q=0.9,*/*;q=0.8\r\n";
/// Заголовки запроса файла — как у `<img>` и `<video>` страницы. Tenor
/// (`media1.tenor.com/m/…`) и Giphy по ссылке на GIF отдают HTML-страницу
/// тому, кто предпочитает HTML, а картинке на странице — сам файл.
const MEDIA_HEADERS: &str =
    "Accept: image/avif,image/webp,image/apng,image/*,video/*;q=0.9,*/*;q=0.8\r\n";

/// Тип найденного медиа.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    /// `<video>`: mp4, webm
    Video,
    /// `<img>`: gif, webp, png…
    Image,
}

/// Почему не получилось. Страница показывает текст по коду на языке
/// интерфейса (`errors` в `locales/*.json`), `Display` — для журнала.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum GifError {
    LongUrl,
    NotUrl,
    NotHttp,
    /// Ошибка WinHTTP: код Win32
    #[cfg_attr(not(windows), allow(dead_code))]
    Unreachable(u32),
    /// Сайт ответил не 200
    #[cfg_attr(not(windows), allow(dead_code))]
    Status(u32),
    #[cfg_attr(not(windows), allow(dead_code))]
    BadUrl,
    #[cfg_attr(not(windows), allow(dead_code))]
    TooLarge,
    #[cfg_attr(not(windows), allow(dead_code))]
    Interrupted,
    /// По ссылке не GIF и не страница: тип файла
    #[cfg_attr(not(windows), allow(dead_code))]
    NotGifOrPage(String),
    #[cfg_attr(not(windows), allow(dead_code))]
    NoMedia,
    #[cfg_attr(not(windows), allow(dead_code))]
    MediaTooLarge,
    /// По ссылке не картинка и не видео: тип файла
    #[cfg_attr(not(windows), allow(dead_code))]
    NotMedia(String),
    /// Ссылки разбираются только в Windows
    #[cfg_attr(windows, allow(dead_code))]
    Unsupported,
}

impl GifError {
    /// Ключ перевода
    fn code(&self) -> &'static str {
        match self {
            Self::LongUrl => "longUrl",
            Self::NotUrl => "notUrl",
            Self::NotHttp => "notHttp",
            Self::Unreachable(_) => "unreachable",
            Self::Status(_) => "status",
            Self::BadUrl => "badUrl",
            Self::TooLarge => "tooLarge",
            Self::Interrupted => "interrupted",
            Self::NotGifOrPage(_) => "notGifOrPage",
            Self::NoMedia => "noMedia",
            Self::MediaTooLarge => "mediaTooLarge",
            Self::NotMedia(_) => "notMedia",
            Self::Unsupported => "gifsUnsupported",
        }
    }

    /// Подстановки перевода
    fn args(&self) -> Vec<String> {
        match self {
            Self::NotGifOrPage(detail) | Self::NotMedia(detail) => vec![detail.clone()],
            Self::Unreachable(code) | Self::Status(code) => vec![code.to_string()],
            _ => Vec::new(),
        }
    }
}

impl std::fmt::Display for GifError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::LongUrl => f.write_str("слишком длинная ссылка"),
            Self::NotUrl => f.write_str("это не ссылка"),
            Self::NotHttp => f.write_str("нужна ссылка http:// или https://"),
            Self::Unreachable(code) => write!(f, "сайт недоступен (код Windows {code})"),
            Self::Status(status) => write!(f, "сайт ответил {status}"),
            Self::BadUrl => f.write_str("ссылка не подходит"),
            Self::TooLarge => f.write_str("файл слишком большой"),
            Self::Interrupted => f.write_str("загрузка прервана"),
            Self::NotGifOrPage(mime) => write!(f, "по ссылке не GIF и не страница ({mime})"),
            Self::NoMedia => f.write_str("на странице нет GIF, видео или картинки"),
            Self::MediaTooLarge => f.write_str("файл больше 48 МБ"),
            Self::NotMedia(mime) => write!(f, "по ссылке не картинка и не видео ({mime})"),
            Self::Unsupported => f.write_str("ссылки избранных GIF открываются только в Windows"),
        }
    }
}

/// Ссылка http(s) не длиннее [`MAX_URL`].
fn parse_url(raw: &str) -> Result<Url, GifError> {
    let raw = raw.trim();
    if raw.len() > MAX_URL {
        return Err(GifError::LongUrl);
    }
    let url = Url::parse(raw).map_err(|_| GifError::NotUrl)?;
    if !matches!(url.scheme(), "http" | "https") || url.host().is_none() {
        return Err(GifError::NotHttp);
    }
    Ok(url)
}

// ───────────────────────────────── ссылки ─────────────────────────────────

/// Что воспроизводить по ссылке.
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Resolved {
    /// Прямая ссылка на файл
    pub media: String,
    pub kind: Kind,
}

/// Вид файла по типу из Content-Type. SVG не подходит: Stoat не встраивает
/// его в чат.
fn kind_of_type(mime: &str) -> Option<Kind> {
    let mime = mime.trim().to_ascii_lowercase();
    if mime.starts_with("video/") {
        Some(Kind::Video)
    } else if mime.starts_with("image/") && !mime.starts_with("image/svg") {
        Some(Kind::Image)
    } else {
        None
    }
}

/// Вид файла по расширению в пути ссылки.
fn kind_of_path(url: &Url) -> Option<Kind> {
    let path = url.path().to_ascii_lowercase();
    let extension = path.rsplit_once('.')?.1;
    match extension {
        "mp4" | "webm" | "m4v" | "mov" => Some(Kind::Video),
        "gif" | "webp" | "apng" | "png" | "jpg" | "jpeg" | "avif" => Some(Kind::Image),
        _ => None,
    }
}

/// Как запрашивать ссылку: по ней файл (по расширению) — как файл, иначе
/// как страницу. Если вместо файла всё же пришла страница, она разбирается.
fn accept_for(url: &Url) -> &'static str {
    match kind_of_path(url) {
        Some(_) => MEDIA_HEADERS,
        None => PAGE_HEADERS,
    }
}

/// Тип без параметров (`text/html; charset=utf-8` → `text/html`).
fn content_type(headers: &[(String, String)]) -> String {
    let value = headers
        .iter()
        .find(|(name, _)| name == "content-type")
        .map_or("", |(_, value)| value.as_str());
    let essence = value.split(';').next().unwrap_or("");
    essence.trim().to_ascii_lowercase()
}

const ATTRIBUTE_PATTERN: &str = r#"(?is)([a-z_:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))"#;
static META: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?is)<meta\b([^>]*)>").unwrap());
static ATTRIBUTE: LazyLock<Regex> = LazyLock::new(|| Regex::new(ATTRIBUTE_PATTERN).unwrap());

/// Теги `<meta>` страницы: имя (`property`, `name` или `itemprop`) в нижнем
/// регистре и значение `content`.
fn meta_tags(html: &str) -> Vec<(String, String)> {
    let mut tags = Vec::new();
    for meta in META.captures_iter(html) {
        let mut name = None;
        let mut content = None;
        for attribute in ATTRIBUTE.captures_iter(&meta[1]) {
            let value = attribute
                .get(2)
                .or_else(|| attribute.get(3))
                .or_else(|| attribute.get(4))
                .map_or("", |value| value.as_str());
            match attribute[1].to_ascii_lowercase().as_str() {
                "property" | "name" | "itemprop" => name = Some(value.to_ascii_lowercase()),
                "content" => content = Some(decode_entities(value)),
                _ => {}
            }
        }
        if let (Some(name), Some(content)) = (name, content) {
            tags.push((name, content.trim().to_owned()));
        }
    }
    tags
}

/// Сущности HTML в значении атрибута.
fn decode_entities(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(start) = rest.find('&') {
        out.push_str(&rest[..start]);
        rest = &rest[start..];
        match entity(rest) {
            Some((c, length)) => {
                out.push(c);
                rest = &rest[length..];
            }
            None => {
                out.push('&');
                rest = &rest[1..];
            }
        }
    }
    out.push_str(rest);
    out
}

/// Сущность в начале `rest` (`&amp;`, `&#47;`…): символ и длина вместе с `;`.
fn entity(rest: &str) -> Option<(char, usize)> {
    let end = rest.find(';').filter(|&end| end <= 10)?;
    let name = &rest[1..end];
    let c = match name {
        "amp" => '&',
        "quot" => '"',
        "apos" => '\'',
        "lt" => '<',
        "gt" => '>',
        _ => {
            let number = name.strip_prefix('#')?;
            let code = match number.strip_prefix(['x', 'X']) {
                Some(hex) => u32::from_str_radix(hex, 16).ok()?,
                None => number.parse().ok()?,
            };
            char::from_u32(code)?
        }
    };
    Some((c, end + 1))
}

/// Видео или картинка страницы по тегам Open Graph и Twitter: сначала
/// видео (оно легче GIF той же длины), потом GIF, потом любая картинка.
fn page_media(html: &str, base: &Url) -> Option<Resolved> {
    let tags = meta_tags(html);
    let values = |names: &[&str]| -> Vec<Url> {
        names
            .iter()
            .flat_map(|name| tags.iter().filter(move |(tag, _)| tag == *name))
            .filter_map(|(_, value)| base.join(value).ok())
            .filter(|url| matches!(url.scheme(), "http" | "https"))
            .collect()
    };
    let video_type = tags
        .iter()
        .find(|(name, _)| name == "og:video:type")
        .map(|(_, value)| value.to_ascii_lowercase());
    let typed_video = video_type
        .as_deref()
        .is_some_and(|mime| mime.starts_with("video/"));
    let og_video = values(&["og:video:secure_url", "og:video:url", "og:video"]);
    let stream = values(&["twitter:player:stream"]);
    let video = og_video
        .into_iter()
        .find(|url| typed_video || kind_of_path(url) == Some(Kind::Video))
        .or_else(|| stream.into_iter().next());
    if let Some(url) = video {
        return Some(Resolved {
            media: url.into(),
            kind: Kind::Video,
        });
    }
    let images = values(&[
        "og:image:secure_url",
        "og:image:url",
        "og:image",
        "twitter:image",
        "twitter:image:src",
    ]);
    let gif = images
        .iter()
        .position(|url| url.path().to_ascii_lowercase().ends_with(".gif"));
    let image = images.into_iter().nth(gif.unwrap_or(0))?;
    Some(Resolved {
        media: image.into(),
        kind: Kind::Image,
    })
}

#[cfg(windows)]
fn network_error(error: crate::http::Error) -> GifError {
    use crate::http::{Error, StopReason};

    match error {
        Error::Network(code) => GifError::Unreachable(code),
        Error::Status(status) => GifError::Status(status),
        Error::Url => GifError::BadUrl,
        Error::Stopped(StopReason::TooLarge) => GifError::TooLarge,
        Error::Stopped(_) => GifError::Interrupted,
    }
}

/// Найти файл по ссылке: сама ссылка на картинку или видео — или страница,
/// где они указаны.
#[cfg(windows)]
pub fn resolve(raw: &str) -> Result<Resolved, GifError> {
    let url = parse_url(raw)?;
    let limit = |headers: &[(String, String)]| match kind_of_type(&content_type(headers)) {
        Some(_) => 0,
        None => MAX_PAGE,
    };
    let fetched = crate::http::fetch(&url, accept_for(&url), limit).map_err(network_error)?;
    let mime = content_type(&fetched.headers);
    let binary = mime.is_empty() || mime.ends_with("octet-stream");
    let by_path = if binary { kind_of_path(&url) } else { None };
    if let Some(kind) = kind_of_type(&mime).or(by_path) {
        return Ok(Resolved {
            media: url.into(),
            kind,
        });
    }
    if !mime.contains("html") {
        return Err(GifError::NotGifOrPage(mime));
    }
    let html = String::from_utf8_lossy(&fetched.body);
    page_media(&html, &url).ok_or(GifError::NoMedia)
}

/// Скачать файл для превью.
#[cfg(windows)]
pub fn download(raw: &str) -> Result<Vec<u8>, GifError> {
    let url = parse_url(raw)?;
    let fetched = crate::http::fetch(&url, MEDIA_HEADERS, |_| MAX_MEDIA);
    let fetched = fetched.map_err(network_error)?;
    if !fetched.complete {
        return Err(GifError::MediaTooLarge);
    }
    let mime = content_type(&fetched.headers);
    let binary = mime.is_empty() || mime.ends_with("octet-stream");
    if kind_of_type(&mime).is_none() && !binary {
        return Err(GifError::NotMedia(mime));
    }
    Ok(fetched.body)
}

#[cfg(not(windows))]
pub fn resolve(_raw: &str) -> Result<Resolved, GifError> {
    Err(GifError::Unsupported)
}

#[cfg(not(windows))]
pub fn download(_raw: &str) -> Result<Vec<u8>, GifError> {
    Err(GifError::Unsupported)
}

// ──────────────────────────────── команды ────────────────────────────────

fn error(error: GifError) -> CommandError {
    CommandError::translated(
        "favorite-gifs",
        error.code(),
        error.args(),
        error.to_string(),
    )
}

#[tauri::command]
pub async fn favorite_gifs_resolve(url: String) -> CmdResult<Resolved> {
    tauri::async_runtime::spawn_blocking(move || resolve(&url))
        .await?
        .map_err(error)
}

/// Файл отдаётся странице как есть (ArrayBuffer), без JSON.
#[tauri::command]
pub async fn favorite_gifs_download(url: String) -> CmdResult<tauri::ipc::Response> {
    let data = tauri::async_runtime::spawn_blocking(move || download(&url))
        .await?
        .map_err(error)?;
    Ok(tauri::ipc::Response::new(data))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_http_links_are_accepted_and_urls_are_limited() {
        assert!(matches!(parse_url("not a link"), Err(GifError::NotUrl)));
        assert!(matches!(
            parse_url("file:///C:/secret.gif"),
            Err(GifError::NotHttp)
        ));
        assert!(matches!(
            parse_url("ftp://example.com/a.gif"),
            Err(GifError::NotHttp)
        ));
        let too_long = "x".repeat(MAX_URL + 1);
        assert!(matches!(parse_url(&too_long), Err(GifError::LongUrl)));
    }

    #[test]
    fn page_media_prefers_video_then_gif() {
        let base = Url::parse("https://tenor.com/view/cat-123").unwrap();
        let html = r#"<html><head>
            <meta property="og:image" content="https://media.tenor.com/a/cat.png">
            <meta property='og:image' content='/a/cat.gif?x=1&amp;y=2'>
            <meta content="https://media.tenor.com/a/cat.mp4" property="og:video">
            </head></html>"#;
        let media = page_media(html, &base).unwrap();
        assert_eq!(media.media, "https://media.tenor.com/a/cat.mp4");
        assert_eq!(media.kind, Kind::Video);

        let gif_only = html.replace("og:video", "og:description");
        let media = page_media(&gif_only, &base).unwrap();
        assert_eq!(media.media, "https://tenor.com/a/cat.gif?x=1&y=2");
        assert_eq!(media.kind, Kind::Image);

        // видеоплеер (страница, а не файл) не подходит
        let player = r#"<meta property="og:video" content="https://youtube.com/embed/x">
            <meta property="og:video:type" content="text/html">
            <meta name="twitter:image" content="https://i.ytimg.com/x.jpg">"#;
        let media = page_media(player, &base).unwrap();
        assert_eq!(media.media, "https://i.ytimg.com/x.jpg");
        assert_eq!(page_media("<p>нет тегов</p>", &base), None);
    }

    #[test]
    fn entities_are_decoded() {
        assert_eq!(decode_entities("a&amp;b&#47;c&#x2F;&quot;"), "a&b/c/\"");
        assert_eq!(decode_entities("a & b &x;"), "a & b &x;");
    }

    #[test]
    fn kind_is_taken_from_type_or_extension() {
        assert_eq!(kind_of_type("video/mp4"), Some(Kind::Video));
        assert_eq!(kind_of_type("Image/GIF"), Some(Kind::Image));
        assert_eq!(kind_of_type("image/svg+xml"), None);
        assert_eq!(kind_of_type("text/html"), None);
        let path_kind = |raw: &str| kind_of_path(&Url::parse(raw).unwrap());
        assert_eq!(path_kind("https://x.com/a.WEBM?b"), Some(Kind::Video));
        assert_eq!(path_kind("https://x.com/a.gif"), Some(Kind::Image));
        assert_eq!(path_kind("https://x.com/view/a"), None);
    }

    #[test]
    fn media_links_are_requested_as_media() {
        let accept = |raw: &str| accept_for(&Url::parse(raw).unwrap());
        assert_eq!(
            accept("https://media1.tenor.com/m/abc/cat.gif"),
            MEDIA_HEADERS
        );
        assert_eq!(accept("https://media.tenor.com/abc/cat.mp4"), MEDIA_HEADERS);
        assert_eq!(accept("https://tenor.com/view/cat-gif-1"), PAGE_HEADERS);
        assert!(MEDIA_HEADERS.starts_with("Accept: image/"));
    }
}
