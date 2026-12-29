import type { ActionId, BuiltInSpeciesId, HotkeyActionId } from './engine/types';
import type { CatClipName } from './engine/catcursor/catcursor.d.ts';
import type { BuiltInAnimalFamily, SpeciesCategory } from './engine/catRuntime';

export type Locale = 'zh' | 'en';

const STORAGE_KEY = 'cursor-xii-lang';

type Listener = (locale: Locale) => void;
const listeners = new Set<Listener>();

function detectInitialLocale(): Locale {
  if (typeof window !== 'undefined') {
    try {
      const urlLang = new URLSearchParams(window.location.search).get('lang')?.toLowerCase();
      if (urlLang === 'zh' || urlLang === 'zh-cn' || urlLang === 'zh-tw') return 'zh';
      if (urlLang === 'en' || urlLang === 'en-us') return 'en';
    } catch {
      // Ignore invalid URL
    }
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved === 'zh' || saved === 'en') return saved;
    } catch {
      // Ignore storage errors
    }
    try {
      const navLang = (navigator.language || '').toLowerCase();
      if (navLang.startsWith('zh')) return 'zh';
    } catch {
      // Ignore navigator errors
    }
  }
  return 'zh';
}

let currentLocale: Locale = detectInitialLocale();

export function getLocale(): Locale {
  return currentLocale;
}

export function setLocale(next: Locale): void {
  if (next === currentLocale) return;
  currentLocale = next;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore storage errors
    }
  }
  applyDocumentMeta(next);
  for (const fn of listeners) {
    try {
      fn(next);
    } catch {
      // Isolate listener errors
    }
  }
}

export function onLocaleChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export interface LocaleStrings {
  htmlLang: string;
  pageTitle: string;
  metaDescription: string;
  brandTitle: string;
  brandAriaLabel: string;
  navAriaLabel: string;
  nav: {
    play: string;
    sheetFull: string;
    sheetShort: string;
    petsFull: string;
    petsShort: string;
    desktopFull: string;
    desktopShort: string;
  };
  langSwitcherAria: string;
  header: {
    soundOn: string;
    soundOff: string;
    soundToggleAria: string;
    catsTriggerAria: string;
    catsTriggerTitle: string;
    catsTriggerCurrent: (petName: string) => string;
    catsGroupAria: string;
    petMenuTitle: string;
    petMenuCount: (count: number) => string;
    importZipShort: string;
    importZipTitle: string;
    importZipAria: string;
    petCategories: Record<SpeciesCategory, string>;
  };
  species: Record<BuiltInSpeciesId, { label: string; shortName: string }>;
  maliketh: {
    label: string;
    shortName: string;
    description: string;
    badge: string;
    subText: string;
  };
  dock: Record<ActionId, { label: string; touchLabel?: string }>;
  play: {
    volumeAria: string;
    desktopItemsAria: string;
    petActionsAria: string;
  };
  desktopFile: {
    meowContent: string;
    open: string;
    openWith: string;
    moveToTrash: string;
    getInfo: string;
    rename: string;
    compress: (name: string) => string;
    duplicate: string;
    makeAlias: string;
    quickLook: string;
    copy: string;
    copySuffix: string;
    aliasSuffix: string;
    restoreBtn: string;
    closeAria: string;
    tagAria: (colorName: string) => string;
    tagColors: Record<string, string>;
    infoTitle: (name: string) => string;
    infoKind: string;
    infoSize: string;
    infoSizeVal: string;
    infoWhere: string;
    infoCreated: string;
    infoTags: string;
    kindZip: string;
    kindAlias: string;
    kindTxt: string;
    tagged: string;
    tagNone: string;
  };
  clips: Record<CatClipName, string>;
  animalClips: Record<'dog' | 'hamster' | 'rabbit' | 'spider' | 'wild', Partial<Record<CatClipName, string>>>;
  sheet: {
    eyebrow: string;
    title: string;
    subtitle: string;
    playerAria: string;
    clipsAria: string;
    prevFrame: string;
    playPause: string;
    nextFrame: string;
    frameReadout: (current: number, total: number) => string;
    scrubberAria: string;
    compassAria: string;
    speedAria: string;
    showBones: string;
    hideBones: string;
    rowsAria: string;
    stripMetaFull: (frames: number, dur: string) => string;
    stripMetaSampled: (shown: number, total: number, dur: string) => string;
    stripFrameTitle: (clipLabel: string, frameNum: number) => string;
    compass: {
      upLeft: string;
      up: string;
      upRight: string;
      left: string;
      right: string;
      downLeft: string;
      down: string;
      downRight: string;
    };
  };
  pets: {
    eyebrow: string;
    title: string;
    subtitle: string;
    ecoPills: [string, string, string, string];
    importTitle: string;
    importSub: string;
    downloadTemplate: string;
    pasteJsonOpen: string;
    pasteJsonClose: string;
    chooseZip: string;
    dropzoneAria: string;
    dropzoneStrong: string;
    dropzoneSpan: string;
    pasteJsonTitle: string;
    pasteJsonHint: string;
    pasteJsonPlaceholder: string;
    pasteJsonSubmit: string;
    pasteJsonClear: string;
    emptyImported: string;
    apiHintLabel: string;
    copySchemaBtn: string;
    copiedSchemaBtn: string;
    aiTitle: string;
    aiSub: string;
    aiModeRig3d: string;
    aiModeBlender: string;
    aiModeCoat: string;
    expandPrompt: string;
    collapsePrompt: string;
    copyPrompt: string;
    copiedPrompt: string;
    aiStep1: string;
    aiStep2: string;
    aiStep3: string;
    aiModeSteps: Record<'rig3d-json' | 'blender-mesh' | 'coat-quick', [string, string, string]>;
    builtinTitle: (importedCount: number) => string;
    builtinSub: string;
    categoryAll: string;
    backToPlay: string;
    builtinBadge: string;
    builtinSubText: (index: number) => string;
    activeGoPlay: string;
    switchPet: string;
    switchShort: string;
    export3dZip: string;
    exportZip: string;
    deleteBtn: string;
    badgeRigZip: string;
    badgeCoatZip: string;
    badgeAutoMesh: string;
    badgeBundled: string;
    warningsBadge: (n: number) => string;
    statParts: (n: number) => string;
    statCoat: string;
    statTriangles: (n: number) => string;
    statMeshes: (n: number) => string;
    statSounds: (n: number) => string;
  };
  desktop: {
    eyebrow: string;
    title: string;
    subtitle: string;
    cardTitle: string;
    cardSub: string;
    envNative: string;
    envWeb: string;
    overlayTitle: string;
    overlayDesc: string;
    pauseTitle: string;
    pauseDesc: string;
    pointerStyleTitle: string;
    pointerStyleDesc: string;
    pointerStyleAria: string;
    pointerSystem: string;
    pointerDot: string;
    pointerLaser: string;
    pointerPaw: string;
    pointerFish: string;
    pointerScaleTitle: string;
    pointerColorTitle: string;
    pointerColorAuto: string;
    dotSizeTitle: string;
    dotSizeDesc: string;
    dotSizeAria: string;
    sizeSmall: string;
    sizeMedium: string;
    sizeLarge: string;
    feedbackTitle: string;
    feedbackDesc: string;
    idleHideTitle: string;
    idleHideDesc: string;
    keepClearTitle: string;
    keepClearDesc: string;
    keepOnTextTitle: string;
    keepOnTextDesc: string;
    pounceCatchupTitle: string;
    pounceCatchupDesc: string;
    panelCompositeTitle: string;
    panelCompositeDesc: string;
    hideOnScreenshotTitle: string;
    hideOnScreenshotDesc: string;
    middleMenuTitle: string;
    middleMenuDesc: string;
    lowPowerTitle: string;
    lowPowerDesc: string;
    dragYarnTitle: string;
    dragYarnDesc: string;
    idleGroomingTitle: string;
    idleGroomingDesc: string;
    speechlessTitle: string;
    speechlessDesc: string;
    startupTitle: string;
    startupDesc: string;
    renderLookTitle: string;
    renderLookDesc: string;
    lookLit: string;
    lookFlat: string;
    outlineWidthTitle: string;
    stripesTitle: string;
    stripesDesc: string;
    hotkeysCardTitle: string;
    hotkeysCardSub: string;
    toggleHotkeyTitle: string;
    toggleHotkeyDesc: string;
    globalShortcutsTitle: string;
    globalShortcutsDesc: string;
    recordKeyBtn: string;
    recordingKeyPrompt: string;
    clearKeyBtn: string;
    conflictBadge: string;
    reactionEnabledCol: string;
    actionNames: Record<HotkeyActionId, string>;
    exportProfileBtn: string;
    importProfileBtn: string;
    profileExported: string;
    profileImported: string;
    profileImportFailed: string;
    pointerSummaryPaw: string;
    pointerSummaryFish: string;
    playVoice: string;
    sayMeow: string;
    resumePet: string;
    pausePet: string;
    downloadWin11: string;
    adminTitle: string;
    adminDesc: string;
    adminElevatedHint: string;
    adminBtn: string;
    adminBadge: string;
    remoteBadge: string;
    previewCanvasTitle: string;
    customCoatName: string;
    speedInstant: string;
    pointerSummaryDot: (px: number) => string;
    pointerSummaryLaser: (px: number) => string;
    pointerSummarySystem: string;
    previewMeta: (pointer: string, scale: string, speed: string, gap: number) => string;
    previewCuesAria: string;
    demoStatic: string;
    demoLink: string;
    demoText: string;
    demoZoom: string;
    demoResize: string;
    demoExtras: string;
    demoCatch: string;
    packsTitle: string;
    packsSub: string;
    packsEmpty: string;
    importZipBtn: string;
    dropzoneStrong: string;
    dropzoneSpan: string;
    inUse: string;
    exportZipTitle: string;
    deletePetTitle: string;
    physicsTitle: string;
    petSize: string;
    petOpacity: string;
    followSpeed: string;
    pointerGap: string;
    idleSleepSec: string;
    soundVolume: string;
    reactClicksTitle: string;
    reactClicksDesc: string;
    reactScrollTitle: string;
    reactScrollDesc: string;
    reactBusyTitle: string;
    reactBusyDesc: string;
    reactVolumeTitle: string;
    reactVolumeDesc: string;
    paletteTitle: string;
    paletteSub: string;
    resetBtn: string;
    enableCustomTitle: string;
    enableCustomDesc: string;
    furColor: string;
    tabbyStripes: string;
    eyeColor: string;
    mouthAccent: string;
    safetyTitle: string;
    safetyBody: string;
  };
  square: {
    tabPlay: string;
    tabSheet: string;
    tabMechanism: string;
    nextPet: string;
    showBones: string;
    hideBones: string;
    rotate45: string;
    clipMeta: (frames: number, duration: number) => string;
  };
  toast: {
    imported: (name: string, modeLabel: string, detail: string) => string;
    modeManifest: string;
    modeAutoMesh: string;
    detailRig: (parts: number, tris: number, meshes: number) => string;
    detailCoat: string;
    importFailed: string;
    removedCustom: string;
  };
  globalDrop: {
    title: string;
    subtitle: string;
  };
}

