use crate::wordbanks::{PromptToken, WordbankData, WordbankItem, WordbankMeta};
use flate2::read::GzDecoder;
use serde::de::DeserializeOwned;
use std::collections::{HashMap, HashSet};
use std::io::Read;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::OnceLock;
use std::time::{SystemTime, UNIX_EPOCH};

// Must match monitor-app/scripts/build_pools.py
pub const EN_CET4: u32 = 1 << 0;
pub const EN_CET6: u32 = 1 << 1;
pub const EN_KY: u32 = 1 << 2;
pub const EN_IELTS: u32 = 1 << 3;
pub const EN_TOEFL: u32 = 1 << 4;
pub const EN_GRE: u32 = 1 << 5;
pub const EN_DEV: u32 = 1 << 7;
pub const EN_DOUBLE: u32 = 1 << 8;
pub const EN_PINKY: u32 = 1 << 9;
pub const EN_MISSPELLED: u32 = 1 << 13;
pub const EN_BUSINESS: u32 = 1 << 14;

pub const ZH_SINGLE: u32 = 1 << 0;
pub const ZH_SIBILANT: u32 = 1 << 1;
pub const ZH_L_N: u32 = 1 << 2;
pub const ZH_AN_ANG: u32 = 1 << 3;
pub const ZH_EN_ENG: u32 = 1 << 4;
pub const ZH_IN_ING: u32 = 1 << 5;
pub const ZH_F_H: u32 = 1 << 6;
pub const ZH_U_V: u32 = 1 << 7;
pub const ZH_PINKY: u32 = 1 << 8;
pub const ZH_POLYPHONE: u32 = 1 << 12;

const EN_POOL_GZ: &[u8] = include_bytes!("../wordbanks-gz/en_pool.json.gz");
const EN_NGRAMS_GZ: &[u8] = include_bytes!("../wordbanks-gz/en_ngrams.json.gz");
const EN_DEV_GZ: &[u8] = include_bytes!("../wordbanks-gz/en_dev.json.gz");
const ZH_POOL_GZ: &[u8] = include_bytes!("../wordbanks-gz/zh_pool.json.gz");
const ZH_IDIOMS_GZ: &[u8] = include_bytes!("../wordbanks-gz/zh_idioms.json.gz");
const EN_QUOTES_GZ: &[u8] = include_bytes!("../wordbanks-gz/en_quotes.json.gz");
const ZH_POETRY_GZ: &[u8] = include_bytes!("../wordbanks-gz/zh_poetry.json.gz");

// Tuple schemas written by build_pools.py
pub type EnPoolEntry = (String, String, u32, u32);
pub type EnNgramEntry = (String, String, String, u32, u32);
pub type EnDevEntry = (String, String, String, u32, u32);
pub type ZhPoolEntry = (String, String, String, u32, u32);
pub type EnQuoteEntry = (String, String, u8);
pub type ZhPoetryEntry = (String, String, String, String);

fn decompress_json<T: DeserializeOwned>(gz: &[u8]) -> Vec<T> {
    let mut decoder = GzDecoder::new(gz);
    let mut json_buf = String::new();
    if decoder.read_to_string(&mut json_buf).is_err() {
        return Vec::new();
    }
    serde_json::from_str::<Vec<T>>(&json_buf).unwrap_or_default()
}

pub fn en_pool() -> &'static [EnPoolEntry] {
    static CACHE: OnceLock<Vec<EnPoolEntry>> = OnceLock::new();
    CACHE.get_or_init(|| decompress_json(EN_POOL_GZ))
}

pub fn en_ngrams() -> &'static [EnNgramEntry] {
    static CACHE: OnceLock<Vec<EnNgramEntry>> = OnceLock::new();
    CACHE.get_or_init(|| decompress_json(EN_NGRAMS_GZ))
}

fn format_ngram_gloss(sample_word: &str, zh_gloss: &str) -> String {
    match (!sample_word.is_empty(), !zh_gloss.is_empty()) {
        (true, true) => format!("{} · {}", sample_word, zh_gloss),
        (true, false) => sample_word.to_string(),
        (false, true) => zh_gloss.to_string(),
        (false, false) => String::new(),
    }
}

fn en_ngram_glosses() -> &'static [String] {
    static CACHE: OnceLock<Vec<String>> = OnceLock::new();
    CACHE.get_or_init(|| {
        en_ngrams()
            .iter()
            .map(|e| format_ngram_gloss(&e.1, &e.2))
            .collect()
    })
}

pub fn en_dev() -> &'static [EnDevEntry] {
    static CACHE: OnceLock<Vec<EnDevEntry>> = OnceLock::new();
    CACHE.get_or_init(|| decompress_json(EN_DEV_GZ))
}

pub fn zh_pool() -> &'static [ZhPoolEntry] {
    static CACHE: OnceLock<Vec<ZhPoolEntry>> = OnceLock::new();
    CACHE.get_or_init(|| decompress_json(ZH_POOL_GZ))
}

pub fn zh_idioms() -> &'static [ZhPoolEntry] {
    static CACHE: OnceLock<Vec<ZhPoolEntry>> = OnceLock::new();
    CACHE.get_or_init(|| decompress_json(ZH_IDIOMS_GZ))
}

pub fn en_quotes() -> &'static [EnQuoteEntry] {
    static CACHE: OnceLock<Vec<EnQuoteEntry>> = OnceLock::new();
    CACHE.get_or_init(|| decompress_json(EN_QUOTES_GZ))
}

