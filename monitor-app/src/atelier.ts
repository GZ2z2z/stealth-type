// New workshop designs. The desktop prices and product IDs are checked against catalog.rs in tests.
export const boards = [
  { id: 'kbd_ticket', name: '票根旅行', description: '两侧半圆检票孔，虚线撕口接续整排座号', costCoins: 200, rarity: 'common', seriesTag: '2d', sortOrder: 150, a: '#e65c42', b: '#178888' },
  { id: 'kbd_origami', name: '千纸折角', description: '翻折右上角，双色斜面像一叠手工折纸', costCoins: 320, rarity: 'common', seriesTag: '2d', sortOrder: 151, a: '#fd8259', b: '#399dba' },
  { id: 'kbd_metro', name: '地铁换乘', description: '上下走线穿过车站圆点，功能键标出终点', costCoins: 420, rarity: 'rare', seriesTag: '2d', sortOrder: 152, a: '#01b995', b: '#f7aa21' },
  { id: 'kbd_comic', name: '爆格漫画', description: '爆炸框与粗墨短排线，错位分镜一路翻页', costCoins: 550, rarity: 'rare', seriesTag: '2d', sortOrder: 153, a: '#ec3a56', b: '#ffc641' },
  { id: 'kbd_stamp', name: '海岛邮局', description: '邮票齿边配双圈邮戳，长键拉出海浪印记', costCoins: 820, rarity: 'epic', seriesTag: '2d', sortOrder: 154, a: '#3289ce', b: '#f76960' },
  { id: 'kbd_astrolabe', name: '子午星图', description: '星盘弧肩与经纬细线，四角点亮北极星', costCoins: 1450, rarity: 'legendary', seriesTag: '2d', sortOrder: 155, a: '#aa8bff', b: '#49dee4' },
  { id: 'kbd_toast', name: '黄油吐司', description: '蓬松蘑菇顶搭配烤边，小块黄油落在角上', costCoins: 260, rarity: 'common', seriesTag: '3d', sortOrder: 156, a: '#f8ae43', b: '#e67944' },
  { id: 'kbd_jellycat', name: '猫咪果冻', description: '两只猫耳冒出弧面，键角藏着一抹胡须', costCoins: 480, rarity: 'rare', seriesTag: '3d', sortOrder: 157, a: '#f68cae', b: '#76ccca' },
  { id: 'kbd_shell', name: '海扇珍珠贝', description: '扇形贝壳由底部收束，隆起的珠光骨线', costCoins: 680, rarity: 'rare', seriesTag: '3d', sortOrder: 158, a: '#18bec9', b: '#fe91aa' },
  { id: 'kbd_flask', name: '极地实验室', description: '玻璃瓶颈与液面刻度，蓝绿试剂沉在底部', costCoins: 950, rarity: 'epic', seriesTag: '3d', sortOrder: 159, a: '#32ccaa', b: '#518ee4' },
  { id: 'kbd_lantern', name: '上元灯会', description: '两端灯座夹着鼓腹灯笼，金线束起灯穗', costCoins: 1340, rarity: 'epic', seriesTag: '3d', sortOrder: 160, a: '#ff8e39', b: '#e94e53' },
  { id: 'kbd_floating', name: '浮空群岛', description: '不规则岩台与底部冰锥，晶面在斜视角交错', costCoins: 2280, rarity: 'legendary', seriesTag: '3d', sortOrder: 161, a: '#53dcd2', b: '#bd93ff' },
  { id: 'kbd_cassette', name: '录音带甲板', description: '双卷轴窗与斜边磁带仓，低位侧刻字母', costCoins: 320, rarity: 'common', seriesTag: 'mechanical', sortOrder: 162, a: '#ee8544', b: '#7ac5d0' },
  { id: 'kbd_shogi', name: '将棋工房', description: '将棋驹五角斜肩，楔形木片沿纵轴排布', costCoins: 450, rarity: 'rare', seriesTag: 'mechanical', sortOrder: 163, a: '#d09c53', b: '#cb4f3b' },
  { id: 'kbd_camera', name: '旁轴取景器', description: '取景器凸台、对焦角标与红色快门键', costCoins: 620, rarity: 'rare', seriesTag: 'mechanical', sortOrder: 164, a: '#f7404e', b: '#3ca79a' },
  { id: 'kbd_buckle', name: '越野背带', description: '两侧束带卡槽，双排铆钉锁住宽边键帽', costCoins: 850, rarity: 'epic', seriesTag: 'mechanical', sortOrder: 165, a: '#eca335', b: '#739e76' },
  { id: 'kbd_piston', name: '直列引擎', description: '活塞环切入两侧，顶部双条刻线配深键程', costCoins: 1180, rarity: 'epic', seriesTag: 'mechanical', sortOrder: 166, a: '#fb632f', b: '#78bbdd' },
  { id: 'kbd_fortress', name: '发条城堡', description: '城垛阶梯与拱门压印，深裙边如吊桥落下', costCoins: 2150, rarity: 'legendary', seriesTag: 'mechanical', sortOrder: 167, a: '#e4b460', b: '#b088cf' },
  { id: 'kbd_envelope', name: '航空信笺', description: '折封信角与信封盖，扁平短行程', costCoins: 180, rarity: 'common', seriesTag: 'membrane', sortOrder: 168, a: '#438ace', b: '#e85756' },
  { id: 'kbd_bandage', name: '急救贴', description: '圆头胶布搭配两列透气孔，软弹薄膜', costCoins: 340, rarity: 'common', seriesTag: 'membrane', sortOrder: 169, a: '#fa9279', b: '#5fc8b0' },
  { id: 'kbd_pebble', name: '潮间卵石', description: '不对称水磨鹅卵石，浅弧高光沿边滚动', costCoins: 460, rarity: 'rare', seriesTag: 'membrane', sortOrder: 170, a: '#48b7c7', b: '#9cba79' },
  { id: 'kbd_bowtie', name: '蝴蝶结', description: '双侧宽翼向中央收腰，缎带绕过字母', costCoins: 660, rarity: 'rare', seriesTag: 'membrane', sortOrder: 171, a: '#db6bb5', b: '#8578f0' },
  { id: 'kbd_visor', name: '飞行目镜', description: '流线镜片下缘留出鼻托，双侧反光标记', costCoins: 930, rarity: 'epic', seriesTag: 'membrane', sortOrder: 172, a: '#28b4fb', b: '#e379ab' },
  { id: 'kbd_stingray', name: '深海蝠鲼', description: '弧面翼尖下掠，中央流光脊伸出短尾', costCoins: 1830, rarity: 'legendary', seriesTag: 'membrane', sortOrder: 173, a: '#1fe6d0', b: '#507aff' },
  { id: 'kbd_washer', name: '六角螺帽', description: '横向六边螺帽，边上刻有扭矩对位线', costCoins: 330, rarity: 'common', seriesTag: 'aluminum', sortOrder: 174, a: '#fd803c', b: '#778eab' },
  { id: 'kbd_viaduct', name: '铁路高架', description: '双桥墩跨过底部圆拱，金属轨道连成一排', costCoins: 550, rarity: 'rare', seriesTag: 'aluminum', sortOrder: 175, a: '#e29c44', b: '#627ccf' },
  { id: 'kbd_razor', name: '剃刀锋线', description: '双刃剖面与定位凹口，冷光沿刃背掠过', costCoins: 800, rarity: 'epic', seriesTag: 'aluminum', sortOrder: 176, a: '#5ec8ed', b: '#fd6b49' },
  { id: 'kbd_vault', name: '金库密码盘', description: '八角转盘切出四处定位齿，环绕读数刻度', costCoins: 1050, rarity: 'epic', seriesTag: 'aluminum', sortOrder: 177, a: '#efb544', b: '#41c7ab' },
  { id: 'kbd_pagoda', name: '飞檐斗拱', description: '两端屋檐反翘，重叠屋脊与朱漆门框', costCoins: 1600, rarity: 'legendary', seriesTag: 'aluminum', sortOrder: 178, a: '#e24f39', b: '#efc162' },
  { id: 'kbd_rocket', name: '深空推进器', description: '火箭整流罩与双翼喷口，侧刻键映出尾焰', costCoins: 2700, rarity: 'legendary', seriesTag: 'aluminum', sortOrder: 179, a: '#4acfeb', b: '#ff8a37' }
] as const;

