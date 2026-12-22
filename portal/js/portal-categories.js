// Category keys are stable URL fragments. The second field is the category guide or a prospective use case.
export const CATALOG = {
  games: {
    categories: {
      strategy: ['策略', '权衡布局与资源分配，为后续局势留出余地。'],
      autobattler: ['自走棋', '阵容站位与羁绊构筑'],
      cards: ['卡牌', '牌组构筑与出牌博弈'],
      roguelike: ['肉鸽', '随机涌现与自由构筑'],
      action: ['动作', '看清场上的节奏与信号，在走位与出手间拿捏时机。'],
      shooter: ['射击', '保持火力覆盖，给自己留出一条撤退路线。'],
      defense: ['塔防守卫', '自由布局防线与动态路线调度'],
      multiplayer: ['多人对战', '和朋友同屏对弈，或组队参加实时对战。'],
      tabletop: ['棋牌桌游', '桌面棋盘与回合策略'],
      puzzle: ['解谜', '找出限制条件，再从目标倒推下一步。'],
      match: ['消除合成', '预判落点与合成连锁，给高阶组合留出空间。'],
      building: ['建造', '每放下一块，都会改变下一步可用的空间。'],
      casual: ['休闲', '用一次点击或松手，挑战更高的分数。'],
      management: ['模拟经营', '观察拥堵和运力，及时调整线路和资源。'],
      rpg: ['角色扮演', '职业成长与队伍养成'],
      adventure: ['叙事冒险', '探索地图与分支剧情'],
      platformer: ['平台跳跃', '跳跃节奏与地形穿梭'],
      stealth: ['潜行', '视野掩体与隐匿路线'],
      runner: ['跑酷', '高速闪避与极限冲刺'],
      racing: ['竞速', '抓准入弯点提前漂移蓄能，用氮气与幽灵车比拼每一圈。'],
      sports: ['体育运动', '足球、台球与投篮'],
      rhythm: ['音乐节奏', '踩准节拍连击与谱面挑战'],
      fighting: ['格斗', '招式连段与攻防博弈'],
      sandbox: ['沙盒创造', '地形编辑与自由搭建'],
      survival: ['生存制作', '野外采集与营地求生'],
      idle: ['放置养成', '离线生产与自动升级'],
      mystery: ['悬疑推理', '线索搜集与案件还原'],
      party: ['聚会派对', '多人猜词与合作挑战'],
      rts: ['即时战略', '资源调配与多线指挥'],
      simulation: ['物理模拟', '物理交互与力学实验'],
    },
    works: {
      'star-core-arena': ['multiplayer', 'shooter', 'action'],
      'hexa-isle': ['building', 'puzzle', 'strategy'],
      'orbit-metro': ['management', 'strategy', 'building'],
      'planet-merge': ['match', 'casual'],
      'apex-drift': ['racing', 'sports', 'casual'],
    },
  },
  tools: {
    categories: {
      image: ['摄影图像', '从取景到压缩，预览细节再导出。'],
      design: ['设计配色', '从实拍提取颜色与胶片调色。'],
      documents: ['文档办公', '排版、比对和转换，交付前先核对预览。'],
      text: ['文本处理', '粘贴原文，检查每一处变化，再复制或导出。'],
      developer: ['开发工具', '核对编码内容和转换结果，再交给下一个程序。'],
      focus: ['时间效率', '番茄专注与节奏计时'],
      tasks: ['任务管理', '待办清单与进度跟踪'],
      finance: ['财务记账', '分摊记账与还贷测算'],
      calculator: ['计算换算', '公式计算与单位换算'],
      daily: ['生活实用', '需要分享网址或生成二维码时，直接打开对应工具。'],
      privacy: ['隐私安全', '分享前检查照片里可能泄露的定位与拍摄信息。'],
      notes: ['笔记知识', '本地 Markdown 笔记与大纲'],
      planning: ['日历提醒', '日程安排与事件提醒'],
      education: ['教育学习', '间隔复习与错题整理'],
      language: ['语言翻译', '词典与离线短语手册'],
      ai: ['AI 助手', '本地识别与内容摘要'],
      audio: ['音频音乐', '节拍器、调音器与波形分析'],
      video: ['视频处理', '视频裁剪与字幕编辑'],
      drawing: ['绘画创作', '矢量草图与像素绘制'],
      data: ['数据分析', '表格统计与矢量图表'],
      files: ['文件管理', '批量改名与归档整理'],
      health: ['健康运动', '训练计划与运动记录'],
      travel: ['地图出行', '行程安排与路线标记'],
      reading: ['阅读资讯', '电子书与稍后阅读'],
      social: ['社交通讯', '共享留言与协作公告'],
      network: ['网络工具', '地址解析与连通性检查'],
      system: ['设备工具', '屏幕与传感器检测'],
      weather: ['天气环境', '气象记录与空气质量'],
    },
    works: {
      'camera-pwa': ['image', 'design'],
      'pdf-forge': ['documents', 'image'],
      'pixel-lab': ['image', 'privacy'],
      'qr-studio': ['daily', 'developer'],
      'text-forge': ['text', 'documents', 'developer'],
    },
  },
};

export function categoryCounts(type, slugs) {
  const { categories, works } = CATALOG[type];
  const counts = new Map(Object.keys(categories).map(key => [key, 0]));
  for (const slug of slugs) {
    for (const key of works[slug] ?? []) counts.set(key, counts.get(key) + 1);
  }
  return counts;
}
