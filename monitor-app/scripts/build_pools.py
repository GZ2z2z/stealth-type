# /// script
# requires-python = ">=3.10"
# dependencies = [
#     "pypinyin>=0.51",
#     "zhconv>=1.4",
# ]
# ///
"""Offline corpus builder for StealthType dual-engine compressed word pools.

Builds compact UTF-8 JSON `.gz` pools into `monitor-app/src-tauri/wordbanks-gz/`
from permissively licensed (MIT / CC0 / CC BY) corpora downloaded into a scratch dir.

Outputs:
  - en_pool.json.gz     : [word, zh_gloss, freq_rank, tags_mask]
  - en_ngrams.json.gz   : [ngram, sample_word, zh_gloss, rank, mask]
  - en_dev.json.gz      : [term, zh_gloss, lang, rank, mask]
  - zh_pool.json.gz     : [word, pinyin_space, keys_ascii, freq_rank, tags_mask]
  - zh_idioms.json.gz   : [idiom, pinyin_space, keys_ascii, rank, mask]
  - en_quotes.json.gz   : [text, author, len_bucket]
  - zh_poetry.json.gz   : [text, pinyin_space, keys_ascii, tag]

Usage:
    uv run monitor-app/scripts/build_pools.py --src <corpora_dir>
"""

from __future__ import annotations

import argparse
import csv
import gzip
import json
import re
import sys
import unicodedata
from collections import Counter
from pathlib import Path
from typing import Any

import zhconv
from pypinyin import Style, pinyin

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent.parent
OUT_DIR = SCRIPT_DIR.parent / "src-tauri" / "wordbanks-gz"
EXISTING_EN_COMMON = REPO_ROOT / "vscode-ext" / "wordbanks" / "en-common.json"

if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))
try:
    from sync_wordbanks import PHRASE_PINYIN_OVERRIDES
except ImportError:
    PHRASE_PINYIN_OVERRIDES = {}

CJK_RUN_RE = re.compile(r"[\u4e00-\u9fff]+")

POETRY_PINYIN_OVERRIDES: dict[str, tuple[str, ...]] = {
    "长安": ("cháng", "ān"),
    "长征": ("cháng", "zhēng"),
    "长恨": ("cháng", "hèn"),
    "长缨": ("cháng", "yīng"),
    "未还": ("wèi", "huán"),
    "还家": ("huán", "jiā"),
    "早还家": ("zǎo", "huán", "jiā"),
    "一日还": ("yī", "rì", "huán"),
    "何时还": ("hé", "shí", "huán"),
    "有人还": ("yǒu", "rén", "huán"),
    "相与还": ("xiāng", "yǔ", "huán"),
    "独北还": ("dú", "běi", "huán"),
    "无还期": ("wú", "huán", "qī"),
    "每醉还": ("měi", "zuì", "huán"),
    "孤櫂还": ("gū", "zhào", "huán"),
    "流者还": ("liú", "zhě", "huán"),
    "不还": ("bù", "huán"),
    "还丹": ("huán", "dān"),
    "重阳": ("chóng", "yáng"),
    "重来": ("chóng", "lái"),
    "重问": ("chóng", "wèn"),
    "重寄": ("chóng", "jì"),
    "重开": ("chóng", "kāi"),
    "重闻": ("chóng", "wén"),
    "重相见": ("chóng", "xiāng", "jiàn"),
    "一万重": ("yī", "wàn", "chóng"),
    "几重": ("jǐ", "chóng"),
    "百重": ("bǎi", "chóng"),
    "千重": ("qiān", "chóng"),
    "重帷": ("chóng", "wéi"),
    "单于": ("chán", "yú"),
    "音乐": ("yīn", "yuè"),
    "云乐": ("yún", "yuè"),
    "朝辞": ("zhāo", "cí"),
    "朝雨": ("zhāo", "yǔ"),
    "朝如青": ("zhāo", "rú", "qīng"),
    "朝别": ("zhāo", "bié"),
    "朝闻": ("zhāo", "wén"),
    "朝朝": ("zhāo", "zhāo"),
    "明朝": ("míng", "zhāo"),
    "花朝": ("huā", "zhāo"),
    "朝避": ("zhāo", "bì"),
    "朝槿": ("zhāo", "jǐn"),
    "少小": ("shào", "xiǎo"),
    "行路": ("xíng", "lù"),
    "归去来": ("guī", "qù", "lái"),
}

ALL_POETRY_OVERRIDES: tuple[tuple[str, tuple[str, ...]], ...] = tuple(
    sorted(
        (PHRASE_PINYIN_OVERRIDES | POETRY_PINYIN_OVERRIDES).items(),
        key=lambda kv: (len(kv[0]), kv[0]),
    )
)

