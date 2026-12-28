use crate::db::AppDb;
use crate::pools::{self, ZhPoolEntry};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::UNIX_EPOCH;

const DEFAULT_WEAK_FINGERS: [&str; 3] = ["左1", "左2", "右5"];
const MAX_KEYSTROKES_TO_SCAN: usize = 10_000;
const MAX_MISSED_LINES_TO_SCAN: usize = 400;
const WEAK_DRILL_MIN_ITEMS: usize = 25;
const WEAK_DRILL_TARGET_ITEMS: usize = 30;
const WEAK_DRILL_MAX_ITEMS: usize = 35;
const SRS_GRADUATE_STREAK: usize = 3;
const MAX_CUSTOM_WORDBANK_BYTES: u64 = 10 * 1024 * 1024;

pub const BANK_ORDER: [&str; 17] = [
    "num-pure",
    "sym-pure",
    "num-ladder",
    "pinky-symbols",
    "right-shift",
    "left-shift",
    "weak-drill",
    "zh-common",
    "zh-words",
    "zh-literature",
    "zh-tech",
    "en-common",
    "en-words",
    "en-tech",
    "punct-zh-en",
    "numbers-symbols",
    "mixed-all",
];

const BUILTIN_JSONS: [&str; 16] = [
    include_str!("../wordbanks/num-pure.json"),
    include_str!("../wordbanks/sym-pure.json"),
    include_str!("../wordbanks/num-ladder.json"),
    include_str!("../wordbanks/pinky-symbols.json"),
    include_str!("../wordbanks/right-shift.json"),
    include_str!("../wordbanks/left-shift.json"),
    include_str!("../wordbanks/zh-common.json"),
    include_str!("../wordbanks/zh-words.json"),
    include_str!("../wordbanks/zh-literature.json"),
    include_str!("../wordbanks/zh-tech.json"),
    include_str!("../wordbanks/en-common.json"),
    include_str!("../wordbanks/en-words.json"),
    include_str!("../wordbanks/en-tech.json"),
    include_str!("../wordbanks/punct-zh-en.json"),
    include_str!("../wordbanks/numbers-symbols.json"),
    include_str!("../wordbanks/mixed-all.json"),
];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PromptToken {
    pub display: String,
    pub keys: String,
    pub kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pinyin: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gloss: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WordbankItem {
    pub tokens: Vec<PromptToken>,
    pub prompt_text: String,
    pub target_text: String,
    pub hanzi_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WordbankMeta {
    pub id: String,
    pub name: String,
    pub mode: String,
    pub item_count: usize,
    pub description: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub layer: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub has_gloss: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WordbankData {
    pub id: String,
    pub name: String,
    pub mode: String,
    pub items: Vec<WordbankItem>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
}

type CustomFingerprint = Vec<(PathBuf, u64, u128)>;

#[derive(Clone)]
struct CachedCustomBanks {
    fingerprint: CustomFingerprint,
    banks: Vec<Arc<WordbankData>>,
}

#[derive(Clone)]
pub(crate) struct CachedWeakDrill {
    data_version: u64,
    data_dir: PathBuf,
    custom_fingerprint: CustomFingerprint,
    bank: Arc<WordbankData>,
    summary: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawToken {
    display: Option<String>,
    keys: Option<String>,
    kind: Option<String>,
    pinyin: Option<String>,
    gloss: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawItem {
    text: Option<String>,
    tokens: Option<Vec<RawToken>>,
}

#[derive(Debug, Deserialize)]
struct RawWordbank {
    id: Option<String>,
    name: Option<String>,
    mode: Option<String>,
    description: Option<String>,
    items: Option<Vec<RawItem>>,
}

struct WeaknessProfile {
    has_data: bool,
    weak_fingers: Vec<String>,
    weak_keys: Vec<String>,
    weak_bigrams: Vec<String>,
    missed_words: HashMap<String, f64>,
    missed_targets: HashMap<String, f64>,
    summary_text: String,
}

fn builtin_description(bank_id: &str) -> &'static str {
    match bank_id {
        "num-pure" => "仅 0-9，专注顶排十指盲打",
        "sym-pure" => "仅 ASCII 符号，覆盖全部 32 个美式键盘符号",
        "num-ladder" => "数字行往返归位，强化食指与中指伸展",
        "pinky-symbols" => "右小指高频符号往返，巩固 [] \\ / ' ; - =",
        "right-shift" => "右手 Shift 配合左半区大写与符号",
        "left-shift" => "左手 Shift 配合右半区大写与符号",
        "zh-common" => "日常高频短句，带声调拼音引导",
        "zh-words" => "常用双字与多字词组连打",
        "zh-literature" => "诗词名句与经典成语练习",
        "zh-tech" => "软件开发与系统中文术语",
        "en-common" => "日常高频英文短句",
        "en-words" => "常用英文核心词汇连打",
        "en-tech" => "编程关键词、API 与代码短语",
        "punct-zh-en" => "中英文常用标点节奏切换",
        "numbers-symbols" => "数字与常见符号混合实战",
        "mixed-all" => "中英数与符号综合混打",
        _ => "自定义词库（来自 wordbanks 目录）",
    }
}

fn is_ascii_printable(s: &str) -> bool {
    !s.is_empty() && s.bytes().all(|b| (0x20..=0x7E).contains(&b))
}

fn is_hanzi(ch: char) -> bool {
    ('\u{4e00}'..='\u{9fff}').contains(&ch)
}

fn map_zh_punct(ch: char) -> char {
    match ch {
        '，' => ',',
        '。' => '.',
        '！' => '!',
        '？' => '?',
        '；' => ';',
        '：' => ':',
        '、' => '\\',
        '（' => '(',
        '）' => ')',
        '“' | '”' => '"',
        '‘' | '’' => '\'',
        '—' | '–' => '-',
        '…' | '·' => '.',
        '《' => '<',
        '》' => '>',
        '【' | '「' | '『' => '[',
        '】' | '」' | '』' => ']',
        '￥' => '$',
        '　' => ' ',
        other => other,
    }
}

fn is_punct_only(s: &str) -> bool {
    !s.is_empty()
        && s.chars().all(|c| {
            matches!(
                c,
                '.' | ','
                    | '!'
                    | '?'
                    | ';'
                    | ':'
                    | '\''
                    | '"'
                    | '('
                    | ')'
                    | '['
                    | ']'
                    | '{'
                    | '}'
                    | '<'
                    | '>'
                    | '/'
                    | '\\'
                    | '|'
                    | '-'
                    | '_'
                    | '+'
                    | '='
                    | '*'
                    | '&'
                    | '^'
                    | '%'
                    | '$'
                    | '#'
                    | '@'
                    | '~'
                    | '`'
            )
        })
}

fn base_key_for(ch: char) -> char {
    if ch.is_ascii_uppercase() {
        return ch.to_ascii_lowercase();
    }
    match ch {
        '~' => '`',
        '!' => '1',
        '@' => '2',
        '#' => '3',
        '$' => '4',
        '%' => '5',
        '^' => '6',
        '&' => '7',
        '*' => '8',
        '(' => '9',
        ')' => '0',
        '_' => '-',
        '+' => '=',
        '{' => '[',
        '}' => ']',
        '|' => '\\',
        ':' => ';',
        '"' => '\'',
        '<' => ',',
        '>' => '.',
        '?' => '/',
        other => other,
    }
}

fn finger_for_char(ch: char) -> &'static str {
    match base_key_for(ch) {
        '`' | '1' | 'q' | 'a' | 'z' => "左1",
        '2' | 'w' | 's' | 'x' => "左2",
        '3' | 'e' | 'd' | 'c' => "左3",
        '4' | '5' | 'r' | 't' | 'f' | 'g' | 'v' | 'b' => "左4",
        ' ' => "右1",
        '6' | '7' | 'y' | 'u' | 'h' | 'j' | 'n' | 'm' => "右2",
        '8' | 'i' | 'k' | ',' => "右3",
        '9' | 'o' | 'l' | '.' => "右4",
        '0' | '-' | '=' | 'p' | '[' | ']' | '\\' | ';' | '\'' | '/' => "右5",
        _ => "右5",
    }
}

fn make_item_from_tokens(tokens: Vec<PromptToken>) -> Option<WordbankItem> {
    if tokens.is_empty() {
        return None;
    }
    let mut prompt_text = String::new();
    let mut target_text = String::new();
    let mut hanzi_count = 0usize;
    for tok in &tokens {
        if tok.display.is_empty() || !is_ascii_printable(&tok.keys) {
            return None;
        }
        prompt_text.push_str(&tok.display);
        target_text.push_str(&tok.keys);
        hanzi_count += tok.display.chars().filter(|&c| is_hanzi(c)).count();
    }
    if target_text.is_empty() {
        return None;
    }
    Some(WordbankItem {
        tokens,
        prompt_text,
        target_text,
        hanzi_count,
    })
}

fn normalize_raw_item(raw: RawItem, mode: &str) -> Option<WordbankItem> {
    if let Some(raw_tokens) = raw.tokens {
        if !raw_tokens.is_empty() {
            let mut tokens = Vec::with_capacity(raw_tokens.len());
            for rt in raw_tokens {
                let display = rt.display?;
                if display.is_empty() {
                    return None;
                }
                let keys = rt
                    .keys
                    .filter(|k| !k.is_empty())
                    .unwrap_or_else(|| display.chars().map(map_zh_punct).collect());
                if !is_ascii_printable(&keys) {
                    return None;
                }
                let kind = rt.kind.filter(|k| !k.is_empty()).unwrap_or_else(|| {
                    if display == " " {
                        "space".to_string()
                    } else if display.chars().any(is_hanzi) {
                        "zh".to_string()
                    } else if display.chars().all(|c| c.is_ascii_digit()) {
                        "num".to_string()
                    } else if display.chars().count() == 1
                        && !display.chars().all(|c| c.is_ascii_alphanumeric())
                    {
                        "punct".to_string()
                    } else if mode == "zh" {
                        "zh".to_string()
                    } else {
                        "en".to_string()
                    }
                });
                let pinyin = rt
                    .pinyin
                    .map(|p| p.trim().to_string())
                    .filter(|p| !p.is_empty());
                let gloss = rt
                    .gloss
                    .map(|g| g.trim().to_string())
                    .filter(|g| !g.is_empty());
                tokens.push(PromptToken {
                    display,
                    keys,
                    kind,
                    pinyin,
                    gloss,
                });
            }
            return make_item_from_tokens(tokens);
        }
    }

    let text = raw.text?;
    if text.is_empty() {
        return None;
    }
    let mut tokens = Vec::new();
    let mut chars = text.chars().peekable();
    while let Some(ch) = chars.next() {
        if ch == ' ' {
            tokens.push(PromptToken {
                display: " ".to_string(),
                keys: " ".to_string(),
                kind: "space".to_string(),
                pinyin: None,
                gloss: None,
            });
            continue;
        }
        let mut part = String::new();
        part.push(ch);
        while let Some(&next) = chars.peek() {
            if next == ' ' {
                break;
            }
            part.push(chars.next().unwrap());
        }
        let mapped: String = part.chars().map(map_zh_punct).collect();
        if !is_ascii_printable(&mapped) {
            return None;
        }
        let kind = if part.chars().all(|c| c.is_ascii_digit()) {
            "num"
        } else if is_punct_only(&mapped) {
            "punct"
        } else {
            "en"
        };
        tokens.push(PromptToken {
            display: part,
            keys: mapped,
            kind: kind.to_string(),
            pinyin: None,
            gloss: None,
        });
    }
    make_item_from_tokens(tokens)
}

fn parse_wordbank_json(raw_json: &str) -> Option<WordbankData> {
    let parsed: RawWordbank = serde_json::from_str(raw_json).ok()?;
    let id = parsed.id?.trim().to_string();
    if id.is_empty() {
        return None;
    }
    let mode = match parsed.mode.as_deref() {
        Some("zh") => "zh",
        Some("mixed") => "mixed",
        _ => "en",
    }
    .to_string();
    let name = parsed
        .name
        .map(|n| n.trim().to_string())
        .filter(|n| !n.is_empty())
        .unwrap_or_else(|| id.clone());
    let description = parsed
        .description
        .map(|d| d.trim().to_string())
        .filter(|d| !d.is_empty())
        .unwrap_or_else(|| builtin_description(&id).to_string());
    let raw_items = parsed.items?;
    let items: Vec<WordbankItem> = raw_items
        .into_iter()
        .filter_map(|it| normalize_raw_item(it, &mode))
        .collect();
    if items.is_empty() {
        return None;
    }
    Some(WordbankData {
        id,
        name,
        mode,
        items,
        description: Some(description),
    })
}

fn builtin_banks() -> &'static [Arc<WordbankData>] {
    static BUILTINS: OnceLock<Vec<Arc<WordbankData>>> = OnceLock::new();
    BUILTINS
        .get_or_init(|| {
            BUILTIN_JSONS
                .iter()
                .filter_map(|src| parse_wordbank_json(src))
                .map(Arc::new)
                .collect()
        })
        .as_slice()
}

/// Loads strictly from compiled `BUILTIN_JSONS`, ignoring any custom JSON overrides on disk.
pub fn get_builtin_wordbank_items(bank_id: &str) -> Result<WordbankData, String> {
    builtin_banks()
        .iter()
        .find(|b| b.id == bank_id)
        .map(|b| b.as_ref().clone())
        .ok_or_else(|| format!("未找到内置词库: {}", bank_id))
}

fn zh_lookup_map() -> &'static HashMap<&'static str, &'static ZhPoolEntry> {
    static MAP: OnceLock<HashMap<&'static str, &'static ZhPoolEntry>> = OnceLock::new();
    MAP.get_or_init(|| {
        let zh = pools::zh_pool();
        let idioms = pools::zh_idioms();
        let mut map = HashMap::with_capacity(zh.len() + idioms.len());
        for entry in zh {
            map.entry(entry.0.as_str()).or_insert(entry);
        }
        for entry in idioms {
            map.entry(entry.0.as_str()).or_insert(entry);
        }
        map
    })
}

fn en_lookup_map() -> &'static HashMap<&'static str, &'static str> {
    static MAP: OnceLock<HashMap<&'static str, &'static str>> = OnceLock::new();
    MAP.get_or_init(|| {
        let dev = pools::en_dev();
        let en = pools::en_pool();
        let mut map: HashMap<&'static str, &'static str> = HashMap::with_capacity(dev.len() + en.len());
        for entry in dev {
            let gloss = entry.1.as_str();
            map.entry(entry.0.as_str())
                .and_modify(|v: &mut &'static str| {
                    if v.is_empty() && !gloss.is_empty() {
                        *v = gloss;
                    }
                })
                .or_insert(gloss);
        }
        for entry in en {
            let gloss = entry.1.as_str();
            map.entry(entry.0.as_str())
                .and_modify(|v: &mut &'static str| {
                    if v.is_empty() && !gloss.is_empty() {
                        *v = gloss;
                    }
                })
                .or_insert(gloss);
        }
        map
    })
}

