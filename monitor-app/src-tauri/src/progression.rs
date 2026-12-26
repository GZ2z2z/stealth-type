use crate::db::AppDb;
use crate::stats::{compute_streak, date_string_from_ts, get_settings, local_date_start_ms};
use crate::wordbanks::{self, WordbankItem};
use chrono::{DateTime, Datelike, Duration, Local, NaiveDate, Timelike};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::Path;
use uuid::Uuid;

const BUILTIN_16_BANKS: [&str; 16] = [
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
];

const SPECIAL_DRILL_BANKS: [&str; 7] = [
    "weak-drill",
    "num-pure",
    "sym-pure",
    "num-ladder",
    "pinky-symbols",
    "right-shift",
    "left-shift",
];

const ZH_BANKS: [&str; 4] = ["zh-common", "zh-words", "zh-literature", "zh-tech"];
const EN_BANKS: [&str; 3] = ["en-common", "en-words", "en-tech"];
const MAIN_9_FINGERS: [&str; 9] = ["左1", "左2", "左3", "左4", "右1", "右2", "右3", "右4", "右5"];

const CHECKIN_REWARDS: [(i64, i64); 7] = [
    (60, 20),
    (80, 25),
    (100, 30),
    (120, 40),
    (140, 50),
    (160, 60),
    (300, 150),
];

struct ExamSpec {
    bank_ids: &'static [&'static str],
    min_cpm: f64,
    min_accuracy: f64,
    xp_reward: i64,
    coin_reward: i64,
    description: &'static str,
}

struct TierDef {
    id: &'static str,
    name: &'static str,
    title: &'static str,
    min_rp: i64,
    has_divisions: bool,
    color_token: &'static str,
    exam: Option<ExamSpec>,
}

const SILVER_BANKS: &[&str] = &["zh-common", "en-words", "num-pure", "punct-zh-en"];
const GOLD_BANKS: &[&str] = &[
    "zh-words",
    "en-common",
    "num-ladder",
    "pinky-symbols",
    "punct-zh-en",
];
const PLATINUM_BANKS: &[&str] = &[
    "zh-common",
    "en-tech",
    "right-shift",
    "left-shift",
    "numbers-symbols",
    "mixed-all",
];
const DIAMOND_BANKS: &[&str] = &[
    "zh-tech",
    "en-common",
    "zh-literature",
    "sym-pure",
    "punct-zh-en",
    "mixed-all",
];
const MASTER_BANKS: &[&str] = &[
    "zh-tech",
    "en-tech",
    "num-pure",
    "sym-pure",
    "right-shift",
    "left-shift",
    "zh-literature",
    "mixed-all",
];
const GRANDMASTER_BANKS: &[&str] = &[
    "zh-literature",
    "en-tech",
    "pinky-symbols",
    "num-ladder",
    "right-shift",
    "left-shift",
    "numbers-symbols",
    "mixed-all",
];
const CHALLENGER_BANKS: &[&str] = &[
    "zh-tech",
    "en-tech",
    "zh-literature",
    "en-common",
    "num-pure",
    "sym-pure",
    "right-shift",
    "left-shift",
    "numbers-symbols",
    "mixed-all",
];

const RANK_TIERS: [TierDef; 8] = [
    TierDef {
        id: "bronze",
        name: "青铜",
        title: "键海启程",
        min_rp: 0,
        has_divisions: true,
        color_token: "tier-bronze",
        exam: None,
    },
    TierDef {
        id: "silver",
        name: "白银",
        title: "盲打初成",
        min_rp: 10_000,
        has_divisions: true,
        color_token: "tier-silver",
        exam: Some(ExamSpec {
            bank_ids: SILVER_BANKS,
            min_cpm: 100.0,
            min_accuracy: 0.88,
            xp_reward: 180,
            coin_reward: 80,
            description: "4 行综合考核（中英、纯数字、标点）· 均速 ≥ 100 CPM 且一次准确率 ≥ 88%",
        }),
    },
    TierDef {
        id: "gold",
        name: "黄金",
        title: "十指律动",
        min_rp: 30_000,
        has_divisions: true,
        color_token: "tier-gold",
        exam: Some(ExamSpec {
            bank_ids: GOLD_BANKS,
            min_cpm: 140.0,
            min_accuracy: 0.91,
            xp_reward: 260,
            coin_reward: 120,
            description: "5 行综合考核（中英、数字回弹、小指符号、标点）· 均速 ≥ 140 CPM 且一次准确率 ≥ 91%",
        }),
    },
    TierDef {
        id: "platinum",
        name: "铂金",
        title: "全域行者",
        min_rp: 65_000,
        has_divisions: true,
        color_token: "tier-platinum",
        exam: Some(ExamSpec {
            bank_ids: PLATINUM_BANKS,
            min_cpm: 190.0,
            min_accuracy: 0.93,
            xp_reward: 360,
            coin_reward: 160,
            description: "6 行全区考核（中英编程、左右 Shift、数符、混打）· 均速 ≥ 190 CPM 且一次准确率 ≥ 93%",
        }),
    },
    TierDef {
        id: "diamond",
        name: "钻石",
        title: "稳健熟手",
        min_rp: 120_000,
        has_divisions: true,
        color_token: "tier-diamond",
        exam: Some(ExamSpec {
            bank_ids: DIAMOND_BANKS,
            min_cpm: 250.0,
            min_accuracy: 0.945,
            xp_reward: 500,
            coin_reward: 220,
            description: "6 行日常综合考核（约 50 WPM）· 均速 ≥ 250 CPM 且一次准确率 ≥ 94.5%",
        }),
    },
    TierDef {
        id: "master",
        name: "大师",
        title: "疾风高手",
        min_rp: 210_000,
        has_divisions: true,
        color_token: "tier-master",
        exam: Some(ExamSpec {
            bank_ids: MASTER_BANKS,
            min_cpm: 330.0,
            min_accuracy: 0.96,
            xp_reward: 750,
            coin_reward: 320,
            description: "8 行高速全维考核（约 66 WPM 疾风标准）· 均速 ≥ 330 CPM 且一次准确率 ≥ 96%",
        }),
    },
    TierDef {
        id: "grandmaster",
        name: "宗师",
        title: "无影宗师",
        min_rp: 340_000,
        has_divisions: true,
        color_token: "tier-grandmaster",
        exam: Some(ExamSpec {
            bank_ids: GRANDMASTER_BANKS,
            min_cpm: 430.0,
            min_accuracy: 0.97,
            xp_reward: 1_200,
            coin_reward: 500,
            description: "8 行专家级全能考核（约 86 WPM）· 均速 ≥ 430 CPM 且一次准确率 ≥ 97%",
        }),
    },
    TierDef {
        id: "challenger",
        name: "王者",
        title: "键道王者",
        min_rp: 520_000,
        has_divisions: false,
        color_token: "tier-challenger",
        exam: Some(ExamSpec {
            bank_ids: CHALLENGER_BANKS,
            min_cpm: 560.0,
            min_accuracy: 0.98,
            xp_reward: 2_500,
            coin_reward: 1_000,
            description: "10 行巅峰大满贯考核（约 112 WPM 顶尖水准）· 均速 ≥ 560 CPM 且一次准确率 ≥ 98%",
        }),
    },
];

fn exam_bank_label(bank_id: &str) -> &'static str {
    match bank_id {
        "num-pure" => "纯数字",
        "sym-pure" => "纯符号",
        "num-ladder" => "数字回弹",
        "pinky-symbols" => "右小指符号",
        "right-shift" => "右 Shift",
        "left-shift" => "左 Shift",
        "zh-common" => "中文常用",
        "zh-words" => "中文高频词",
        "zh-literature" => "诗词成语",
        "zh-tech" => "中文技术",
        "en-common" => "英文常用",
        "en-words" => "英文高频词",
        "en-tech" => "英文编程",
        "punct-zh-en" => "标点符号",
        "numbers-symbols" => "数字与符号",
        "mixed-all" => "综合混打",
        "weak-drill" => "强化弱项",
        _ => "自定义词库",
    }
}

struct RewardCatalogEntry {
    id: &'static str,
    category: &'static str,
    rarity: &'static str,
    name: &'static str,
    description: &'static str,
    cost_coins: i64,
    preview_token: &'static str,
    repeatable: bool,
    // Reserved future extension hooks (kept None / defaults for now)
    unlock_requirement: Option<&'static str>,
    series_tag: Option<&'static str>,
    badge_text: Option<&'static str>,
    sort_order: i32,
    is_limited: bool,
    is_active: bool,
}