# Must stay in sync with monitor-app/src-tauri/src/pools.rs
EN_CET4 = 1 << 0
EN_CET6 = 1 << 1
EN_KY = 1 << 2
EN_IELTS = 1 << 3
EN_TOEFL = 1 << 4
EN_GRE = 1 << 5
EN_ZKGK = 1 << 6
EN_DEV = 1 << 7
EN_DOUBLE = 1 << 8
EN_PINKY = 1 << 9
EN_LEFT = 1 << 10
EN_RIGHT = 1 << 11
EN_SAME_FINGER = 1 << 12
EN_MISSPELLED = 1 << 13
EN_BUSINESS = 1 << 14

ZH_SINGLE = 1 << 0
ZH_SIBILANT = 1 << 1
ZH_L_N = 1 << 2
ZH_AN_ANG = 1 << 3
ZH_EN_ENG = 1 << 4
ZH_IN_ING = 1 << 5
ZH_F_H = 1 << 6
ZH_U_V = 1 << 7
ZH_PINKY = 1 << 8
ZH_LEFT = 1 << 9
ZH_RIGHT = 1 << 10
ZH_SAME_FINGER = 1 << 11
ZH_POLYPHONE = 1 << 12

# ANSI finger mapping
LEFT_HAND = set("`12345qwertasdfgzxcvb~!@#$%QWERTASDFGZXCVB")
PINKY_KEYS = set("`1qaz0-=p[]\\;'/`~!QAZ)_+P{}|:\"?")
FINGER_MAP = {}
for ch in "`1qaz~!QAZ": FINGER_MAP[ch] = "L1"
for ch in "2wsx@WSX": FINGER_MAP[ch] = "L2"
for ch in "3edc#EDC": FINGER_MAP[ch] = "L3"
for ch in "45rtfgvb$%RTFGVB": FINGER_MAP[ch] = "L4"
for ch in "67yuhjnm^&YUHJNM": FINGER_MAP[ch] = "R2"
for ch in "8ik,*IK<": FINGER_MAP[ch] = "R3"
for ch in "9ol.(OL>": FINGER_MAP[ch] = "R4"
for ch in "0-=p[]\\;'/)_+P{}|:\"?": FINGER_MAP[ch] = "R5"

COMMON_POLYPHONES = set("行长重着得地还觉发为处乐差强模弹干落兴率传数调转藏省空")
MISSPELLED_RE = re.compile(r"(ie|ei|tion|sion|ance|ence|ible|able|ough|ph|psy|ght)")
DOUBLE_RE = re.compile(r"([a-z])\1")
ASCII_WORD_RE = re.compile(r"^[a-zA-Z]{2,20}$")
SINGLE_EN_ALLOWED = {"a", "i"}
CJK_ONLY_RE = re.compile(r"^[\u4e00-\u9fff]{1,6}$")
IDIOM_4_RE = re.compile(r"^[\u4e00-\u9fff]{4}$")
BLOCKED_EN = {
    "fuck", "fucking", "fucked", "shit", "bitch", "asshole", "bastard", "dick",
    "cock", "pussy", "cunt", "nigger", "slut", "whore", "porn", "nazi", "rape",
    "suck", "damn", "crap", "bullshit", "motherfucker", "faggot",
}
BUSINESS_WORDS = {
    "revenue", "budget", "margin", "profit", "quarterly", "stakeholder", "deadline",
    "roadmap", "milestone", "deliverable", "contract", "invoice", "negotiate",
    "procurement", "compliance", "audit", "strategy", "forecast", "metrics",
    "onboarding", "retention", "churn", "acquisition", "pipeline", "meeting",
    "agenda", "summary", "approval", "proposal", "consensus", "feedback",
    "schedule", "priority", "resource", "vendor", "partner", "client", "equity",
    "valuation", "dividend", "cashflow", "balance", "ledger", "commission",
    "discount", "shipment", "inventory", "logistics", "warranty", "refund",
    "escalation", "alignment", "workflow", "efficiency", "scalable", "enterprise",
}
DEV_SEED_WORDS = {
    "async", "await", "const", "let", "function", "return", "import", "export",
    "struct", "enum", "impl", "trait", "match", "mut", "pub", "crate", "module",
    "interface", "type", "class", "extends", "implements", "generic", "tuple",
    "vector", "hashmap", "slice", "pointer", "reference", "borrow", "lifetime",
    "thread", "mutex", "channel", "atomic", "tokio", "future", "stream", "buffer",
    "socket", "packet", "header", "payload", "token", "bearer", "oauth", "cookie",
    "cache", "index", "query", "schema", "column", "table", "cursor", "commit",
    "branch", "merge", "rebase", "cherry", "stash", "deploy", "docker", "cluster",
    "kernel", "driver", "syscall", "memory", "stack", "heap", "cacheline", "latency",
    "timeout", "retry", "backoff", "circuit", "webhook", "graphql", "rest", "json",
    "yaml", "toml", "regex", "parser", "lexer", "ast", "compiler", "linker", "binary",
    "debug", "trace", "metric", "logger", "config", "secret", "vault", "proxy",
    "nginx", "linux", "shell", "script", "chmod", "grep", "curl", "rsync", "patch",
}