const ZH: LocaleStrings = {
  htmlLang: 'zh-CN',
  pageTitle: '猫咪光标 — 3D 骨骼桌面宠物与互动游乐场',
  metaDescription:
    '猫咪光标（Cursor XII）— 内置 25 只 3D 骨骼宠物（含缅因猫、暹罗猫、跳蛛、捕鸟蛛、黑寡妇蛛、狐狸、小熊猫、螃蟹、小鼠与迭代黑剑大狗狗玛利喀斯），配备 65 条真实宠物音效、.zip 自定义 3D 模型导入与 Windows 11 桌面宠物。',
  brandTitle: '猫咪光标',
  brandAriaLabel: '猫咪光标首页',
  navAriaLabel: '页面导航',
  nav: {
    play: '游乐场',
    sheetFull: '精灵表',
    sheetShort: '精灵',
    petsFull: '导入宠物',
    petsShort: '宠物',
    desktopFull: '桌面版',
    desktopShort: '桌面',
  },
  langSwitcherAria: '切换界面语言',
  header: {
    soundOn: '声音已开启（点击静音）',
    soundOff: '声音已静音（点击开启）',
    soundToggleAria: '切换声音开关',
    catsTriggerAria: '当前宠物头像，点击切换宠物',
    catsTriggerTitle: '点击切换宠物',
    catsTriggerCurrent: (petName) => `当前宠物：${petName}（点击切换宠物）`,
    catsGroupAria: '宠物选择列表',
    petMenuTitle: '选择宠物',
    petMenuCount: (count) => `共 ${count} 只`,
    importZipShort: '导入 .zip',
    importZipTitle: '导入自定义 3D 宠物 (.zip)',
    importZipAria: '导入自定义 3D 宠物压缩包 (.zip)',
    petCategories: {
      cats: '猫咪',
      dogs: '狗狗',
      small: '小宠',
      wild: '野生',
      spiders: '蜘蛛',
      custom: '自定义',
    },
  },
  species: {
    'black-cat': { label: '黑猫', shortName: '黑猫' },
    'orange-cat': { label: '橘猫', shortName: '橘猫' },
    'calico-cat': { label: '三花猫', shortName: '三花猫' },
    'golden-shaded-cat': { label: '金渐层', shortName: '金渐层' },
    mainecoon: { label: '缅因猫', shortName: '缅因猫' },
    siamese: { label: '暹罗猫', shortName: '暹罗猫' },
    'brown-dog': { label: '棕毛小狗', shortName: '小狗' },
    pug: { label: '巴哥犬', shortName: '巴哥犬' },
    dachshund: { label: '腊肠犬', shortName: '腊肠犬' },
    'golden-retriever': { label: '金毛寻回犬', shortName: '金毛' },
    'jumping-spider': { label: '跳蛛', shortName: '跳蛛' },
    tarantula: { label: '捕鸟蛛', shortName: '捕鸟蛛' },
    'black-widow': { label: '黑寡妇蛛', shortName: '黑寡妇' },
    hamster: { label: '黄金仓鼠', shortName: '仓鼠' },
    mouse: { label: '小鼠', shortName: '小鼠' },
    rabbit: { label: '灰毛兔', shortName: '灰兔' },
    fox: { label: '红狐狸', shortName: '狐狸' },
    redpanda: { label: '小熊猫', shortName: '小熊猫' },
    crab: { label: '红螃蟹', shortName: '螃蟹' },
    'silver-cat': { label: '银渐层', shortName: '银渐层' },
    'blue-cat': { label: '俄蓝猫', shortName: '俄蓝猫' },
    'cream-cat': { label: '奶油猫', shortName: '奶油猫' },
    'mocha-cat': { label: '摩卡猫', shortName: '摩卡猫' },
    'ivory-cat': { label: '雪猫', shortName: '雪猫' },
  },
  maliketh: {
    label: '玛利喀斯 · 黑剑大狗狗',
    shortName: '玛利喀斯',
    description:
      '艾尔登法环玛利喀斯 — WebGL2 片元内 2×2 SSAA 高清立体建模：黑金尖狼耳战盔与眉际眼缝、蓬松白鬃与三瓣白毛大尾巴、多道金边臂甲与弧形臀甲短甲条、手绘黑边轮廓与专属单个 Q 版死根。',
    badge: '艾尔登法环 · 黑剑 3D',
    subText: 'WebGL2 2×2 SSAA · 手绘黑边 · 专属 Q 版死根',
  },
  dock: {
    move: { label: '移动', touchLabel: '行走' },
    left: { label: '左键点击', touchLabel: '轻点' },
    right: { label: '右键点击', touchLabel: '长按' },
    both: { label: '中键点击', touchLabel: '三指轻点' },
    drag: { label: '拖拽毛线球' },
    load: { label: '加载中' },
    scroll: { label: '滚轮滚动', touchLabel: '双指滑动' },
    volume: { label: '音量调节' },
    gentle: { label: '轻轻摇晃' },
    hard: { label: '用力摇晃' },
    rest: { label: '休息' },
  },
  play: {
    volumeAria: '音量滑块',
    desktopItemsAria: '桌面模拟文件',
    petActionsAria: '宠物互动动作栏',
  },
  desktopFile: {
    meowContent: `喵
喵 喵
喵 喵 喵

今日待办
1. 午睡
2. 抓毛线球
3. 继续午睡`,
    open: '打开',
    openWith: '打开方式',
    moveToTrash: '移到废纸篓',
    getInfo: '显示简介',
    rename: '重命名',
    compress: (name) => `压缩「${name}」`,
    duplicate: '制作副本',
    makeAlias: '创建替身',
    quickLook: '快速查看',
    copy: '拷贝内容',
    copySuffix: ' 副本',
    aliasSuffix: ' 替身',
    restoreBtn: '恢复 meow.txt',
    closeAria: '关闭窗口',
    tagAria: (colorName) => `${colorName}标签`,
    tagColors: {
      Red: '红色',
      Orange: '橙色',
      Yellow: '黄色',
      Green: '绿色',
      Blue: '蓝色',
      Purple: '紫色',
      Gray: '灰色',
    },
    infoTitle: (name) => `${name} 简介`,
    infoKind: '种类',
    infoSize: '大小',
    infoSizeVal: '74 字节（磁盘占用 4 KB）',
    infoWhere: '位置',
    infoCreated: '创建时间',
    infoTags: '标签',
    kindZip: 'ZIP 压缩归档',
    kindAlias: '快捷方式 / 替身',
    kindTxt: '纯文本文档',
    tagged: '已标记',
    tagNone: '无',
  },
  clips: {
    idle: '待机',
    walk: '行走',
    run: '奔跑',
    sit: '坐下',
    loading: '加载',
    lieDown: '趴下',
    sleep: '睡觉',
    wake: '醒来',
    pawLeft: '左爪拍击',
    pawRight: '右爪拍击',
    pawBoth: '双爪拍击',
    spinFall: '旋转摔倒',
    purr360: '转圈撒娇',
    stretch: '伸懒腰',
    meow: '喵叫',
    roll: '翻滚',
  },
  animalClips: {
    dog: { meow: '汪叫', purr360: '摇尾转圈' },
    hamster: { meow: '吱吱叫', purr360: '搓脸洗脸' },
    rabbit: { meow: '跺脚', purr360: '开心蹦跳' },
    spider: { meow: '轻叩', purr360: '欢快转圈' },
    wild: { meow: '鸣叫', purr360: '转圈撒娇' },
  },
  sheet: {
    eyebrow: '3D 骨骼动画检视器',
    title: '动作精灵表',
    subtitle: '逐帧检视全部 16 组程序化 3D 骨骼动画，支持 8 方向实时旋转、倍速调节与骨骼线框透视。',
    playerAria: '交互式 3D 骨骼动画播放器',
    clipsAria: '动画片段列表',
    prevFrame: '上一帧',
    playPause: '播放 / 暂停',
    nextFrame: '下一帧',
    frameReadout: (current, total) => `第 ${current} / ${total} 帧`,
    scrubberAria: '动画时间轴滑块',
    compassAria: '八方向朝向罗盘',
    speedAria: '播放倍速',
    showBones: '显示骨骼',
    hideBones: '隐藏骨骼',
    rowsAria: '全部动画精灵序列帧',
    stripMetaFull: (frames, dur) => `${frames} 帧 · ${dur} 秒`,
    stripMetaSampled: (shown, total, dur) => `采样 ${shown} / ${total} 帧 · ${dur} 秒`,
    stripFrameTitle: (clipLabel, frameNum) => `${clipLabel} — 第 ${frameNum} 帧`,
    compass: {
      upLeft: '朝向左上方',
      up: '朝向上方',
      upRight: '朝向右上方',
      left: '朝向左侧',
      right: '朝向右侧',
      downLeft: '朝向左下方',
      down: '朝向下方',
      downRight: '朝向右下方',
    },
  },
  pets: {
    eyebrow: '开放 3D 宠物生态 · Open Pet Spec v2',
    title: '宠物工坊与开放生态',
    subtitle:
      '不仅内置 25 只 3D 骨骼宠物，更全面开放创作与分享标准：复制提示词让 AI 直出 JSON 粘贴秒运行，或直接拖入 Blender / Tripo / Meshy 导出的 .glb / .obj 3D 模型，也可一键导出 .zip 分享给社区二创。',
    ecoPills: [
      'Open Pet Spec v2 开放标准',
      '22 根 3D 骨骼 · 自动驱动 16 组动画',
      '免打包直拖 .zip / .json / .glb / .obj',
      '支持作者署名 · 开源协议 · 一键导出分享',
    ],
    importTitle: '多格式开放导入工作台',
    importSub:
      '与内置 3D 宠物同源的<strong>真 3D 骨骼引擎</strong>：无需手动压缩，支持直接拖入 <code>.zip</code> 宠物包、<code>manifest.json</code>（<code>rig3d</code> / <code>coat</code>）、外部 <code>.glb</code> 或 <code>.obj + .mtl</code> 3D 模型，也支持把 AI 回复的 JSON 代码直接粘贴进来一键校验并生效。',
    downloadTemplate: '下载创作模板包 .zip',
    pasteJsonOpen: '粘贴 AI JSON 导入',
    pasteJsonClose: '收起 JSON 粘贴区',
    chooseZip: '选择文件导入',
    dropzoneAria: '拖拽或点击导入 .zip / .json / .glb / .obj 3D 宠物文件',
    dropzoneStrong: '直接拖入 .zip / .json / .glb / .obj（可多选附带 .mtl 与音效），或点击选择',
    dropzoneSpan: '自动容错识别骨骼别名与材质，并自动封装为标准 <code>.zip</code> 持久化与随时导出分享',
    pasteJsonTitle: '直接粘贴 AI 生成的整段回复或 manifest.json',
    pasteJsonHint: '无需删掉多余文字或 ```json 代码块，也不必手动打 zip — 点击导入即可自动提取、校验并激活新宠物。',
    pasteJsonPlaceholder: '将 AI 输出的整段回复或 { "format": "cursor-xii-animal", ... } 粘贴到这里...',
    pasteJsonSubmit: '校验并一键导入',
    pasteJsonClear: '清空',
    emptyImported:
      '尚未导入自定义宠物。点击上方「粘贴 AI JSON 导入」或直接拖入 <code>.zip / .json / .glb / .obj</code> 即可体验；也可以下载「创作模板包 .zip」（内含 <code>.obj</code> 示例、Blender 一键导出脚本与三套 AI 提示词）。',
    apiHintLabel: '开放 SDK：',
    copySchemaBtn: '复制开放规范 JSON',
    copiedSchemaBtn: '已复制规范 ✓',
    aiTitle: 'AI 宠物创作提示词工坊（3 种创作路径）',
    aiSub:
      '按你的工具偏好切换提示词，复制给任意 AI（ChatGPT / Claude / Gemini / DeepSeek 等），末尾填上想要的宠物设定即可产出符合 <code>Open Pet Spec v2</code> 的标准宠物。',
    aiModeRig3d: '⚡ 零工具直出 3D JSON（推荐）',
    aiModeBlender: '🧊 Blender · GLB 建模脚本',
    aiModeCoat: '🎨 极速品种换色涂装',
    expandPrompt: '展开预览提示词',
    collapsePrompt: '收起提示词',
    copyPrompt: '一键复制当前提示词',
    copiedPrompt: '已复制提示词 ✓',
    aiStep1: '点击「一键复制当前提示词」并粘贴给任意 AI',
    aiStep2: '把末尾【】改成你想做的宠物（如：戴巫师帽的小狐狸）',
    aiStep3: '复制 AI 回复，直接贴进上方「粘贴 AI JSON 导入」即可秒变桌面宠物',
    aiModeSteps: {
      'rig3d-json': [
        '点击「一键复制当前提示词」发给任意 AI 助手',
        '把末尾【】替换成你想创作的 3D 宠物形象与配饰',
        '把 AI 输出整段粘贴进上方「粘贴 AI JSON 导入」即可秒运行（免打包）',
      ],
      'blender-mesh': [
        '复制 Blender 建模提示词，让 AI 生成可运行的 Blender <code>.py</code> 脚本',
        '在 Blender 中运行脚本自动建模并导出带骨骼命名的 <code>.glb</code> 或 <code>.zip</code>',
        '把导出的 <code>.glb</code>（或 <code>.obj + .mtl</code> / <code>.zip</code>）直接拖入上方自动绑骨',
      ],
      'coat-quick': [
        '复制极速涂装提示词发给 AI，只需 25 行 JSON 即可定制全新毛色品种',
        '自定义主毛色、条纹、肚皮、瞳色、耳朵粉度与 12 套内置宠物音色',
        '把 AI 生成的 JSON 粘贴进上方「粘贴 AI JSON 导入」立刻生效并可导出分享',
      ],
    },
    builtinTitle: (importedCount) =>
      `内置 25 只 3D 宠物图鉴${importedCount > 0 ? ` · 已导入 ${importedCount} 只社区/自建宠物` : ''}`,
    builtinSub:
      '包含 11 只经典与品种猫咪（含三花、金渐层、缅因、暹罗）、4 只狗狗、3 只八足蜘蛛（跳蛛/捕鸟蛛/黑寡妇）、仓鼠/小鼠/灰兔、狐狸/小熊猫/螃蟹，以及可导出参考的「玛利喀斯 · 黑剑大狗狗」。',
    categoryAll: '全部',
    backToPlay: '前往游乐场互动',
    builtinBadge: '3D 骨骼',
    builtinSubText: (index) => `内置 #${index + 1} · 3D 投影骨骼模型`,
    activeGoPlay: '使用中 · 去互动',
    switchPet: '切换宠物',
    switchShort: '切换',
    export3dZip: '导出参考 .zip',
    exportZip: '导出分享 .zip',
    deleteBtn: '删除',
    badgeRigZip: '3D 骨骼包',
    badgeCoatZip: '3D 涂装包',
    badgeAutoMesh: '自动绑骨 3D 网格',
    badgeBundled: '内置 3D 建模',
    warningsBadge: (n) => `已自动修正 ${n} 项`,
    statParts: (n) => `${n} 个 3D 部件`,
    statCoat: '3D 涂装',
    statTriangles: (n) => `${n} 个三角面`,
    statMeshes: (n) => `${n} 个网格文件`,
    statSounds: (n) => `${n} 个音效`,
  },
  desktop: {
    eyebrow: 'Windows 11 桌面控制中心',
    title: '桌面宠物偏好设置',
    subtitle: '配置多屏透明覆盖层、小黑点 / 发光激光笔光标、待机舔爪与无语反应、节能模式及自定义毛色方案。',
    cardTitle: 'Windows 11 桌面宠物',
    cardSub:
      '透明穿透多屏覆盖层，支持小黑点与发光红点激光笔（悬停链接变小老鼠）、70% 半透明拖拽毛线球、精确触摸板双指翻滚、顶部标题栏与任务栏避让以及原生 Win32 守护。',
    envNative: 'Win11 原生客户端',
    envWeb: '网页预览模式',
    overlayTitle: '桌面宠物覆盖层',
    overlayDesc: '让你的 3D 宠物在全部 Windows 11 显示器上自由漫步',
    pauseTitle: '暂停宠物（Ctrl + Alt + P）',
    pauseDesc: '冻结桌面覆盖层、停止渲染循环并立即恢复原生系统光标',
    pointerStyleTitle: '光标样式',
    pointerStyleDesc: '选择系统箭头、低延迟精准小黑点，或发光红点激光笔（链接悬停变为激光小老鼠）',
    pointerStyleAria: '选择光标样式',
    pointerSystem: '系统光标',
    pointerDot: '小黑点',
    pointerLaser: '红点激光',
    pointerPaw: '专属爪印',
    pointerFish: '小鱼干',
    pointerScaleTitle: '爪印 / 小鱼干尺寸倍率',
    pointerColorTitle: '指针自定义配色',
    pointerColorAuto: '自动跟随毛色',
    dotSizeTitle: '光标尺寸',
    dotSizeDesc: '在「小黑点」与「红点激光」模式下生效（4px / 6px / 8px）',
    dotSizeAria: '选择光标尺寸',
    sizeSmall: '小',
    sizeMedium: '中',
    sizeLarge: '大',
    feedbackTitle: '交互光标反馈',
    feedbackDesc: '点击回弹，悬停链接变形（激光模式呈发光小老鼠），选字、缩放、移动、准星与禁用状态实时自适应',
    idleHideTitle: '静止 1 秒后隐藏光标',
    idleHideDesc: '停下 1 秒后宠物按住光点并拨到身下入睡；轻挪低头找点，快移立刻追赶',
    keepClearTitle: '避让系统操作区与顶部标题栏',
    keepClearDesc: '自动避开光标热点、窗口顶部 44px 标题栏按钮、任务栏图标与文本选区',
    keepOnTextTitle: '选字输入时上下翻避保留宠物',
    keepOnTextDesc: '遇到 I 型文本光标时自动抬升到文字上方（靠屏顶时自动翻到下方），不遮挡打字且不消失',
    pounceCatchupTitle: '快速移动前扑跟手动画',
    pounceCatchupDesc: '以系统光标为准，高速甩动鼠标时宠物触发敏捷前扑飞跃，瞬间跟上光标不掉队',
    panelCompositeTitle: '系统面板穿透显示（免管理员）',
    panelCompositeDesc: '移到任务栏、开始菜单与通知中心时，自动将宠物合成到系统指针旁继续显示',
    hideOnScreenshotTitle: '截屏与录屏中隐藏宠物',
    hideOnScreenshotDesc: '启用 Windows 显示保护（Win10 2004+ / Win11），截图、OBS 录屏与会议共享画面自动隐身',
    middleMenuTitle: '鼠标中键长按 1 秒快捷菜单',
    middleMenuDesc: '桌面任意位置按住中键不动 1 秒，原生弹出显隐、换宠与“关闭当前动作反应”菜单',
    lowPowerTitle: '低功耗模式（30 帧 + 深睡休眠）',
    lowPowerDesc: '关闭时解锁显示器原生高帧率；开启后上限 30 FPS 并在深睡 8 秒后彻底停帧节能',
    dragYarnTitle: '拖拽半透明毛线球',
    dragYarnDesc: '桌面左键拖动时呈现 70% 半透明滚动毛线球，保持文字选区清晰可见',
    idleGroomingTitle: '坐姿待机舔爪与挠耳',
    idleGroomingDesc: '入睡延迟 ≥ 5 秒时，坐姿等待期间随机穿插舔爪或单眼微眯挠耳朵动画',
    speechlessTitle: '追不上无语反应（···）',
    speechlessDesc: '持续 2 秒高速甩动鼠标追不上时，宠物会无奈坐下眯眼并冒出「···」',
    startupTitle: '开机静默自启',
    startupDesc: '登录当前 Windows 账户时自动最小化运行于系统托盘',
    renderLookTitle: '着色质感（柔光立体 / 经典平涂）',
    renderLookDesc: '切换内置 2.5D 宠物的体积柔光层次与经典扁平漫画风',
    lookLit: '柔光立体',
    lookFlat: '经典平涂',
    outlineWidthTitle: '外轮廓描边粗细',
    stripesTitle: '强制开关猫咪条纹',
    stripesDesc: '为短毛猫自由开启或隐藏虎斑条纹（配合下方条纹配色实时生效）',
    hotkeysCardTitle: '全局快捷键、单动作控制与配置档案',
    hotkeysCardSub: '自定义全局显隐热键与 9 项动作触发快捷键，支持单项动作静音及 JSON 配置备份迁移。',
    toggleHotkeyTitle: '显示 / 暂停全局快捷键',
    toggleHotkeyDesc: '点击录制按钮后直接按下组合键（建议包含两个修饰键，默认 Ctrl+Alt+P）',
    globalShortcutsTitle: '启用动作全局快捷键',
    globalShortcutsDesc: '允许在任意软件中按键立即触发对应宠物动作（自动拦截 Ctrl+C/V/X/Z/Alt+F4 等保留键）',
    recordKeyBtn: '录制按键',
    recordingKeyPrompt: '请按键 (Esc 取消)…',
    clearKeyBtn: '清除',
    conflictBadge: '键位冲突',
    reactionEnabledCol: '自动反应',
    actionNames: {
      move: '移动行走',
      click: '点击拍爪',
      drag: '拖拽伸展',
      scroll: '滚轮翻滚',
      shake: '剧烈晃动摔倒',
      purr: '轻晃撒娇呼噜',
      rest: '静置坐下睡觉',
      meow: '音量发声叫唤',
      busy: '系统忙碌加载',
    },
    exportProfileBtn: '导出配置 JSON',
    importProfileBtn: '导入配置 JSON',
    profileExported: '已导出当前配置文件 (.json)',
    profileImported: '已导入并应用配置档案 ✓',
    profileImportFailed: '配置文件格式无效，导入失败',
    pointerSummaryPaw: '物种专属爪印',
    pointerSummaryFish: '小鱼干指针',
    playVoice: '试听语音',
    sayMeow: '叫一声！',
    resumePet: '恢复宠物',
    pausePet: '暂停宠物',
    downloadWin11: '下载 Windows 11 桌面版',
    adminTitle: '管理员窗口输入兼容（UIPI）',
    adminDesc: '以管理员身份重启后，在任务管理器、管理员终端等提权窗口上也能响应滚轮、点击与拖拽。',
    adminElevatedHint: '检测到当前前台为管理员窗口：Windows UIPI 正在拦截普通权限进程输入，建议提权重启。',
    adminBtn: '以管理员身份重启',
    adminBadge: '管理员模式',
    remoteBadge: '远程桌面安全模式',
    previewCanvasTitle: '点击画布测试光标按压回弹效果',
    customCoatName: '自定义毛色',
    speedInstant: '即时跟随',
    pointerSummaryDot: (px) => `小黑点 ${px}px`,
    pointerSummaryLaser: (px) => `红点激光 ${px}px`,
    pointerSummarySystem: '系统光标',
    previewMeta: (pointer, scale, speed, gap) =>
      `${pointer} · 缩放 ${scale} · 速度 ${speed} · 间距 ${gap} px`,
    previewCuesAria: '交互光标状态演示',
    demoStatic: '常规',
    demoLink: '链接',
    demoText: '选字',
    demoZoom: '缩放',
    demoResize: '调窗',
    demoExtras: '移动/禁用',
    demoCatch: '演示抓点',
    packsTitle: '内置 3D 宠物与自定义模型包（.zip）',
    packsSub:
      '已内置 25 只 3D 骨骼宠物（11 只猫咪、4 只狗狗、3 只八足蜘蛛、仓鼠/小鼠/灰兔、狐狸/小熊猫/螃蟹与黑剑大狗狗玛利喀斯），并支持导入任意 <code>.zip</code> 3D 宠物包（<code>rig3d</code> 骨骼建模或外部 <code>.obj</code> / <code>.glb</code> 自动绑骨）。',
    packsEmpty: '暂未导入自定义宠物包。拖入任意 <code>.zip</code> 宠物压缩包即可自动解析。',
    importZipBtn: '导入 3D .zip 宠物',
    dropzoneStrong: '拖拽 3D 宠物 .zip 压缩包到此处，或点击选择文件',
    dropzoneSpan: '自动解析 <code>manifest.json (kind: "rig3d")</code>、外部 <code>.obj/.mtl</code> 与 <code>.glb</code> 3D 网格以及 <code>sounds/*</code> 音效',
    inUse: '使用中',
    exportZipTitle: '导出 3D .zip 压缩包',
    deletePetTitle: '移除此宠物',
    physicsTitle: '尺寸、透明度、物理手感与全局触发',
    petSize: '宠物缩放比例',
    petOpacity: '宠物不透明度',
    followSpeed: '跟随响应速度',
    pointerGap: '光标安全间距',
    idleSleepSec: '静置入睡延迟',
    soundVolume: '音效音量',
    reactClicksTitle: '响应全局鼠标点击',
    reactClicksDesc: '在 Windows 任意位置按下左键、右键或中键时触发拍爪动作',
    reactScrollTitle: '响应滚轮与触摸板双指滚动',
    reactScrollDesc: '鼠标滚轮与 Windows 精确触摸板双指滑动（含 Chrome / Electron）均可触发翻滚互动',
    reactBusyTitle: '检测系统加载光标',
    reactBusyDesc: '当 Windows 显示繁忙圆环时坐下并展示旋转等待特效',
    reactVolumeTitle: '响应系统音量快捷键',
    reactVolumeDesc: '调节 Windows 系统主音量时触发宠物发声回应',
    paletteTitle: '自定义毛色方案',
    paletteSub: '为内置 3D 骨骼宠物自由定制底色、条纹/斑纹、瞳色与嘴部点缀色。',
    resetBtn: '重置默认',
    enableCustomTitle: '启用自定义毛色',
    enableCustomDesc: '同步应用至游乐场、精灵表与 Windows 11 桌面覆盖层',
    furColor: '主体毛色',
    tabbyStripes: '虎斑条纹',
    eyeColor: '眼睛颜色',
    mouthAccent: '嘴部点缀',
    safetyTitle: 'Windows 11 光标与远控安全保障：',
    safetyBody:
      '内置独立崩溃恢复守护进程（支持 <code>--restore</code>），无论退出、暂停（<code>Ctrl+Alt+P</code>）、异常强杀，还是检测到 RDP / 向日葵 / ToDesk / RustDesk / UU 远程桌面，都会自动通过 <code>SPI_SETCURSORS</code> 恢复并让出系统原版光标。',
  },
  square: {
    tabPlay: '游乐场',
    tabSheet: '精灵表',
    tabMechanism: '骨骼原理',
    nextPet: '切换宠物',
    showBones: '显示骨骼',
    hideBones: '隐藏骨骼',
    rotate45: '旋转 45°',
    clipMeta: (frames, duration) => `${frames} 帧 · ${duration} 秒`,
  },
  toast: {
    imported: (name, modeLabel, detail) => `已导入 3D 宠物「${name}」（${modeLabel}：${detail}）`,
    modeManifest: '3D 模型清单',
    modeAutoMesh: '自动解析 3D 网格',
    detailRig: (parts, tris, meshes) =>
      `${parts} 个部件 / ${tris} 个三角面${meshes > 0 ? ` / ${meshes} 个网格文件` : ''}`,
    detailCoat: '3D 涂装',
    importFailed: '导入自定义宠物失败',
    removedCustom: '已移除自定义宠物包',
  },
  globalDrop: {
    title: '松开即可导入 3D 宠物（.zip / .json / .glb / .obj）',
    subtitle: '自动解析 rig3d / coat 清单、.glb / .obj + .mtl 3D 网格与自定义音效并封装保存',
  },
};