pub fn zh_poetry() -> &'static [ZhPoetryEntry] {
    static CACHE: OnceLock<Vec<ZhPoetryEntry>> = OnceLock::new();
    CACHE.get_or_init(|| decompress_json(ZH_POETRY_GZ))
}

/// Decompress all 7 embedded `.json.gz` wordbank pools on a background thread
/// so the first open of WordbanksView or PracticeView never stalls on gzip parsing.
pub fn warm_all_pools() {
    let _ = en_pool();
    let _ = en_ngrams();
    let _ = en_dev();
    let _ = zh_pool();
    let _ = zh_idioms();
    let _ = en_quotes();
    let _ = zh_poetry();
}

static SEED_COUNTER: AtomicU64 = AtomicU64::new(1);

pub struct SimpleRng(u64);

impl SimpleRng {
    pub fn from_entropy() -> Self {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos() as u64)
            .unwrap_or(0x9E37_79B9_7F4A_7C15);
        let c = SEED_COUNTER.fetch_add(1, Ordering::Relaxed);
        let seed = nanos ^ c.wrapping_mul(0xBF58_476D_1CE4_E5B9) ^ 0x94D0_49BB_1331_11EB;
        Self(seed.max(1))
    }

    pub fn next_u64(&mut self) -> u64 {
        let mut x = self.0;
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        self.0 = x;
        x
    }

    pub fn next_usize(&mut self, upper: usize) -> usize {
        if upper <= 1 {
            return 0;
        }
        (self.next_u64() as usize) % upper
    }

    pub fn shuffle<T>(&mut self, slice: &mut [T]) {
        for i in (1..slice.len()).rev() {
            let j = self.next_usize(i + 1);
            slice.swap(i, j);
        }
    }

    /// Samples `k` distinct indices from `0..n` without replacement using
    /// partial/sparse Fisher-Yates (O(k) time and memory when `k < n / 2`).
    pub fn sample_indices(&mut self, n: usize, k: usize) -> Vec<usize> {
        let take = k.min(n);
        if take == 0 {
            return Vec::new();
        }
        if take >= n / 2 {
            let mut indices: Vec<usize> = (0..n).collect();
            for i in 0..take {
                let j = i + self.next_usize(n - i);
                indices.swap(i, j);
            }
            indices.truncate(take);
            return indices;
        }
        let mut swapped: HashMap<usize, usize> = HashMap::with_capacity(take);
        let mut out = Vec::with_capacity(take);
        for i in 0..take {
            let j = i + self.next_usize(n - i);
            let val_j = swapped.get(&j).copied().unwrap_or(j);
            let val_i = swapped.get(&i).copied().unwrap_or(i);
            if j != i {
                swapped.insert(j, val_i);
            }
            out.push(val_j);
        }
        out
    }
}

pub struct PoolBankSpec {
    pub id: &'static str,
    pub name: &'static str,
    pub mode: &'static str,
    pub layer: &'static str,
    pub description: &'static str,
    pub has_gloss: bool,
}