def hand_mask_en(word: str) -> int:
    if not word:
        return 0
    n = len(word)
    left = sum(1 for c in word if c in LEFT_HAND)
    pinky = sum(1 for c in word if c in PINKY_KEYS)
    same = False
    prev_f = None
    for c in word:
        f = FINGER_MAP.get(c)
        if f and prev_f and f == prev_f:
            same = True
        prev_f = f
    mask = 0
    if pinky / n >= 0.25:
        mask |= EN_PINKY
    if left / n >= 0.65:
        mask |= EN_LEFT
    elif (n - left) / n >= 0.65:
        mask |= EN_RIGHT
    if same:
        mask |= EN_SAME_FINGER
    return mask

def hand_mask_zh(text: str, keys: str, syls: list[str]) -> int:
    n = max(1, len(keys))
    left = sum(1 for c in keys if c in LEFT_HAND)
    pinky = sum(1 for c in keys if c in PINKY_KEYS)
    same = False
    prev_f = None
    for c in keys:
        f = FINGER_MAP.get(c)
        if f and prev_f and f == prev_f:
            same = True
        prev_f = f
    mask = 0
    if len(text) == 1:
        mask |= ZH_SINGLE
    if pinky / n >= 0.22:
        mask |= ZH_PINKY
    if left / n >= 0.65:
        mask |= ZH_LEFT
    elif (n - left) / n >= 0.65:
        mask |= ZH_RIGHT
    if same:
        mask |= ZH_SAME_FINGER
    if any(ch in COMMON_POLYPHONES for ch in text):
        mask |= ZH_POLYPHONE
    for s in syls:
        plain = strip_tone(s)
        if plain.startswith(("zh", "ch", "sh", "z", "c", "s")):
            mask |= ZH_SIBILANT
        if plain.startswith(("l", "n")):
            mask |= ZH_L_N
        if plain.startswith(("f", "h")):
            mask |= ZH_F_H
        if plain.endswith(("ang", "an")):
            mask |= ZH_AN_ANG
        if plain.endswith(("eng", "en")):
            mask |= ZH_EN_ENG
        if plain.endswith(("ing", "in")):
            mask |= ZH_IN_ING
        if "v" in plain or plain.startswith(("ju", "qu", "xu", "yu")):
            mask |= ZH_U_V
    return mask

def strip_tone(s: str) -> str:
    # Map precomposed ü (and toned variants) to v before NFD diacritic stripping,
    # and also map decomposed u + U+0308 so both NFC and NFD inputs yield v.
    s = (
        s.replace("ǖ", "v").replace("ǘ", "v").replace("ǚ", "v").replace("ǜ", "v").replace("ü", "v")
         .replace("Ǖ", "V").replace("Ǘ", "V").replace("Ǚ", "V").replace("Ǜ", "V").replace("Ü", "V")
    )
    norm = unicodedata.normalize("NFD", s)
    out: list[str] = []
    i = 0
    while i < len(norm):
        ch = norm[i]
        has_diaeresis = False
        j = i + 1
        while j < len(norm) and unicodedata.combining(norm[j]):
            if norm[j] == "\u0308":
                has_diaeresis = True
            j += 1
        if ch in ("u", "U") and has_diaeresis:
            out.append("v" if ch == "u" else "V")
        elif unicodedata.category(ch) != "Mn":
            out.append(ch)
        i = j
    return "".join(out).lower()


def annotate_zh_line(line: str, zh_punct_map: dict[str, str]) -> tuple[str, str]:
    py_tokens = list(line)
    for match in CJK_RUN_RE.finditer(line):
        seg = match.group(0)
        pys = pinyin(seg, style=Style.TONE, heteronym=False)
        if len(pys) == len(seg):
            for offset, row in enumerate(pys):
                py_tokens[match.start() + offset] = row[0]
        else:
            for offset, ch in enumerate(seg):
                py_tokens[match.start() + offset] = pinyin(ch, style=Style.TONE, heteronym=False)[0][0]

    for phrase, override_pys in ALL_POETRY_OVERRIDES:
        start = 0
        while True:
            pos = line.find(phrase, start)
            if pos == -1:
                break
            for offset, py in enumerate(override_pys):
                py_tokens[pos + offset] = py
            start = pos + 1

    key_tokens = [
        zh_punct_map[ch] if ch in zh_punct_map else strip_tone(py_tokens[i])
        for i, ch in enumerate(line)
    ]
    return " ".join(py_tokens), "".join(key_tokens)