fn synthesize_zh_token(text: &str) -> Option<PromptToken> {
    if text.is_empty() || !text.chars().all(is_hanzi) {
        return None;
    }
    let zh_map = zh_lookup_map();
    if let Some(entry) = zh_map.get(text) {
        if is_ascii_printable(&entry.2) {
            return Some(PromptToken {
                display: entry.0.clone(),
                keys: entry.2.clone(),
                kind: "zh".to_string(),
                pinyin: Some(entry.1.clone()),
                gloss: None,
            });
        }
    }
    let mut py_parts = Vec::with_capacity(text.chars().count());
    let mut keys = String::new();
    let mut buf = [0u8; 4];
    for ch in text.chars() {
        let ch_s = ch.encode_utf8(&mut buf);
        let entry = zh_map.get(ch_s as &str)?;
        if !is_ascii_printable(&entry.2) {
            return None;
        }
        py_parts.push(entry.1.as_str());
        keys.push_str(&entry.2);
    }
    if keys.is_empty() {
        return None;
    }
    Some(PromptToken {
        display: text.to_string(),
        keys,
        kind: "zh".to_string(),
        pinyin: Some(py_parts.join(" ")),
        gloss: None,
    })
}

fn is_zh_occurrence_complete(
    token: &str,
    consumed: &str,
    next_expected: &str,
    bank_keys: &HashMap<&str, Vec<&str>>,
) -> bool {
    let zh_map = zh_lookup_map();
    let mut has_any = false;
    let mut matched = false;
    let mut next_is_prefix = false;
    let mut check_key = |k: &str| {
        has_any = true;
        if k == consumed {
            matched = true;
        }
        if k.len() > consumed.len()
            && k.starts_with(consumed)
            && k[consumed.len()..].starts_with(next_expected)
        {
            next_is_prefix = true;
        }
    };
    if let Some(keys) = bank_keys.get(token) {
        for &k in keys {
            check_key(k);
        }
    }
    if let Some(entry) = zh_map.get(token) {
        check_key(entry.2.as_str());
    }
    if matched {
        return !next_is_prefix;
    }
    if !has_any {
        // Fallback for rare Hanzi outside static banks and zh_pool (max syllable = 6 letters)
        return consumed.len() >= token.chars().count().saturating_mul(6);
    }
    false
}

fn scan_custom_fingerprint(data_dir: &Path) -> CustomFingerprint {
    let dir = data_dir.join("wordbanks");
    if !dir.is_dir() {
        return Vec::new();
    }
    let Ok(entries) = fs::read_dir(&dir) else {
        return Vec::new();
    };
    let mut fp = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        let is_json = path
            .extension()
            .and_then(|ext| ext.to_str())
            .map(|ext| ext.eq_ignore_ascii_case("json"))
            .unwrap_or(false);
        if !is_json {
            continue;
        }
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if !meta.is_file() {
            continue;
        }
        let mtime_nanos = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        fp.push((path, meta.len(), mtime_nanos));
    }
    fp.sort_by(|a, b| a.0.cmp(&b.0));
    fp
}

fn is_reserved_bank_id(id: &str) -> bool {
    matches!(id, "weak-drill" | "__auto__" | "full-benchmark") || pools::pool_spec(id).is_some()
}

fn load_custom_banks_cached(data_dir: &Path) -> (Vec<Arc<WordbankData>>, CustomFingerprint) {
    static CUSTOM_CACHE: OnceLock<Mutex<HashMap<PathBuf, CachedCustomBanks>>> = OnceLock::new();
    let cache_mutex = CUSTOM_CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    let fp = scan_custom_fingerprint(data_dir);

    if let Ok(guard) = cache_mutex.lock() {
        if let Some(cached) = guard.get(data_dir) {
            if cached.fingerprint == fp {
                return (cached.banks.clone(), fp);
            }
        }
    }

    let mut banks = Vec::with_capacity(fp.len());
    for (path, len, _) in &fp {
        if *len > MAX_CUSTOM_WORDBANK_BYTES {
            eprintln!(
                "[StealthType] skipping custom wordbank {} ({} bytes > {} byte limit)",
                path.display(),
                len,
                MAX_CUSTOM_WORDBANK_BYTES
            );
            continue;
        }
        let raw = match fs::read_to_string(path) {
            Ok(r) => r,
            Err(err) => {
                eprintln!(
                    "[StealthType] failed to read custom wordbank {}: {}",
                    path.display(),
                    err
                );
                continue;
            }
        };
        match parse_wordbank_json(&raw) {
            Some(bank) if !is_reserved_bank_id(&bank.id) => {
                banks.push(Arc::new(bank));
            }
            Some(bank) => {
                eprintln!(
                    "[StealthType] skipping custom wordbank {}: reserved id '{}'",
                    path.display(),
                    bank.id
                );
            }
            None => {
                eprintln!(
                    "[StealthType] skipping invalid custom wordbank {}",
                    path.display()
                );
            }
        }
    }

    if let Ok(mut guard) = cache_mutex.lock() {
        // Bound cache map size across repeated test directories
        if guard.len() > 64 {
            guard.clear();
        }
        guard.insert(
            data_dir.to_path_buf(),
            CachedCustomBanks {
                fingerprint: fp.clone(),
                banks: banks.clone(),
            },
        );
    }

    (banks, fp)
}

fn load_static_banks_map(data_dir: &Path) -> (HashMap<String, Arc<WordbankData>>, CustomFingerprint) {
    let builtins = builtin_banks();
    let (customs, fp) = load_custom_banks_cached(data_dir);
    let mut map: HashMap<String, Arc<WordbankData>> =
        HashMap::with_capacity(builtins.len() + customs.len());
    for bank in builtins {
        map.insert(bank.id.clone(), Arc::clone(bank));
    }
    for custom in customs {
        map.insert(custom.id.clone(), custom);
    }
    (map, fp)
}

fn ordered_static_banks(map: &HashMap<String, Arc<WordbankData>>) -> Vec<&WordbankData> {
    let mut out = Vec::with_capacity(map.len());
    let mut seen = HashSet::new();
    for id in BANK_ORDER {
        if id == "weak-drill" {
            continue;
        }
        if let Some(bank) = map.get(id) {
            seen.insert(id);
            out.push(bank.as_ref());
        }
    }
    let mut extras: Vec<&WordbankData> = map
        .values()
        .map(|b| b.as_ref())
        .filter(|b| !seen.contains(b.id.as_str()))
        .collect();
    extras.sort_by(|a, b| a.id.cmp(&b.id));
    out.extend(extras);
    out
}

fn find_token_at_key_idx(item: &WordbankItem, key_idx: usize) -> Option<&str> {
    let mut offset = 0usize;
    for tok in &item.tokens {
        let len = tok.keys.chars().count();
        if key_idx >= offset && key_idx < offset + len {
            if tok.kind == "space" || tok.display.trim().is_empty() {
                return None;
            }
            return Some(tok.display.as_str());
        }
        offset += len;
    }
    None
}

#[inline]
fn lookup_bigram(bigram_rank: &HashMap<&str, f64>, a: char, b: char) -> Option<f64> {
    let mut buf = [0u8; 8];
    let len_a = a.encode_utf8(&mut buf[..4]).len();
    let len_b = b.encode_utf8(&mut buf[len_a..len_a + 4]).len();
    let pair = std::str::from_utf8(&buf[..len_a + len_b]).ok()?;
    bigram_rank.get(pair).copied()
}