const EN: LocaleStrings = {
  htmlLang: 'en',
  pageTitle: 'Cat Cursor — 3D Skeletal Desktop Pet & Playground',
  metaDescription:
    'Cat Cursor (Cursor XII) — 25 built-in 3D skeletal pets (including Maine Coon, Siamese, Jumping Spider, Tarantula, Black Widow, Fox, Red Panda, Crab, Mouse, and upgraded Maliketh), 65 real pet audio samples, custom .zip 3D importer, and Windows 11 desktop pet.',
  brandTitle: 'Cat Cursor',
  brandAriaLabel: 'Cat Cursor home',
  navAriaLabel: 'Primary navigation',
  nav: {
    play: 'Play',
    sheetFull: 'Sprite Sheet',
    sheetShort: 'Sprites',
    petsFull: 'Import Pets',
    petsShort: 'Pets',
    desktopFull: 'Win11',
    desktopShort: 'Win11',
  },
  langSwitcherAria: 'Switch interface language',
  header: {
    soundOn: 'Sound on (click to mute)',
    soundOff: 'Sound muted (click to unmute)',
    soundToggleAria: 'Toggle sound',
    catsTriggerAria: 'Current pet avatar, click to switch pets',
    catsTriggerTitle: 'Click to switch pets',
    catsTriggerCurrent: (petName) => `Current pet: ${petName} (click to switch)`,
    catsGroupAria: 'Choose a built-in or custom 3D pet',
    petMenuTitle: 'Choose Pet',
    petMenuCount: (count) => `${count} pets`,
    importZipShort: 'Import .zip',
    importZipTitle: 'Import custom 3D pet (.zip)',
    importZipAria: 'Import custom 3D pet archive (.zip)',
    petCategories: {
      cats: 'Cats',
      dogs: 'Dogs',
      small: 'Small Pets',
      wild: 'Wild',
      spiders: 'Spiders',
      custom: 'Custom',
    },
  },
  species: {
    'black-cat': { label: 'Black Cat', shortName: 'Black Cat' },
    'orange-cat': { label: 'Orange Tabby', shortName: 'Orange' },
    'calico-cat': { label: 'Calico Cat', shortName: 'Calico' },
    'golden-shaded-cat': { label: 'Golden Shaded Cat', shortName: 'Golden Cat' },
    mainecoon: { label: 'Maine Coon', shortName: 'Maine Coon' },
    siamese: { label: 'Siamese Cat', shortName: 'Siamese' },
    'brown-dog': { label: 'Brown Dog', shortName: 'Brown Dog' },
    pug: { label: 'Pug', shortName: 'Pug' },
    dachshund: { label: 'Dachshund', shortName: 'Dachshund' },
    'golden-retriever': { label: 'Golden Retriever', shortName: 'Golden' },
    'jumping-spider': { label: 'Jumping Spider', shortName: 'Jumping' },
    tarantula: { label: 'Tarantula', shortName: 'Tarantula' },
    'black-widow': { label: 'Black Widow', shortName: 'Widow' },
    hamster: { label: 'Golden Hamster', shortName: 'Hamster' },
    mouse: { label: 'Mouse', shortName: 'Mouse' },
    rabbit: { label: 'Grey Rabbit', shortName: 'Rabbit' },
    fox: { label: 'Red Fox', shortName: 'Fox' },
    redpanda: { label: 'Red Panda', shortName: 'Red Panda' },
    crab: { label: 'Red Crab', shortName: 'Crab' },
    'silver-cat': { label: 'Silver Tabby', shortName: 'Silver' },
    'blue-cat': { label: 'Russian Blue', shortName: 'Blue' },
    'cream-cat': { label: 'Cream Tabby', shortName: 'Cream' },
    'mocha-cat': { label: 'Mocha Tabby', shortName: 'Mocha' },
    'ivory-cat': { label: 'Snow Cat', shortName: 'Snow' },
  },
  maliketh: {
    label: 'Maliketh, the Black Blade',
    shortName: 'Maliketh',
    description:
      'Elden Ring Maliketh — WebGL2 in-shader 2×2 SSAA 3D model with black-gold pointed wolf ears, gothic visor slit, lush white mane & fluffy tail plume, multi-band arm/leg armor, comic ink outline, and a single chibi Deathroot toy.',
    badge: 'Elden Ring · 3D Rig',
    subText: 'WebGL2 2×2 SSAA · Comic Black Ink · Chibi Deathroot',
  },
  dock: {
    move: { label: 'Move', touchLabel: 'Walk' },
    left: { label: 'Left click', touchLabel: 'Tap' },
    right: { label: 'Right click', touchLabel: 'Long press' },
    both: { label: 'Middle click', touchLabel: 'Three fingers' },
    drag: { label: 'Drag yarn' },
    load: { label: 'Load' },
    scroll: { label: 'Scroll', touchLabel: 'Two fingers' },
    volume: { label: 'Volume' },
    gentle: { label: 'Shake gently' },
    hard: { label: 'Shake hard' },
    rest: { label: 'Rest' },
  },
  play: {
    volumeAria: 'Volume slider',
    desktopItemsAria: 'Simulated desktop items',
    petActionsAria: 'Pet action dock',
  },
  desktopFile: {
    meowContent: `meow
meow meow
meow meow meow

To do
1. Nap
2. Catch the yarn
3. Nap again`,
    open: 'Open',
    openWith: 'Open With',
    moveToTrash: 'Move to Trash',
    getInfo: 'Get Info',
    rename: 'Rename',
    compress: (name) => `Compress "${name}"`,
    duplicate: 'Duplicate',
    makeAlias: 'Make Alias',
    quickLook: 'Quick Look',
    copy: 'Copy',
    copySuffix: ' copy',
    aliasSuffix: ' alias',
    restoreBtn: 'Restore meow.txt',
    closeAria: 'Close window',
    tagAria: (colorName) => `${colorName} tag`,
    tagColors: {
      Red: 'Red',
      Orange: 'Orange',
      Yellow: 'Yellow',
      Green: 'Green',
      Blue: 'Blue',
      Purple: 'Purple',
      Gray: 'Gray',
    },
    infoTitle: (name) => `${name} Info`,
    infoKind: 'Kind',
    infoSize: 'Size',
    infoSizeVal: '74 bytes (4 KB on disk)',
    infoWhere: 'Where',
    infoCreated: 'Created',
    infoTags: 'Tags',
    kindZip: 'ZIP Archive',
    kindAlias: 'Shortcut / Alias',
    kindTxt: 'Plain Text Document',
    tagged: 'Tagged',
    tagNone: 'None',
  },
  clips: {
    idle: 'Idle',
    walk: 'Walk',
    run: 'Run',
    sit: 'Sit',
    loading: 'Loading',
    lieDown: 'Lie down',
    sleep: 'Sleep',
    wake: 'Wake up',
    pawLeft: 'Left paw',
    pawRight: 'Right paw',
    pawBoth: 'Both paws',
    spinFall: 'Spin & fall',
    purr360: 'Purr & turn',
    stretch: 'Stretch',
    meow: 'Meow',
    roll: 'Roll',
  },
  animalClips: {
    dog: { meow: 'Bark', purr360: 'Wag and turn' },
    hamster: { meow: 'Squeak', purr360: 'Wash the face' },
    rabbit: { meow: 'Thump', purr360: 'Jump for joy' },
    spider: { meow: 'Tap', purr360: 'Spin happily' },
    wild: { meow: 'Call', purr360: 'Spin happily' },
  },
  sheet: {
    eyebrow: '3D Skeletal Rig Inspector',
    title: 'Animation Sprite Sheet',
    subtitle:
      'Inspect all 16 procedural 3D skeletal animations frame by frame with 8-way rotation, playback speed controls, and bone overlay.',
    playerAria: 'Interactive 3D animation rig player',
    clipsAria: 'Animation clips',
    prevFrame: 'Previous frame',
    playPause: 'Play or pause',
    nextFrame: 'Next frame',
    frameReadout: (current, total) => `Frame ${current} of ${total}`,
    scrubberAria: 'Timeline scrubber',
    compassAria: '8-way direction compass',
    speedAria: 'Playback speed',
    showBones: 'Show bones',
    hideBones: 'Hide bones',
    rowsAria: 'All animation sprite strips',
    stripMetaFull: (frames, dur) => `${frames} frames · ${dur} s`,
    stripMetaSampled: (shown, total, dur) => `${shown} of ${total} frames · ${dur} s`,
    stripFrameTitle: (clipLabel, frameNum) => `${clipLabel} — Frame ${frameNum}`,
    compass: {
      upLeft: 'Facing up left',
      up: 'Facing up',
      upRight: 'Facing up right',
      left: 'Facing left',
      right: 'Facing right',
      downLeft: 'Facing down left',
      down: 'Facing down',
      downRight: 'Facing down right',
    },
  },
  pets: {
    eyebrow: 'Open 3D Pet Ecosystem · Spec v2',
    title: 'Pet Workshop & Open Ecosystem',
    subtitle:
      'Switch among 25 built-in 3D skeletal pets or build & share your own: paste AI-generated JSON straight into the app, drop .glb / .obj meshes from Blender/Tripo/Meshy, or export .zip packs for the community.',
    ecoPills: [
      'Open Pet Spec v2 Standard',
      '22 3D Bones · 16 Auto Animations',
      'Direct .zip / .json / .glb / .obj Drop',
      'Author Attribution · License · Shareable .zip',
    ],
    importTitle: 'Open Multi-Format Import Studio',
    importSub:
      'Powered by the same <strong>true 3D skeletal engine</strong> as the built-in pets: drop <code>.zip</code> packs, raw <code>manifest.json</code> (<code>rig3d</code> / <code>coat</code>), external <code>.glb</code> or <code>.obj + .mtl</code> meshes directly without zipping — or paste raw AI replies for instant validation & playback.',
    downloadTemplate: 'Download Starter Kit .zip',
    pasteJsonOpen: 'Paste AI JSON',
    pasteJsonClose: 'Hide JSON Paste',
    chooseZip: 'Choose Files',
    dropzoneAria: 'Drag and drop or click to import .zip / .json / .glb / .obj 3D pet files',
    dropzoneStrong: 'Drop .zip, .json, .glb, or .obj (+ .mtl & audio) here, or click to browse',
    dropzoneSpan: 'Auto-repairs common bone/material aliases and packs cleanly into a shareable <code>.zip</code>',
    pasteJsonTitle: 'Paste a full AI reply or manifest.json directly',
    pasteJsonHint: 'No need to strip prose, remove ```json fences, or create a zip manually — click Import to validate & activate immediately.',
    pasteJsonPlaceholder: 'Paste raw AI output or { "format": "cursor-xii-animal", ... } here...',
    pasteJsonSubmit: 'Validate & Import',
    pasteJsonClear: 'Clear',
    emptyImported:
      'No custom pets imported yet. Click "Paste AI JSON" above, drop any <code>.zip / .json / .glb / .obj</code> file here, or download the Starter Kit .zip (includes <code>.obj</code> demo, Blender export script, and 3 AI prompt modes).',
    apiHintLabel: 'Open SDK:',
    copySchemaBtn: 'Copy Open Spec JSON',
    copiedSchemaBtn: 'Spec Copied ✓',
    aiTitle: 'AI Pet Creator Prompt Studio (3 Paths)',
    aiSub:
      'Choose a creation path and paste the prompt into any AI assistant (ChatGPT, Claude, Gemini, DeepSeek, etc.) with your pet concept at the end to generate an <code>Open Pet Spec v2</code> companion.',
    aiModeRig3d: '⚡ Zero-Tool 3D JSON (Recommended)',
    aiModeBlender: '🧊 Blender · GLB Script',
    aiModeCoat: '🎨 Quick Breed Coat',
    expandPrompt: 'Preview prompt',
    collapsePrompt: 'Hide prompt',
    copyPrompt: 'Copy Active Prompt',
    copiedPrompt: 'Prompt Copied ✓',
    aiStep1: 'Click "Copy Active Prompt" and paste into any AI assistant',
    aiStep2: 'Replace the bracketed idea at the end with your dream 3D pet',
    aiStep3: 'Paste the AI reply straight into "Paste AI JSON" above — no zipping needed',
    aiModeSteps: {
      'rig3d-json': [
        'Click "Copy Active Prompt" and send it to any AI assistant',
        'Replace the bracketed concept at the end with your 3D pet & gear',
        'Paste the raw AI reply into "Paste AI JSON" above to play instantly (no zip required)',
      ],
      'blender-mesh': [
        'Copy the Blender prompt to generate a runnable Blender <code>.py</code> modeling script',
        'Run it in Blender to export a bone-named <code>.glb</code> or shareable <code>.zip</code>',
        'Drop the exported <code>.glb</code> (or <code>.obj + .mtl</code> / <code>.zip</code>) above for auto-rigging',
      ],
      'coat-quick': [
        'Copy the Quick Coat prompt — just 25 lines of JSON define a brand-new breed',
        'Customize fur, stripes, belly, eyes, ears, and pick from 12 built-in voice banks',
        'Paste the JSON into "Paste AI JSON" above to activate and export for sharing',
      ],
    },
    builtinTitle: (importedCount) =>
      `25 Built-in 3D Pets${importedCount > 0 ? ` · ${importedCount} Custom Imported` : ''}`,
    builtinSub:
      'Includes 11 classic & breed cats (Calico, Golden Shaded, Maine Coon, Siamese), 4 dogs, 3 arachnids (Jumping Spider, Tarantula, Black Widow), Hamster, Mouse, Grey Rabbit, Fox, Red Panda, Crab, plus exportable Maliketh, the Black Blade.',
    categoryAll: 'All',
    backToPlay: 'Go to Playground',
    builtinBadge: '3D Rig',
    builtinSubText: (index) => `Built-in #${index + 1} · 3D projected skeletal rig`,
    activeGoPlay: 'Active · Play',
    switchPet: 'Switch Pet',
    switchShort: 'Use',
    export3dZip: 'Export Ref .zip',
    exportZip: 'Export Share .zip',
    deleteBtn: 'Delete',
    badgeRigZip: '3D Rig Pack',
    badgeCoatZip: '3D Coat Pack',
    badgeAutoMesh: 'Auto-rigged 3D Mesh',
    badgeBundled: 'Bundled 3D Rig',
    warningsBadge: (n) => `${n} auto-fixed`,
    statParts: (n) => `${n} 3D parts`,
    statCoat: '3D coat',
    statTriangles: (n) => `${n} triangles`,
    statMeshes: (n) => `${n} mesh files`,
    statSounds: (n) => `${n} sounds`,
  },
  desktop: {
    eyebrow: 'Windows 11 Desktop Hub',
    title: 'Desktop Pet Preferences',
    subtitle:
      'Configure the transparent multi-monitor overlay, black-dot or glowing laser pointer, idle grooming & speechless reactions, eco mode, and custom coat colors.',
    cardTitle: 'Windows 11 Desktop Pet',
    cardSub:
      'Click-through multi-monitor overlay with Black Dot and Red Laser pointer (turns into a tiny glowing mouse over links), 70% translucent drag yarn, Precision Touchpad scrolling, titlebar & taskbar clearance, and crash-safe Win32 cursor guards.',
    envNative: 'Win11 Native',
    envWeb: 'Web Preview',
    overlayTitle: 'Desktop pet overlay',
    overlayDesc: 'Show your 3D pet roaming freely across all Windows 11 monitors',
    pauseTitle: 'Pause pet (Ctrl + Alt + P)',
    pauseDesc: 'Freeze the overlay, halt rendering, and immediately restore the native system cursor',
    pointerStyleTitle: 'Pointer style',
    pointerStyleDesc: 'Keep the system arrow, use a precision black dot, or project a glowing red laser dot (tiny mouse over links)',
    pointerStyleAria: 'Pointer style',
    pointerSystem: 'System cursor',
    pointerDot: 'Black dot',
    pointerLaser: 'Red laser',
    pointerPaw: 'Paw print',
    pointerFish: 'Dried fish',
    pointerScaleTitle: 'Paw / fish pointer scale',
    pointerColorTitle: 'Custom pointer ink',
    pointerColorAuto: 'Auto match fur',
    dotSizeTitle: 'Pointer size',
    dotSizeDesc: 'Applies in Black dot and Red laser modes (4px / 6px / 8px)',
    dotSizeAria: 'Pointer size',
    sizeSmall: 'Small',
    sizeMedium: 'Medium',
    sizeLarge: 'Large',
    feedbackTitle: 'Pointer feedback',
    feedbackDesc: 'Bounce on click, morph over links (glowing laser mouse in laser mode), text I-beam, zoom, resize, move, crosshair, and forbidden cues',
    idleHideTitle: 'Hide pointer after 1s idle',
    idleHideDesc: 'After 1 second still, your pet pins and scoops the dot to nap; nudge gently to peek or move fast to chase',
    keepClearTitle: 'Keep controls & titlebars clear',
    keepClearDesc: 'Steer clear of the pointer hotspot, top 44px window titlebars, taskbar icons, and text selection',
    keepOnTextTitle: 'Smart offset on text cursor (I-beam)',
    keepOnTextDesc: 'Keep your pet visible above text lines (flipping below near screen top) without covering what you type',
    pounceCatchupTitle: 'Fast-mouse forward pounce catch-up',
    pounceCatchupDesc: 'Track the real Windows system cursor and perform an agile pounce leap to catch up instantly on rapid flicks',
    panelCompositeTitle: 'Show over Start Menu & Taskbar (no UAC)',
    panelCompositeDesc: 'Composite your pet beside the real Windows arrow over system shell panels without requiring admin privileges',
    hideOnScreenshotTitle: 'Hide in screenshots & screen recordings',
    hideOnScreenshotDesc: 'Applies Windows capture exclusion (Win10 2004+ / Win11) so OBS, Snipping Tool, and screen shares hide the pet',
    middleMenuTitle: 'Middle-button 1s hold quick menu',
    middleMenuDesc: 'Hold middle mouse button still for 1 second anywhere on desktop to show native hide/switch/mute-action menu',
    lowPowerTitle: 'Low-power mode (30 FPS + deep sleep)',
    lowPowerDesc: 'Off unlocks full native display refresh rate; On caps overlay to 30 FPS and suspends loop after 8s deep sleep',
    dragYarnTitle: 'Translucent drag yarn',
    dragYarnDesc: 'Roll a 70% translucent yarn ball during desktop drag gestures so selected text and icons stay readable',
    idleGroomingTitle: 'Idle grooming (lick paw & ear scratch)',
    idleGroomingDesc: 'While sitting before nap (sleep delay >= 5s), randomly mix in paw-licking and winking ear-scratch animations',
    speechlessTitle: 'Speechless reaction (...)',
    speechlessDesc: 'If rapid cursor sweeps outrun your pet for 2 seconds, it sits down deadpan with pulsing ellipsis dots',
    startupTitle: 'Silent launch on Windows startup',
    startupDesc: 'Start minimized in the Windows 11 system tray on sign-in',
    renderLookTitle: 'Shading style (Soft 3D Lit / Classic Flat)',
    renderLookDesc: 'Switch built-in 2.5D pets between soft directional lighting and classic flat comic shading',
    lookLit: 'Soft Lit',
    lookFlat: 'Classic Flat',
    outlineWidthTitle: 'Sticker outline thickness',
    stripesTitle: 'Override cat tabby stripes',
    stripesDesc: 'Toggle tabby stripes on shorthair cats (uses the stripe color swatch below)',
    hotkeysCardTitle: 'Global Hotkeys, Per-Action Reactions & Profile Backup',
    hotkeysCardSub: 'Customize toggle & 9 action shortcuts, mute individual automatic reactions, or export/import JSON profiles.',
    toggleHotkeyTitle: 'Global Show / Pause shortcut',
    toggleHotkeyDesc: 'Click Record and press your shortcut (2 modifiers recommended, default Ctrl+Alt+P)',
    globalShortcutsTitle: 'Enable global action shortcuts',
    globalShortcutsDesc: 'Trigger any pet animation from any app (blocks reserved combos like Ctrl+C/V/X/Z and Alt+F4)',
    recordKeyBtn: 'Record',
    recordingKeyPrompt: 'Press keys (Esc cancels)…',
    clearKeyBtn: 'Clear',
    conflictBadge: 'Conflict',
    reactionEnabledCol: 'Auto react',
    actionNames: {
      move: 'Move / walk',
      click: 'Click swat',
      drag: 'Drag stretch',
      scroll: 'Scroll roll',
      shake: 'Hard shake',
      purr: 'Gentle purr',
      rest: 'Rest & sleep',
      meow: 'Volume call',
      busy: 'Busy spinner',
    },
    exportProfileBtn: 'Export JSON Profile',
    importProfileBtn: 'Import JSON Profile',
    profileExported: 'Exported settings profile (.json)',
    profileImported: 'Settings profile imported ✓',
    profileImportFailed: 'Invalid profile JSON file',
    pointerSummaryPaw: 'Species paw print',
    pointerSummaryFish: 'Dried fish pointer',
    playVoice: 'Play Voice',
    sayMeow: 'Say Hi!',
    resumePet: 'Resume Pet',
    pausePet: 'Pause Pet',
    downloadWin11: 'Download for Windows 11',
    adminTitle: 'Elevated Window Compatibility (UIPI)',
    adminDesc: 'Restart as Administrator so scroll, clicks, and dragging also respond over Task Manager and elevated terminals.',
    adminElevatedHint: 'Elevated foreground window detected: Windows UIPI is blocking input for standard processes. Restart as Administrator to restore full input.',
    adminBtn: 'Restart as Administrator',
    adminBadge: 'Admin',
    remoteBadge: 'Remote Safe Mode',
    previewCanvasTitle: 'Click to test pointer press rebound',
    customCoatName: 'Custom Coat',
    speedInstant: 'Instant',
    pointerSummaryDot: (px) => `Black dot ${px}px`,
    pointerSummaryLaser: (px) => `Red laser ${px}px`,
    pointerSummarySystem: 'System cursor',
    previewMeta: (pointer, scale, speed, gap) =>
      `${pointer} · Scale ${scale} · Speed ${speed} · Gap ${gap} px`,
    previewCuesAria: 'Pointer preview cues',
    demoStatic: 'Normal',
    demoLink: 'Link',
    demoText: 'Text',
    demoZoom: 'Zoom',
    demoResize: 'Resize',
    demoExtras: 'Move/No',
    demoCatch: 'Catch demo',
    packsTitle: 'Built-in 3D Pets & Custom Packs (.zip)',
    packsSub:
      'Comes with 25 built-in 3D skeletal pets (11 cats, 4 dogs, 3 arachnids, Hamster, Mouse, Grey Rabbit, Fox, Red Panda, Crab, plus Maliketh, the Black Blade) and supports importing any <code>.zip</code> 3D pet pack (<code>rig3d</code> JSON rigs or external <code>.obj</code> / <code>.glb</code> meshes).',
    packsEmpty: 'No custom pet packs imported yet. Drop any <code>.zip</code> pet archive to parse automatically.',
    importZipBtn: 'Import 3D .zip Pet',
    dropzoneStrong: 'Drop a 3D pet .zip archive here, or click to browse',
    dropzoneSpan: 'Auto-parses <code>manifest.json (kind: "rig3d")</code>, external <code>.obj/.mtl</code> / <code>.glb</code> meshes, and <code>sounds/*</code> audio',
    inUse: 'Active',
    exportZipTitle: 'Export 3D .zip archive',
    deletePetTitle: 'Remove this pet',
    physicsTitle: 'Size, Opacity, Physics & Global Triggers',
    petSize: 'Pet scale',
    petOpacity: 'Pet opacity',
    followSpeed: 'Follow speed',
    pointerGap: 'Pointer clearance',
    idleSleepSec: 'Sleep delay',
    soundVolume: 'Sound volume',
    reactClicksTitle: 'React to global clicks',
    reactClicksDesc: 'Left, right, and middle clicks swat paws anywhere in Windows',
    reactScrollTitle: 'React to wheel & touchpad scroll',
    reactScrollDesc: 'Curl into a rolling ball on mouse wheel and Windows Precision Touchpad two-finger swipes (including Chrome & Electron)',
    reactBusyTitle: 'Detect Windows loading cursor',
    reactBusyDesc: 'Sit with spinning forehead dots whenever Windows shows a busy ring',
    reactVolumeTitle: 'React to system volume keys',
    reactVolumeDesc: 'Speak whenever the Windows master audio volume changes',
    paletteTitle: 'Custom Coat Palette',
    paletteSub: 'Paint the built-in 3D pet rig with your own fur, markings, eyes, and mouth accents.',
    resetBtn: 'Reset',
    enableCustomTitle: 'Enable custom colors',
    enableCustomDesc: 'Apply your palette across Play, Sprite Sheet, and the Windows 11 overlay',
    furColor: 'Fur color',
    tabbyStripes: 'Tabby stripes',
    eyeColor: 'Eye color',
    mouthAccent: 'Mouth accent',
    safetyTitle: 'Windows 11 Cursor & Remote Desktop Safety:',
    safetyBody:
      'Backed by a lightweight crash-recovery guard process (plus <code>--restore</code>): quitting, pausing (<code>Ctrl+Alt+P</code>), unexpected termination, or active RDP / Sunlogin / ToDesk / RustDesk / TeamViewer sessions automatically restore and yield the native Windows cursor via <code>SPI_SETCURSORS</code>.',
  },
  square: {
    tabPlay: 'Playground',
    tabSheet: 'Sprite Sheet',
    tabMechanism: 'Mechanism',
    nextPet: 'Next Pet',
    showBones: 'Show bones',
    hideBones: 'Hide bones',
    rotate45: 'Rotate 45°',
    clipMeta: (frames, duration) => `${frames}f · ${duration}s`,
  },
  toast: {
    imported: (name, modeLabel, detail) => `Imported 3D pet "${name}" (${modeLabel}: ${detail})`,
    modeManifest: '3D Rig Manifest',
    modeAutoMesh: 'Auto-rigged 3D Mesh',
    detailRig: (parts, tris, meshes) =>
      `${parts} parts / ${tris} triangles${meshes > 0 ? ` / ${meshes} meshes` : ''}`,
    detailCoat: '3D coat',
    importFailed: 'Failed to import custom pet pack',
    removedCustom: 'Removed custom pet pack',
  },
  globalDrop: {
    title: 'Release to import 3D pet (.zip / .json / .glb / .obj)',
    subtitle: 'Auto-parses rig3d / coat manifests, .glb / .obj + .mtl meshes, and custom sounds',
  },
};