export const effects = [
  { id: 'paw', name: '奶猫巡游', description: '肉垫小脚印左右交替向前', costCoins: 180, rarity: 'common', seriesTag: 'atelier', sortOrder: 50, a: '#f472a1', b: '#fbb18b' },
  { id: 'focus', name: '快门合焦', description: '四角取景框吸合，中心确认点闪亮', costCoins: 210, rarity: 'common', seriesTag: 'atelier', sortOrder: 51, a: '#12b8b0', b: '#eab308' },
  { id: 'zip', name: '拉链咬合', description: '左右两排齿依次咬合', costCoins: 230, rarity: 'common', seriesTag: 'atelier', sortOrder: 52, a: '#539dec', b: '#9c86fb' },
  { id: 'seed', name: '豌豆出芽', description: '豆茎伸长，两片嫩叶向外舒展', costCoins: 260, rarity: 'common', seriesTag: 'atelier', sortOrder: 53, a: '#36b576', b: '#b8cb32' },
  { id: 'swing', name: '牛顿摆', description: '摆球相碰，两端交替荡开', costCoins: 300, rarity: 'common', seriesTag: 'atelier', sortOrder: 54, a: '#d28b20', b: '#22b3be' },
  { id: 'seal', name: '朱砂落款', description: '方印转正压下，双框里落下一枚篆文', costCoins: 330, rarity: 'common', seriesTag: 'atelier', sortOrder: 55, a: '#e75543', b: '#ffbe58' },
  { id: 'frog', name: '青蛙跳水', description: '小蛙抛物线入水，水面荡开波纹', costCoins: 390, rarity: 'rare', seriesTag: 'atelier', sortOrder: 56, a: '#40bb62', b: '#1acabb' },
  { id: 'fish', name: '锦鲤摆尾', description: '鱼尾左右摆动，游过一段弯弧', costCoins: 430, rarity: 'rare', seriesTag: 'atelier', sortOrder: 57, a: '#fc743e', b: '#ffc648' },
  { id: 'kite', name: '风筝线', description: '菱形纸鸢带着蝴蝶结摇曳升空', costCoins: 480, rarity: 'rare', seriesTag: 'atelier', sortOrder: 58, a: '#ed586e', b: '#56b9e9' },
  { id: 'plane', name: '纸飞机', description: '纸飞机沿虚线弧轨翻飞', costCoins: 510, rarity: 'rare', seriesTag: 'atelier', sortOrder: 59, a: '#498af5', b: '#40c5ca' },
  { id: 'toast_pop', name: '吐司机', description: '面包弹起翻转，掉落三粒面包屑', costCoins: 540, rarity: 'rare', seriesTag: 'atelier', sortOrder: 60, a: '#f4a643', b: '#d9713a' },
  { id: 'radar', name: '绿洲雷达', description: '扇形扫描命中两处回波', costCoins: 590, rarity: 'rare', seriesTag: 'atelier', sortOrder: 61, a: '#12b789', b: '#6fcae8' },
  { id: 'dna', name: '双股螺旋', description: '两条空间曲线翻转，碱基横桥依次接通', costCoins: 640, rarity: 'rare', seriesTag: 'atelier', sortOrder: 62, a: '#946afc', b: '#1bbfbc' },
  { id: 'yo_yo', name: '溜溜球', description: '绳线放长，双圈飞轮触底回收', costCoins: 680, rarity: 'rare', seriesTag: 'atelier', sortOrder: 63, a: '#f26184', b: '#9b74fc' },
  { id: 'comet_cat', name: '猫尾彗星', description: '猫脸拖着波浪尾巴划出弧线', costCoins: 760, rarity: 'epic', seriesTag: 'atelier', sortOrder: 64, a: '#f486b8', b: '#c482ff' },
  { id: 'pacific', name: '海浪白帆', description: '帆船冲上浪尖，船帆顺风倾转', costCoins: 820, rarity: 'epic', seriesTag: 'atelier', sortOrder: 65, a: '#2c9cdb', b: '#f8b943' },
  { id: 'bloom', name: '蓝花楹', description: '五片花瓣绕着花蕊逐瓣打开', costCoins: 860, rarity: 'epic', seriesTag: 'atelier', sortOrder: 66, a: '#9671fb', b: '#ee7ec8' },
  { id: 'circuit', name: '逻辑门', description: '电流沿直角支路依次点亮端子', costCoins: 920, rarity: 'epic', seriesTag: 'atelier', sortOrder: 67, a: '#25bdad', b: '#558bff' },
  { id: 'shutter', name: '光圈叶片', description: '六片镜头叶片围绕光心收放', costCoins: 970, rarity: 'epic', seriesTag: 'atelier', sortOrder: 68, a: '#e08043', b: '#7684fa' },
  { id: 'lantern_fx', name: '放河灯', description: '暖色灯笼缓升，灯芯摆动，穗子随风', costCoins: 1040, rarity: 'epic', seriesTag: 'atelier', sortOrder: 69, a: '#f65139', b: '#f4ae28' },
  { id: 'crane', name: '折鹤', description: '纸鹤振动双翼向斜上方滑翔', costCoins: 1170, rarity: 'epic', seriesTag: 'atelier', sortOrder: 70, a: '#ed7295', b: '#499eea' },
  { id: 'hourglass', name: '沙漏翻转', description: '玻璃沙漏翻身，细沙流入下舱', costCoins: 1240, rarity: 'epic', seriesTag: 'atelier', sortOrder: 71, a: '#dca337', b: '#48b1ca' },
  { id: 'saturn', name: '土星过境', description: '星环倾斜，一颗小卫星绕行', costCoins: 1330, rarity: 'epic', seriesTag: 'atelier', sortOrder: 72, a: '#9974fb', b: '#efbc4c' },
  { id: 'butterfly', name: '蓝闪蝶', description: '蝶翼掠过指尖，开合间显出眼斑', costCoins: 1460, rarity: 'legendary', seriesTag: 'atelier', sortOrder: 73, a: '#426aff', b: '#c45afe' },
  { id: 'carousel', name: '旋转木马', description: '旋转伞盖下吊椅交错起伏', costCoins: 1580, rarity: 'legendary', seriesTag: 'atelier', sortOrder: 74, a: '#ee557c', b: '#ffae32' },
  { id: 'tunnel', name: '超空间门', description: '多层方形门框像隧道般穿越', costCoins: 1660, rarity: 'legendary', seriesTag: 'atelier', sortOrder: 75, a: '#8153f8', b: '#17c6d8' },
  { id: 'dragon', name: '龙鳞游弋', description: '游龙摆动分节身躯，双角引路', costCoins: 1820, rarity: 'legendary', seriesTag: 'atelier', sortOrder: 76, a: '#13b898', b: '#f2ae32' },
  { id: 'eclipse', name: '日全食', description: '暗月掠过日轮，接触点爆出星芒', costCoins: 1930, rarity: 'legendary', seriesTag: 'atelier', sortOrder: 77, a: '#f5a331', b: '#b06dec' },
  { id: 'orrery', name: '行星仪', description: '三重交叉轨道托起不同速度的行星', costCoins: 2100, rarity: 'legendary', seriesTag: 'atelier', sortOrder: 78, a: '#3a96fa', b: '#e19e40' },
  { id: 'mandala', name: '万花镜', description: '八组菱形镜片反向旋开，嵌套成花窗', costCoins: 2400, rarity: 'legendary', seriesTag: 'atelier', sortOrder: 79, a: '#cc60bc', b: '#f0ac38' }
] as const;

