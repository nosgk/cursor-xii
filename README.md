# Cursor XII — Cat Cursor for Windows 11

一个面向 **Windows 11** 平台、基于 **Tauri v2（Rust Win32 原生引擎 + TypeScript 3D 投影骨骼 Canvas 渲染引擎）** 净室 1:1 复刻的桌面鼠标宠物与骨骼精灵表应用。

- **在线试玩（GitHub Pages）**：https://nosgk.github.io/cursor-xii/
- **Windows 11 客户端下载（Releases）**：https://github.com/nosgk/cursor-xii/releases

---

## 核心特性

### 1. Windows 11 原生全局桌面宠物覆盖层
- **透明穿透多屏覆盖层**：原生 Win32 `WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE`，跨多显示器虚拟桌面渲染，不抢焦点、不拦截点击。
- **全局低级鼠标钩子（`WH_MOUSE_LL`）**：全桌面实时响应移动追随（慢走 `Walk` / 快跑 `Run`）、左键拍左爪、右键拍右爪、中键双爪起跳、按住拖拽伸展、滚轮团球翻滚、轻摇鼠标呼噜撒娇、猛摇鼠标眩晕仰摔、静置自动打盹 `Zzz`。
- **Windows 系统加载态联动（`GetCursorInfo`）**：检测到系统光标变为 `IDC_WAIT` / `IDC_APPSTARTING`（转圈忙碌）时，小猫自动端坐并在额头显示旋转加载圆点。
- **Windows Core Audio 音量联动**：监听系统主音量与静音变化（`IAudioEndpointVolume`），调节音量时宠物即时张嘴发声并弹出漫画气泡。
- **可配置小黑点与交互光标反馈（合并 `0xlau/CatCursor#1`）**：支持在「系统光标」与「小黑点（小 4px / 中 6px / 大 8px）」之间切换；开启交互提示后，点击回弹、悬停链接放大，并可根据 Windows 系统光标自动变形为文本 `I-Beam`、缩放放大镜（`+/-`）与四向调窗箭头。
- **转弯小步、急停滑行与静止 1 秒按球入睡**：小猫在急弯中采用对角小步、高速急停后短暂滑行回望、拖拽时双前爪钉住抓点且后腿交替迈步；开启「静止 1 秒后隐藏光标」后，小猫用前爪按住小黑点、拨到身下并直接趴下入睡（含 3 种睡前小动作与睡梦耳尾微动），轻挪鼠标低头找球轻拍，快移立刻起身追赶。
- **避让操作区与系统弹窗退让**：自动避开光标、窗口控制按钮、Windows 任务栏与文本选区行；检测到系统弹窗、开始菜单、搜索或任务视图时即时退让并恢复系统光标，返回时先亮起小黑点再由侧边跑入；并在暂停、退出或异常崩溃时自动通过 `SystemParametersInfoW(SPI_SETCURSORS)` 恢复原版 Windows 光标。
- **系统托盘 & 全局快捷键**：Windows 11 托盘右键菜单一键切换角色 / 小黑点 / 静止隐藏光标 / 避让操作区 / 开关覆盖层 / 暂停 / 退出，支持全局 `Ctrl + Alt + P` 随时暂停与恢复，以及 `HKCU\...\Run` 开机自启。

### 2. 1:1 Play 游乐场 & Sprite Sheet 3D 骨骼检视器
- **内置 14 只 3D 骨骼宠物（65 条真实宠物音效）+ 自定义 3D `.zip` 宠物导入系统**：
  - **6 只全新多物种 3D 骨骼宠物**（棕毛小狗 `Brown dog` / 巴哥犬 `Pug` / 腊肠犬 `Dachshund` / 金毛寻回犬 `Golden retriever` / 黄金仓鼠 `Golden hamster` / 灰毛兔 `Grey rabbit`），完整配备专属 3D 骨架与动画（摇尾、吐舌、搓脸洗脸、兔子蹦跳与跺脚等）、漫画气泡文字与真实采样音效（含 `fox` / `redpanda` / `crab` 预置音库，共 65 条 MP3、13 组无缝循环与 10 套语音表）。
  - **7 只经典 3D 骨骼猫咪**（黑猫 / 橘猫 / 银渐层 / 俄蓝猫 / 奶油猫 / 摩卡猫 / 雪猫，支持自定义毛色工坊）。
  - **内置 3D 骨骼模型「玛利喀斯 · 黑剑大狗狗」（`public/animals/maliketh-black-blade.zip`）**：完全基于项目实时 3D 骨骼系统建模（非 2D 贴图），保留厚实卡通粗描边 + 暖灰粉手绘影质感，包含多层蓬松 3D 白鬃、黑金 V 形战盔与装甲狼耳、波浪金边胸甲与露出的白毛小肚子、飘逸黑金腰摆、菱形护膝腿甲、金环白毛大尾、粉肉垫，以及**默认背在背上的 3D 黑剑**（拍爪攻击时抽出挥斩并释放命定之死黑红剑气，睡觉/仰摔时掉落在旁侧 3D 地面），完整支持 360° 旋转、16 组骨骼动画与 `Show bones` 骨骼透视。