pub const POOL_BANK_SPECS: &[PoolBankSpec] = &[
    // Layer 1: Muscle memory & weak fingers
    PoolBankSpec {
        id: "en-ngrams",
        name: "英文高频组合",
        mode: "en",
        layer: "muscle",
        description: "基于真实语料提取 Top 2,500 Bigram/Trigram/4-gram 肌肉记忆组合",
        has_gloss: true,
    },
    PoolBankSpec {
        id: "zh-pinyin-contrast",
        name: "中文易混声韵母",
        mode: "zh",
        layer: "muscle",
        description: "平翘舌 / 边鼻音 / 前后鼻音 / f-h / ü / 多音字专项分组强化",
        has_gloss: false,
    },
    // Layer 2: Large-scale frequency pools & exam/domain packs
    PoolBankSpec {
        id: "en-top-200",
        name: "英文 Top 200",
        mode: "en",
        layer: "vocab",
        description: "对标 Monkeytype English 200，极速建立心流与节奏（含中文释义）",
        has_gloss: true,
    },
    PoolBankSpec {
        id: "en-top-1k",
        name: "英文 Top 1000",
        mode: "en",
        layer: "vocab",
        description: "高频 1,000 词覆盖日常 85%+ 表达（含中文释义）",
        has_gloss: true,
    },
    PoolBankSpec {
        id: "en-top-5k",
        name: "英文 Top 5000",
        mode: "en",
        layer: "vocab",
        description: "进阶 5,000 词，拉宽输入视野与长词流畅度（含中文释义）",
        has_gloss: true,
    },
    PoolBankSpec {
        id: "en-top-10k",
        name: "英文 Top 10k",
        mode: "en",
        layer: "vocab",
        description: "10,000 词进阶池，练就持久盲打耐力（含中文释义）",
        has_gloss: true,
    },
    PoolBankSpec {
        id: "en-top-25k",
        name: "英文 Top 25k",
        mode: "en",
        layer: "vocab",
        description: "25,000 词高阶池，几乎告别词库重复（含中文释义）",
        has_gloss: true,
    },
    PoolBankSpec {
        id: "en-top-50k",
        name: "英文全量 50k",
        mode: "en",
        layer: "vocab",
        description: "49,627 词海池（含 94.6% 中文释义），每次随机抽词绝不厌倦",
        has_gloss: true,
    },
    PoolBankSpec {
        id: "en-cet4",
        name: "四级 CET-4",
        mode: "en",
        layer: "vocab",
        description: "大学英语四级 3,835 核心词，边盲打边背词（含中文释义）",
        has_gloss: true,
    },
    PoolBankSpec {
        id: "en-cet6",
        name: "六级 CET-6",
        mode: "en",
        layer: "vocab",
        description: "大学英语六级 5,393 核心词（含中文释义）",
        has_gloss: true,
    },
    PoolBankSpec {
        id: "en-ky",
        name: "考研英语",
        mode: "en",
        layer: "vocab",
        description: "考研 4,797 核心词汇，边打字边巩固（含中文释义）",
        has_gloss: true,
    },
    PoolBankSpec {
        id: "en-ielts",
        name: "雅思 IELTS",
        mode: "en",
        layer: "vocab",
        description: "雅思 5,012 核心词汇（含中文释义）",
        has_gloss: true,
    },
    PoolBankSpec {
        id: "en-toefl",
        name: "托福 TOEFL",
        mode: "en",
        layer: "vocab",
        description: "托福 6,951 核心词汇（含中文释义）",
        has_gloss: true,
    },
    PoolBankSpec {
        id: "en-gre",
        name: "GRE 词汇",
        mode: "en",
        layer: "vocab",
        description: "GRE 7,478 高阶词汇，极佳拼写与速度挑战（含中文释义）",
        has_gloss: true,
    },
    PoolBankSpec {
        id: "en-business",
        name: "商务职场英语",
        mode: "en",
        layer: "vocab",
        description: "会议、财务、管理与协作高频词（含中文释义）",
        has_gloss: true,
    },
    PoolBankSpec {
        id: "en-double",
        name: "双字母高频词",
        mode: "en",
        layer: "vocab",
        description: "精选含双字母连击（tt/ee/ss/ll/mm）的 10,000+ 词，专治连续敲键卡顿",
        has_gloss: true,
    },
    PoolBankSpec {
        id: "en-misspelled",
        name: "易拼错难词",
        mode: "en",
        layer: "vocab",
        description: "含 ie/ei/tion/sion/ance/ence/ough 等高错特征的 4,600+ 词",
        has_gloss: true,
    },
    PoolBankSpec {
        id: "en-dev-vocab",
        name: "编程与命名风格",
        mode: "en",
        layer: "vocab",
        description: "3,373 个多语言 API 与 camelCase / snake_case / kebab-case / CONST 标识符",
        has_gloss: true,
    },
    PoolBankSpec {
        id: "zh-chars-3500",
        name: "常用规范单字",
        mode: "zh",
        layer: "vocab",
        description: "高频汉字单字盲打，带声调拼音引导",
        has_gloss: false,
    },
    PoolBankSpec {
        id: "zh-words-5k",
        name: "中文常用 5k",
        mode: "zh",
        layer: "vocab",
        description: "现代汉语高频 5,000 词，覆盖日常 95%+ 表达",
        has_gloss: false,
    },
    PoolBankSpec {
        id: "zh-words-25k",
        name: "中文进阶 25k",
        mode: "zh",
        layer: "vocab",
        description: "25,000 词宽视野词库，兼顾流畅与多样性",
        has_gloss: false,
    },
    PoolBankSpec {
        id: "zh-words-50k",
        name: "中文全量词海",
        mode: "zh",
        layer: "vocab",
        description: "42,893 条高频中文词汇随机抽词，彻底告别重复",
        has_gloss: false,
    },
    PoolBankSpec {
        id: "zh-idioms",
        name: "万条四字成语",
        mode: "zh",
        layer: "vocab",
        description: "精选 15,000 条四字成语（MIT 新华词典），声调完整、节奏极稳",
        has_gloss: false,
    },
    // Layer 3: Real sentences & passages
    PoolBankSpec {
        id: "en-quotes",
        name: "英文名言 Quotes",
        mode: "en",
        layer: "corpus",
        description: "1,729 条精炼英文名言与经典句式（自然大小写与标点）",
        has_gloss: false,
    },
    PoolBankSpec {
        id: "zh-poetry",
        name: "唐诗宋词名句",
        mode: "zh",
        layer: "corpus",
        description: "3,116 句简体唐诗三百首与宋词三百首名句，带声调拼音",
        has_gloss: false,
    },
];

pub fn pool_spec(id: &str) -> Option<&'static PoolBankSpec> {
    POOL_BANK_SPECS.iter().find(|s| s.id == id)
}

fn compute_pool_size(id: &str) -> usize {
    match id {
        "en-ngrams" => en_ngrams().len(),
        "zh-pinyin-contrast" => zh_pool()
            .iter()
            .filter(|e| {
                e.4 & (ZH_SIBILANT | ZH_L_N | ZH_AN_ANG | ZH_EN_ENG | ZH_IN_ING | ZH_F_H | ZH_U_V | ZH_POLYPHONE) != 0
                    && e.3 <= 12_000
            })
            .count(),
        "en-top-200" => en_pool().len().min(200),
        "en-top-1k" => en_pool().len().min(1000),
        "en-top-5k" => en_pool().len().min(5000),
        "en-top-10k" => en_pool().len().min(10_000),
        "en-top-25k" => en_pool().len().min(25_000),
        "en-top-50k" => en_pool().len(),
        "en-cet4" => en_pool().iter().filter(|e| e.3 & EN_CET4 != 0).count(),
        "en-cet6" => en_pool().iter().filter(|e| e.3 & EN_CET6 != 0).count(),
        "en-ky" => en_pool().iter().filter(|e| e.3 & EN_KY != 0).count(),
        "en-ielts" => en_pool().iter().filter(|e| e.3 & EN_IELTS != 0).count(),
        "en-toefl" => en_pool().iter().filter(|e| e.3 & EN_TOEFL != 0).count(),
        "en-gre" => en_pool().iter().filter(|e| e.3 & EN_GRE != 0).count(),
        "en-business" => en_pool().iter().filter(|e| e.3 & EN_BUSINESS != 0).count(),
        "en-double" => en_pool().iter().filter(|e| e.3 & EN_DOUBLE != 0).count(),
        "en-misspelled" => en_pool().iter().filter(|e| e.3 & EN_MISSPELLED != 0).count(),
        "en-dev-vocab" => en_dev().len(),
        "zh-chars-3500" => zh_pool().iter().filter(|e| e.4 & ZH_SINGLE != 0).count(),
        "zh-words-5k" => zh_pool().len().min(5000),
        "zh-words-25k" => zh_pool().len().min(25_000),
        "zh-words-50k" => zh_pool().len(),
        "zh-idioms" => zh_idioms().len(),
        "en-quotes" => en_quotes().iter().filter(|q| q.0.len() <= 88).count(),
        "zh-poetry" => zh_poetry().len(),
        _ => 0,
    }
}

