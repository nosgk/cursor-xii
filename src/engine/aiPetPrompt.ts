/**
 * Open Pet Ecosystem AI Prompt Library & Blender Export Helper for Cursor XII.
 *
 * Three tailored creation modes so ANY user or creator can build shareable 3D pets:
 * 1. `rig3d-json`   — Zero-tool instant JSON 3D skeletal rig (paste AI reply directly into app!)
 * 2. `blender-mesh` — Blender / Blockbench / Tripo3D / Meshy external `.glb` / `.obj` auto-rigged meshes
 * 3. `coat-quick`   — Lightweight 2.5D custom breed & coat palette (`kind: "coat"`)
 */

export type AiPetPromptMode = 'rig3d-json' | 'blender-mesh' | 'coat-quick';

export const AI_PET_CREATOR_PROMPT_RIG3D_ZH = `你是 Cursor XII 开放宠物生态（Open Pet Spec v2）的 3D 骨骼宠物建模师。请根据我最后描述的宠物形象，输出一个**可直接粘贴进 Cursor XII「导入宠物 → 粘贴 AI JSON 导入」即可秒运行**的真 3D 骨骼宠物 \`manifest.json\`（不要输出 2D 贴图方案，必须是立体 3D 骨骼模型）。

### 一、引擎坐标系、比例与能力边界
- **右手坐标系**：\`+Z\` = 宠物正前方，\`+X\` = 宠物左侧，\`+Y\` = 竖直向上（地面 \`y = 0\`，站立肩高约 \`40\`、头顶约 \`80~100\` 单位）。
- **实时渲染与动画**：22° 等轴 3D 投影 + 赛璐璐双色明暗 + 卡通描边（设置 \`"stickerWidth": 0\` 为纯黑手绘漫画边，\`"stickerWidth": 3.0\` 为纸片白边），360° 实时旋转并自动驱动全部 16 组骨骼动画（\`idle / walk / run / sit / lieDown / sleep / wake / pawLeft / pawRight / pawBoth / stretch / loading / roll / meow / purr360 / spinFall\`）。
- **22 根可挂载 3D 骨骼（\`bone\`）**：
  - 躯干与头：\`root\`、\`pelvis\`、\`spine\`、\`chest\`、\`neck\`、\`head\`、\`earL\`、\`earR\`
  - 四肢：\`legFL_upper\` / \`legFL_lower\` / \`legFL_paw\`（左前）、\`legFR_*\`（右前）、\`legBL_*\`（左后）、\`legBR_*\`（右后）
  - 尾巴与手持/背负道具：\`tail\`、\`weapon\`（支持默认背负、拍击抽出挥舞、睡觉/眩晕掉地、翻滚隐藏）

### 二、输出格式（只输出单个完整的 \`\`\`json 代码块）
\`\`\`json
{
  "format": "cursor-xii-animal",
  "version": 2,
  "id": "my-custom-pet",
  "name": "宠物完整展示名",
  "shortName": "宠物短称",
  "author": "创作者昵称 / AI",
  "packVersion": "1.0.0",
  "license": "CC-BY-4.0",
  "tags": ["3d", "fantasy", "original"],
  "description": "一句话介绍外形、配色与亮点配饰",
  "toyBall": "yarn",
  "kind": "rig3d",
  "audio": { "preset": "fox", "voicePitch": 1.05 },
  "rig3d": {
    "skeleton": {
      "scale": 1.0,
      "torsoRadii": [16.5, 15.5, 16.5, 12.0],
      "skull": [24, 19, 20],
      "snout": { "offset": [0, -5, 17], "radius": [10, 7.5, 9.5], "material": "cream", "noseColor": "#242226", "noseRadius": 3.4 },
      "earStyle": "wolf",
      "earScale": [1.0, 1.0, 1.0],
      "earMaterial": "fur",
      "earInnerMaterial": "blush",
      "earTrimMaterial": "gold",
      "legFrontRadii": [8.0, 6.8, 5.5],
      "legBackRadii": [9.8, 8.0, 5.5],
      "pawRadii": [7.2, 5.2, 8.2],
      "pawMaterial": "cream",
      "pawPadColor": "#F4A6B3",
      "showToes": true,
      "tailStyle": "fluffy",
      "tailRadii": [7.4, 3.0],
      "tailBand": { "at": 0.68, "width": 4.2, "material": "armor", "trimMaterial": "gold" },
      "outlineWidth": 2.3,
      "outlineColor": "#1C1A20",
      "stickerColor": "#F6F6F3",
      "stickerWidth": 0
    },
    "materials": {
      "fur": { "fill": "#FCF9F7", "shade": "#D9D2D6", "highlight": "#FFFFFF", "outline": "#1C1A20" },
      "cream": { "fill": "#FFF8EE", "shade": "#E4D7C5", "outline": "#1C1A20" },
      "armor": { "fill": "#3E3C42", "shade": "#27252B", "outline": "#1C1A20", "trim": "#CCA246" },
      "gold": { "fill": "#CCA246", "shade": "#9B7628", "outline": "#1C1A20" },
      "blush": { "fill": "#F396A5", "shade": "#CF6E80", "outline": "#1C1A20" }
    },
    "face": {
      "eyes": "classic",
      "eyeColor": "#E8B840",
      "pupilColor": "#1A181C",
      "blushColor": "#F396A5",
      "mouth": true,
      "fangs": false,
      "speech": { "loud": "嗷呜！", "soft": "咪呜" }
    },
    "parts": [],
    "weapon": {
      "defaultMount": "back",
      "drawOnAttack": true,
      "dropOnStates": ["sleep", "lieDown", "spinFall"],
      "hideOnRoll": true,
      "backTransform": { "pos": [-3.5, 16.5, -5.5], "rot": [-0.28, 0.15, 0.92], "scale": 0.92 },
      "parts": []
    },
    "fxTheme": { "style": "classic", "primary": "#E8B840", "secondary": "#1C1A20", "accent": "#FFF4C2" }
  }
}
\`\`\`

### 三、\`parts[]\` 7 种 3D 图元（均支持 \`"mirrorX": true\` 自动对称、\`"depthBias"\` 微调前后层叠、\`"hiddenWhen"\` / \`"visibleWhen"\`）
1. \`ellipsoid\`（腮毛 / 肚皮 / 宝石 / 蝴蝶结 / 护肩）：\`{ "type": "ellipsoid", "bone": "head", "material": "cream", "pos": [13, -6, 10], "radius": [8, 6, 7], "mirrorX": true }\`
2. \`capsule\`（法杖 / 剑柄 / 龙角 / 围巾段）：\`{ "type": "capsule", "bone": "weapon", "material": "gold", "from": [0, -10, 0], "to": [0, 22, 0], "r0": 2.0, "r1": 1.4 }\`
3. \`tuft\`（蓬松鬃毛 / 呆毛 / 羽毛 / 火焰尖簇）：\`{ "type": "tuft", "bone": "neck", "material": "fur", "pos": [0, 14, -4], "dir": [0, 0.65, -0.75], "length": 22, "width": 9.5, "curve": -0.2, "sway": 0.16 }\`
4. \`band\`（项圈 / 护腕 / 脚环 / 胸甲环，自动贴合骨骼半径）：\`{ "type": "band", "bone": "legFL_lower", "material": "armor", "trim": "gold", "t": 0.52, "width": 4.5, "radiusScale": 1.12, "trimWidth": 1.2, "mirrorX": true }\`
5. \`ribbon\`（披风 / 围巾 / 飘带 / 裙摆，随运动轻摆）：\`{ "type": "ribbon", "bone": "chest", "material": "armor", "trim": "gold", "points": [[0,12,-2],[0,13,-15],[0,9,-28]], "widths": [11,13,9], "scallop": 1, "sway": 2.8, "doubleSided": true, "hiddenWhen": ["roll"] }\`
6. \`mesh\`（头盔 / 巫师帽 / 铠甲 / 翅膀 / 武器刀刃，支持 \`trimEdges\` 描金边）：\`{ "type": "mesh", "bone": "head", "material": "armor", "trim": "gold", "vertices": [[x,y,z], ...], "faces": [[0,1,2], ...], "trimEdges": [[0,1], ...], "doubleSided": true }\`
7. \`meshFile\`（引用压缩包内外部 \`.glb\` 或 \`.obj\`）：\`{ "type": "meshFile", "bone": "head", "material": "auto", "file": "meshes/hat.glb", "pos": [0, 0, 0], "scale": 1 }\`

### 四、完整枚举值
- \`earStyle\`：\`"cat" | "wolf" | "round" | "floppy" | "none"\`
- \`tailStyle\`：\`"taper" | "fluffy" | "tied-plume" | "bob" | "none"\`
- \`face.eyes\`：\`"classic" | "visor-hidden" | "almond" | "dot" | "none"\`
- \`audio.preset\`（共 12 套内置音色）：\`"cat" | "dog" | "pug" | "dachshund" | "golden" | "wolf" | "fox" | "redpanda" | "hamster" | "rabbit" | "crab" | "dragon"\`
- \`fxTheme.style\`：\`"classic" | "destined-death" | "holy-gold" | "frost" | "sakura" | "custom"\`
- \`toyBall\`：\`"yarn"\`（毛线球）或 \`"deathroot"\`（Q 版死根）

### 五、防翻车硬性质量要求（务必遵守）
1. **必须产出丰富立体结构**：\`parts[]\` 至少设计 **12~26 个分层 3D 部件**（头饰/毛簇/围巾/护甲/斑纹/配饰），不要只给空骨架。
2. **零报错校验**：\`parts\` 与 \`weapon.parts\` 中引用的每个 \`material\` / \`trim\` 键必须都在 \`materials\` 中定义；\`mesh.faces\` 顶点下标从 \`0\` 开始且按右手定则朝外绕序；禁止注释与尾随逗号。
3. **高辨识度剪影与配色**：轮廓 Q 萌厚实，正面、左右 3/4 视角与背面都完整立体；浅色/白色毛发搭配低饱和暖灰或冷灰阴影（如 \`#D8D2D6\`）。
4. **直接可粘贴导入**：回复主体仅输出一个完整 \`\`\`json 代码块，我复制后可直接粘贴进 Cursor XII「导入宠物 → 粘贴 AI JSON 导入」立即生效，无需手动压缩！

现在请为我设计并生成以下 3D 宠物：【在这里输入你的宠物描述，例如：戴着星月巫师帽、围着蓝金围巾、背着星星法杖的胖乎乎三花小狐狸】`;