fn analyze_weaknesses_from_db(db: &AppDb, source_banks: &[&WordbankData]) -> WeaknessProfile {
    #[derive(Default)]
    struct Counter {
        total: usize,
        errors: usize,
    }
    #[derive(Default)]
    struct BigramCounter {
        total: usize,
        errors: usize,
        lat_sum: i64,
        lat_count: usize,
        same_finger: bool,
    }
    #[derive(Default)]
    struct WordSrsState {
        miss_count: usize,
        clean_streak: usize,
        ever_missed: bool,
    }
    struct ActiveWordOccurrence {
        session_id: String,
        line_id: String,
        token: String,
        start_idx: i64,
        max_idx: i64,
        token_char_len: usize,
        is_zh: bool,
        consumed_expected: String,
        had_error_or_correction: bool,
    }

    let mut finger_map: HashMap<String, Counter> = HashMap::new();
    let mut key_map: HashMap<String, Counter> = HashMap::new();
    let mut bigram_map: HashMap<String, BigramCounter> = HashMap::new();
    let mut word_srs: HashMap<String, WordSrsState> = HashMap::new();
    let mut errored_by_line: HashMap<String, Vec<usize>> = HashMap::new();
    let mut total_errors = 0usize;

    let mut target_to_item: HashMap<&str, &WordbankItem> = HashMap::new();
    let mut bank_zh_keys: HashMap<&str, Vec<&str>> = HashMap::new();
    for bank in source_banks {
        for item in &bank.items {
            target_to_item
                .entry(item.target_text.as_str())
                .or_insert(item);
            for tok in &item.tokens {
                if tok.kind == "zh" {
                    let keys = bank_zh_keys.entry(tok.display.as_str()).or_default();
                    let k = tok.keys.as_str();
                    if !keys.contains(&k) {
                        keys.push(k);
                    }
                }
            }
        }
    }

    let mut missed_words: HashMap<String, f64> = HashMap::new();
    let mut missed_targets: HashMap<String, f64> = HashMap::new();

    let is_occurrence_complete = |done: &ActiveWordOccurrence| -> bool {
        if done.is_zh {
            let mut has_known = false;
            if let Some(keys) = bank_zh_keys.get(done.token.as_str()) {
                has_known = true;
                if keys.iter().any(|&k| k == done.consumed_expected) {
                    return true;
                }
            }
            if let Some(entry) = zh_lookup_map().get(done.token.as_str()) {
                has_known = true;
                if entry.2 == done.consumed_expected {
                    return true;
                }
            }
            if has_known {
                false
            } else {
                done.consumed_expected.chars().count() >= done.token_char_len
            }
        } else if done.start_idx >= 0 && done.max_idx >= done.start_idx {
            ((done.max_idx - done.start_idx + 1) as usize) >= done.token_char_len
        } else {
            done.consumed_expected.chars().count() >= done.token_char_len
        }
    };

    let flush_occurrence =
        |occ: Option<ActiveWordOccurrence>, srs: &mut HashMap<String, WordSrsState>| {
            if let Some(done) = occ {
                if done.had_error_or_correction {
                    let rec = srs.entry(done.token).or_default();
                    rec.ever_missed = true;
                    rec.miss_count += 1;
                    rec.clean_streak = 0;
                } else if is_occurrence_complete(&done) {
                    let rec = srs.entry(done.token).or_default();
                    if rec.ever_missed {
                        rec.clean_streak += 1;
                    }
                }
            }
        };

    if let Ok(conn) = db.lock_conn() {
        let mut ks_rows = Vec::new();
        if let Ok(mut stmt) = conn.prepare(
            "SELECT session_id, line_id, idx, expected, correct, was_corrected,
                    finger, latency_ms, bigram, same_finger, token_text
             FROM keystrokes
             ORDER BY ts DESC, idx DESC
             LIMIT ?1",
        ) {
            if let Ok(iter) = stmt.query_map([MAX_KEYSTROKES_TO_SCAN as i64], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, i64>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, i64>(4)?,
                    r.get::<_, i64>(5)?,
                    r.get::<_, String>(6)?,
                    r.get::<_, i64>(7)?,
                    r.get::<_, Option<String>>(8)?,
                    r.get::<_, i64>(9)?,
                    r.get::<_, Option<String>>(10)?,
                ))
            }) {
                for row in iter.flatten() {
                    ks_rows.push(row);
                }
            }
        }
        // Reverse into chronological order for adjacent bigram & per-word SRS progression
        ks_rows.reverse();

        let mut last_line_id = String::new();
        let mut last_idx = -1i64;
        let mut last_expected = String::new();
        let mut active_occ: Option<ActiveWordOccurrence> = None;

        for (
            session_id,
            line_id,
            idx,
            expected,
            correct,
            was_corrected,
            raw_finger,
            latency_ms,
            stored_bg,
            stored_same,
            token_text,
        ) in ks_rows
        {
            if expected.is_empty() {
                continue;
            }
            let is_err = correct == 0;
            let is_imperfect = is_err || was_corrected != 0;
            if is_err {
                total_errors += 1;
                if idx >= 0 && token_text.is_none() {
                    errored_by_line
                        .entry(line_id.clone())
                        .or_default()
                        .push(idx as usize);
                }
            }

            // Per-word-occurrence SRS tracking: an occurrence is clean ONLY if every keystroke
            // within that contiguous (session_id, line_id, token_text) span had correct == 1
            // and was_corrected == 0.
            let clean_token = token_text
                .as_deref()
                .map(str::trim)
                .filter(|t| !t.is_empty());
            match clean_token {
                Some(tok) => {
                    let same_occ = active_occ.as_ref().is_some_and(|o| {
                        if o.session_id != session_id || o.line_id != line_id || o.token != tok {
                            return false;
                        }
                        if idx < 0 || o.max_idx < 0 {
                            return true;
                        }
                        if idx < o.start_idx || idx > o.max_idx + 1 {
                            return false;
                        }
                        if idx <= o.max_idx {
                            return true;
                        }
                        // idx == o.max_idx + 1: split if previous occurrence already consumed its full key sequence
                        if o.is_zh {
                            !is_zh_occurrence_complete(
                                &o.token,
                                &o.consumed_expected,
                                &expected,
                                &bank_zh_keys,
                            )
                        } else {
                            ((idx - o.start_idx) as usize) < o.token_char_len
                        }
                    });
                    if same_occ {
                        if let Some(ref mut o) = active_occ {
                            if is_imperfect {
                                o.had_error_or_correction = true;
                            }
                            if idx >= 0 && idx == o.max_idx + 1 {
                                o.max_idx = idx;
                                o.consumed_expected.push_str(&expected);
                            }
                        }
                    } else {
                        flush_occurrence(active_occ.take(), &mut word_srs);
                        active_occ = Some(ActiveWordOccurrence {
                            session_id: session_id.clone(),
                            line_id: line_id.clone(),
                            token: tok.to_string(),
                            start_idx: idx,
                            max_idx: idx,
                            token_char_len: tok.chars().count().max(1),
                            is_zh: tok.chars().any(is_hanzi),
                            consumed_expected: expected.clone(),
                            had_error_or_correction: is_imperfect,
                        });
                    }
                }
                None => {
                    flush_occurrence(active_occ.take(), &mut word_srs);
                }
            }

            let finger = if raw_finger.is_empty() {
                expected
                    .chars()
                    .next()
                    .map(|c| finger_for_char(c).to_string())
                    .unwrap_or_else(|| "右5".to_string())
            } else {
                raw_finger
            };

            let f_entry = finger_map.entry(finger).or_default();
            f_entry.total += 1;
            if is_err {
                f_entry.errors += 1;
            }

            let k_entry = key_map.entry(expected.clone()).or_default();
            k_entry.total += 1;
            if is_err {
                k_entry.errors += 1;
            }

            let pair = match stored_bg.filter(|b| b.is_ascii() && b.len() == 2) {
                Some(b) => Some(b),
                None if !line_id.is_empty()
                    && line_id == last_line_id
                    && idx == last_idx + 1
                    && last_expected.is_ascii()
                    && last_expected.len() == 1
                    && expected.is_ascii()
                    && expected.len() == 1 =>
                {
                    Some(format!("{}{}", last_expected, expected))
                }
                None => None,
            };

            if let Some(bg) = pair {
                let mut bg_chars = bg.chars();
                if let (Some(c0), Some(c1)) = (bg_chars.next(), bg_chars.next()) {
                    if c0 != ' ' && c1 != ' ' {
                        let same_f =
                            stored_same != 0 || finger_for_char(c0) == finger_for_char(c1);
                        let b_entry = bigram_map.entry(bg).or_default();
                        b_entry.total += 1;
                        if is_err {
                            b_entry.errors += 1;
                        }
                        if latency_ms > 0 && latency_ms <= 5000 {
                            b_entry.lat_sum += latency_ms;
                            b_entry.lat_count += 1;
                        }
                        b_entry.same_finger = b_entry.same_finger || same_f;
                    }
                }
            }

            if !line_id.is_empty() {
                last_line_id = line_id;
                last_idx = idx;
            }
            last_expected = expected;
        }
        flush_occurrence(active_occ.take(), &mut word_srs);

        // Correlate missed lines using stored lines.line_id (falling back to lines.id for pre-v0.5 rows)
        if let Ok(mut l_stmt) = conn.prepare(
            "SELECT COALESCE(NULLIF(line_id, ''), id), target_text, error_count, corrected_count
             FROM lines
             WHERE error_count > 0 OR corrected_count > 0
             ORDER BY ts DESC
             LIMIT ?1",
        ) {
            if let Ok(iter) = l_stmt.query_map([MAX_MISSED_LINES_TO_SCAN as i64], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, i64>(2)?,
                    r.get::<_, i64>(3)?,
                ))
            }) {
                for (line_id, target_text, error_count, corrected_count) in iter.flatten() {
                    let weight = (error_count.max(corrected_count).max(1)) as f64;
                    *missed_targets.entry(target_text.clone()).or_insert(0.0) += weight;
                    if let (Some(item), Some(indices)) = (
                        target_to_item.get(target_text.as_str()),
                        errored_by_line.get(&line_id),
                    ) {
                        for &err_idx in indices {
                            if let Some(tok_display) = find_token_at_key_idx(item, err_idx) {
                                *missed_words.entry(tok_display.to_string()).or_insert(0.0) += 1.0;
                            }
                        }
                    }
                }
            }
        }
    }

    // Apply per-word SRS mastery & 3-streak graduation
    let mut graduated_count = 0usize;
    let mut graduated_tokens: HashSet<String> = HashSet::new();
    for (tok, st) in &word_srs {
        if !st.ever_missed {
            continue;
        }
        if st.clean_streak >= SRS_GRADUATE_STREAK {
            graduated_count += 1;
            graduated_tokens.insert(tok.clone());
        } else {
            let weight = (st.miss_count as f64 - (st.clean_streak as f64) * 0.4).max(1.0);
            *missed_words.entry(tok.clone()).or_insert(0.0) += weight;
        }
    }
    for tok in &graduated_tokens {
        missed_words.remove(tok);
    }

    let mut scored_fingers: Vec<(String, f64)> = finger_map
        .into_iter()
        .filter(|(_, st)| st.total >= 2 && st.errors > 0)
        .map(|(code, st)| {
            let score = (st.errors as f64 + 0.5) / (st.total as f64 + 3.0);
            (code, score)
        })
        .collect();
    scored_fingers.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    let mut weak_fingers: Vec<String> = scored_fingers
        .into_iter()
        .take(3)
        .map(|(code, _)| code)
        .collect();
    if weak_fingers.is_empty() {
        weak_fingers = DEFAULT_WEAK_FINGERS.iter().map(|s| s.to_string()).collect();
    }

    let mut scored_keys: Vec<(String, f64)> = key_map
        .into_iter()
        .filter(|(_, st)| st.errors > 0)
        .map(|(k, st)| {
            let score = ((st.errors as f64 + 0.5) / (st.total as f64 + 2.0))
                * (1.0 + (st.errors as f64).ln_1p());
            (k, score)
        })
        .collect();
    scored_keys.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    let weak_keys: Vec<String> = scored_keys.into_iter().take(10).map(|(k, _)| k).collect();

    let mut scored_bigrams: Vec<(String, f64)> = bigram_map
        .into_iter()
        .filter(|(_, st)| {
            st.errors > 0
                || (st.total >= 3
                    && st.lat_count > 0
                    && (st.lat_sum as f64 / st.lat_count as f64) > 280.0)
        })
        .map(|(pair, st)| {
            let err_rate = (st.errors as f64 + 0.2) / (st.total as f64 + 2.0);
            let avg_lat = if st.lat_count > 0 {
                st.lat_sum as f64 / st.lat_count as f64
            } else {
                150.0
            };
            let lat_factor = (avg_lat / 220.0).min(2.0);
            let same_bonus = if st.same_finger { 1.25 } else { 1.0 };
            let score =
                (err_rate * 2.0 + lat_factor * 0.4) * (1.0 + (st.errors as f64).ln_1p()) * same_bonus;
            (pair, score)
        })
        .collect();
    scored_bigrams.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    let weak_bigrams: Vec<String> = scored_bigrams
        .into_iter()
        .take(15)
        .map(|(pair, _)| pair)
        .collect();

    let has_data = total_errors > 0 || !missed_targets.is_empty();
    let summary_text = if !has_data {
        "暂无错题记录，先强化小指与无名指".to_string()
    } else {
        let mut parts = vec![format!("弱指: {}", weak_fingers.join("/"))];
        if !weak_keys.is_empty() {
            let pretty_keys: Vec<String> = weak_keys
                .iter()
                .take(4)
                .map(|k| if k == " " { "␣".to_string() } else { k.clone() })
                .collect();
            parts.push(format!("弱键: {}", pretty_keys.join("/")));
        }
        if !weak_bigrams.is_empty() {
            let pretty_bg: Vec<&str> = weak_bigrams.iter().take(3).map(|s| s.as_str()).collect();
            parts.push(format!("弱连击: {}", pretty_bg.join("/")));
        }
        if graduated_count > 0 {
            parts.push(format!("已毕业 {} 词", graduated_count));
        }
        parts.join(" · ")
    };

    WeaknessProfile {
        has_data,
        weak_fingers,
        weak_keys,
        weak_bigrams,
        missed_words,
        missed_targets,
        summary_text,
    }
}