pub fn pool_size(id: &str) -> usize {
    static SIZE_CACHE: OnceLock<HashMap<&'static str, usize>> = OnceLock::new();
    SIZE_CACHE
        .get_or_init(|| {
            POOL_BANK_SPECS
                .iter()
                .map(|s| (s.id, compute_pool_size(s.id)))
                .collect()
        })
        .get(id)
        .copied()
        .unwrap_or(0)
}

pub fn list_pool_metas() -> Vec<WordbankMeta> {
    POOL_BANK_SPECS
        .iter()
        .map(|s| WordbankMeta {
            id: s.id.to_string(),
            name: s.name.to_string(),
            mode: s.mode.to_string(),
            item_count: pool_size(s.id),
            description: s.description.to_string(),
            layer: Some(s.layer.to_string()),
            has_gloss: Some(s.has_gloss),
        })
        .collect()
}

fn make_item(tokens: Vec<PromptToken>) -> Option<WordbankItem> {
    if tokens.is_empty() {
        return None;
    }
    let prompt_text: String = tokens.iter().map(|t| t.display.as_str()).collect();
    let target_text: String = tokens.iter().map(|t| t.keys.as_str()).collect();
    let hanzi_count = prompt_text
        .chars()
        .filter(|c| ('\u{4e00}'..='\u{9fff}').contains(c))
        .count();
    if target_text.trim().is_empty() {
        return None;
    }
    Some(WordbankItem {
        tokens,
        prompt_text,
        target_text,
        hanzi_count,
    })
}

fn pack_en_indexed<'a, F>(
    total: usize,
    get_entry: F,
    rng: &mut SimpleRng,
    target_lines: usize,
    max_line_chars: usize,
) -> Vec<WordbankItem>
where
    F: Fn(usize) -> (&'a str, &'a str),
{
    if total == 0 || target_lines == 0 {
        return Vec::new();
    }
    let initial_need = target_lines.saturating_mul(6).min(total);
    let mut indices = rng.sample_indices(total, initial_need);
    let mut out = Vec::with_capacity(target_lines);
    let mut cursor = 0usize;
    while out.len() < target_lines {
        let mut tokens = Vec::new();
        let mut cur_len = 0usize;
        let mut words_in_line = 0usize;
        while words_in_line < 6 {
            if cursor >= indices.len() {
                let remaining = (target_lines - out.len()).saturating_mul(6).max(6).min(total);
                indices = rng.sample_indices(total, remaining);
                cursor = 0;
            }
            let (word, gloss) = get_entry(indices[cursor]);
            cursor += 1;
            let add_len = word.len() + usize::from(!tokens.is_empty());
            if !tokens.is_empty() && cur_len + add_len > max_line_chars {
                break;
            }
            if !tokens.is_empty() {
                tokens.push(PromptToken {
                    display: " ".to_string(),
                    keys: " ".to_string(),
                    kind: "space".to_string(),
                    pinyin: None,
                    gloss: None,
                });
                cur_len += 1;
            }
            tokens.push(PromptToken {
                display: word.to_string(),
                keys: word.to_string(),
                kind: "en".to_string(),
                pinyin: None,
                gloss: if gloss.is_empty() {
                    None
                } else {
                    Some(gloss.to_string())
                },
            });
            cur_len += word.len();
            words_in_line += 1;
        }
        if let Some(item) = make_item(tokens) {
            out.push(item);
        }
    }
    out
}

fn pack_en_tokens_into_lines<'a>(
    entries: &[(&'a str, &'a str)],
    rng: &mut SimpleRng,
    target_lines: usize,
    max_line_chars: usize,
) -> Vec<WordbankItem> {
    pack_en_indexed(entries.len(), |i| entries[i], rng, target_lines, max_line_chars)
}