const DICTIONARIES: Record<Locale, LocaleStrings> = { zh: ZH, en: EN };

export function t(locale: Locale = currentLocale): LocaleStrings {
  return DICTIONARIES[locale];
}

export function getLocalizedSpeciesLabel(
  id: string,
  fallbackLabel: string,
  locale: Locale = currentLocale
): string {
  const dict = DICTIONARIES[locale];
  if (id === 'maliketh-black-blade') return dict.maliketh.label;
  if (id in dict.species) return dict.species[id as BuiltInSpeciesId].label;
  return fallbackLabel;
}

export function getLocalizedSpeciesShortName(
  id: string,
  fallbackShort: string,
  locale: Locale = currentLocale
): string {
  const dict = DICTIONARIES[locale];
  if (id === 'maliketh-black-blade') return dict.maliketh.shortName;
  if (id in dict.species) return dict.species[id as BuiltInSpeciesId].shortName;
  return fallbackShort;
}

export function getLocalizedSpeciesDescription(
  id: string,
  fallbackDesc: string | undefined,
  locale: Locale = currentLocale
): string | undefined {
  if (id === 'maliketh-black-blade') return DICTIONARIES[locale].maliketh.description;
  return fallbackDesc;
}

export function getLocalizedClipLabel(
  clip: CatClipName,
  family: BuiltInAnimalFamily = 'cat',
  locale: Locale = currentLocale
): string {
  const dict = DICTIONARIES[locale];
  if (family !== 'cat') {
    const override = dict.animalClips[family]?.[clip];
    if (override) return override;
  }
  return dict.clips[clip];
}

export function applyDocumentMeta(locale: Locale = currentLocale): void {
  if (typeof document === 'undefined') return;
  const dict = DICTIONARIES[locale];
  document.documentElement.lang = dict.htmlLang;
  document.title = dict.pageTitle;
  const metaDesc = document.querySelector<HTMLMetaElement>('meta[name="description"]');
  if (metaDesc) metaDesc.content = dict.metaDescription;
  const ogTitle = document.querySelector<HTMLMetaElement>('meta[property="og:title"]');
  if (ogTitle) ogTitle.content = dict.pageTitle;
  const ogDesc = document.querySelector<HTMLMetaElement>('meta[property="og:description"]');
  if (ogDesc) ogDesc.content = dict.metaDescription;
}