export const sounds = [
  { id: 'felt', name: '毡垫木槌', description: '软毡吞掉高频，松键只留轻擦声', costCoins: 0, rarity: 'common', seriesTag: 'atelier', sortOrder: 385, a: '#b78258', b: '#f0c7a0' },
  { id: 'sand', name: '雪地脚步', description: '细碎冰粒在脚下压实，抬脚时松散回落', costCoins: 260, rarity: 'common', seriesTag: 'atelier', sortOrder: 386, a: '#6c92ae', b: '#d3eeff' },
  { id: 'paper', name: '纸页翻角', description: '短促折纸脆响，松开后纸页沙沙掠过', costCoins: 320, rarity: 'common', seriesTag: 'atelier', sortOrder: 387, a: '#da9b56', b: '#f3cc86' },
  { id: 'camera_snap', name: '胶片快门', description: '双帘先后落下，回车带有过片棘轮声', costCoins: 450, rarity: 'rare', seriesTag: 'atelier', sortOrder: 388, a: '#304256', b: '#fb6351' },
  { id: 'soda', name: '汽水开盖', description: '低压爆破接一小段泄气嘶声', costCoins: 500, rarity: 'rare', seriesTag: 'atelier', sortOrder: 389, a: '#1cb9ad', b: '#b5db64' },
  { id: 'paw_pad', name: '猫爪软糖', description: '肉垫闷扑与橡胶上滑啾声，空格低声弹跳', costCoins: 560, rarity: 'rare', seriesTag: 'atelier', sortOrder: 390, a: '#f68099', b: '#f3b85a' },
  { id: 'spring', name: '弹簧玩具', description: '俯冲的金属弹簧颤音，松开反向弹起', costCoins: 690, rarity: 'rare', seriesTag: 'atelier', sortOrder: 391, a: '#69bcca', b: '#8891f7' },
  { id: 'arcade', name: '像素投币', description: '方波逐阶跳升，退格倒放，回车多一级', costCoins: 790, rarity: 'epic', seriesTag: 'atelier', sortOrder: 392, a: '#885be0', b: '#ff6c93' },
  { id: 'sonar', name: '潜艇声呐', description: '水下敲击和短促延迟回声，空格更深沉', costCoins: 860, rarity: 'epic', seriesTag: 'atelier', sortOrder: 393, a: '#276da2', b: '#4ee1c6' },
  { id: 'porcelain_tap', name: '茶盏碰瓷', description: '瓷面多重泛音轻撞，带一声短促杯沿回碰', costCoins: 960, rarity: 'epic', seriesTag: 'atelier', sortOrder: 394, a: '#37ab9f', b: '#e0b669' },
  { id: 'clockwork', name: '怀表擒纵', description: '左右字母区交替滴答，空格上弦，回车落锁', costCoins: 1150, rarity: 'epic', seriesTag: 'atelier', sortOrder: 395, a: '#b5743c', b: '#efcb66' },
  { id: 'teleport', name: '量子跃迁', description: '双声束交叉扫频，连打时拉开音束间距', costCoins: 1580, rarity: 'legendary', seriesTag: 'atelier', sortOrder: 396, a: '#8755e5', b: '#34ded4' }
] as const;

