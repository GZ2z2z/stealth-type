pub struct RewardCatalogEntry {
    pub id: &'static str,
    pub category: &'static str,
    pub rarity: &'static str,
    pub name: &'static str,
    pub description: &'static str,
    pub cost_coins: i64,
    pub preview_token: &'static str,
    pub repeatable: bool,
    pub unlock_requirement: Option<&'static str>,
    pub series_tag: Option<&'static str>,
    pub badge_text: Option<&'static str>,
    pub sort_order: i32,
    pub is_limited: bool,
    pub is_active: bool,
}

#[allow(clippy::too_many_arguments)]
const fn item(
    id: &'static str,
    category: &'static str,
    rarity: &'static str,
    name: &'static str,
    description: &'static str,
    cost_coins: i64,
    series_tag: &'static str,
    badge_text: Option<&'static str>,
    sort_order: i32,
    is_limited: bool,
) -> RewardCatalogEntry {
    RewardCatalogEntry {
        id,
        category,
        rarity,
        name,
        description,
        cost_coins,
        preview_token: id,
        repeatable: false,
        unlock_requirement: None,
        series_tag: Some(series_tag),
        badge_text,
        sort_order,
        is_limited,
        is_active: true,
    }
}

const fn with_unlock(
    entry: RewardCatalogEntry,
    unlock_requirement: &'static str,
) -> RewardCatalogEntry {
    RewardCatalogEntry {
        unlock_requirement: Some(unlock_requirement),
        ..entry
    }
}

const fn consumable(
    id: &'static str,
    rarity: &'static str,
    name: &'static str,
    description: &'static str,
    cost_coins: i64,
    badge_text: Option<&'static str>,
    sort_order: i32,
) -> RewardCatalogEntry {
    RewardCatalogEntry {
        id,
        category: "consumable",
        rarity,
        name,
        description,
        cost_coins,
        preview_token: id,
        repeatable: true,
        unlock_requirement: None,
        series_tag: Some("utility"),
        badge_text,
        sort_order,
        is_limited: false,
        is_active: true,
    }
}