fn pack_zh_indexed<'a, F>(
    total: usize,
    get_entry: F,
    rng: &mut SimpleRng,
    target_lines: usize,
    words_per_line: usize,
) -> Vec<WordbankItem>
where
    F: Fn(usize) -> &'a ZhPoolEntry,
{
    if total == 0 || target_lines == 0 || words_per_line == 0 {
        return Vec::new();
    }
    let initial_need = target_lines.saturating_mul(words_per_line).min(total);
    let mut indices = rng.sample_indices(total, initial_need);
    let mut out = Vec::with_capacity(target_lines);
    let mut cursor = 0usize;
    while out.len() < target_lines {
        let mut tokens = Vec::new();
        let mut cur_len = 0usize;
        for j in 0..words_per_line {
            if cursor >= indices.len() {
                let remaining = (target_lines - out.len())
                    .saturating_mul(words_per_line)
                    .max(words_per_line)
                    .min(total);
                indices = rng.sample_indices(total, remaining);
                cursor = 0;
            }
            let e = get_entry(indices[cursor]);
            cursor += 1;
            if j > 0 && cur_len + e.2.len() + 1 > 68 {
                break;
            }
            if j > 0 {
                tokens.push(PromptToken {
                    display: " ".to_string(),
                    keys: " ".to_string(),
                    kind: "space".to_string(),
                    pinyin: None,
                    gloss: None,
                });
                cur_len += 1;
            }
            tokens.push(PromptToken {
                display: e.0.clone(),
                keys: e.2.clone(),
                kind: "zh".to_string(),
                pinyin: Some(e.1.clone()),
                gloss: None,
            });
            cur_len += e.2.len();
        }
        if let Some(item) = make_item(tokens) {
            out.push(item);
        }
    }
    out
}

fn pack_zh_tokens_into_lines(
    entries: &[&ZhPoolEntry],
    rng: &mut SimpleRng,
    target_lines: usize,
    words_per_line: usize,
) -> Vec<WordbankItem> {
    pack_zh_indexed(entries.len(), |i| entries[i], rng, target_lines, words_per_line)
}

fn parse_poetry_item(e: &ZhPoetryEntry) -> Option<WordbankItem> {
    let chars: Vec<char> = e.0.chars().collect();
    let py_parts: Vec<&str> = e.1.split_whitespace().collect();
    if chars.len() != py_parts.len() {
        return None;
    }
    let mut tokens = Vec::with_capacity(chars.len());
    for (ch, py) in chars.into_iter().zip(py_parts) {
        let punct = match ch {
            '，' => Some(','),
            '。' => Some('.'),
            '！' => Some('!'),
            '？' => Some('?'),
            '；' => Some(';'),
            '：' => Some(':'),
            '、' => Some('\\'),
            _ => None,
        };
        if let Some(ascii) = punct {
            tokens.push(PromptToken {
                display: ch.to_string(),
                keys: ascii.to_string(),
                kind: "punct".to_string(),
                pinyin: None,
                gloss: None,
            });
        } else {
            let keys: String = strip_tone_ascii(py);
            if keys.is_empty() {
                return None;
            }
            tokens.push(PromptToken {
                display: ch.to_string(),
                keys,
                kind: "zh".to_string(),
                pinyin: Some(py.to_string()),
                gloss: None,
            });
        }
    }
    make_item(tokens)
}

fn strip_tone_ascii(py: &str) -> String {
    let mut out = String::with_capacity(py.len());
    for ch in py.chars() {
        let mapped = match ch {
            'ā' | 'á' | 'ǎ' | 'à' | 'a' | 'A' => 'a',
            'ē' | 'é' | 'ě' | 'è' | 'e' | 'E' => 'e',
            'ī' | 'í' | 'ǐ' | 'ì' | 'i' | 'I' => 'i',
            'ō' | 'ó' | 'ǒ' | 'ò' | 'o' | 'O' => 'o',
            'ū' | 'ú' | 'ǔ' | 'ù' | 'u' | 'U' => 'u',
            'ǖ' | 'ǘ' | 'ǚ' | 'ǜ' | 'ü' | 'v' | 'V' => 'v',
            'n' | 'ń' | 'ň' | 'ǹ' | 'N' => 'n',
            c if c.is_ascii_alphabetic() => c.to_ascii_lowercase(),
            _ => continue,
        };
        out.push(mapped);
    }
    out
}

pub fn make_plain_en_item(text: &str) -> Option<WordbankItem> {
    let mut tokens = Vec::new();
    let mut buf = String::new();
    for ch in text.chars() {
        if ch == ' ' {
            if !buf.is_empty() {
                tokens.push(PromptToken {
                    display: buf.clone(),
                    keys: buf.clone(),
                    kind: "en".to_string(),
                    pinyin: None,
                    gloss: None,
                });
                buf.clear();
            }
            tokens.push(PromptToken {
                display: " ".to_string(),
                keys: " ".to_string(),
                kind: "space".to_string(),
                pinyin: None,
                gloss: None,
            });
        } else {
            buf.push(ch);
        }
    }
    if !buf.is_empty() {
        tokens.push(PromptToken {
            display: buf.clone(),
            keys: buf,
            kind: "en".to_string(),
            pinyin: None,
            gloss: None,
        });
    }
    make_item(tokens)
}

pub fn build_pool_bank(bank_id: &str, session_lines: usize) -> Option<WordbankData> {
    build_pool_bank_exact(bank_id, session_lines.clamp(15, 60))
}

