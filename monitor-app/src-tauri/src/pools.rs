use crate::wordbanks::{PromptToken, WordbankData, WordbankItem, WordbankMeta};
use flate2::read::GzDecoder;
use serde::de::DeserializeOwned;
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
        description: "2,313 条真实英文名言与经典句式（自然大小写与标点）",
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

pub fn pool_size(id: &str) -> usize {
    match id {
        "en-ngrams" => en_ngrams().len(),
        "zh-pinyin-contrast" => zh_pool()
            .iter()
            .filter(|e| {
                e.4 & (ZH_SIBILANT | ZH_L_N | ZH_AN_ANG | ZH_EN_ENG | ZH_IN_ING | ZH_F_H | ZH_U_V | ZH_POLYPHONE) != 0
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
        "en-quotes" => en_quotes().len(),
        "zh-poetry" => zh_poetry().len(),
        _ => 0,
    }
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

fn pack_en_tokens_into_lines(
    entries: &[(&str, &str)],
    rng: &mut SimpleRng,
    target_lines: usize,
    max_line_chars: usize,
) -> Vec<WordbankItem> {
    if entries.is_empty() {
        return Vec::new();
    }
    let mut indices: Vec<usize> = (0..entries.len()).collect();
    rng.shuffle(&mut indices);
    let mut out = Vec::with_capacity(target_lines);
    let mut cursor = 0usize;
    while out.len() < target_lines {
        let mut tokens = Vec::new();
        let mut cur_len = 0usize;
        let mut words_in_line = 0usize;
        while words_in_line < 6 {
            if cursor >= indices.len() {
                rng.shuffle(&mut indices);
                cursor = 0;
            }
            let (word, gloss) = entries[indices[cursor]];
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

fn pack_zh_tokens_into_lines(
    entries: &[&ZhPoolEntry],
    rng: &mut SimpleRng,
    target_lines: usize,
    words_per_line: usize,
) -> Vec<WordbankItem> {
    if entries.is_empty() {
        return Vec::new();
    }
    let mut indices: Vec<usize> = (0..entries.len()).collect();
    rng.shuffle(&mut indices);
    let mut out = Vec::with_capacity(target_lines);
    let mut cursor = 0usize;
    while out.len() < target_lines {
        let mut tokens = Vec::new();
        let mut cur_len = 0usize;
        for j in 0..words_per_line {
            if cursor >= indices.len() {
                rng.shuffle(&mut indices);
                cursor = 0;
            }
            let e = entries[indices[cursor]];
            cursor += 1;
            if j > 0 && cur_len + e.2.len() + 1 > 68 {
                break;
            }
            if j > 0 {
                tokens.push(PromptToken {
                    display: "，".to_string(),
                    keys: ",".to_string(),
                    kind: "punct".to_string(),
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
    let spec = pool_spec(bank_id)?;
    let mut rng = SimpleRng::from_entropy();
    let lines = session_lines.clamp(15, 60);

    let items: Vec<WordbankItem> = match bank_id {
        "en-ngrams" => {
            let pairs: Vec<(&str, &str)> = en_ngrams()
                .iter()
                .map(|e| (e.0.as_str(), e.2.as_str()))
                .collect();
            pack_en_tokens_into_lines(&pairs, &mut rng, lines, 52)
        }
        "en-dev-vocab" => {
            let pairs: Vec<(&str, &str)> = en_dev()
                .iter()
                .map(|e| (e.0.as_str(), e.1.as_str()))
                .collect();
            pack_en_tokens_into_lines(&pairs, &mut rng, lines, 56)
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
            let pairs: Vec<(&str, &str)> = pool[..take]
                .iter()
                .map(|e| (e.0.as_str(), e.1.as_str()))
                .collect();
            pack_en_tokens_into_lines(&pairs, &mut rng, lines, 56)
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
            let entries: Vec<&ZhPoolEntry> = pool[..take].iter().collect();
            pack_zh_tokens_into_lines(&entries, &mut rng, lines, 6)
        }
        "zh-idioms" => {
            let entries: Vec<&ZhPoolEntry> = zh_idioms().iter().collect();
            pack_zh_tokens_into_lines(&entries, &mut rng, lines, 3)
        }
        "en-quotes" => {
            let mut quotes: Vec<&EnQuoteEntry> = en_quotes()
                .iter()
                .filter(|q| q.0.len() <= 88)
                .collect();
            rng.shuffle(&mut quotes);
            quotes
                .into_iter()
                .take(lines)
                .filter_map(|q| make_plain_en_item(&q.0))
                .collect()
        }
        "zh-poetry" => {
            let mut poems: Vec<&ZhPoetryEntry> = zh_poetry().iter().collect();
            rng.shuffle(&mut poems);
            poems
                .into_iter()
                .take(lines)
                .filter_map(parse_poetry_item)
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
    let e_ch = expected.chars().next().unwrap_or('o').to_ascii_lowercase();
    let a_ch = actual.chars().next().unwrap_or('p').to_ascii_lowercase();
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
        let mut combined = both;
        for w in en_pool().iter().filter(|w| {
            let s = w.0.as_str();
            w.2 <= 10_000 && (s.contains(e_ch) || s.contains(a_ch))
        }) {
            combined.push((w.0.as_str(), w.1.as_str()));
            if combined.len() >= 160 {
                break;
            }
        }
        combined
    };

    let mut items = Vec::with_capacity(lines);
    // Lead with 2 quick pure contrast warm-up rows
    let e_str = expected.to_string();
    let a_str = actual.to_string();
    let pair_a = format!("{e_str}{a_str} {a_str}{e_str} {e_str}{e_str} {a_str}{a_str} {e_str}{a_str}{e_str} {a_str}{e_str}{a_str}");
    let pair_b = format!("{e_str}{a_str}{a_str} {a_str}{e_str}{e_str} {e_str} {a_str} {e_str}{a_str} {a_str}{e_str}");
    if let Some(i1) = make_plain_en_item(&pair_a) {
        items.push(i1);
    }
    if let Some(i2) = make_plain_en_item(&pair_b) {
        items.push(i2);
    }
    if !either.is_empty() {
        let rest = lines.saturating_sub(items.len()).max(4);
        items.extend(pack_en_tokens_into_lines(&either, &mut rng, rest, 52));
    }

    WordbankData {
        id: format!("confusion-{}-{}", e_ch, a_ch),
        name: format!("混淆专练 {} / {}", expected, actual),
        mode: "en".to_string(),
        items,
        description: Some(format!("针对「{} → {}」误触的对比强化词组（含中文释义）", expected, actual)),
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
        if let Some(b) = build_pool_bank(bid, 15) {
            pool_picks.extend(b.items.into_iter().take(take));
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
                let mut idxs: Vec<usize> = (0..b.items.len()).collect();
                rng.shuffle(&mut idxs);
                for idx in idxs.into_iter().take(take) {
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
}