export const AI_PET_CREATOR_PROMPT_RIG3D_EN = `You are a 3D skeletal pet modeler for the Cursor XII Open Pet Ecosystem (Open Pet Spec v2). Based on the pet description at the end, output a complete \`manifest.json\` that I can **paste directly into Cursor XII -> Import Pets -> Paste AI JSON** for instant 3D desktop playback (true 3D skeletal geometry, not a 2D sprite sheet).

### 1. Coordinate System, Scale & Capabilities
- **Right-handed coordinates**: \`+Z\` = forward, \`+X\` = pet's left, \`+Y\` = up (ground at \`y = 0\`, shoulder height ~\`40\`, standing head top ~\`80–100\` units).
- **Renderer & Animations**: 22° isometric 3D projection, two-tone hand-drawn cel shading, crisp cartoon outlines (\`"stickerWidth": 0\` for pure comic black ink outline, \`"stickerWidth": 3.0\` for white sticker border), 360° real-time rotation, and all 16 skeletal animations (\`idle\`, \`walk\`, \`run\`, \`sit\`, \`lieDown\`, \`sleep\`, \`wake\`, \`pawLeft\`, \`pawRight\`, \`pawBoth\`, \`stretch\`, \`loading\`, \`roll\`, \`meow\`, \`purr360\`, \`spinFall\`).
- **22 Attachable 3D Bones (\`bone\`)**:
  - Torso & Head: \`root\`, \`pelvis\`, \`spine\`, \`chest\`, \`neck\`, \`head\`, \`earL\`, \`earR\`
  - Limbs: \`legFL_upper\` / \`legFL_lower\` / \`legFL_paw\` (front-left), \`legFR_*\` (front-right), \`legBL_*\` (back-left), \`legBR_*\` (back-right)
  - Tail & Prop: \`tail\`, \`weapon\` (back-slung by default, drawn during paw swats, dropped during sleep/fall, hidden during roll)

### 2. Output Format (Return ONE valid \`\`\`json code block)
\`\`\`json
{
  "format": "cursor-xii-animal",
  "version": 2,
  "id": "my-custom-pet",
  "name": "My Custom 3D Pet",
  "shortName": "Custom Pet",
  "author": "Creator / AI",
  "packVersion": "1.0.0",
  "license": "CC-BY-4.0",
  "tags": ["3d", "fantasy", "original"],
  "description": "One-sentence summary of appearance, palette, and signature gear",
  "toyBall": "yarn",
  "kind": "rig3d",
  "audio": { "preset": "fox", "voicePitch": 1.05 },
  "rig3d": {
    "skeleton": {
      "scale": 1.0,
      "torsoRadii": [16.5, 15.5, 16.5, 12.0],
      "skull": [24, 19, 20],
      "snout": { "offset": [0, -5, 17], "radius": [10, 7.5, 9.5], "material": "cream", "noseColor": "#242226", "noseRadius": 3.4 },
      "earStyle": "wolf",
      "earScale": [1.0, 1.0, 1.0],
      "earMaterial": "fur",
      "earInnerMaterial": "blush",
      "earTrimMaterial": "gold",
      "legFrontRadii": [8.0, 6.8, 5.5],
      "legBackRadii": [9.8, 8.0, 5.5],
      "pawRadii": [7.2, 5.2, 8.2],
      "pawMaterial": "cream",
      "pawPadColor": "#F4A6B3",
      "showToes": true,
      "tailStyle": "fluffy",
      "tailRadii": [7.4, 3.0],
      "tailBand": { "at": 0.68, "width": 4.2, "material": "armor", "trimMaterial": "gold" },
      "outlineWidth": 2.3,
      "outlineColor": "#1C1A20",
      "stickerColor": "#F6F6F3",
      "stickerWidth": 0
    },
    "materials": {
      "fur": { "fill": "#FCF9F7", "shade": "#D9D2D6", "highlight": "#FFFFFF", "outline": "#1C1A20" },
      "cream": { "fill": "#FFF8EE", "shade": "#E4D7C5", "outline": "#1C1A20" },
      "armor": { "fill": "#3E3C42", "shade": "#27252B", "outline": "#1C1A20", "trim": "#CCA246" },
      "gold": { "fill": "#CCA246", "shade": "#9B7628", "outline": "#1C1A20" },
      "blush": { "fill": "#F396A5", "shade": "#CF6E80", "outline": "#1C1A20" }
    },
    "face": {
      "eyes": "classic",
      "eyeColor": "#E8B840",
      "pupilColor": "#1A181C",
      "blushColor": "#F396A5",
      "mouth": true,
      "fangs": false,
      "speech": { "loud": "AWOO!", "soft": "YIP" }
    },
    "parts": [],
    "weapon": {
      "defaultMount": "back",
      "drawOnAttack": true,
      "dropOnStates": ["sleep", "lieDown", "spinFall"],
      "hideOnRoll": true,
      "backTransform": { "pos": [-3.5, 16.5, -5.5], "rot": [-0.28, 0.15, 0.92], "scale": 0.92 },
      "parts": []
    },
    "fxTheme": { "style": "classic", "primary": "#E8B840", "secondary": "#1C1A20", "accent": "#FFF4C2" }
  }
}
\`\`\`

### 3. Seven 3D Primitives in \`parts[]\` (all support \`mirrorX\`, \`depthBias\`, \`visibleWhen\`, \`hiddenWhen\`)
1. \`ellipsoid\` (cheek tufts, belly, gems, bows, pauldrons): \`{ "type": "ellipsoid", "bone": "head", "material": "cream", "pos": [13, -6, 10], "radius": [8, 6, 7], "mirrorX": true }\`
2. \`capsule\` (staves, hilts, horns, scarf tubes): \`{ "type": "capsule", "bone": "weapon", "material": "gold", "from": [0, -10, 0], "to": [0, 22, 0], "r0": 2.0, "r1": 1.4 }\`
3. \`tuft\` (spiky mane, ahoge, feathers, flame plumes): \`{ "type": "tuft", "bone": "neck", "material": "fur", "pos": [0, 14, -4], "dir": [0, 0.65, -0.75], "length": 22, "width": 9.5, "curve": -0.2, "sway": 0.16 }\`
4. \`band\` (collars, bracers, cuffs, anklets wrapped around bones): \`{ "type": "band", "bone": "legFL_lower", "material": "armor", "trim": "gold", "t": 0.52, "width": 4.5, "radiusScale": 1.12, "trimWidth": 1.2, "mirrorX": true }\`
5. \`ribbon\` (flowing capes, scarves, sashes, tassets): \`{ "type": "ribbon", "bone": "chest", "material": "armor", "trim": "gold", "points": [[0,12,-2],[0,13,-15],[0,9,-28]], "widths": [11,13,9], "scallop": 1, "sway": 2.8, "doubleSided": true, "hiddenWhen": ["roll"] }\`
6. \`mesh\` (custom 3D polygons such as helmets, wizard hats, armor plates, wings, blades with \`trimEdges\`): \`{ "type": "mesh", "bone": "head", "material": "armor", "trim": "gold", "vertices": [[x,y,z], ...], "faces": [[0,1,2], ...], "trimEdges": [[0,1], ...], "doubleSided": true }\`
7. \`meshFile\` (reference external \`.glb\` or \`.obj\` inside a \`.zip\`): \`{ "type": "meshFile", "bone": "head", "material": "auto", "file": "meshes/hat.glb", "pos": [0, 0, 0], "scale": 1 }\`

### 4. Supported Enum Values
- \`earStyle\`: \`"cat" | "wolf" | "round" | "floppy" | "none"\`
- \`tailStyle\`: \`"taper" | "fluffy" | "tied-plume" | "bob" | "none"\`
- \`face.eyes\`: \`"classic" | "visor-hidden" | "almond" | "dot" | "none"\`
- \`audio.preset\` (12 built-in voice banks): \`"cat" | "dog" | "pug" | "dachshund" | "golden" | "wolf" | "fox" | "redpanda" | "hamster" | "rabbit" | "crab" | "dragon"\`
- \`fxTheme.style\`: \`"classic" | "destined-death" | "holy-gold" | "frost" | "sakura" | "custom"\`
- \`toyBall\`: \`"yarn"\` or \`"deathroot"\`

### 5. Strict Quality Checklist
1. Design **12–26 layered 3D parts** inside \`parts[]\` so the silhouette looks rich and distinctive from front, 3/4, and back angles.
2. Every \`material\` and \`trim\` key referenced by any part MUST exist in \`materials\`. Use 0-indexed vertices with outward right-hand winding; output strict JSON with no comments or trailing commas.
3. Pair light/white fur with warm or cool muted shading (e.g. \`#D8D2D6\`), and use \`mirrorX: true\` for clean symmetry.
4. Output ONLY one complete \`\`\`json code block so I can paste it straight into Cursor XII's **Paste AI JSON** panel without manually zipping anything.

Now design and generate this 3D pet: [Describe your pet here — e.g., a chubby calico fox wearing a starry wizard hat, blue-gold scarf, and carrying a starlight staff]`;

