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

const fn kit(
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
        repeatable: false,
        unlock_requirement: None,
        series_tag: Some("utility"),
        badge_text,
        sort_order,
        is_limited: false,
        is_active: true,
    }
}

/// 60 effects, 60 keyboards, 14 hand materials, 14 desks, 24 sounds, 12 frames, 4 consumables.
pub static REWARD_CATALOG: [RewardCatalogEntry; 188] = [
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
    // Workshop additions
    item("kbd_ticket", "keyboard_style", "common", "票根旅行", "两侧半圆检票孔，虚线撕口接续整排座号", 200, "2d", Some("新品"), 150, false),
    item("kbd_origami", "keyboard_style", "common", "千纸折角", "翻折右上角，双色斜面像一叠手工折纸", 320, "2d", Some("新品"), 151, false),
    item("kbd_metro", "keyboard_style", "rare", "地铁换乘", "上下走线穿过车站圆点，功能键标出终点", 420, "2d", Some("新品"), 152, false),
    item("kbd_comic", "keyboard_style", "rare", "爆格漫画", "爆炸框与粗墨短排线，错位分镜一路翻页", 550, "2d", Some("新品"), 153, false),
    item("kbd_stamp", "keyboard_style", "epic", "海岛邮局", "邮票齿边配双圈邮戳，长键拉出海浪印记", 820, "2d", Some("新品"), 154, false),
    item("kbd_astrolabe", "keyboard_style", "legendary", "子午星图", "星盘弧肩与经纬细线，四角点亮北极星", 1450, "2d", Some("新品"), 155, false),
    item("kbd_toast", "keyboard_style", "common", "黄油吐司", "蓬松蘑菇顶搭配烤边，小块黄油落在角上", 260, "3d", Some("新品"), 156, false),
    item("kbd_jellycat", "keyboard_style", "rare", "猫咪果冻", "两只猫耳冒出弧面，键角藏着一抹胡须", 480, "3d", Some("新品"), 157, false),
    item("kbd_shell", "keyboard_style", "rare", "海扇珍珠贝", "扇形贝壳由底部收束，隆起的珠光骨线", 680, "3d", Some("新品"), 158, false),
    item("kbd_flask", "keyboard_style", "epic", "极地实验室", "玻璃瓶颈与液面刻度，蓝绿试剂沉在底部", 950, "3d", Some("新品"), 159, false),
    item("kbd_lantern", "keyboard_style", "epic", "上元灯会", "两端灯座夹着鼓腹灯笼，金线束起灯穗", 1340, "3d", Some("新品"), 160, false),
    item("kbd_floating", "keyboard_style", "legendary", "浮空群岛", "不规则岩台与底部冰锥，晶面在斜视角交错", 2280, "3d", Some("新品"), 161, false),
    item("kbd_cassette", "keyboard_style", "common", "录音带甲板", "双卷轴窗与斜边磁带仓，低位侧刻字母", 320, "mechanical", Some("新品"), 162, false),
    item("kbd_shogi", "keyboard_style", "rare", "将棋工房", "将棋驹五角斜肩，楔形木片沿纵轴排布", 450, "mechanical", Some("新品"), 163, false),
    item("kbd_camera", "keyboard_style", "rare", "旁轴取景器", "取景器凸台、对焦角标与红色快门键", 620, "mechanical", Some("新品"), 164, false),
    item("kbd_buckle", "keyboard_style", "epic", "越野背带", "两侧束带卡槽，双排铆钉锁住宽边键帽", 850, "mechanical", Some("新品"), 165, false),
    item("kbd_piston", "keyboard_style", "epic", "直列引擎", "活塞环切入两侧，顶部双条刻线配深键程", 1180, "mechanical", Some("新品"), 166, false),
    item("kbd_fortress", "keyboard_style", "legendary", "发条城堡", "城垛阶梯与拱门压印，深裙边如吊桥落下", 2150, "mechanical", Some("新品"), 167, false),
    item("kbd_envelope", "keyboard_style", "common", "航空信笺", "折封信角与信封盖，扁平短行程", 180, "membrane", Some("新品"), 168, false),
    item("kbd_bandage", "keyboard_style", "common", "急救贴", "圆头胶布搭配两列透气孔，软弹薄膜", 340, "membrane", Some("新品"), 169, false),
    item("kbd_pebble", "keyboard_style", "rare", "潮间卵石", "不对称水磨鹅卵石，浅弧高光沿边滚动", 460, "membrane", Some("新品"), 170, false),
    item("kbd_bowtie", "keyboard_style", "rare", "蝴蝶结", "双侧宽翼向中央收腰，缎带绕过字母", 660, "membrane", Some("新品"), 171, false),
    item("kbd_visor", "keyboard_style", "epic", "飞行目镜", "流线镜片下缘留出鼻托，双侧反光标记", 930, "membrane", Some("新品"), 172, false),
    item("kbd_stingray", "keyboard_style", "legendary", "深海蝠鲼", "弧面翼尖下掠，中央流光脊伸出短尾", 1830, "membrane", Some("新品"), 173, false),
    item("kbd_washer", "keyboard_style", "common", "六角螺帽", "横向六边螺帽，边上刻有扭矩对位线", 330, "aluminum", Some("新品"), 174, false),
    item("kbd_viaduct", "keyboard_style", "rare", "铁路高架", "双桥墩跨过底部圆拱，金属轨道连成一排", 550, "aluminum", Some("新品"), 175, false),
    item("kbd_razor", "keyboard_style", "epic", "剃刀锋线", "双刃剖面与定位凹口，冷光沿刃背掠过", 800, "aluminum", Some("新品"), 176, false),
    item("kbd_vault", "keyboard_style", "epic", "金库密码盘", "八角转盘切出四处定位齿，环绕读数刻度", 1050, "aluminum", Some("新品"), 177, false),
    item("kbd_pagoda", "keyboard_style", "legendary", "飞檐斗拱", "两端屋檐反翘，重叠屋脊与朱漆门框", 1600, "aluminum", Some("新品"), 178, false),
    item("kbd_rocket", "keyboard_style", "legendary", "深空推进器", "火箭整流罩与双翼喷口，侧刻键映出尾焰", 2700, "aluminum", Some("新品"), 179, false),
    item("paw", "key_effect", "common", "奶猫巡游", "肉垫小脚印左右交替向前", 180, "atelier", Some("新品"), 50, false),
    item("focus", "key_effect", "common", "快门合焦", "四角取景框吸合，中心确认点闪亮", 210, "atelier", Some("新品"), 51, false),
    item("zip", "key_effect", "common", "拉链咬合", "左右两排齿依次咬合", 230, "atelier", Some("新品"), 52, false),
    item("seed", "key_effect", "common", "豌豆出芽", "豆茎伸长，两片嫩叶向外舒展", 260, "atelier", Some("新品"), 53, false),
    item("swing", "key_effect", "common", "牛顿摆", "摆球相碰，两端交替荡开", 300, "atelier", Some("新品"), 54, false),
    item("seal", "key_effect", "common", "朱砂落款", "方印转正压下，双框里落下一枚篆文", 330, "atelier", Some("新品"), 55, false),
    item("frog", "key_effect", "rare", "青蛙跳水", "小蛙抛物线入水，水面荡开波纹", 390, "atelier", Some("新品"), 56, false),
    item("fish", "key_effect", "rare", "锦鲤摆尾", "鱼尾左右摆动，游过一段弯弧", 430, "atelier", Some("新品"), 57, false),
    item("kite", "key_effect", "rare", "风筝线", "菱形纸鸢带着蝴蝶结摇曳升空", 480, "atelier", Some("新品"), 58, false),
    item("plane", "key_effect", "rare", "纸飞机", "纸飞机沿虚线弧轨翻飞", 510, "atelier", Some("新品"), 59, false),
    item("toast_pop", "key_effect", "rare", "吐司机", "面包弹起翻转，掉落三粒面包屑", 540, "atelier", Some("新品"), 60, false),
    item("radar", "key_effect", "rare", "绿洲雷达", "扇形扫描命中两处回波", 590, "atelier", Some("新品"), 61, false),
    item("dna", "key_effect", "rare", "双股螺旋", "两条空间曲线翻转，碱基横桥依次接通", 640, "atelier", Some("新品"), 62, false),
    item("yo_yo", "key_effect", "rare", "溜溜球", "绳线放长，双圈飞轮触底回收", 680, "atelier", Some("新品"), 63, false),
    item("comet_cat", "key_effect", "epic", "猫尾彗星", "猫脸拖着波浪尾巴划出弧线", 760, "atelier", Some("新品"), 64, false),
    item("pacific", "key_effect", "epic", "海浪白帆", "帆船冲上浪尖，船帆顺风倾转", 820, "atelier", Some("新品"), 65, false),
    item("bloom", "key_effect", "epic", "蓝花楹", "五片花瓣绕着花蕊逐瓣打开", 860, "atelier", Some("新品"), 66, false),
    item("circuit", "key_effect", "epic", "逻辑门", "电流沿直角支路依次点亮端子", 920, "atelier", Some("新品"), 67, false),
    item("shutter", "key_effect", "epic", "光圈叶片", "六片镜头叶片围绕光心收放", 970, "atelier", Some("新品"), 68, false),
    item("lantern_fx", "key_effect", "epic", "放河灯", "暖色灯笼缓升，灯芯摆动，穗子随风", 1040, "atelier", Some("新品"), 69, false),
    item("crane", "key_effect", "epic", "折鹤", "纸鹤振动双翼向斜上方滑翔", 1170, "atelier", Some("新品"), 70, false),
    item("hourglass", "key_effect", "epic", "沙漏翻转", "玻璃沙漏翻身，细沙流入下舱", 1240, "atelier", Some("新品"), 71, false),
    item("saturn", "key_effect", "epic", "土星过境", "星环倾斜，一颗小卫星绕行", 1330, "atelier", Some("新品"), 72, false),
    item("butterfly", "key_effect", "legendary", "蓝闪蝶", "蝶翼掠过指尖，开合间显出眼斑", 1460, "atelier", Some("新品"), 73, false),
    item("carousel", "key_effect", "legendary", "旋转木马", "旋转伞盖下吊椅交错起伏", 1580, "atelier", Some("新品"), 74, false),
    item("tunnel", "key_effect", "legendary", "超空间门", "多层方形门框像隧道般穿越", 1660, "atelier", Some("新品"), 75, false),
    item("dragon", "key_effect", "legendary", "龙鳞游弋", "游龙摆动分节身躯，双角引路", 1820, "atelier", Some("新品"), 76, false),
    item("eclipse", "key_effect", "legendary", "日全食", "暗月掠过日轮，接触点爆出星芒", 1930, "atelier", Some("新品"), 77, false),
    item("orrery", "key_effect", "legendary", "行星仪", "三重交叉轨道托起不同速度的行星", 2100, "atelier", Some("新品"), 78, false),
    item("mandala", "key_effect", "legendary", "万花镜", "八组菱形镜片反向旋开，嵌套成花窗", 2400, "atelier", Some("新品"), 79, false),
    item("felt", "sound_pack", "common", "毡垫木槌", "软毡吞掉高频，松键只留轻擦声", 0, "atelier", Some("新品"), 482, false),
    item("sand", "sound_pack", "common", "雪地脚步", "细碎冰粒在脚下压实，抬脚时松散回落", 260, "atelier", Some("新品"), 483, false),
    item("paper", "sound_pack", "common", "纸页翻角", "短促折纸脆响，松开后纸页沙沙掠过", 320, "atelier", Some("新品"), 484, false),
    item("camera_snap", "sound_pack", "rare", "胶片快门", "双帘先后落下，回车带有过片棘轮声", 450, "atelier", Some("新品"), 485, false),
    item("soda", "sound_pack", "rare", "汽水开盖", "低压爆破接一小段泄气嘶声", 500, "atelier", Some("新品"), 486, false),
    item("paw_pad", "sound_pack", "rare", "猫爪软糖", "肉垫闷扑与橡胶上滑啾声，空格低声弹跳", 560, "atelier", Some("新品"), 487, false),
    item("spring", "sound_pack", "rare", "弹簧玩具", "俯冲的金属弹簧颤音，松开反向弹起", 690, "atelier", Some("新品"), 488, false),
    item("arcade", "sound_pack", "epic", "像素投币", "方波逐阶跳升，退格倒放，回车多一级", 790, "atelier", Some("新品"), 489, false),
    item("sonar", "sound_pack", "epic", "潜艇声呐", "水下敲击和短促延迟回声，空格更深沉", 860, "atelier", Some("新品"), 490, false),
    item("porcelain_tap", "sound_pack", "epic", "茶盏碰瓷", "瓷面多重泛音轻撞，带一声短促杯沿回碰", 960, "atelier", Some("新品"), 491, false),
    item("clockwork", "sound_pack", "epic", "怀表擒纵", "左右字母区交替滴答，空格上弦，回车落锁", 1150, "atelier", Some("新品"), 492, false),
    item("teleport", "sound_pack", "legendary", "量子跃迁", "双声束交叉扫频，连打时拉开音束间距", 1580, "atelier", Some("新品"), 493, false),
    item("linen", "hand_material", "rare", "斜纹亚麻", "双向交织的纤维沿指节铺开，保留柔和漫反射", 380, "atelier", Some("新品"), 271, false),
    item("topo", "hand_material", "rare", "地貌测绘", "等高线顺手背起伏，提示指尖亮起橙色", 540, "atelier", Some("新品"), 272, false),
    item("kintsugi", "hand_material", "epic", "金缮青瓷", "细金裂纹沿不规则瓷片边缘交错", 760, "atelier", Some("新品"), 273, false),
    item("scan", "hand_material", "epic", "扫描投影", "半透明扫描线与高亮侧缘勾勒出掌骨轮廓", 890, "atelier", Some("新品"), 274, false),
    item("lapis", "hand_material", "epic", "星砂琉璃", "深色玻璃内部撒入疏密不一的金色矿砂", 1150, "atelier", Some("新品"), 275, false),
    item("carbon", "hand_material", "epic", "赛车碳纤", "斜向编织的纤维束交替反光，指尖亮起红线", 1300, "atelier", Some("新品"), 276, false),
    item("opal", "hand_material", "legendary", "欧泊偏光", "珠母层随手势与法线偏转，从紫蓝流向蜜桃金", 1900, "atelier", Some("新品"), 277, false),
    item("dunes", "desk_theme", "common", "风积沙丘", "风刻等高线沿两侧沙脊蜿蜒", 300, "atelier", Some("新品"), 371, false),
    item("tracks", "desk_theme", "rare", "环形赛道", "弯道切入两角，内圈点缀斑马路肩", 400, "atelier", Some("新品"), 372, false),
    item("window", "desk_theme", "rare", "雨夜列车", "车窗水痕斜落在远处的城市灯影前", 560, "atelier", Some("新品"), 373, false),
    item("bamboo_desk", "desk_theme", "rare", "竹影窗棂", "竹节与成簇尖叶探入两侧窗格", 630, "atelier", Some("新品"), 374, false),
    item("starmap", "desk_theme", "epic", "南天星图", "星轨与星座连线铺开一张夜航图", 820, "atelier", Some("新品"), 375, false),
    item("waves", "desk_theme", "epic", "青海波", "靛蓝叠扇如海浪层层相扣", 970, "atelier", Some("新品"), 376, false),
    item("mountains", "desk_theme", "epic", "远山日出", "霞日穿过重峦，近处松林沿山脊展开", 1350, "atelier", Some("新品"), 377, false),
    item("laurel", "rank_frame", "rare", "月桂桂冠", "双枝向上合拢，叶脉依次闪动", 540, "atelier", Some("新品"), 561, false),
    item("helm", "rank_frame", "rare", "远航舵轮", "八柄木舵缓缓转动，黄铜包边", 690, "atelier", Some("新品"), 562, false),
    item("lotus", "rank_frame", "epic", "莲华宝座", "内外两层莲瓣环绕徽记舒展", 910, "atelier", Some("新品"), 563, false),
    item("gear", "rank_frame", "epic", "精工擒纵", "十二齿黄铜轮与铆钉圈反向旋转", 1160, "atelier", Some("新品"), 564, false),
    item("bat", "rank_frame", "legendary", "夜巡蝠翼", "骨翼伸展，尖钩膜翼轻轻拍动", 1520, "atelier", Some("新品"), 565, false),
    item("chronos", "rank_frame", "legendary", "星辰时计", "罗马刻度与长短指针环绕段位盘", 2120, "atelier", Some("新品"), 566, false),
    kit("field_kit", "rare", "拟音采集券", "一次解锁雪地脚步和纸页翻角，已拥有任一款时不可兑换", 460, Some("新品"), 630),
    kit("voyage_kit", "legendary", "夜航布景券", "一次解锁南天星图和土星过境，已拥有任一款时不可兑换", 1680, Some("新品"), 631),
];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn catalog_sort_orders_are_category_grouped_and_kits_not_repeatable() {
        for entry in &REWARD_CATALOG {
            match entry.category {
                "key_effect" => assert!((10..=99).contains(&entry.sort_order), "{}={}", entry.id, entry.sort_order),
                "keyboard_style" => assert!((100..=199).contains(&entry.sort_order), "{}={}", entry.id, entry.sort_order),
                "hand_material" => assert!((200..=299).contains(&entry.sort_order), "{}={}", entry.id, entry.sort_order),
                "desk_theme" => assert!((300..=399).contains(&entry.sort_order), "{}={}", entry.id, entry.sort_order),
                "sound_pack" => assert!((400..=499).contains(&entry.sort_order), "{}={}", entry.id, entry.sort_order),
                "rank_frame" => assert!((500..=599).contains(&entry.sort_order), "{}={}", entry.id, entry.sort_order),
                "consumable" => assert!((600..=699).contains(&entry.sort_order), "{}={}", entry.id, entry.sort_order),
                other => panic!("unexpected category {}", other),
            }
        }
        let max_starter_sound = REWARD_CATALOG
            .iter()
            .filter(|e| e.category == "sound_pack" && e.series_tag == Some("starter") || (e.category == "sound_pack" && e.id == "bamboo"))
            .map(|e| e.sort_order)
            .max()
            .unwrap();
        for entry in REWARD_CATALOG.iter().filter(|e| e.category == "sound_pack" && e.series_tag == Some("atelier")) {
            assert!(entry.sort_order > max_starter_sound, "{} must sort after starter sounds", entry.id);
        }
        for kit_id in ["field_kit", "voyage_kit"] {
            let entry = REWARD_CATALOG.iter().find(|e| e.id == kit_id).unwrap();
            assert!(!entry.repeatable, "{} must not be repeatable", kit_id);
        }
        for shield_id in ["streak_shield", "streak_shield_bundle"] {
            let entry = REWARD_CATALOG.iter().find(|e| e.id == shield_id).unwrap();
            assert!(entry.repeatable, "{} must remain repeatable", shield_id);
        }
    }
}
