/**
 * Open Pet Ecosystem AI Prompt Library & Blender Export Helper for Cursor XII.
 *
 * Three tailored creation modes so ANY user or creator can build shareable 3D pets
 * that automatically inherit all 16 skeletal clips + rich extra behaviors:
 * 1. `rig3d-json`   — Zero-tool instant JSON 3D skeletal rig (paste AI reply directly into app!)
 * 2. `blender-mesh` — Blender / Blockbench / Tripo3D / Meshy external `.glb` / `.obj` auto-rigged meshes
 * 3. `coat-quick`   — Lightweight 2.5D custom breed & coat palette (`kind: "coat"`)
 */

export type AiPetPromptMode = 'rig3d-json' | 'blender-mesh' | 'coat-quick';

export const AI_PET_CREATOR_PROMPT_RIG3D_ZH = `你是 Cursor XII 开放宠物生态（Open Pet Spec v2.1）的 3D 骨骼宠物建模师。请根据我最后描述的宠物形象，输出一个**可直接粘贴进 Cursor XII「导入宠物 → 粘贴 AI JSON 导入」即可秒运行**的真 3D 骨骼宠物 \`manifest.json\`（不要输出 2D 贴图方案，必须是立体 3D 骨骼模型）。

### 一、引擎坐标系、比例与自动继承的额外动作生态
- **右手坐标系**：\`+Z\` = 宠物正前方，\`+X\` = 宠物左侧，\`+Y\` = 竖直向上（地面 \`y = 0\`，站立肩高约 \`40\`、头顶约 \`80~100\` 单位）。
- **实时渲染与 16 组基础动画**：22° 等轴 3D 投影 + 赛璐璐双色明暗 + 卡通描边（设置 \`"stickerWidth": 0\` 为纯黑手绘漫画边，\`"stickerWidth": 3.0\` 为纸片白边），360° 实时旋转并自动驱动全部 16 组骨骼动画（\`idle / walk / run / sit / lieDown / sleep / wake / pawLeft / pawRight / pawBoth / stretch / loading / roll / meow / purr360 / spinFall\`）。
- **自动继承的宠物额外动作与交互（无需手写关键帧，导入即全部生效）**：
  1. **4 种随机睡姿 + 熟睡防误触与自由拖拽**：入睡自动轮换「团成毛球 / 四脚朝天翻肚皮 / 摊平大字 / 经典趴睡」；熟睡（出现 Zzz）后正常移动鼠标不会唤醒，需**点击宠物 4 次**或**持续抚摸宠物**才会原地醒来，且熟睡时可**按住自由拖拽到屏幕任意位置**。
  2. **4 种抚摸互动 + 自然张嘴吐舌头**：抚摸随机触发「自然先张嘴再吐舌摇身 / 翻肚皮蹬腿 / 拱手踩奶 / 转圈撒娇」，口部自动按「下颌先张开 → 弯曲粉舌滑出微颤 → 闭嘴前收回」两段式演绎（支持自定义 \`mouthColor / tongueColor / blushColor / fangs\`）。
  3. **切宠 Z 字奔跑登场 & 静止自娱自乐**：切换宠物时由远及近 Z 字小跑打招呼；静止 3.5 秒后概率触发拍球追球 / 抱球翻滚 / 追尾巴等自娱自乐，玩耍后乖乖休息 2.5 秒再必然入睡。
  4. **疾速跟鼠前扑 / 理毛 / 无语 / 6 层微动态**：甩鼠蓄力扭屁股前扑、坐姿舔爪与眨眼挠耳、追不上鼠标时的 \`...\` 无语表情，以及呼吸/眨眼/耳雷达/歪头/转向倾斜/弹簧尾 6 层有机微动态。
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
  "description": "一句话介绍外形、配色、肚皮细节与亮点配饰",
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
      "mouthColor": "#6B1D2E",
      "tongueColor": "#F38A9C",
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
1. \`ellipsoid\`（腮毛 / 肚皮毛色 / 宝石 / 蝴蝶结 / 护肩）：\`{ "type": "ellipsoid", "bone": "head", "material": "cream", "pos": [13, -6, 10], "radius": [8, 6, 7], "mirrorX": true }\`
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

### 五、防翻车 & 额外动作适配硬性要求（务必遵守）
1. **必须产出丰富立体结构**：\`parts[]\` 至少设计 **12~26 个分层 3D 部件**（头饰/毛簇/围巾/护甲/肚皮浅毛/斑纹/配饰），不要只给空骨架。
2. **翻肚皮 & 翻滚穿模防护**：请给 \`chest / pelvis\` 腹部添加浅色软毛或花纹（四脚朝天睡姿 & 翻肚皮抚摸时会正面露出肚皮与肉垫！）；长披风/翅膀/飘带务必加上 \`"hiddenWhen": ["roll"]\`，武器务必保留 \`"dropOnStates": ["sleep", "lieDown", "spinFall"]\` 与 \`"hideOnRoll": true\`。
3. **自然张嘴吐舌配置**：保持 \`"face.mouth": true\` 并配置协调的 \`mouthColor\` 与 \`tongueColor\`，引擎会自动在抚摸、开心坐姿与登场打招呼时触发自然张嘴吐舌效果。
4. **零报错校验**：\`parts\` 与 \`weapon.parts\` 中引用的每个 \`material\` / \`trim\` 键必须都在 \`materials\` 中定义；\`mesh.faces\` 顶点下标从 \`0\` 开始且按右手定则朝外绕序；禁止注释与尾随逗号。
5. **直接可粘贴导入**：回复主体仅输出一个完整 \`\`\`json 代码块，我复制后可直接粘贴进 Cursor XII「导入宠物 → 粘贴 AI JSON 导入」立即生效，无需手动压缩！

现在请为我设计并生成以下 3D 宠物：【在这里输入你的宠物描述，例如：戴着星月巫师帽、围着蓝金围巾、背着星星法杖的胖乎乎三花小狐狸】`;