- **开放自定义 3D 宠物 `.zip` 接口 & AI 建宠提示词**：
  - 支持两种真 3D 导入格式：
    1. **程序化 3D 骨骼模型包（`manifest.json`, `kind: "rig3d"`）**：声明式定义 3D 骨骼比例、毛发尖簇、盔甲环、飘带、自定义多边形网格与背负武器；
    2. **外部 3D 网格包（`.obj + .mtl` 或二进制 glTF 2.0 `.glb`）**：自动解析顶点与材质并按文件/节点名绑定到 3D 骨骼节点。
  - 可通过顶部 **「导入宠物」(`#pets`)** 页面（内置一键复制 **AI 生成自建 3D 宠物提示词**）、顶部 `+` 按钮、拖拽 `.zip` 到窗口或开放 JS 接口调用：
    - `await window.CursorXII.importAnimalZip(fileOrBytesOrUrl)`
    - `window.CursorXII.parseAnimalZip(uint8Array)`
    - `window.CursorXII.exportAnimalZip(id)` / `window.CursorXII.downloadTemplateZip()`
    - `window.CursorXII.getAiPrompt()` / `listAnimals()` / `selectAnimal(id)` / `removeAnimal(id)`
- **Play 游乐场（`#play`）**：可拖拽物理毛线球（Verlet 拖尾毛线）、拟真桌面文件 `meow.txt`（支持拖拽、右键菜单、打开窗口、重命名、压缩 `.zip`、复制、别名、7 色标签、移至废纸篓与恢复）、左侧浮出式音量滑条、底部 11 项实时动态动作栏。
- **Sprite Sheet 检视器（`#sheet`）**：16 组完整 3D 骨骼动画片段、8 方向罗盘与刻度圆盘、逐帧播放/进度条、`0.25x / 0.5x / 1x` 倍速、`Show bones` 分色 3D 骨骼透视（琥珀脊柱 / 翠绿头耳 / 青蓝左肢 / 珊瑚粉右肢 / 薰衣草紫 12 节样条尾），以及下方 16 条完整可点击精灵带。

---

## 在 Windows 11 上运行与打包

### 前置依赖（Windows 11）
1. [Node.js 22+](https://nodejs.org/)
2. [Rust Toolchain (rustup)](https://rustup.rs/)（含 MSVC Build Tools）
3. Windows 11 已自带 Edge WebView2 Runtime（无需额外安装）

### 本地开发与调试
```bash
npm install

# 方式一：启动完整 Windows 11 原生 Tauri 应用（含全局桌面宠物覆盖层与托盘）
npm run tauri:dev

# 方式二：仅在浏览器中快速预览 Play / Sprite Sheet / Win11 控制面板
npm run dev
```

### 打包 Windows 11 安装包（`.exe` / `.msi`）
```bash
npm run tauri:build
```
生成的安装包位于：
- `src-tauri/target/release/bundle/nsis/`（NSIS 安装程序 `.exe`）
- `src-tauri/target/release/bundle/msi/`（Windows Installer `.msi`）

仓库同时内置 [`.github/workflows/build.yml`](.github/workflows/build.yml) 与 [`.github/workflows/next_version.py`](.github/workflows/next_version.py)，支持在 GitHub Actions 页面通过中文菜单手动触发构建（`预发布 / 正式发布`、`安装包 + 便携版 / 全套 NSIS+MSI / Debug`、`SemVer 自动递增`、SHA-256 校验与自动发布 Release）。

### 运行自动化测试
```bash
npm test
npm run build
```
