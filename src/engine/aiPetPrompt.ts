/**
 * Ready-to-copy AI prompt for generating custom 3D skeletal pets for Cursor XII.
 * Supports BOTH:
 * 1. Declarative procedural 3D skeletal models (`manifest.json` with `kind: "rig3d"` packed into `.zip`)
 * 2. External 3D mesh parts (`.obj` + `.mtl` or `.glb` packed into `.zip`, e.g. from Blender Python script)
 */

export const AI_PET_CREATOR_PROMPT = `你是 Cursor XII 的 3D 骨骼桌面宠物建模师。请根据我描述的宠物形象，生成一个可直接导入 Cursor XII 的 **3D 骨骼宠物包**（不是 2D 贴图，必须是真 3D 骨骼建模）。

### 一、坐标系与 3D 骨骼规范
- 右手坐标系：\`+Z\` = 宠物正前方，\`+X\` = 宠物左侧，\`+Y\` = 竖直向上（地面 \`y = 0\`，站立总高约 \`100\` 单位）。
- 渲染引擎采用 22° 等轴 3D 投影 + 赛璐璐双色明暗 + 卡通粗描边 + \`#F6F6F3\` 纸片贴纸外框，360° 实时旋转并自动驱动全部 16 组骨骼动画（idle / walk / run / sit / lieDown / sleep / wake / pawLeft / pawRight / pawBoth / stretch / loading / roll / meow / purr360 / spinFall）。
- 可挂载的 3D 骨骼名称（\`bone\`）：
  - 躯干与头部：\`root\`、\`pelvis\`、\`spine\`、\`chest\`、\`neck\`、\`head\`、\`earL\`、\`earR\`
  - 四肢：\`legFL_upper\` / \`legFL_lower\` / \`legFL_paw\`（左前）、\`legFR_*\`（右前）、\`legBL_*\`（左后）、\`legBR_*\`（右后）
  - 尾巴与动态道具：\`tail\`、\`weapon\`（武器/法杖/背饰，默认可背在背上，拍爪攻击时自动抽出挥舞，睡觉/摔倒时可掉在地上）

### 二、输出方式（请按我指定的格式输出，默认输出方式 A）

#### 方式 A（推荐，直接产出 \`manifest.json\`，压缩为 \`.zip\` 即可秒导入）
请输出一个完整合法的 \`manifest.json\`，顶层结构如下：
\`\`\`json
{
  "format": "cursor-xii-animal",
  "version": 2,
  "id": "my-custom-pet",
  "name": "中文名 · English Name",
  "shortName": "短称",
  "author": "AI × Creator",
  "description": "简短介绍该 3D 宠物的外形特征",
  "kind": "rig3d",
  "audio": { "preset": "wolf", "voicePitch": 1.0 },
  "rig3d": {
    "skeleton": {
      "scale": 1.0,
      "torsoRadii": [16.5, 15.5, 16.5, 12.0],
      "skull": [24, 19, 20],
      "snout": { "offset": [0, -5, 17], "radius": [10, 7.5, 9.5], "noseColor": "#242226", "noseRadius": 3.4 },
      "earStyle": "wolf",
      "earScale": [1.0, 1.0, 1.0],
      "earMaterial": "fur",
      "earInnerMaterial": "accent",
      "earTrimMaterial": "trim",
      "legFrontRadii": [8.0, 6.8, 5.5],
      "legBackRadii": [9.8, 8.0, 5.5],
      "pawRadii": [7.2, 5.2, 8.2],
      "pawMaterial": "fur",
      "pawPadColor": "#F4A6B3",
      "showToes": true,
      "tailStyle": "fluffy",
      "tailRadii": [7.2, 2.8],
      "tailBand": { "at": 0.72, "width": 4.5, "material": "armor", "trimMaterial": "trim" },
      "outlineWidth": 2.35,
      "outlineColor": "#242226",
      "stickerColor": "#F6F6F3",
      "stickerWidth": 3.1
    },
    "materials": {
      "fur": { "fill": "#FCF9F7", "shade": "#DFCDD1", "highlight": "#FFFFFF", "outline": "#242226" },
      "armor": { "fill": "#3B3A3F", "shade": "#252429", "outline": "#1D1C20", "trim": "#E8B840" },
      "trim": { "fill": "#E8B840", "shade": "#B98722", "outline": "#242226" },
      "accent": { "fill": "#D92638", "shade": "#921625", "outline": "#242226" }
    },
    "face": {
      "eyes": "classic",
      "eyeColor": "#E8B840",
      "pupilColor": "#1A181C",
      "blushColor": "#F396A5",
      "mouth": true,
      "fangs": true,
      "speech": { "loud": "AWOO!", "soft": "WOOF" }
    },
    "parts": [],
    "weapon": {
      "defaultMount": "back",
      "drawOnAttack": true,
      "dropOnStates": ["sleep", "lieDown", "spinFall"],
      "hideOnRoll": true,
      "backTransform": { "pos": [-3.5, 16.5, -5.5], "rot": [-0.28, 0.15, 0.92], "scale": 0.95 },
      "parts": []
    },
    "fxTheme": { "style": "classic", "primary": "#E8B840", "secondary": "#242226", "accent": "#FFF4C2" }
  }
}
\`\`\`

\`parts[]\` 支持以下 3D 建模图元（均可加 \`"mirrorX": true\` 自动左右对称镜像，\`"depthBias"\` 微调层叠顺序）：
1. \`ellipsoid\`（3D 椭球，如腮毛/肩甲/宝石/蝴蝶结）：\`{ "type": "ellipsoid", "bone": "head", "material": "fur", "pos": [12, 0, 8], "radius": [6, 5, 5], "mirrorX": true }\`
2. \`capsule\`（3D 渐变胶囊，如剑柄/角/围巾）：\`{ "type": "capsule", "bone": "weapon", "material": "trim", "from": [0, -12, 0], "to": [0, 0, 0], "r0": 2, "r1": 2.2 }\`
3. \`tuft\`（3D 弯曲尖簇，如炸毛鬃毛/呆毛/龙角/羽毛）：\`{ "type": "tuft", "bone": "head", "material": "fur", "pos": [0, 18, -5], "dir": [0, 0.7, -0.7], "length": 24, "width": 10, "curve": -0.18, "sway": 0.15 }\`
4. \`band\`（3D 环形护甲/项圈/护腕/腿环）：\`{ "type": "band", "bone": "legFL_lower", "material": "armor", "trim": "trim", "t": 0.5, "width": 4.2, "radiusScale": 1.12, "mirrorX": true }\`
5. \`ribbon\`（3D 飘逸波浪披风/围巾/腰带）：\`{ "type": "ribbon", "bone": "pelvis", "material": "armor", "trim": "trim", "points": [[12,1,4],[18,4,-8],[16,8,-20]], "widths": [4,5.5,3], "scallop": 1, "sway": 3, "mirrorX": true }\`
6. \`mesh\`（自定义 3D 多边形网格，如头盔/胸甲/大剑/翅膀，支持 \`trimEdges\` 描金边）：\`{ "type": "mesh", "bone": "head", "material": "armor", "trim": "trim", "vertices": [[x,y,z], ...], "faces": [[i0,i1,i2], ...], "trimEdges": [[0,1], ...], "doubleSided": true }\`
7. \`meshFile\`（引用同压缩包内的外部 \`.obj\` 或 \`.glb\` 3D 网格）：\`{ "type": "meshFile", "bone": "head", "material": "auto", "file": "meshes/helm.glb", "pos": [0, 0, 0], "scale": 1 }\`

可选枚举说明：
- \`earStyle\`: \`"cat" | "wolf" | "round" | "floppy" | "none"\`
- \`tailStyle\`: \`"taper" | "fluffy" | "tied-plume" | "bob" | "none"\`
- \`face.eyes\`: \`"classic" | "visor-hidden" | "almond" | "dot" | "none"\`
- \`audio.preset\`: \`"cat" | "wolf" | "dog" | "fox" | "dragon"\`
- \`fxTheme.style\`: \`"classic" | "destined-death" | "holy-gold" | "frost" | "sakura"\`

#### 方式 B（若我要求输出 Blender / 外部 3D 网格）
输出一个 Python/Blender 脚本，按骨骼名称分别导出 \`head.obj\`（及 \`.mtl\`）、\`chest.obj\`、\`pelvis.obj\`、\`ear_l.obj\`、\`ear_r.obj\`、\`leg_fl.obj\`、\`tail.obj\`、\`weapon.obj\` 或单个带命名节点的 \`.glb\` 文件，并自动打包成 \`.zip\`（Cursor XII 会自动按文件/节点名绑定 3D 骨骼）。

### 三、建模质量要求
- 比例要 Q 萌厚实且具高辨识度，\`mesh\` 三角面顶点按右手定则朝外绕序，确保正反面、左右 3/4 视角与背面都立体完整；
- 为白色/浅色毛发搭配暖灰粉阴影（如 \`#DFCDD1\`），为盔甲或配饰加 \`trimEdges\` 高光金边；
- 最后附带一行终端命令（\`zip -r my-pet.zip manifest.json\`），方便我直接打包拖入 Cursor XII 的「导入宠物」页面。

现在，请为我设计并生成以下 3D 宠物：【在这里输入你的宠物描述，例如：戴着巫师帽、背着星月法杖的胖乎乎三花小狐狸 / 穿着蓝白骑士甲的柯基犬】`;