export const AI_PET_CREATOR_PROMPT_RIG3D_EN = `You are a 3D skeletal pet modeler for the Cursor XII Open Pet Ecosystem (Open Pet Spec v2.1). Based on the pet description at the end, output a complete \`manifest.json\` that I can **paste directly into Cursor XII -> Import Pets -> Paste AI JSON** for instant 3D desktop playback (true 3D skeletal geometry, not a 2D sprite sheet).

### 1. Coordinate System, Scale & Automatically Inherited Extra Actions
- **Right-handed coordinates**: \`+Z\` = forward, \`+X\` = pet's left, \`+Y\` = up (ground at \`y = 0\`, shoulder height ~\`40\`, standing head top ~\`80-100\` units).
- **Renderer & 16 Core Skeletal Clips**: 22 deg isometric 3D projection, two-tone hand-drawn cel shading, crisp cartoon outlines (\`"stickerWidth": 0\` for pure comic black ink outline, \`"stickerWidth": 3.0\` for white sticker border), 360 deg real-time rotation, and all 16 skeletal animations (\`idle\`, \`walk\`, \`run\`, \`sit\`, \`lieDown\`, \`sleep\`, \`wake\`, \`pawLeft\`, \`pawRight\`, \`pawBoth\`, \`stretch\`, \`loading\`, \`roll\`, \`meow\`, \`purr360\`, \`spinFall\`).
- **Automatically Inherited Extra Actions & Interactions (zero extra keyframes needed)**:
  1. **4 Sleep Poses + Deep-Sleep Guard & Free Drag**: Cycles curled ball, belly-up snooze, sprawled pancake, and classic loaf. Once in deep sleep (ZZZ active), normal mouse movement does NOT wake the pet — wake in place via **4 clicks on the pet** or **continuous petting**, and **freely drag the sleeping pet anywhere on screen**.
  2. **4 Petting Variants + Natural Open-Mouth Tongue**: Cycles natural jaw-first open-mouth drooping tongue wiggle, belly-up kick rub, nuzzle-knead, and joyful spin (customize \`mouthColor\`, \`tongueColor\`, \`blushColor\`, and \`fangs\`).
  3. **Switch Z-Run Greeting & Idle Self-Play**: Runs in along a far-to-near Z curve on pet switch; after 3.5s idle, probabilistically bats/chases its toy ball, hugs-rolls, or chases its tail, then rests 2.5s before falling asleep.
  4. **Stalking Crouch-Wiggle Pounce, Idle Grooming, Speechless (...) & 6-Layer Living Micro-Motion**: Predatory butt-wiggle pounce on rapid mouse flicks, paw-licking & winking ear-scratch, deadpan \`...\` when outrun, plus breathing, blinking, ear radar, head tilt, turn banking, and spring tail physics.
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
  "description": "One-sentence summary of appearance, palette, belly detail, and signature gear",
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
      "mouthColor": "#6B1D2E",
      "tongueColor": "#F38A9C",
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
1. \`ellipsoid\` (cheek tufts, belly patch, gems, bows, pauldrons): \`{ "type": "ellipsoid", "bone": "head", "material": "cream", "pos": [13, -6, 10], "radius": [8, 6, 7], "mirrorX": true }\`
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

### 5. Strict Quality & Extra-Action Checklist
1. Design **12-26 layered 3D parts** inside \`parts[]\` so the silhouette looks rich and distinctive from front, 3/4, back, and belly-up angles.
2. **Belly-Up & Roll Safety**: Include soft contrasting belly fur on \`chest\` / \`pelvis\` (visible during belly-up sleep & belly-rub petting!), set \`"hiddenWhen": ["roll"]\` on long capes/wings/ribbons, and keep \`"dropOnStates": ["sleep", "lieDown", "spinFall"]\` + \`"hideOnRoll": true\` on weapons.
3. **Natural Open-Mouth Tongue**: Keep \`"face.mouth": true\` with balanced \`mouthColor\` and \`tongueColor\` so happy sit, petting, and greeting transitions animate a smooth open-mouth drooping tongue automatically.
4. Every \`material\` and \`trim\` key referenced by any part MUST exist in \`materials\`. Use 0-indexed vertices with outward right-hand winding; output strict JSON with no comments or trailing commas.
5. Output ONLY one complete \`\`\`json code block so I can paste it straight into Cursor XII's **Paste AI JSON** panel without manually zipping anything.

Now design and generate this 3D pet: [Describe your pet here -- e.g., a chubby calico fox wearing a starry wizard hat, blue-gold scarf, and carrying a starlight staff]`;