fn build_pool_bank_exact(bank_id: &str, session_lines: usize) -> Option<WordbankData> {
    let spec = pool_spec(bank_id)?;
    let mut rng = SimpleRng::from_entropy();
    let lines = session_lines.max(1);

    let items: Vec<WordbankItem> = match bank_id {
        "en-ngrams" => {
            let ngrams = en_ngrams();
            let glosses = en_ngram_glosses();
            pack_en_indexed(
                ngrams.len(),
                |i| (ngrams[i].0.as_str(), glosses[i].as_str()),
                &mut rng,
                lines,
                52,
            )
        }
        "en-dev-vocab" => {
            let dev = en_dev();
            pack_en_indexed(
                dev.len(),
                |i| (dev[i].0.as_str(), dev[i].1.as_str()),
                &mut rng,
                lines,
                56,
            )
        }
        "en-top-200" | "en-top-1k" | "en-top-5k" | "en-top-10k" | "en-top-25k" | "en-top-50k" => {
            let limit = match bank_id {
                "en-top-200" => 200,
                "en-top-1k" => 1_000,
                "en-top-5k" => 5_000,
                "en-top-10k" => 10_000,
                "en-top-25k" => 25_000,
                _ => en_pool().len(),
            };
            let pool = en_pool();
            let take = limit.min(pool.len());
            pack_en_indexed(
                take,
                |i| (pool[i].0.as_str(), pool[i].1.as_str()),
                &mut rng,
                lines,
                56,
            )
        }
        "en-cet4" | "en-cet6" | "en-ky" | "en-ielts" | "en-toefl" | "en-gre" | "en-business"
        | "en-double" | "en-misspelled" => {
            let bit = match bank_id {
                "en-cet4" => EN_CET4,
                "en-cet6" => EN_CET6,
                "en-ky" => EN_KY,
                "en-ielts" => EN_IELTS,
                "en-toefl" => EN_TOEFL,
                "en-gre" => EN_GRE,
                "en-business" => EN_BUSINESS,
                "en-double" => EN_DOUBLE,
                _ => EN_MISSPELLED,
            };
            let pairs: Vec<(&str, &str)> = en_pool()
                .iter()
                .filter(|e| e.3 & bit != 0)
                .map(|e| (e.0.as_str(), e.1.as_str()))
                .collect();
            pack_en_tokens_into_lines(&pairs, &mut rng, lines, 56)
        }
        "zh-pinyin-contrast" => {
            let mask =
                ZH_SIBILANT | ZH_L_N | ZH_AN_ANG | ZH_EN_ENG | ZH_IN_ING | ZH_F_H | ZH_U_V | ZH_POLYPHONE;
            let entries: Vec<&ZhPoolEntry> = zh_pool()
                .iter()
                .filter(|e| e.4 & mask != 0 && e.3 <= 12_000)
                .collect();
            pack_zh_tokens_into_lines(&entries, &mut rng, lines, 6)
        }
        "zh-chars-3500" => {
            let entries: Vec<&ZhPoolEntry> = zh_pool()
                .iter()
                .filter(|e| e.4 & ZH_SINGLE != 0)
                .collect();
            pack_zh_tokens_into_lines(&entries, &mut rng, lines, 10)
        }
        "zh-words-5k" | "zh-words-25k" | "zh-words-50k" => {
            let limit = match bank_id {
                "zh-words-5k" => 5_000,
                "zh-words-25k" => 25_000,
                _ => zh_pool().len(),
            };
            let pool = zh_pool();
            let take = limit.min(pool.len());
            pack_zh_indexed(take, |i| &pool[i], &mut rng, lines, 6)
        }
        "zh-idioms" => {
            let idioms = zh_idioms();
            pack_zh_indexed(idioms.len(), |i| &idioms[i], &mut rng, lines, 3)
        }
        "en-quotes" => {
            let quotes: Vec<&EnQuoteEntry> = en_quotes()
                .iter()
                .filter(|q| q.0.len() <= 88)
                .collect();
            rng.sample_indices(quotes.len(), lines)
                .into_iter()
                .filter_map(|i| make_plain_en_item(&quotes[i].0))
                .collect()
        }
        "zh-poetry" => {
            let poems = zh_poetry();
            rng.sample_indices(poems.len(), lines)
                .into_iter()
                .filter_map(|i| parse_poetry_item(&poems[i]))
                .collect()
        }
        _ => return None,
    };

    Some(WordbankData {
        id: spec.id.to_string(),
        name: spec.name.to_string(),
        mode: spec.mode.to_string(),
        items,
        description: Some(spec.description.to_string()),
    })
}