export const AI_PET_CREATOR_PROMPT_BLENDER_ZH = `你是 Cursor XII 开放宠物生态（Open Pet Spec v2）的 Blender / 外部 3D 建模专家。请为我编写一个**可直接运行的 Blender Python 脚本（\`.py\`）**，自动建模我描述的 Q 版 3D 宠物，并导出可直接拖入 Cursor XII「导入宠物」页的 **\`.glb\` 文件**（或包含 \`manifest.json + meshes/*.glb\` 的 \`.zip\` 包）。

### 一、Cursor XII 自动绑骨节点命名规范（零配置直拖 \`.glb\` / \`.obj\`）
Cursor XII 支持直接拖入单个多节点 \`.glb\` 或多个 \`.obj + .mtl\`，并按对象/节点名称自动绑定到 3D 骨骼并驱动全部 16 组动画：
- 头部与耳朵：\`head\`（或 \`skull / hat / crown / helm\`）、\`ear_l\`、\`ear_r\`
- 躯干与颈部：\`chest\`（主躯干/胸甲/披风）、\`neck\`（围巾/项圈）、\`spine\`、\`pelvis\`（臀部/裙摆）
- 四肢（支持分上臂/下臂/爪子）：
  - 左前：\`leg_fl_upper\`、\`leg_fl_lower\`、\`leg_fl_paw\`
  - 右前：\`leg_fr_upper\`、\`leg_fr_lower\`、\`leg_fr_paw\`
  - 左后：\`leg_bl_upper\`、\`leg_bl_lower\`、\`leg_bl_paw\`
  - 右后：\`leg_br_upper\`、\`leg_br_lower\`、\`leg_br_paw\`
- 尾巴与武器道具：\`tail\`、\`weapon\`（或 \`sword / staff / wand\`，拍爪时自动挥舞，睡觉自动放地上）

### 二、模型比例、坐标系与性能预算
- **导出方向**：glTF 2.0 标准（\`+Y\` 向上、\`+Z\` 朝前、\`+X\` 宠物左侧），Blender 导出 \`.glb\` 时保持默认 \`export_yup=True\`，总站立高度约 \`1.0 m\`（Cursor XII 会自动等比归一化至 86 单位空间）。
- **材质着色**：Cursor XII 读取每个网格材质的 PBR \`baseColorFactor\`（或 \`.mtl\` 的 \`Kd\`）自动生成双色赛璐璐明暗与手绘黑边轮廓，请使用干净纯色分材质而非复杂程序化节点。
- **面数预算**：单部件建议 \`200 ~ 2,500\` 三角面，整宠总面数控制在 **\`12,000\` 三角面以内**，确保高分屏 120Hz 桌面覆盖层极速流畅。
- **导出产物**：脚本末尾自动调用 \`bpy.ops.export_scene.gltf(filepath=..., export_format='GLB')\` 导出 \`.glb\`，并可选用 Python \`zipfile\` 顺便生成带 \`manifest.json\`（含音效预设、嘴型/气泡台词、作者署名与 \`CC-BY-4.0\` 许可）的分享包 \`.zip\`。

请编写完整可运行的 Blender 4.x/5.x Python 脚本来制作以下 3D 宠物：【在这里描述你想用 Blender 建模的 3D 宠物，例如：戴护目镜的蒸汽朋克机械小柯基】`;