export const AI_PET_CREATOR_PROMPT_BLENDER_ZH = `你是 Cursor XII 开放宠物生态（Open Pet Spec v2.1）的 Blender / 外部 3D 建模专家。请为我编写一个**可直接运行的 Blender Python 脚本（\`.py\`）**，自动建模我描述的 Q 版 3D 宠物，并导出可直接拖入 Cursor XII「导入宠物」页的 **\`.glb\` 文件**（或包含 \`manifest.json + meshes/*.glb\` 的 \`.zip\` 包）。

### 一、Cursor XII 自动绑骨节点命名规范（零配置直拖 \`.glb\` / \`.obj\`）
Cursor XII 支持直接拖入单个多节点 \`.glb\` 或多个 \`.obj + .mtl\`，并按对象/节点名称自动绑定到 22 根 3D 骨骼，导入后**自动继承全部 16 组基础动画 + 所有额外动作**（4 种睡姿与熟睡防误触/4次点击或持续抚摸唤醒/熟睡自由拖拽、4 种抚摸变体、切宠 Z 字奔跑登场、3.5s 静止玩毛线球/追尾巴后自动入睡、蓄力扭屁股前扑、理毛、无语 \`...\` 与 6 层有机微动态）：
- 头部与耳朵：\`head\`（或 \`skull / hat / crown / helm\`）、\`ear_l\`、\`ear_r\`
- 躯干与颈部：\`chest\`（主躯干/胸甲/肚皮/披风）、\`neck\`（围巾/项圈）、\`spine\`、\`pelvis\`（臀部/裙摆）
- 四肢（支持分上臂/下臂/爪子）：
  - 左前：\`leg_fl_upper\`、\`leg_fl_lower\`、\`leg_fl_paw\`
  - 右前：\`leg_fr_upper\`、\`leg_fr_lower\`、\`leg_fr_paw\`
  - 左后：\`leg_bl_upper\`、\`leg_bl_lower\`、\`leg_bl_paw\`
  - 右后：\`leg_br_upper\`、\`leg_br_lower\`、\`leg_br_paw\`
- 尾巴与武器道具：\`tail\`、\`weapon\`（或 \`sword / staff / wand\`，拍爪时自动抽出挥舞，睡觉/眩晕自动放地上，翻滚自动隐藏）

### 二、模型比例、坐标系、腹部细节与性能预算
- **导出方向**：glTF 2.0 标准（\`+Y\` 向上、\`+Z\` 朝前、\`+X\` 宠物左侧），Blender 导出 \`.glb\` 时保持默认 \`export_yup=True\`，总站立高度约 \`1.0 m\`（Cursor XII 会自动等比归一化至 86 单位空间）。
- **全角度完整建模**：宠物在「四脚朝天睡姿」与「翻肚皮抚摸」时会翻转露出腹面与爪底肉垫，请确保腹部与脚底封闭美观、不留空洞。
- **材质着色**：Cursor XII 读取每个网格材质的 PBR \`baseColorFactor\`（或 \`.mtl\` 的 \`Kd\`）自动生成双色赛璐璐明暗与手绘黑边轮廓，请使用干净纯色分材质而非复杂程序化节点。
- **面数预算**：单部件建议 \`200 ~ 2,500\` 三角面，整宠总面数控制在 **\`12,000\` 三角面以内**，确保高分屏 120Hz 桌面覆盖层极速流畅。
- **导出产物**：脚本末尾自动调用 \`bpy.ops.export_scene.gltf(filepath=..., export_format='GLB')\` 导出 \`.glb\`，并可选用 Python \`zipfile\` 顺便生成带 \`manifest.json\`（含 \`audio\` 音效预设、\`toyBall\` 玩具偏好、\`face\` 嘴舌/表情配色、作者署名与 \`CC-BY-4.0\` 许可）的分享包 \`.zip\`。

请编写完整可运行的 Blender 4.x/5.x Python 脚本来制作以下 3D 宠物：【在这里描述你想用 Blender 建模的 3D 宠物，例如：戴护目镜的蒸汽朋克机械小柯基】`;