def short_gloss(raw: str) -> str:
    if not raw:
        return ""
    s = raw.replace("\\n", "\n").replace("\r", "\n").strip()
    parts = []
    for line in s.split("\n"):
        line = line.strip()
        if not line:
            continue
        # Remove bracketed domain noise like [计] [医] only if leading
        line = re.sub(r"^\s*\[[^\]]{1,6}\]\s*", "", line)
        parts.append(line)
        if len(parts) >= 2:
            break
    joined = "；".join(parts)
    # Trim to concise readable gloss (<= 22 chars for crisp ruby layout)
    if len(joined) > 22:
        # Try cutting at first semicolon / comma
        cut = re.split(r"[；;，,]", joined)[0].strip()
        joined = cut if 2 <= len(cut) <= 22 else joined[:20].rstrip("；;，, ") + "…"
    return joined

def write_gz(filename: str, payload: Any) -> int:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    path = OUT_DIR / filename
    raw = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    compressed = gzip.compress(raw, compresslevel=9, mtime=0)
    path.write_bytes(compressed)
    print(f"WROTE {filename:22s} items={len(payload):6d} raw={len(raw)/1024:7.1f}KB gz={len(compressed)/1024:6.1f}KB")
    return len(compressed)

def load_ecdict(path: Path) -> dict[str, tuple[str, int, int]]:
    """Returns lower_word -> (short_gloss, tags_mask, rank_hint)."""
    out: dict[str, tuple[str, int, int]] = {}
    with path.open("r", encoding="utf-8") as f:
        r = csv.DictReader(f)
        for row in r:
            w = (row.get("word") or "").strip()
            wl = w.lower()
            if not (ASCII_WORD_RE.match(wl) or wl in SINGLE_EN_ALLOWED):
                continue
            if wl in BLOCKED_EN:
                continue
            tags_raw = set((row.get("tag") or "").split())
            mask = 0
            if "cet4" in tags_raw: mask |= EN_CET4
            if "cet6" in tags_raw: mask |= EN_CET6
            if "ky" in tags_raw: mask |= EN_KY
            if "ielts" in tags_raw: mask |= EN_IELTS
            if "toefl" in tags_raw: mask |= EN_TOEFL
            if "gre" in tags_raw: mask |= EN_GRE
            if "zk" in tags_raw or "gk" in tags_raw: mask |= EN_ZKGK
            frq = int(row["frq"]) if (row.get("frq") or "").isdigit() else 0
            bnc = int(row["bnc"]) if (row.get("bnc") or "").isdigit() else 0
            hint = frq if frq > 0 else (bnc if bnc > 0 else 999999)
            gloss = short_gloss(row.get("translation") or "")
            existing = out.get(wl)
            if existing is None:
                out[wl] = (gloss, mask, hint)
            else:
                existing_gloss, existing_mask, existing_hint = existing
                merged_mask = existing_mask | mask
                merged_hint = min(hint, existing_hint)
                if existing_gloss:
                    merged_gloss = gloss if (gloss and mask != 0 and existing_mask == 0) else existing_gloss
                else:
                    merged_gloss = gloss
                out[wl] = (merged_gloss, merged_mask, merged_hint)
    return out