fn build_combo_lines(
    tokens: &[&PromptToken],
    max_lines: usize,
    chunk_size: usize,
) -> Vec<WordbankItem> {
    let mut out = Vec::new();
    if tokens.is_empty() || chunk_size == 0 {
        return out;
    }
    let mut i = 0usize;
    while i < tokens.len() && out.len() < max_lines {
        let end = (i + chunk_size).min(tokens.len());
        let slice = &tokens[i..end];
        let mut line_tokens = Vec::with_capacity(slice.len() * 2);
        for (j, tok) in slice.iter().enumerate() {
            line_tokens.push((*tok).clone());
            if j + 1 < slice.len() {
                if tok.kind == "zh" {
                    line_tokens.push(PromptToken {
                        display: "，".to_string(),
                        keys: ",".to_string(),
                        kind: "punct".to_string(),
                        pinyin: None,
                        gloss: None,
                    });
                } else {
                    line_tokens.push(PromptToken {
                        display: " ".to_string(),
                        keys: " ".to_string(),
                        kind: "space".to_string(),
                        pinyin: None,
                        gloss: None,
                    });
                }
            }
        }
        if let Some(item) = make_item_from_tokens(line_tokens) {
            if item.target_text.chars().count() <= 90 {
                out.push(item);
            }
        }
        i += chunk_size;
    }
    out
}

fn build_cold_start_items(banks_map: &HashMap<String, Arc<WordbankData>>) -> Vec<WordbankItem> {
    let plan: [(&str, usize); 7] = [
        ("num-pure", 5),
        ("sym-pure", 5),
        ("pinky-symbols", 4),
        ("right-shift", 4),
        ("left-shift", 4),
        ("en-words", 4),
        ("zh-common", 4),
    ];
    let mut selected = Vec::with_capacity(WEAK_DRILL_TARGET_ITEMS);
    let mut seen = HashSet::new();
    for (bank_id, take_n) in plan {
        if let Some(bank) = banks_map.get(bank_id) {
            for item in bank.items.iter().take(take_n) {
                if seen.insert(item.prompt_text.clone()) {
                    selected.push(item.clone());
                }
            }
        }
    }
    if selected.len() < WEAK_DRILL_MIN_ITEMS {
        for bank in ordered_static_banks(banks_map) {
            for item in &bank.items {
                if seen.insert(item.prompt_text.clone()) {
                    selected.push(item.clone());
                    if selected.len() >= WEAK_DRILL_TARGET_ITEMS {
                        return selected;
                    }
                }
            }
        }
    }
    selected.truncate(WEAK_DRILL_MAX_ITEMS);
    selected
}

fn build_weak_drill_bank(
    db: &AppDb,
    banks_map: &HashMap<String, Arc<WordbankData>>,
) -> (Arc<WordbankData>, String) {
    let source_banks = ordered_static_banks(banks_map);
    let profile = analyze_weaknesses_from_db(db, &source_banks);

    if !profile.has_data {
        let items = build_cold_start_items(banks_map);
        let summary = profile.summary_text;
        return (
            Arc::new(WordbankData {
                id: "weak-drill".to_string(),
                name: "强化弱项".to_string(),
                mode: "mixed".to_string(),
                items,
                description: Some(summary.clone()),
            }),
            summary,
        );
    }

    let finger_rank: HashMap<&str, f64> = profile
        .weak_fingers
        .iter()
        .enumerate()
        .map(|(i, f)| (f.as_str(), (profile.weak_fingers.len() - i) as f64))
        .collect();
    let key_rank: HashMap<&str, f64> = profile
        .weak_keys
        .iter()
        .enumerate()
        .map(|(i, k)| (k.as_str(), (profile.weak_keys.len() - i) as f64))
        .collect();
    let bigram_rank: HashMap<&str, f64> = profile
        .weak_bigrams
        .iter()
        .enumerate()
        .map(|(i, bg)| (bg.as_str(), (profile.weak_bigrams.len() - i) as f64))
        .collect();

    let mut scored_items: Vec<(&WordbankItem, f64)> = Vec::new();
    let mut token_scores: HashMap<(&str, &str), (&PromptToken, f64, bool)> = HashMap::new();
    let mut found_missed: HashSet<&str> = HashSet::new();
    let mut char_buf = [0u8; 4];

    for bank in &source_banks {
        for item in &bank.items {
            let mut score = 0.0f64;
            if let Some(&line_miss_w) = profile.missed_targets.get(item.target_text.as_str()) {
                score += 24.0 * line_miss_w.min(6.0);
            }
            let mut prev_ch: Option<char> = None;
            let mut target_len = 0usize;
            for ch in item.target_text.chars() {
                target_len += 1;
                let ch_s = ch.encode_utf8(&mut char_buf);
                if let Some(&kw) = key_rank.get(ch_s as &str) {
                    score += 10.0 * kw;
                }
                if let Some(&fw) = finger_rank.get(finger_for_char(ch)) {
                    score += 2.5 * fw;
                }
                if let Some(prev) = prev_ch {
                    if let Some(bw) = lookup_bigram(&bigram_rank, prev, ch) {
                        score += 6.0 * bw;
                    }
                }
                prev_ch = Some(ch);
            }

            for tok in &item.tokens {
                if tok.kind == "space" || tok.display.trim().is_empty() {
                    continue;
                }
                let mw = profile
                    .missed_words
                    .get(tok.display.as_str())
                    .copied()
                    .unwrap_or(0.0);
                if mw > 0.0 {
                    score += 28.0 * mw.min(6.0);
                    found_missed.insert(tok.display.as_str());
                }
                let tok_key = (tok.display.as_str(), tok.keys.as_str());
                if let std::collections::hash_map::Entry::Vacant(entry) =
                    token_scores.entry(tok_key)
                {
                    let mut t_score = if mw > 0.0 { 42.0 * mw.min(6.0) } else { 0.0 };
                    let mut prev_t: Option<char> = None;
                    let mut tok_len = 0usize;
                    for ch in tok.keys.chars() {
                        tok_len += 1;
                        let ch_s = ch.encode_utf8(&mut char_buf);
                        if let Some(&kw) = key_rank.get(ch_s as &str) {
                            t_score += 8.0 * kw;
                        }
                        if let Some(&fw) = finger_rank.get(finger_for_char(ch)) {
                            t_score += 2.0 * fw;
                        }
                        if let Some(prev) = prev_t {
                            if let Some(bw) = lookup_bigram(&bigram_rank, prev, ch) {
                                t_score += 6.0 * bw;
                            }
                        }
                        prev_t = Some(ch);
                    }
                    if t_score > 0.0 {
                        let denom = (tok_len.max(1) as f64).sqrt();
                        entry.insert((tok, t_score / denom, mw > 0.0));
                    }
                }
            }

            let denom = (target_len.max(1) as f64).sqrt();
            let norm_score = score / denom;
            if norm_score > 0.0 {
                scored_items.push((item, norm_score));
            }
        }
    }

    // Recover missed words originating from the compressed pools (en_pool, en_dev, zh_pool, zh_idioms)
    let mut unmatched_missed: Vec<(&str, f64)> = profile
        .missed_words
        .iter()
        .filter(|(tok, _)| !found_missed.contains(tok.as_str()))
        .map(|(tok, &w)| (tok.as_str(), w))
        .collect();
    unmatched_missed.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    let en_map = en_lookup_map();
    let mut owned_pool_tokens: Vec<(PromptToken, f64)> = Vec::new();
    for (tok_str, mw) in unmatched_missed.into_iter().take(60) {
        let maybe_tok = if tok_str.chars().any(is_hanzi) {
            synthesize_zh_token(tok_str)
        } else if is_ascii_printable(tok_str) {
            let gloss = en_map
                .get(tok_str)
                .copied()
                .or_else(|| en_map.get(tok_str.to_ascii_lowercase().as_str()).copied())
                .filter(|g| !g.is_empty())
                .map(str::to_string);
            let kind = if tok_str.chars().all(|c| c.is_ascii_digit()) {
                "num"
            } else if is_punct_only(tok_str) {
                "punct"
            } else {
                "en"
            };
            Some(PromptToken {
                display: tok_str.to_string(),
                keys: tok_str.to_string(),
                kind: kind.to_string(),
                pinyin: None,
                gloss,
            })
        } else {
            None
        };
        if let Some(pt) = maybe_tok {
            let mut t_score = 42.0 * mw.min(6.0);
            let mut prev_t: Option<char> = None;
            let mut tok_len = 0usize;
            for ch in pt.keys.chars() {
                tok_len += 1;
                let ch_s = ch.encode_utf8(&mut char_buf);
                if let Some(&kw) = key_rank.get(ch_s as &str) {
                    t_score += 8.0 * kw;
                }
                if let Some(&fw) = finger_rank.get(finger_for_char(ch)) {
                    t_score += 2.0 * fw;
                }
                if let Some(prev) = prev_t {
                    if let Some(bw) = lookup_bigram(&bigram_rank, prev, ch) {
                        t_score += 6.0 * bw;
                    }
                }
                prev_t = Some(ch);
            }
            let denom = (tok_len.max(1) as f64).sqrt();
            owned_pool_tokens.push((pt, t_score / denom));
        }
    }

    scored_items.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    let mut ranked_tokens: Vec<(&PromptToken, f64, bool)> = token_scores.into_values().collect();
    ranked_tokens.extend(owned_pool_tokens.iter().map(|(pt, sc)| (pt, *sc, true)));
    ranked_tokens.sort_by(|a, b| {
        b.2.cmp(&a.2)
            .then_with(|| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal))
    });

    let zh_tokens: Vec<&PromptToken> = ranked_tokens
        .iter()
        .filter(|(t, _, _)| t.kind == "zh")
        .take(25)
        .map(|(t, _, _)| *t)
        .collect();
    let en_tokens: Vec<&PromptToken> = ranked_tokens
        .iter()
        .filter(|(t, _, _)| t.kind == "en" || t.kind == "num" || t.kind == "punct")
        .take(25)
        .map(|(t, _, _)| *t)
        .collect();

    let mut selected: Vec<WordbankItem> = Vec::with_capacity(WEAK_DRILL_TARGET_ITEMS);
    let mut seen: HashSet<String> = HashSet::new();
    let push_unique = |selected: &mut Vec<WordbankItem>,
                       seen: &mut HashSet<String>,
                       item: WordbankItem,
                       cap: usize| {
        if selected.len() >= cap {
            return;
        }
        let len = item.target_text.chars().count();
        if len == 0 || len > 100 || !seen.insert(item.prompt_text.clone()) {
            return;
        }
        selected.push(item);
    };

    for item in build_combo_lines(&zh_tokens, 5, 5) {
        push_unique(&mut selected, &mut seen, item, WEAK_DRILL_MAX_ITEMS);
    }
    for item in build_combo_lines(&en_tokens, 5, 5) {
        push_unique(&mut selected, &mut seen, item, WEAK_DRILL_MAX_ITEMS);
    }
    for (item, _) in scored_items {
        if selected.len() >= WEAK_DRILL_TARGET_ITEMS {
            break;
        }
        push_unique(
            &mut selected,
            &mut seen,
            item.clone(),
            WEAK_DRILL_TARGET_ITEMS,
        );
    }
    if selected.len() < WEAK_DRILL_MIN_ITEMS {
        for item in build_cold_start_items(banks_map) {
            if selected.len() >= WEAK_DRILL_TARGET_ITEMS {
                break;
            }
            push_unique(&mut selected, &mut seen, item, WEAK_DRILL_TARGET_ITEMS);
        }
    }

    let summary = profile.summary_text;
    (
        Arc::new(WordbankData {
            id: "weak-drill".to_string(),
            name: "强化弱项".to_string(),
            mode: "mixed".to_string(),
            items: selected,
            description: Some(summary.clone()),
        }),
        summary,
    )
}