export const hands = [
  { id: 'linen', name: '斜纹亚麻', description: '双向交织的纤维沿指节铺开，保留柔和漫反射', costCoins: 380, rarity: 'rare', seriesTag: 'atelier', sortOrder: 171, a: '#c7ae8a', b: '#fff0d1' },
  { id: 'topo', name: '地貌测绘', description: '等高线顺手背起伏，提示指尖亮起橙色', costCoins: 540, rarity: 'rare', seriesTag: 'atelier', sortOrder: 172, a: '#118979', b: '#9af4c0' },
  { id: 'kintsugi', name: '金缮青瓷', description: '细金裂纹沿不规则瓷片边缘交错', costCoins: 760, rarity: 'epic', seriesTag: 'atelier', sortOrder: 173, a: '#24747b', b: '#ffd067' },
  { id: 'scan', name: '扫描投影', description: '半透明扫描线与高亮侧缘勾勒出掌骨轮廓', costCoins: 890, rarity: 'epic', seriesTag: 'atelier', sortOrder: 174, a: '#2482c9', b: '#6effff' },
  { id: 'lapis', name: '星砂琉璃', description: '深色玻璃内部撒入疏密不一的金色矿砂', costCoins: 1150, rarity: 'epic', seriesTag: 'atelier', sortOrder: 175, a: '#42419b', b: '#ffce66' },
  { id: 'carbon', name: '赛车碳纤', description: '斜向编织的纤维束交替反光，指尖亮起红线', costCoins: 1300, rarity: 'epic', seriesTag: 'atelier', sortOrder: 176, a: '#323948', b: '#f36c46' },
  { id: 'opal', name: '欧泊偏光', description: '珠母层随手势与法线偏转，从紫蓝流向蜜桃金', costCoins: 1900, rarity: 'legendary', seriesTag: 'atelier', sortOrder: 177, a: '#8864d6', b: '#ffac78' }
] as const;