def build_en_pool_and_ngrams(src: Path, ecdict: dict[str, tuple[str, int, int]]) -> None:
    freq_words: list[tuple[str, int]] = []
    seen: set[str] = set()
    with (src / "en_50k.txt").open("r", encoding="utf-8") as f:
        for line in f:
            parts = line.strip().split()
            if len(parts) < 2:
                continue
            w = parts[0].lower()
            if not (ASCII_WORD_RE.match(w) or w in SINGLE_EN_ALLOWED):
                continue
            if w in BLOCKED_EN or w in seen:
                continue
            cnt = int(parts[1]) if parts[1].isdigit() else 1
            seen.add(w)
            freq_words.append((w, cnt))

    # Build weighted N-gram statistics directly from real frequency-weighted English words
    ngram_counts: dict[int, Counter[str]] = {2: Counter(), 3: Counter(), 4: Counter()}
    ngram_example: dict[str, str] = {}
    for w, cnt in freq_words[:20000]:
        wt = min(cnt, 2_000_000)
        for n in (2, 3, 4):
            if len(w) < n:
                continue
            for i in range(len(w) - n + 1):
                g = w[i:i + n]
                ngram_counts[n][g] += wt
                if g not in ngram_example and len(w) >= 3 and w in ecdict and ecdict[w][0]:
                    ngram_example[g] = w

    en_pool: list[list[Any]] = []
    for rank, (w, _cnt) in enumerate(freq_words[:50000], start=1):
        gloss, ec_mask, _ = ecdict.get(w, ("", 0, 999999))
        mask = ec_mask | hand_mask_en(w)
        if DOUBLE_RE.search(w):
            mask |= EN_DOUBLE
        if len(w) >= 6 and MISSPELLED_RE.search(w):
            mask |= EN_MISSPELLED
        if w in BUSINESS_WORDS:
            mask |= EN_BUSINESS
        if w in DEV_SEED_WORDS:
            mask |= EN_DEV
        en_pool.append([w, gloss, rank, mask])

    # Ensure every exam-tagged word from ECDICT (cet4/cet6/ky/ielts/toefl/gre) is present!
    extra_exam = [
        (w, g, m, hint)
        for w, (g, m, hint) in ecdict.items()
        if w not in seen and (m & (EN_CET4 | EN_CET6 | EN_KY | EN_IELTS | EN_TOEFL | EN_GRE)) and g
    ]
    extra_exam.sort(key=lambda x: (x[3], x[0]))
    next_rank = len(en_pool) + 1
    for w, gloss, ec_mask, _ in extra_exam:
        mask = ec_mask | hand_mask_en(w)
        if DOUBLE_RE.search(w):
            mask |= EN_DOUBLE
        if len(w) >= 6 and MISSPELLED_RE.search(w):
            mask |= EN_MISSPELLED
        if w in BUSINESS_WORDS:
            mask |= EN_BUSINESS
        if w in DEV_SEED_WORDS:
            mask |= EN_DEV
        en_pool.append([w, gloss, next_rank, mask])
        next_rank += 1

    write_gz("en_pool.json.gz", en_pool)

    # Top 500 Bigrams + Top 1000 Trigrams + Top 1000 4-grams
    ngrams_out: list[list[Any]] = []
    rank = 1
    for n, take in ((2, 500), (3, 1000), (4, 1000)):
        for g, _ in ngram_counts[n].most_common(take):
            ex = ngram_example.get(g, g)
            gloss = ecdict.get(ex, ("", 0, 0))[0]
            mask = hand_mask_en(g) | (n << 16)
            ngrams_out.append([g, ex, gloss, rank, mask])
            rank += 1
    write_gz("en_ngrams.json.gz", ngrams_out)