export const AI_PET_CREATOR_PROMPT_BLENDER_EN = `You are a Blender / external 3D asset specialist for the Cursor XII Open Pet Ecosystem (Open Pet Spec v2). Write a **runnable Blender Python script (\`.py\`)** that models the chibi 3D pet described below and exports a ready-to-drop **\`.glb\` file** (plus an optional shareable \`.zip\` with \`manifest.json\`) for Cursor XII's Import Pets page.

### 1. Auto-Rigging Bone Node Naming Convention (Zero-Config \`.glb\` / \`.obj\`)
Cursor XII accepts a single multi-node \`.glb\` or multiple \`.obj + .mtl\` files directly and auto-binds objects/nodes to its 3D skeleton for all 16 animations:
- Head & Ears: \`head\` (or \`skull / hat / crown / helm\`), \`ear_l\`, \`ear_r\`
- Torso & Neck: \`chest\` (torso/cuirass/cape), \`neck\` (collar/scarf), \`spine\`, \`pelvis\` (hips/skirt)
- Limbs: \`leg_fl_upper\`, \`leg_fl_lower\`, \`leg_fl_paw\` (and \`leg_fr_*\`, \`leg_bl_*\`, \`leg_br_*\`)
- Tail & Prop: \`tail\`, \`weapon\` (or \`sword / staff / wand\` — auto-drawn on attacks and dropped when sleeping)

### 2. Scale, Shading & Triangle Budget
- **Orientation**: Standard glTF 2.0 (\`+Y\` up, \`+Z\` forward, \`+X\` pet's left). Keep \`export_yup=True\` in Blender; Cursor XII auto-normalizes overall height to ~86 units.
- **Materials**: Cursor XII reads each mesh material's PBR \`baseColorFactor\` (or \`.mtl\` \`Kd\`) and applies two-tone cel shading + crisp cartoon outlines automatically. Assign clean flat-color Principled BSDF materials per color zone.
- **Budget**: Aim for \`200–2,500\` triangles per part and **\`<= 12,000\` triangles total** for smooth 120Hz desktop overlay performance.
- **Output**: Export the \`.glb\` via \`bpy.ops.export_scene.gltf(..., export_format='GLB')\` and optionally bundle a shareable \`.zip\` with \`manifest.json\` (author, tags, audio preset, speech bubbles) using Python's built-in \`zipfile\`.

Write a complete Blender 4.x/5.x Python script for this 3D pet: [Describe your 3D pet here — e.g., a steampunk clockwork corgi wearing brass goggles]`;