export const desks = [
  { id: 'dunes', name: '风积沙丘', description: '风刻等高线沿两侧沙脊蜿蜒', costCoins: 300, rarity: 'common', seriesTag: 'atelier', sortOrder: 271, a: '#b67548', b: '#ffd393' },
  { id: 'tracks', name: '环形赛道', description: '弯道切入两角，内圈点缀斑马路肩', costCoins: 400, rarity: 'rare', seriesTag: 'atelier', sortOrder: 272, a: '#4b627c', b: '#fc7452' },
  { id: 'window', name: '雨夜列车', description: '车窗水痕斜落在远处的城市灯影前', costCoins: 560, rarity: 'rare', seriesTag: 'atelier', sortOrder: 273, a: '#496f9a', b: '#45c7da' },
  { id: 'bamboo_desk', name: '竹影窗棂', description: '竹节与成簇尖叶探入两侧窗格', costCoins: 630, rarity: 'rare', seriesTag: 'atelier', sortOrder: 274, a: '#437358', b: '#97ba67' },
  { id: 'starmap', name: '南天星图', description: '星轨与星座连线铺开一张夜航图', costCoins: 820, rarity: 'epic', seriesTag: 'atelier', sortOrder: 275, a: '#453c93', b: '#5ab6e0' },
  { id: 'waves', name: '青海波', description: '靛蓝叠扇如海浪层层相扣', costCoins: 970, rarity: 'epic', seriesTag: 'atelier', sortOrder: 276, a: '#13749f', b: '#50c5c6' },
  { id: 'mountains', name: '远山日出', description: '霞日穿过重峦，近处松林沿山脊展开', costCoins: 1350, rarity: 'epic', seriesTag: 'atelier', sortOrder: 277, a: '#b362a0', b: '#f5a857' }
] as const;