def build_en_dev_pool(ecdict: dict[str, tuple[str, int, int]]) -> None:
    terms: list[tuple[str, str, str]] = [
        # TypeScript / JavaScript
        ("useState", "状态钩子", "ts"), ("useEffect", "副作用钩子", "ts"),
        ("useCallback", "回调缓存", "ts"), ("useMemo", "计算缓存", "ts"),
        ("useRef", "引用钩子", "ts"), ("async/await", "异步等待", "ts"),
        ("Promise.all", "并发等待", "ts"), ("Promise.race", "竞态等待", "ts"),
        ("JSON.stringify", "序列化JSON", "ts"), ("JSON.parse", "解析JSON", "ts"),
        ("Array.prototype", "数组原型", "ts"), ("Object.entries", "键值数组", "ts"),
        ("Object.keys", "对象键集", "ts"), ("Object.values", "对象值集", "ts"),
        ("addEventListener", "监听事件", "ts"), ("removeEventListener", "移除监听", "ts"),
        ("querySelector", "选择器查询", "ts"), ("requestAnimationFrame", "帧动画调度", "ts"),
        ("setTimeout", "延时执行", "ts"), ("clearTimeout", "清除延时", "ts"),
        ("setInterval", "周期执行", "ts"), ("localStorage", "本地存储", "ts"),
        ("encodeURIComponent", "URI编码", "ts"), ("decodeURIComponent", "URI解码", "ts"),
        ("instanceof", "实例判断", "ts"), ("typeof", "类型判断", "ts"),
        ("implements", "实现接口", "ts"), ("interface", "接口定义", "ts"),
        ("readonly", "只读属性", "ts"), ("Record<K,V>", "映射泛型", "ts"),
        ("Partial<T>", "可选泛型", "ts"), ("Required<T>", "必填泛型", "ts"),
        # Rust
        ("Vec::new()", "新建动态数组", "rs"), ("HashMap::new()", "新建哈希表", "rs"),
        ("Option<T>", "可选值枚举", "rs"), ("Result<T,E>", "结果值枚举", "rs"),
        ("unwrap_or_else", "懒回退解包", "rs"), ("unwrap_or_default", "默认解包", "rs"),
        ("Arc<Mutex<T>>", "并发共享互斥锁", "rs"), ("RwLock<T>", "读写锁", "rs"),
        ("OnceLock<T>", "单次初始化锁", "rs"), ("serde_json", "JSON序列化库", "rs"),
        ("#[derive(Debug)]", "派生调试trait", "rs"), ("pub(crate)", "包内可见", "rs"),
        ("impl_trait", "特征实现", "rs"), ("as_deref()", "解引用转换", "rs"),
        ("filter_map", "过滤并映射", "rs"), ("collect::<Vec<_>>", "收集为数组", "rs"),
        ("eprintln!", "错误输出宏", "rs"), ("format!", "字符串格式化", "rs"),
        ("matches!", "模式匹配宏", "rs"), ("AtomicBool", "原子布尔值", "rs"),
        # Python
        ("__init__", "构造方法", "py"), ("__name__", "模块名", "py"),
        ("isinstance", "类型检查", "py"), ("enumerate", "带下标遍历", "py"),
        ("zip_longest", "补齐配对", "py"), ("defaultdict", "默认字典", "py"),
        ("dataclass", "数据类", "py"), ("contextmanager", "上下文管理器", "py"),
        ("pathlib.Path", "路径对象", "py"), ("subprocess.run", "执行子进程", "py"),
        ("asyncio.gather", "协程并发", "py"), ("pytest.raises", "断言异常", "py"),
        # C / Embedded / STM32
        ("uint32_t", "32位无符号整数", "c"), ("uint16_t", "16位无符号整数", "c"),
        ("uint8_t", "8位无符号整数", "c"), ("int32_t", "32位有符号整数", "c"),
        ("volatile", "易变寄存器修饰", "c"), ("static_inline", "静态内联", "c"),
        ("HAL_GPIO_WritePin", "写GPIO引脚", "c"), ("HAL_UART_Transmit", "串口发送", "c"),
        ("HAL_SPI_Receive", "SPI接收", "c"), ("HAL_I2C_Mem_Read", "I2C读寄存器", "c"),
        ("NVIC_EnableIRQ", "使能中断", "c"), ("DMA_HandleTypeDef", "DMA句柄", "c"),
        ("snprintf", "安全格式化", "c"), ("memcpy", "内存拷贝", "c"),
        ("memset", "内存清零", "c"), ("sizeof", "类型字节数", "c"),
        # SQL / Shell / Git / Infra
        ("SELECT", "查询", "sql"), ("DISTINCT", "去重", "sql"),
        ("GROUP_BY", "分组", "sql"), ("ORDER_BY", "排序", "sql"),
        ("LEFT_JOIN", "左连接", "sql"), ("COALESCE", "首个非空值", "sql"),
        ("ON_CONFLICT", "冲突处理", "sql"), ("TRANSACTION", "数据库事务", "sql"),
        ("git_checkout", "切换分支", "git"), ("git_rebase", "变基整理", "git"),
        ("git_cherry-pick", "拣选提交", "git"), ("git_bisect", "二分排错", "git"),
        ("git_reflog", "引用日志", "git"), ("git_stash", "暂存工作区", "git"),
        ("docker-compose", "容器编排", "ops"), ("kubectl_apply", "应用K8s配置", "ops"),
        ("systemctl_status", "服务状态", "ops"), ("journalctl_-fu", "实时日志", "ops"),
        ("chmod_+x", "赋予执行权", "sh"), ("Content-Type", "内容类型头", "http"),
        ("Authorization", "鉴权请求头", "http"), ("Cache-Control", "缓存控制头", "http"),
        ("X-Forwarded-For", "代理源IP头", "http"), ("Access-Control", "跨域策略", "http"),
    ]
    # Expand cleanly with camelCase / snake_case / kebab-case / SCREAMING_CASE combinations
    prefixes = [
        ("get", "获取"), ("set", "设置"), ("fetch", "拉取"), ("sync", "同步"),
        ("load", "加载"), ("save", "保存"), ("parse", "解析"), ("build", "构建"),
        ("init", "初始化"), ("reset", "重置"), ("check", "校验"), ("verify", "验证"),
        ("create", "创建"), ("update", "更新"), ("delete", "删除"), ("merge", "合并"),
        ("flush", "刷盘"), ("clear", "清空"), ("clamp", "裁剪"), ("format", "格式化"),
        ("encode", "编码"), ("decode", "解码"), ("handle", "处理"), ("emit", "派发"),
        ("watch", "监听"), ("retry", "重试"), ("cache", "缓存"), ("batch", "批量"),
        ("export", "导出"), ("import", "导入"), ("backup", "备份"), ("restore", "恢复"),
    ]
    nouns = [
        ("Token", "令牌"), ("Config", "配置"), ("Session", "会话"), ("Buffer", "缓冲区"),
        ("Packet", "数据包"), ("Header", "请求头"), ("Schema", "模式"), ("Offset", "偏移量"),
        ("Cursor", "游标"), ("Index", "索引"), ("Metric", "指标"), ("Event", "事件"),
        ("Payload", "载荷"), ("Status", "状态"), ("Result", "结果"), ("Error", "错误"),
        ("Cache", "缓存"), ("Queue", "队列"), ("Worker", "工作线程"), ("Socket", "套接字"),
        ("Stream", "数据流"), ("Filter", "过滤器"), ("Client", "客户端"), ("Server", "服务端"),
        ("Profile", "画像"), ("Snapshot", "快照"), ("Version", "版本"), ("Checksum", "校验和"),
        ("Timeout", "超时"), ("Latency", "延迟"), ("Keymap", "键位表"), ("Wordbank", "词库"),
    ]
    seen = {t[0] for t in terms}
    # 32 * 32 = 1024 * 3 naming conventions -> 3,072 developer identifiers + seeds!
    for p_en, p_zh in prefixes:
        for n_en, n_zh in nouns:
            c1 = f"{p_en}{n_en}"
            c2 = f"{p_en}_{n_en.lower()}"
            c3 = f"{p_en}-{n_en.lower()}"
            if c1 not in seen:
                seen.add(c1); terms.append((c1, f"{p_zh}{n_zh}", "camel"))
            if c2 not in seen:
                seen.add(c2); terms.append((c2, f"{p_zh}{n_zh}", "snake"))
            if c3 not in seen:
                seen.add(c3); terms.append((c3, f"{p_zh}{n_zh}", "kebab"))

    # Add SCREAMING_CASE constants for common env/settings
    for n_en, n_zh in nouns:
        const_max = f"MAX_{n_en.upper()}_SIZE"
        const_min = f"MIN_{n_en.upper()}_MS"
        const_en = f"ENABLE_{n_en.upper()}"
        for c, g in ((const_max, f"最大{n_zh}尺寸"), (const_min, f"最小{n_zh}毫秒"), (const_en, f"启用{n_zh}")):
            if c not in seen:
                seen.add(c); terms.append((c, g, "const"))

    # Also include tech words from ECDICT that match DEV_SEED_WORDS
    for w in sorted(DEV_SEED_WORDS):
        if w not in seen:
            g = ecdict.get(w, ("", 0, 0))[0]
            seen.add(w)
            terms.append((w, g, "kw"))

    out = [[t, g, lang, i + 1, hand_mask_en(t) | EN_DEV] for i, (t, g, lang) in enumerate(terms)]
    write_gz("en_dev.json.gz", out)

