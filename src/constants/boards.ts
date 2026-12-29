export interface BoardEntry {
  fid: string;
  stid?: string;
  name: string;
  info?: string;
  icon?: string;
}

export function getBoardKey(
  board?: { fid?: string | number | null; stid?: string | number | null } | null
): string {
  if (!board || typeof board !== 'object') return 'fid:0';
  const stid =
    board.stid !== undefined && board.stid !== null ? String(board.stid).trim() : '';
  if (stid && stid !== '0') return `stid:${stid}`;
  const fid =
    board.fid !== undefined && board.fid !== null ? String(board.fid).trim() : '';
  return `fid:${fid || '0'}`;
}

export function boardMatches(
  a?: { fid?: string | number | null; stid?: string | number | null } | null,
  b?: { fid?: string | number | null; stid?: string | number | null } | null
): boolean {
  if (!a || !b) return false;
  return getBoardKey(a) === getBoardKey(b);
}

export interface BoardGroup {
  id: string;
  name: string;
  forums: BoardEntry[];
}

export interface BoardCategory {
  id: string;
  name: string;
  groups: BoardGroup[];
}

export const DEFAULT_PINNED_BOARDS: BoardEntry[] = [
  { fid: '7', name: '艾泽拉斯议事厅', info: '魔兽世界主讨论区' },
  { fid: '-7', name: '网事杂谈', info: '综合讨论' },
  { fid: '-7955747', name: '晴风村', info: '情感生活' },
  { fid: '-447601', name: '二次元国家地理', info: '动漫/二次元' },
  { fid: '334', name: 'PC硬件配置', info: '装机讨论' },
  { fid: '722', name: '手机研究所', info: '软硬件讨论' },
  { fid: '-202020', name: '程序员职业交流', info: '技术/职场' },
  { fid: '-152678', name: '英雄联盟', info: 'League of Legends' },
  { fid: '422', name: '炉石传说', info: 'HearthStone' },
  { fid: '650', name: '原神', info: 'Genshin Impact' },
  { fid: '-34587507', name: '明日方舟', info: 'Arknights' },
  { fid: '818', name: '崩坏:星穹铁道', info: 'Honkai: Star Rail' },
  { fid: '853', name: '绝区零', info: 'Zenless Zone Zero' },
];