export const AI_PET_CREATOR_PROMPT_COAT_ZH = `你是 Cursor XII 开放宠物生态的 3D 品种涂装设计师。请根据我的描述，生成一个**极简 \`kind: "coat"\` 涂装 \`manifest.json\`**，直接复刻 Cursor XII 内置高精度 3D 软光照骨架，让我复制粘贴进「导入宠物 → 粘贴 AI JSON 导入」即可立刻获得专属新品种宠物！

### 输出格式（仅输出单个完整 \`\`\`json 代码块）
\`\`\`json
{
  "format": "cursor-xii-animal",
  "version": 2,
  "id": "tuxedo-milk-cat",
  "name": "燕尾服奶牛猫",
  "shortName": "奶牛猫",
  "author": "创作者昵称",
  "packVersion": "1.0.0",
  "license": "CC-BY-4.0",
  "tags": ["cat", "coat", "original"],
  "description": "优雅黑白礼服配色配琥珀大眼的调皮奶牛猫",
  "toyBall": "yarn",
  "kind": "coat",
  "audio": { "preset": "cat", "voicePitch": 1.06 },
  "coat": {
    "label": "奶牛猫",
    "fur": "#2A2B30",
    "rim": "#16171B",
    "eye": "#F2BD49",
    "lid": "#1C1D22",
    "pupil": "#0E0F12",
    "spin": [[255, 255, 255], [140, 144, 156]],
    "stripe": null,
    "belly": "#FAF8F4",
    "paw": "#FAF8F4",
    "ear": "#F2B6BE",
    "nose": "#F09CA8",
    "mouth": "#C94B5B",
    "blush": "#F5A7B6"
  }
}
\`\`\`

可用音效预设 \`audio.preset\`：\`"cat" | "dog" | "pug" | "dachshund" | "golden" | "wolf" | "fox" | "redpanda" | "hamster" | "rabbit" | "crab" | "dragon"\`；\`stripe\` 设为十六进制色值可开启虎斑条纹，设为 \`null\` 为纯色。

请为我生成以下专属涂装宠物：【在这里输入想要的毛色/品种，例如：粉樱花渐变耳朵、蓝宝石眼睛的布偶猫 / 赛博霓虹紫黑电光猫】`;