export const AI_PET_CREATOR_PROMPT_BLENDER_EN = `You are a Blender / external 3D asset specialist for the Cursor XII Open Pet Ecosystem (Open Pet Spec v2.1). Write a **runnable Blender Python script (\`.py\`)** that models the chibi 3D pet described below and exports a ready-to-drop **\`.glb\` file** (plus an optional shareable \`.zip\` with \`manifest.json\`) for Cursor XII's Import Pets page.

### 1. Auto-Rigging Bone Node Naming Convention (Zero-Config \`.glb\` / \`.obj\`)
Cursor XII accepts a single multi-node \`.glb\` or multiple \`.obj + .mtl\` files directly and auto-binds objects/nodes to its 22-bone 3D skeleton, automatically inheriting all 16 core animations PLUS every extra behavior (4 sleep poses, deep-sleep guard with 4-click / continuous petting wake & free drag anywhere, 4 petting variants, Z-run switch greeting, 3.5s idle toy-ball play -> rest -> sleep, crouch-wiggle pounce, idle grooming, speechless \`...\`, and 6-layer living micro-motion):
- Head & Ears: \`head\` (or \`skull / hat / crown / helm\`), \`ear_l\`, \`ear_r\`
- Torso & Neck: \`chest\` (torso/cuirass/belly/cape), \`neck\` (collar/scarf), \`spine\`, \`pelvis\` (hips/skirt)
- Limbs: \`leg_fl_upper\`, \`leg_fl_lower\`, \`leg_fl_paw\` (and \`leg_fr_*\`, \`leg_bl_*\`, \`leg_br_*\`)
- Tail & Prop: \`tail\`, \`weapon\` (or \`sword / staff / wand\` -- auto-drawn on attacks, dropped on sleep/dizzy, hidden on roll)

### 2. Scale, Belly-Up Completeness, Shading & Triangle Budget
- **Orientation**: Standard glTF 2.0 (\`+Y\` up, \`+Z\` forward, \`+X\` pet's left). Keep \`export_yup=True\` in Blender; Cursor XII auto-normalizes overall height to ~86 units.
- **360 deg + Ventral Detail**: Because pets roll onto their backs during belly-up sleep and belly-rub petting, keep belly fur and paw undersides cleanly sculpted and closed.
- **Materials**: Cursor XII reads each mesh material's PBR \`baseColorFactor\` (or \`.mtl\` \`Kd\`) and applies two-tone cel shading + crisp cartoon outlines automatically. Assign clean flat-color Principled BSDF materials per color zone.
- **Budget**: Aim for \`200-2,500\` triangles per part and **\`<= 12,000\` triangles total** for smooth 120Hz desktop overlay performance.
- **Output**: Export the \`.glb\` via \`bpy.ops.export_scene.gltf(..., export_format='GLB')\` and optionally bundle a shareable \`.zip\` with \`manifest.json\` (author, tags, \`toyBall\`, \`audio\` preset, mouth/tongue face colors, speech bubbles) using Python's built-in \`zipfile\`.

Write a complete Blender 4.x/5.x Python script for this 3D pet: [Describe your 3D pet here -- e.g., a steampunk clockwork corgi wearing brass goggles]`;