export const FALLBACK_CATEGORIES: BoardCategory[] = [
  {
    "id": "other",
    "name": "网事杂谈",
    "groups": [
      {
        "id": "10004",
        "name": "网事杂谈",
        "forums": [
          {
            "fid": "-7",
            "name": "网事杂谈"
          },
          {
            "fid": "-7955747",
            "name": "晴风村",
            "info": "情感生活"
          },
          {
            "fid": "843",
            "name": "国际新闻"
          },
          {
            "fid": "-343809",
            "name": "寂寞的车",
            "info": "车迷俱乐部"
          },
          {
            "fid": "-576177",
            "name": "音乐影视"
          },
          {
            "fid": "524",
            "name": "漩涡书院",
            "info": "网络文学"
          },
          {
            "fid": "-81981",
            "name": "生命之杯",
            "info": "足球"
          },
          {
            "fid": "485",
            "name": "篮球"
          },
          {
            "fid": "-1459709",
            "name": "职场人生"
          },
          {
            "fid": "-608808",
            "name": "厨艺美食交流"
          },
          {
            "fid": "716",
            "name": "模型手办",
            "info": "模玩手办 动漫周边"
          },
          {
            "fid": "-187628",
            "name": "家居装修"
          },
          {
            "fid": "847",
            "name": "历史研究"
          },
          {
            "fid": "-8725919",
            "name": "小窗视界",
            "info": "摄影旅游"
          },
          {
            "fid": "-39223361",
            "name": "娱乐吃瓜区",
            "info": "综艺娱乐明星八卦"
          },
          {
            "fid": "-7678526",
            "name": "麻将",
            "info": "majsoul"
          },
          {
            "fid": "-353371",
            "name": "萌萌宠物",
            "info": "宠物养成交流"
          },
          {
            "fid": "-2671",
            "name": "发烧友",
            "info": "音频设备"
          },
          {
            "fid": "-444012",
            "name": "我们的骑迹",
            "info": "自行车"
          },
          {
            "fid": "-522474",
            "name": "运动与奥运",
            "info": "Sport and Olympic"
          },
          {
            "fid": "-202020",
            "name": "程序员职业交流",
            "info": "技术算法 业界新闻 职场经验"
          },
          {
            "fid": "124",
            "name": "壁画洞窟",
            "info": "原创艺术"
          },
          {
            "fid": "859",
            "name": "爱与家庭",
            "info": "母婴亲子"
          },
          {
            "fid": "761",
            "name": "桌游讨论"
          },
          {
            "fid": "-1534666",
            "name": "瓦斯琪尓水族馆",
            "info": "观赏鱼两栖爬行动物"
          },
          {
            "fid": "102",
            "name": "作家协会",
            "info": "原创文学"
          },
          {
            "fid": "767",
            "name": "剧本杀(谋杀之谜)"
          },
          {
            "fid": "-4567100",
            "name": "狼人杀"
          },
          {
            "fid": "-7",
            "stid": "39827852",
            "name": "考研讨论"
          },
          {
            "fid": "-349066",
            "name": "吟瑟梨茗",
            "info": "曲艺"
          }
        ]
      },
      {
        "id": "10005",
        "name": "IT软硬件",
        "forums": [
          {
            "fid": "436",
            "name": "消费电子 IT新闻"
          },
          {
            "fid": "334",
            "name": "PC硬件配置",
            "info": "装机讨论"
          },
          {
            "fid": "722",
            "name": "手机研究所",
            "info": "软硬件讨论"
          },
          {
            "fid": "773",
            "name": "外设硬件"
          },
          {
            "fid": "498",
            "name": "二手交易",
            "info": "信息互助"
          },
          {
            "fid": "510490",
            "name": "消费踩坑避雷"
          }
        ]
      },
      {
        "id": "10017",
        "name": "二次元综合",
        "forums": [
          {
            "fid": "-447601",
            "name": "二次元国家地理",
            "info": "二次元相关话题"
          },
          {
            "fid": "-60204499",
            "name": "Vtuber综合讨论区"
          },
          {
            "fid": "784",
            "name": "二次元跑团综合",
            "info": "安科 文字TRPG"
          },
          {
            "fid": "-2081117",
            "name": "游戏王",
            "info": "遊☆戯☆王相关讨论"
          },
          {
            "fid": "-40530437",
            "name": "东方Project",
            "info": "幻想乡国家地理"
          },
          {
            "fid": "716",
            "name": "NGATOYS",
            "info": "NGATOYS模玩手办"
          },
          {
            "fid": "-40639972",
            "name": "VOCALOID",
            "info": "歌声合成软件"
          },
          {
            "fid": "510418",
            "name": "视频与主播讨论"
          },
          {
            "fid": "-60252908",
            "name": "Galgame",
            "info": "Galgame"
          },
          {
            "fid": "510370",
            "name": "日系TCG综合"
          },
          {
            "fid": "510416",
            "name": "LoveLive！系列"
          }
        ]
      }
    ]
  },
  {
    "id": "wow",
    "name": "魔兽世界",
    "groups": [
      {
        "id": "10000",
        "name": "艾泽拉斯议事厅",
        "forums": [
          {
            "fid": "7",
            "name": "艾泽拉斯议事厅",
            "info": "魔兽主讨论区"
          },
          {
            "fid": "230",
            "name": "艾泽拉斯风纪委员会",
            "info": "曝光违背公认准则的行为"
          },
          {
            "fid": "310",
            "name": "前瞻资讯",
            "info": "新版本与高阶讨论"
          },
          {
            "fid": "510569",
            "name": "魔兽世界：无限"
          },
          {
            "fid": "510502",
            "name": "熊猫人之谜",
            "info": "怀旧服讨论"
          },
          {
            "fid": "510521",
            "name": "泰坦重铸(时光)",
            "info": "怀旧服讨论"
          },
          {
            "fid": "624",
            "name": "经典旧世",
            "info": "怀旧服讨论"
          },
          {
            "fid": "770",
            "name": "燃烧的远征",
            "info": "怀旧服讨论"
          },
          {
            "fid": "323",
            "name": "国服以外",
            "info": "国服以外综合讨论"
          }
        ]
      },
      {
        "id": "10001",
        "name": "职业讨论区",
        "forums": [
          {
            "fid": "390",
            "name": "五晨寺",
            "info": "武僧"
          },
          {
            "fid": "320",
            "name": "黑锋要塞",
            "info": "死亡骑士"
          },
          {
            "fid": "181",
            "name": "铁血沙场",
            "info": "战士"
          },
          {
            "fid": "182",
            "name": "魔法圣堂",
            "info": "法师"
          },
          {
            "fid": "183",
            "name": "信仰神殿",
            "info": "牧师"
          },
          {
            "fid": "185",
            "name": "风暴祭坛",
            "info": "萨满"
          },
          {
            "fid": "186",
            "name": "翡翠梦境",
            "info": "德鲁伊"
          },
          {
            "fid": "187",
            "name": "猎手大厅",
            "info": "猎人"
          },
          {
            "fid": "184",
            "name": "圣光之力",
            "info": "圣骑士"
          },
          {
            "fid": "188",
            "name": "恶魔深渊",
            "info": "术士"
          },
          {
            "fid": "189",
            "name": "暗影裂口",
            "info": "盗贼"
          },
          {
            "fid": "477",
            "name": "伊利达雷",
            "info": "恶魔猎手"
          },
          {
            "fid": "851",
            "name": "巨龙群岛",
            "info": "唤魔师"
          }
        ]
      },
      {
        "id": "10002",
        "name": "冒险心得",
        "forums": [
          {
            "fid": "310",
            "name": "前瞻资讯",
            "info": "新版本与高阶讨论"
          },
          {
            "fid": "463",
            "name": "要塞讨论",
            "info": "6.x要塞"
          },
          {
            "fid": "327",
            "name": "任务/成就"
          },
          {
            "fid": "218",
            "name": "副本专区",
            "info": "攻略干货！"
          },
          {
            "fid": "388",
            "name": "幻化讨论"
          },
          {
            "fid": "411",
            "name": "宠物讨论",
            "info": "魔兽宠物"
          },
          {
            "fid": "191",
            "name": "地精商会",
            "info": "游戏内商业"
          },
          {
            "fid": "272",
            "name": "竞技场/战场",
            "info": "刀锋山PVP"
          },
          {
            "fid": "213",
            "name": "战争档案",
            "info": "魔兽世界战报"
          },
          {
            "fid": "255",
            "name": "公会管理",
            "info": "管理经验交流"
          },
          {
            "fid": "306",
            "name": "人员招募",
            "info": "魔兽招募求职"
          },
          {
            "fid": "200",
            "name": "插件研究"
          },
          {
            "fid": "240",
            "name": "魔兽世界大脚",
            "info": "官方合作辅助工具"
          }
        ]
      },
      {
        "id": "10003",
        "name": "历史背景 资料整理",
        "forums": [
          {
            "fid": "254",
            "name": "镶金玫瑰",
            "info": "剧情讨论 历史研究"
          },
          {
            "fid": "124",
            "name": "壁画洞窟",
            "info": "原创艺术 同人作品"
          },
          {
            "fid": "102",
            "name": "作家协会",
            "info": "游戏文学作品发布"
          },
          {
            "fid": "264",
            "name": "卡拉赞剧院",
            "info": "影音制作讨论"
          }
        ]
      }
    ]
  },
  {
    "id": "company",
    "name": "特约专区",
    "groups": [
      {
        "id": "10006",
        "name": "暴雪游戏",
        "forums": [
          {
            "fid": "459",
            "name": "守望先锋",
            "info": "Overwatch 2"
          },
          {
            "fid": "422",
            "name": "炉石传说",
            "info": "HearthStone"
          },
          {
            "fid": "318",
            "name": "暗黑破坏神3",
            "info": "D3综合讨论区"
          },
          {
            "fid": "431",
            "name": "风暴英雄",
            "info": "Heroes of the Storm"
          },
          {
            "fid": "406",
            "name": "星际争霸2",
            "info": "Starcraft Ⅱ"
          },
          {
            "fid": "490",
            "name": "魔兽争霸",
            "info": "WarCraft"
          },
          {
            "fid": "685",
            "name": "暗黑破坏神4"
          },
          {
            "fid": "769",
            "name": "暗黑破坏神2 重制版"
          },
          {
            "fid": "631",
            "name": "暗黑破坏神:不朽"
          },
          {
            "fid": "852",
            "name": "魔兽大作战"
          },
          {
            "fid": "632",
            "name": "暴雪嘉年华"
          }
        ]
      },
      {
        "id": "10007",
        "name": "拳头游戏",
        "forums": [
          {
            "fid": "-152678",
            "name": "英雄联盟",
            "info": "League Of Legends"
          },
          {
            "fid": "708",
            "name": "无畏契约",
            "info": "Valorant"
          },
          {
            "fid": "660",
            "name": "LOL云顶之弈",
            "info": "Teamfight Tactics"
          },
          {
            "fid": "681",
            "name": "英雄联盟手游"
          },
          {
            "fid": "680",
            "name": "英雄联盟策略卡牌",
            "info": "Legends of Runeterra"
          }
        ]
      },
      {
        "id": "10008",
        "name": "Valve Games",
        "forums": [
          {
            "fid": "482",
            "name": "CS:GO",
            "info": "Counter-Strike: Global Offensive"
          },
          {
            "fid": "321",
            "name": "DOTA2",
            "info": "Defense of the Ancients"
          },
          {
            "fid": "622",
            "name": "刀塔卡牌",
            "info": "Artifact"
          },
          {
            "fid": "659",
            "name": "刀塔霸业",
            "info": "Dota Underlords"
          },
          {
            "fid": "510478",
            "name": "Deadlock"
          }
        ]
      }
    ]
  },
  {
    "id": "mobi",
    "name": "手机游戏",
    "groups": [
      {
        "id": "10009",
        "name": "手机/网页游戏",
        "forums": [
          {
            "fid": "863",
            "name": "手机游戏快讯"
          },
          {
            "fid": "510589",
            "name": "白银之城",
            "info": "Silver Palace"
          },
          {
            "fid": "861",
            "name": "代号无限大"
          },
          {
            "fid": "863",
            "stid": "47494660",
            "name": "洛奇Mobile"
          },
          {
            "fid": "510587",
            "name": "蓝色星原: 旅谣",
            "info": "Azur Promilia"
          },
          {
            "fid": "571",
            "name": "手游评分版"
          },
          {
            "fid": "823",
            "name": "上线游戏讨论区"
          },
          {
            "fid": "822",
            "name": "测试阶段游戏讨论区"
          },
          {
            "fid": "824",
            "name": "海外游戏讨论区"
          },
          {
            "fid": "0",
            "stid": "29182350",
            "name": "评测/安利"
          },
          {
            "fid": "782",
            "name": "买断制手游"
          },
          {
            "fid": "750",
            "name": "女性向游戏讨论"
          },
          {
            "fid": "-61285727",
            "name": "手游瓜事件",
            "info": "圈内八卦"
          },
          {
            "fid": "860",
            "name": "音乐类游戏"
          },
          {
            "fid": "-34587507",
            "name": "明日方舟",
            "info": "Arknights"
          },
          {
            "fid": "650",
            "name": "原神",
            "info": "Genshin"
          },
          {
            "fid": "846",
            "name": "明日方舟终末地"
          },
          {
            "fid": "853",
            "name": "绝区零"
          },
          {
            "fid": "510566",
            "name": "梦战：剑之海"
          },
          {
            "fid": "540",
            "name": "Fate",
            "info": "Grand Order"
          },
          {
            "fid": "538",
            "name": "阴阳师",
            "info": "Onmyoji"
          },
          {
            "fid": "854",
            "name": "鸣潮"
          },
          {
            "fid": "818",
            "name": "崩坏:星穹铁道"
          },
          {
            "fid": "-40743354",
            "name": "赛马娘 Pretty Derby",
            "info": "Umamusume Project"
          },
          {
            "fid": "510414",
            "name": "闪耀！优俊少女",
            "info": "简中服讨论区"
          },
          {
            "fid": "560",
            "name": "碧蓝幻想",
            "info": "Granblue Fantasy"
          },
          {
            "fid": "510559",
            "name": "异环"
          },
          {
            "fid": "516",
            "name": "王者荣耀"
          },
          {
            "fid": "664",
            "name": "BanG Dream!",
            "info": "邦邦"
          },
          {
            "fid": "510371",
            "name": "NIKKE:胜利女神"
          },
          {
            "fid": "-195362",
            "name": "少女前线2：追放"
          },
          {
            "fid": "834",
            "name": "蔚蓝档案",
            "info": "Blue Archive"
          },
          {
            "fid": "510558",
            "name": "洛克王国:世界"
          },
          {
            "fid": "510500",
            "name": "影之诗",
            "info": "Shadowverse"
          },
          {
            "fid": "-7202235",
            "name": "舰队collection",
            "info": "舰C"
          },
          {
            "fid": "564",
            "name": "碧蓝航线",
            "info": "Azur Lane"
          },
          {
            "fid": "510487",
            "name": "棕色尘埃2",
            "info": "BrownDust2"
          },
          {
            "fid": "-373173",
            "name": "梦幻模拟战",
            "info": "Langrisser"
          },
          {
            "fid": "-149110",
            "name": "战舰少女",
            "info": "Warship Girls R"
          },
          {
            "fid": "625",
            "name": "圣斗士星矢"
          },
          {
            "fid": "510389",
            "name": "重返未来: 1999"
          },
          {
            "fid": "510560",
            "name": "卡厄思梦境"
          },
          {
            "fid": "862",
            "name": "钢岚",
            "info": "Mecharashi"
          },
          {
            "fid": "-547859",
            "name": "少女前线-16LAB研究院",
            "info": "16LAB研究院"
          },
          {
            "fid": "510373",
            "name": "无限暖暖"
          },
          {
            "fid": "771",
            "name": "天地劫手游"
          },
          {
            "fid": "510354",
            "name": "无期迷途",
            "info": "Path to Nowhere"
          },
          {
            "fid": "510484",
            "name": "边狱巴士公司",
            "info": "Limbus Company"
          },
          {
            "fid": "-10308342",
            "name": "公主连结Re:Dive",
            "info": "幻想番剧手游"
          },
          {
            "fid": "642",
            "name": "第七史诗",
            "info": "EPIC7"
          },
          {
            "fid": "510497",
            "name": "SD高达 G世代 永恒"
          },
          {
            "fid": "510522",
            "name": "星塔旅人"
          },
          {
            "fid": "863",
            "stid": "12882700",
            "name": "偶像大师"
          },
          {
            "fid": "696",
            "name": "战双帕弥什",
            "info": "Gray Raven"
          },
          {
            "fid": "803",
            "name": "白夜极光"
          },
          {
            "fid": "510381",
            "name": "HEAVEN BURNS RED"
          },
          {
            "fid": "510374",
            "name": "七圣召唤"
          },
          {
            "fid": "510488",
            "name": "漫威终极逆转",
            "info": "MARVEL SNAP"
          },
          {
            "fid": "510523",
            "name": "二重螺旋"
          },
          {
            "fid": "549",
            "name": "崩坏3",
            "info": "Honkai Impact 3"
          },
          {
            "fid": "863",
            "stid": "34032251",
            "name": "赛尔号SEER"
          },
          {
            "fid": "510368",
            "name": "火炬之光:无限",
            "info": "Torchlight:Infinite"
          },
          {
            "fid": "556",
            "name": "火焰之纹章Heroes",
            "info": "Fire Emblem Heroes"
          },
          {
            "fid": "510443",
            "name": "尘白禁区"
          },
          {
            "fid": "757",
            "name": "时空中的绘旅人"
          },
          {
            "fid": "863",
            "stid": "12776235",
            "name": "荒野行动"
          },
          {
            "fid": "863",
            "stid": "23588623",
            "name": "初音未来：缤纷舞台",
            "info": "Project Sekai"
          },
          {
            "fid": "863",
            "stid": "38880815",
            "name": "无尽梦回"
          },
          {
            "fid": "863",
            "stid": "27789543",
            "name": "古剑奇谭: 木语人"
          },
          {
            "fid": "863",
            "stid": "20391982",
            "name": "Counterside"
          },
          {
            "fid": "863",
            "stid": "40681784",
            "name": "异象回声"
          },
          {
            "fid": "863",
            "stid": "38520225",
            "name": "忘却前夜"
          },
          {
            "fid": "607",
            "name": "第五人格",
            "info": "IDENTITY V"
          },
          {
            "fid": "863",
            "stid": "19317848",
            "name": "火影忍者-疾风传"
          },
          {
            "fid": "510407",
            "name": "逆水寒 手游"
          },
          {
            "fid": "765",
            "name": "游戏王:决斗链接"
          },
          {
            "fid": "555",
            "name": "仙境传说",
            "info": "RO手游版"
          },
          {
            "fid": "510460",
            "name": "八方旅人: 大陆的霸者"
          },
          {
            "fid": "695",
            "name": "阴阳师百闻牌"
          },
          {
            "fid": "510445",
            "name": "学园偶像大师"
          },
          {
            "fid": "863",
            "stid": "26418963",
            "name": "航海王热血航线"
          },
          {
            "fid": "863",
            "stid": "41131245",
            "name": "拂晓：胜利之刻"
          },
          {
            "fid": "510468",
            "name": "地下城与勇士M"
          },
          {
            "fid": "593",
            "name": "决战！平安京",
            "info": "阴阳师MOBA"
          },
          {
            "fid": "863",
            "stid": "35809083",
            "name": "银河境界线"
          },
          {
            "fid": "510485",
            "name": "宝可梦TCG Pocket"
          },
          {
            "fid": "779",
            "name": "坎特伯雷公主与骑士",
            "info": "Guardian Tales"
          },
          {
            "fid": "812",
            "name": "哈利波特：魔法觉醒"
          },
          {
            "fid": "863",
            "stid": "38854824",
            "name": "雷索纳斯"
          },
          {
            "fid": "510471",
            "name": "女神异闻录: 夜幕魅影"
          },
          {
            "fid": "816",
            "name": "无尽的拉格朗日"
          },
          {
            "fid": "726",
            "name": "荒野乱斗",
            "info": "Brawl Stars"
          },
          {
            "fid": "510412",
            "name": "卡拉彼丘"
          },
          {
            "fid": "848",
            "name": "深空之眼",
            "info": "AETHER GAZER"
          },
          {
            "fid": "693",
            "name": "弹射世界",
            "info": "World Flipper"
          },
          {
            "fid": "623",
            "name": "失落的龙约",
            "info": "Dragalia Lost"
          },
          {
            "fid": "550",
            "name": "不思议迷宫",
            "info": "Gumballs"
          },
          {
            "fid": "-41232751",
            "name": "四叶草剧场",
            "info": "Clover Theater"
          },
          {
            "fid": "863",
            "stid": "38747477",
            "name": "决胜巅峰"
          },
          {
            "fid": "453",
            "name": "魔力宝贝",
            "info": "魔力宝贝(手游)"
          },
          {
            "fid": "863",
            "stid": "28515933",
            "name": "来自星尘"
          },
          {
            "fid": "510480",
            "name": "物华弥新"
          },
          {
            "fid": "510424",
            "name": "铃兰之剑：为这和平的世界"
          },
          {
            "fid": "863",
            "stid": "10990054",
            "name": "刀剑乱舞"
          },
          {
            "fid": "817",
            "name": "漫威对决"
          },
          {
            "fid": "808",
            "name": "伊甸园的骄傲"
          },
          {
            "fid": "510432",
            "name": "白荆回廊"
          },
          {
            "fid": "510390",
            "name": "环行旅舍"
          },
          {
            "fid": "510382",
            "name": "开罗游戏"
          },
          {
            "fid": "836",
            "name": "幻塔"
          },
          {
            "fid": "863",
            "stid": "13702155",
            "name": "召唤与合成"
          },
          {
            "fid": "717",
            "name": "山海镜花"
          },
          {
            "fid": "492",
            "name": "部落冲突:皇室战争",
            "info": "Clash Royale"
          },
          {
            "fid": "-51095",
            "name": "部落冲突",
            "info": "Clash of Clans"
          },
          {
            "fid": "559",
            "name": "光明大陆"
          },
          {
            "fid": "863",
            "stid": "39735775",
            "name": "永劫无间手游"
          },
          {
            "fid": "863",
            "stid": "39695787",
            "name": "射雕"
          },
          {
            "fid": "863",
            "stid": "39485382",
            "name": "锚点降临"
          },
          {
            "fid": "-103330",
            "name": "万象物语",
            "info": "Sdorica"
          },
          {
            "fid": "863",
            "stid": "40972321",
            "name": "晴空之下"
          },
          {
            "fid": "863",
            "stid": "39818214",
            "name": "剑与骑士团"
          },
          {
            "fid": "863",
            "stid": "39030511",
            "name": "恋与深空"
          },
          {
            "fid": "863",
            "stid": "38747499",
            "name": "曙光英雄"
          },
          {
            "fid": "551",
            "name": "克鲁赛德战记",
            "info": "Crusaders Quest"
          },
          {
            "fid": "863",
            "stid": "38888482",
            "name": "交错战线"
          },
          {
            "fid": "863",
            "stid": "38767221",
            "name": "Trickcal Revive"
          },
          {
            "fid": "863",
            "stid": "38727491",
            "name": "元梦之星"
          },
          {
            "fid": "863",
            "stid": "38528199",
            "name": "元气骑士前传"
          },
          {
            "fid": "863",
            "stid": "38391692",
            "name": "掠影纷争"
          },
          {
            "fid": "863",
            "stid": "36963255",
            "name": "欢迎来到梦乐园"
          },
          {
            "fid": "863",
            "stid": "36382926",
            "name": "异域战记",
            "info": "OuterPlane"
          },
          {
            "fid": "863",
            "stid": "36344533",
            "name": "宿命回响"
          },
          {
            "fid": "863",
            "stid": "36339244",
            "name": "赛尔计划"
          },
          {
            "fid": "863",
            "stid": "36016012",
            "name": "时序残响24",
            "info": "36"
          },
          {
            "fid": "863",
            "stid": "35955841",
            "name": "代号: 鸢"
          },
          {
            "fid": "863",
            "stid": "35935748",
            "name": "苍雾残响"
          },
          {
            "fid": "863",
            "stid": "35809291",
            "name": "归龙潮(原暗号瞳)"
          },
          {
            "fid": "863",
            "stid": "35699751",
            "name": "三国志·战棋版"
          },
          {
            "fid": "863",
            "stid": "35591152",
            "name": "ARCAEA合集"
          },
          {
            "fid": "863",
            "stid": "35591108",
            "name": "Cytus II"
          },
          {
            "fid": "863",
            "stid": "35587738",
            "name": "大航海时代: 起源"
          },
          {
            "fid": "863",
            "stid": "35514668",
            "name": "晶核COA"
          },
          {
            "fid": "863",
            "stid": "35513266",
            "name": "野火流明"
          },
          {
            "fid": "863",
            "stid": "35458584",
            "name": "圣光之誓2"
          },
          {
            "fid": "863",
            "stid": "35401737",
            "name": "斯露德THRUD"
          },
          {
            "fid": "863",
            "stid": "35369501",
            "name": "黑色信标"
          },
          {
            "fid": "863",
            "stid": "35216726",
            "name": "蛋仔派对"
          },
          {
            "fid": "863",
            "stid": "34857785",
            "name": "空之要塞: 启航"
          },
          {
            "fid": "863",
            "stid": "34847240",
            "name": "Archeland"
          },
          {
            "fid": "863",
            "stid": "34684044",
            "name": "风色幻想: 命运传说"
          },
          {
            "fid": "863",
            "stid": "34456121",
            "name": "百面千相"
          },
          {
            "fid": "863",
            "stid": "33949415",
            "name": "非匿名指令"
          },
          {
            "fid": "863",
            "stid": "33856028",
            "name": "宝石研物语"
          },
          {
            "fid": "863",
            "stid": "33028443",
            "name": "七星传合集"
          },
          {
            "fid": "863",
            "stid": "32828555",
            "name": "Alice Fiction"
          },
          {
            "fid": "863",
            "stid": "32764819",
            "name": "雾境序列"
          },
          {
            "fid": "863",
            "stid": "32482614",
            "name": "核芯: 利希特"
          },
          {
            "fid": "863",
            "stid": "32343742",
            "name": "时空猎人3"
          },
          {
            "fid": "863",
            "stid": "32028468",
            "name": "纯白和弦"
          },
          {
            "fid": "863",
            "stid": "31579227",
            "name": "星之彼端合集"
          },
          {
            "fid": "863",
            "stid": "31541949",
            "name": "全民泡泡超人"
          },
          {
            "fid": "863",
            "stid": "31171480",
            "name": "真 锁链战记"
          },
          {
            "fid": "863",
            "stid": "30326649",
            "name": "重返帝国"
          },
          {
            "fid": "863",
            "stid": "30277511",
            "name": "动物朋友: 王国"
          },
          {
            "fid": "863",
            "stid": "30149683",
            "name": "代号: 烛讨论合集"
          },
          {
            "fid": "863",
            "stid": "30610206",
            "name": "众神派对"
          },
          {
            "fid": "863",
            "stid": "31579356",
            "name": "星球：重启"
          },
          {
            "fid": "863",
            "stid": "29789762",
            "name": "火环",
            "info": "Prometheus"
          },
          {
            "fid": "647",
            "name": "一起来捉妖"
          },
          {
            "fid": "617",
            "name": "万王之王3D"
          },
          {
            "fid": "575",
            "name": "怪物弹珠"
          },
          {
            "fid": "692",
            "name": "天命之子",
            "info": "Destinychild"
          },
          {
            "fid": "598",
            "name": "为谁而炼金"
          },
          {
            "fid": "569",
            "name": "死亡爱丽丝"
          },
          {
            "fid": "863",
            "stid": "29774134",
            "name": "终焉誓约"
          },
          {
            "fid": "863",
            "stid": "27506413",
            "name": "复苏的魔女"
          },
          {
            "fid": "557",
            "name": "King&#39;s Raid",
            "info": "King&#39;s Raid"
          },
          {
            "fid": "863",
            "stid": "28967840",
            "name": "爆裂魔女"
          },
          {
            "fid": "863",
            "stid": "28229506",
            "name": "诺弗兰物语"
          },
          {
            "fid": "863",
            "stid": "28088764",
            "name": "盾之勇者成名录: 浪潮"
          },
          {
            "fid": "863",
            "stid": "27921038",
            "name": "苍之骑士团2"
          },
          {
            "fid": "863",
            "stid": "27836471",
            "name": "APEX英雄手游"
          },
          {
            "fid": "863",
            "stid": "27809443",
            "name": "月神的迷宫"
          },
          {
            "fid": "863",
            "stid": "27613171",
            "name": "漫威: 超级战争"
          },
          {
            "fid": "863",
            "stid": "27517101",
            "name": "空匣人型"
          },
          {
            "fid": "863",
            "stid": "27437508",
            "name": "二之国: 交错世界"
          },
          {
            "fid": "536",
            "name": "七雄战记"
          },
          {
            "fid": "494",
            "name": "魔龙之魂",
            "info": "ChromaticSouls"
          },
          {
            "fid": "480",
            "name": "百万亚瑟王"
          },
          {
            "fid": "447",
            "name": "锁链战记"
          },
          {
            "fid": "444",
            "name": "刀塔传奇"
          },
          {
            "fid": "426",
            "name": "智龙迷城",
            "info": "Puzzle &amp; Dragons"
          },
          {
            "fid": "510384",
            "name": "奇点时代"
          },
          {
            "fid": "510363",
            "name": "跃迁旅人"
          },
          {
            "fid": "510357",
            "name": "猫之城"
          },
          {
            "fid": "641",
            "name": "多多自走棋",
            "info": "AUTOCHESS"
          },
          {
            "fid": "863",
            "stid": "27334967",
            "name": "雾境序列"
          },
          {
            "fid": "510353",
            "name": "环形战争"
          },
          {
            "fid": "-41374941",
            "name": "悠久之树"
          },
          {
            "fid": "863",
            "stid": "26915705",
            "name": "战争怒吼"
          },
          {
            "fid": "814",
            "name": "灵魂潮汐"
          },
          {
            "fid": "863",
            "stid": "27193953",
            "name": "鬼泣-巅峰之战"
          },
          {
            "fid": "863",
            "stid": "26991223",
            "name": "刀剑神域黑衣剑士: 王牌"
          },
          {
            "fid": "863",
            "stid": "26984305",
            "name": "摩尔庄园"
          },
          {
            "fid": "863",
            "stid": "26736690",
            "name": "漫威超级战争"
          },
          {
            "fid": "863",
            "stid": "26719549",
            "name": "雏蜂: 深渊天使"
          },
          {
            "fid": "510504",
            "name": "伊瑟"
          },
          {
            "fid": "510486",
            "name": "新月同行"
          },
          {
            "fid": "510462",
            "name": "塔瑞斯世界"
          },
          {
            "fid": "863",
            "stid": "26690192",
            "name": "终末阵线: 伊诺贝塔"
          },
          {
            "fid": "863",
            "stid": "26396824",
            "name": "少女的王座"
          },
          {
            "fid": "863",
            "stid": "26243707",
            "name": "狼人对决"
          },
          {
            "fid": "510422",
            "name": "月圆之夜"
          },
          {
            "fid": "863",
            "stid": "26150366",
            "name": "光与夜之恋"
          },
          {
            "fid": "510419",
            "name": "千年之旅"
          },
          {
            "fid": "863",
            "stid": "26135608",
            "name": "学园偶像季: 群星闪耀"
          },
          {
            "fid": "863",
            "stid": "25589310",
            "name": "尼尔: Recarnation"
          },
          {
            "fid": "863",
            "stid": "25296980",
            "name": "影之刃3"
          },
          {
            "fid": "863",
            "stid": "24903007",
            "name": "最终幻想勇气启示录 幻影战争"
          },
          {
            "fid": "863",
            "stid": "24301323",
            "name": "街霸: 对决"
          },
          {
            "fid": "863",
            "stid": "24270532",
            "name": "映月城与电子姬"
          },
          {
            "fid": "863",
            "stid": "24128991",
            "name": "偶像梦幻祭2"
          },
          {
            "fid": "863",
            "stid": "24102639",
            "name": "群星守卫合集"
          },
          {
            "fid": "-60157311",
            "name": "少女前线：云图计划"
          },
          {
            "fid": "-60374520",
            "name": "食物语",
            "info": "讨论食物语的各项话题"
          },
          {
            "fid": "755",
            "name": "解神者:X2"
          },
          {
            "fid": "753",
            "name": "阴阳师妖怪屋"
          },
          {
            "fid": "751",
            "name": "未定事件簿"
          },
          {
            "fid": "732",
            "name": "江南百景图"
          },
          {
            "fid": "863",
            "stid": "23791095",
            "name": "密特拉之星"
          },
          {
            "fid": "863",
            "stid": "23787458",
            "name": "D4DJ Groovy Mix"
          },
          {
            "fid": "863",
            "stid": "23726924",
            "name": "黑潮之上"
          },
          {
            "fid": "863",
            "stid": "23502906",
            "name": "高能手办团"
          },
          {
            "fid": "863",
            "stid": "23465764",
            "name": "Gran Saga-格兰传说"
          },
          {
            "fid": "863",
            "stid": "23439862",
            "name": "sin 七大罪~魔王崇拜~"
          },
          {
            "fid": "863",
            "stid": "23426622",
            "name": "地城邂逅: 记忆憧憬"
          },
          {
            "fid": "760",
            "name": "幻书启世录"
          },
          {
            "fid": "863",
            "stid": "23426173",
            "name": "万国觉醒"
          },
          {
            "fid": "863",
            "stid": "23350704",
            "name": "不朽之旅"
          },
          {
            "fid": "863",
            "stid": "22684509",
            "name": "深渊地平线合集"
          },
          {
            "fid": "863",
            "stid": "22670766",
            "name": "万灵启源合集"
          },
          {
            "fid": "863",
            "stid": "22597494",
            "name": "咔叽探险队"
          },
          {
            "fid": "863",
            "stid": "22742346",
            "name": "我的侠客"
          },
          {
            "fid": "678",
            "name": "家国梦"
          },
          {
            "fid": "599",
            "name": "和平精英",
            "info": "PUBG"
          },
          {
            "fid": "-2068947",
            "name": "崩坏学园2"
          },
          {
            "fid": "863",
            "stid": "22944341",
            "name": "星战前夜：无烬星河"
          },
          {
            "fid": "662",
            "name": "重装战姬",
            "info": "FINALGEAR"
          },
          {
            "fid": "863",
            "stid": "22495125",
            "name": "光·遇"
          },
          {
            "fid": "863",
            "stid": "22356402",
            "name": "最强蜗牛"
          },
          {
            "fid": "714",
            "name": "命运神界:梦境链接"
          },
          {
            "fid": "701",
            "name": "剑与远征",
            "info": "AFK ARENA"
          },
          {
            "fid": "863",
            "stid": "22293254",
            "name": "三国志幻想大陆"
          },
          {
            "fid": "711",
            "name": "为美好的世界献上祝福！"
          },
          {
            "fid": "-1513130",
            "name": "灰烬教会",
            "info": "灰烬战线"
          },
          {
            "fid": "863",
            "stid": "22088087",
            "name": "三国志战略版"
          },
          {
            "fid": "863",
            "stid": "21991744",
            "name": "Exos Heroes"
          },
          {
            "fid": "691",
            "name": "双生视界",
            "info": "少女咖啡枪2"
          },
          {
            "fid": "689",
            "name": "魂器学院",
            "info": "Horcrux college"
          },
          {
            "fid": "863",
            "stid": "21891994",
            "name": "一人之下"
          },
          {
            "fid": "863",
            "stid": "21429935",
            "name": "凹凸世界合集"
          },
          {
            "fid": "863",
            "stid": "21185253",
            "name": "人形觉醒"
          },
          {
            "fid": "863",
            "stid": "20640743",
            "name": "七大罪:光与暗的交战"
          },
          {
            "fid": "-37550969",
            "name": "魔法纪录"
          },
          {
            "fid": "795",
            "name": "机动战姬：聚变"
          },
          {
            "fid": "794",
            "name": "战争怒吼"
          },
          {
            "fid": "772",
            "name": "忘川风华录"
          },
          {
            "fid": "863",
            "stid": "20566468",
            "name": "仙境传说:我的战术"
          },
          {
            "fid": "863",
            "stid": "20466883",
            "name": "怪物猎人Riders"
          },
          {
            "fid": "863",
            "stid": "20017618",
            "name": "大王不高兴"
          },
          {
            "fid": "863",
            "stid": "20017472",
            "name": "从零开始的异世界生活-INFINITY"
          },
          {
            "fid": "863",
            "stid": "19539190",
            "name": "雷霆游戏"
          },
          {
            "fid": "863",
            "stid": "19537132",
            "name": "伊洛纳"
          },
          {
            "fid": "863",
            "stid": "19456658",
            "name": "启源女神"
          },
          {
            "fid": "863",
            "stid": "18828908",
            "name": "糖果缤纷乐"
          },
          {
            "fid": "863",
            "stid": "18828824",
            "name": "最终幻想: 勇气启示录"
          },
          {
            "fid": "863",
            "stid": "18739125",
            "name": "东方大炮弹"
          },
          {
            "fid": "863",
            "stid": "18140344",
            "name": "执剑之刻"
          },
          {
            "fid": "863",
            "stid": "18133076",
            "name": "王牌战士"
          },
          {
            "fid": "863",
            "stid": "18079631",
            "name": "闪耀暖暖"
          },
          {
            "fid": "863",
            "stid": "17708666",
            "name": "燃烧王座"
          },
          {
            "fid": "863",
            "stid": "17612007",
            "name": "苍蓝誓约"
          },
          {
            "fid": "863",
            "stid": "17414247",
            "name": "OVERHIT合集"
          },
          {
            "fid": "863",
            "stid": "17340805",
            "name": "云梦四时歌合集"
          },
          {
            "fid": "863",
            "stid": "17233763",
            "name": "剑网3:指尖江湖"
          },
          {
            "fid": "863",
            "stid": "16710679",
            "name": "跨越星弧"
          },
          {
            "fid": "863",
            "stid": "16265595",
            "name": "爱丽丝机甲"
          },
          {
            "fid": "863",
            "stid": "15848894",
            "name": "侍魂: 胧月传说合集"
          },
          {
            "fid": "863",
            "stid": "15646294",
            "name": "时之歌合集"
          },
          {
            "fid": "863",
            "stid": "15579730",
            "name": "明日之后合集"
          },
          {
            "fid": "863",
            "stid": "15521348",
            "name": "纯白魔女合集"
          },
          {
            "fid": "863",
            "stid": "15507425",
            "name": "少女歌剧-Re LIVE-合集"
          },
          {
            "fid": "863",
            "stid": "15312764",
            "name": "一零计划合集"
          },
          {
            "fid": "863",
            "stid": "15173226",
            "name": "神都夜行录"
          },
          {
            "fid": "863",
            "stid": "14906309",
            "name": "流星群侠传"
          },
          {
            "fid": "863",
            "stid": "14428878",
            "name": "苍青幻影合集"
          },
          {
            "fid": "863",
            "stid": "14355027",
            "name": "非人学园"
          },
          {
            "fid": "863",
            "stid": "14274222",
            "name": "链战"
          },
          {
            "fid": "863",
            "stid": "14073850",
            "name": "牧羊人之心"
          },
          {
            "fid": "863",
            "stid": "13737106",
            "name": "苍之纪元"
          },
          {
            "fid": "863",
            "stid": "13401426",
            "name": "楚留香"
          },
          {
            "fid": "863",
            "stid": "13361173",
            "name": "猎魂觉醒"
          },
          {
            "fid": "863",
            "stid": "13309303",
            "name": "旅行青蛙"
          },
          {
            "fid": "863",
            "stid": "13225011",
            "name": "魔卡领域"
          },
          {
            "fid": "863",
            "stid": "13196199",
            "name": "QQ飞车"
          },
          {
            "fid": "863",
            "stid": "13086244",
            "name": "Kirara Fantasia"
          },
          {
            "fid": "863",
            "stid": "12990470",
            "name": "永远的7日之都"
          },
          {
            "fid": "863",
            "stid": "12858335",
            "name": "苍蓝境界"
          },
          {
            "fid": "863",
            "stid": "12679759",
            "name": "想不想修真"
          },
          {
            "fid": "863",
            "stid": "12480607",
            "name": "水晶之心合集"
          },
          {
            "fid": "863",
            "stid": "12466411",
            "name": "questland"
          },
          {
            "fid": "863",
            "stid": "12419343",
            "name": "拉结尔"
          },
          {
            "fid": "863",
            "stid": "12367942",
            "name": "超进化物语"
          },
          {
            "fid": "863",
            "stid": "12290633",
            "name": "神代梦华谭"
          },
          {
            "fid": "863",
            "stid": "12067303",
            "name": "战舰联盟"
          },
          {
            "fid": "863",
            "stid": "11734486",
            "name": "荣耀战棋"
          },
          {
            "fid": "863",
            "stid": "11489391",
            "name": "喵星大作战",
            "info": "CATS"
          },
          {
            "fid": "863",
            "stid": "11200121",
            "name": "三国志曹操传"
          },
          {
            "fid": "863",
            "stid": "11105519",
            "name": "龙之谷"
          },
          {
            "fid": "863",
            "stid": "10457312",
            "name": "剑与家园"
          },
          {
            "fid": "863",
            "stid": "10140946",
            "name": "率土之滨"
          },
          {
            "fid": "863",
            "stid": "10126611",
            "name": "另一个伊甸"
          },
          {
            "fid": "863",
            "stid": "9957698",
            "name": "召唤图板",
            "info": "Summons Board"
          },
          {
            "fid": "863",
            "stid": "9823651",
            "name": "晓之轨迹"
          },
          {
            "fid": "863",
            "stid": "9821244",
            "name": "地下城堡2"
          },
          {
            "fid": "863",
            "stid": "9605923",
            "name": "英雄与冒险",
            "info": "Heroes Quest"
          },
          {
            "fid": "863",
            "stid": "9481457",
            "name": "无尽远征"
          }
        ]
      },
      {
        "id": "10010",
        "name": "联运游戏",
        "forums": [
          {
            "fid": "453",
            "name": "魔力宝贝",
            "info": "魔力宝贝(手游)"
          },
          {
            "fid": "537",
            "name": "大航海时代5"
          },
          {
            "fid": "420",
            "name": "我叫MT4"
          },
          {
            "fid": "469",
            "name": "像素骑士团"
          },
          {
            "fid": "601",
            "name": "晓之轨迹"
          },
          {
            "fid": "428",
            "stid": "31576766",
            "name": "联运网页游戏"
          }
        ]
      }
    ]
  },
  {
    "id": "trad",
    "name": "传统游戏",
    "groups": [
      {
        "id": "10011",
        "name": "传统游戏",
        "forums": [
          {
            "fid": "414",
            "name": "游戏综合讨论区"
          },
          {
            "fid": "510505",
            "name": "游戏业界新闻"
          },
          {
            "fid": "614",
            "name": "PS游戏综合讨论"
          },
          {
            "fid": "615",
            "name": "XBOX游戏综合讨论"
          },
          {
            "fid": "616",
            "name": "Nintendo游戏综合讨论",
            "info": "百年老店任天堂"
          },
          {
            "fid": "510431",
            "name": "ROG掌机",
            "info": "尽掌控 超会玩"
          },
          {
            "fid": "-21175563",
            "name": "传统RPG综合讨论",
            "info": "类跑团游戏讨论"
          },
          {
            "fid": "-60252908",
            "name": "文字冒险游戏综合讨论",
            "info": "Galgame"
          },
          {
            "fid": "510588",
            "name": "Grаnd Thеft Autо 系列"
          },
          {
            "fid": "510585",
            "name": "影之刃零"
          },
          {
            "fid": "414",
            "stid": "35925536",
            "name": "独立游戏"
          },
          {
            "fid": "489",
            "name": "怪物猎人"
          },
          {
            "fid": "510494",
            "name": "海马云电脑",
            "info": "特效全开玩3A"
          },
          {
            "fid": "414",
            "stid": "46265028",
            "name": "喵喵的结合"
          },
          {
            "fid": "629",
            "name": "武侠/仙侠游戏综合"
          },
          {
            "fid": "510383",
            "name": "Steam Deck"
          },
          {
            "fid": "510481",
            "name": "流放之路 系列",
            "info": "Path of Exile 2"
          },
          {
            "fid": "510370",
            "name": "集换式卡牌综合"
          },
          {
            "fid": "591",
            "name": "格斗游戏综合"
          },
          {
            "fid": "414",
            "stid": "17963192",
            "name": "火焰之纹章系列",
            "info": "Fire Emblem"
          },
          {
            "fid": "-452227",
            "name": "精灵宝可梦",
            "info": "Pokemon"
          },
          {
            "fid": "831",
            "name": "艾尔登法环",
            "info": "Elden Ring"
          },
          {
            "fid": "510397",
            "name": "塞尔达传说"
          },
          {
            "fid": "630",
            "name": "全面战争系列",
            "info": "Total War"
          },
          {
            "fid": "414",
            "stid": "18343564",
            "name": "Pokemon Masters"
          },
          {
            "fid": "759",
            "name": "赛博朋克2077",
            "info": "Cyberpunk 2077"
          },
          {
            "fid": "332",
            "name": "战锤40K",
            "info": "Warhammer"
          },
          {
            "fid": "510472",
            "name": "黑神话: 悟空",
            "info": "BLACK MYTH WUKONG"
          },
          {
            "fid": "510368",
            "name": "火炬之光:无限",
            "info": "Torchlight:Infinite"
          },
          {
            "fid": "636",
            "name": "使命召唤系列",
            "info": "Call of Duty"
          },
          {
            "fid": "830",
            "name": "极限竞速:地平线 系列",
            "info": "Forza Horizon"
          },
          {
            "fid": "595",
            "name": "异度神剑",
            "info": "Xenoblade"
          },
          {
            "fid": "709",
            "name": "足球经理2020",
            "info": "Football Manager 2020"
          },
          {
            "fid": "661",
            "name": "Paradox游戏综合讨论",
            "info": "十字军之王 欧陆风云 皇帝:罗马 群星 维多利亚 BattleTech"
          },
          {
            "fid": "510417",
            "name": "博德之门系列",
            "info": "Baldur`s Gate"
          },
          {
            "fid": "510442",
            "name": "杀戮尖塔",
            "info": "Slay the spire"
          },
          {
            "fid": "414",
            "stid": "10436564",
            "name": "最终幻想系列"
          },
          {
            "fid": "558",
            "name": "仁王系列",
            "info": "NIOH 1/2"
          },
          {
            "fid": "513",
            "name": "血源/黑暗之魂",
            "info": "DARK SOULS"
          },
          {
            "fid": "414",
            "stid": "34375277",
            "name": "Falcom系列"
          },
          {
            "fid": "604",
            "name": "星露谷",
            "info": "Stardew Valley"
          },
          {
            "fid": "514",
            "name": "巫师3",
            "info": "The Witcher"
          },
          {
            "fid": "510435",
            "name": "碧蓝幻想Relink",
            "info": "Granblue Fantasy: Relink"
          },
          {
            "fid": "638",
            "name": "生化危机系列",
            "info": "RESIDENT EVIL2"
          },
          {
            "fid": "839",
            "name": "戴森球计划",
            "info": "Dyson Sphere Program"
          },
          {
            "fid": "510388",
            "name": "饥荒",
            "info": "Don&#39;t Starve"
          },
          {
            "fid": "414",
            "stid": "8977716",
            "name": "XCOM系列"
          },
          {
            "fid": "626",
            "name": "太吾绘卷",
            "info": "The Scroll Of Taiwu"
          },
          {
            "fid": "414",
            "stid": "20507739",
            "name": "开拓者系列"
          },
          {
            "fid": "414",
            "stid": "11291877",
            "name": "女神异闻录",
            "info": "Persona"
          },
          {
            "fid": "414",
            "stid": "28937182",
            "name": "仙剑奇侠传系列",
            "info": "Chinese Paladin: Sword and Fairy"
          },
          {
            "fid": "-5951001",
            "name": "文明",
            "info": "策略游戏综合讨论"
          },
          {
            "fid": "414",
            "stid": "20507771",
            "name": "神界原罪系列",
            "info": "Divinity: Original Sin"
          },
          {
            "fid": "644",
            "name": "只狼 影逝二度",
            "info": "Sekiro"
          },
          {
            "fid": "414",
            "stid": "27335147",
            "name": "怪猎物语系列",
            "info": "Monster Hunter stories"
          },
          {
            "fid": "552",
            "name": "Battlefield系列",
            "info": "Battlefield"
          },
          {
            "fid": "-38122457",
            "name": "炼金工房系列",
            "info": "卡莉亚的炼金工房"
          },
          {
            "fid": "628",
            "name": "荒野大镖客2",
            "info": "Red Dead Redemption 2"
          },
          {
            "fid": "510434",
            "name": "幻兽帕鲁"
          },
          {
            "fid": "796",
            "name": "永劫无间"
          },
          {
            "fid": "414",
            "stid": "29147527",
            "name": "帝国时代系列"
          },
          {
            "fid": "414",
            "stid": "39509883",
            "name": "圣兽之王",
            "info": "Unicorn Overlord"
          },
          {
            "fid": "414",
            "stid": "39410495",
            "name": "最后纪元",
            "info": "Last Epoch"
          },
          {
            "fid": "627",
            "name": "刺客信条",
            "info": "Assassin"
          },
          {
            "fid": "455",
            "name": "鬼武者 魂",
            "info": "oni-soul"
          },
          {
            "fid": "510423",
            "name": "超级马力欧奥德赛"
          },
          {
            "fid": "414",
            "stid": "39485540",
            "name": "逆向坍塌:面包房行动"
          },
          {
            "fid": "414",
            "stid": "36344518",
            "name": "龙与地下城OL"
          },
          {
            "fid": "414",
            "stid": "35809125",
            "name": "如龙系列"
          },
          {
            "fid": "414",
            "stid": "35449267",
            "name": "原子之心",
            "info": "Atomic Heart"
          },
          {
            "fid": "414",
            "stid": "35303274",
            "name": "霍格沃茨之遗",
            "info": "Hogwarts Legacy"
          },
          {
            "fid": "414",
            "stid": "34337255",
            "name": "弈仙牌合集"
          },
          {
            "fid": "414",
            "stid": "30549226",
            "name": "消逝的光芒2: 人与仁之战",
            "info": "Dying Light 2 Stay Human"
          },
          {
            "fid": "643",
            "name": "鬼泣5",
            "info": "Devil May Cry"
          },
          {
            "fid": "639",
            "name": "圣歌",
            "info": "Anthem"
          },
          {
            "fid": "634",
            "name": "古剑奇谭",
            "info": "单机版"
          },
          {
            "fid": "724",
            "name": "斯普拉遁",
            "info": "Splatoon"
          },
          {
            "fid": "600",
            "name": "彩虹六号:围攻",
            "info": "Rainbow Six:Siege"
          },
          {
            "fid": "414",
            "stid": "29684154",
            "name": "光环系列",
            "info": "Halo"
          },
          {
            "fid": "414",
            "stid": "28842347",
            "name": "孤岛惊魂系列",
            "info": "Far Cry"
          },
          {
            "fid": "414",
            "stid": "29657842",
            "name": "战意",
            "info": "Conqueror`s Blade"
          },
          {
            "fid": "605",
            "name": "边缘世界",
            "info": "RimWorld"
          },
          {
            "fid": "841",
            "name": "地平线 西之绝境",
            "info": "Horizon Forbidden West"
          },
          {
            "fid": "414",
            "stid": "28436135",
            "name": "破晓传说",
            "info": "Tales of Arise"
          },
          {
            "fid": "561",
            "name": "尼尔系列",
            "info": "NieR"
          },
          {
            "fid": "523",
            "name": "全境封锁",
            "info": "Tom Clancy’s The Division"
          },
          {
            "fid": "519",
            "name": "神秘海域",
            "info": "Uncharted"
          },
          {
            "fid": "495",
            "name": "光荣策略游戏"
          },
          {
            "fid": "486",
            "name": "辐射",
            "info": "Fallout"
          },
          {
            "fid": "416",
            "name": "火炬之光2",
            "info": "Torchlight"
          },
          {
            "fid": "-4760591",
            "name": "侠客风云传"
          },
          {
            "fid": "510385",
            "name": "卧龙: 苍天陨落",
            "info": "Wo Long: Fallen Dynasty"
          },
          {
            "fid": "414",
            "stid": "26859153",
            "name": "植物大战僵尸",
            "info": "Plants vs Zombies"
          },
          {
            "fid": "510421",
            "name": "星空",
            "info": "Starfield"
          },
          {
            "fid": "510440",
            "name": "人魅"
          },
          {
            "fid": "510439",
            "name": "三国志汉末霸业"
          },
          {
            "fid": "510438",
            "name": "苍翼：混沌效应",
            "info": "Blazblue: Entropy Effect"
          },
          {
            "fid": "414",
            "stid": "26149723",
            "name": "先驱者",
            "info": "Outriders"
          },
          {
            "fid": "414",
            "stid": "26144509",
            "name": "双人成行",
            "info": "It Takes Two"
          },
          {
            "fid": "414",
            "stid": "25565083",
            "name": "英灵神殿",
            "info": "Valheim"
          },
          {
            "fid": "414",
            "stid": "25327031",
            "name": "鬼谷八荒",
            "info": "Tale of Immortal"
          },
          {
            "fid": "414",
            "stid": "24454152",
            "name": "渡神纪: 芬尼斯崛起",
            "info": "Immortals: Fenyx Rising"
          },
          {
            "fid": "414",
            "stid": "24227796",
            "name": "使命召唤: 冷战",
            "info": "Call of Duty: Black Ops Cold War"
          },
          {
            "fid": "414",
            "stid": "23904706",
            "name": "轩辕剑柒",
            "info": "XuanYuan Sword 7"
          },
          {
            "fid": "414",
            "stid": "23904632",
            "name": "看门狗: 军团",
            "info": "Watch Dogs: Legion"
          },
          {
            "fid": "679",
            "name": "无主之地系列",
            "info": "BORDERLANDS"
          },
          {
            "fid": "414",
            "stid": "22833687",
            "name": "糖豆人: 终极淘汰赛",
            "info": "Fall Guys: Ultimate Knockout"
          },
          {
            "fid": "414",
            "stid": "22743480",
            "name": "动物森友会 口袋露营广场"
          },
          {
            "fid": "414",
            "stid": "22450886",
            "name": "对马岛之魂",
            "info": "Ghost of Tsushima"
          },
          {
            "fid": "414",
            "stid": "22407158",
            "name": "宝可梦大集结",
            "info": "Pokemon Unite"
          },
          {
            "fid": "414",
            "stid": "22176633",
            "name": "盗贼之海",
            "info": "Sea of Thieves"
          },
          {
            "fid": "705",
            "name": "任天堂明星大乱斗",
            "info": "Super Smash Bros"
          },
          {
            "fid": "414",
            "stid": "22090017",
            "name": "最后生还者 第二部",
            "info": "The Last of Us"
          },
          {
            "fid": "710",
            "name": "动物森友会"
          },
          {
            "fid": "414",
            "stid": "21051903",
            "name": "十三机兵防卫圈"
          },
          {
            "fid": "414",
            "stid": "20507790",
            "name": "永恒之柱系列",
            "info": "Pillars of Eternity"
          },
          {
            "fid": "414",
            "stid": "20440715",
            "name": "破坏领主",
            "info": "Wolcen:Lords of Mayhem"
          },
          {
            "fid": "414",
            "stid": "18855745",
            "name": "东方大战争"
          },
          {
            "fid": "414",
            "stid": "18352958",
            "name": "异界锁链",
            "info": "Astral Chain"
          },
          {
            "fid": "414",
            "stid": "18061643",
            "name": "碧蓝幻想 Versus",
            "info": "Granblue Fantasy Versus"
          },
          {
            "fid": "414",
            "stid": "17743136",
            "name": "超级马力欧创作家"
          },
          {
            "fid": "414",
            "stid": "17648142",
            "name": "血污：夜之仪式",
            "info": "Bloodstained: Ritual of the Night"
          },
          {
            "fid": "414",
            "stid": "16534739",
            "name": "隐形守护者",
            "info": "The Invisible Guardian"
          },
          {
            "fid": "414",
            "stid": "16265018",
            "name": "生化危机系列",
            "info": "Resident Evil"
          },
          {
            "fid": "414",
            "stid": "16228100",
            "name": "圣歌",
            "info": "Anthem"
          },
          {
            "fid": "414",
            "stid": "15437981",
            "name": "河洛群侠传"
          },
          {
            "fid": "414",
            "stid": "13899987",
            "name": "战神系列",
            "info": "God of War"
          },
          {
            "fid": "414",
            "stid": "13699614",
            "name": "战锤:末世鼠疫"
          },
          {
            "fid": "414",
            "stid": "10050613",
            "name": "战争机器",
            "info": "Gears of war 4"
          },
          {
            "fid": "414",
            "stid": "8961703",
            "name": "古墓丽影"
          },
          {
            "fid": "414",
            "stid": "8918060",
            "name": "家园:卡拉克沙漠",
            "info": "Homeworld:Deserts of Kharak"
          }
        ]
      }
    ]
  },
  {
    "id": "mmo",
    "name": "网络游戏",
    "groups": [
      {
        "id": "10012",
        "name": "网络游戏",
        "forums": [
          {
            "fid": "300",
            "name": "网络游戏综合"
          },
          {
            "fid": "855",
            "name": "诛仙世界"
          },
          {
            "fid": "-362960",
            "name": "最终幻想14",
            "info": "幻想，此刻成真"
          },
          {
            "fid": "842",
            "name": "命运方舟",
            "info": "Lost ARK"
          },
          {
            "fid": "-7861121",
            "name": "剑网3",
            "info": "J3客户端版"
          },
          {
            "fid": "840",
            "name": "游戏王：大师决斗",
            "info": "Yu-Gi-Oh! Master Duel"
          },
          {
            "fid": "510489",
            "name": "三角洲行动",
            "info": "Delta Force"
          },
          {
            "fid": "510508",
            "name": "无烬战争"
          },
          {
            "fid": "510501",
            "name": "永恒轮回"
          },
          {
            "fid": "300",
            "stid": "42663692",
            "name": "漫威争锋"
          },
          {
            "fid": "510527",
            "name": "燕云十六声"
          },
          {
            "fid": "796",
            "name": "永劫无间"
          },
          {
            "fid": "300",
            "stid": "47598591",
            "name": "遗忘之海"
          },
          {
            "fid": "-46468",
            "name": "坦克世界",
            "info": "World of Tanks"
          },
          {
            "fid": "441",
            "name": "战舰世界",
            "info": "WoWS"
          },
          {
            "fid": "707",
            "name": "冒险岛",
            "info": "MapleStory"
          },
          {
            "fid": "510500",
            "name": "影之诗",
            "info": "Shadowverse"
          },
          {
            "fid": "510349",
            "name": "梦幻西游"
          },
          {
            "fid": "633",
            "name": "无限法则",
            "info": "Ring of Elysium"
          },
          {
            "fid": "-2081117",
            "name": "游戏王",
            "info": "遊☆戯☆王相关讨论"
          },
          {
            "fid": "844",
            "name": "反恐行动",
            "info": "MAT"
          },
          {
            "fid": "603",
            "name": "星际战甲",
            "info": "Warframe"
          },
          {
            "fid": "443",
            "name": "EAFC系列",
            "info": "EAFC &#92; FIFA"
          },
          {
            "fid": "640",
            "name": "Apex英雄",
            "info": "Apex Legends"
          },
          {
            "fid": "-47218",
            "name": "地下城与勇士",
            "info": "DNF玩家聚集地"
          },
          {
            "fid": "300",
            "stid": "34777022",
            "name": "Paragon: The Overprime"
          },
          {
            "fid": "-235147",
            "name": "激战2:巨龙绝境",
            "info": "Guild Wars 2"
          },
          {
            "fid": "568",
            "name": "绝地求生",
            "info": "PUBG"
          },
          {
            "fid": "618",
            "name": "古剑奇谭网络版",
            "info": "网络版"
          },
          {
            "fid": "300",
            "stid": "20348331",
            "name": "逃离塔科夫",
            "info": "Escape from Tarkov"
          },
          {
            "fid": "-6194253",
            "name": "战争雷霆",
            "info": "War Thunder"
          },
          {
            "fid": "481",
            "name": "Minecraft",
            "info": "Minecraft"
          },
          {
            "fid": "510412",
            "name": "卡拉彼丘"
          },
          {
            "fid": "-2371813",
            "name": "星战前夜",
            "info": "EVE"
          },
          {
            "fid": "435",
            "name": "上古卷轴Online",
            "info": "ESO"
          },
          {
            "fid": "300",
            "stid": "9079209",
            "name": "恐怖黎明",
            "info": "Grim Dawn"
          },
          {
            "fid": "510503",
            "name": "星痕共鸣"
          },
          {
            "fid": "764",
            "name": "星际公民"
          },
          {
            "fid": "609",
            "name": "堡垒之夜",
            "info": "Fortnite"
          },
          {
            "fid": "563",
            "name": "命运",
            "info": "Destiny"
          },
          {
            "fid": "425",
            "name": "行星边际2",
            "info": "Planetside"
          },
          {
            "fid": "432",
            "name": "战机世界"
          },
          {
            "fid": "300",
            "stid": "38799202",
            "name": "THE FINALS"
          },
          {
            "fid": "300",
            "stid": "38632827",
            "name": "解限机Mechabreak"
          },
          {
            "fid": "300",
            "stid": "31190666",
            "name": "黑色沙漠",
            "info": "Black Desert"
          },
          {
            "fid": "300",
            "stid": "30179445",
            "name": "十三月",
            "info": "Undecember"
          },
          {
            "fid": "454",
            "name": "神之浩劫",
            "info": "SMITE"
          },
          {
            "fid": "452",
            "name": "天涯明月刀",
            "info": "Moonlight Blade"
          },
          {
            "fid": "300",
            "stid": "28966105",
            "name": "帝国神话"
          },
          {
            "fid": "611",
            "name": "逆水寒"
          },
          {
            "fid": "300",
            "stid": "28718283",
            "name": "新世界",
            "info": "New World"
          },
          {
            "fid": "300",
            "stid": "28106137",
            "name": "神佑释放",
            "info": "Bless Unleashed"
          },
          {
            "fid": "515",
            "name": "冒险岛2",
            "info": "MapleStory2"
          },
          {
            "fid": "442",
            "name": "逆战"
          },
          {
            "fid": "427",
            "name": "怪物猎人Online"
          },
          {
            "fid": "-15219445",
            "name": "巫师之昆特牌",
            "info": "少年不来把昆特牌吗？"
          },
          {
            "fid": "-38213667",
            "name": "万智牌",
            "info": "MTG"
          },
          {
            "fid": "641",
            "name": "多多自走棋",
            "info": "AUTOCHESS"
          },
          {
            "fid": "510406",
            "name": "蓝色协议",
            "info": "Blue Protocol"
          },
          {
            "fid": "723",
            "name": "街头篮球"
          },
          {
            "fid": "353",
            "name": "纽沃斯英雄传",
            "info": "Heroes of Newearth"
          },
          {
            "fid": "300",
            "stid": "17798179",
            "name": "跑跑卡丁车"
          },
          {
            "fid": "300",
            "stid": "11597730",
            "name": "H1Z1:King of the Kill"
          }
        ]
      }
    ]
  },
  {
    "id": "club",
    "name": "社区事务",
    "groups": [
      {
        "id": "10013",
        "name": "国家地理俱乐部",
        "forums": [
          {
            "fid": "10",
            "name": "银色黎明裁判所",
            "info": "站务管理 问题解答 版务投诉"
          },
          {
            "fid": "335",
            "name": "论坛开发",
            "info": "APP/网站BUG/建议"
          }
        ]
      },
      {
        "id": "10015",
        "name": "合集",
        "forums": [
          {
            "fid": "781",
            "name": "合集事务"
          },
          {
            "fid": "781",
            "stid": "26926296",
            "name": "用户自建版面申请"
          },
          {
            "fid": "510343",
            "name": "赛车俱乐部"
          },
          {
            "fid": "510349",
            "name": "梦幻西游"
          },
          {
            "fid": "-5944654",
            "name": "ASOUL综合讨论",
            "info": "勇敢牛牛！不怕困难！"
          },
          {
            "fid": "510345",
            "name": "科幻星球"
          },
          {
            "fid": "510416",
            "name": "LoveLive！系列"
          },
          {
            "fid": "781",
            "stid": "34032251",
            "name": "赛尔号SEER"
          },
          {
            "fid": "781",
            "stid": "30022469",
            "name": "钓鱼爱好者"
          },
          {
            "fid": "781",
            "stid": "28636354",
            "name": "三国杀online"
          },
          {
            "fid": "510344",
            "name": "三国杀"
          },
          {
            "fid": "510379",
            "name": "宝可梦TCG"
          },
          {
            "fid": "781",
            "stid": "34042379",
            "name": "皇室奇兵"
          },
          {
            "fid": "781",
            "stid": "31858702",
            "name": "血染钟楼"
          },
          {
            "fid": "781",
            "stid": "30149057",
            "name": "命令与征服系列"
          },
          {
            "fid": "781",
            "stid": "30081562",
            "name": "Torn City"
          },
          {
            "fid": "781",
            "stid": "27881729",
            "name": "SQAUD战术小队"
          },
          {
            "fid": "781",
            "stid": "35552917",
            "name": "黎明杀机",
            "info": "Dead by Daylight"
          },
          {
            "fid": "781",
            "stid": "35404194",
            "name": "无尽战区"
          },
          {
            "fid": "781",
            "stid": "35327462",
            "name": "神之天平"
          },
          {
            "fid": "781",
            "stid": "35323415",
            "name": "KARDS - 二战卡牌游戏"
          },
          {
            "fid": "781",
            "stid": "33544228",
            "name": "盖乐花园"
          },
          {
            "fid": "781",
            "stid": "30432934",
            "name": "卡牌对决"
          },
          {
            "fid": "781",
            "stid": "30279084",
            "name": "脑叶公司",
            "info": "Lobotomy Corporation"
          },
          {
            "fid": "781",
            "stid": "30142213",
            "name": "BaldrSky DiveX"
          },
          {
            "fid": "781",
            "stid": "30059250",
            "name": "噗哟噗哟quest"
          },
          {
            "fid": "781",
            "stid": "29987234",
            "name": "魔法禁书目录: 幻想收束"
          },
          {
            "fid": "781",
            "stid": "29688918",
            "name": "斐格罗斯",
            "info": "Phigros"
          },
          {
            "fid": "781",
            "stid": "28828161",
            "name": "泰拉瑞亚"
          },
          {
            "fid": "781",
            "stid": "28343565",
            "name": "忍者必须死3"
          },
          {
            "fid": "781",
            "stid": "28340492",
            "name": "everdale"
          },
          {
            "fid": "781",
            "stid": "27524441",
            "name": "江湖悠悠"
          },
          {
            "fid": "781",
            "stid": "27408532",
            "name": "露营与野营"
          },
          {
            "fid": "510378",
            "name": "鹅鸭杀"
          },
          {
            "fid": "781",
            "stid": "27291705",
            "name": "阿尔比恩OL",
            "info": "Albion Online"
          },
          {
            "fid": "510386",
            "name": "月亮计划",
            "info": "Project Moon"
          },
          {
            "fid": "510348",
            "name": "死亡细胞"
          },
          {
            "fid": "510346",
            "name": "永歌森林"
          }
        ]
      }
    ]
  }
];