export const frames = [
  { id: 'laurel', name: '月桂桂冠', description: '双枝向上合拢，叶脉依次闪动', costCoins: 540, rarity: 'rare', seriesTag: 'atelier', sortOrder: 561, a: '#29ae80', b: '#eac55c' },
  { id: 'helm', name: '远航舵轮', description: '八柄木舵缓缓转动，黄铜包边', costCoins: 690, rarity: 'rare', seriesTag: 'atelier', sortOrder: 562, a: '#317fc5', b: '#e1ae59' },
  { id: 'lotus', name: '莲华宝座', description: '内外两层莲瓣环绕徽记舒展', costCoins: 910, rarity: 'epic', seriesTag: 'atelier', sortOrder: 563, a: '#db629a', b: '#f9ba83' },
  { id: 'gear', name: '精工擒纵', description: '十二齿黄铜轮与铆钉圈反向旋转', costCoins: 1160, rarity: 'epic', seriesTag: 'atelier', sortOrder: 564, a: '#b5753b', b: '#ffd56c' },
  { id: 'bat', name: '夜巡蝠翼', description: '骨翼伸展，尖钩膜翼轻轻拍动', costCoins: 1520, rarity: 'legendary', seriesTag: 'atelier', sortOrder: 565, a: '#763bbd', b: '#f76992' },
  { id: 'chronos', name: '星辰时计', description: '罗马刻度与长短指针环绕段位盘', costCoins: 2120, rarity: 'legendary', seriesTag: 'atelier', sortOrder: 566, a: '#5653c4', b: '#4edde6' }
] as const;

export const kits = [
  { id: 'field_kit', name: '拟音采集券', description: '一次解锁雪地脚步和纸页翻角，已拥有任一款时不可兑换', costCoins: 460, rarity: 'rare', seriesTag: 'atelier', sortOrder: 630, a: '#2ab9ae', b: '#f6be68' },
  { id: 'voyage_kit', name: '夜航布景券', description: '一次解锁南天星图和土星过境，已拥有任一款时不可兑换', costCoins: 1680, rarity: 'legendary', seriesTag: 'atelier', sortOrder: 631, a: '#6251db', b: '#fd9846' }
] as const;

export const atelier = [
  ...boards.map(item => ({ ...item, category: 'keyboard_style' as const })),
  ...effects.map(item => ({ ...item, category: 'key_effect' as const })),
  ...sounds.map(item => ({ ...item, category: 'sound_pack' as const })),
  ...hands.map(item => ({ ...item, category: 'hand_material' as const })),
  ...desks.map(item => ({ ...item, category: 'desk_theme' as const })),
  ...frames.map(item => ({ ...item, category: 'rank_frame' as const })),
  ...kits.map(item => ({ ...item, category: 'consumable' as const }))
];
export const newItems = new Map<string, typeof atelier[number]>(atelier.map(item => [item.id, item]));
export const kitContents: Record<string, readonly string[]> = {
  field_kit: ['sand', 'paper'],
  voyage_kit: ['starmap', 'saturn']
};