def build_zh_pool_and_idioms(src: Path) -> None:
    zh_pool: list[list[Any]] = []
    seen_words: set[str] = set()
    raw_candidates: list[str] = []

    with (src / "zh_cn_50k.txt").open("r", encoding="utf-8") as f:
        for line in f:
            parts = line.strip().split()
            if not parts:
                continue
            w = parts[0].strip()
            if not CJK_ONLY_RE.match(w) or w in seen_words:
                continue
            seen_words.add(w)
            raw_candidates.append(w)
            if len(raw_candidates) >= 50000:
                break

    sorted_overrides = tuple(
        sorted(PHRASE_PINYIN_OVERRIDES.items(), key=lambda kv: (-len(kv[0]), kv[0]))
    )
    for phrase, override_pys in sorted_overrides:
        assert len(override_pys) == len(phrase), (
            f"Override length mismatch for {phrase!r}: {override_pys!r}"
        )

    # Batch pypinyin for speed, then apply PHRASE_PINYIN_OVERRIDES longest-phrase-first
    all_py = []
    for w in raw_candidates:
        syls = [unicodedata.normalize("NFC", x[0]) for x in pinyin(w, style=Style.TONE, heteronym=False)]
        if len(syls) == len(w):
            locked = [False] * len(w)
            for phrase, override_pys in sorted_overrides:
                start = 0
                while True:
                    pos = w.find(phrase, start)
                    if pos == -1:
                        break
                    if not any(locked[pos : pos + len(phrase)]):
                        for offset, py in enumerate(override_pys):
                            syls[pos + offset] = unicodedata.normalize("NFC", py)
                            locked[pos + offset] = True
                    start = pos + 1
        all_py.append(syls)

    for rank, (w, syls) in enumerate(zip(raw_candidates, all_py), start=1):
        py_space = " ".join(syls)
        keys = "".join(strip_tone(s) for s in syls)
        if not keys.isascii() or not keys.isalpha():
            continue
        mask = hand_mask_zh(w, keys, syls)
        zh_pool.append([w, py_space, keys, rank, mask])

    write_gz("zh_pool.json.gz", zh_pool)

    # Idioms (MIT chinese-xinhua) — keep up to 15,000 clean 4-char idioms
    idioms_raw = json.loads((src / "idiom.json").read_text(encoding="utf-8"))
    idioms_out: list[list[Any]] = []
    seen_idioms: set[str] = set()
    for item in idioms_raw:
        w = (item.get("word") or "").strip()
        py = (item.get("pinyin") or "").strip()
        if not IDIOM_4_RE.match(w) or w in seen_idioms:
            continue
        syls = [unicodedata.normalize("NFC", s) for s in py.split() if s]
        if len(syls) != 4 or not all(len(unicodedata.normalize("NFC", s)) == len(strip_tone(s)) for s in syls):
            syls = [unicodedata.normalize("NFC", x[0]) for x in pinyin(w, style=Style.TONE, heteronym=False)]
        if len(syls) != 4 or not all(len(unicodedata.normalize("NFC", s)) == len(strip_tone(s)) for s in syls):
            continue
        keys = "".join(strip_tone(s) for s in syls)
        if not keys.isascii() or not keys.isalpha() or len(keys) > 28:
            continue
        seen_idioms.add(w)
        mask = hand_mask_zh(w, keys, syls)
        idioms_out.append([w, " ".join(syls), keys, len(idioms_out) + 1, mask])
        if len(idioms_out) >= 15000:
            break
    write_gz("zh_idioms.json.gz", idioms_out)