export const AI_PET_CREATOR_PROMPT_COAT_ZH = `你是 Cursor XII 开放宠物生态（Open Pet Spec v2.1）的 3D 品种涂装设计师。请根据我的描述，生成一个**极简 \`kind: "coat"\` 涂装 \`manifest.json\`**，直接复用 Cursor XII 内置高精度 3D 软光照骨架并**全自动继承全部 16 组基础动作 + 所有额外交互**（4 种睡姿、熟睡防误触与 4 次点击/持续抚摸唤醒、熟睡自由拖拽定位、4 种抚摸变体含吐舌摇身与翻肚皮、切宠 Z 字登场、3.5s 静止自娱自乐玩球后入睡、蓄力前扑、坐姿理毛、无语 \`...\` 与 6 层微动态）！复制粘贴进「导入宠物 → 粘贴 AI JSON 导入」即可秒生效！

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

可用音效预设 \`audio.preset\`：\`"cat" | "dog" | "pug" | "dachshund" | "golden" | "wolf" | "fox" | "redpanda" | "hamster" | "rabbit" | "crab" | "dragon"\`；\`toyBall\` 可选 \`"yarn"\`（毛线球）或 \`"deathroot"\`（Q 版死根）；\`stripe\` 设为十六进制色值可开启虎斑条纹，\`belly\` 会在翻肚皮睡姿和翻肚皮抚摸时高亮展现！

请为我生成以下专属涂装宠物：【在这里输入想要的毛色/品种，例如：粉樱花渐变耳朵、蓝宝石眼睛的布偶猫 / 赛博霓虹紫黑电光猫】`;

export const AI_PET_CREATOR_PROMPT_COAT_EN = `You are a 3D coat & breed designer for the Cursor XII Open Pet Ecosystem (Open Pet Spec v2.1). Based on my description below, generate a lightweight \`kind: "coat"\` \`manifest.json\` that uses Cursor XII's high-resolution 3D soft-lit skeleton and **automatically inherits all 16 core animations + all extra behaviors** (4 sleep poses, deep-sleep guard with 4-click / continuous petting wake & free drag anywhere, 4 petting variants including tongue wiggle & belly rub, Z-run switch entrance, 3.5s idle toy-ball self-play -> rest -> sleep, stalking crouch-wiggle pounce, idle grooming, speechless \`...\`, and 6-layer living micro-motion). Paste it straight into **Import Pets -> Paste AI JSON**!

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

Available \`audio.preset\` banks: \`"cat" | "dog" | "pug" | "dachshund" | "golden" | "wolf" | "fox" | "redpanda" | "hamster" | "rabbit" | "crab" | "dragon"\`. \`toyBall\` supports \`"yarn"\` or \`"deathroot"\`. Set \`stripe\` to a hex color for tabby stripes or \`null\` for solid fur; \`belly\` is showcased during belly-up sleep & belly-rub petting!

Generate this custom coat pet for me: [Describe your dream breed/palette -- e.g., a sakura-pink ragdoll cat with sapphire eyes, or a cyber-violet neon cat]`;

export const BLENDER_EXPORT_HELPER_PY = `"""
Cursor XII Open 3D Pet Ecosystem (Spec v2.1) -- Blender Export Helper (.glb / .zip)
===================================================================================
Name your Blender mesh objects after Cursor XII's 22 bones so auto-rigging works instantly:
  head, ear_l, ear_r, neck, chest, spine, pelvis, tail, weapon,
  leg_fl_upper, leg_fl_lower, leg_fl_paw (and leg_fr_*, leg_bl_*, leg_br_*)

Imported pets AUTOMATICALLY inherit all 16 skeletal animations + all extra behaviors:
  - 4 sleep poses (curled ball, belly-up, sprawl, loaf) + deep-sleep guard
    (ignore mouse move, wake in place via 4 clicks or continuous petting, freely drag anywhere!)
  - 4 petting variants (natural open-mouth tongue wiggle, belly rub, nuzzle-knead, spin)
  - Switch Z-run entrance greeting, 3.5s idle toy-ball self-play -> rest -> sleep,
    crouch-wiggle pounce, idle grooming, speechless (...), and 6-layer living micro-motion.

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
    "description": "Exported from Blender for Cursor XII Open Pet Spec v2.1 (inherits all extra actions & deep-sleep drag)",
    "toyBall": "yarn",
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
        "face": {
            "eyes": "none",
            "mouth": False,
            "mouthColor": "#6B1D2E",
            "tongueColor": "#F38A9C",
            "blushColor": "#F396A5",
            "speech": {"loud": "WOOF!", "soft": "YIP"},
        },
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