const REWARD_CATALOG: [RewardCatalogEntry; 43] = [
    // key_effect (9)
    RewardCatalogEntry { id: "none", category: "key_effect", rarity: "common", name: "极简纯净", description: "无额外粒子覆盖，专注纯粹的机械键帽下压与回弹反馈", cost_coins: 0, preview_token: "none", repeatable: false, unlock_requirement: None, series_tag: Some("starter"), badge_text: None, sort_order: 10, is_limited: false, is_active: true },
    RewardCatalogEntry { id: "aqua_ripple", category: "key_effect", rarity: "rare", name: "清泉水波纹", description: "每次敲击绽放三层柔滑青碧水波涟漪，静谧通透", cost_coins: 550, preview_token: "aqua_ripple", repeatable: false, unlock_requirement: None, series_tag: Some("nature"), badge_text: None, sort_order: 20, is_limited: false, is_active: true },
    RewardCatalogEntry { id: "spark_firework", category: "key_effect", rarity: "epic", name: "余烬烟花", description: "炽橙与琥珀金火星自键帽四周迸射，自带微重力弧线拖尾", cost_coins: 800, preview_token: "spark_firework", repeatable: false, unlock_requirement: None, series_tag: Some("ember"), badge_text: None, sort_order: 30, is_limited: false, is_active: true },
    RewardCatalogEntry { id: "plasma_ring", category: "key_effect", rarity: "epic", name: "霓虹冲击波", description: "高能双色能量冲击环叠加星芒闪烁，高速连击极具张力", cost_coins: 960, preview_token: "plasma_ring", repeatable: false, unlock_requirement: None, series_tag: Some("cyber"), badge_text: None, sort_order: 40, is_limited: false, is_active: true },
    RewardCatalogEntry { id: "sakura_petals", category: "key_effect", rarity: "epic", name: "落樱微风", description: "半透明樱瓣随每次落键轻盈旋舞飘散，浪漫灵动", cost_coins: 1200, preview_token: "sakura_petals", repeatable: false, unlock_requirement: None, series_tag: Some("sakura"), badge_text: None, sort_order: 50, is_limited: false, is_active: true },
    RewardCatalogEntry { id: "cyber_matrix", category: "key_effect", rarity: "legendary", name: "代码光粒", description: "赛博青绿像素光粒与上升流光线条自键位升腾", cost_coins: 1600, preview_token: "cyber_matrix", repeatable: false, unlock_requirement: None, series_tag: Some("cyber"), badge_text: Some("典藏"), sort_order: 60, is_limited: false, is_active: true },
    RewardCatalogEntry { id: "starlight_burst", category: "key_effect", rarity: "legendary", name: "星河碎屑", description: "金蓝微星与流光闪烁散落，静谧绚烂", cost_coins: 1800, preview_token: "starlight_burst", repeatable: false, unlock_requirement: None, series_tag: Some("cosmos"), badge_text: Some("典藏"), sort_order: 70, is_limited: false, is_active: true },
    RewardCatalogEntry { id: "ink_splash", category: "key_effect", rarity: "legendary", name: "水墨晕染", description: "东方淡墨宣纸涟漪与飞墨水滴扩散", cost_coins: 1900, preview_token: "ink_splash", repeatable: false, unlock_requirement: None, series_tag: Some("oriental"), badge_text: Some("典藏"), sort_order: 80, is_limited: false, is_active: true },
    RewardCatalogEntry { id: "lightning_arc", category: "key_effect", rarity: "legendary", name: "紫电雷弧", description: "锐利紫青折线电弧瞬时划过键帽，极客张力十足", cost_coins: 2400, preview_token: "lightning_arc", repeatable: false, unlock_requirement: None, series_tag: Some("storm"), badge_text: Some("限定"), sort_order: 90, is_limited: false, is_active: true },
    // hand_material (7)
    RewardCatalogEntry { id: "frost", category: "hand_material", rarity: "common", name: "默认霜白", description: "柔和半透明磨砂玻璃手部材质，适配浅色与深色工作室", cost_coins: 0, preview_token: "frost", repeatable: false, unlock_requirement: None, series_tag: Some("starter"), badge_text: None, sort_order: 110, is_limited: false, is_active: true },
    RewardCatalogEntry { id: "aurora", category: "hand_material", rarity: "rare", name: "极光青璃", description: "冷调青碧琉璃折射材质，自带精准青色边缘菲涅尔高光", cost_coins: 480, preview_token: "aurora", repeatable: false, unlock_requirement: None, series_tag: Some("nature"), badge_text: None, sort_order: 120, is_limited: false, is_active: true },
    RewardCatalogEntry { id: "jade_glass", category: "hand_material", rarity: "epic", name: "温润翡翠", description: "清透玉质翠绿半透玻璃与柔润白边高光", cost_coins: 820, preview_token: "jade_glass", repeatable: false, unlock_requirement: None, series_tag: Some("oriental"), badge_text: None, sort_order: 130, is_limited: false, is_active: true },
    RewardCatalogEntry { id: "ember", category: "hand_material", rarity: "epic", name: "熔岩炽橙", description: "暖阳琥珀熏玻璃质感，击键时透出炽热余烬光泽", cost_coins: 980, preview_token: "ember", repeatable: false, unlock_requirement: None, series_tag: Some("ember"), badge_text: None, sort_order: 140, is_limited: false, is_active: true },
    RewardCatalogEntry { id: "rose_quartz", category: "hand_material", rarity: "epic", name: "绯樱粉晶", description: "浪漫玫瑰晶石质感与珠光樱粉菲涅尔边", cost_coins: 1150, preview_token: "rose_quartz", repeatable: false, unlock_requirement: None, series_tag: Some("sakura"), badge_text: None, sort_order: 150, is_limited: false, is_active: true },
    RewardCatalogEntry { id: "obsidian_gold", category: "hand_material", rarity: "legendary", name: "曜石流金", description: "深邃黑曜烟熏玻璃搭配香槟金轮廓反光", cost_coins: 2000, preview_token: "obsidian_gold", repeatable: false, unlock_requirement: None, series_tag: Some("royal"), badge_text: Some("典藏"), sort_order: 160, is_limited: false, is_active: true },
    RewardCatalogEntry { id: "cobalt_neon", category: "hand_material", rarity: "legendary", name: "钴蓝全息", description: "深海电光蓝全息镀膜与冰青锐利轮廓", cost_coins: 2200, preview_token: "cobalt_neon", repeatable: false, unlock_requirement: None, series_tag: Some("cyber"), badge_text: Some("典藏"), sort_order: 170, is_limited: false, is_active: true },
    // desk_theme (7)
    RewardCatalogEntry { id: "porcelain", category: "desk_theme", rarity: "common", name: "默认日光瓷白", description: "温润白瓷桌面与精雕点阵纹理，清透耐看", cost_coins: 0, preview_token: "porcelain", repeatable: false, unlock_requirement: None, series_tag: Some("starter"), badge_text: None, sort_order: 210, is_limited: false, is_active: true },
    RewardCatalogEntry { id: "matcha", category: "desk_theme", rarity: "rare", name: "静谧抹茶", description: "低饱和静谧茶绿桌面氛围，长时间盲打更护眼", cost_coins: 400, preview_token: "matcha", repeatable: false, unlock_requirement: None, series_tag: Some("nature"), badge_text: None, sort_order: 220, is_limited: false, is_active: true },
    RewardCatalogEntry { id: "lavender", category: "desk_theme", rarity: "rare", name: "暮霭薰衣草", description: "淡雅雾紫柔光工作台，柔和放松", cost_coins: 450, preview_token: "lavender", repeatable: false, unlock_requirement: None, series_tag: Some("nature"), badge_text: None, sort_order: 230, is_limited: false, is_active: true },
    RewardCatalogEntry { id: "graphite", category: "desk_theme", rarity: "rare", name: "极简石墨", description: "冷灰阳极氧化铝桌垫与极简网格线条", cost_coins: 550, preview_token: "graphite", repeatable: false, unlock_requirement: None, series_tag: Some("studio"), badge_text: None, sort_order: 240, is_limited: false, is_active: true },
    RewardCatalogEntry { id: "ocean", category: "desk_theme", rarity: "epic", name: "深海蔚蓝", description: "冷静湖蓝点阵与清冽海洋气息台面", cost_coins: 880, preview_token: "ocean", repeatable: false, unlock_requirement: None, series_tag: Some("cosmos"), badge_text: None, sort_order: 250, is_limited: false, is_active: true },
    RewardCatalogEntry { id: "sakura", category: "desk_theme", rarity: "epic", name: "绯樱雾粉", description: "柔和樱霞暖粉点阵台面，搭配落樱特效绝配", cost_coins: 1050, preview_token: "sakura", repeatable: false, unlock_requirement: None, series_tag: Some("sakura"), badge_text: None, sort_order: 260, is_limited: false, is_active: true },
    RewardCatalogEntry { id: "sunset", category: "desk_theme", rarity: "epic", name: "暖阳余烬", description: "落日暖调橙金工作台光影，充满律动活力", cost_coins: 1280, preview_token: "sunset", repeatable: false, unlock_requirement: None, series_tag: Some("ember"), badge_text: None, sort_order: 270, is_limited: false, is_active: true },
    // sound_pack (12)
    RewardCatalogEntry { id: "thock", category: "sound_pack", rarity: "common", name: "深空厚轴", description: "厚润低频腔体闷响，柔和不刺耳", cost_coins: 0, preview_token: "thock", repeatable: false, unlock_requirement: None, series_tag: Some("starter"), badge_text: None, sort_order: 310, is_limited: false, is_active: true },
    RewardCatalogEntry { id: "click", category: "sound_pack", rarity: "common", name: "清脆青轴", description: "明快利落的高频段落敲击声", cost_coins: 0, preview_token: "click", repeatable: false, unlock_requirement: None, series_tag: Some("starter"), badge_text: None, sort_order: 320, is_limited: false, is_active: true },
    RewardCatalogEntry { id: "soft", category: "sound_pack", rarity: "common", name: "轻柔静音", description: "极低音量微阻尼触感音，适合夜间专注", cost_coins: 0, preview_token: "soft", repeatable: false, unlock_requirement: None, series_tag: Some("starter"), badge_text: None, sort_order: 330, is_limited: false, is_active: true },
    RewardCatalogEntry { id: "typewriter", category: "sound_pack", rarity: "rare", name: "复古打字机", description: "清亮金属敲击与清脆纸辊回响感", cost_coins: 520, preview_token: "typewriter", repeatable: false, unlock_requirement: None, series_tag: Some("retro"), badge_text: None, sort_order: 340, is_limited: false, is_active: true },
    RewardCatalogEntry { id: "marble", category: "sound_pack", rarity: "rare", name: "麻将音 HiFi", description: "清脆共鸣石子音叠加紧致下沉底噪，客制化热插拔听感", cost_coins: 600, preview_token: "marble", repeatable: false, unlock_requirement: None, series_tag: Some("hifi"), badge_text: None, sort_order: 350, is_limited: false, is_active: true },
    RewardCatalogEntry { id: "tactile", category: "sound_pack", rarity: "epic", name: "提前段落茶轴", description: "双阶段提前大段落回弹与温润触底声学合成", cost_coins: 850, preview_token: "tactile", repeatable: false, unlock_requirement: None, series_tag: Some("hifi"), badge_text: None, sort_order: 360, is_limited: false, is_active: true },
    RewardCatalogEntry { id: "creamy", category: "sound_pack", rarity: "epic", name: "糯米麻薯轴", description: "温润绵密线性闷音，顺滑饱满无杂音", cost_coins: 1000, preview_token: "creamy", repeatable: false, unlock_requirement: None, series_tag: Some("hifi"), badge_text: None, sort_order: 370, is_limited: false, is_active: true },
    RewardCatalogEntry { id: "crystal", category: "sound_pack", rarity: "legendary", name: "冰晶微光轴", description: "晶莹剔透高频泛音与清冽短促触底声", cost_coins: 1650, preview_token: "crystal", repeatable: false, unlock_requirement: None, series_tag: Some("cosmos"), badge_text: Some("典藏"), sort_order: 380, is_limited: false, is_active: true },
    RewardCatalogEntry { id: "bamboo", category: "sound_pack", rarity: "common", name: "竹林空响", description: "竹节轻叩，带一丝空心回弹", cost_coins: 0, preview_token: "bamboo", repeatable: false, unlock_requirement: None, series_tag: Some("resonance"), badge_text: Some("新声"), sort_order: 381, is_limited: false, is_active: true },
    RewardCatalogEntry { id: "bubble", category: "sound_pack", rarity: "rare", name: "深海气泡", description: "圆润水滴上扬，空格像一串气泡", cost_coins: 420, preview_token: "bubble", repeatable: false, unlock_requirement: None, series_tag: Some("resonance"), badge_text: Some("新声"), sort_order: 382, is_limited: false, is_active: true },
    RewardCatalogEntry { id: "copper", category: "sound_pack", rarity: "epic", name: "黄铜齿轮", description: "棘轮双击，尾音带金属颤动", cost_coins: 800, preview_token: "copper", repeatable: false, unlock_requirement: None, series_tag: Some("resonance"), badge_text: Some("新声"), sort_order: 383, is_limited: false, is_active: true },
    RewardCatalogEntry { id: "prism", category: "sound_pack", rarity: "legendary", name: "极光折射", description: "玻璃泛音交叠，带轻盈的磁力回弹", cost_coins: 1350, preview_token: "prism", repeatable: false, unlock_requirement: None, series_tag: Some("resonance"), badge_text: Some("新声"), sort_order: 384, is_limited: false, is_active: true },
    // rank_frame (6)
    RewardCatalogEntry { id: "default", category: "rank_frame", rarity: "common", name: "标准段位徽章", description: "经典多面体金属段位纹章边框", cost_coins: 0, preview_token: "default", repeatable: false, unlock_requirement: None, series_tag: Some("starter"), badge_text: None, sort_order: 410, is_limited: false, is_active: true },
    RewardCatalogEntry { id: "ember_ring", category: "rank_frame", rarity: "rare", name: "余烬光环", description: "炽橙光晕环绕段位徽章，彰显高能连击状态", cost_coins: 600, preview_token: "ember_ring", repeatable: false, unlock_requirement: None, series_tag: Some("ember"), badge_text: None, sort_order: 420, is_limited: false, is_active: true },
    RewardCatalogEntry { id: "frost_halo", category: "rank_frame", rarity: "epic", name: "冰霜圣环", description: "双层晶蓝雪光圆环，冷静优雅", cost_coins: 900, preview_token: "frost_halo", repeatable: false, unlock_requirement: None, series_tag: Some("cosmos"), badge_text: None, sort_order: 430, is_limited: false, is_active: true },
    RewardCatalogEntry { id: "teal_prism", category: "rank_frame", rarity: "epic", name: "青棱晶体", description: "精密切割青绿棱镜边框，随光影流转折射", cost_coins: 1100, preview_token: "teal_prism", repeatable: false, unlock_requirement: None, series_tag: Some("cyber"), badge_text: None, sort_order: 440, is_limited: false, is_active: true },
    RewardCatalogEntry { id: "obsidian_crown", category: "rank_frame", rarity: "legendary", name: "宗师鎏金冠", description: "曜石黑底与鎏金冠冕边框，宗师级荣耀象征", cost_coins: 2800, preview_token: "obsidian_crown", repeatable: false, unlock_requirement: None, series_tag: Some("royal"), badge_text: Some("典藏"), sort_order: 450, is_limited: false, is_active: true },
    RewardCatalogEntry { id: "phoenix_wings", category: "rank_frame", rarity: "legendary", name: "赤凰羽翼", description: "绯金双翼环绕段位纹章，王者风范", cost_coins: 3200, preview_token: "phoenix_wings", repeatable: false, unlock_requirement: None, series_tag: Some("royal"), badge_text: Some("至尊"), sort_order: 460, is_limited: false, is_active: true },
    // consumable (2)
    RewardCatalogEntry { id: "streak_shield", category: "consumable", rarity: "common", name: "连胜保护卡 +1", description: "漏打 1 天时在次日打卡自动抵扣，守住连续打卡记录（可重复兑换）", cost_coins: 240, preview_token: "streak_shield", repeatable: true, unlock_requirement: None, series_tag: Some("utility"), badge_text: None, sort_order: 510, is_limited: false, is_active: true },
    RewardCatalogEntry { id: "streak_shield_bundle", category: "consumable", rarity: "rare", name: "连胜保护卡 ×3 礼盒", description: "一次补充 3 张连胜保护卡，立省 70 积分（可重复兑换）", cost_coins: 650, preview_token: "streak_shield_bundle", repeatable: true, unlock_requirement: None, series_tag: Some("utility"), badge_text: Some("超值"), sort_order: 520, is_limited: false, is_active: true },
];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RankInfo {
    pub tier_id: String,
    pub tier_name: String,
    pub division: String,
    pub title: String,
    pub rp: i64,
    pub next_tier_rp: i64,
    pub progress: f64,
    pub color_token: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RankTierInfo {
    pub tier_id: String,
    pub name: String,
    pub title: String,
    pub min_rp: i64,
    pub unlocked: bool,
    pub current: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PassedRankExam {
    pub target_tier_id: String,
    pub passed_at: i64,
    pub best_cpm: f64,
    pub best_accuracy: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RankExamSummary {
    pub target_tier_id: String,
    pub target_tier_name: String,
    pub target_title: String,
    pub required_rp: i64,
    pub current_rp: i64,
    pub min_cpm: f64,
    pub min_accuracy: f64,
    pub line_count: usize,
    pub bank_ids: Vec<String>,
    pub bank_labels: Vec<String>,
    pub xp_reward: i64,
    pub coin_reward: i64,
    pub description: String,
    pub eligible: bool,
    pub blocked_by_exam: bool,
    pub passed: bool,
    pub best_cpm: Option<f64>,
    pub best_accuracy: Option<f64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RankExamSession {
    pub target_tier_id: String,
    pub target_tier_name: String,
    pub target_title: String,
    pub min_cpm: f64,
    pub min_accuracy: f64,
    pub xp_reward: i64,
    pub coin_reward: i64,
    pub description: String,
    pub bank_ids: Vec<String>,
    pub bank_labels: Vec<String>,
    pub items: Vec<WordbankItem>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RankExamSubmission {
    pub target_tier_id: String,
    pub avg_cpm: f64,
    pub accuracy: f64,
    #[serde(default)]
    pub keystroke_accuracy: f64,
    #[serde(default)]
    pub total_keystrokes: i64,
    #[serde(default)]
    pub duration_ms: i64,
    pub lines_completed: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RankExamResult {
    pub passed: bool,
    pub promoted: bool,
    pub target_tier_id: String,
    pub target_tier_name: String,
    pub target_title: String,
    pub min_cpm: f64,
    pub min_accuracy: f64,
    pub actual_cpm: f64,
    pub actual_accuracy: f64,
    pub xp_awarded: i64,
    pub coins_awarded: i64,
    pub message: String,
    pub progression: ProgressionOverview,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckinDayStatus {
    pub day: i64,
    pub label: String,
    pub xp_reward: i64,
    pub coin_reward: i64,
    pub is_bonus_chest: bool,
    pub status: String,
    pub date: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuestItem {
    pub id: String,
    pub claim_key: String,
    pub scope: String,
    pub title: String,
    pub description: String,
    pub current: i64,
    pub target: i64,
    pub unit: String,
    pub xp_reward: i64,
    pub coin_reward: i64,
    pub completed: bool,
    pub claimed: bool,
    pub target_bank_id: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MilestoneItem {
    pub id: String,
    pub claim_key: String,
    pub title: String,
    pub description: String,
    pub subtitle: String,
    pub category: String,
    pub current: i64,
    pub target: i64,
    pub unit: String,
    pub xp_reward: i64,
    pub coin_reward: i64,
    pub unlocked: bool,
    pub completed: bool,
    pub claimed: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AchievementItem {
    pub id: String,
    pub claim_key: String,
    pub category: String,
    pub rarity: String,
    pub title: String,
    pub description: String,
    pub icon: String,
    pub current: i64,
    pub target: i64,
    pub unlocked: bool,
    pub claimed: bool,
    pub xp_reward: i64,
    pub coin_reward: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RewardItem {
    pub id: String,
    pub category: String,
    pub rarity: String,
    pub name: String,
    pub description: String,
    pub cost_coins: i64,
    pub unlocked: bool,
    pub equipped: bool,
    pub repeatable: bool,
    pub preview_token: String,
    pub unlock_requirement: Option<String>,
    pub series_tag: Option<String>,
    pub badge_text: Option<String>,
    pub sort_order: i32,
    pub is_limited: bool,
    pub is_active: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct EquippedCosmetics {
    pub hand_material: String,
    pub desk_theme: String,
    pub sound_pack: String,
    pub rank_frame: String,
    pub key_effect: String,
}

impl Default for EquippedCosmetics {
    fn default() -> Self {
        Self {
            hand_material: "frost".to_string(),
            desk_theme: "porcelain".to_string(),
            sound_pack: "thock".to_string(),
            rank_frame: "default".to_string(),
            key_effect: "none".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgressionOverview {
    pub total_xp: i64,
    pub level: i64,
    pub level_xp: i64,
    pub level_next_xp: i64,
    pub coins: i64,
    pub streak_days: i64,
    pub best_streak_days: i64,
    pub streak_shields: i64,
    pub growth_started_at: i64,
    pub checked_in_today: bool,
    pub checkin_cycle_day: i64,
    pub checkin_week: Vec<CheckinDayStatus>,
    pub rank: RankInfo,
    pub rank_ladder: Vec<RankTierInfo>,
    pub next_exam: Option<RankExamSummary>,
    pub passed_exams: Vec<PassedRankExam>,
    pub daily_quests: Vec<QuestItem>,
    pub weekly_quests: Vec<QuestItem>,
    pub milestones: Vec<MilestoneItem>,
    pub achievements: Vec<AchievementItem>,
    pub rewards: Vec<RewardItem>,
    pub equipped: EquippedCosmetics,
    pub unclaimed_count: i64,
    pub unclaimed_quest_count: usize,
    pub unclaimed_milestone_count: usize,
    pub unclaimed_achievement_count: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaimResult {
    pub progression: ProgressionOverview,
    pub xp_awarded: i64,
    pub coins_awarded: i64,
    pub message: String,
}

// --- Cloud Sync Progression Contract (exact match with sync-server #64/#86) ---

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CheckinSyncRecord {
    pub date: String,
    pub claimed_at: i64,
    pub xp_awarded: i64,
    pub coins_awarded: i64,
    pub streak_day: i64,
    pub used_shield: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ClaimedRewardSyncRecord {
    pub claim_key: String,
    pub kind: String,
    pub xp_awarded: i64,
    pub coins_awarded: i64,
    pub claimed_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UnlockedItemSyncRecord {
    pub item_id: String,
    pub category: String,
    pub cost_coins: i64,
    pub unlocked_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct EquippedSlotSyncRecord {
    pub item_id: String,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub struct StreakShieldsSync {
    pub count: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct ProgressionSyncState {
    #[serde(default)]
    pub growth_started_at: i64,
    #[serde(default)]
    pub growth_coin_credit: i64,
    #[serde(default)]
    pub checkins: Vec<CheckinSyncRecord>,
    #[serde(default)]
    pub claimed_rewards: Vec<ClaimedRewardSyncRecord>,
    #[serde(default)]
    pub unlocked_items: Vec<UnlockedItemSyncRecord>,
    #[serde(default)]
    pub equipped_items: HashMap<String, EquippedSlotSyncRecord>,
    #[serde(default)]
    pub streak_shields: StreakShieldsSync,
    #[serde(default)]
    pub passed_exams: Vec<PassedRankExam>,
}

fn find_tier_index(tier_id: &str) -> Option<usize> {
    RANK_TIERS.iter().position(|t| t.id == tier_id)
}

fn compute_level(total_xp: i64) -> (i64, i64, i64) {
    let mut level = 1i64;
    let mut remaining = total_xp.max(0);
    loop {
        let needed = 250 + (level - 1) * 75;
        if remaining < needed || level >= 999 {
            return (level, remaining, needed);
        }
        remaining -= needed;
        level += 1;
    }
}

/// Dual-gate 8-tier rank computation:
/// You advance sequentially from `bronze` into tier `k` ONLY when BOTH:
/// 1) `rp >= RANK_TIERS[k].min_rp` AND
/// 2) `passed_exams` contains `RANK_TIERS[k].id`.
fn compute_rank(
    rp: i64,
    passed_exams_map: &HashMap<String, PassedRankExam>,
) -> (RankInfo, Vec<RankTierInfo>, Option<RankExamSummary>) {
    let rp = rp.max(0);
    let mut tier_idx = 0usize;
    for (idx, tier) in RANK_TIERS.iter().enumerate().skip(1) {
        if rp >= tier.min_rp && passed_exams_map.contains_key(tier.id) {
            tier_idx = idx;
        } else {
            break;
        }
    }

    let current_tier = &RANK_TIERS[tier_idx];
    let next_tier_opt = RANK_TIERS.get(tier_idx + 1);

    let (division, next_tier_rp, progress, next_exam) = if let Some(next_tier) = next_tier_opt {
        let next_passed = passed_exams_map.get(next_tier.id);
        let eligible = rp >= next_tier.min_rp;
        let blocked_by_exam = eligible && next_passed.is_none();

        let (div, prog) = if blocked_by_exam {
            let cap_div = if current_tier.has_divisions { "I" } else { "" };
            (cap_div.to_string(), 1.0)
        } else if current_tier.has_divisions {
            let span = (next_tier.min_rp - current_tier.min_rp).max(1);
            let offset = (rp - current_tier.min_rp).clamp(0, span);
            let d = if offset * 3 < span {
                "III"
            } else if offset * 3 < span * 2 {
                "II"
            } else {
                "I"
            };
            let p = ((offset as f64) / (span as f64)).clamp(0.0, 1.0);
            (d.to_string(), (p * 1000.0).round() / 1000.0)
        } else {
            (String::new(), 1.0)
        };

        let exam_summary = next_tier.exam.as_ref().map(|ex| RankExamSummary {
            target_tier_id: next_tier.id.to_string(),
            target_tier_name: next_tier.name.to_string(),
            target_title: next_tier.title.to_string(),
            required_rp: next_tier.min_rp,
            current_rp: rp,
            min_cpm: ex.min_cpm,
            min_accuracy: ex.min_accuracy,
            line_count: ex.bank_ids.len(),
            bank_ids: ex.bank_ids.iter().map(|s| (*s).to_string()).collect(),
            bank_labels: ex
                .bank_ids
                .iter()
                .map(|b| exam_bank_label(b).to_string())
                .collect(),
            xp_reward: ex.xp_reward,
            coin_reward: ex.coin_reward,
            description: ex.description.to_string(),
            eligible,
            blocked_by_exam,
            passed: next_passed.is_some(),
            best_cpm: next_passed.map(|p| p.best_cpm),
            best_accuracy: next_passed.map(|p| p.best_accuracy),
        });

        (div, next_tier.min_rp, prog, exam_summary)
    } else {
        // Pinnacle Challenger tier — no sub-division, no further exam
        (String::new(), rp.max(current_tier.min_rp), 1.0, None)
    };

    let rank = RankInfo {
        tier_id: current_tier.id.to_string(),
        tier_name: current_tier.name.to_string(),
        division,
        title: current_tier.title.to_string(),
        rp,
        next_tier_rp,
        progress,
        color_token: current_tier.color_token.to_string(),
    };

    let ladder = RANK_TIERS
        .iter()
        .enumerate()
        .map(|(idx, t)| RankTierInfo {
            tier_id: t.id.to_string(),
            name: t.name.to_string(),
            title: t.title.to_string(),
            min_rp: t.min_rp,
            unlocked: idx <= tier_idx,
            current: idx == tier_idx,
        })
        .collect();

    (rank, ladder, next_exam)
}

fn compute_best_streak(date_strings: &HashSet<String>) -> i64 {
    let mut dates: Vec<NaiveDate> = date_strings
        .iter()
        .filter_map(|s| NaiveDate::parse_from_str(s, "%Y-%m-%d").ok())
        .collect();
    if dates.is_empty() {
        return 0;
    }
    dates.sort_unstable();
    dates.dedup();
    let mut best = 1i64;
    let mut cur = 1i64;
    for pair in dates.windows(2) {
        if pair[0] + Duration::days(1) == pair[1] {
            cur += 1;
            if cur > best {
                best = cur;
            }
        } else {
            cur = 1;
        }
    }
    best
}

fn read_meta_i64(conn: &Connection, key: &str, default_val: i64) -> i64 {
    conn.query_row(
        "SELECT value FROM meta WHERE key = ?1",
        params![key],
        |r| r.get::<_, String>(0),
    )
    .optional()
    .ok()
    .flatten()
    .and_then(|v| v.parse::<i64>().ok())
    .unwrap_or(default_val)
}

fn local_hour_from_ts(ts_ms: i64) -> Option<u32> {
    if ts_ms < 0 {
        return None;
    }
    DateTime::from_timestamp_millis(ts_ms).map(|utc| utc.with_timezone(&Local).hour())
}

fn is_builtin_bank(bank_id: &str) -> bool {
    BUILTIN_16_BANKS.contains(&bank_id)
}

struct EvaluatedContext {
    overview: ProgressionOverview,
    effective_dates: HashSet<String>,
    checkins_by_date: HashMap<String, CheckinSyncRecord>,
    streak_shields: i64,
    today: NaiveDate,
}

fn evaluate_progression_in_conn(
    conn: &Connection,
    daily_goal_chars: i64,
    now: DateTime<Local>,
) -> Result<EvaluatedContext, String> {
    // Only growth has a start boundary. Analytics and the event journal remain complete.
    let start = read_meta_i64(conn, "growth_started_at", 0);
    let today = now.date_naive();
    let today_str = today.format("%Y-%m-%d").to_string();
    let today_start = local_date_start_ms(today);
    let week_monday = today - Duration::days(today.weekday().num_days_from_monday() as i64);
    let week_start = local_date_start_ms(week_monday);
    let iso = today.iso_week();
    let week_str = format!("{:04}-W{:02}", iso.year(), iso.week());

    // 1. Single-pass scan over completed lines
    let mut total_lines = 0i64;
    let mut lines_total_ks = 0i64;
    let mut high_acc_lines_96 = 0i64;
    let mut perfect_lines = 0i64;
    let mut lines_ge_98 = 0i64;
    let mut cur_perfect_run = 0i64;
    let mut max_perfect_run = 0i64;
    let mut max_line_cpm = 0.0f64;
    let mut lifetime_chars = 0i64;
    let mut lifetime_corrected = 0i64;

    let mut today_lines = 0i64;
    let mut today_line_ks = 0i64;
    let mut today_precision_lines = 0i64;
    let mut today_weak_lines = 0i64;
    let mut today_fast_180_lines = 0i64;
    let mut today_banks: HashSet<String> = HashSet::new();
    let mut week_line_ks = 0i64;
    let mut week_lines = 0i64;
    let mut week_acc_98_lines = 0i64;
    let mut week_banks: HashSet<String> = HashSet::new();
    let mut week_dates: HashSet<String> = HashSet::new();

    let mut builtin_banks_completed: HashSet<String> = HashSet::new();
    let mut all_banks_completed: HashSet<String> = HashSet::new();
    let mut zh_lines = 0i64;
    let mut en_lines = 0i64;
    let mut pinky_good_lines = 0i64;
    let mut sym_pure_good_lines = 0i64;
    let mut lshift_good_lines = 0i64;
    let mut rshift_good_lines = 0i64;
    let mut num_good_lines = 0i64;
    let mut num_ladder_good_lines = 0i64;
    let mut mixed_all_good_lines = 0i64;
    let mut weak_drill_lines = 0i64;
    let mut lines_ge_95 = 0i64;
    let mut poetry_lines = 0i64;
    let mut idiom_lines = 0i64;
    let mut quote_lines = 0i64;
    let mut dev_lines = 0i64;
    let mut benchmark_lines = 0i64;
    let mut weekend_lines = 0i64;
    let mut night_owl_lines = 0i64;
    let mut early_bird_lines = 0i64;
    let mut lunch_lines = 0i64;
    let mut evening_lines = 0i64;
    let mut lifetime_cpm_sum = 0.0f64;
    let mut lifetime_cpm_count = 0i64;

    let mut day_line_ks: HashMap<String, i64> = HashMap::new();
    let mut effective_dates: HashSet<String> = HashSet::new();

    {
        let mut stmt = conn
            .prepare(
                "SELECT ts, bank_id, char_count, total_keystrokes, corrected_count, error_count, cpm, accuracy
                 FROM lines WHERE ts >= ?1
                 ORDER BY ts ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([start], |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, i64>(2)?,
                    r.get::<_, i64>(3)?,
                    r.get::<_, i64>(4)?,
                    r.get::<_, i64>(5)?,
                    r.get::<_, f64>(6)?,
                    r.get::<_, f64>(7)?,
                ))
            })
            .map_err(|e| e.to_string())?;

        for (ts, bank_id, char_count, total_ks, corrected, errors, cpm, accuracy) in rows.flatten() {
            let chars = char_count.max(0);
            let ks = total_ks.max(chars);
            let corr = corrected.clamp(0, chars);
            let acc = accuracy.clamp(0.0, 1.0);

            total_lines += 1;
            lines_total_ks += ks;
            lifetime_chars += chars;
            lifetime_corrected += corr;
            if cpm.is_finite() && cpm > 0.0 {
                lifetime_cpm_sum += cpm;
                lifetime_cpm_count += 1;
                if cpm > max_line_cpm {
                    max_line_cpm = cpm;
                }
            }
            if acc >= 0.95 {
                lines_ge_95 += 1;
            }
            if acc >= 0.96 {
                high_acc_lines_96 += 1;
            }
            if acc >= 0.98 {
                lines_ge_98 += 1;
            }
            let is_perfect = acc >= 0.9999 && errors == 0 && corr == 0 && chars > 0;
            if is_perfect {
                perfect_lines += 1;
                cur_perfect_run += 1;
                if cur_perfect_run > max_perfect_run {
                    max_perfect_run = cur_perfect_run;
                }
            } else {
                cur_perfect_run = 0;
            }

            if !bank_id.is_empty() {
                all_banks_completed.insert(bank_id.clone());
            }
            if is_builtin_bank(&bank_id) {
                builtin_banks_completed.insert(bank_id.clone());
            }
            if ZH_BANKS.contains(&bank_id.as_str()) {
                zh_lines += 1;
            }
            if EN_BANKS.contains(&bank_id.as_str()) {
                en_lines += 1;
            }
            if bank_id == "pinky-symbols" && acc >= 0.92 {
                pinky_good_lines += 1;
            }
            if bank_id == "sym-pure" && acc >= 0.92 {
                sym_pure_good_lines += 1;
            }
            if bank_id == "left-shift" && acc >= 0.92 {
                lshift_good_lines += 1;
            }
            if bank_id == "right-shift" && acc >= 0.92 {
                rshift_good_lines += 1;
            }
            if bank_id == "num-pure" && acc >= 0.94 {
                num_good_lines += 1;
            }
            if bank_id == "num-ladder" && acc >= 0.92 {
                num_ladder_good_lines += 1;
            }
            if bank_id == "mixed-all" && acc >= 0.94 {
                mixed_all_good_lines += 1;
            }
            if bank_id == "weak-drill" {
                weak_drill_lines += 1;
            }
            if matches!(
                bank_id.as_str(),
                "zh-literature" | "zh-idioms" | "zh-tang-poetry" | "zh-song-ci" | "zh-poetry"
            ) || bank_id.starts_with("zh-idiom") || bank_id.starts_with("zh-poet") {
                poetry_lines += 1;
            }
            if bank_id.starts_with("zh-idiom") {
                idiom_lines += 1;
            }
            if bank_id.starts_with("en-quote") {
                quote_lines += 1;
            }
            if matches!(bank_id.as_str(), "en-tech" | "zh-tech") || bank_id.starts_with("en-dev") {
                dev_lines += 1;
            }
            if bank_id == "full-benchmark" {
                benchmark_lines += 1;
            }

            if let Some(dt) = chrono::DateTime::from_timestamp_millis(ts) {
                let local_dt = dt.with_timezone(&Local);
                if matches!(local_dt.weekday(), chrono::Weekday::Sat | chrono::Weekday::Sun) {
                    weekend_lines += 1;
                }
            }

            if let Some(hour) = local_hour_from_ts(ts) {
                if hour == 23 || hour <= 4 {
                    night_owl_lines += 1;
                } else if (5..=7).contains(&hour) {
                    early_bird_lines += 1;
                } else if (12..=13).contains(&hour) {
                    lunch_lines += 1;
                } else if (19..=21).contains(&hour) {
                    evening_lines += 1;
                }
            }

            if let Some(ds) = date_string_from_ts(ts) {
                effective_dates.insert(ds.clone());
                *day_line_ks.entry(ds.clone()).or_insert(0) += ks;
                if ts >= week_start {
                    week_dates.insert(ds);
                }
            }

            if ts >= today_start {
                today_lines += 1;
                today_line_ks += ks;
                if acc >= 0.96 {
                    today_precision_lines += 1;
                }
                if cpm.is_finite() && cpm >= 180.0 {
                    today_fast_180_lines += 1;
                }
                if !bank_id.is_empty() {
                    today_banks.insert(bank_id.clone());
                }
                if SPECIAL_DRILL_BANKS.contains(&bank_id.as_str()) {
                    today_weak_lines += 1;
                }
            }
            if ts >= week_start {
                week_line_ks += ks;
                week_lines += 1;
                if acc >= 0.98 {
                    week_acc_98_lines += 1;
                }
                if !bank_id.is_empty() {
                    week_banks.insert(bank_id);
                }
            }
        }
    }

    // 2. Keystrokes aggregate queries (all index-backed)
    let ks_total: i64 = conn
        .query_row("SELECT COUNT(*) FROM keystrokes WHERE ts >= ?1", [start], |r| r.get(0))
        .unwrap_or(0);
    let today_ks: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM keystrokes WHERE ts >= ?1",
            params![today_start.max(start)],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let week_ks: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM keystrokes WHERE ts >= ?1",
            params![week_start.max(start)],
            |r| r.get(0),
        )
        .unwrap_or(0);

    let mut day_ks: HashMap<String, i64> = HashMap::new();
    {
        let mut stmt = conn
            .prepare("SELECT (ts / 900000) * 900000, COUNT(*) FROM keystrokes WHERE ts >= ?1 GROUP BY ts / 900000")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([start], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)))
            .map_err(|e| e.to_string())?;
        for (bucket_ts, cnt) in rows.flatten() {
            if let Some(ds) = date_string_from_ts(bucket_ts) {
                effective_dates.insert(ds.clone());
                *day_ks.entry(ds.clone()).or_insert(0) += cnt;
                if bucket_ts >= week_start {
                    week_dates.insert(ds);
                }
            }
        }
    }

    {
        let mut stmt = conn
            .prepare("SELECT DISTINCT bank_id FROM keystrokes WHERE ts >= ?1 AND bank_id != ''")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![week_start.max(start)], |r| r.get::<_, String>(0))
            .map_err(|e| e.to_string())?;
        for bid in rows.flatten() {
            week_banks.insert(bid);
        }
    }

    let mut active_main_fingers = 0i64;
    let mut active_main_fingers_200 = 0i64;
    let mut active_main_fingers_500 = 0i64;
    {
        let mut stmt = conn
            .prepare("SELECT finger, COUNT(*) FROM keystrokes WHERE ts >= ?1 GROUP BY finger")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([start], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))
            .map_err(|e| e.to_string())?;
        for (finger, cnt) in rows.flatten() {
            if MAIN_9_FINGERS.contains(&finger.as_str()) {
                if cnt >= 50 {
                    active_main_fingers += 1;
                }
                if cnt >= 200 {
                    active_main_fingers_200 += 1;
                }
                if cnt >= 500 {
                    active_main_fingers_500 += 1;
                }
            }
        }
    }

    // 3. Sessions (active dates + dual-end detection)
    let mut has_desktop = false;
    let mut has_vscode = false;
    {
        let mut stmt = conn
            .prepare(
                "SELECT s.started_at, s.language_id
                 FROM sessions s
                 WHERE s.started_at >= ?1 AND (s.total_keystrokes > 0
                    OR EXISTS(SELECT 1 FROM lines l WHERE l.session_id = s.id)
                    OR EXISTS(SELECT 1 FROM keystrokes k WHERE k.session_id = s.id))",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([start], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))
            .map_err(|e| e.to_string())?;
        for (started_at, lang) in rows.flatten() {
            if let Some(ds) = date_string_from_ts(started_at) {
                effective_dates.insert(ds);
            }
            let trimmed = lang.trim();
            if trimmed == "stealthtype-studio" || trimmed == "studio" {
                has_desktop = true;
            } else if !trimmed.is_empty() {
                has_vscode = true;
            }
        }
    }

    // 4. Check-ins, claimed rewards, unlocked items, equipped items, rank exams, shields
    let mut checkins_by_date: HashMap<String, CheckinSyncRecord> = HashMap::new();
    let mut checkin_xp = 0i64;
    let mut checkin_coins = 0i64;
    {
        let mut stmt = conn
            .prepare(
                "SELECT date, claimed_at, xp_awarded, coins_awarded, streak_day, used_shield
                 FROM checkins
                 ORDER BY date ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(CheckinSyncRecord {
                    date: r.get(0)?,
                    claimed_at: r.get(1)?,
                    xp_awarded: r.get(2)?,
                    coins_awarded: r.get(3)?,
                    streak_day: r.get(4)?,
                    used_shield: r.get::<_, i64>(5)? != 0,
                })
            })
            .map_err(|e| e.to_string())?;
        for rec in rows.flatten() {
            checkin_xp += rec.xp_awarded.max(0);
            checkin_coins += rec.coins_awarded.max(0);
            effective_dates.insert(rec.date.clone());
            if let Ok(parsed) = NaiveDate::parse_from_str(&rec.date, "%Y-%m-%d") {
                if parsed >= week_monday && parsed <= today {
                    week_dates.insert(rec.date.clone());
                }
                if rec.used_shield {
                    let bridged = (parsed - Duration::days(1)).format("%Y-%m-%d").to_string();
                    effective_dates.insert(bridged);
                }
            }
            checkins_by_date.insert(rec.date.clone(), rec);
        }
    }

    let mut claimed_keys: HashSet<String> = HashSet::new();
    let mut claimed_xp = 0i64;
    let mut claimed_coins = 0i64;
    {
        let mut stmt = conn
            .prepare("SELECT claim_key, xp_awarded, coins_awarded FROM claimed_rewards")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, i64>(1)?,
                    r.get::<_, i64>(2)?,
                ))
            })
            .map_err(|e| e.to_string())?;
        for (k, xp, c) in rows.flatten() {
            claimed_keys.insert(k);
            claimed_xp += xp.max(0);
            claimed_coins += c.max(0);
        }
    }

    let mut unlocked_ids: HashSet<String> = HashSet::new();
    let mut unlocked_spent = 0i64;
    {
        let mut stmt = conn
            .prepare("SELECT item_id, cost_coins FROM unlocked_items")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))
            .map_err(|e| e.to_string())?;
        for (id, cost) in rows.flatten() {
            unlocked_ids.insert(id);
            unlocked_spent += cost.max(0);
        }
    }

    let mut equipped = EquippedCosmetics::default();
    {
        let mut stmt = conn
            .prepare("SELECT slot, item_id FROM equipped_items")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
            .map_err(|e| e.to_string())?;
        for (slot, item_id) in rows.flatten() {
            match slot.as_str() {
                "hand_material" => equipped.hand_material = item_id,
                "desk_theme" => equipped.desk_theme = item_id,
                "sound_pack" => equipped.sound_pack = item_id,
                "rank_frame" => equipped.rank_frame = item_id,
                "key_effect" => equipped.key_effect = item_id,
                _ => {}
            }
        }
    }

    let mut passed_exams = Vec::new();
    let mut passed_exams_map: HashMap<String, PassedRankExam> = HashMap::new();
    {
        let mut stmt = conn
            .prepare(
                "SELECT target_tier_id, passed_at, best_cpm, best_accuracy
                 FROM rank_exams
                 ORDER BY passed_at ASC, target_tier_id ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(PassedRankExam {
                    target_tier_id: r.get(0)?,
                    passed_at: r.get(1)?,
                    best_cpm: r.get(2)?,
                    best_accuracy: r.get(3)?,
                })
            })
            .map_err(|e| e.to_string())?;
        for rec in rows.flatten() {
            passed_exams_map.insert(rec.target_tier_id.clone(), rec.clone());
            passed_exams.push(rec);
        }
    }

    let streak_shields = read_meta_i64(conn, "streak_shields_count", 1).max(0);
    let consumable_spent = read_meta_i64(conn, "coins_spent", 0).max(0);

    // 5. Combined metrics
    let total_keystrokes = ks_total.max(lines_total_ks);
    let today_keystrokes = today_ks.max(today_line_ks);
    let week_keystrokes = week_ks.max(week_line_ks);

    let mut best_single_day_keys = today_keystrokes;
    for (ds, cnt) in &day_ks {
        let combined = (*cnt).max(*day_line_ks.get(ds).unwrap_or(&0));
        if combined > best_single_day_keys {
            best_single_day_keys = combined;
        }
    }
    for cnt in day_line_ks.values() {
        if *cnt > best_single_day_keys {
            best_single_day_keys = *cnt;
        }
    }

    let streak_days = compute_streak(&effective_dates, today);
    let best_streak_days = compute_best_streak(&effective_dates).max(streak_days);

    // Smooth activity XP curve + dual-gate 8-tier rank computation
    let activity_xp = (total_keystrokes / 20) + (total_lines * 6) + (high_acc_lines_96 * 12);
    let total_xp = activity_xp + checkin_xp + claimed_xp;
    let (level, level_xp, level_next_xp) = compute_level(total_xp);
    let (rank, rank_ladder, next_exam) = compute_rank(total_xp, &passed_exams_map);

    let total_coins_earned = read_meta_i64(conn, "growth_coin_credit", 0)
        .saturating_add(checkin_coins + claimed_coins + (total_keystrokes / 100));
    let coins = (total_coins_earned - unlocked_spent - consumable_spent).max(0);

    // 6. 7-day check-in strip
    let checked_in_today = checkins_by_date.contains_key(&today_str);
    let yest_str = (today - Duration::days(1)).format("%Y-%m-%d").to_string();
    let dby_str = (today - Duration::days(2)).format("%Y-%m-%d").to_string();

    let checkin_cycle_day = if let Some(today_rec) = checkins_by_date.get(&today_str) {
        ((today_rec.streak_day.max(1) - 1) % 7) + 1
    } else if let Some(yest_rec) = checkins_by_date.get(&yest_str) {
        ((yest_rec.streak_day.max(1)) % 7) + 1
    } else if !effective_dates.contains(&yest_str)
        && effective_dates.contains(&dby_str)
        && streak_shields > 0
    {
        let prev = checkins_by_date
            .get(&dby_str)
            .map(|r| r.streak_day.max(1))
            .unwrap_or(0);
        (prev % 7) + 1
    } else {
        1
    };

    let mut checkin_week = Vec::with_capacity(7);
    for idx in 0..7i64 {
        let day_num = idx + 1;
        let (xp_r, coin_r) = CHECKIN_REWARDS[idx as usize];
        let (status, date_val) = if checked_in_today {
            if day_num <= checkin_cycle_day {
                let d = today - Duration::days(checkin_cycle_day - day_num);
                ("claimed", Some(d.format("%Y-%m-%d").to_string()))
            } else {
                let d = today + Duration::days(day_num - checkin_cycle_day);
                ("upcoming", Some(d.format("%Y-%m-%d").to_string()))
            }
        } else if day_num < checkin_cycle_day {
            let d = today - Duration::days(checkin_cycle_day - day_num);
            ("claimed", Some(d.format("%Y-%m-%d").to_string()))
        } else if day_num == checkin_cycle_day {
            ("today", Some(today_str.clone()))
        } else {
            let d = today + Duration::days(day_num - checkin_cycle_day);
            ("upcoming", Some(d.format("%Y-%m-%d").to_string()))
        };
        checkin_week.push(CheckinDayStatus {
            day: day_num,
            label: format!("第 {} 天", day_num),
            xp_reward: xp_r,
            coin_reward: coin_r,
            is_bonus_chest: day_num == 7,
            status: status.to_string(),
            date: date_val,
        });
    }

    // 7. Daily Quests (4)
    let make_quest = |id: &str,
                      scope: &str,
                      period: &str,
                      title: &str,
                      description: &str,
                      current: i64,
                      target: i64,
                      unit: &str,
                      xp_reward: i64,
                      coin_reward: i64,
                      target_bank_id: Option<&str>|
     -> QuestItem {
        let claim_key = format!("{}:{}:{}", scope, period, id);
        let claimed = claimed_keys.contains(&claim_key);
        let completed = current >= target;
        QuestItem {
            id: id.to_string(),
            claim_key,
            scope: scope.to_string(),
            title: title.to_string(),
            description: description.to_string(),
            current: current.min(target),
            target,
            unit: unit.to_string(),
            xp_reward,
            coin_reward,
            completed,
            claimed,
            target_bank_id: target_bank_id.map(str::to_string),
        }
    };

    let daily_quests = vec![
        make_quest(
            "daily_keys",
            "daily",
            &today_str,
            "今日击键达标",
            &format!("今日累计击键达到 {} 键目标", daily_goal_chars),
            today_keystrokes,
            daily_goal_chars,
            "键",
            80,
            30,
            None,
        ),
        make_quest(
            "daily_lines",
            "daily",
            &today_str,
            "每日热身八行",
            "今日完成 8 行练习，保持手指肌肉记忆",
            today_lines,
            8,
            "行",
            60,
            25,
            None,
        ),
        make_quest(
            "daily_precision",
            "daily",
            &today_str,
            "精准一击",
            "今日至少完成 1 行一次准确率 ≥ 96% 的练习",
            today_precision_lines,
            1,
            "行",
            90,
            35,
            None,
        ),
        make_quest(
            "daily_weak",
            "daily",
            &today_str,
            "弱项定向攻坚",
            "今日在「强化弱项」或专项指法词库完成 3 行",
            today_weak_lines,
            3,
            "行",
            85,
            30,
            Some("weak-drill"),
        ),
        make_quest(
            "daily_speed",
            "daily",
            &today_str,
            "疾风冲刺",
            "今日至少完成 1 行速度 ≥ 180 CPM 的练习",
            today_fast_180_lines,
            1,
            "行",
            75,
            30,
            None,
        ),
        make_quest(
            "daily_variety",
            "daily",
            &today_str,
            "多元词库热身",
            "今日体验至少 2 套不同词库（词池/诗词/名言/代码等）",
            today_banks.len() as i64,
            2,
            "套",
            80,
            35,
            Some("full-benchmark"),
        ),
    ];

    // 8. Weekly Quests (5)
    let weekly_quests = vec![
        make_quest(
            "weekly_days",
            "weekly",
            &week_str,
            "本周坚持五日",
            "本自然周累计练习或打卡满 5 天",
            week_dates.len() as i64,
            5,
            "天",
            260,
            100,
            None,
        ),
        make_quest(
            "weekly_keys",
            "weekly",
            &week_str,
            "本周万键冲刺",
            "本自然周累计完成 10,000 次击键",
            week_keystrokes,
            10_000,
            "键",
            320,
            120,
            None,
        ),
        make_quest(
            "weekly_banks",
            "weekly",
            &week_str,
            "多维词库巡礼",
            "本自然周体验至少 4 套不同词库",
            week_banks.len() as i64,
            4,
            "套",
            200,
            80,
            None,
        ),
        make_quest(
            "weekly_perfect",
            "weekly",
            &week_str,
            "本周精准连击",
            "本自然周累计完成 5 行一次准确率 ≥ 98% 的练习",
            week_acc_98_lines,
            5,
            "行",
            240,
            95,
            None,
        ),
        make_quest(
            "weekly_lines",
            "weekly",
            &week_str,
            "本周五十行",
            "本自然周累计完成 50 行练习",
            week_lines,
            50,
            "行",
            280,
            115,
            None,
        ),
    ];

    // 9. Career Milestones (10)
    let make_milestone = |id: &str,
                          title: &str,
                          desc: &str,
                          category: &str,
                          current: i64,
                          target: i64,
                          unit: &str,
                          xp_reward: i64,
                          coin_reward: i64|
     -> MilestoneItem {
        let claim_key = format!("milestone:{}", id);
        let unlocked = current >= target;
        let claimed = claimed_keys.contains(&claim_key);
        MilestoneItem {
            id: id.to_string(),
            claim_key,
            title: title.to_string(),
            description: desc.to_string(),
            subtitle: desc.to_string(),
            category: category.to_string(),
            current: current.min(target),
            target,
            unit: unit.to_string(),
            xp_reward,
            coin_reward,
            unlocked,
            completed: unlocked,
            claimed,
        }
    };

    let builtin_count = builtin_banks_completed.len() as i64;
    let all_banks_count = all_banks_completed.len() as i64;
    let milestones = vec![
        make_milestone("ms_keys_1k", "初露锋芒 · 1,000 键", "生涯累计敲击 1,000 次有效按键", "keystrokes", total_keystrokes, 1_000, "键", 100, 40),
        make_milestone("ms_keys_10k", "指尖渐熟 · 1 万键", "生涯累计敲击 10,000 次有效按键", "keystrokes", total_keystrokes, 10_000, "键", 260, 100),
        make_milestone("ms_keys_25k", "两万五千键进阶", "生涯累计敲击 25,000 次有效按键", "keystrokes", total_keystrokes, 25_000, "键", 360, 150),
        make_milestone("ms_keys_50k", "键盘常客 · 5 万键", "生涯累计敲击 50,000 次有效按键", "keystrokes", total_keystrokes, 50_000, "键", 520, 200),
        make_milestone("ms_keys_100k", "十万键里程碑", "生涯累计敲击 100,000 次有效按键", "keystrokes", total_keystrokes, 100_000, "键", 900, 360),
        make_milestone("ms_keys_250k", "二十五万键精进", "生涯累计敲击 250,000 次有效按键", "keystrokes", total_keystrokes, 250_000, "键", 1_500, 600),
        make_milestone("ms_keys_500k", "半百万键宗师路", "生涯累计敲击 500,000 次有效按键", "keystrokes", total_keystrokes, 500_000, "键", 2_400, 960),
        make_milestone("ms_keys_1m", "百万键传奇", "生涯累计敲击 1,000,000 次有效按键", "keystrokes", total_keystrokes, 1_000_000, "键", 5_000, 2_000),
        make_milestone("ms_lines_100", "百行积淀", "生涯累计完成 100 行练习", "lines", total_lines, 100, "行", 180, 75),
        make_milestone("ms_lines_500", "五百整行", "生涯累计完成 500 行练习", "lines", total_lines, 500, "行", 420, 180),
        make_milestone("ms_lines_1000", "千行大成", "生涯累计完成 1,000 行练习", "lines", total_lines, 1_000, "行", 860, 360),
        make_milestone("ms_perfect_25", "二十五行零误", "生涯累计完成 25 行 100% 零失误练习", "accuracy", perfect_lines, 25, "行", 460, 190),
        make_milestone("ms_streak_7", "七日连击习惯", "达成连续 7 天每日练习或打卡", "streak", best_streak_days, 7, "天", 220, 90),
        make_milestone("ms_streak_14", "十四日持之以恒", "达成连续 14 天每日练习或打卡", "streak", best_streak_days, 14, "天", 420, 175),
        make_milestone("ms_streak_30", "三十日钢铁自律", "达成连续 30 天每日练习或打卡", "streak", best_streak_days, 30, "天", 880, 360),
        make_milestone("ms_streak_60", "六十日键坛常青", "达成连续 60 天每日练习或打卡", "streak", best_streak_days, 60, "天", 1_600, 680),
        make_milestone("ms_banks_16", "全词库首通成就", "完成全部 16 套内置词库各至少 1 行", "wordbanks", builtin_count, 16, "套", 680, 280),
        make_milestone("ms_banks_24", "二十四库博学者", "完成 24 套不同内置或扩展词库", "wordbanks", all_banks_count, 24, "套", 720, 300),
    ];

    // 10. Multi-Category Achievements (30 across 6 categories × 4 rarities)
    let make_ach = |id: &str,
                    category: &str,
                    rarity: &str,
                    title: &str,
                    description: &str,
                    icon: &str,
                    current: i64,
                    target: i64,
                    xp_reward: i64,
                    coin_reward: i64|
     -> AchievementItem {
        let claim_key = format!("achievement:{}", id);
        let unlocked = current >= target;
        let claimed = claimed_keys.contains(&claim_key);
        AchievementItem {
            id: id.to_string(),
            claim_key,
            category: category.to_string(),
            rarity: rarity.to_string(),
            title: title.to_string(),
            description: description.to_string(),
            icon: icon.to_string(),
            current: current.min(target),
            target,
            unlocked,
            claimed,
            xp_reward,
            coin_reward,
        }
    };

    let peak_cpm_i = max_line_cpm.floor() as i64;
    let career_avg_cpm_i = if total_lines >= 20 && lifetime_cpm_count > 0 {
        (lifetime_cpm_sum / (lifetime_cpm_count as f64)).floor() as i64
    } else {
        0
    };
    let unlocked_non_free_count = unlocked_ids.len() as i64;
    let career_acc_pct = if total_lines >= 20 && lifetime_chars > 0 {
        ((((lifetime_chars - lifetime_corrected).max(0) as f64) / (lifetime_chars as f64)) * 100.0)
            .floor() as i64
    } else {
        0
    };
    let total_checkins = checkins_by_date.len() as i64;
    let bilingual_progress = zh_lines.min(10) + en_lines.min(10);
    let dual_end_progress = (has_vscode as i64) + (has_desktop as i64);
    let double_goal_target = (daily_goal_chars * 2).max(200);

    let rank_idx = find_tier_index(&rank.tier_id).unwrap_or(0) as i64;
    let level_ach_progress = if total_xp == 0 { 0 } else { level };

    let achievements = vec![
        // speed (15)
        make_ach("ach_speed_100", "speed", "common", "速度起步", "单行速度达到 100 CPM", "gauge", peak_cpm_i, 100, 60, 25),
        make_ach("ach_speed_140", "speed", "common", "节奏渐起", "单行速度达到 140 CPM", "gauge", peak_cpm_i, 140, 80, 35),
        make_ach("ach_speed_180", "speed", "common", "行云初现", "单行速度达到 180 CPM", "zap", peak_cpm_i, 180, 110, 45),
        make_ach("ach_speed_220", "speed", "common", "流畅盲打", "单行速度达到 220 CPM", "zap", peak_cpm_i, 220, 130, 55),
        make_ach("ach_speed_260", "speed", "rare", "疾风指影", "单行速度达到 260 CPM", "wind", peak_cpm_i, 260, 200, 80),
        make_ach("ach_speed_300", "speed", "rare", "三百俱乐部", "单行速度达到 300 CPM", "wind", peak_cpm_i, 300, 240, 100),
        make_ach("ach_speed_avg_180", "speed", "rare", "稳态巡航", "累计 ≥ 20 行且生涯均速 ≥ 180 CPM", "plane", career_avg_cpm_i, 180, 220, 90),
        make_ach("ach_speed_350", "speed", "epic", "音速键盘", "单行速度达到 350 CPM", "flame", peak_cpm_i, 350, 360, 150),
        make_ach("ach_speed_400", "speed", "epic", "四百破风", "单行速度达到 400 CPM", "flame", peak_cpm_i, 400, 440, 190),
        make_ach("ach_speed_avg_240", "speed", "epic", "巡航高速", "累计 ≥ 20 行且生涯均速 ≥ 240 CPM", "plane", career_avg_cpm_i, 240, 420, 180),
        make_ach("ach_speed_450", "speed", "legendary", "无影神手", "单行速度达到 450 CPM", "crown", peak_cpm_i, 450, 640, 280),
        make_ach("ach_speed_500", "speed", "legendary", "五百极限", "单行速度达到 500 CPM", "zap", peak_cpm_i, 500, 760, 340),
        make_ach("ach_speed_550", "speed", "legendary", "破界闪电", "单行速度达到 550 CPM", "zap", peak_cpm_i, 550, 880, 380),
        make_ach("ach_speed_600", "speed", "legendary", "光速传奇", "单行速度达到 600 CPM", "sparkles", peak_cpm_i, 600, 1_100, 480),
        make_ach("ach_speed_avg_320", "speed", "legendary", "疾驰常态", "累计 ≥ 20 行且生涯均速 ≥ 320 CPM", "plane", career_avg_cpm_i, 320, 780, 340),
        // accuracy (16)
        make_ach("ach_acc_perfect_1", "accuracy", "common", "零失误起手", "完成 1 行 100% 一次准确率练习", "target", perfect_lines, 1, 70, 30),
        make_ach("ach_acc_95_10", "accuracy", "common", "稳步精准", "累计完成 10 行准确率 ≥ 95% 的练习", "check-circle", lines_ge_95, 10, 90, 40),
        make_ach("ach_acc_98_5", "accuracy", "common", "精准控键", "累计完成 5 行准确率 ≥ 98% 的练习", "check-circle", lines_ge_98, 5, 120, 50),
        make_ach("ach_acc_95_50", "accuracy", "rare", "精益求精", "累计完成 50 行准确率 ≥ 95% 的练习", "crosshair", lines_ge_95, 50, 240, 100),
        make_ach("ach_acc_98_20", "accuracy", "rare", "稳定输出", "累计完成 20 行准确率 ≥ 98% 的练习", "crosshair", lines_ge_98, 20, 240, 95),
        make_ach("ach_acc_perfect_10", "accuracy", "rare", "十次完美", "累计完成 10 行 100% 零失误练习", "star", perfect_lines, 10, 220, 90),
        make_ach("ach_acc_98_50", "accuracy", "epic", "五十行精工", "累计完成 50 行准确率 ≥ 98% 的练习", "microscope", lines_ge_98, 50, 420, 180),
        make_ach("ach_acc_perfect_25", "accuracy", "epic", "二十五行无瑕", "累计完成 25 行 100% 零失误练习", "ring", perfect_lines, 25, 380, 160),
        make_ach("ach_acc_perfect_50", "accuracy", "epic", "五十行无瑕", "累计完成 50 行 100% 零失误练习", "medal", perfect_lines, 50, 480, 210),
        make_ach("ach_acc_career_95", "accuracy", "epic", "精密仪轨", "累计完成 ≥ 20 行且生涯一次准确率 ≥ 95%", "shield-check", career_acc_pct, 95, 340, 140),
        make_ach("ach_acc_career_97", "accuracy", "epic", "大师准心", "累计完成 ≥ 20 行且生涯一次准确率 ≥ 97%", "telescope", career_acc_pct, 97, 480, 210),
        make_ach("ach_acc_98_100", "accuracy", "legendary", "百行如一", "累计完成 100 行准确率 ≥ 98% 的练习", "gem", lines_ge_98, 100, 820, 360),
        make_ach("ach_acc_perfect_100", "accuracy", "legendary", "百行完美殿堂", "累计完成 100 行 100% 零失误练习", "trophy", perfect_lines, 100, 960, 420),
        make_ach("ach_acc_streak_5", "accuracy", "legendary", "连贯零误", "连续 5 行达成 100% 零失误冲刺", "sparkles", max_perfect_run, 5, 520, 220),
        make_ach("ach_acc_streak_10", "accuracy", "legendary", "十连零误神迹", "连续 10 行达成 100% 零失误冲刺", "sparkles", max_perfect_run, 10, 850, 360),
        make_ach("ach_acc_streak_15", "accuracy", "legendary", "十五连神迹", "连续 15 行达成 100% 零失误冲刺", "sparkles", max_perfect_run, 15, 1_200, 520),
        // streak (20)
        make_ach("ach_streak_first", "streak", "common", "初次打卡", "完成你的第一次每日签到打卡", "calendar-check", total_checkins, 1, 50, 20),
        make_ach("ach_streak_check_5", "streak", "common", "五次签到", "累计完成 5 次每日签到打卡", "calendar-check", total_checkins, 5, 75, 30),
        make_ach("ach_streak_3", "streak", "common", "三日成习", "历史最长连续练习达到 3 天", "flame", best_streak_days, 3, 90, 35),
        make_ach("ach_daily_500", "streak", "common", "每日热身", "单日累计击键达到 500 次", "keyboard", best_single_day_keys, 500, 60, 25),
        make_ach("ach_daily_1500", "streak", "common", "千五冲量", "单日累计击键达到 1,500 次", "keyboard", best_single_day_keys, 1_500, 110, 45),
        make_ach("ach_lines_10", "streak", "common", "十行起步", "生涯累计完成 10 行练习", "file-text", total_lines, 10, 55, 25),
        make_ach("ach_lines_50", "streak", "common", "五十行练习", "生涯累计完成 50 行练习", "file-text", total_lines, 50, 100, 40),
        make_ach("ach_streak_check_15", "streak", "rare", "半月打卡", "累计完成 15 次每日签到打卡", "clock", total_checkins, 15, 200, 85),
        make_ach("ach_streak_7", "streak", "rare", "七日自律", "历史最长连续练习达到 7 天", "award", best_streak_days, 7, 180, 75),
        make_ach("ach_daily_3000", "streak", "rare", "单日三千键", "单日累计击键达到 3,000 次", "keyboard", best_single_day_keys, 3_000, 220, 90),
        make_ach("ach_lines_200", "streak", "rare", "二百行耕耘", "生涯累计完成 200 行练习", "book", total_lines, 200, 220, 95),
        make_ach("ach_streak_check_30", "streak", "epic", "满月签到", "累计完成 30 次每日签到打卡", "hourglass", total_checkins, 30, 400, 170),
        make_ach("ach_streak_14", "streak", "epic", "双周恒心", "历史最长连续练习达到 14 天", "medal", best_streak_days, 14, 340, 140),
        make_ach("ach_daily_5000", "streak", "epic", "单日五千键", "单日累计击键达到 5,000 次", "battery", best_single_day_keys, 5_000, 360, 150),
        make_ach("ach_lines_500", "streak", "epic", "五百行精进", "生涯累计完成 500 行练习", "ledger", total_lines, 500, 460, 200),
        make_ach("ach_streak_30", "streak", "legendary", "月度常青", "历史最长连续练习达到 30 天", "trophy", best_streak_days, 30, 680, 300),
        make_ach("ach_streak_60", "streak", "legendary", "两月如一日", "历史最长连续练习达到 60 天", "trophy", best_streak_days, 60, 1_100, 480),
        make_ach("ach_streak_90", "streak", "legendary", "九十日长跑", "历史最长连续练习达到 90 天", "tree", best_streak_days, 90, 1_600, 700),
        make_ach("ach_daily_10000", "streak", "legendary", "单日万键狂潮", "单日累计击键达到 10,000 次", "flame", best_single_day_keys, 10_000, 720, 320),
        make_ach("ach_lines_1500", "streak", "legendary", "千五百行宗师", "生涯累计完成 1,500 行练习", "building", total_lines, 1_500, 1_050, 460),
        // finger (16)
        make_ach("ach_keys_total_500", "finger", "common", "五百次敲击", "生涯累计有效击键 500 次", "pin", total_keystrokes, 500, 50, 20),
        make_ach("ach_keys_total_5k", "finger", "common", "五千次敲击", "生涯累计有效击键 5,000 次", "paperclip", total_keystrokes, 5_000, 100, 45),
        make_ach("ach_finger_weak_drill", "finger", "common", "直面弱项", "在「强化弱项」完成 3 行练习", "bandage", weak_drill_lines, 3, 80, 35),
        make_ach("ach_finger_pinky", "finger", "rare", "右小指征服者", "在「右小指符号」完成 5 行且准确率 ≥ 92%", "hand", pinky_good_lines, 5, 180, 75),
        make_ach("ach_finger_lshift", "finger", "rare", "左 Shift 掌控", "在「左 Shift」完成 5 行且准确率 ≥ 92%", "arrow-up-circle", lshift_good_lines, 5, 180, 75),
        make_ach("ach_finger_rshift", "finger", "rare", "右 Shift 掌控", "在「右 Shift」完成 5 行且准确率 ≥ 92%", "arrow-up-circle", rshift_good_lines, 5, 180, 75),
        make_ach("ach_finger_num", "finger", "rare", "顶排盲打大师", "在「纯数字」完成 5 行且准确率 ≥ 94%", "hash", num_good_lines, 5, 190, 80),
        make_ach("ach_finger_sym_pure", "finger", "rare", "符号盲打达人", "在「纯符号」完成 5 行且准确率 ≥ 92%", "puzzle", sym_pure_good_lines, 5, 190, 80),
        make_ach("ach_finger_num_ladder", "finger", "rare", "数字回弹精熟", "在「数字回弹」完成 5 行且准确率 ≥ 92%", "ladder", num_ladder_good_lines, 5, 190, 80),
        make_ach("ach_keys_total_25k", "finger", "rare", "两万五千键", "生涯累计有效击键 25,000 次", "toolbox", total_keystrokes, 25_000, 260, 110),
        make_ach("ach_finger_all9", "finger", "epic", "全指觉醒", "全部 9 根主击键手指均累计 ≥ 50 次敲击", "fingerprint", active_main_fingers, 9, 280, 120),
        make_ach("ach_finger_all9_200", "finger", "epic", "九指稳健协同", "全部 9 根主击键手指均累计 ≥ 200 次敲击", "hand", active_main_fingers_200, 9, 380, 165),
        make_ach("ach_finger_mixed_all", "finger", "epic", "全键域统御", "在「综合混打」完成 10 行且准确率 ≥ 94%", "chess", mixed_all_good_lines, 10, 360, 155),
        make_ach("ach_keys_total_100k", "finger", "epic", "十万键铁指", "生涯累计有效击键 100,000 次", "hammer", total_keystrokes, 100_000, 560, 240),
        make_ach("ach_finger_all9_500", "finger", "legendary", "十指均臻化境", "全部 9 根主击键手指均累计 ≥ 500 次敲击", "keyboard", active_main_fingers_500, 9, 580, 240),
        make_ach("ach_keys_total_500k", "finger", "legendary", "半百万键魂", "生涯累计有效击键 500,000 次", "swords", total_keystrokes, 500_000, 1_300, 560),
        // wordbank (20)
        make_ach("ach_bank_2", "wordbank", "common", "初窥门径", "完成 2 套不同内置词库", "bookmark", builtin_count, 2, 50, 20),
        make_ach("ach_bank_4", "wordbank", "common", "词库初探", "完成 4 套不同内置词库", "book-open", builtin_count, 4, 80, 30),
        make_ach("ach_bank_en_5", "wordbank", "common", "英文热身", "在英文类词库累计完成 5 行", "book", en_lines, 5, 70, 30),
        make_ach("ach_bank_zh_5", "wordbank", "common", "中文热身", "在中文类词库累计完成 5 行", "lantern", zh_lines, 5, 70, 30),
        make_ach("ach_bank_8", "wordbank", "rare", "博闻强识", "完成 8 套不同内置词库", "layers", builtin_count, 8, 180, 75),
        make_ach("ach_bank_bilingual", "wordbank", "rare", "中英双修", "中文类与英文类词库各完成至少 10 行", "languages", bilingual_progress, 20, 200, 85),
        make_ach("ach_bank_zh_50", "wordbank", "rare", "汉字行云", "在中文类词库累计完成 50 行", "brush", zh_lines, 50, 240, 100),
        make_ach("ach_bank_en_50", "wordbank", "rare", "英文如流", "在英文类词库累计完成 50 行", "book", en_lines, 50, 240, 100),
        make_ach("ach_bank_poetry", "wordbank", "rare", "诗韵指尖", "在诗词成语类词库累计完成 10 行", "scroll", poetry_lines, 10, 200, 85),
        make_ach("ach_bank_idioms", "wordbank", "rare", "出口成章", "在四字成语词库累计完成 10 行", "feather", idiom_lines, 10, 210, 90),
        make_ach("ach_bank_quotes", "wordbank", "rare", "名言拾萃", "在英文名言/格言词库累计完成 10 行", "quote", quote_lines, 10, 210, 90),
        make_ach("ach_bank_dev", "wordbank", "rare", "码上生花", "在代码/技术类词库累计完成 15 行", "wrench", dev_lines, 15, 220, 90),
        make_ach("ach_bank_12", "wordbank", "epic", "全能键客", "完成 12 套不同内置词库", "compass", builtin_count, 12, 320, 130),
        make_ach("ach_bank_poetry_30", "wordbank", "epic", "腹有诗书", "在诗词成语类词库累计完成 30 行", "pen", poetry_lines, 30, 380, 160),
        make_ach("ach_bank_dev_50", "wordbank", "epic", "代码工匠", "在代码/技术类词库累计完成 50 行", "monitor", dev_lines, 50, 440, 190),
        make_ach("ach_bank_benchmark", "wordbank", "epic", "全能体检官", "在「全面测试」中完成至少 20 题", "bar-chart", benchmark_lines, 20, 260, 110),
        make_ach("ach_bank_benchmark_60", "wordbank", "epic", "体检常客", "在「全面测试」中累计完成 60 题", "clipboard", benchmark_lines, 60, 420, 180),
        make_ach("ach_bank_16", "wordbank", "legendary", "词库大满贯", "16 套内置词库全部通关", "gem", builtin_count, 16, 600, 260),
        make_ach("ach_bank_24", "wordbank", "legendary", "词海漫游者", "体验 24 套不同词库（含 12 万词扩展词池）", "map", all_banks_count, 24, 660, 280),
        make_ach("ach_bank_32", "wordbank", "legendary", "万卷藏书阁", "体验 32 套不同词库（含 12 万词扩展词池）", "tabs", all_banks_count, 32, 920, 400),
        // hidden (10)
        make_ach("ach_spec_lunch_break", "hidden", "common", "午休小练", "在 12:00–13:59 午间时段完成至少 1 行练习", "sandwich", lunch_lines, 1, 70, 30),
        make_ach("ach_spec_evening", "hidden", "common", "晚间专注", "在 19:00–21:59 晚间时段完成至少 1 行练习", "sunset", evening_lines, 1, 70, 30),
        make_ach("ach_spec_collector_1", "hidden", "common", "首次兑换", "在键力商店首次解锁 1 件外观或特效", "bag", unlocked_non_free_count, 1, 90, 40),
        make_ach("ach_spec_night_owl", "hidden", "rare", "深夜敲击者", "在 23:00–04:59 深夜时段完成至少 1 行练习", "moon", night_owl_lines, 1, 150, 65),
        make_ach("ach_spec_early_bird", "hidden", "rare", "晨间唤醒者", "在 05:00–07:59 清晨时段完成至少 1 行练习", "sunrise", early_bird_lines, 1, 150, 65),
        make_ach("ach_spec_weekend_warrior", "hidden", "rare", "周末不停键", "在周六或周日累计完成至少 20 行练习", "gamepad", weekend_lines, 20, 240, 100),
        make_ach("ach_spec_double_goal", "hidden", "epic", "双倍超额", "单日击键达到每日目标的 200%", "rocket", best_single_day_keys, double_goal_target, 280, 120),
        make_ach("ach_spec_dual_end", "hidden", "epic", "双端联动", "同时在 VS Code 插件与桌面端 Studio 完成练习", "link", dual_end_progress, 2, 300, 130),
        make_ach("ach_spec_collector", "hidden", "epic", "典藏鉴赏家", "在键力商店累计解锁 6 件外观或特效", "gift", unlocked_non_free_count, 6, 380, 160),
        make_ach("ach_spec_collector_12", "hidden", "epic", "收藏大家", "在键力商店累计解锁 12 件外观或特效", "coins", unlocked_non_free_count, 12, 540, 230),
        // rank & level honors (11 — finale #108: 王者降临)
        make_ach("ach_level_5", "rank", "common", "初阶行者", "成长等级达到 Lv.5", "herb", level_ach_progress, 5, 100, 45),
        make_ach("ach_rank_silver", "rank", "common", "白银启封", "通过白银考核并达到「白银」段位", "medal", rank_idx, 1, 140, 60),
        make_ach("ach_level_15", "rank", "rare", "熟练键士", "成长等级达到 Lv.15", "clover", level_ach_progress, 15, 260, 115),
        make_ach("ach_rank_gold", "rank", "rare", "黄金律动", "通过黄金考核并达到「黄金」段位", "medal", rank_idx, 2, 280, 120),
        make_ach("ach_rank_platinum", "rank", "rare", "铂金行者", "通过铂金考核并达到「铂金」段位", "mirror", rank_idx, 3, 420, 180),
        make_ach("ach_level_30", "rank", "epic", "精锐宗匠", "成长等级达到 Lv.30", "ribbon", level_ach_progress, 30, 540, 235),
        make_ach("ach_rank_diamond", "rank", "epic", "钻石熟手", "通过钻石考核并达到「钻石」段位", "snowflake", rank_idx, 4, 640, 280),
        make_ach("ach_rank_master", "rank", "epic", "疾风大师", "通过大师考核并达到「大师」段位", "medal", rank_idx, 5, 920, 400),
        make_ach("ach_level_50", "rank", "legendary", "满阶传说", "成长等级达到 Lv.50", "sun", level_ach_progress, 50, 1_200, 520),
        make_ach("ach_rank_grandmaster", "rank", "legendary", "无影宗师", "通过宗师考核并达到「宗师」段位", "rosette", rank_idx, 6, 1_500, 650),
        make_ach("ach_rank_challenger", "rank", "legendary", "王者降临", "最终成就 · 通过巅峰考核并达到「王者」段位", "dragon", rank_idx, 7, 3_000, 1_500),
    ];

    // 11. Rewards vault (43 items across 6 categories × 4 rarities)
    let rewards: Vec<RewardItem> = REWARD_CATALOG
        .iter()
        .map(|entry| {
            let unlocked =
                !entry.repeatable && (entry.cost_coins == 0 || unlocked_ids.contains(entry.id));
            let is_equipped = match entry.category {
                "hand_material" => equipped.hand_material == entry.id,
                "desk_theme" => equipped.desk_theme == entry.id,
                "sound_pack" => equipped.sound_pack == entry.id,
                "rank_frame" => equipped.rank_frame == entry.id,
                "key_effect" => equipped.key_effect == entry.id,
                _ => false,
            };
            RewardItem {
                id: entry.id.to_string(),
                category: entry.category.to_string(),
                rarity: entry.rarity.to_string(),
                name: entry.name.to_string(),
                description: entry.description.to_string(),
                cost_coins: entry.cost_coins,
                unlocked,
                equipped: is_equipped,
                repeatable: entry.repeatable,
                preview_token: entry.preview_token.to_string(),
                unlock_requirement: entry.unlock_requirement.map(str::to_string),
                series_tag: entry.series_tag.map(str::to_string),
                badge_text: entry.badge_text.map(str::to_string),
                sort_order: entry.sort_order,
                is_limited: entry.is_limited,
                is_active: entry.is_active,
            }
        })
        .collect();

    let unclaimed_quest_count = daily_quests
        .iter()
        .chain(weekly_quests.iter())
        .filter(|q| q.completed && !q.claimed)
        .count();
    let unclaimed_milestone_count = milestones
        .iter()
        .filter(|m| m.unlocked && !m.claimed)
        .count();
    let unclaimed_achievement_count = achievements
        .iter()
        .filter(|a| a.unlocked && !a.claimed)
        .count();
    let unclaimed_count = (if !checked_in_today { 1i64 } else { 0 })
        + (unclaimed_quest_count as i64)
        + (unclaimed_milestone_count as i64)
        + (unclaimed_achievement_count as i64);

    Ok(EvaluatedContext {
        overview: ProgressionOverview {
            total_xp,
            level,
            level_xp,
            level_next_xp,
            coins,
            streak_days,
            best_streak_days,
            streak_shields,
            growth_started_at: start,
            checked_in_today,
            checkin_cycle_day,
            checkin_week,
            rank,
            rank_ladder,
            next_exam,
            passed_exams,
            daily_quests,
            weekly_quests,
            milestones,
            achievements,
            rewards,
            equipped,
            unclaimed_count,
            unclaimed_quest_count,
            unclaimed_milestone_count,
            unclaimed_achievement_count,
        },
        effective_dates,
        checkins_by_date,
        streak_shields,
        today,
    })
}

fn replace_growth_period(conn: &Connection, start: i64, credit: i64) -> Result<(), String> {
    conn.execute_batch("DELETE FROM rank_exams; DELETE FROM checkins; DELETE FROM claimed_rewards;")
        .map_err(|e| e.to_string())?;
    for (key, value) in [("growth_started_at", start), ("growth_coin_credit", credit.max(0))] {
        conn.execute("INSERT OR REPLACE INTO meta(key, value) VALUES (?1, ?2)",
                     params![key, value.to_string()]).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Start a new progression period without changing analytics, inventory or event sync cursors.
pub fn reset_growth(db: &AppDb) -> Result<ProgressionOverview, String> {
    let goal = get_settings(db).daily_goal_chars;
    let mut conn = db.lock_conn()?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let now = Local::now();
    let before = evaluate_progression_in_conn(&tx, goal, now)?.overview;
    let paid: i64 = tx.query_row("SELECT COALESCE(SUM(cost_coins),0) FROM unlocked_items", [], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    let credit = before.coins + paid + read_meta_i64(&tx, "coins_spent", 0);
    let start = now.timestamp_millis().max(read_meta_i64(&tx, "growth_started_at", 0)) + 1;
    replace_growth_period(&tx, start, credit)?;
    let after = evaluate_progression_in_conn(&tx, goal, now)?.overview;
    if after.total_xp != 0 || after.coins != before.coins
        || after.checked_in_today || !after.passed_exams.is_empty()
        || after.achievements.iter().any(|a| a.current != 0 || a.claimed)
        || after.milestones.iter().any(|m| m.current != 0 || m.claimed)
        || after.daily_quests.iter().chain(&after.weekly_quests).any(|q| q.current != 0 || q.claimed)
    {
        return Err("成长重置校验失败，已回滚".to_string());
    }
    tx.commit().map_err(|e| e.to_string())?;
    db.bump_data_version();
    Ok(after)
}

pub fn get_progression(db: &AppDb) -> Result<ProgressionOverview, String> {
    let settings = get_settings(db);
    let conn = db.lock_conn()?;
    let ctx = evaluate_progression_in_conn(&conn, settings.daily_goal_chars, Local::now())?;
    Ok(ctx.overview)
}

fn ensure_exam_access(prog: &ProgressionOverview, tier_id: &str) -> Result<(), String> {
    if prog.next_exam.as_ref().is_some_and(|ex| ex.target_tier_id == tier_id && ex.eligible)
        || prog.passed_exams.iter().any(|ex| ex.target_tier_id == tier_id) {
        return Ok(());
    }
    Err("请先达到所需 RP 并依次通过前置段位考试".to_string())
}

pub fn get_rank_exam(
    db: &AppDb,
    data_dir: &Path,
    target_tier_id: &str,
) -> Result<RankExamSession, String> {
    let tier = RANK_TIERS
        .iter()
        .find(|t| t.id == target_tier_id)
        .ok_or_else(|| format!("未知段位: {}", target_tier_id))?;
    let exam = tier
        .exam
        .as_ref()
        .ok_or_else(|| format!("段位「{}」为起始段位，无需晋级考试", tier.name))?;

    ensure_exam_access(&get_progression(db)?, tier.id)?;
    let mut items = Vec::with_capacity(exam.bank_ids.len());
    let mut used_prompts: HashSet<String> = HashSet::new();

    for (slot_idx, bank_id) in exam.bank_ids.iter().enumerate() {
        let bank = wordbanks::get_wordbank_items(db, data_dir, bank_id)?;
        if bank.items.is_empty() {
            return Err(format!("考试词库 {} 暂无可用题目", bank_id));
        }

        // Prefer balanced mid-length items (20..=68 chars) not already picked
        let balanced: Vec<&WordbankItem> = bank
            .items
            .iter()
            .filter(|it| {
                let len = it.target_text.chars().count();
                (20..=68).contains(&len) && !used_prompts.contains(&it.prompt_text)
            })
            .collect();
        let fallback_unused: Vec<&WordbankItem> = if balanced.is_empty() {
            bank.items
                .iter()
                .filter(|it| !used_prompts.contains(&it.prompt_text))
                .collect()
        } else {
            Vec::new()
        };

        let pool: Vec<&WordbankItem> = if !balanced.is_empty() {
            balanced
        } else if !fallback_unused.is_empty() {
            fallback_unused
        } else {
            bank.items.iter().collect()
        };

        let seed_bytes = Uuid::new_v4().into_bytes();
        let rand_val = u64::from_le_bytes([
            seed_bytes[0],
            seed_bytes[1],
            seed_bytes[2],
            seed_bytes[3],
            seed_bytes[4],
            seed_bytes[5],
            seed_bytes[6],
            seed_bytes[7],
        ]) ^ (slot_idx as u64).wrapping_mul(0x9e37_79b9_7f4a_7c15);
        let chosen = pool[(rand_val as usize) % pool.len()].clone();
        used_prompts.insert(chosen.prompt_text.clone());
        items.push(chosen);
    }

    Ok(RankExamSession {
        target_tier_id: tier.id.to_string(),
        target_tier_name: tier.name.to_string(),
        target_title: tier.title.to_string(),
        min_cpm: exam.min_cpm,
        min_accuracy: exam.min_accuracy,
        xp_reward: exam.xp_reward,
        coin_reward: exam.coin_reward,
        description: exam.description.to_string(),
        bank_ids: exam.bank_ids.iter().map(|s| (*s).to_string()).collect(),
        bank_labels: exam
            .bank_ids
            .iter()
            .map(|b| exam_bank_label(b).to_string())
            .collect(),
        items,
    })
}

pub fn submit_rank_exam(
    db: &AppDb,
    submission: &RankExamSubmission,
) -> Result<RankExamResult, String> {
    let tier = RANK_TIERS
        .iter()
        .find(|t| t.id == submission.target_tier_id)
        .ok_or_else(|| format!("未知段位: {}", submission.target_tier_id))?;
    let exam = tier
        .exam
        .as_ref()
        .ok_or_else(|| format!("段位「{}」无需晋级考试", tier.name))?;

    let actual_cpm = if submission.avg_cpm.is_finite() {
        (submission.avg_cpm.max(0.0) * 10.0).round() / 10.0
    } else {
        0.0
    };
    let actual_accuracy = if submission.accuracy.is_finite() {
        submission.accuracy.clamp(0.0, 1.0)
    } else {
        0.0
    };
    let required_lines = exam.bank_ids.len();
    let passed = submission.lines_completed == required_lines
        && submission.total_keystrokes > 0
        && submission.duration_ms > 0
        && actual_cpm >= exam.min_cpm
        && actual_accuracy >= exam.min_accuracy;

    let prev_prog = get_progression(db)?;
    ensure_exam_access(&prev_prog, tier.id)?;
    let prev_tier_idx = find_tier_index(&prev_prog.rank.tier_id).unwrap_or(0);

    let (xp_awarded, coins_awarded) = if passed {
        let now_ms = Local::now().timestamp_millis();
        let claim_key = format!("exam:{}", tier.id);
        let awarded = {
            let conn = db.lock_conn()?;
            let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
            tx.execute(
                "INSERT INTO rank_exams (target_tier_id, passed_at, best_cpm, best_accuracy)
                 VALUES (?1, ?2, ?3, ?4)
                 ON CONFLICT(target_tier_id) DO UPDATE SET
                    passed_at = MIN(rank_exams.passed_at, excluded.passed_at),
                    best_cpm = MAX(rank_exams.best_cpm, excluded.best_cpm),
                    best_accuracy = MAX(rank_exams.best_accuracy, excluded.best_accuracy)",
                params![tier.id, now_ms, actual_cpm, actual_accuracy],
            )
            .map_err(|e| e.to_string())?;

            let changed = tx
                .execute(
                    "INSERT OR IGNORE INTO claimed_rewards (claim_key, kind, xp_awarded, coins_awarded, claimed_at)
                     VALUES (?1, 'exam', ?2, ?3, ?4)",
                    params![claim_key, exam.xp_reward, exam.coin_reward, now_ms],
                )
                .map_err(|e| e.to_string())?;
            tx.commit().map_err(|e| e.to_string())?;
            if changed > 0 {
                (exam.xp_reward, exam.coin_reward)
            } else {
                (0, 0)
            }
        };
        db.bump_data_version();
        awarded
    } else {
        (0, 0)
    };

    let progression = get_progression(db)?;
    let next_tier_idx = find_tier_index(&progression.rank.tier_id).unwrap_or(0);
    let promoted = passed && next_tier_idx > prev_tier_idx;

    let message = if passed {
        if promoted && xp_awarded > 0 {
            format!(
                "恭喜通过「{}」综合晋级考！正式晋升{} · {}（+{} XP / +{} 积分）",
                tier.name,
                progression.rank.tier_name,
                progression.rank.title,
                xp_awarded,
                coins_awarded
            )
        } else if promoted {
            format!(
                "恭喜晋升「{} · {}」（均速 {:.1} CPM · 准度 {:.1}%）",
                progression.rank.tier_name,
                progression.rank.title,
                actual_cpm,
                actual_accuracy * 100.0
            )
        } else if xp_awarded > 0 {
            format!(
                "已通过「{}」晋级考（均速 {:.1} CPM · 准度 {:.1}%），获赠 +{} XP / +{} 积分！积累满 {} RP 后自动晋升",
                tier.name,
                actual_cpm,
                actual_accuracy * 100.0,
                xp_awarded,
                coins_awarded,
                tier.min_rp
            )
        } else {
            format!(
                "已刷新「{}」晋级考记录（均速 {:.1} CPM · 准度 {:.1}%）",
                tier.name,
                actual_cpm,
                actual_accuracy * 100.0
            )
        }
    } else {
        let mut gaps = Vec::new();
        if submission.lines_completed < required_lines {
            gaps.push(format!(
                "题数不足（{}/{} 行）",
                submission.lines_completed, required_lines
            ));
        }
        if actual_cpm < exam.min_cpm {
            gaps.push(format!(
                "均速差 {:.1} CPM（当前 {:.1} / 目标 ≥ {:.0}）",
                exam.min_cpm - actual_cpm,
                actual_cpm,
                exam.min_cpm
            ));
        }
        if actual_accuracy < exam.min_accuracy {
            gaps.push(format!(
                "一次准度差 {:.1}%（当前 {:.1}% / 目标 ≥ {:.1}%）",
                (exam.min_accuracy - actual_accuracy) * 100.0,
                actual_accuracy * 100.0,
                exam.min_accuracy * 100.0
            ));
        }
        format!("暂未通过「{}」晋级考：{}", tier.name, gaps.join("；"))
    };

    Ok(RankExamResult {
        passed,
        promoted,
        target_tier_id: tier.id.to_string(),
        target_tier_name: tier.name.to_string(),
        target_title: tier.title.to_string(),
        min_cpm: exam.min_cpm,
        min_accuracy: exam.min_accuracy,
        actual_cpm,
        actual_accuracy,
        xp_awarded,
        coins_awarded,
        message,
        progression,
    })
}

pub fn claim_daily_checkin(db: &AppDb) -> Result<ClaimResult, String> {
    let settings = get_settings(db);
    let now = Local::now();
    let now_ms = now.timestamp_millis();

    let (xp_awarded, coins_awarded, message) = {
        let conn = db.lock_conn()?;
        let ctx = evaluate_progression_in_conn(&conn, settings.daily_goal_chars, now)?;
        let today_str = ctx.today.format("%Y-%m-%d").to_string();
        if ctx.checkins_by_date.contains_key(&today_str) {
            return Err("今日已完成签到打卡".to_string());
        }

        let yest_str = (ctx.today - Duration::days(1))
            .format("%Y-%m-%d")
            .to_string();
        let dby_str = (ctx.today - Duration::days(2))
            .format("%Y-%m-%d")
            .to_string();

        let used_shield = !ctx.effective_dates.contains(&yest_str)
            && ctx.effective_dates.contains(&dby_str)
            && ctx.streak_shields > 0;

        let prev_streak_day = if let Some(yest_rec) = ctx.checkins_by_date.get(&yest_str) {
            yest_rec.streak_day.max(1)
        } else if used_shield {
            ctx.checkins_by_date
                .get(&dby_str)
                .map(|r| r.streak_day.max(1))
                .unwrap_or(1)
        } else {
            0
        };
        let streak_day = prev_streak_day + 1;
        let cycle_day = ((streak_day - 1) % 7) + 1;
        let (xp_awarded, coins_awarded) = CHECKIN_REWARDS[(cycle_day - 1) as usize];

        let mut next_shields = ctx.streak_shields;
        if used_shield {
            next_shields = (next_shields - 1).max(0);
        }
        let bonus_shield = cycle_day == 7;
        if bonus_shield {
            next_shields += 1;
        }

        let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
        tx.execute(
            "INSERT INTO checkins (date, claimed_at, xp_awarded, coins_awarded, streak_day, used_shield)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                today_str,
                now_ms,
                xp_awarded,
                coins_awarded,
                streak_day,
                if used_shield { 1 } else { 0 }
            ],
        )
        .map_err(|e| e.to_string())?;

        if used_shield || bonus_shield {
            tx.execute(
                "INSERT INTO meta (key, value) VALUES ('streak_shields_count', ?1)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![next_shields.to_string()],
            )
            .map_err(|e| e.to_string())?;
            tx.execute(
                "INSERT INTO meta (key, value) VALUES ('streak_shields_updated_at', ?1)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![now_ms.to_string()],
            )
            .map_err(|e| e.to_string())?;
        }
        tx.commit().map_err(|e| e.to_string())?;

        let msg = if used_shield && bonus_shield {
            format!(
                "打卡成功！已消耗 1 张保护卡续命连胜，第 7 天宝箱额外赠送 +1 保护卡（+{} XP / +{} 积分）",
                xp_awarded, coins_awarded
            )
        } else if used_shield {
            format!(
                "打卡成功！已消耗 1 张连胜保护卡续住记录（+{} XP / +{} 积分）",
                xp_awarded, coins_awarded
            )
        } else if bonus_shield {
            format!(
                "第 7 天满签宝箱达成！额外获赠 +1 连胜保护卡（+{} XP / +{} 积分）",
                xp_awarded, coins_awarded
            )
        } else {
            format!(
                "第 {} 天打卡成功（+{} XP / +{} 积分）",
                cycle_day, xp_awarded, coins_awarded
            )
        };
        (xp_awarded, coins_awarded, msg)
    };

    db.bump_data_version();
    let progression = get_progression(db)?;
    Ok(ClaimResult {
        progression,
        xp_awarded,
        coins_awarded,
        message,
    })
}

pub fn claim_reward(db: &AppDb, claim_key: &str) -> Result<ClaimResult, String> {
    let settings = get_settings(db);
    let now = Local::now();
    let now_ms = now.timestamp_millis();

    let (xp_awarded, coins_awarded, title) = {
        let conn = db.lock_conn()?;
        let ctx = evaluate_progression_in_conn(&conn, settings.daily_goal_chars, now)?;
        let ov = &ctx.overview;

        let found: Option<(&str, String, bool, bool, i64, i64)> = ov
            .daily_quests
            .iter()
            .chain(ov.weekly_quests.iter())
            .find(|q| q.claim_key == claim_key)
            .map(|q| {
                (
                    "quest",
                    q.title.clone(),
                    q.completed,
                    q.claimed,
                    q.xp_reward,
                    q.coin_reward,
                )
            })
            .or_else(|| {
                ov.milestones
                    .iter()
                    .find(|m| m.claim_key == claim_key)
                    .map(|m| {
                        (
                            "milestone",
                            m.title.clone(),
                            m.unlocked,
                            m.claimed,
                            m.xp_reward,
                            m.coin_reward,
                        )
                    })
            })
            .or_else(|| {
                ov.achievements
                    .iter()
                    .find(|a| a.claim_key == claim_key)
                    .map(|a| {
                        (
                            "achievement",
                            a.title.clone(),
                            a.unlocked,
                            a.claimed,
                            a.xp_reward,
                            a.coin_reward,
                        )
                    })
            });

        let (kind, title, ready, claimed, xp_reward, coin_reward) =
            found.ok_or_else(|| format!("未找到对应奖励: {}", claim_key))?;
        if claimed {
            return Err("该奖励已领取".to_string());
        }
        if !ready {
            return Err("尚未达成领取条件".to_string());
        }

        let changed = conn
            .execute(
                "INSERT OR IGNORE INTO claimed_rewards (claim_key, kind, xp_awarded, coins_awarded, claimed_at)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                params![claim_key, kind, xp_reward, coin_reward, now_ms],
            )
            .map_err(|e| e.to_string())?;
        if changed == 0 {
            return Err("该奖励已领取".to_string());
        }
        (xp_reward, coin_reward, title)
    };

    db.bump_data_version();
    let progression = get_progression(db)?;
    Ok(ClaimResult {
        progression,
        xp_awarded,
        coins_awarded,
        message: format!(
            "已领取「{}」（+{} XP / +{} 积分）",
            title, xp_awarded, coins_awarded
        ),
    })
}

pub fn purchase_reward_item(db: &AppDb, item_id: &str) -> Result<ProgressionOverview, String> {
    let entry = REWARD_CATALOG
        .iter()
        .find(|e| e.id == item_id)
        .ok_or_else(|| format!("未找到奖励物品: {}", item_id))?;

    let settings = get_settings(db);
    let now = Local::now();
    let now_ms = now.timestamp_millis();

    {
        let conn = db.lock_conn()?;
        let ctx = evaluate_progression_in_conn(&conn, settings.daily_goal_chars, now)?;
        let current_coins = ctx.overview.coins;

        if entry.repeatable {
            if current_coins < entry.cost_coins {
                return Err(format!(
                    "键力积分不足（需要 {}，当前 {}）",
                    entry.cost_coins, current_coins
                ));
            }
            let next_spent = read_meta_i64(&conn, "coins_spent", 0).max(0) + entry.cost_coins;
            let shield_delta = if entry.id == "streak_shield_bundle" {
                3
            } else {
                1
            };
            let next_shields = ctx.streak_shields + shield_delta;
            let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
            tx.execute(
                "INSERT INTO meta (key, value) VALUES ('coins_spent', ?1)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![next_spent.to_string()],
            )
            .map_err(|e| e.to_string())?;
            tx.execute(
                "INSERT INTO meta (key, value) VALUES ('streak_shields_count', ?1)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![next_shields.to_string()],
            )
            .map_err(|e| e.to_string())?;
            tx.execute(
                "INSERT INTO meta (key, value) VALUES ('streak_shields_updated_at', ?1)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![now_ms.to_string()],
            )
            .map_err(|e| e.to_string())?;
            tx.commit().map_err(|e| e.to_string())?;
        } else {
            if entry.cost_coins == 0 {
                return Err("该物品默认免费拥有，无需购买".to_string());
            }
            let already: bool = conn
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM unlocked_items WHERE item_id = ?1)",
                    params![entry.id],
                    |r| r.get::<_, i64>(0),
                )
                .unwrap_or(0)
                != 0;
            if already {
                return Err("该物品已解锁".to_string());
            }
            if current_coins < entry.cost_coins {
                return Err(format!(
                    "键力积分不足（需要 {}，当前 {}）",
                    entry.cost_coins, current_coins
                ));
            }
            conn.execute(
                "INSERT INTO unlocked_items (item_id, category, cost_coins, unlocked_at)
                 VALUES (?1, ?2, ?3, ?4)",
                params![entry.id, entry.category, entry.cost_coins, now_ms],
            )
            .map_err(|e| e.to_string())?;
        }
    };

    db.bump_data_version();
    get_progression(db)
}

pub fn equip_reward_item(
    db: &AppDb,
    item_id: &str,
    slot_override: Option<&str>,
) -> Result<ProgressionOverview, String> {
    let entry = REWARD_CATALOG
        .iter()
        .find(|e| e.id == item_id)
        .ok_or_else(|| format!("未找到装备物品: {}", item_id))?;

    if entry.repeatable || entry.category == "consumable" {
        return Err("消耗品无法装备".to_string());
    }
    if let Some(slot) = slot_override {
        if !slot.is_empty() && slot != entry.category {
            return Err(format!("物品 {} 不属于槽位 {}", item_id, slot));
        }
    }

    let now_ms = Local::now().timestamp_millis();
    {
        let conn = db.lock_conn()?;
        if entry.cost_coins > 0 {
            let owned: bool = conn
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM unlocked_items WHERE item_id = ?1)",
                    params![entry.id],
                    |r| r.get::<_, i64>(0),
                )
                .unwrap_or(0)
                != 0;
            if !owned {
                return Err("请先使用键力积分解锁该物品".to_string());
            }
        }
        conn.execute(
            "INSERT INTO equipped_items (slot, item_id, updated_at)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(slot) DO UPDATE SET
                item_id = excluded.item_id,
                updated_at = excluded.updated_at",
            params![entry.category, entry.id, now_ms],
        )
        .map_err(|e| e.to_string())?;
    }

    db.bump_data_version();
    get_progression(db)
}

pub fn export_progression_sync_state(db: &AppDb) -> Result<ProgressionSyncState, String> {
    let conn = db.lock_conn()?;

    let mut checkins = Vec::new();
    {
        let mut stmt = conn
            .prepare(
                "SELECT date, claimed_at, xp_awarded, coins_awarded, streak_day, used_shield
                 FROM checkins ORDER BY date ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(CheckinSyncRecord {
                    date: r.get(0)?,
                    claimed_at: r.get(1)?,
                    xp_awarded: r.get(2)?,
                    coins_awarded: r.get(3)?,
                    streak_day: r.get(4)?,
                    used_shield: r.get::<_, i64>(5)? != 0,
                })
            })
            .map_err(|e| e.to_string())?;
        for rec in rows.flatten() {
            checkins.push(rec);
        }
    }

    let mut claimed_rewards = Vec::new();
    {
        let mut stmt = conn
            .prepare(
                "SELECT claim_key, kind, xp_awarded, coins_awarded, claimed_at
                 FROM claimed_rewards ORDER BY claimed_at ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(ClaimedRewardSyncRecord {
                    claim_key: r.get(0)?,
                    kind: r.get(1)?,
                    xp_awarded: r.get(2)?,
                    coins_awarded: r.get(3)?,
                    claimed_at: r.get(4)?,
                })
            })
            .map_err(|e| e.to_string())?;
        for rec in rows.flatten() {
            claimed_rewards.push(rec);
        }
    }

    let mut unlocked_items = Vec::new();
    {
        let mut stmt = conn
            .prepare(
                "SELECT item_id, category, cost_coins, unlocked_at
                 FROM unlocked_items ORDER BY unlocked_at ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(UnlockedItemSyncRecord {
                    item_id: r.get(0)?,
                    category: r.get(1)?,
                    cost_coins: r.get(2)?,
                    unlocked_at: r.get(3)?,
                })
            })
            .map_err(|e| e.to_string())?;
        for rec in rows.flatten() {
            unlocked_items.push(rec);
        }
    }

    let mut equipped_items = HashMap::new();
    {
        let mut stmt = conn
            .prepare("SELECT slot, item_id, updated_at FROM equipped_items")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    EquippedSlotSyncRecord {
                        item_id: r.get(1)?,
                        updated_at: r.get(2)?,
                    },
                ))
            })
            .map_err(|e| e.to_string())?;
        for (slot, rec) in rows.flatten() {
            equipped_items.insert(slot, rec);
        }
    }

    let mut passed_exams = Vec::new();
    {
        let mut stmt = conn
            .prepare(
                "SELECT target_tier_id, passed_at, best_cpm, best_accuracy
                 FROM rank_exams ORDER BY passed_at ASC, target_tier_id ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(PassedRankExam {
                    target_tier_id: r.get(0)?,
                    passed_at: r.get(1)?,
                    best_cpm: r.get(2)?,
                    best_accuracy: r.get(3)?,
                })
            })
            .map_err(|e| e.to_string())?;
        for rec in rows.flatten() {
            passed_exams.push(rec);
        }
    }

    let streak_shields = StreakShieldsSync {
        count: read_meta_i64(&conn, "streak_shields_count", 1).max(0),
        updated_at: read_meta_i64(&conn, "streak_shields_updated_at", 0).max(0),
    };

    Ok(ProgressionSyncState {
        growth_started_at: read_meta_i64(&conn, "growth_started_at", 0),
        growth_coin_credit: read_meta_i64(&conn, "growth_coin_credit", 0),
        checkins,
        claimed_rewards,
        unlocked_items,
        equipped_items,
        streak_shields,
        passed_exams,
    })
}