export const AI_PET_CREATOR_PROMPT_COAT_EN = `You are a 3D coat & breed designer for the Cursor XII Open Pet Ecosystem. Based on my description below, generate a lightweight \`kind: "coat"\` \`manifest.json\` that uses Cursor XII's high-resolution 3D soft-lit skeleton so I can paste it straight into **Import Pets -> Paste AI JSON**!

### Output Format (Return ONE valid \`\`\`json code block)
\`\`\`json
{
  "format": "cursor-xii-animal",
  "version": 2,
  "id": "tuxedo-cat",
  "name": "Tuxedo Cat",
  "shortName": "Tuxedo",
  "author": "Creator",
  "packVersion": "1.0.0",
  "license": "CC-BY-4.0",
  "tags": ["cat", "coat", "original"],
  "description": "Playful black-and-white tuxedo cat with bright amber eyes",
  "toyBall": "yarn",
  "kind": "coat",
  "audio": { "preset": "cat", "voicePitch": 1.06 },
  "coat": {
    "label": "Tuxedo Cat",
    "fur": "#2A2B30",
    "rim": "#16171B",
    "eye": "#F2BD49",
    "lid": "#1C1D22",
    "pupil": "#0E0F12",
    "spin": [[255, 255, 255], [140, 144, 156]],
    "stripe": null,
    "belly": "#FAF8F4",
    "paw": "#FAF8F4",
    "ear": "#F2B6BE",
    "nose": "#F09CA8",
    "mouth": "#C94B5B",
    "blush": "#F5A7B6"
  }
}
\`\`\`

Available \`audio.preset\` banks: \`"cat" | "dog" | "pug" | "dachshund" | "golden" | "wolf" | "fox" | "redpanda" | "hamster" | "rabbit" | "crab" | "dragon"\`. Set \`stripe\` to a hex color for tabby stripes or \`null\` for solid fur.

Generate this custom coat pet for me: [Describe your dream breed/palette — e.g., a sakura-pink ragdoll cat with sapphire eyes, or a cyber-violet neon cat]`;