/// Builds a targeted contrast drill containing words that exercise BOTH `expected`
/// and `actual` confused keys (with Chinese glosses from ECDICT).
pub fn build_confusion_drill(expected: &str, actual: &str, lines: usize) -> WordbankData {
    let mut rng = SimpleRng::from_entropy();
    let is_printable_ascii = |c: char| c.is_ascii() && (0x20..=0x7E).contains(&(c as u8));
    let mut e_raw = expected
        .chars()
        .next()
        .filter(|&c| is_printable_ascii(c))
        .unwrap_or('o');
    let mut a_raw = actual
        .chars()
        .next()
        .filter(|&c| is_printable_ascii(c))
        .unwrap_or('p');
    if e_raw == ' ' && a_raw == ' ' {
        e_raw = 'o';
        a_raw = 'p';
    }
    let e_ch = e_raw.to_ascii_lowercase();
    let a_ch = a_raw.to_ascii_lowercase();
    let both: Vec<(&str, &str)> = en_pool()
        .iter()
        .filter(|w| {
            let s = w.0.as_str();
            w.2 <= 20_000 && s.contains(e_ch) && s.contains(a_ch)
        })
        .map(|w| (w.0.as_str(), w.1.as_str()))
        .collect();
    let either: Vec<(&str, &str)> = if both.len() >= 18 {
        both
    } else {
        let mut seen: HashSet<&str> = both.iter().map(|(w, _)| *w).collect();
        let mut combined = both;
        for w in en_pool().iter().filter(|w| {
            let s = w.0.as_str();
            w.2 <= 10_000 && (s.contains(e_ch) || s.contains(a_ch))
        }) {
            let s = w.0.as_str();
            if seen.insert(s) {
                combined.push((s, w.1.as_str()));
                if combined.len() >= 160 {
                    break;
                }
            }
        }
        combined
    };

    let target_lines = lines.max(3);
    let mut items = Vec::with_capacity(target_lines);
    let e_str = e_raw.to_string();
    let a_str = a_raw.to_string();
    let patterns = [
        format!("{e_str}{a_str} {a_str}{e_str} {e_str}{e_str} {a_str}{a_str} {e_str}{a_str}{e_str} {a_str}{e_str}{a_str}"),
        format!("{e_str}{a_str}{a_str} {a_str}{e_str}{e_str} {e_str} {a_str} {e_str}{a_str} {a_str}{e_str}"),
        format!("{e_str}{e_str}{a_str} {a_str}{a_str}{e_str} {e_str}{a_str}{e_str}{a_str} {a_str}{e_str}{a_str}{e_str}"),
        format!("{a_str}{e_str} {e_str}{a_str} {a_str}{a_str} {e_str}{e_str} {a_str}{e_str}{a_str} {e_str}{a_str}{e_str}"),
        format!("{e_str} {a_str} {e_str}{a_str} {e_str}{e_str} {a_str}{e_str} {a_str}{a_str} {e_str}{a_str}{e_str}"),
        format!("{e_str}{a_str}{e_str}{a_str} {a_str}{e_str}{e_str} {a_str}{e_str}{a_str} {e_str}{e_str}{a_str}{a_str}"),
    ];
    for p in patterns.iter().take(2) {
        if let Some(it) = make_plain_en_item(p) {
            items.push(it);
        }
    }
    if !either.is_empty() {
        let rest = target_lines.saturating_sub(items.len()).max(4);
        items.extend(pack_en_tokens_into_lines(&either, &mut rng, rest, 52));
    }
    let mut p_idx = 2usize;
    while items.len() < target_lines {
        let p = &patterns[p_idx % patterns.len()];
        p_idx += 1;
        if let Some(it) = make_plain_en_item(p) {
            items.push(it);
        } else {
            break;
        }
    }

    WordbankData {
        id: format!("confusion-{}-{}", e_ch, a_ch),
        name: format!("混淆专练 {} / {}", e_raw, a_raw),
        mode: "en".to_string(),
        items,
        description: Some(format!("针对「{} → {}」误触的对比强化词组（含中文释义）", e_raw, a_raw)),
    }
}