pub fn merge_progression_sync_state(
    db: &AppDb,
    remote: &ProgressionSyncState,
) -> Result<bool, String> {
    let changed = {
        let conn = db.lock_conn()?;
        let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
        let mut total_changes = 0usize;

        let local_start = read_meta_i64(&tx, "growth_started_at", 0);
        if remote.growth_started_at > local_start {
            replace_growth_period(&tx, remote.growth_started_at, remote.growth_coin_credit)?;
            total_changes += 1;
        }
        let current_period = remote.growth_started_at >= local_start;
        for c in remote.checkins.iter().filter(|_| current_period) {
            if c.date.trim().is_empty() {
                continue;
            }
            total_changes += tx
                .execute(
                    "INSERT INTO checkins (date, claimed_at, xp_awarded, coins_awarded, streak_day, used_shield)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                     ON CONFLICT(date) DO UPDATE SET
                        claimed_at = excluded.claimed_at,
                        xp_awarded = excluded.xp_awarded,
                        coins_awarded = excluded.coins_awarded,
                        streak_day = excluded.streak_day,
                        used_shield = excluded.used_shield
                     WHERE excluded.claimed_at < checkins.claimed_at",
                    params![
                        c.date,
                        c.claimed_at,
                        c.xp_awarded.max(0),
                        c.coins_awarded.max(0),
                        c.streak_day.max(1),
                        if c.used_shield { 1 } else { 0 }
                    ],
                )
                .map_err(|e| e.to_string())?;
        }

        for r in remote.claimed_rewards.iter().filter(|_| current_period) {
            if r.claim_key.trim().is_empty() {
                continue;
            }
            total_changes += tx
                .execute(
                    "INSERT OR IGNORE INTO claimed_rewards (claim_key, kind, xp_awarded, coins_awarded, claimed_at)
                     VALUES (?1, ?2, ?3, ?4, ?5)",
                    params![
                        r.claim_key,
                        r.kind,
                        r.xp_awarded.max(0),
                        r.coins_awarded.max(0),
                        r.claimed_at
                    ],
                )
                .map_err(|e| e.to_string())?;
        }

        for u in &remote.unlocked_items {
            if u.item_id.trim().is_empty() {
                continue;
            }
            total_changes += tx
                .execute(
                    "INSERT OR IGNORE INTO unlocked_items (item_id, category, cost_coins, unlocked_at)
                     VALUES (?1, ?2, ?3, ?4)",
                    params![u.item_id, u.category, u.cost_coins.max(0), u.unlocked_at],
                )
                .map_err(|e| e.to_string())?;
        }

        for (slot, eq) in &remote.equipped_items {
            if slot.trim().is_empty() || eq.item_id.trim().is_empty() {
                continue;
            }
            total_changes += tx
                .execute(
                    "INSERT INTO equipped_items (slot, item_id, updated_at)
                     VALUES (?1, ?2, ?3)
                     ON CONFLICT(slot) DO UPDATE SET
                        item_id = excluded.item_id,
                        updated_at = excluded.updated_at
                     WHERE excluded.updated_at > equipped_items.updated_at",
                    params![slot, eq.item_id, eq.updated_at],
                )
                .map_err(|e| e.to_string())?;
        }

        for ex in remote.passed_exams.iter().filter(|_| current_period) {
            let tid = ex.target_tier_id.trim();
            if tid.is_empty() {
                continue;
            }
            let best_cpm = if ex.best_cpm.is_finite() {
                ex.best_cpm.max(0.0)
            } else {
                0.0
            };
            let best_acc = if ex.best_accuracy.is_finite() {
                ex.best_accuracy.clamp(0.0, 1.0)
            } else {
                0.0
            };
            total_changes += tx
                .execute(
                    "INSERT INTO rank_exams (target_tier_id, passed_at, best_cpm, best_accuracy)
                     VALUES (?1, ?2, ?3, ?4)
                     ON CONFLICT(target_tier_id) DO UPDATE SET
                        passed_at = MIN(rank_exams.passed_at, excluded.passed_at),
                        best_cpm = MAX(rank_exams.best_cpm, excluded.best_cpm),
                        best_accuracy = MAX(rank_exams.best_accuracy, excluded.best_accuracy)
                     WHERE excluded.passed_at < rank_exams.passed_at
                        OR excluded.best_cpm > rank_exams.best_cpm
                        OR excluded.best_accuracy > rank_exams.best_accuracy",
                    params![tid, ex.passed_at.max(0), best_cpm, best_acc],
                )
                .map_err(|e| e.to_string())?;
        }

        let local_shield_updated: i64 = tx
            .query_row(
                "SELECT value FROM meta WHERE key = 'streak_shields_updated_at'",
                [],
                |r| r.get::<_, String>(0),
            )
            .optional()
            .map_err(|e| e.to_string())?
            .and_then(|v| v.parse::<i64>().ok())
            .unwrap_or(0);
        if remote.streak_shields.updated_at > local_shield_updated {
            tx.execute(
                "INSERT INTO meta (key, value) VALUES ('streak_shields_count', ?1)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![remote.streak_shields.count.max(0).to_string()],
            )
            .map_err(|e| e.to_string())?;
            tx.execute(
                "INSERT INTO meta (key, value) VALUES ('streak_shields_updated_at', ?1)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![remote.streak_shields.updated_at.to_string()],
            )
            .map_err(|e| e.to_string())?;
            total_changes += 1;
        }

        tx.commit().map_err(|e| e.to_string())?;
        total_changes > 0
    };

    if changed {
        db.bump_data_version();
    }
    Ok(changed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ingest::ingest_events_batch;
    use serde_json::json;
    use std::fs;

    fn temp_dir(label: &str) -> std::path::PathBuf {
        let dir =
            std::env::temp_dir().join(format!("st-prog-{}-{}", label, Uuid::new_v4().simple()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn growth_reset_excludes_old_activity_keeps_wallet_and_rejects_stale_sync() {
        let db = AppDb::open_memory().unwrap();
        let dir = temp_dir("reset-growth");
        let event = |id: &str, ts: i64| serde_json::json!({
            "type":"line_complete", "id":id, "sessionId":"session", "ts":ts, "bankId":"en-words",
            "charCount":65, "totalKeystrokes":65, "accuracy":1.0, "cpm":500.0
        });
        let insert = |ev| crate::ingest::ingest_local_events_batch(&db, &dir, &[ev]).unwrap();
        let now = Local::now().timestamp_millis();
        assert_eq!(insert(event("old", now-1000)), 1);
        claim_daily_checkin(&db).unwrap();
        let before = get_progression(&db).unwrap();
        let stale = export_progression_sync_state(&db).unwrap();
        assert!(before.total_xp > 0 && before.achievements.iter().any(|a| a.unlocked));
        let fresh = reset_growth(&db).unwrap();
        assert_eq!(fresh.coins, before.coins);
        assert_eq!((fresh.rank.tier_id.as_str(), fresh.rank.division.as_str(), fresh.total_xp), ("bronze", "III", 0));
        let state = export_progression_sync_state(&db).unwrap();
        let other = AppDb::open_memory().unwrap();
        assert!(merge_progression_sync_state(&other, &stale).unwrap());
        assert!(merge_progression_sync_state(&other, &state).unwrap());
        assert!(!merge_progression_sync_state(&other, &stale).unwrap());
        assert_eq!(get_progression(&other).unwrap().total_xp, 0);
        insert(event("delayed", now-500));
        assert_eq!(get_progression(&db).unwrap().total_xp, 0);
        insert(event("new", state.growth_started_at));
        assert!(get_progression(&db).unwrap().total_xp > 0);
        for table in ["lines", "sync_outbox"] {
            let n: i64 = db.lock_conn().unwrap().query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |r| r.get(0)).unwrap();
            assert_eq!(n, 3);
        }
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn every_promotion_requires_the_next_distinct_exam() {
        let db = AppDb::open_memory().unwrap();
        let dir = temp_dir("ladder");
        db.lock_conn().unwrap().execute("INSERT INTO claimed_rewards VALUES ('seed','test',530000,0,1)", []).unwrap();
        let mut mixes = HashSet::new();
        for t in RANK_TIERS.iter().skip(1) {
            let exam = get_rank_exam(&db, &dir, t.id).unwrap();
            assert!(mixes.insert(exam.bank_ids.clone()));
            let mut submission = RankExamSubmission {
                target_tier_id: t.id.into(), avg_cpm: exam.min_cpm, accuracy: exam.min_accuracy,
                keystroke_accuracy: exam.min_accuracy, total_keystrokes: 340, duration_ms: 35000,
                lines_completed: exam.items.len() - 1
            };
            assert!(!submit_rank_exam(&db, &submission).unwrap().passed);
            submission.lines_completed += 1;
            let res = submit_rank_exam(&db, &submission).unwrap();
            assert!(res.promoted && res.passed);
            assert_eq!(res.progression.rank.tier_id, t.id);
        }
        assert!(get_progression(&db).unwrap().next_exam.is_none());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn rank_ladder_8_tiers_dual_gate_and_challenger_pinnacle() {
        let empty = HashMap::new();
        let (r0, l0, ex0) = compute_rank(0, &empty);
        assert_eq!(r0.tier_id, "bronze");
        assert_eq!(r0.tier_name, "青铜");
        assert_eq!(r0.division, "III");
        assert_eq!(r0.title, "键海启程");
        assert_eq!(r0.next_tier_rp, 10_000);
        assert_eq!(l0.len(), 8);
        assert_eq!(l0[7].tier_id, "challenger");
        assert_eq!(l0[7].name, "王者");
        assert!(l0[0].current && l0[0].unlocked);
        assert!(!l0[1].unlocked);
        let ex0 = ex0.expect("expected silver next exam");
        assert_eq!(ex0.target_tier_id, "silver");
        assert!(!ex0.eligible && !ex0.blocked_by_exam);

        // RP >= 10000 without Silver exam -> blocked at Bronze I (progress = 1.0)
        let (r_blk, l_blk, ex_blk) = compute_rank(10_000, &empty);
        assert_eq!(r_blk.tier_id, "bronze");
        assert_eq!(r_blk.division, "I");
        assert!((r_blk.progress - 1.0).abs() < 1e-6);
        assert!(!l_blk[1].unlocked);
        let ex_blk = ex_blk.unwrap();
        assert!(ex_blk.eligible && ex_blk.blocked_by_exam);

        // After passing Silver exam, 10000 RP promotes to Silver III targeting Gold (30000)
        let mut passed = HashMap::new();
        passed.insert(
            "silver".to_string(),
            PassedRankExam {
                target_tier_id: "silver".to_string(),
                passed_at: 1_000,
                best_cpm: 120.0,
                best_accuracy: 0.92,
            },
        );
        let (r_sil, l_sil, ex_gold) = compute_rank(10_000, &passed);
        assert_eq!(r_sil.tier_id, "silver");
        assert_eq!(r_sil.tier_name, "白银");
        assert_eq!(r_sil.division, "III");
        assert_eq!(r_sil.title, "盲打初成");
        assert_eq!(r_sil.next_tier_rp, 30_000);
        assert!(l_sil[1].current && l_sil[1].unlocked);
        assert_eq!(ex_gold.unwrap().target_tier_id, "gold");

        // Passing all 7 exams + 520,000 RP reaches Challenger (no division, no next exam)
        for tid in [
            "gold",
            "platinum",
            "diamond",
            "master",
            "grandmaster",
            "challenger",
        ] {
            passed.insert(
                tid.to_string(),
                PassedRankExam {
                    target_tier_id: tid.to_string(),
                    passed_at: 2_000,
                    best_cpm: 600.0,
                    best_accuracy: 0.99,
                },
            );
        }
        // A saved exam remains valid across a balance change, but RP is still required.
        for (idx, tier) in RANK_TIERS.iter().enumerate().skip(1) {
            let below = compute_rank(tier.min_rp - 1, &passed).0;
            assert_eq!(below.tier_id, RANK_TIERS[idx - 1].id);
            assert_eq!(compute_rank(tier.min_rp, &passed).0.tier_id, tier.id);
        }
        let (r_ch, l_ch, ex_none) = compute_rank(520_000, &passed);
        assert_eq!(r_ch.tier_id, "challenger");
        assert_eq!(r_ch.tier_name, "王者");
        assert_eq!(r_ch.division, "");
        assert_eq!(r_ch.title, "键道王者");
        assert!((r_ch.progress - 1.0).abs() < 1e-6);
        assert!(ex_none.is_none());
        assert!(l_ch.iter().all(|t| t.unlocked));

        let (lvl1, xp1, next1) = compute_level(0);
        assert_eq!((lvl1, xp1, next1), (1, 0, 250));
        let (lvl2, xp2, next2) = compute_level(260);
        assert_eq!((lvl2, xp2, next2), (2, 10, 325));
    }

    #[test]
    fn get_and_submit_rank_exam_enforces_standards_and_promotes() {
        let dir = temp_dir("exam");
        let db = AppDb::open_memory().unwrap();

        // Bronze has no exam
        assert!(get_rank_exam(&db, &dir, "bronze").is_err());

        assert!(get_rank_exam(&db, &dir, "silver").is_err());
        db.lock_conn().unwrap().execute(
            "INSERT INTO claimed_rewards VALUES ('seed:rp', 'milestone', 10100, 0, 1000)", [],
        ).unwrap();
        // Silver exam returns 4 distinct balanced items from 4 banks
        let silver_exam = get_rank_exam(&db, &dir, "silver").unwrap();
        assert_eq!(silver_exam.target_tier_id, "silver");
        assert_eq!(silver_exam.items.len(), 4);
        assert_eq!(silver_exam.bank_ids.len(), 4);
        assert_eq!(silver_exam.bank_labels, vec!["中文常用", "英文高频词", "纯数字", "标点符号"]);

        assert!(get_rank_exam(&db, &dir, "challenger").is_err());
        let before = get_progression(&db).unwrap();
        assert_eq!(before.rank.tier_id, "bronze");
        assert_eq!(before.rank.division, "I");
        assert!(before.next_exam.as_ref().unwrap().blocked_by_exam);

        // Fail attempt (below 100 CPM)
        let fail_res = submit_rank_exam(
            &db,
            &RankExamSubmission {
                target_tier_id: "silver".to_string(),
                avg_cpm: 85.0,
                accuracy: 0.95,
                keystroke_accuracy: 0.95,
                total_keystrokes: 200,
                duration_ms: 140_000,
                lines_completed: 4,
            },
        )
        .unwrap();
        assert!(!fail_res.passed);
        assert!(!fail_res.promoted);
        assert_eq!(fail_res.xp_awarded, 0);
        assert_eq!(fail_res.progression.rank.tier_id, "bronze");

        // Pass attempt -> promotes Bronze -> Silver, awards +180 XP / +80 coins once
        let pass_res = submit_rank_exam(
            &db,
            &RankExamSubmission {
                target_tier_id: "silver".to_string(),
                avg_cpm: 132.5,
                accuracy: 0.93,
                keystroke_accuracy: 0.91,
                total_keystrokes: 220,
                duration_ms: 95_000,
                lines_completed: 4,
            },
        )
        .unwrap();
        assert!(pass_res.passed);
        assert!(pass_res.promoted);
        assert_eq!(pass_res.xp_awarded, 180);
        assert_eq!(pass_res.coins_awarded, 80);
        assert_eq!(pass_res.progression.rank.tier_id, "silver");
        assert_eq!(pass_res.progression.passed_exams.len(), 1);
        assert_eq!(
            pass_res.progression.next_exam.as_ref().unwrap().target_tier_id,
            "gold"
        );

        // Re-passing updates best_cpm/best_accuracy without double-awarding XP/coins
        let re_pass = submit_rank_exam(
            &db,
            &RankExamSubmission {
                target_tier_id: "silver".to_string(),
                avg_cpm: 165.0,
                accuracy: 0.97,
                keystroke_accuracy: 0.96,
                total_keystrokes: 220,
                duration_ms: 80_000,
                lines_completed: 4,
            },
        )
        .unwrap();
        assert!(re_pass.passed);
        assert!(!re_pass.promoted);
        assert_eq!(re_pass.xp_awarded, 0);
        assert_eq!(re_pass.coins_awarded, 0);
        assert!((re_pass.progression.passed_exams[0].best_cpm - 165.0).abs() < 0.01);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn daily_checkin_consumes_shield_to_preserve_streak_and_is_idempotent() {
        let db = AppDb::open_memory().unwrap();
        let today = Local::now().date_naive();
        let dby = today - Duration::days(2);
        let dby_str = dby.format("%Y-%m-%d").to_string();
        let dby_ts = local_date_start_ms(dby) + 3_600_000;

        {
            let conn = db.lock_conn().unwrap();
            conn.execute(
                "INSERT INTO checkins (date, claimed_at, xp_awarded, coins_awarded, streak_day, used_shield)
                 VALUES (?1, ?2, 60, 20, 1, 0)",
                params![dby_str, dby_ts],
            )
            .unwrap();
        }

        let before = get_progression(&db).unwrap();
        assert_eq!(before.streak_shields, 1);
        assert!(!before.checked_in_today);
        assert_eq!(before.checkin_cycle_day, 2);

        let res = claim_daily_checkin(&db).unwrap();
        assert_eq!(res.xp_awarded, 80);
        assert_eq!(res.coins_awarded, 25);
        assert!(res.progression.checked_in_today);
        assert_eq!(res.progression.streak_shields, 0);
        assert_eq!(res.progression.streak_days, 3);
        assert_eq!(res.progression.coins, 45);

        assert!(claim_daily_checkin(&db).is_err());
    }

    #[test]
    fn quest_milestone_achievement_claims_and_vault_key_effect_purchase_equip_accounting() {
        let db = AppDb::open_memory().unwrap();
        let now_ms = Local::now().timestamp_millis();

        let mut events = vec![json!({
            "id": "ss-p1", "ts": now_ms - 60_000, "sessionId": "sp1", "epoch": 0, "type": "session_start",
            "bankId": "weak-drill", "bankName": "强化弱项", "languageId": "stealthtype-studio"
        })];
        for n in 0..8 {
            events.push(json!({
                "id": format!("lp-{}", n), "ts": now_ms - 50_000 + n * 4_000, "sessionId": "sp1",
                "epoch": 0, "type": "line_complete", "bankId": "weak-drill", "lineId": format!("lp-{}", n),
                "promptText": "test", "targetText": "test",
                "charCount": 200, "hanziCount": 0, "totalKeystrokes": 200,
                "errorCount": 0, "correctedCount": 0, "durationMs": 40_000,
                "cpm": 300.0, "wpm": 60.0, "accuracy": 1.0, "keystrokeAccuracy": 1.0, "avgErrorLagChars": 0.0
            }));
        }
        ingest_events_batch(&db, &events).unwrap();

        let p0 = get_progression(&db).unwrap();
        assert_eq!(p0.daily_quests.len(), 6);
        assert_eq!(p0.weekly_quests.len(), 5);
        assert_eq!(p0.milestones.len(), 18);
        assert_eq!(p0.achievements.len(), 108);
        assert_eq!(
            p0.achievements.last().map(|a| a.id.as_str()),
            Some("ach_rank_challenger")
        );
        assert_eq!(p0.rewards.len(), 43);
        assert_eq!(p0.rewards.iter().map(|r| &r.id).collect::<HashSet<_>>().len(), 43);
        assert_eq!(p0.rewards.iter().filter(|r| r.category == "sound_pack").count(), 12);
        assert_eq!(p0.equipped.key_effect, "none");
        assert_eq!(p0.unclaimed_quest_count, 6);
        assert_eq!(p0.unclaimed_milestone_count, 1);
        assert!(p0.unclaimed_achievement_count >= 5);
        assert_eq!(
            p0.unclaimed_count,
            1 + (p0.unclaimed_quest_count
                + p0.unclaimed_milestone_count
                + p0.unclaimed_achievement_count) as i64
        );

        let r_checkin = claim_daily_checkin(&db).unwrap();
        assert_eq!(r_checkin.coins_awarded, 20);
        let q_key = p0.daily_quests[0].claim_key.clone();
        let r_q = claim_reward(&db, &q_key).unwrap();
        assert_eq!(r_q.xp_awarded, 80);
        assert_eq!(r_q.coins_awarded, 30);
        assert!(claim_reward(&db, &q_key).is_err());

        claim_reward(&db, "milestone:ms_keys_1k").unwrap();
        claim_reward(&db, "achievement:ach_speed_260").unwrap();
        claim_reward(&db, "achievement:ach_acc_streak_5").unwrap();
        claim_reward(&db, "achievement:ach_acc_98_5").unwrap();
        claim_reward(&db, "achievement:ach_speed_180").unwrap();
        let after_claims = claim_reward(&db, "achievement:ach_acc_perfect_1").unwrap();
        // Coins: 16 + 20 + 30 + 40 + 80 + 220 + 50 + 45 + 30 = 531
        assert_eq!(after_claims.progression.coins, 531);

        // Cannot equip locked key_effect before buying
        assert!(equip_reward_item(&db, "spark_firework", None).is_err());

        // Seed enough coins to verify tiered epic (800) and rare (480) shop accounting
        db.lock_conn()
            .unwrap()
            .execute(
                "INSERT INTO meta (key, value) VALUES ('growth_coin_credit', '1000')
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                [],
            )
            .unwrap();

        // Purchase & equip spark_firework (epic, 800 coins) -> 1531 - 800 = 731 left
        let bought_fx = purchase_reward_item(&db, "spark_firework").unwrap();
        assert_eq!(bought_fx.coins, 731);
        let eq_fx = equip_reward_item(&db, "spark_firework", None).unwrap();
        assert_eq!(eq_fx.equipped.key_effect, "spark_firework");
        assert!(eq_fx
            .rewards
            .iter()
            .find(|r| r.id == "spark_firework")
            .unwrap()
            .equipped);

        // Purchase aurora (rare, 480 coins) -> 251 left; buy streak_shield (common, 240) -> 11 left
        let bought = purchase_reward_item(&db, "aurora").unwrap();
        assert_eq!(bought.coins, 251);
        assert!(purchase_reward_item(&db, "aurora").is_err());
        let bought_shield = purchase_reward_item(&db, "streak_shield").unwrap();
        assert_eq!(bought_shield.coins, 11);
        assert!(purchase_reward_item(&db, "streak_shield").is_err());

        let eq = equip_reward_item(&db, "aurora", None).unwrap();
        assert_eq!(eq.equipped.hand_material, "aurora");
        assert_eq!(eq.equipped.key_effect, "spark_firework");
    }

    #[test]
    fn progression_sync_export_and_crdt_lww_merge_includes_exams_and_key_effect() {
        let db_a = AppDb::open_memory().unwrap();
        let db_b = AppDb::open_memory().unwrap();

        db_a.lock_conn().unwrap().execute(
            "INSERT INTO claimed_rewards VALUES ('seed:rp', 'milestone', 10100, 0, 1000)", [],
        ).unwrap();
        claim_daily_checkin(&db_a).unwrap();
        submit_rank_exam(
            &db_a,
            &RankExamSubmission {
                target_tier_id: "silver".to_string(),
                avg_cpm: 140.0,
                accuracy: 0.94,
                keystroke_accuracy: 0.92,
                total_keystrokes: 200,
                duration_ms: 85_000,
                lines_completed: 4,
            },
        )
        .unwrap();

        let state_a = export_progression_sync_state(&db_a).unwrap();
        assert_eq!(state_a.checkins.len(), 1);
        assert_eq!(state_a.passed_exams.len(), 1);
        assert_eq!(state_a.passed_exams[0].target_tier_id, "silver");

        let mut remote = state_a.clone();
        remote.equipped_items.insert(
            "key_effect".to_string(),
            EquippedSlotSyncRecord {
                item_id: "aqua_ripple".to_string(),
                updated_at: 9_999_999_999_999,
            },
        );
        remote.streak_shields = StreakShieldsSync {
            count: 3,
            updated_at: 9_999_999_999_999,
        };

        assert!(merge_progression_sync_state(&db_b, &remote).unwrap());
        // Second identical merge is a no-op
        assert!(!merge_progression_sync_state(&db_b, &remote).unwrap());

        // Merging a higher best_cpm for the same silver exam updates cleanly
        let mut better = remote.clone();
        better.passed_exams[0].best_cpm = 175.0;
        assert!(merge_progression_sync_state(&db_b, &better).unwrap());

        let pb = get_progression(&db_b).unwrap();
        assert!(pb.checked_in_today);
        assert_eq!(pb.equipped.key_effect, "aqua_ripple");
        assert_eq!(pb.streak_shields, 3);
        assert_eq!(pb.passed_exams.len(), 1);
        assert!((pb.passed_exams[0].best_cpm - 175.0).abs() < 0.01);
    }
}