export const BLENDER_EXPORT_HELPER_PY = `"""
Cursor XII Open 3D Pet Ecosystem — Blender Export Helper (.glb / .zip)
======================================================================
Name your Blender mesh objects after Cursor XII bones so auto-rigging works instantly:
  head, ear_l, ear_r, neck, chest, spine, pelvis, tail, weapon,
  leg_fl_upper, leg_fl_lower, leg_fl_paw (and leg_fr_*, leg_bl_*, leg_br_*)

Run inside Blender Scripting workspace to export a ready-to-drop .glb + shareable .zip!
"""
import json
import os
import zipfile
import bpy

PET_ID = "my-blender-pet"
PET_NAME = "My Blender 3D Pet"
OUT_DIR = bpy.path.abspath("//cursor_xii_export")
os.makedirs(OUT_DIR, exist_ok=True)

glb_path = os.path.join(OUT_DIR, f"{PET_ID}.glb")
bpy.ops.export_scene.gltf(
    filepath=glb_path,
    export_format="GLB",
    use_selection=False,
    export_yup=True,
    export_apply=True,
    export_materials="EXPORT",
)

manifest = {
    "format": "cursor-xii-animal",
    "version": 2,
    "id": PET_ID,
    "name": PET_NAME,
    "shortName": PET_NAME[:12],
    "author": "Blender Creator",
    "packVersion": "1.0.0",
    "license": "CC-BY-4.0",
    "tags": ["blender", "3d", "glb"],
    "description": "Exported from Blender for Cursor XII Open Pet Spec v2",
    "kind": "rig3d",
    "audio": {"preset": "dog", "voicePitch": 1.0},
    "rig3d": {
        "skeleton": {
            "scale": 1.0,
            "hideDefaultBody": True,
            "outlineWidth": 2.2,
            "outlineColor": "#1C1A20",
            "stickerWidth": 0,
        },
        "materials": {"fur": {"fill": "#F7F4F0", "shade": "#D9D2D6", "outline": "#1C1A20"}},
        "face": {"eyes": "none", "mouth": False, "speech": {"loud": "WOOF!", "soft": "YIP"}},
        "parts": [{"type": "meshFile", "bone": "chest", "material": "auto", "file": f"meshes/{PET_ID}.glb", "scale": 1}],
    },
}

zip_path = os.path.join(OUT_DIR, f"{PET_ID}.zip")
with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as zf:
    zf.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2) + "\\n")
    zf.write(glb_path, f"meshes/{PET_ID}.glb")

print(f"[Cursor XII] Exported GLB -> {glb_path}")
print(f"[Cursor XII] Exported ZIP -> {zip_path}")
`;

export const AI_PET_CREATOR_PROMPT_ZH = AI_PET_CREATOR_PROMPT_RIG3D_ZH;
export const AI_PET_CREATOR_PROMPT_EN = AI_PET_CREATOR_PROMPT_RIG3D_EN;
export const AI_PET_CREATOR_PROMPT = AI_PET_CREATOR_PROMPT_RIG3D_ZH;

export function getAiPetCreatorPrompt(
  locale: 'zh' | 'en',
  mode: AiPetPromptMode = 'rig3d-json'
): string {
  if (mode === 'blender-mesh') {
    return locale === 'en' ? AI_PET_CREATOR_PROMPT_BLENDER_EN : AI_PET_CREATOR_PROMPT_BLENDER_ZH;
  }
  if (mode === 'coat-quick') {
    return locale === 'en' ? AI_PET_CREATOR_PROMPT_COAT_EN : AI_PET_CREATOR_PROMPT_COAT_ZH;
  }
  return locale === 'en' ? AI_PET_CREATOR_PROMPT_RIG3D_EN : AI_PET_CREATOR_PROMPT_RIG3D_ZH;
}
