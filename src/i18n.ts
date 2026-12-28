import type { ActionId, BuiltInSpeciesId } from './engine/types';
import type { CatClipName } from './engine/catcursor/catcursor.d.ts';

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
    catsGroupAria: string;
    importZipTitle: string;
    importZipAria: string;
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
  animalClips: Record<'dog' | 'hamster' | 'rabbit', Partial<Record<CatClipName, string>>>;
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
    importTitle: string;
    importSub: string;
    downloadTemplate: string;
    chooseZip: string;
    dropzoneAria: string;
    dropzoneStrong: string;
    dropzoneSpan: string;
    emptyImported: string;
    apiHintLabel: string;
    aiTitle: string;
    aiSub: string;
    expandPrompt: string;
    collapsePrompt: string;
    copyPrompt: string;
    copiedPrompt: string;
    aiStep1: string;
    aiStep2: string;
    aiStep3: string;
    builtinTitle: (importedCount: number) => string;
    builtinSub: string;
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
    badgeAutoMesh: string;
    badgeBundled: string;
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
    '猫咪光标（Cursor XII）— 内置 16 只 3D 骨骼宠物（含 9 只猫咪、棕毛小狗、巴哥犬、腊肠犬、金毛、黄金仓鼠、灰毛兔与黑剑大狗狗玛利喀斯），配备 65 条真实宠物音效、.zip 自定义 3D 模型导入与 Windows 11 桌面宠物。',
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
    catsTriggerAria: '选择内置 16 只宠物或导入自定义宠物',
    catsTriggerTitle: '内置 16 只宠物 / 导入自定义宠物',
    catsGroupAria: '选择内置 16 只宠物或自定义宠物',
    importZipTitle: '导入自定义 3D 宠物 (.zip)',
    importZipAria: '导入自定义 3D 宠物压缩包 (.zip)',
  },
  species: {
    'black-cat': { label: '黑猫', shortName: '黑猫' },
    'orange-cat': { label: '橘猫', shortName: '橘猫' },
    'calico-cat': { label: '三花猫', shortName: '三花猫' },
    'golden-shaded-cat': { label: '金渐层', shortName: '金渐层' },
    'brown-dog': { label: '棕毛小狗', shortName: '小狗' },
    pug: { label: '巴哥犬', shortName: '巴哥犬' },
    dachshund: { label: '腊肠犬', shortName: '腊肠犬' },
    'golden-retriever': { label: '金毛寻回犬', shortName: '金毛' },
    hamster: { label: '黄金仓鼠', shortName: '仓鼠' },
    rabbit: { label: '灰毛兔', shortName: '灰兔' },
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
      '艾尔登法环玛利喀斯 — 沿用本机经典狼犬造型，转换至 WebGL2 双通道 MRT + 2x-SSAA 贴肤甲冑渲染，保留 V 形战盔与护颊、10 簇白鬃、露肚皮胸甲与金环白尾，融合犬科步态与 6 层呼吸/惯性次级动态。',
    badge: '艾尔登法环 · WebGL2 3D',
    subText: '经典造型 · WebGL2 2x-SSAA 贴肤甲冑 · 增强动态',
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
    eyebrow: '宠物工坊与自定义模型',
    title: '内置宠物与 3D 模型导入',
    subtitle: '自由切换内置 16 只 3D 骨骼宠物（含三花猫、金渐层等完整专属动画与真实音效），或通过开放的 .zip 接口与 AI 提示词打造专属 3D 桌面伙伴。',
    importTitle: '导入自定义 3D 宠物（.zip 压缩包）',
    importSub:
      '与内置 3D 宠物同源的<strong>真 3D 骨骼建模</strong>导入接口：支持程序化 3D 骨骼模型（<code>manifest.json</code> <code>kind: "rig3d"</code>）与外部 3D 网格（<code>.obj + .mtl</code> / <code>.glb</code> 自动绑骨），导入后自动支持 360° 实时旋转与全部 16 组骨骼动画。',
    downloadTemplate: '下载 3D 模板 .zip',
    chooseZip: '选择 .zip 导入 3D 宠物',
    dropzoneAria: '拖拽或点击导入 .zip 自定义 3D 宠物压缩包',
    dropzoneStrong: '拖拽 3D 宠物 .zip 压缩包到此处，或点击选择文件',
    dropzoneSpan: '自动解析 <code>manifest.json (rig3d)</code> / 外部 <code>.obj + .mtl</code> 与 <code>.glb</code> 3D 网格 / <code>sounds/*</code> 音效',
    emptyImported:
      '尚未导入自定义 3D 宠物。可拖入任意 <code>rig3d</code> JSON 3D 骨骼模型包或 <code>.obj / .glb</code> 3D 网格压缩包，也可点击「下载 3D 模板 .zip」立刻试玩，或使用下方 AI 提示词让 AI 帮你生成。',
    apiHintLabel: '开放接口：',
    aiTitle: 'AI 生成自建 3D 宠物提示词',
    aiSub:
      '一键复制下方提示词发给任意 AI 助手，在末尾写下你想要的宠物描述，即可生成可直接打包为 <code>.zip</code> 导入的 <code>rig3d</code> 3D 骨骼模型或 Blender <code>.obj / .glb</code> 导出脚本。',
    expandPrompt: '展开查看提示词',
    collapsePrompt: '收起提示词',
    copyPrompt: '一键复制 AI 提示词',
    copiedPrompt: '已复制提示词 ✓',
    aiStep1: '点击「一键复制 AI 提示词」',
    aiStep2: '粘贴给 AI 并把末尾【】改成你想做的 3D 宠物',
    aiStep3: '将 AI 输出的 <code>manifest.json</code>（或 <code>.obj/.glb</code>）压缩成 <code>.zip</code> 拖入上方即可互动',
    builtinTitle: (importedCount) =>
      `内置 16 只宠物${importedCount > 0 ? ` · 已额外导入 ${importedCount} 只` : ''}`,
    builtinSub:
      '包含 9 只经典猫咪（含 3D 斑块三花猫与软毛金渐层）、棕毛小狗、巴哥犬、腊肠犬、金毛寻回犬、黄金仓鼠、灰毛兔（全套独立 3D 骨骼与真实音效）以及艾尔登法环「玛利喀斯 · 黑剑大狗狗」。',
    backToPlay: '前往游乐场互动',
    builtinBadge: '3D 骨骼',
    builtinSubText: (index) => `内置 #${index + 1} · 3D 投影骨骼模型`,
    activeGoPlay: '使用中 · 去互动',
    switchPet: '切换宠物',
    switchShort: '切换',
    export3dZip: '导出 3D .zip',
    exportZip: '导出 .zip',
    deleteBtn: '删除',
    badgeRigZip: '3D 骨骼包',
    badgeAutoMesh: '自动绑骨 3D 网格',
    badgeBundled: '内置 3D 建模',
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
    lowPowerTitle: '低功耗模式（30 帧 + 深睡休眠）',
    lowPowerDesc: '覆盖层上限限制在 30 FPS，深睡 8 秒后完全停止动画循环以大幅降低 CPU/GPU 占用',
    dragYarnTitle: '拖拽半透明毛线球',
    dragYarnDesc: '桌面左键拖动时呈现 70% 半透明滚动毛线球，保持文字选区清晰可见',
    idleGroomingTitle: '坐姿待机舔爪与挠耳',
    idleGroomingDesc: '入睡延迟 ≥ 5 秒时，坐姿等待期间随机穿插舔爪或单眼微眯挠耳朵动画',
    speechlessTitle: '追不上无语反应（···）',
    speechlessDesc: '持续 2 秒高速甩动鼠标追不上时，宠物会无奈坐下眯眼并冒出「···」',
    startupTitle: '开机静默自启',
    startupDesc: '登录当前 Windows 账户时自动最小化运行于系统托盘',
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
      '已内置 16 只 3D 骨骼宠物（9 只猫咪含三花猫与金渐层、4 只狗狗、黄金仓鼠、灰毛兔与黑剑大狗狗玛利喀斯），并支持导入任意 <code>.zip</code> 3D 宠物包（<code>rig3d</code> 骨骼建模或外部 <code>.obj</code> / <code>.glb</code> 自动绑骨）。',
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
    importFailed: '导入 3D .zip 宠物包失败',
    removedCustom: '已移除自定义宠物包',
  },
  globalDrop: {
    title: '松开即可导入自定义 3D 宠物 .zip 压缩包',
    subtitle: '自动解析 rig3d 3D 骨骼模型、.obj / .glb 3D 网格与自定义音效',
  },
};

