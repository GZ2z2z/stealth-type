# /// script
# requires-python = ">=3.10"
# dependencies = [
#     "pypinyin>=0.51",
# ]
# ///
"""Single source-of-truth validator and syncer for StealthType wordbanks.

Reads the 16 canonical source wordbank JSON files from `vscode-ext/wordbanks/`
(read-only), normalizes text-only items into token arrays matching
`vscode-ext/src/wordbanks.ts`, attaches context-aware tone-marked Unicode
pinyin to Hanzi tokens, validates every schema/character/pinyin/domain
invariant, and atomically writes compact UTF-8 JSON to
`monitor-app/src-tauri/wordbanks/` for Rust `include_str!`.

Usage:
    uv run monitor-app/scripts/sync_wordbanks.py          # validate & sync
    uv run monitor-app/scripts/sync_wordbanks.py --check  # read-only parity & validation
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import unicodedata
from pathlib import Path
from typing import Any

try:
    from pypinyin import Style, pinyin
except ImportError as exc:  # pragma: no cover - runtime dependency guard
    print(
        "ERROR: 'pypinyin' is required. Run via: "
        "uv run monitor-app/scripts/sync_wordbanks.py [--check]",
        file=sys.stderr,
    )
    raise SystemExit(2) from exc

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent.parent
SRC_DIR = REPO_ROOT / "vscode-ext" / "wordbanks"
DST_DIR = SCRIPT_DIR.parent / "src-tauri" / "wordbanks"

EXPECTED_BANKS: tuple[str, ...] = (
    "num-pure",
    "sym-pure",
    "num-ladder",
    "pinky-symbols",
    "right-shift",
    "left-shift",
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
)

# Layout / rendering safety bounds (VS Code renderer MAX_PROMPT_SLOTS=120,
# MAX_KEY_SLOTS=200; Desktop TypingCanvas wraps cleanly <= 75 target chars / ch).
MAX_PROMPT_SLOTS = 120
MAX_TARGET_CHARS = 75
MAX_VSCODE_DISPLAY_CH = 75

ALL_32_ASCII_SYMBOLS: frozenset[str] = frozenset("`~!@#$%^&*()-_=+[{]}\\|;:'\",<.>/?")
RIGHT_PINKY_SYMBOLS: frozenset[str] = frozenset("-=[]\\;'/_+{}|:\"?")
# Left-hand shifted keys -> pressed with Right Shift (右5)
RIGHT_SHIFT_KEYS: frozenset[str] = frozenset("~!@#$%QWERTASDFGZXCVB")
# Right-hand shifted keys -> pressed with Left Shift (左1)
LEFT_SHIFT_KEYS: frozenset[str] = frozenset("^&*()_+YUIOP{}|HJKL:\"NM<>?")

ZH_PUNCT_MAP: dict[str, str] = {
    "，": ",",
    "。": ".",
    "！": "!",
    "？": "?",
    "；": ";",
    "：": ":",
    "、": "\\",
    "（": "(",
    "）": ")",
    "“": '"',
    "”": '"',
    "‘": "'",
    "’": "'",
    "—": "-",
    "–": "-",
    "…": ".",
    "《": "<",
    "》": ">",
    "【": "[",
    "】": "]",
    "「": "[",
    "」": "]",
    "『": "[",
    "』": "]",
    "·": ".",
    "￥": "$",
    "\u3000": " ",
}

# Explicit tone-mark corrections where pypinyin's default dictionary chooses
# the wrong contextual tone in classical/colloquial Mandarin phrases.
PHRASE_PINYIN_OVERRIDES: dict[str, tuple[str, ...]] = {
    # Original v0.5.0 tone fixes
    "擦干": ("cā", "gān"),
    "温差": ("wēn", "chā"),
    "照片": ("zhào", "piàn"),
    "碧空尽": ("bì", "kōng", "jìn"),
    "更尽": ("gèng", "jìn"),
    "散尽": ("sàn", "jìn"),
    "看尽": ("kàn", "jìn"),
    "累土": ("lěi", "tǔ"),
    "可以为师": ("kě", "yǐ", "wéi", "shī"),
    "勤为径": ("qín", "wéi", "jìng"),
    "好之者": ("hào", "zhī", "zhě"),
    "放眼量": ("fàng", "yǎn", "liáng"),
    # Mixed / tech / UI verbs ("切" = qiē)
    "切换": ("qiē", "huàn"),
    "切到": ("qiē", "dào"),
    "切回": ("qiē", "huí"),
    "切备": ("qiē", "bèi"),
    "剪切": ("jiǎn", "qiē"),
    # Classical poetry, prose & idioms (zh-literature)
    "逸兴": ("yì", "xìng"),
    "自倒": ("zì", "dǎo"),
    "为异客": ("wéi", "yì", "kè"),
    "雪尽": ("xuě", "jìn"),
    "芳菲尽": ("fāng", "fēi", "jìn"),
    "浪淘尽": ("làng", "táo", "jìn"),
    "铺水中": ("pū", "shuǐ", "zhōng"),
    "飞将": ("fēi", "jiàng"),
    "泪始干": ("lèi", "shǐ", "gān"),
    "生当作": ("shēng", "dāng", "zuò"),
    "为鬼雄": ("wéi", "guǐ", "xióng"),
    "那堪": ("nǎ", "kān"),
    "塞下": ("sài", "xià"),
    "为不知": ("wéi", "bù", "zhī"),
    "是知也": ("shì", "zhì", "yě"),
    "名为": ("míng", "wéi"),
    "为霜": ("wéi", "shuāng"),
    "靡不": ("mǐ", "bù"),
    "鲜克": ("xiǎn", "kè"),
    "斯夫": ("sī", "fú"),
    "游子": ("yóu", "zǐ"),
    "西子": ("xī", "zǐ"),
    "子衿": ("zǐ", "jīn"),
    "硕果累累": ("shuò", "guǒ", "léi", "léi"),
    "处变不惊": ("chǔ", "biàn", "bù", "jīng"),
    "久久为功": ("jiǔ", "jiǔ", "wéi", "gōng"),
    # Modern everyday & engineering Mandarin (zh-common / zh-words / zh-tech)
    "最为": ("zuì", "wéi"),
    "沉淀为": ("chén", "diàn", "wéi"),
    "切块": ("qiē", "kuài"),
    "划两刀": ("huá", "liǎng", "dāo"),
    "划破": ("huá", "pò"),
    "尽染": ("jìn", "rǎn"),
    "沥干": ("lì", "gān"),
    "干桂花": ("gān", "guì", "huā"),
    "萝卜干": ("luó", "bo", "gān"),
    "墨干": ("mò", "gān"),
    "铺硅藻": ("pū", "guī", "zǎo"),
    "吆喝": ("yāo", "he"),
    "轻漂": ("qīng", "piǎo"),
    "一场交响": ("yī", "chǎng", "jiāo", "xiǎng"),
    "一场公益": ("yī", "chǎng", "gōng", "yì"),
    "干眼": ("gān", "yǎn"),
    "干煸": ("gān", "biān"),
    "豆干": ("dòu", "gān"),
    "速干衣": ("sù", "gān", "yī"),
    "编曲": ("biān", "qǔ"),
    "散打": ("sǎn", "dǎ"),
    "退化为": ("tuì", "huà", "wéi"),
    "单测为底": ("dān", "cè", "wéi", "dǐ"),
    "出处": ("chū", "chù"),
    "更易": ("gèng", "yì"),
    "难自愈": ("nán", "zì", "yù"),
    "切得过细": ("qiē", "de", "guò", "xì"),
}

# Context-sensitive polyphonic & tone regression checks (checked across ALL hits).
SPOT_CHECKS: dict[str, tuple[tuple[str, ...], ...]] = {
    "都会": (("dōu",), ("huì",)),
    "觉得": (("jué",), ("de",)),
    "一行": (("yī", "yì"), ("háng",)),
    "长列表": (("cháng",), ("liè",), ("biǎo",)),
    "重试": (("chóng",), ("shì",)),
    "一见了然": (("yī", "yì"), ("jiàn",), ("liǎo",), ("rán",)),
    "还坚劲": (("hái",), ("jiān",), ("jìng",)),
    "擦干": (("cā",), ("gān",)),
    "温差": (("wēn",), ("chā",)),
    "照片": (("zhào",), ("piàn",)),
    "碧空尽": (("bì",), ("kōng",), ("jìn",)),
    "更尽": (("gèng",), ("jìn",)),
    "散尽": (("sàn",), ("jìn",)),
    "看尽": (("kàn",), ("jìn",)),
    "累土": (("lěi",), ("tǔ",)),
    "可以为师": (("kě",), ("yǐ",), ("wéi",), ("shī",)),
    "勤为径": (("qín",), ("wéi",), ("jìng",)),
    "好之者": (("hào",), ("zhī",), ("zhě",)),
    "放眼量": (("fàng",), ("yǎn",), ("liáng",)),
    # Expanded bank spot checks (mixed / classical / modern)
    "切换": (("qiē",), ("huàn",)),
    "剪切": (("jiǎn",), ("qiē",)),
    "飞将": (("fēi",), ("jiàng",)),
    "泪始干": (("lèi",), ("shǐ",), ("gān",)),
    "是知也": (("shì",), ("zhì",), ("yě",)),
    "硕果累累": (("shuò",), ("guǒ",), ("léi",), ("léi",)),
    "处变不惊": (("chǔ",), ("biàn",), ("bù",), ("jīng",)),
    "沥干": (("lì",), ("gān",)),
    "切得过细": (("qiē",), ("de",), ("guò",), ("xì",)),
    "退化为": (("tuì",), ("huà",), ("wéi",)),
}

CJK_RE = re.compile(r"[\u4e00-\u9fff]")
CJK_RUN_RE = re.compile(r"[\u4e00-\u9fff]+")
ASCII_PRINTABLE_RE = re.compile(r"^[\x20-\x7E]+$")
DIGITS_RE = re.compile(r"^\d+$")
PUNCT_ONLY_RE = re.compile(r"^[.,!?;:'\"()[\]{}<>/\\|\-_+=*&^%$#@~`]+$")
SPACE_SPLIT_RE = re.compile(r"( +)")
SPACE_RUN_RE = re.compile(r"^ +$")
ASCII_ALNUM_RE = re.compile(r"[a-zA-Z0-9]")
TONE_MARK_RE = re.compile(r"[\u0304\u0301\u030c\u0300]")
FORBIDDEN_PROMPT_CHARS = frozenset({"\u00a0", "\u200b", "\u200c", "\u200d", "\ufeff"})


class ValidationError(RuntimeError):
    """Raised when one or more wordbank invariants fail."""


def map_zh_punctuation(ch: str) -> str:
    return ZH_PUNCT_MAP.get(ch, ch)


def is_hanzi(ch: str) -> bool:
    return bool(CJK_RE.fullmatch(ch))


def has_hanzi(text: str) -> bool:
    return bool(CJK_RE.search(text))


def has_tone_mark(py: str) -> bool:
    nfd = unicodedata.normalize("NFD", py)
    return bool(TONE_MARK_RE.search(nfd))


def is_fullwidth_codepoint(code: int) -> bool:
    return (
        (0x1100 <= code <= 0x115F)
        or (0x2E80 <= code <= 0xA4CF)
        or (0xAC00 <= code <= 0xD7A3)
        or (0xF900 <= code <= 0xFAFF)
        or (0xFE10 <= code <= 0xFE19)
        or (0xFE30 <= code <= 0xFE6F)
        or (0xFF00 <= code <= 0xFF60)
        or (0xFFE0 <= code <= 0xFFE6)
        or (0x20000 <= code <= 0x2FFFD)
        or (0x30000 <= code <= 0x3FFFD)
    )


def vscode_layout_width(tokens: list[dict[str, str]]) -> int:
    """Compute exact VS Code comment layout width in `ch` (matching layout.ts)."""
    total = 0
    for i, tok in enumerate(tokens):
        dw = sum(2 if is_fullwidth_codepoint(ord(ch)) else 1 for ch in tok["display"])
        slot_ch = max(dw, len(tok["keys"]))
        next_kind = tokens[i + 1]["kind"] if i + 1 < len(tokens) else None
        kind = tok["kind"]
        gap = (
            1
            if next_kind
            and (
                (kind == "zh" and next_kind in ("en", "num"))
                or (kind in ("en", "num") and next_kind == "zh")
            )
            else 0
        )
        total += slot_ch + gap
    return total


def to_ascii_variants(py: str) -> set[str]:
    """Return lowercase ASCII readings for a tone-marked pinyin syllable.

    Strips tone diacritics while expanding ü (u + U+0308) to both 'v' and 'u'
    so source ASCII keys like 'lv'/'lve'/'nv' match 'lǜ'/'lüè'/'nǚ'.
    """
    nfd = unicodedata.normalize("NFD", py)
    choices: list[tuple[str, ...]] = []
    i = 0
    while i < len(nfd):
        ch = nfd[i]
        has_diaeresis = False
        j = i + 1
        while j < len(nfd) and unicodedata.combining(nfd[j]):
            if nfd[j] == "\u0308":
                has_diaeresis = True
            j += 1
        low = ch.lower()
        if low == "ü" or (low == "u" and has_diaeresis):
            choices.append(("v", "u"))
        elif not unicodedata.combining(ch):
            choices.append((low,))
        i = j

    variants = {""}
    for opts in choices:
        variants = {prefix + opt for prefix in variants for opt in opts}
    return variants


def build_context_pinyin(text: str) -> list[str]:
    """Compute per-character contextual tone-marked pinyin for Hanzi runs."""
    result = [""] * len(text)
    for match in CJK_RUN_RE.finditer(text):
        seg = match.group(0)
        pys = pinyin(seg, style=Style.TONE, errors="default")
        if len(pys) == len(seg):
            for offset, row in enumerate(pys):
                result[match.start() + offset] = row[0]
        else:
            for offset, ch in enumerate(seg):
                result[match.start() + offset] = pinyin(ch, style=Style.TONE)[0][0]

    locked = [False] * len(text)
    sorted_overrides = sorted(
        PHRASE_PINYIN_OVERRIDES.items(),
        key=lambda kv: (-len(kv[0]), kv[0]),
    )
    for phrase, override_pys in sorted_overrides:
        assert len(override_pys) == len(phrase), (
            f"Override length mismatch for {phrase!r}: {override_pys!r}"
        )
        start = 0
        while True:
            pos = text.find(phrase, start)
            if pos == -1:
                break
            if not any(locked[pos : pos + len(phrase)]):
                for offset, py in enumerate(override_pys):
                    result[pos + offset] = py
                    locked[pos + offset] = True
            start = pos + 1
    return result


def resolve_char_pinyin(
    ch: str,
    target_key: str,
    ctx_py: str,
) -> tuple[str, str]:
    """Pick toned pinyin matching target_key; return (pinyin, source_tag)."""
    key_low = target_key.lower()
    if key_low in to_ascii_variants(ctx_py):
        return ctx_py, "ctx"
    heteronyms = pinyin(ch, style=Style.TONE, heteronym=True)[0]
    for cand in heteronyms:
        if key_low in to_ascii_variants(cand):
            return cand, "het"
    return ctx_py, "fallback"


def resolve_multi_char_pinyin(
    display: str,
    target_keys: str,
    ctx_slice: list[str],
) -> tuple[str, str]:
    """Match a multi-char Hanzi token syllable-by-syllable with backtracking."""
    key_low = target_keys.lower()
    hanzi_chars = [(i, ch) for i, ch in enumerate(display) if is_hanzi(ch)]
    if len(hanzi_chars) == 1:
        idx, ch = hanzi_chars[0]
        return resolve_char_pinyin(ch, target_keys, ctx_slice[idx] or ch)

    # Precompute ordered candidates per Hanzi: contextual reading first, then heteronyms
    candidates_per_char: list[list[tuple[str, bool, list[str]]]] = []
    for idx, ch in hanzi_chars:
        ctx_py = ctx_slice[idx] or pinyin(ch, style=Style.TONE)[0][0]
        seen: set[str] = set()
        opts: list[tuple[str, bool, list[str]]] = []
        raw_cands: list[tuple[str, bool]] = [(ctx_py, False)]
        raw_cands.extend((cand, True) for cand in pinyin(ch, style=Style.TONE, heteronym=True)[0])
        for cand_py, is_het in raw_cands:
            if cand_py in seen:
                continue
            seen.add(cand_py)
            vars_sorted = sorted(to_ascii_variants(cand_py), key=len, reverse=True)
            opts.append((cand_py, is_het, vars_sorted))
        candidates_per_char.append(opts)

    memo: dict[tuple[int, int], tuple[list[str], bool] | None] = {}

    def dfs(ci: int, pos: int) -> tuple[list[str], bool] | None:
        if ci == len(candidates_per_char):
            return ([], False) if pos == len(key_low) else None
        state = (ci, pos)
        if state in memo:
            return memo[state]

        rem = key_low[pos:]
        for cand_py, is_het, vars_sorted in candidates_per_char[ci]:
            for var in vars_sorted:
                if rem.startswith(var):
                    rest = dfs(ci + 1, pos + len(var))
                    if rest is not None:
                        res = ([cand_py, *rest[0]], is_het or rest[1])
                        memo[state] = res
                        return res
        memo[state] = None
        return None

    solved = dfs(0, 0)
    if solved is not None:
        chosen, used_het = solved
        return " ".join(chosen), ("het" if used_het else "ctx")

    fallback_pys = [
        ctx_slice[idx] or pinyin(ch, style=Style.TONE)[0][0] for idx, ch in hanzi_chars
    ]
    return " ".join(fallback_pys), "fallback"


def normalize_item(
    raw: dict[str, Any],
    mode: str,
    bank_id: str,
    item_idx: int,
    stats: dict[str, Any],
) -> dict[str, Any] | None:
    """Normalize a single raw item matching vscode-ext/src/wordbanks.ts."""
    tokens: list[dict[str, str]] = []

    raw_tokens = raw.get("tokens")
    raw_text = raw.get("text")

    if isinstance(raw_tokens, list) and len(raw_tokens) > 0:
        for t in raw_tokens:
            if not isinstance(t, dict):
                continue
            display = t.get("display")
            if not isinstance(display, str) or len(display) == 0:
                continue
            raw_keys = t.get("keys")
            if isinstance(raw_keys, str) and len(raw_keys) > 0:
                keys = raw_keys
            else:
                keys = "".join(map_zh_punctuation(ch) for ch in display)

            kind = t.get("kind")
            if kind not in ("zh", "en", "num", "punct", "space"):
                if display == " ":
                    kind = "space"
                elif has_hanzi(display):
                    kind = "zh"
                elif DIGITS_RE.fullmatch(display):
                    kind = "num"
                elif len(display) == 1 and not ASCII_ALNUM_RE.search(display):
                    kind = "punct"
                else:
                    kind = "zh" if mode == "zh" else "en"

            tokens.append({"display": display, "keys": keys, "kind": kind})
    elif isinstance(raw_text, str) and len(raw_text) > 0:
        for part in SPACE_SPLIT_RE.split(raw_text):
            if not part:
                continue
            if SPACE_RUN_RE.fullmatch(part):
                for _ in part:
                    tokens.append({"display": " ", "keys": " ", "kind": "space"})
            else:
                mapped = "".join(map_zh_punctuation(ch) for ch in part)
                if DIGITS_RE.fullmatch(part):
                    kind = "num"
                elif PUNCT_ONLY_RE.fullmatch(mapped):
                    kind = "punct"
                else:
                    kind = "en"
                tokens.append({"display": part, "keys": mapped, "kind": kind})

    if not tokens:
        return None

    prompt_text = "".join(t["display"] for t in tokens)
    target_text = "".join(t["keys"] for t in tokens)
    hanzi_count = sum(1 for ch in prompt_text if is_hanzi(ch))

    if hanzi_count > 0:
        ctx_pinyin = build_context_pinyin(prompt_text)
        offset = 0
        for t in tokens:
            display = t["display"]
            tok_len = len(display)
            if t["kind"] == "zh" and has_hanzi(display):
                if tok_len == 1:
                    py, tag = resolve_char_pinyin(display, t["keys"], ctx_pinyin[offset])
                else:
                    py, tag = resolve_multi_char_pinyin(
                        display,
                        t["keys"],
                        ctx_pinyin[offset : offset + tok_len],
                    )
                t["pinyin"] = py
                stats["zh_tokens"] += 1
                if tag == "het":
                    stats["het_fixes"] += 1
                elif tag == "fallback":
                    stats["fallbacks"].append(
                        (bank_id, item_idx, display, t["keys"], py, prompt_text)
                    )
            offset += tok_len

    return {
        "tokens": tokens,
        "promptText": prompt_text,
        "targetText": target_text,
        "hanziCount": hanzi_count,
    }


def build_all_banks() -> tuple[dict[str, dict[str, Any]], dict[str, Any]]:
    """Read & normalize all 16 source wordbanks without mutating disk."""
    if not SRC_DIR.is_dir():
        raise FileNotFoundError(f"Source directory not found: {SRC_DIR}")

    src_files = {p.stem: p for p in sorted(SRC_DIR.glob("*.json"))}
    missing = [bank_id for bank_id in EXPECTED_BANKS if bank_id not in src_files]
    extra = sorted(set(src_files.keys()) - set(EXPECTED_BANKS))
    if missing or extra:
        raise ValidationError(f"Source bank mismatch: missing={missing}, extra={extra}")

    stats: dict[str, Any] = {
        "zh_tokens": 0,
        "het_fixes": 0,
        "fallbacks": [],
    }
    banks: dict[str, dict[str, Any]] = {}
    errors: list[str] = []

    for bank_id in EXPECTED_BANKS:
        src_path = src_files[bank_id]
        raw_bank = json.loads(src_path.read_text(encoding="utf-8"))
        out_id = str(raw_bank.get("id", "")).strip()
        out_name = str(raw_bank.get("name", "")).strip()
        out_mode = raw_bank.get("mode")
        if out_id != bank_id:
            errors.append(f"{src_path.name}: id {out_id!r} != filename stem {bank_id!r}")
        if not out_name:
            errors.append(f"{src_path.name}: empty bank name")
        if out_mode not in ("zh", "en", "mixed"):
            errors.append(f"{src_path.name}: invalid mode {out_mode!r}")
            continue

        raw_items = raw_bank.get("items")
        if not isinstance(raw_items, list) or not raw_items:
            errors.append(f"{src_path.name}: items must be a non-empty list")
            continue

        items: list[dict[str, Any]] = []
        for idx, raw_item in enumerate(raw_items):
            if not isinstance(raw_item, dict):
                errors.append(f"{bank_id}#{idx}: item is not an object")
                continue
            norm = normalize_item(raw_item, out_mode, out_id, idx, stats)
            if norm is None:
                errors.append(f"{bank_id}#{idx}: normalized to empty")
                continue
            items.append(norm)

        banks[bank_id] = {
            "id": out_id,
            "name": out_name,
            "mode": out_mode,
            "items": items,
        }

    if errors:
        raise ValidationError("Source load errors:\n  " + "\n  ".join(errors))

    return banks, stats


def validate_banks(
    banks: dict[str, dict[str, Any]],
    stats: dict[str, Any],
) -> tuple[dict[str, list[tuple[str, str, tuple[str, ...]]]], dict[str, int]]:
    """Validate all schema, character, pinyin, length, duplicate, and bank invariants."""
    errors: list[str] = []
    neutral_without_mark: dict[str, int] = {}
    spot_results: dict[str, list[tuple[str, str, tuple[str, ...]]]] = {
        phrase: [] for phrase in SPOT_CHECKS
    }

    for bank_id, idx, ch, key, py, prompt in stats["fallbacks"]:
        errors.append(
            f"[{bank_id}#{idx}] source key typo/mismatch: {ch!r} keys={key!r} "
            f"(ctx pinyin={py!r}) in {prompt!r}"
        )

    global_prompts: dict[str, str] = {}
    global_targets: dict[str, str] = {}

    for bank_id in EXPECTED_BANKS:
        data = banks[bank_id]
        mode = data["mode"]
        items = data["items"]
        seen_prompts: dict[str, int] = {}
        seen_targets: dict[str, int] = {}
        bank_chars: set[str] = set()

        for idx, item in enumerate(items):
            tokens = item["tokens"]
            prompt = item["promptText"]
            target = item["targetText"]
            loc = f"{bank_id}#{idx}"

            if not tokens:
                errors.append(f"{loc}: empty tokens")
                continue
            if prompt != "".join(t["display"] for t in tokens):
                errors.append(f"{loc}: promptText != joined token displays")
            if target != "".join(t["keys"] for t in tokens):
                errors.append(f"{loc}: targetText != joined token keys")
            if not ASCII_PRINTABLE_RE.fullmatch(target):
                errors.append(f"{loc}: non-ASCII targetText {target!r}")
            if target != target.strip() or prompt != prompt.strip():
                errors.append(f"{loc}: leading/trailing whitespace in {prompt!r}")
            if "  " in target or "  " in prompt:
                errors.append(f"{loc}: consecutive spaces in {prompt!r}")
            for ch in prompt:
                if ord(ch) < 0x20 or ch in FORBIDDEN_PROMPT_CHARS:
                    errors.append(f"{loc}: forbidden char U+{ord(ch):04X} in prompt")
            if item["hanziCount"] != sum(1 for ch in prompt if is_hanzi(ch)):
                errors.append(f"{loc}: hanziCount mismatch")

            if len(tokens) > MAX_PROMPT_SLOTS:
                errors.append(f"{loc}: token count {len(tokens)} > {MAX_PROMPT_SLOTS}")
            if len(target) > MAX_TARGET_CHARS:
                errors.append(
                    f"{loc}: targetText length {len(target)} > {MAX_TARGET_CHARS}: {target!r}"
                )
            vw = vscode_layout_width(tokens)
            if vw > MAX_VSCODE_DISPLAY_CH:
                errors.append(f"{loc}: VS Code width {vw}ch > {MAX_VSCODE_DISPLAY_CH}ch")

            if prompt in seen_prompts:
                errors.append(f"{loc}: duplicate promptText (first at #{seen_prompts[prompt]})")
            else:
                seen_prompts[prompt] = idx
            if target in seen_targets:
                errors.append(f"{loc}: duplicate targetText (first at #{seen_targets[target]})")
            else:
                seen_targets[target] = idx

            if prompt in global_prompts:
                errors.append(
                    f"{loc}: cross-bank duplicate promptText with {global_prompts[prompt]}: {prompt!r}"
                )
            else:
                global_prompts[prompt] = loc
            if target in global_targets:
                errors.append(
                    f"{loc}: cross-bank duplicate targetText with {global_targets[target]}: {target!r}"
                )
            else:
                global_targets[target] = loc

            if mode == "zh" and any(t["kind"] == "space" for t in tokens):
                errors.append(f"{loc}: zh bank item must not contain space tokens")

            bank_chars.update(ch for ch in target if ch != " ")

            for ti, tok in enumerate(tokens):
                kind = tok["kind"]
                disp = tok["display"]
                keys = tok["keys"]
                if kind not in ("zh", "en", "num", "punct", "space"):
                    errors.append(f"{loc}[{ti}]: invalid token kind {kind!r}")
                if not disp:
                    errors.append(f"{loc}[{ti}]: empty token display")
                if not ASCII_PRINTABLE_RE.fullmatch(keys):
                    errors.append(f"{loc}[{ti}]: non-ASCII token keys {keys!r}")

                tok_has_hanzi = has_hanzi(disp)
                if tok_has_hanzi and kind != "zh":
                    errors.append(f"{loc}[{ti}]: Hanzi token has non-zh kind {kind!r}")
                if kind == "zh" and not tok_has_hanzi:
                    errors.append(f"{loc}[{ti}]: zh token lacks Hanzi: {disp!r}")

                if kind == "zh" and tok_has_hanzi:
                    py = tok.get("pinyin", "")
                    if not isinstance(py, str) or not py.strip():
                        errors.append(f"{loc}[{ti}]: missing pinyin on {tok!r}")
                    else:
                        if keys != keys.lower():
                            errors.append(f"{loc}[{ti}]: uppercase keys {keys!r} in zh token")
                        compact_nfc = unicodedata.normalize("NFC", py).replace(" ", "")
                        if len(compact_nfc) != len(keys):
                            errors.append(
                                f"{loc}[{ti}]: TypingCanvas alignment length mismatch "
                                f"disp={disp!r} keys={keys!r}({len(keys)}) "
                                f"pinyin={py!r}({len(compact_nfc)})"
                            )
                        if keys.lower() not in to_ascii_variants(py.replace(" ", "")):
                            errors.append(
                                f"{loc}[{ti}]: keys {keys!r} does not match pinyin {py!r}"
                            )
                        if len(disp) > 1:
                            syls = unicodedata.normalize("NFC", py).strip().split()
                            if len(syls) != len(disp):
                                errors.append(
                                    f"{loc}[{ti}]: multi-char Hanzi syllable count mismatch"
                                )
                        if not has_tone_mark(py):
                            neutral_without_mark[py] = neutral_without_mark.get(py, 0) + 1

            # Specialized per-item constraints
            if bank_id == "num-pure":
                if not all(ch.isdigit() or ch == " " for ch in target):
                    errors.append(f"{loc}: num-pure contains non-digit: {target!r}")
                if any(t["kind"] not in ("num", "space") for t in tokens):
                    errors.append(f"{loc}: num-pure has non-num token kind")
            elif bank_id == "sym-pure":
                if not all(ch == " " or ch in ALL_32_ASCII_SYMBOLS for ch in target):
                    errors.append(f"{loc}: sym-pure contains non-symbol: {target!r}")
                if any(t["kind"] not in ("punct", "space") for t in tokens):
                    errors.append(f"{loc}: sym-pure has non-punct token kind")
            elif bank_id == "right-shift":
                bad = sorted(set(target) & LEFT_SHIFT_KEYS)
                if bad:
                    errors.append(
                        f"{loc}: right-shift contaminated with Left-Shift keys {bad}: {target!r}"
                    )
            elif bank_id == "left-shift":
                bad = sorted(set(target) & RIGHT_SHIFT_KEYS)
                if bad:
                    errors.append(
                        f"{loc}: left-shift contaminated with Right-Shift keys {bad}: {target!r}"
                    )

            # Check ALL occurrences of every polyphonic/tone spot-check phrase
            for phrase, expected_choices in SPOT_CHECKS.items():
                search_from = 0
                while True:
                    char_start = prompt.find(phrase, search_from)
                    if char_start == -1:
                        break
                    pos = 0
                    matched_pys: list[str] = []
                    for tok in tokens:
                        d = tok["display"]
                        tok_len = len(d)
                        if pos + tok_len > char_start and pos < char_start + len(phrase):
                            raw_py = tok.get("pinyin", "")
                            if tok_len > 1 and raw_py:
                                syls = raw_py.split()
                                hanzi_offsets = [ci for ci, ch in enumerate(d) if is_hanzi(ch)]
                                if len(syls) == len(hanzi_offsets):
                                    py_by_offset = dict(zip(hanzi_offsets, syls))
                                    for ci in range(tok_len):
                                        if char_start <= pos + ci < char_start + len(phrase):
                                            matched_pys.append(py_by_offset.get(ci, ""))
                                elif len(syls) == tok_len:
                                    for ci in range(tok_len):
                                        if char_start <= pos + ci < char_start + len(phrase):
                                            matched_pys.append(syls[ci])
                                else:
                                    matched_pys.append(raw_py)
                            else:
                                matched_pys.append(raw_py)
                        pos += tok_len
                    actual = tuple(matched_pys)
                    spot_results[phrase].append((loc, prompt, actual))
                    if len(actual) != len(expected_choices):
                        errors.append(
                            f"{loc}: spot-check length mismatch for {phrase!r}: {actual}"
                        )
                    else:
                        for act, allowed in zip(actual, expected_choices):
                            if act not in allowed:
                                errors.append(
                                    f"{loc}: spot-check failed for {phrase!r}: "
                                    f"got {actual}, expected {expected_choices}"
                                )
                                break
                    search_from = char_start + 1

        # Specialized bank-wide coverage constraints
        if bank_id == "num-pure":
            missing_digits = sorted(set("0123456789") - bank_chars)
            if missing_digits:
                errors.append(f"num-pure: missing digits {missing_digits}")
        elif bank_id == "sym-pure":
            missing_syms = sorted(ALL_32_ASCII_SYMBOLS - bank_chars)
            if missing_syms:
                errors.append(f"sym-pure: missing ASCII symbols {missing_syms}")
        elif bank_id == "pinky-symbols":
            missing_pinky = sorted(RIGHT_PINKY_SYMBOLS - bank_chars)
            if missing_pinky:
                errors.append(f"pinky-symbols: missing right-pinky symbols {missing_pinky}")
        elif bank_id == "right-shift":
            missing_rs = sorted(RIGHT_SHIFT_KEYS - bank_chars)
            if missing_rs:
                errors.append(f"right-shift: missing Right-Shift keys {missing_rs}")
        elif bank_id == "left-shift":
            missing_ls = sorted(LEFT_SHIFT_KEYS - bank_chars)
            if missing_ls:
                errors.append(f"left-shift: missing Left-Shift keys {missing_ls}")

    for phrase, hits in spot_results.items():
        if not hits:
            errors.append(f"spot-check phrase not found in any bank: {phrase!r}")

    if errors:
        preview = "\n  ".join(errors[:40])
        suffix = f"\n  ... and {len(errors) - 40} more" if len(errors) > 40 else ""
        raise ValidationError(f"Validation failed ({len(errors)} error(s)):\n  {preview}{suffix}")

    return spot_results, neutral_without_mark


def atomic_write_utf8(dst_path: Path, payload: str) -> bool:
    """Write UTF-8 LF payload atomically only if content changed. Returns True if written."""
    encoded = payload.encode("utf-8")
    if dst_path.is_file() and dst_path.read_bytes() == encoded:
        return False
    tmp_path = dst_path.with_name(f".{dst_path.name}.tmp")
    with tmp_path.open("w", encoding="utf-8", newline="\n") as fh:
        fh.write(payload)
    os.replace(tmp_path, dst_path)
    return True


def sync_or_check(check_only: bool, quiet: bool) -> None:
    banks, stats = build_all_banks()
    spot_results, neutral_without_mark = validate_banks(banks, stats)

    serialized: dict[str, str] = {
        bank_id: json.dumps(banks[bank_id], ensure_ascii=False, separators=(",", ":"))
        for bank_id in EXPECTED_BANKS
    }

    if check_only:
        if not DST_DIR.is_dir():
            raise ValidationError(f"Destination directory not found: {DST_DIR}")
        dst_files = {p.stem: p for p in sorted(DST_DIR.glob("*.json"))}
        stale = sorted(set(dst_files.keys()) - set(EXPECTED_BANKS))
        drift: list[str] = []
        if stale:
            drift.append(f"stale output files in {DST_DIR}: {stale}")
        for bank_id in EXPECTED_BANKS:
            dst_path = DST_DIR / f"{bank_id}.json"
            if not dst_path.is_file():
                drift.append(f"missing output file: {dst_path.name}")
                continue
            expected_bytes = serialized[bank_id].encode("utf-8")
            actual_bytes = dst_path.read_bytes()
            if actual_bytes != expected_bytes:
                drift.append(
                    f"out-of-sync: {dst_path.name} "
                    f"(actual={len(actual_bytes)}B, expected={len(expected_bytes)}B)"
                )
        if drift:
            raise ValidationError(
                "Parity check failed (re-run without --check to sync):\n  "
                + "\n  ".join(drift)
            )
        total_items = sum(len(b["items"]) for b in banks.values())
        total_bytes = sum(len(p.encode("utf-8")) for p in serialized.values())
        print(
            f"OK: --check passed (files={len(EXPECTED_BANKS)}, items={total_items}, "
            f"bytes={total_bytes} [{total_bytes / 1024:.1f} KiB], "
            f"zh_tokens={stats['zh_tokens']}, het_fixes={stats['het_fixes']}, "
            f"spot_checks={len(spot_results)}/{len(SPOT_CHECKS)}, fallbacks=0)"
        )
        return

    DST_DIR.mkdir(parents=True, exist_ok=True)
    stale_paths = [p for p in sorted(DST_DIR.glob("*.json")) if p.stem not in EXPECTED_BANKS]
    if stale_paths:
        raise ValidationError(
            "Unexpected stale JSON files in destination directory: "
            + ", ".join(p.name for p in stale_paths)
        )

    total_items = 0
    total_bytes = 0
    written_count = 0
    for bank_id in EXPECTED_BANKS:
        dst_path = DST_DIR / f"{bank_id}.json"
        payload = serialized[bank_id]
        changed = atomic_write_utf8(dst_path, payload)
        if changed:
            written_count += 1
        size = dst_path.stat().st_size
        count = len(banks[bank_id]["items"])
        total_bytes += size
        total_items += count
        if not quiet:
            status = "wrote" if changed else "unchanged"
            print(f"  {status:<9} {dst_path.name:<22} items={count:>4}  bytes={size:>7}")

    # Re-read written files to guarantee byte-for-byte disk parity
    for bank_id in EXPECTED_BANKS:
        dst_path = DST_DIR / f"{bank_id}.json"
        if dst_path.read_bytes() != serialized[bank_id].encode("utf-8"):
            raise ValidationError(f"Post-write verification failed for {dst_path.name}")

    print(
        f"\nSummary: files={len(EXPECTED_BANKS)} (written={written_count}, "
        f"unchanged={len(EXPECTED_BANKS) - written_count}), "
        f"total_items={total_items}, total_bytes={total_bytes} ({total_bytes / 1024:.1f} KiB)"
    )
    print(
        f"Pinyin stats: zh_tokens={stats['zh_tokens']}, "
        f"heteronym_fixes={stats['het_fixes']}, fallbacks=0"
    )
    if not quiet:
        print(f"\nPolyphonic & tone spot-checks ({len(spot_results)} phrases):")
        for phrase, hits in spot_results.items():
            sample = hits[0]
            print(
                f"  {phrase:<5} ({len(hits):>2} hits) "
                f"e.g. [{sample[0]}] -> {' '.join(sample[2])}"
            )
        print(f"\nNeutral-tone pinyin tokens: {sum(neutral_without_mark.values())} across {len(neutral_without_mark)} readings")


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Validate vscode-ext wordbanks and sync normalized JSON to monitor-app."
    )
    parser.add_argument(
        "--check",
        "--verify",
        action="store_true",
        dest="check",
        help="Read-only validation and byte-for-byte parity check (exits non-zero on drift).",
    )
    parser.add_argument(
        "-q",
        "--quiet",
        action="store_true",
        help="Print only the summary line.",
    )
    return parser.parse_args(argv)


if __name__ == "__main__":
    args = parse_args()
    try:
        sync_or_check(check_only=args.check, quiet=args.quiet)
    except (OSError, ValueError, ValidationError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        sys.exit(1)