/// Complete shop catalog: 94 items across 7 categories.
/// - key_effect:     30 (9 existing + 21 new)
/// - keyboard_style: 30 (5 families × 6 each, 1 free starter per family)
/// - hand_material:   7
/// - desk_theme:      7
/// - sound_pack:     12
/// - rank_frame:      6
/// - consumable:      2
pub const REWARD_CATALOG: [RewardCatalogEntry; 94] = [
    // ==================== key_effect (30) ====================
    // Common (6)
    item("none", "key_effect", "common", "极简纯净", "无额外粒子覆盖，专注纯粹的机械键帽下压与回弹反馈", 0, "starter", None, 10, false),
    item("soft_glow", "key_effect", "common", "柔和光晕", "键帽中心散开温柔晕光，静谧不刺眼", 160, "minimal", Some("新"), 11, false),
    item("paper_puff", "key_effect", "common", "纸韵微尘", "轻盈雾白微尘自指尖扬起，极低视觉干扰", 200, "minimal", Some("新"), 12, false),
    item("chalk_tap", "key_effect", "common", "粉笔轻点", "哑光粉尘短距四散，还原黑板书写触感", 240, "minimal", Some("新"), 13, false),
    item("mint_dot", "key_effect", "common", "薄荷气泡", "三四颗清凉薄荷微泡轻盈浮升", 280, "nature", Some("新"), 14, false),
    item("amber_pulse", "key_effect", "common", "琥珀微环", "暖金单层细环瞬时收放，节奏鲜明", 300, "ember", Some("新"), 15, false),
    // Rare (7)
    item("aqua_ripple", "key_effect", "rare", "清泉水波纹", "每次敲击绽放三层柔滑青碧水波涟漪，静谧通透", 550, "nature", None, 20, false),
    item("leaf_drift", "key_effect", "rare", "翠叶轻旋", "嫩绿细叶随落键螺旋飘落，生机盎然", 420, "nature", Some("新"), 21, false),
    item("snow_flurry", "key_effect", "rare", "初雪微晶", "六角雪屑缓缓飘散，冷冽清澈", 460, "frost", Some("新"), 22, false),
    item("rain_splash", "key_effect", "rare", "细雨溅珠", "竖直雨丝落点反弹细碎水珠", 500, "nature", Some("新"), 23, false),
    item("bamboo_wind", "key_effect", "rare", "竹影扫风", "翠竹弧线风刃掠过键面，干脆利落", 540, "oriental", Some("新"), 24, false),
    item("pixel_pop", "key_effect", "rare", "像素方块", "8-bit 彩色方格弹跳消散，复古街机感十足", 580, "retro", Some("新"), 25, false),
    item("confetti_mini", "key_effect", "rare", "彩屑轻扬", "迷你几何彩带向上翻飞，击键自带庆典氛围", 620, "party", Some("新"), 26, false),
    // Epic (8)
    item("spark_firework", "key_effect", "epic", "余烬烟花", "炽橙与琥珀金火星自键帽四周迸射，自带微重力弧线拖尾", 800, "ember", None, 30, false),
    item("plasma_ring", "key_effect", "epic", "霓虹冲击波", "高能双色能量冲击环叠加星芒闪烁，高速连击极具张力", 960, "cyber", None, 31, false),
    item("sakura_petals", "key_effect", "epic", "落樱微风", "半透明樱瓣随每次落键轻盈旋舞飘散，浪漫灵动", 1200, "sakura", None, 32, false),
    item("maple_autumn", "key_effect", "epic", "霜枫晚照", "丹红枫叶随落键旋转散落，秋韵浓烈", 840, "nature", Some("新"), 33, false),
    item("bubble_gum", "key_effect", "epic", "幻彩泡泡", "彩虹薄膜气泡膨胀后轻盈破裂，透出微光", 920, "dream", Some("新"), 34, false),
    item("sonic_boom", "key_effect", "epic", "音爆气浪", "双椭圆压缩气浪与锐利激波线横扫键帽", 1020, "scifi", Some("新"), 35, false),
    item("prism_shards", "key_effect", "epic", "棱镜碎晶", "三角玻璃折射碎片高速迸射闪烁", 1120, "crystal", Some("新"), 36, false),
    item("heart_bloom", "key_effect", "epic", "绯心轻跃", "柔粉心形粒子轻弹淡出，温暖灵动", 1220, "sakura", Some("新"), 37, false),
    // Legendary (9)
    item("cyber_matrix", "key_effect", "legendary", "代码光粒", "赛博青绿像素光粒与上升流光线条自键位升腾", 1600, "cyber", Some("典藏"), 40, false),
    item("starlight_burst", "key_effect", "legendary", "星河碎屑", "金蓝微星与流光闪烁散落，静谧绚烂", 1800, "cosmos", Some("典藏"), 41, false),
    item("ink_splash", "key_effect", "legendary", "水墨晕染", "东方淡墨宣纸涟漪与飞墨水滴扩散", 1900, "oriental", Some("典藏"), 42, false),
    item("lightning_arc", "key_effect", "legendary", "紫电雷弧", "锐利紫青折线电弧瞬时划过键帽，极客张力十足", 2400, "storm", Some("限定"), 43, true),
    item("aurora_ribbon", "key_effect", "legendary", "极光绸带", "流光青紫弧带横曳键面，如北境天幕流动", 1500, "cosmos", Some("新·典藏"), 44, false),
    item("meteor_shower", "key_effect", "legendary", "流星斜坠", "细长拖尾流星交叉划落，击键如许愿星雨", 1750, "cosmos", Some("新·典藏"), 45, false),
    item("phoenix_ember", "key_effect", "legendary", "凤凰羽火", "绯金双翼羽形焰屑炽烈升腾，燃感爆棚", 2000, "ember", Some("新·典藏"), 46, false),
    item("frost_nova", "key_effect", "legendary", "寒霜新星", "冰蓝辐射晶棘配合寒雾环迅猛扩散", 2300, "frost", Some("新·典藏"), 47, false),
    item("void_vortex", "key_effect", "legendary", "虚空星旋", "紫金螺旋星尘向心坍缩后微爆释放", 2800, "ultimate", Some("至尊"), 48, true),

    // ==================== keyboard_style (30 = 5 × 6) ====================
    // 1. 2D Flat / Vector (6)
    item("kbd_2d_paper", "keyboard_style", "common", "纸感平面 · 素白", "极简 2D 无阴影线稿键帽，如绘于素白稿纸之上", 0, "2d", Some("2D"), 100, false),
    item("kbd_2d_blueprint", "keyboard_style", "common", "工程蓝图", "制图青蓝细线与坐标刻度底纹，理工浪漫", 180, "2d", Some("2D"), 101, false),
    item("kbd_2d_mono_ink", "keyboard_style", "common", "墨线速写", "粗描边黑白漫画平涂风格，轮廓锐利分明", 260, "2d", Some("2D"), 102, false),
    item("kbd_2d_retro_ui", "keyboard_style", "rare", "复古像素板", "经典 90 年代灰白直角立体窗框像素风", 480, "2d", Some("2D"), 103, false),
    item("kbd_2d_neon_wire", "keyboard_style", "epic", "霓虹线框", "纯暗矢量底色搭配青粉双色发光轮廓", 880, "2d", Some("2D"), 104, false),
    item("kbd_2d_bauhaus", "keyboard_style", "legendary", "包豪斯构成", "红黄蓝几何色块艺术分区，极具设计收藏感", 1600, "2d", Some("2D·典藏"), 105, false),
    // 2. 3D Sculpted / Isometric (6)
    item("kbd_3d_studio", "keyboard_style", "common", "经典立体 · 工作室", "StealthType 标志性 3D 雕刻 PBT 键帽与铝合金壳体", 0, "3d", Some("3D"), 110, false),
    item("kbd_3d_ceramic", "keyboard_style", "common", "温润陶瓷白", "高光釉面厚壁弧面键帽，温润如白瓷器皿", 240, "3d", Some("3D"), 111, false),
    item("kbd_3d_pudding", "keyboard_style", "rare", "冰晶布丁键", "上层哑光、下层半透裙边渐变，光感通透", 450, "3d", Some("3D"), 112, false),
    item("kbd_3d_clay", "keyboard_style", "rare", "软萌粘土风", "圆润膨化莫兰迪糖霜色块与柔和立体投影", 620, "3d", Some("3D"), 113, false),
    item("kbd_3d_obsidian", "keyboard_style", "epic", "曜石浮雕", "深灰立体倒角键帽配合琥珀金侧壁反光", 1100, "3d", Some("3D"), 114, false),
    item("kbd_3d_holo_prism", "keyboard_style", "legendary", "全息棱镜立方", "多面折射虹彩立体键帽搭配悬浮底光", 2200, "3d", Some("3D·典藏"), 115, false),
    // 3. Mechanical (6)
    item("kbd_mech_classic", "keyboard_style", "common", "经典灰白 60%", "传统 PBT 灰白双色阶梯键帽搭配亮橙 Esc", 0, "mechanical", Some("机械"), 120, false),
    item("kbd_mech_gasket_tea", "keyboard_style", "common", "抹茶 Gasket", "奶白与抹茶绿撞色高框体，内陷定位板层次丰富", 280, "mechanical", Some("机械"), 121, false),
    item("kbd_mech_retro_9009", "keyboard_style", "rare", "复古米灰 9009", "经典热升华复古米灰与红绿点缀功能键", 520, "mechanical", Some("机械"), 122, false),
    item("kbd_mech_clear_pc", "keyboard_style", "epic", "全透亚克力 PC", "半透磨砂 PC 壳体搭配柔和冰青底灯透光", 920, "mechanical", Some("机械"), 123, false),
    item("kbd_mech_cyber_rgb", "keyboard_style", "epic", "赛博侧刻 RGB", "黑曜键帽搭配侧刻字符与流光缝隙灯效", 1280, "mechanical", Some("机械"), 124, false),
    item("kbd_mech_brass_relic", "keyboard_style", "legendary", "铜定位典藏", "黑金球帽、露边黄铜定位板与暖金氛围背光", 2600, "mechanical", Some("机械·典藏"), 125, false),
    // 4. Membrane / Scissor-switch (6)
    item("kbd_mem_slim", "keyboard_style", "common", "轻薄剪刀脚 · 银灰", "超薄笔记本宽缝巧克力短键程布局，利落紧凑", 0, "membrane", Some("薄膜"), 130, false),
    item("kbd_mem_office", "keyboard_style", "common", "静音办公白", "一体式微弧低矮圆角键帽，温和安静", 200, "membrane", Some("薄膜"), 131, false),
    item("kbd_mem_milk_tea", "keyboard_style", "rare", "燕麦奶茶扁平", "温润暖米色圆角矮帽与柔顺短行程按压反馈", 420, "membrane", Some("薄膜"), 132, false),
    item("kbd_mem_slate_pro", "keyboard_style", "rare", "深空灰工作站", "极窄边框深灰背光剪刀脚，冷静专业", 580, "membrane", Some("薄膜"), 133, false),
    item("kbd_mem_waterproof", "keyboard_style", "epic", "雾透硅胶膜", "半透柔软硅胶覆膜波纹质感，防水防尘美学", 960, "membrane", Some("薄膜"), 134, false),
    item("kbd_mem_prism_ultra", "keyboard_style", "legendary", "超薄幻影翼", "纤薄玻璃触控边条搭配流光单键背光", 1850, "membrane", Some("薄膜·典藏"), 135, false),
    // 5. CNC Aluminum (6)
    item("kbd_alu_silver", "keyboard_style", "common", "阳极银铝坨坨", "冷冽银白喷砂铝合金厚框搭配精密高光倒角", 0, "aluminum", Some("铝合金"), 140, false),
    item("kbd_alu_titanium", "keyboard_style", "common", "钛灰拉丝", "金属横向细拉丝纹理机身与冷灰 PBT 键帽", 300, "aluminum", Some("铝合金"), 141, false),
    item("kbd_alu_forest", "keyboard_style", "rare", "墨绿阳极氧化", "客制化经典墨绿阳极铝壳搭配拉丝金饰条", 600, "aluminum", Some("铝合金"), 142, false),
    item("kbd_alu_copper_wave", "keyboard_style", "epic", "玫瑰金铜配重", "暖粉玫瑰金 CNC 倒角与侧翼黄铜配重饰边", 1080, "aluminum", Some("铝合金"), 143, false),
    item("kbd_alu_e_white", "keyboard_style", "epic", "电泳白旗舰", "丝滑电泳乳白厚边框搭配冰蓝侧翼灯带", 1250, "aluminum", Some("铝合金"), 144, false),
    item("kbd_alu_obsidian_gold", "keyboard_style", "legendary", "黑金 CNC 巅峰", "哑光黑阳极氧化机身、24K 金斜切腰线与呼吸底灯", 3200, "aluminum", Some("至尊·典藏"), 145, true),

    // ==================== hand_material (7) ====================
    item("frost", "hand_material", "common", "默认霜白", "柔和半透明磨砂玻璃手部材质，适配浅色与深色工作室", 0, "starter", None, 210, false),
    item("aurora", "hand_material", "rare", "极光青璃", "冷调青碧琉璃折射材质，自带精准青色边缘菲涅尔高光", 480, "nature", None, 220, false),
    item("jade_glass", "hand_material", "epic", "温润翡翠", "清透玉质翠绿半透玻璃与柔润白边高光", 820, "oriental", None, 230, false),
    item("ember", "hand_material", "epic", "熔岩炽橙", "暖阳琥珀熏玻璃质感，击键时透出炽热余烬光泽", 980, "ember", None, 240, false),
    item("rose_quartz", "hand_material", "epic", "绯樱粉晶", "浪漫玫瑰晶石质感与珠光樱粉菲涅尔边", 1150, "sakura", None, 250, false),
    item("obsidian_gold", "hand_material", "legendary", "曜石流金", "深邃黑曜烟熏玻璃搭配香槟金轮廓反光", 2000, "royal", Some("典藏"), 260, false),
    item("cobalt_neon", "hand_material", "legendary", "钴蓝全息", "深海电光蓝全息镀膜与冰青锐利轮廓", 2200, "cyber", Some("典藏"), 270, false),

    // ==================== desk_theme (7) ====================
    item("porcelain", "desk_theme", "common", "默认日光瓷白", "温润白瓷桌面与精雕点阵纹理，清透耐看", 0, "starter", None, 310, false),
    item("matcha", "desk_theme", "rare", "静谧抹茶", "低饱和静谧茶绿桌面氛围，长时间盲打更护眼", 400, "nature", None, 320, false),
    item("lavender", "desk_theme", "rare", "暮霭薰衣草", "淡雅雾紫柔光工作台，柔和放松", 450, "nature", None, 330, false),
    item("graphite", "desk_theme", "rare", "极简石墨", "冷灰阳极氧化铝桌垫与极简网格线条", 550, "studio", None, 340, false),
    item("ocean", "desk_theme", "epic", "深海蔚蓝", "冷静湖蓝点阵与清冽海洋气息台面", 880, "cosmos", None, 350, false),
    item("sakura", "desk_theme", "epic", "绯樱雾粉", "柔和樱霞暖粉点阵台面，搭配落樱特效绝配", 1050, "sakura", None, 360, false),
    item("sunset", "desk_theme", "epic", "暖阳余烬", "落日暖调橙金工作台光影，充满律动活力", 1280, "ember", None, 370, false),

    // ==================== sound_pack (12) ====================
    item("thock", "sound_pack", "common", "深空厚轴", "厚润低频腔体闷响，柔和不刺耳", 0, "starter", None, 410, false),
    item("click", "sound_pack", "common", "清脆青轴", "明快利落的高频段落敲击声", 0, "starter", None, 420, false),
    item("soft", "sound_pack", "common", "轻柔静音", "极低音量微阻尼触感音，适合夜间专注", 0, "starter", None, 430, false),
    item("bamboo", "sound_pack", "common", "竹林空响", "竹节轻叩，带一丝空心回弹", 0, "resonance", Some("新声"), 431, false),
    item("typewriter", "sound_pack", "rare", "复古打字机", "老式打字机键盘的干脆触底声，叠加机械回响", 520, "retro", None, 440, false),
    item("marble", "sound_pack", "rare", "麻将音 HiFi", "坚实饱满的触底声，尾音清亮短促", 600, "hifi", None, 450, false),
    item("bubble", "sound_pack", "rare", "深海气泡", "圆润轻快的键帽音，空格带一声低沉的轻叩", 420, "resonance", Some("新声"), 451, false),
    item("tactile", "sound_pack", "epic", "提前段落茶轴", "茶轴实录，段落清晰，回弹温和", 850, "hifi", None, 460, false),
    item("creamy", "sound_pack", "epic", "糯米麻薯轴", "温润绵密线性闷音，顺滑饱满无杂音", 1000, "hifi", None, 470, false),
    item("copper", "sound_pack", "epic", "黄铜齿轮", "复古机械键的金属撞击，尾音略长", 800, "resonance", Some("新声"), 471, false),
    item("crystal", "sound_pack", "legendary", "冰晶微光轴", "晶莹剔透高频泛音与清冽短促触底声", 1650, "cosmos", Some("典藏"), 480, false),
    item("prism", "sound_pack", "legendary", "极光折射", "清亮的双层键帽声，松键轻盈", 1350, "resonance", Some("新声"), 481, false),

    // ==================== rank_frame (6) ====================
    item("default", "rank_frame", "common", "标准段位徽章", "经典多面体金属段位纹章边框", 0, "starter", None, 510, false),
    item("ember_ring", "rank_frame", "rare", "余烬光环", "炽橙光晕环绕段位徽章，彰显高能连击状态", 600, "ember", None, 520, false),
    item("frost_halo", "rank_frame", "epic", "冰霜圣环", "双层晶蓝雪光圆环，冷静优雅", 900, "cosmos", None, 530, false),
    item("teal_prism", "rank_frame", "epic", "青棱晶体", "精密切割青绿棱镜边框，随光影流转折射", 1100, "cyber", None, 540, false),
    with_unlock(item("obsidian_crown", "rank_frame", "legendary", "大师鎏金冠", "曜石黑底与鎏金冠冕边框，大师级荣耀象征", 2800, "royal", Some("典藏"), 550, false), "rank:master"),
    with_unlock(item("phoenix_wings", "rank_frame", "legendary", "赤凰羽翼", "绯金双翼环绕段位纹章，王者风范", 3200, "royal", Some("至尊"), 560, false), "rank:challenger"),

    // ==================== consumable (2) ====================
    consumable("streak_shield", "common", "连胜保护卡 +1", "漏打 1 天时在次日打卡自动抵扣，守住连续打卡记录（可重复兑换）", 240, None, 610),
    consumable("streak_shield_bundle", "rare", "连胜保护卡 ×3 礼盒", "一次补充 3 张连胜保护卡，立省 70 积分（可重复兑换）", 650, Some("超值"), 620),
];