/// Cross-layer randomized benchmark combining muscle, frequency pools, quotes,
/// poetry, Chinese/English mixed sentences, numbers, symbols, and code.
pub fn build_full_benchmark(
    static_banks: &std::collections::HashMap<String, std::sync::Arc<WordbankData>>,
    line_count: usize,
) -> WordbankData {
    let mut rng = SimpleRng::from_entropy();
    let target = line_count.clamp(10, 30);
    let mut items = Vec::with_capacity(target);

    // Stratified pulls from pools + curated static banks
    let mut pool_picks: Vec<WordbankItem> = Vec::new();
    for (bid, take) in [
        ("en-top-1k", 3),
        ("en-top-5k", 2),
        ("en-dev-vocab", 2),
        ("en-ngrams", 2),
        ("en-quotes", 3),
        ("zh-words-5k", 3),
        ("zh-idioms", 2),
        ("zh-poetry", 2),
    ] {
        if let Some(b) = build_pool_bank_exact(bid, take) {
            pool_picks.extend(b.items);
        }
    }
    for (bid, take) in [
        ("mixed-all", 3),
        ("en-tech", 2),
        ("zh-tech", 2),
        ("right-shift", 1),
        ("left-shift", 1),
        ("numbers-symbols", 2),
        ("punct-zh-en", 2),
    ] {
        if let Some(b) = static_banks.get(bid) {
            if !b.items.is_empty() {
                for idx in rng.sample_indices(b.items.len(), take) {
                    pool_picks.push(b.items[idx].clone());
                }
            }
        }
    }
    rng.shuffle(&mut pool_picks);
    items.extend(pool_picks.into_iter().take(target));

    WordbankData {
        id: "full-benchmark".to_string(),
        name: "全面测试".to_string(),
        mode: "mixed".to_string(),
        items,
        description: Some("跨全库随机抽样 · 综合诊断".to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    #[test]
    fn all_compressed_pools_decompress_and_build_valid_lines() {
        assert!(en_pool().len() >= 45_000, "en_pool too small");
        assert!(zh_pool().len() >= 40_000, "zh_pool too small");
        assert!(zh_idioms().len() >= 10_000, "zh_idioms too small");
        assert!(en_ngrams().len() >= 2_000, "en_ngrams too small");
        assert!(en_dev().len() >= 3_000, "en_dev too small");
        assert!(en_quotes().len() >= 2_000, "en_quotes too small");
        assert!(zh_poetry().len() >= 2_500, "zh_poetry too small");

        for spec in POOL_BANK_SPECS {
            let built = build_pool_bank(spec.id, 15).expect("pool bank must build");
            assert!(!built.items.is_empty(), "empty pool bank: {}", spec.id);
            assert!(built.items.iter().all(|it| !it.target_text.is_empty()));
            if spec.has_gloss && spec.id == "en-cet4" {
                let any_gloss = built
                    .items
                    .iter()
                    .flat_map(|it| it.tokens.iter())
                    .any(|t| t.gloss.as_deref().is_some_and(|g| !g.is_empty()));
                assert!(any_gloss, "expected Chinese glosses in en-cet4");
            }
        }

        let conf = build_confusion_drill("o", "p", 10);
        assert!(conf.items.len() >= 6);
        assert!(conf.items[0].target_text.contains('o') && conf.items[0].target_text.contains('p'));

        let empty_static = HashMap::new();
        let bench = build_full_benchmark(&empty_static, 15);
        assert!(bench.items.len() >= 10);
    }

    #[test]
    fn pool_sizes_match_filters_ngrams_show_sample_and_zh_uses_spaces() {
        let quotes_expected = en_quotes().iter().filter(|q| q.0.len() <= 88).count();
        assert_eq!(pool_size("en-quotes"), quotes_expected);
        assert!(quotes_expected < en_quotes().len());

        let mask =
            ZH_SIBILANT | ZH_L_N | ZH_AN_ANG | ZH_EN_ENG | ZH_IN_ING | ZH_F_H | ZH_U_V | ZH_POLYPHONE;
        let contrast_expected = zh_pool()
            .iter()
            .filter(|e| e.4 & mask != 0 && e.3 <= 12_000)
            .count();
        assert_eq!(pool_size("zh-pinyin-contrast"), contrast_expected);

        let ngrams_bank = build_pool_bank("en-ngrams", 15).unwrap();
        let has_sample_and_gloss = ngrams_bank
            .items
            .iter()
            .flat_map(|it| it.tokens.iter())
            .any(|t| t.gloss.as_deref().is_some_and(|g| g.contains(" · ")));
        assert!(has_sample_and_gloss, "en-ngrams gloss must include sample_word · zh_gloss");

        let zh_bank = build_pool_bank("zh-words-5k", 15).unwrap();
        assert!(
            zh_bank
                .items
                .iter()
                .any(|it| it.tokens.iter().any(|t| t.kind == "space" && t.keys == " ")),
            "zh-words-5k should separate words with ASCII spaces"
        );
        assert!(
            zh_bank
                .items
                .iter()
                .all(|it| it.tokens.iter().all(|t| t.display != "，")),
            "zh-words-5k should not insert forced Chinese commas between unrelated words"
        );

        let exact = build_pool_bank_exact("en-top-1k", 3).unwrap();
        assert_eq!(exact.items.len(), 3);
    }

    #[test]
    fn sample_indices_returns_distinct_in_range_indices() {
        let mut rng = SimpleRng(42);
        for (n, k) in [(100, 10), (10, 6), (10, 10), (10, 20), (1, 1), (0, 5)] {
            let picks = rng.sample_indices(n, k);
            assert_eq!(picks.len(), k.min(n));
            let mut seen = std::collections::HashSet::new();
            for idx in picks {
                assert!(idx < n);
                assert!(seen.insert(idx), "duplicate sampled index");
            }
        }
    }

    #[test]
    fn zh_pools_have_v_keys_u_v_mask_and_poetry_polyphones() {
        let pool_by_w: HashMap<&str, &ZhPoolEntry> =
            zh_pool().iter().map(|e| (e.0.as_str(), e)).collect();
        for (word, expected_keys) in [
            ("女人", "nvren"),
            ("律师", "lvshi"),
            ("绿色", "lvse"),
            ("策略", "celve"),
            ("旅游", "lvyou"),
        ] {
            let e = pool_by_w.get(word).expect("word missing from zh_pool");
            assert_eq!(e.2, expected_keys, "wrong keys for {}", word);
            assert_ne!(e.4 & ZH_U_V, 0, "ZH_U_V bit missing for {}", word);
        }

        let poetry = zh_poetry();
        for (phrase, exp_py, exp_keys) in [
            ("长安", "cháng ān", "changan"),
            ("未还", "wèi huán", "weihuan"),
            ("重阳", "chóng yáng", "chongyang"),
            ("单于", "chán yú", "chanyu"),
            ("音乐", "yīn yuè", "yinyue"),
            ("早还家", "zǎo huán jiā", "zaohuanjia"),
            ("长恨", "cháng hèn", "changhen"),
        ] {
            let hits: Vec<&ZhPoetryEntry> =
                poetry.iter().filter(|e| e.0.contains(phrase)).collect();
            assert!(!hits.is_empty(), "missing poetry phrase {}", phrase);
            for h in hits {
                assert!(h.1.contains(exp_py), "expected {} in {} ({})", exp_py, h.1, h.0);
                assert!(h.2.contains(exp_keys), "expected {} in {} ({})", exp_keys, h.2, h.0);
                assert!(h.2.is_ascii(), "non-ASCII keys in {}", h.0);
            }
        }
    }

    #[test]
    fn confusion_drill_validates_ascii_and_fills_symbol_digit_pairs() {
        let digits = build_confusion_drill("1", "2", 5);
        assert!(digits.items.len() >= 5);
        assert!(digits.items.iter().all(|it| !it.target_text.trim().is_empty()));
        assert!(digits.items.iter().all(|it| it.target_text.contains('1') && it.target_text.contains('2')));

        let syms = build_confusion_drill(";", "'", 1);
        assert!(syms.items.len() >= 3);
        assert!(syms.items.iter().all(|it| it.target_text.contains(';') && it.target_text.contains('\'')));

        let invalid = build_confusion_drill("\u{0007}", "汉", 4);
        assert_eq!(invalid.id, "confusion-o-p");
        assert!(invalid.items.len() >= 4);
        assert!(invalid.items.iter().all(|it| it.target_text.bytes().all(|b| (0x20..=0x7E).contains(&b))));

        let rare_pair = build_confusion_drill("q", "z", 6);
        assert!(rare_pair.items.len() >= 6);
        assert!(rare_pair.items.iter().all(|it| !it.target_text.is_empty()));
    }
}