fn get_or_build_weak_drill(
    db: &AppDb,
    data_dir: &Path,
    banks_map: &HashMap<String, Arc<WordbankData>>,
    custom_fp: &CustomFingerprint,
) -> (Arc<WordbankData>, String) {
    let data_version = db.data_version();
    if let Ok(guard) = db.weak_drill_cache.lock() {
        if let Some(ref cached) = *guard {
            if cached.data_version == data_version
                && cached.data_dir == data_dir
                && &cached.custom_fingerprint == custom_fp
            {
                return (Arc::clone(&cached.bank), cached.summary.clone());
            }
        }
    }

    let (bank, summary) = build_weak_drill_bank(db, banks_map);
    if let Ok(mut guard) = db.weak_drill_cache.lock() {
        *guard = Some(CachedWeakDrill {
            data_version,
            data_dir: data_dir.to_path_buf(),
            custom_fingerprint: custom_fp.clone(),
            bank: Arc::clone(&bank),
            summary: summary.clone(),
        });
    }
    (bank, summary)
}

fn builtin_layer(bank_id: &str) -> &'static str {
    match bank_id {
        "num-pure" | "sym-pure" | "num-ladder" | "pinky-symbols" | "right-shift" | "left-shift" => {
            "muscle"
        }
        "zh-words" | "en-words" | "punct-zh-en" | "numbers-symbols" => "vocab",
        "weak-drill" | "full-benchmark" => "dynamic",
        _ => "corpus",
    }
}

fn normalize_import_line(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for ch in raw.chars() {
        match ch {
            '\t' => out.push_str("  "),
            '\u{00a0}' | '\u{3000}' => out.push(' '),
            '\u{2018}' | '\u{2019}' => out.push('\''),
            '\u{201c}' | '\u{201d}' => out.push('"'),
            '\u{2014}' | '\u{2013}' => out.push('-'),
            '\u{2026}' => out.push_str("..."),
            '\u{200b}' | '\u{200c}' | '\u{200d}' | '\u{feff}' => {}
            other => out.push(other),
        }
    }
    out
}

fn cap_leading_spaces(line: &str, max_spaces: usize) -> String {
    let trimmed_end = line.trim_end();
    let lead = trimmed_end.chars().take_while(|&c| c == ' ').count();
    let body = trimmed_end.trim_start_matches(' ');
    if body.is_empty() {
        return String::new();
    }
    let keep = lead.min(max_spaces);
    let mut out = String::with_capacity(keep + body.len());
    for _ in 0..keep {
        out.push(' ');
    }
    out.push_str(body);
    out
}

fn slice_ascii_at_word_boundaries(line: &str, max_chars: usize) -> Vec<String> {
    let chars: Vec<char> = line.chars().collect();
    let mut out = Vec::new();
    let mut start = 0usize;
    while start < chars.len() {
        if chars.len() - start <= max_chars {
            let chunk: String = chars[start..].iter().collect();
            let trimmed_end = chunk.trim_end();
            if !trimmed_end.trim().is_empty() {
                out.push(trimmed_end.to_string());
            }
            break;
        }
        let lead = chars[start..]
            .iter()
            .take_while(|&&c| c == ' ')
            .count()
            .min(max_chars.saturating_sub(1));
        let limit = start + max_chars;
        let mut break_at = None;
        for idx in (start + lead + 1..=limit).rev() {
            if idx < chars.len() && chars[idx].is_whitespace() {
                break_at = Some(idx);
                break;
            }
        }
        if let Some(ws) = break_at {
            let chunk: String = chars[start..ws].iter().collect();
            let trimmed_end = chunk.trim_end();
            if !trimmed_end.trim().is_empty() {
                out.push(trimmed_end.to_string());
            }
            start = ws + 1;
            while start < chars.len() && chars[start].is_whitespace() {
                start += 1;
            }
        } else {
            let chunk: String = chars[start..limit].iter().collect();
            let trimmed_end = chunk.trim_end();
            if !trimmed_end.trim().is_empty() {
                out.push(trimmed_end.to_string());
            }
            start = limit;
        }
    }
    out
}

fn tokenize_cjk_mixed_line(line: &str) -> Vec<PromptToken> {
    let zh_map = zh_lookup_map();
    let chars: Vec<char> = line.chars().collect();
    let mut tokens: Vec<PromptToken> = Vec::new();
    let mut i = 0usize;

    let push_space = |tokens: &mut Vec<PromptToken>| {
        if tokens.last().is_some_and(|t| t.kind != "space") {
            tokens.push(PromptToken {
                display: " ".to_string(),
                keys: " ".to_string(),
                kind: "space".to_string(),
                pinyin: None,
                gloss: None,
            });
        }
    };

    while i < chars.len() {
        let ch = chars[i];
        if ch.is_whitespace() {
            push_space(&mut tokens);
            i += 1;
            continue;
        }
        if is_hanzi(ch) {
            let mut run_end = i;
            while run_end < chars.len() && is_hanzi(chars[run_end]) {
                run_end += 1;
            }
            let mut matched = None;
            let max_try = (run_end - i).min(6);
            for len in (1..=max_try).rev() {
                let candidate: String = chars[i..i + len].iter().collect();
                if let Some(entry) = zh_map.get(candidate.as_str()) {
                    let syl_count = entry.1.split_whitespace().count();
                    if syl_count == len && is_ascii_printable(&entry.2) {
                        matched = Some((len, entry));
                        break;
                    }
                }
            }
            if let Some((len, entry)) = matched {
                tokens.push(PromptToken {
                    display: entry.0.clone(),
                    keys: entry.2.clone(),
                    kind: "zh".to_string(),
                    pinyin: Some(entry.1.clone()),
                    gloss: None,
                });
                i += len;
            } else {
                // Skip unmappable rare glyph cleanly without aborting the whole line
                i += 1;
            }
            continue;
        }
        let mapped = map_zh_punct(ch);
        if mapped != ch && mapped.is_ascii() && (0x20..=0x7E).contains(&(mapped as u8)) {
            if mapped == ' ' {
                push_space(&mut tokens);
            } else {
                tokens.push(PromptToken {
                    display: ch.to_string(),
                    keys: mapped.to_string(),
                    kind: "punct".to_string(),
                    pinyin: None,
                    gloss: None,
                });
            }
            i += 1;
            continue;
        }
        if ch.is_ascii() && (0x21..=0x7E).contains(&(ch as u8)) {
            let mut end = i + 1;
            while end < chars.len()
                && chars[end].is_ascii()
                && (0x21..=0x7E).contains(&(chars[end] as u8))
            {
                end += 1;
            }
            let part: String = chars[i..end].iter().collect();
            let kind = if part.chars().all(|c| c.is_ascii_digit()) {
                "num"
            } else if is_punct_only(&part) {
                "punct"
            } else {
                "en"
            };
            tokens.push(PromptToken {
                display: part.clone(),
                keys: part,
                kind: kind.to_string(),
                pinyin: None,
                gloss: None,
            });
            i = end;
            continue;
        }
        // Skip any other unmappable character cleanly
        i += 1;
    }
    while tokens.last().is_some_and(|t| t.kind == "space") {
        tokens.pop();
    }
    tokens
}

fn chunk_mixed_tokens(tokens: Vec<PromptToken>, max_keys: usize) -> Vec<Vec<PromptToken>> {
    let mut chunks = Vec::new();
    let mut cur: Vec<PromptToken> = Vec::new();
    let mut cur_keys = 0usize;

    let flush = |chunks: &mut Vec<Vec<PromptToken>>, cur: &mut Vec<PromptToken>, cur_keys: &mut usize| {
        while cur.first().is_some_and(|t| t.kind == "space") {
            cur.remove(0);
        }
        while cur.last().is_some_and(|t| t.kind == "space") {
            cur.pop();
        }
        let non_space_keys: usize = cur
            .iter()
            .filter(|t| t.kind != "space")
            .map(|t| t.keys.chars().count())
            .sum();
        if !cur.is_empty() && non_space_keys >= 2 {
            chunks.push(std::mem::take(cur));
        } else {
            cur.clear();
        }
        *cur_keys = 0;
    };

    for tok in tokens {
        let tok_keys = tok.keys.chars().count();
        if cur.is_empty() && tok.kind == "space" {
            continue;
        }
        if !cur.is_empty() && cur_keys + tok_keys > max_keys {
            // Prefer splitting after the last clause punctuation or space when available
            let split_idx = cur
                .iter()
                .rposition(|t| {
                    t.kind == "space"
                        || matches!(
                            t.keys.as_str(),
                            "," | "." | "!" | "?" | ";" | ":"
                        )
                })
                .filter(|&pos| pos + 1 < cur.len() && pos >= cur.len() / 3);
            if let Some(pos) = split_idx {
                let tail = cur.split_off(pos + 1);
                flush(&mut chunks, &mut cur, &mut cur_keys);
                for t in tail {
                    if cur.is_empty() && t.kind == "space" {
                        continue;
                    }
                    cur_keys += t.keys.chars().count();
                    cur.push(t);
                }
            } else {
                flush(&mut chunks, &mut cur, &mut cur_keys);
            }
            if cur.is_empty() && tok.kind == "space" {
                continue;
            }
        }
        let is_sentence_break = tok.kind == "punct"
            && matches!(tok.display.as_str(), "。" | "！" | "？" | "；")
            && cur_keys + tok_keys >= 20;
        cur_keys += tok_keys;
        cur.push(tok);
        if is_sentence_break {
            flush(&mut chunks, &mut cur, &mut cur_keys);
        }
    }
    flush(&mut chunks, &mut cur, &mut cur_keys);
    chunks
}

pub fn import_custom_wordbank(
    data_dir: &Path,
    name: &str,
    content: &str,
    mode: &str,
) -> Result<WordbankMeta, String> {
    let clean_name = name.trim();
    if clean_name.is_empty() {
        return Err("词库名称不能为空".to_string());
    }
    let clean_mode = match mode.trim() {
        "zh" => "zh",
        "mixed" => "mixed",
        _ => "en",
    };
    let mut items = Vec::new();
    for raw_line in content.lines() {
        if items.len() >= 500 {
            break;
        }
        let normalized = normalize_import_line(raw_line);
        let trimmed = normalized.trim();
        if trimmed.chars().count() < 2 {
            continue;
        }
        if trimmed.chars().any(is_hanzi) {
            let tokens = tokenize_cjk_mixed_line(trimmed);
            for chunk in chunk_mixed_tokens(tokens, 68) {
                if items.len() >= 500 {
                    break;
                }
                items.push(serde_json::json!({ "tokens": chunk }));
            }
        } else {
            let mapped: String = normalized.chars().map(map_zh_punct).collect();
            let prepared = cap_leading_spaces(&mapped, 4);
            if prepared.trim().chars().count() < 2 {
                continue;
            }
            for chunk in slice_ascii_at_word_boundaries(&prepared, 72) {
                if items.len() >= 500 {
                    break;
                }
                if chunk.trim().chars().count() >= 2 && is_ascii_printable(&chunk) {
                    items.push(serde_json::json!({ "text": chunk }));
                }
            }
        }
    }
    if items.is_empty() {
        return Err("未解析到可用的练习文本行（支持英文/代码/Markdown 及常见中文 UTF-8 文本）".to_string());
    }
    let slug: String = clean_name
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() {
                c.to_ascii_lowercase()
            } else {
                '-'
            }
        })
        .collect::<String>()
        .trim_matches('-')
        .chars()
        .take(24)
        .collect();
    let id = format!(
        "custom-{}-{}",
        if slug.is_empty() { "import" } else { &slug },
        &uuid::Uuid::new_v4().simple().to_string()[..6]
    );
    let wb_dir = data_dir.join("wordbanks");
    fs::create_dir_all(&wb_dir).map_err(|e| e.to_string())?;
    let payload = serde_json::json!({
        "id": id,
        "name": clean_name,
        "mode": clean_mode,
        "description": format!("本地导入 · {} 行", items.len()),
        "items": items,
    });
    let dest = wb_dir.join(format!("{}.json", id));
    fs::write(
        &dest,
        serde_json::to_string_pretty(&payload).map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())?;
    Ok(WordbankMeta {
        id,
        name: clean_name.to_string(),
        mode: clean_mode.to_string(),
        item_count: items.len(),
        description: format!("本地导入 · {} 行", items.len()),
        layer: Some("dynamic".to_string()),
        has_gloss: Some(false),
    })
}