const EN: LocaleStrings = {
  htmlLang: 'en',
  pageTitle: 'Cat Cursor — 3D Skeletal Desktop Pet & Playground',
  metaDescription:
    'Cat Cursor (Cursor XII) — 16 built-in 3D skeletal pets (9 cats including Calico & Golden Shaded, Brown dog, Pug, Dachshund, Golden retriever, Golden hamster, Grey rabbit, and Maliketh), 65 real pet audio samples, custom .zip 3D importer, and Windows 11 desktop pet.',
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
    catsTriggerAria: 'Choose from 16 built-in pets or import a custom pet',
    catsTriggerTitle: '16 built-in pets / Import custom pet',
    catsGroupAria: 'Choose a built-in or custom 3D pet',
    importZipTitle: 'Import custom 3D pet (.zip)',
    importZipAria: 'Import custom 3D pet archive (.zip)',
  },
  species: {
    'black-cat': { label: 'Black Cat', shortName: 'Black Cat' },
    'orange-cat': { label: 'Orange Tabby', shortName: 'Orange' },
    'calico-cat': { label: 'Calico Cat', shortName: 'Calico' },
    'golden-shaded-cat': { label: 'Golden Shaded Cat', shortName: 'Golden Cat' },
    'brown-dog': { label: 'Brown Dog', shortName: 'Brown Dog' },
    pug: { label: 'Pug', shortName: 'Pug' },
    dachshund: { label: 'Dachshund', shortName: 'Dachshund' },
    'golden-retriever': { label: 'Golden Retriever', shortName: 'Golden' },
    hamster: { label: 'Golden Hamster', shortName: 'Hamster' },
    rabbit: { label: 'Grey Rabbit', shortName: 'Rabbit' },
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
      'Elden Ring Maliketh — classic local wolf-hound proportions converted to WebGL2 2-pass MRT 2x-SSAA flush skin-textured armor, V-hood war helm, 10-plume white mane, gilded tied-plume tail, and 6-layer living canine motion.',
    badge: 'Elden Ring · WebGL2 3D',
    subText: 'Classic model · WebGL2 2x-SSAA flush armor · Living motion',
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
    eyebrow: 'Pet Workshop & Custom Models',
    title: 'Built-in Pets & 3D Model Import',
    subtitle:
      'Switch between 16 built-in 3D skeletal pets (including Calico & Golden Shaded cats) with authentic animations and real sounds, or build your own companion using the open .zip format and AI creator prompt.',
    importTitle: 'Import Custom 3D Pet (.zip Archive)',
    importSub:
      'True <strong>3D skeletal rigging</strong> powered by the same engine as the built-in pets: supports procedural 3D rigs (<code>manifest.json</code> <code>kind: "rig3d"</code>) and external 3D meshes (<code>.obj + .mtl</code> / <code>.glb</code> auto-rigging) with full 360° rotation and all 16 animation clips.',
    downloadTemplate: 'Download 3D Template .zip',
    chooseZip: 'Choose .zip to Import',
    dropzoneAria: 'Drag and drop or click to import a custom 3D pet .zip archive',
    dropzoneStrong: 'Drop a 3D pet .zip archive here, or click to browse',
    dropzoneSpan: 'Auto-parses <code>manifest.json (rig3d)</code>, external <code>.obj + .mtl</code> / <code>.glb</code> meshes, and <code>sounds/*</code> audio',
    emptyImported:
      'No custom 3D pets imported yet. Drop any <code>rig3d</code> JSON skeletal pack or <code>.obj / .glb</code> mesh archive here, click "Download 3D Template .zip" to try one immediately, or generate a new pet with the AI prompt below.',
    apiHintLabel: 'Open JS / Tauri API:',
    aiTitle: 'AI Prompt for Custom 3D Pets',
    aiSub:
      'Copy the prompt below into any AI assistant, fill in your pet idea at the end, and receive a ready-to-zip <code>rig3d</code> 3D skeletal model or a Blender <code>.obj / .glb</code> export script.',
    expandPrompt: 'Expand prompt',
    collapsePrompt: 'Hide prompt',
    copyPrompt: 'Copy AI Prompt',
    copiedPrompt: 'Prompt Copied ✓',
    aiStep1: 'Click "Copy AI Prompt"',
    aiStep2: 'Paste into your AI assistant and replace the bracketed idea at the end',
    aiStep3: 'Zip the generated <code>manifest.json</code> (or <code>.obj/.glb</code>) and drop it above to play',
    builtinTitle: (importedCount) =>
      `16 Built-in 3D Pets${importedCount > 0 ? ` · ${importedCount} Custom Imported` : ''}`,
    builtinSub:
      'Includes 9 classic cats (with depth-mapped Calico & Golden Shaded rigs), Brown Dog, Pug, Dachshund, Golden Retriever, Golden Hamster, Grey Rabbit (each with dedicated 3D rigs & real sounds), plus Maliketh, the Black Blade.',
    backToPlay: 'Go to Playground',
    builtinBadge: '3D Rig',
    builtinSubText: (index) => `Built-in #${index + 1} · 3D projected skeletal rig`,
    activeGoPlay: 'Active · Play',
    switchPet: 'Switch Pet',
    switchShort: 'Use',
    export3dZip: 'Export 3D .zip',
    exportZip: 'Export .zip',
    deleteBtn: 'Delete',
    badgeRigZip: '3D Rig ZIP',
    badgeAutoMesh: 'Auto-rigged 3D Mesh',
    badgeBundled: 'Bundled 3D Rig',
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
    lowPowerTitle: 'Low-power mode (30 FPS + deep sleep)',
    lowPowerDesc: 'Cap overlay rendering to 30 FPS and suspend the animation loop after 8s of deep sleep to save battery & CPU',
    dragYarnTitle: 'Translucent drag yarn',
    dragYarnDesc: 'Roll a 70% translucent yarn ball during desktop drag gestures so selected text and icons stay readable',
    idleGroomingTitle: 'Idle grooming (lick paw & ear scratch)',
    idleGroomingDesc: 'While sitting before nap (sleep delay >= 5s), randomly mix in paw-licking and winking ear-scratch animations',
    speechlessTitle: 'Speechless reaction (...)',
    speechlessDesc: 'If rapid cursor sweeps outrun your pet for 2 seconds, it sits down deadpan with pulsing ellipsis dots',
    startupTitle: 'Silent launch on Windows startup',
    startupDesc: 'Start minimized in the Windows 11 system tray on sign-in',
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
      'Comes with 16 built-in 3D skeletal pets (9 cats including Calico & Golden Shaded, 4 dogs, Golden Hamster, Grey Rabbit, plus Maliketh, the Black Blade) and supports importing any <code>.zip</code> 3D pet pack (<code>rig3d</code> JSON rigs or external <code>.obj</code> / <code>.glb</code> meshes).',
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
    importFailed: 'Failed to import 3D .zip pet pack',
    removedCustom: 'Removed custom pet pack',
  },
  globalDrop: {
    title: 'Release to import custom 3D pet .zip archive',
    subtitle: 'Auto-parses rig3d 3D skeletal models, .obj / .glb meshes, and custom sounds',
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
  family: 'cat' | 'dog' | 'hamster' | 'rabbit' = 'cat',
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