def build_quotes_and_poetry(src: Path) -> None:
    en_quotes: list[list[Any]] = []
    seen_q: set[str] = set()
    # Keep existing curated en-common sentences first
    if EXISTING_EN_COMMON.exists():
        d = json.loads(EXISTING_EN_COMMON.read_text(encoding="utf-8"))
        for item in d.get("items", []):
            txt = (item.get("text") or "").strip()
            if 15 <= len(txt) <= 140 and all(0x20 <= ord(c) <= 0x7E for c in txt) and txt.lower() not in seen_q:
                seen_q.add(txt.lower())
                b = 0 if len(txt) <= 45 else (1 if len(txt) <= 85 else 2)
                en_quotes.append([txt, "StealthType", b])
    raw_quotes = json.loads((src / "en_quotes.json").read_text(encoding="utf-8"))
    for q in raw_quotes:
        txt = re.sub(r"\s+", " ", (q.get("content") or "").strip())
        # Normalize smart quotes/dashes to typeable ASCII
        txt = (txt.replace("\u2019", "'").replace("\u2018", "'")
                  .replace("\u201c", '"').replace("\u201d", '"')
                  .replace("\u2014", "-").replace("\u2013", "-")
                  .replace("\u2026", "..."))
        if not (18 <= len(txt) <= 135) or not all(0x20 <= ord(c) <= 0x7E for c in txt):
            continue
        if txt.lower() in seen_q:
            continue
        seen_q.add(txt.lower())
        author = (q.get("author") or "Quote").strip()[:32]
        b = 0 if len(txt) <= 45 else (1 if len(txt) <= 85 else 2)
        en_quotes.append([txt, author, b])
    write_gz("en_quotes.json.gz", en_quotes)

    # Classical Chinese poetry converted cleanly to Simplified Chinese
    poetry_out: list[list[Any]] = []
    seen_p: set[str] = set()
    zh_punct_map = {"，": ",", "。": ".", "！": "!", "？": "?", "；": ";", "：": ":", "、": "\\"}
    for fname, tag in (("tangshi_300.json", "tang"), ("songci_300.json", "song")):
        items = json.loads((src / fname).read_text(encoding="utf-8"))
        for poem in items:
            for para in poem.get("paragraphs", []):
                simp = zhconv.convert(para.strip(), "zh-cn")
                # Split overly long stanzas into clean lines
                chunks = [simp] if len(simp) <= 36 else re.findall(r"[^。！？；]+[。！？；]?", simp)
                for line in chunks:
                    line = line.strip()
                    if not (10 <= len(line) <= 36) or line in seen_p:
                        continue
                    if not re.match(r"^[\u4e00-\u9fff，。！？；：、]+$", line):
                        continue
                    seen_p.add(line)
                    py_space, keys = annotate_zh_line(line, zh_punct_map)
                    if not keys.isascii():
                        continue
                    poetry_out.append([line, py_space, keys, tag])
    write_gz("zh_poetry.json.gz", poetry_out)

def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", required=True, type=Path, help="Directory with downloaded open corpora")
    args = ap.parse_args()
    print("Loading ECDICT (MIT)...")
    ecdict = load_ecdict(args.src / "ecdict.csv")
    print(f"Loaded {len(ecdict)} clean English->Chinese entries from ECDICT")
    build_en_pool_and_ngrams(args.src, ecdict)
    build_en_dev_pool(ecdict)
    build_zh_pool_and_idioms(args.src)
    build_quotes_and_poetry(args.src)

if __name__ == "__main__":
    main()