pub fn list_wordbanks(db: &AppDb, data_dir: &Path) -> Vec<WordbankMeta> {
    let (banks_map, custom_fp) = load_static_banks_map(data_dir);
    let (weak_bank, weak_desc) = get_or_build_weak_drill(db, data_dir, &banks_map, &custom_fp);
    let mut metas = Vec::with_capacity(banks_map.len() + crate::pools::POOL_BANK_SPECS.len() + 2);
    let mut seen: HashSet<String> = HashSet::new();

    for id in BANK_ORDER {
        if id == "weak-drill" {
            seen.insert(id.to_string());
            metas.push(WordbankMeta {
                id: weak_bank.id.clone(),
                name: weak_bank.name.clone(),
                mode: weak_bank.mode.clone(),
                item_count: weak_bank.items.len(),
                description: weak_desc.clone(),
                layer: Some("dynamic".to_string()),
                has_gloss: Some(false),
            });
        } else if let Some(bank) = banks_map.get(id) {
            seen.insert(id.to_string());
            metas.push(WordbankMeta {
                id: bank.id.clone(),
                name: bank.name.clone(),
                mode: bank.mode.clone(),
                item_count: bank.items.len(),
                description: bank
                    .description
                    .clone()
                    .unwrap_or_else(|| builtin_description(&bank.id).to_string()),
                layer: Some(builtin_layer(&bank.id).to_string()),
                has_gloss: Some(false),
            });
        }
    }

    // Dynamic full-benchmark entry
    seen.insert("full-benchmark".to_string());
    metas.push(WordbankMeta {
        id: "full-benchmark".to_string(),
        name: "全面测试".to_string(),
        mode: "mixed".to_string(),
        item_count: 20,
        description: "跨全库随机抽样 · 综合诊断".to_string(),
        layer: Some("dynamic".to_string()),
        has_gloss: Some(true),
    });

    // Dual-engine compressed pools (118,822+ entries)
    for meta in crate::pools::list_pool_metas() {
        if seen.insert(meta.id.clone()) {
            metas.push(meta);
        }
    }

    let mut extras: Vec<&WordbankData> = banks_map
        .values()
        .map(|b| b.as_ref())
        .filter(|b| !seen.contains(&b.id))
        .collect();
    extras.sort_by(|a, b| a.id.cmp(&b.id));
    for bank in extras {
        metas.push(WordbankMeta {
            id: bank.id.clone(),
            name: bank.name.clone(),
            mode: bank.mode.clone(),
            item_count: bank.items.len(),
            description: bank
                .description
                .clone()
                .unwrap_or_else(|| builtin_description(&bank.id).to_string()),
            layer: Some("dynamic".to_string()),
            has_gloss: Some(false),
        });
    }
    metas
}

pub fn get_wordbank_items(
    db: &AppDb,
    data_dir: &Path,
    bank_id: &str,
) -> Result<WordbankData, String> {
    let (banks_map, custom_fp) = load_static_banks_map(data_dir);
    if bank_id == "weak-drill" {
        let (weak_bank, _) = get_or_build_weak_drill(db, data_dir, &banks_map, &custom_fp);
        return Ok(weak_bank.as_ref().clone());
    }
    if bank_id == "full-benchmark" {
        return Ok(crate::pools::build_full_benchmark(&banks_map, 20));
    }
    if crate::pools::pool_spec(bank_id).is_some() {
        return crate::pools::build_pool_bank(bank_id, 40)
            .ok_or_else(|| format!("加载词池失败: {}", bank_id));
    }
    banks_map
        .get(bank_id)
        .map(|b| b.as_ref().clone())
        .ok_or_else(|| format!("未找到词库: {}", bank_id))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ingest::{clear_history_atomic, ingest_local_events_batch, poll_jsonl};
    use serde_json::json;
    use uuid::Uuid;

    fn temp_dir(label: &str) -> std::path::PathBuf {
        let dir =
            std::env::temp_dir().join(format!("st-wb-{}-{}", label, Uuid::new_v4().simple()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn all_16_builtins_parse_cleanly_and_match_order() {
        let dir = temp_dir("builtins");
        let db = AppDb::open_memory().unwrap();
        let builtins = builtin_banks();
        assert_eq!(builtins.len(), 16);

        let metas = list_wordbanks(&db, &dir);
        let expected_total = 17 + 1 + crate::pools::POOL_BANK_SPECS.len();
        assert_eq!(metas.len(), expected_total);
        let first_seven: Vec<&str> = metas.iter().take(7).map(|m| m.id.as_str()).collect();
        assert_eq!(
            first_seven,
            vec![
                "num-pure",
                "sym-pure",
                "num-ladder",
                "pinky-symbols",
                "right-shift",
                "left-shift",
                "weak-drill",
            ]
        );
        for meta in &metas {
            assert!(meta.item_count > 0, "bank {} should not be empty", meta.id);
            assert!(
                !meta.description.trim().is_empty(),
                "bank {} should have description",
                meta.id
            );
            let data = get_wordbank_items(&db, &dir, &meta.id).unwrap();
            if crate::pools::pool_spec(&meta.id).is_some() {
                assert!(!data.items.is_empty() && data.items.len() <= 60);
            } else {
                assert_eq!(data.items.len(), meta.item_count);
            }
            assert!(data.description.is_some());
            for item in &data.items {
                assert!(!item.tokens.is_empty());
                assert!(is_ascii_printable(&item.target_text));
            }
        }
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn num_pure_is_strictly_digits_and_spaces() {
        let dir = temp_dir("num");
        let db = AppDb::open_memory().unwrap();
        let data = get_wordbank_items(&db, &dir, "num-pure").unwrap();
        assert!(!data.items.is_empty());
        for item in &data.items {
            assert!(
                item.target_text
                    .chars()
                    .all(|c| c.is_ascii_digit() || c == ' '),
                "non-digit found in num-pure: {:?}",
                item.target_text
            );
        }
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn sym_pure_is_strictly_ascii_symbols_and_spaces() {
        let dir = temp_dir("sym");
        let db = AppDb::open_memory().unwrap();
        let data = get_wordbank_items(&db, &dir, "sym-pure").unwrap();
        assert!(!data.items.is_empty());
        for item in &data.items {
            assert!(
                item.target_text
                    .chars()
                    .all(|c| c == ' ' || (c.is_ascii_graphic() && !c.is_ascii_alphanumeric())),
                "non-symbol found in sym-pure: {:?}",
                item.target_text
            );
        }
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn zh_common_contains_tone_marked_pinyin() {
        let dir = temp_dir("zh");
        let db = AppDb::open_memory().unwrap();
        let data = get_wordbank_items(&db, &dir, "zh-common").unwrap();
        let tone_chars = "āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ";
        let mut hanzi_tokens = 0usize;
        let mut toned_tokens = 0usize;
        for item in &data.items {
            for tok in &item.tokens {
                if tok.kind == "zh" && tok.display.chars().any(is_hanzi) {
                    hanzi_tokens += 1;
                    let py = tok
                        .pinyin
                        .as_deref()
                        .expect("zh Hanzi token must carry pinyin");
                    assert!(!py.trim().is_empty());
                    if py.chars().any(|c| tone_chars.contains(c)) {
                        toned_tokens += 1;
                    }
                }
            }
        }
        assert!(hanzi_tokens > 0);
        assert!(toned_tokens > hanzi_tokens / 2);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn weak_drill_cold_start_populated_and_cache_invalidates() {
        let dir = temp_dir("weak");
        let db = AppDb::open_memory().unwrap();

        // Cold-start fallback
        let cold = get_wordbank_items(&db, &dir, "weak-drill").unwrap();
        assert!(
            (WEAK_DRILL_MIN_ITEMS..=WEAK_DRILL_MAX_ITEMS).contains(&cold.items.len()),
            "cold-start weak-drill count was {}",
            cold.items.len()
        );
        assert!(cold
            .description
            .as_deref()
            .unwrap_or("")
            .contains("暂无错题记录"));
        let cold_meta = list_wordbanks(&db, &dir)
            .into_iter()
            .find(|m| m.id == "weak-drill")
            .unwrap();
        assert!(cold_meta.description.contains("暂无错题记录"));

        // Populate with targeted errors on 右5 / '[' / ';'
        let events = vec![
            json!({
                "id": "ss-w1", "ts": 1000i64, "sessionId": "sw1", "type": "session_start",
                "bankId": "pinky-symbols", "bankName": "右小指符号", "languageId": "stealthtype-studio"
            }),
            json!({
                "id": "k-w1", "ts": 1100i64, "sessionId": "sw1", "type": "keystroke",
                "bankId": "pinky-symbols", "lineId": "lw1", "idx": 0,
                "expected": "[", "actual": "p", "correct": false, "wasCorrected": false,
                "finger": "右5", "shiftFinger": null, "possibleShiftMiss": false,
                "latencyMs": 420, "bigram": "p[", "sameFinger": true, "tokenText": "["
            }),
            json!({
                "id": "k-w2", "ts": 1200i64, "sessionId": "sw1", "type": "keystroke",
                "bankId": "pinky-symbols", "lineId": "lw1", "idx": 1,
                "expected": "[", "actual": "]", "correct": false, "wasCorrected": false,
                "finger": "右5", "shiftFinger": null, "possibleShiftMiss": false,
                "latencyMs": 390, "bigram": "[]", "sameFinger": true, "tokenText": "["
            }),
            json!({
                "id": "k-w3", "ts": 1300i64, "sessionId": "sw1", "type": "keystroke",
                "bankId": "pinky-symbols", "lineId": "lw1", "idx": 2,
                "expected": ";", "actual": "'", "correct": false, "wasCorrected": false,
                "finger": "右5", "shiftFinger": null, "possibleShiftMiss": false,
                "latencyMs": 350, "bigram": "[;", "sameFinger": true, "tokenText": ";"
            }),
            json!({
                "id": "lw1-ev", "ts": 1400i64, "sessionId": "sw1", "type": "line_complete",
                "bankId": "pinky-symbols", "lineId": "lw1", "promptText": "[]", "targetText": "[]",
                "charCount": 2, "hanziCount": 0, "totalKeystrokes": 4,
                "errorCount": 2, "correctedCount": 2, "durationMs": 800,
                "cpm": 150.0, "wpm": 30.0, "accuracy": 0.0, "keystrokeAccuracy": 0.5,
                "avgErrorLagChars": 1.0
            }),
        ];
        ingest_local_events_batch(&db, &dir, &events).unwrap();

        // Cache must automatically invalidate on data_version bump
        let populated = get_wordbank_items(&db, &dir, "weak-drill").unwrap();
        assert!(
            (WEAK_DRILL_MIN_ITEMS..=WEAK_DRILL_MAX_ITEMS).contains(&populated.items.len()),
            "populated weak-drill count was {}",
            populated.items.len()
        );
        let desc = populated.description.as_deref().unwrap_or("");
        assert!(desc.contains("右5"));
        assert!(desc.contains("["));

        let hits = populated
            .items
            .iter()
            .take(10)
            .filter(|it| it.target_text.contains('[') || it.target_text.contains(';'))
            .count();
        assert!(
            hits >= 5,
            "expected weak-drill top items to target '[' or ';', got {}",
            hits
        );

        // Clearing history must invalidate cache back to cold-start
        clear_history_atomic(&db, &dir).unwrap();
        let after_clear = get_wordbank_items(&db, &dir, "weak-drill").unwrap();
        assert!(after_clear
            .description
            .as_deref()
            .unwrap_or("")
            .contains("暂无错题记录"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn per_word_occurrence_srs_requires_3_clean_occurrences_and_does_not_graduate_mid_word() {
        let dir = temp_dir("srs");
        let db = AppDb::open_memory().unwrap();
        let mut events = Vec::new();
        let mut ts = 10_000i64;
        let mut push_word = |events: &mut Vec<serde_json::Value>,
                             line_id: &str,
                             word: &str,
                             miss_first_char: bool| {
            for (idx, ch) in word.chars().enumerate() {
                if miss_first_char && idx == 0 {
                    events.push(json!({
                        "id": format!("{}-err-{}", line_id, idx), "ts": ts, "sessionId": "s-srs",
                        "type": "keystroke", "bankId": "en-words", "lineId": line_id, "idx": idx as i64,
                        "expected": ch.to_string(), "actual": "x", "correct": false, "wasCorrected": false,
                        "finger": "左4", "shiftFinger": null, "possibleShiftMiss": false,
                        "latencyMs": 200, "tokenText": word, "sameFinger": false
                    }));
                    ts += 100;
                    events.push(json!({
                        "id": format!("{}-fix-{}", line_id, idx), "ts": ts, "sessionId": "s-srs",
                        "type": "keystroke", "bankId": "en-words", "lineId": line_id, "idx": idx as i64,
                        "expected": ch.to_string(), "actual": ch.to_string(), "correct": true, "wasCorrected": true,
                        "finger": "左4", "shiftFinger": null, "possibleShiftMiss": false,
                        "latencyMs": 150, "tokenText": word, "sameFinger": false
                    }));
                } else {
                    events.push(json!({
                        "id": format!("{}-ok-{}", line_id, idx), "ts": ts, "sessionId": "s-srs",
                        "type": "keystroke", "bankId": "en-words", "lineId": line_id, "idx": idx as i64,
                        "expected": ch.to_string(), "actual": ch.to_string(), "correct": true, "wasCorrected": false,
                        "finger": "左4", "shiftFinger": null, "possibleShiftMiss": false,
                        "latencyMs": 120, "tokenText": word, "sameFinger": false
                    }));
                }
                ts += 100;
            }
        };

        // Attempt 1: miss char 0 of 8-char word "function", then type chars 1..7 cleanly.
        // MUST NOT graduate mid-word!
        push_word(&mut events, "l1", "function", true);
        ingest_local_events_batch(&db, &dir, &events).unwrap();
        let (banks_map, _) = load_static_banks_map(&dir);
        let source_banks = ordered_static_banks(&banks_map);
        let prof1 = analyze_weaknesses_from_db(&db, &source_banks);
        assert!(
            prof1.missed_words.contains_key("function"),
            "word must remain missed after partial-error attempt"
        );
        assert!(!prof1.summary_text.contains("已毕业"));

        // Attempts 2 & 3: 2 clean occurrences -> still NOT graduated (< 3)
        let mut clean_2 = Vec::new();
        push_word(&mut clean_2, "l2", "function", false);
        push_word(&mut clean_2, "l3", "function", false);
        ingest_local_events_batch(&db, &dir, &clean_2).unwrap();
        let prof2 = analyze_weaknesses_from_db(&db, &source_banks);
        assert!(prof2.missed_words.contains_key("function"));
        assert!(!prof2.summary_text.contains("已毕业"));

        // Attempt 4: 3rd clean occurrence -> GRADUATED!
        let mut clean_3 = Vec::new();
        push_word(&mut clean_3, "l4", "function", false);
        ingest_local_events_batch(&db, &dir, &clean_3).unwrap();
        let prof3 = analyze_weaknesses_from_db(&db, &source_banks);
        assert!(
            !prof3.missed_words.contains_key("function"),
            "word should graduate after 3 consecutive clean occurrences"
        );
        assert!(prof3.summary_text.contains("已毕业 1 词"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn legacy_null_token_text_correlates_via_line_id_and_skips_backward_bigrams() {
        let dir = temp_dir("legacy-lineid");
        let db = AppDb::open_memory().unwrap();
        let (banks_map, _) = load_static_banks_map(&dir);
        let en_common = banks_map.get("en-common").unwrap();
        let sample_item = &en_common.items[0];
        let first_word = sample_item
            .tokens
            .iter()
            .find(|t| t.kind != "space")
            .unwrap()
            .display
            .clone();
        let chars: Vec<char> = sample_item.target_text.chars().collect();
        assert!(chars.len() >= 3);

        // Emit keystrokes WITHOUT tokenText and WITHOUT bigram, including a backspace jump idx 2 -> idx 1
        // and a line_complete whose event id ("ev-line-999") differs from lineId ("line-uuid-1").
        let events = vec![
            json!({
                "id": "k-lg-0", "ts": 1000i64, "sessionId": "s-lg", "type": "keystroke",
                "bankId": "en-common", "lineId": "line-uuid-1", "idx": 0,
                "expected": chars[0].to_string(), "actual": "!", "correct": false, "wasCorrected": false,
                "finger": "左4", "shiftFinger": null, "possibleShiftMiss": false, "latencyMs": 200
            }),
            json!({
                "id": "k-lg-2", "ts": 1100i64, "sessionId": "s-lg", "type": "keystroke",
                "bankId": "en-common", "lineId": "line-uuid-1", "idx": 2,
                "expected": chars[2].to_string(), "actual": "!", "correct": false, "wasCorrected": false,
                "finger": "左4", "shiftFinger": null, "possibleShiftMiss": false, "latencyMs": 200
            }),
            // Backspace jump backward: idx 2 -> idx 1 must NOT fabricate bigram (chars[2], chars[1])
            json!({
                "id": "k-lg-1", "ts": 1200i64, "sessionId": "s-lg", "type": "keystroke",
                "bankId": "en-common", "lineId": "line-uuid-1", "idx": 1,
                "expected": chars[1].to_string(), "actual": "!", "correct": false, "wasCorrected": false,
                "finger": "左4", "shiftFinger": null, "possibleShiftMiss": false, "latencyMs": 200
            }),
            json!({
                "id": "ev-line-999", "ts": 1500i64, "sessionId": "s-lg", "type": "line_complete",
                "bankId": "en-common", "lineId": "line-uuid-1",
                "promptText": sample_item.prompt_text, "targetText": sample_item.target_text,
                "charCount": chars.len() as i64, "hanziCount": 0, "totalKeystrokes": 4,
                "errorCount": 3, "correctedCount": 1, "durationMs": 500,
                "cpm": 200.0, "wpm": 40.0, "accuracy": 0.5, "keystrokeAccuracy": 0.5
            }),
        ];
        ingest_local_events_batch(&db, &dir, &events).unwrap();

        let source_banks = ordered_static_banks(&banks_map);
        let prof = analyze_weaknesses_from_db(&db, &source_banks);
        assert!(
            prof.missed_words.contains_key(&first_word),
            "expected legacy line_id join to recover missed word '{}'",
            first_word
        );
        let bogus_backward = format!("{}{}", chars[2], chars[1]);
        assert!(
            !prof.weak_bigrams.contains(&bogus_backward),
            "backward backspace jump must not produce bogus bigram '{}'",
            bogus_backward
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn custom_wordbanks_override_append_ignore_malformed_and_invalidate_cache() {
        let dir = temp_dir("custom");
        let wb_dir = dir.join("wordbanks");
        fs::create_dir_all(&wb_dir).unwrap();
        fs::write(wb_dir.join("bad.json"), "{not valid json").unwrap();
        fs::write(
            wb_dir.join("extra.json"),
            r#"{"id":"my-custom","name":"我的专项","mode":"en","description":"专项说明","items":[{"text":"abc 123"}]}"#,
        )
        .unwrap();
        fs::write(
            wb_dir.join("override.json"),
            r#"{"id":"num-pure","name":"自定义纯数字","mode":"en","items":[{"text":"99 88 77"}]}"#,
        )
        .unwrap();

        let db = AppDb::open_memory().unwrap();
        let metas = list_wordbanks(&db, &dir);
        assert_eq!(metas.len(), 18 + 1 + crate::pools::POOL_BANK_SPECS.len());
        let custom = get_wordbank_items(&db, &dir, "my-custom").unwrap();
        assert_eq!(custom.name, "我的专项");
        assert_eq!(custom.description.as_deref(), Some("专项说明"));
        assert_eq!(custom.items[0].target_text, "abc 123");
        assert_eq!(custom.items[0].tokens.len(), 3);

        let overridden = get_wordbank_items(&db, &dir, "num-pure").unwrap();
        assert_eq!(overridden.name, "自定义纯数字");
        assert_eq!(overridden.items[0].target_text, "99 88 77");

        // Adding another custom bank invalidates custom fingerprint cache automatically
        fs::write(
            wb_dir.join("extra2.json"),
            r#"{"id":"my-custom-2","name":"第二个专项","mode":"en","items":[{"text":"xyz 789"}]}"#,
        )
        .unwrap();
        assert_eq!(
            list_wordbanks(&db, &dir).len(),
            19 + 1 + crate::pools::POOL_BANK_SPECS.len()
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn ingest_local_events_persists_mirrors_and_respects_epoch() {
        let dir = temp_dir("ingest-local");
        let db = AppDb::open_memory().unwrap();

        let batch = vec![
            json!({
                "id": "ss-l1", "ts": 1000i64, "sessionId": "sl1", "type": "session_start",
                "bankId": "num-pure", "bankName": "纯数字", "languageId": "stealthtype-studio"
            }),
            json!({
                "id": "k-l1", "ts": 1100i64, "sessionId": "sl1", "type": "keystroke",
                "bankId": "num-pure", "lineId": "ll1", "idx": 0,
                "expected": "4", "actual": "4", "correct": true, "wasCorrected": false,
                "finger": "左4", "shiftFinger": null, "possibleShiftMiss": false,
                "latencyMs": 120, "sameFinger": false, "tokenText": "4"
            }),
        ];
        assert_eq!(ingest_local_events_batch(&db, &dir, &batch).unwrap(), 2);
        // Re-sending identical session_start + keystroke creates zero duplicate changes
        assert_eq!(ingest_local_events_batch(&db, &dir, &batch).unwrap(), 0);
        assert_eq!(ingest_local_events_batch(&db, &dir, &batch[1..]).unwrap(), 0);
        // Local events are mirrored into events.jsonl and poll_jsonl scans past with 0 changes
        assert!(dir.join("events.jsonl").exists());
        assert_eq!(poll_jsonl(&db, &dir).unwrap(), 0);

        {
            let conn = db.lock_conn().unwrap();
            let sc: i64 = conn
                .query_row("SELECT COUNT(*) FROM sessions", [], |r| r.get(0))
                .unwrap();
            let kc: i64 = conn
                .query_row("SELECT COUNT(*) FROM keystrokes", [], |r| r.get(0))
                .unwrap();
            assert_eq!(sc, 1);
            assert_eq!(kc, 1);
        }

        // Bump epoch via clear_history_atomic
        let epoch = clear_history_atomic(&db, &dir).unwrap();
        assert_eq!(epoch, 1);

        // Explicit stale epoch 0 event is rejected
        let stale = vec![json!({
            "id": "k-stale", "ts": 2000i64, "sessionId": "sl2", "epoch": 0, "type": "keystroke",
            "bankId": "num-pure", "lineId": "ll2", "idx": 0,
            "expected": "5", "actual": "5", "correct": true, "wasCorrected": false,
            "finger": "左4", "shiftFinger": null, "possibleShiftMiss": false,
            "latencyMs": 110
        })];
        assert_eq!(ingest_local_events_batch(&db, &dir, &stale).unwrap(), 0);

        // Fresh local event omitting epoch gets stamped with current epoch (1) and accepted
        let fresh = vec![json!({
            "id": "k-fresh", "ts": 2100i64, "sessionId": "sl2", "type": "keystroke",
            "bankId": "num-pure", "lineId": "ll2", "idx": 0,
            "expected": "5", "actual": "5", "correct": true, "wasCorrected": false,
            "finger": "左4", "shiftFinger": null, "possibleShiftMiss": false,
            "latencyMs": 110
        })];
        assert_eq!(ingest_local_events_batch(&db, &dir, &fresh).unwrap(), 1);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn get_builtin_wordbank_items_ignores_custom_disk_override() {
        let dir = temp_dir("builtin-strict");
        let wb_dir = dir.join("wordbanks");
        fs::create_dir_all(&wb_dir).unwrap();
        fs::write(
            wb_dir.join("override.json"),
            r#"{"id":"num-pure","name":"Spoofed","mode":"en","items":[{"text":"00 00 00"}]}"#,
        )
        .unwrap();

        let db = AppDb::open_memory().unwrap();
        let disk_loaded = get_wordbank_items(&db, &dir, "num-pure").unwrap();
        assert_eq!(disk_loaded.name, "Spoofed");

        let strict_builtin = get_builtin_wordbank_items("num-pure").unwrap();
        assert_ne!(strict_builtin.name, "Spoofed");
        assert!(!strict_builtin.items.is_empty());
        assert!(get_builtin_wordbank_items("nonexistent-bank").is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn consecutive_identical_hanzi_tokens_do_not_merge_in_srs() {
        let dir = temp_dir("srs-dup-zh");
        let db = AppDb::open_memory().unwrap();
        let mut events = Vec::new();
        let mut ts = 20_000i64;
        // Miss first "轻" (idx 0..3), then type three clean "轻" consecutively on the same line (idx 4..15)
        for (idx, ch) in "qingqingqingqing".chars().enumerate() {
            let is_first_err = idx == 0;
            if is_first_err {
                events.push(json!({
                    "id": format!("z-err-{}", idx), "ts": ts, "sessionId": "s-zh",
                    "type": "keystroke", "bankId": "zh-words", "lineId": "l-zh", "idx": idx as i64,
                    "expected": ch.to_string(), "actual": "x", "correct": false, "wasCorrected": false,
                    "finger": "左1", "shiftFinger": null, "possibleShiftMiss": false,
                    "latencyMs": 200, "tokenText": "轻", "sameFinger": false
                }));
                ts += 50;
            }
            events.push(json!({
                "id": format!("z-ok-{}", idx), "ts": ts, "sessionId": "s-zh",
                "type": "keystroke", "bankId": "zh-words", "lineId": "l-zh", "idx": idx as i64,
                "expected": ch.to_string(), "actual": ch.to_string(),
                "correct": true, "wasCorrected": is_first_err,
                "finger": "左1", "shiftFinger": null, "possibleShiftMiss": false,
                "latencyMs": 120, "tokenText": "轻", "sameFinger": false
            }));
            ts += 100;
        }
        ingest_local_events_batch(&db, &dir, &events).unwrap();
        let (banks_map, _) = load_static_banks_map(&dir);
        let source_banks = ordered_static_banks(&banks_map);
        let prof = analyze_weaknesses_from_db(&db, &source_banks);
        assert!(
            !prof.missed_words.contains_key("轻"),
            "3 consecutive clean '轻' after 1 missed '轻' should split & graduate"
        );
        assert!(prof.summary_text.contains("已毕业 1 词"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn weak_drill_recovers_missed_words_from_compressed_pools_and_uses_spaces_for_punct() {
        let dir = temp_dir("weak-pools");
        let db = AppDb::open_memory().unwrap();
        let events = vec![
            json!({
                "id": "wp-1", "ts": 1000i64, "sessionId": "swp", "type": "keystroke",
                "bankId": "en-dev-vocab", "lineId": "lwp1", "idx": 0,
                "expected": "P", "actual": "O", "correct": false, "wasCorrected": false,
                "finger": "右5", "shiftFinger": "左1", "possibleShiftMiss": false,
                "latencyMs": 220, "tokenText": "Promise.race", "sameFinger": false
            }),
            json!({
                "id": "wp-2", "ts": 1100i64, "sessionId": "swp", "type": "keystroke",
                "bankId": "zh-idioms", "lineId": "lwp2", "idx": 0,
                "expected": "a", "actual": "s", "correct": false, "wasCorrected": false,
                "finger": "左1", "shiftFinger": null, "possibleShiftMiss": false,
                "latencyMs": 240, "tokenText": "阿鼻地狱", "sameFinger": false
            }),
            json!({
                "id": "wp-3", "ts": 1200i64, "sessionId": "swp", "type": "keystroke",
                "bankId": "sym-pure", "lineId": "lwp3", "idx": 0,
                "expected": ";", "actual": "'", "correct": false, "wasCorrected": false,
                "finger": "右5", "shiftFinger": null, "possibleShiftMiss": false,
                "latencyMs": 210, "tokenText": ";", "sameFinger": false
            }),
        ];
        ingest_local_events_batch(&db, &dir, &events).unwrap();
        let drill = get_wordbank_items(&db, &dir, "weak-drill").unwrap();
        let all_prompts: String = drill
            .items
            .iter()
            .map(|it| it.prompt_text.as_str())
            .collect::<Vec<_>>()
            .join("\n");
        assert!(all_prompts.contains("Promise.race"), "expected pool dev term in weak-drill");
        assert!(all_prompts.contains("阿鼻地狱"), "expected pool idiom in weak-drill");

        let punct_tok = PromptToken {
            display: ";".to_string(),
            keys: ";".to_string(),
            kind: "punct".to_string(),
            pinyin: None,
            gloss: None,
        };
        let en_tok = PromptToken {
            display: "abc".to_string(),
            keys: "abc".to_string(),
            kind: "en".to_string(),
            pinyin: None,
            gloss: None,
        };
        let combo = build_combo_lines(&[&punct_tok, &en_tok], 2, 2);
        assert_eq!(combo[0].prompt_text, "; abc");
        assert_eq!(combo[0].target_text, "; abc");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn import_custom_wordbank_normalizes_punct_wraps_words_and_supports_chinese() {
        let dir = temp_dir("import-upgrade");
        let db = AppDb::open_memory().unwrap();
        let content = [
            "alpha—beta – gamma…\u{00a0}“delta” ‘echo’",
            "    return ok;",
            "{}",
            ");",
            "supercalifragilistic expialidocious extraordinary documentation implementation verification",
            "策略优化绿色旅游，女人律师！",
        ]
        .join("\n");
        let meta = import_custom_wordbank(&dir, "升级测试", &content, "mixed").unwrap();
        let loaded = get_wordbank_items(&db, &dir, &meta.id).unwrap();
        let targets: Vec<&str> = loaded.items.iter().map(|it| it.target_text.as_str()).collect();
        assert!(targets.contains(&"alpha-beta - gamma... \"delta\" 'echo'"), "targets={:?}", targets);
        assert!(targets.contains(&"    return ok;"), "targets={:?}", targets);
        assert!(targets.contains(&"{}"), "targets={:?}", targets);
        assert!(targets.contains(&");"), "targets={:?}", targets);

        // Wrapped line must not break mid-word
        for t in &targets {
            if t.contains("docu") {
                assert!(t.contains("documentation"), "mid-word split detected in {:?}", t);
            }
            if t.contains("verif") {
                assert!(t.contains("verification"), "mid-word split detected in {:?}", t);
            }
        }

        // Chinese line auto-annotated with ü -> v keys and tone-marked pinyin
        let zh_item = loaded
            .items
            .iter()
            .find(|it| it.prompt_text.contains("绿色旅游"))
            .expect("missing imported Chinese line");
        assert!(zh_item.target_text.contains("celve"), "got {}", zh_item.target_text);
        assert!(zh_item.target_text.contains("lvse"), "got {}", zh_item.target_text);
        assert!(zh_item.target_text.contains("lvyou"), "got {}", zh_item.target_text);
        assert!(zh_item.target_text.contains("nvren"), "got {}", zh_item.target_text);
        assert!(zh_item.target_text.contains("lvshi"), "got {}", zh_item.target_text);
        assert!(zh_item
            .tokens
            .iter()
            .filter(|t| t.kind == "zh")
            .all(|t| t.pinyin.as_deref().is_some_and(|p| !p.is_empty())));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn custom_banks_reject_reserved_ids_and_import_validates_printable_ascii() {
        let dir = temp_dir("reserved-and-ascii");
        let wb_dir = dir.join("wordbanks");
        fs::create_dir_all(&wb_dir).unwrap();
        for reserved in ["weak-drill", "__auto__", "full-benchmark", "en-top-1k"] {
            fs::write(
                wb_dir.join(format!("{}.json", reserved)),
                format!(
                    r#"{{"id":"{}","name":"Spoof","mode":"en","items":[{{"text":"spoof text"}}]}}"#,
                    reserved
                ),
            )
            .unwrap();
        }
        let db = AppDb::open_memory().unwrap();
        let metas = list_wordbanks(&db, &dir);
        let ids: HashSet<&str> = metas.iter().map(|m| m.id.as_str()).collect();
        assert_eq!(ids.len(), metas.len(), "no duplicate bank ids allowed");
        assert!(!ids.contains("__auto__"));
        let top1k = metas.iter().find(|m| m.id == "en-top-1k").unwrap();
        assert_ne!(top1k.name, "Spoof");

        // Non-Hanzi line with CJK punctuation maps cleanly, while ASCII control chars are rejected
        let content = "100，200！\nbad\u{0007}control\nhello world";
        let meta = import_custom_wordbank(&dir, "ascii-check", content, "en").unwrap();
        let loaded = get_wordbank_items(&db, &dir, &meta.id).unwrap();
        let targets: Vec<&str> = loaded.items.iter().map(|it| it.target_text.as_str()).collect();
        assert!(targets.contains(&"100,200!"), "targets={:?}", targets);
        assert!(targets.contains(&"hello world"), "targets={:?}", targets);
        assert!(!targets.iter().any(|t| t.contains('\u{0007}')));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn partial_aborted_occurrence_does_not_increment_srs_clean_streak() {
        let dir = temp_dir("srs-partial");
        let db = AppDb::open_memory().unwrap();
        let mut ts = 1_000i64;
        let mut events = vec![json!({
            "id": "p-err-0", "ts": ts, "sessionId": "s-p", "type": "keystroke",
            "bankId": "en-words", "lineId": "l-miss", "idx": 0,
            "expected": "f", "actual": "x", "correct": false, "wasCorrected": false,
            "finger": "左4", "shiftFinger": null, "possibleShiftMiss": false,
            "latencyMs": 120, "tokenText": "function", "sameFinger": false
        })];
        ts += 100;
        // 3 aborted attempts typing only "fun" (3/8 chars) must NOT graduate "function"
        for att in 0..3 {
            for (idx, ch) in "fun".chars().enumerate() {
                events.push(json!({
                    "id": format!("p-ab-{}-{}", att, idx), "ts": ts, "sessionId": "s-p",
                    "type": "keystroke", "bankId": "en-words", "lineId": format!("l-ab-{}", att),
                    "idx": idx as i64, "expected": ch.to_string(), "actual": ch.to_string(),
                    "correct": true, "wasCorrected": false, "finger": "左4",
                    "shiftFinger": null, "possibleShiftMiss": false,
                    "latencyMs": 120, "tokenText": "function", "sameFinger": false
                }));
                ts += 100;
            }
        }
        ingest_local_events_batch(&db, &dir, &events).unwrap();
        let (banks_map, _) = load_static_banks_map(&dir);
        let source_banks = ordered_static_banks(&banks_map);
        let prof = analyze_weaknesses_from_db(&db, &source_banks);
        assert!(prof.missed_words.contains_key("function"));
        assert!(!prof.summary_text.contains("已毕业"));
        let _ = fs::remove_dir_all(&dir);
    }
}
