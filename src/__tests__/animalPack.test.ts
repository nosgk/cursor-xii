import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, afterEach } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import {
  ANIMAL_PACK_SCHEMA_INFO,
  AnimalPackError,
  buildAnimalZip,
  createMaliketh3DZip,
  createStarterTemplateZip,
  extractManifestJsonText,
  normalizeBoneName,
  packageLooseFilesAsAnimalZip,
  parseAnimalJson,
  parseAnimalZip,
  type AnimalPackManifest,
} from '../engine/animalPack';
import { getAiPetCreatorPrompt, type AiPetPromptMode } from '../engine/aiPetPrompt';
import {
  animalRegistry,
  BUILTIN_PET_ORDER,
  CatClips,
  CatRig,
  getAllSpeciesOrder,
  getPetToyBallVariant,
  MALIKETH_SPECIES_ID,
  resolveCoatKey,
} from '../engine/catRuntime';
import { inferRig3DState } from '../engine/rig3dRenderer';
import { createCursorXIIPublicApi } from '../engine/publicApi';

/** Build a genuine minimal valid binary glTF 2.0 (.glb) single-triangle 3D mesh for testing. */
function makeMinimalGlb(nodeName: string, rgba: [number, number, number, number]): Uint8Array {
  const positions = new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 0]);
  const indices = new Uint16Array([0, 1, 2, 0]); // padded to 4-byte boundary (8 bytes)
  const binLen = positions.byteLength + indices.byteLength; // 36 + 8 = 44
  const bin = new Uint8Array(binLen);
  bin.set(new Uint8Array(positions.buffer), 0);
  bin.set(new Uint8Array(indices.buffer), positions.byteLength);

  const gltfJson = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: nodeName, mesh: 0 }],
    materials: [{ name: 'mat0', pbrMetallicRoughness: { baseColorFactor: rgba } }],
    meshes: [
      {
        name: nodeName,
        primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0, mode: 4 }],
      },
    ],
    buffers: [{ byteLength: binLen }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: positions.byteLength },
      { buffer: 0, byteOffset: positions.byteLength, byteLength: 6 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' },
    ],
  };

  const jsonRaw = strToU8(JSON.stringify(gltfJson));
  const jsonPad = (4 - (jsonRaw.byteLength % 4)) % 4;
  const jsonChunkLen = jsonRaw.byteLength + jsonPad;
  const totalLen = 12 + 8 + jsonChunkLen + 8 + binLen;
  const out = new Uint8Array(totalLen);
  const dv = new DataView(out.buffer);

  // Header
  dv.setUint32(0, 0x46546c67, true); // 'glTF'
  dv.setUint32(4, 2, true);
  dv.setUint32(8, totalLen, true);
  // JSON chunk
  dv.setUint32(12, jsonChunkLen, true);
  dv.setUint32(16, 0x4e4f534a, true); // 'JSON'
  out.set(jsonRaw, 20);
  for (let i = 0; i < jsonPad; i++) out[20 + jsonRaw.byteLength + i] = 0x20;
  // BIN chunk
  const binOff = 20 + jsonChunkLen;
  dv.setUint32(binOff, binLen, true);
  dv.setUint32(binOff + 4, 0x004e4942, true); // 'BIN\0'
  out.set(bin, binOff + 8);
  return out;
}

afterEach(() => {
  animalRegistry.clearImportedForTest();
});

describe('Open Custom 3D Animal ZIP Pack parser, 3D Maliketh, & OBJ/GLB loaders', () => {
  it('registers all 25 built-in 3D pets synchronously including 9 absorbed species and 3D Maliketh', () => {
    expect(BUILTIN_PET_ORDER).toHaveLength(25);
    expect(BUILTIN_PET_ORDER).toContain('calico-cat');
    expect(BUILTIN_PET_ORDER).toContain('golden-shaded-cat');
    expect(BUILTIN_PET_ORDER).toContain('mainecoon');
    expect(BUILTIN_PET_ORDER).toContain('siamese');
    expect(BUILTIN_PET_ORDER).toContain('brown-dog');
    expect(BUILTIN_PET_ORDER).toContain('pug');
    expect(BUILTIN_PET_ORDER).toContain('dachshund');
    expect(BUILTIN_PET_ORDER).toContain('golden-retriever');
    expect(BUILTIN_PET_ORDER).toContain('jumping-spider');
    expect(BUILTIN_PET_ORDER).toContain('tarantula');
    expect(BUILTIN_PET_ORDER).toContain('black-widow');
    expect(BUILTIN_PET_ORDER).toContain('hamster');
    expect(BUILTIN_PET_ORDER).toContain('mouse');
    expect(BUILTIN_PET_ORDER).toContain('rabbit');
    expect(BUILTIN_PET_ORDER).toContain('fox');
    expect(BUILTIN_PET_ORDER).toContain('redpanda');
    expect(BUILTIN_PET_ORDER).toContain('crab');
    expect(BUILTIN_PET_ORDER).toContain(MALIKETH_SPECIES_ID);
    const order = getAllSpeciesOrder();
    expect(order.slice(0, 25)).toEqual(BUILTIN_PET_ORDER);
    const loadedMaliketh = animalRegistry.get(MALIKETH_SPECIES_ID);
    expect(loadedMaliketh).toBeDefined();
    expect(loadedMaliketh?.pack.manifest.kind).toBe('rig3d');
  });

  it('parses the bundled 3D Maliketh .zip pack cleanly with skin-textured armor and zero warnings', () => {
    const zipPath = resolve(process.cwd(), 'public/animals/maliketh-black-blade.zip');
    const bytes = new Uint8Array(readFileSync(zipPath));
    const parsed = parseAnimalZip(bytes, {
      filename: 'maliketh-black-blade.zip',
      source: 'bundled',
    });

    expect(parsed.id).toBe('maliketh-black-blade');
    expect(parsed.manifest.kind).toBe('rig3d');
    expect(parsed.manifest.name).toContain('玛利喀斯');
    expect(parsed.manifest.name).toContain('黑剑大狗狗');
    expect(parsed.manifest.audio?.preset).toBe('wolf');
    expect(parsed.manifest.rig3d?.face?.speech).toEqual({ loud: 'AWOO!', soft: 'WOOF' });
    expect(parsed.manifest.rig3d?.fxTheme?.style).toBe('classic');
    expect(parsed.manifest.rig3d?.weapon).toBeUndefined();
    expect(parsed.manifest.rig3d?.sdfRig?.weapon).toBeUndefined();
    expect(parsed.manifest.rig3d?.sdfRig?.ribbons).toBeUndefined();
    expect(parsed.manifest.rig3d?.sdfRig?.scale).toBeCloseTo(0.96, 2);
    expect(parsed.manifest.rig3d?.skeleton.tailStyle).toBe('tied-plume');
    expect(parsed.files['AI_PROMPT.md']).toBeDefined();
    expect(parsed.report.mode).toBe('manifest');
    expect(parsed.report.warnings).toHaveLength(0);
    expect(parsed.report.partCount).toBeGreaterThanOrEqual(20);
    expect(parsed.report.triangleCount).toBeGreaterThan(200);

    // Matches createMaliketh3DZip() spec cleanly
    const fresh = parseAnimalZip(createMaliketh3DZip());
    expect(fresh.id).toBe(parsed.id);
    expect(fresh.report.partCount).toBe(parsed.report.partCount);
  });

  it('auto-discovers external .obj + .mtl and binary .glb 3D meshes in zero-manifest ZIPs and binds bones', () => {
    const objText = [
      'mtllib fox.mtl',
      'o head_mask',
      'usemtl red_gold',
      'v 0 0 0',
      'v 12 0 0',
      'v 12 12 0',
      'v 0 12 0',
      'f 1 2 3 4',
    ].join('\n');
    const mtlText = 'newmtl red_gold\nKd 0.85 0.25 0.2\n';
    const glbSword = makeMinimalGlb('weapon_blade', [0.9, 0.72, 0.24, 1.0]);

    const rawZip = zipSync({
      '__MACOSX/fox/._head.obj': strToU8('junk'),
      'fox/.DS_Store': strToU8('junk'),
      'fox/head.obj': strToU8(objText),
      'fox/fox.mtl': strToU8(mtlText),
      'fox/sword.glb': glbSword,
      'fox/sounds/bark1.wav': strToU8('RIFFWAVE'),
    });

    const parsed = parseAnimalZip(rawZip, { filename: 'my-3d-fox.zip' });
    expect(parsed.report.mode).toBe('auto-discovered');
    expect(parsed.manifest.kind).toBe('rig3d');
    expect(parsed.id).toBe('fox');
    expect(parsed.report.meshFileCount).toBe(2);
    expect(parsed.report.triangleCount).toBe(3); // 2 tris from quad OBJ + 1 tri from GLB
    expect(parsed.manifest.rig3d?.parts.some((p) => p.type === 'meshFile' && p.bone === 'head')).toBe(true);
    expect(parsed.manifest.rig3d?.weapon?.parts.some((p) => p.type === 'meshFile' && p.bone === 'weapon')).toBe(true);
    expect(parsed.meshes.get('head.obj')?.[0].materials[0].fill).toBe('#d94033');
    expect(parsed.meshes.get('sword.glb')?.[0].materials[0].fill).toBe('#e6b83d');
    expect(parsed.manifest.audio?.clips?.meow1).toBe('sounds/bark1.wav');
    expect(parsed.report.soundCount).toBe(1);
  });

  it('supports starter 3D template round-trip, procedural 3D coats, and window.CursorXII v2 API + AI prompt', async () => {
    // 1. Starter 3D template (procedural rig3d + external crown.obj + AI_PROMPT.md)
    const tplZip = createStarterTemplateZip();
    const tplParsed = parseAnimalZip(tplZip, { filename: 'template.zip' });
    expect(tplParsed.id).toBe('starter-shiba-knight');
    expect(tplParsed.manifest.kind).toBe('rig3d');
    expect(tplParsed.report.meshFileCount).toBe(1);
    expect(tplParsed.files['AI_PROMPT.md']).toBeDefined();
    expect(tplParsed.report.warnings).toHaveLength(0);

    // 2. Custom procedural 3D coat ZIP
    const coatManifest: AnimalPackManifest = {
      format: 'cursor-xii-animal',
      version: 2,
      id: 'golden-wolf-coat',
      name: 'Golden Wolf Coat',
      shortName: 'Golden Wolf',
      kind: 'coat',
      coat: {
        label: 'Golden Wolf',
        fur: '#D9A74A',
        rim: '#7A5416',
        eye: '#FFF8E0',
        lid: '#442C08',
        pupil: '#1C1104',
        spin: [
          [255, 255, 255],
          [160, 110, 40],
        ],
        stripe: '#8E6118',
        mouth: '#8A2232',
      },
    };
    const coatZip = buildAnimalZip(coatManifest);

    let selected = '';
    const api = createCursorXIIPublicApi({
      onSelectSpecies: (id) => {
        selected = id;
      },
    });

    expect(api.getAiPrompt()).toContain('cursor-xii-animal');
    expect(api.getAiPrompt()).toContain('rig3d');

    const imported = await api.importAnimalZip(coatZip, { filename: 'golden-wolf.zip' });
    expect(imported.id).toBe('golden-wolf-coat');
    expect(selected).toBe('golden-wolf-coat');
    expect(getAllSpeciesOrder()).toContain('golden-wolf-coat');
    expect(resolveCoatKey('golden-wolf-coat')).toBe('golden-wolf-coat');
    expect(CatRig.COATS['golden-wolf-coat'].fur).toBe('#D9A74A');
    expect(api.exportAnimalZip('golden-wolf-coat')).not.toBeNull();
    expect(api.listAnimals().some((a) => a.id === 'golden-wolf-coat')).toBe(true);

    const removed = await api.removeAnimal('golden-wolf-coat');
    expect(removed).toBe(true);
    expect(api.getAnimal('golden-wolf-coat')).toBeNull();
  });

  it('rejects non-ZIP inputs, path-traversal entries, broken JSON, and legacy 2D sprite packs safely', () => {
    expect(() => parseAnimalZip(strToU8('not a zip file at all'))).toThrow(AnimalPackError);

    const traversalZip = zipSync({
      '../escape.obj': strToU8('v 0 0 0'),
    });
    expect(() => parseAnimalZip(traversalZip)).toThrow(AnimalPackError);

    const badJsonZip = zipSync({
      'manifest.json': strToU8('{ broken json'),
    });
    expect(() => parseAnimalZip(badJsonZip)).toThrow(AnimalPackError);

    const legacy2dZip = zipSync({
      'manifest.json': strToU8(JSON.stringify({ id: 'old', name: 'Old 2D', kind: 'sprite' })),
    });
    expect(() => parseAnimalZip(legacy2dZip)).toThrow(AnimalPackError);
  });

  it('infers core animation states accurately from live 3D CatClips poses', () => {
    expect(inferRig3DState(CatClips.clips.sleep.pose(0.4))).toBe('sleep');
    expect(inferRig3DState(CatClips.clips.loading.pose(0.3))).toBe('loading');
    expect(inferRig3DState(CatClips.clips.spinFall.pose(0.5))).toBe('spinFall');
    expect(inferRig3DState(CatClips.clips.purr360.pose(0.4))).toBe('purr360');
    expect(inferRig3DState(CatClips.clips.sit.pose(0.2))).toBe('sit');
    expect(inferRig3DState(CatClips.clips.roll.pose(0.5))).toBe('roll');
    expect(inferRig3DState(CatClips.clips.meow.pose(0.4))).toBe('meow');
  });

  it('supports open-ecosystem AI JSON paste, bone/material auto-repair, loose .glb/.obj packaging, and 3-mode AI prompts', async () => {
    // 1. Starter kit bundles Blender helper script, Open Spec JSON, and all 3 AI prompt modes
    const tpl = parseAnimalZip(createStarterTemplateZip(), { filename: 'starter.zip' });
    expect(tpl.files['BLENDER_EXPORT_GUIDE.py']).toBeDefined();
    expect(tpl.files['OPEN_SPEC.json']).toBeDefined();
    expect(tpl.manifest.license).toBe('CC-BY-4.0');
    expect(tpl.manifest.tags).toContain('shiba');

    // 2. Bone alias normalization & raw AI reply markdown extraction
    expect(normalizeBoneName('body').bone).toBe('chest');
    expect(normalizeBoneName('ear_l').bone).toBe('earL');
    expect(normalizeBoneName('paw_fl').bone).toBe('legFL_paw');

    const rawAiReply = `好的！这里是你定制的 3D 星月小狐狸：\n\`\`\`json\n${JSON.stringify({
      format: 'cursor-xii-animal',
      version: 2,
      id: 'starlight-fox',
      name: '星月小狐狸',
      shortName: '星月狐',
      author: 'CommunityCreator',
      packVersion: '1.2.0',
      license: 'CC-BY-4.0',
      tags: ['fox', 'wizard', '3d'],
      toyBall: 'deathroot',
      kind: 'rig3d',
      audio: { preset: 'fox', voicePitch: 1.08 },
      rig3d: {
        skeleton: { scale: 1.0, stickerWidth: 0 },
        materials: {
          fur: { fill: '#E8823A', shade: '#BD5E1E', outline: '#1C1A20' },
        },
        parts: [
          {
            type: 'ellipsoid',
            bone: 'body', // alias -> chest
            material: 'missing_mat', // auto-fallback -> fur
            pos: [0, 0, 6],
            radius: [8, 8, 8],
          },
        ],
      },
    })}\n\`\`\`\n复制粘贴即可！`;

    expect(extractManifestJsonText(rawAiReply).startsWith('{')).toBe(true);
    const parsedJson = parseAnimalJson(rawAiReply);
    expect(parsedJson.id).toBe('starlight-fox');
    expect(parsedJson.manifest.author).toBe('CommunityCreator');
    expect(parsedJson.manifest.license).toBe('CC-BY-4.0');
    expect(parsedJson.manifest.tags).toEqual(['fox', 'wizard', '3d']);
    expect(parsedJson.manifest.toyBall).toBe('deathroot');
    expect(parsedJson.manifest.rig3d?.parts[0].bone).toBe('chest');
    expect(parsedJson.manifest.rig3d?.parts[0].material).toBe('fur');
    expect(parsedJson.report.warnings.length).toBeGreaterThanOrEqual(2);

    // 3. Direct loose .glb packaging without manual zipping
    const glbHead = makeMinimalGlb('head_helm', [0.3, 0.5, 0.9, 1.0]);
    const packed = packageLooseFilesAsAnimalZip([{ name: 'cyber-pup.glb', bytes: glbHead }]);
    const parsedGlb = parseAnimalZip(packed.zipBytes, { filename: packed.filename });
    expect(parsedGlb.report.mode).toBe('auto-discovered');
    expect(parsedGlb.report.meshFileCount).toBe(1);
    expect(parsedGlb.manifest.rig3d?.parts[0].bone).toBe('head');

    // 4. Public API importAnimalJson + getPetToyBallVariant + 3-mode getAiPrompt
    let picked = '';
    const api = createCursorXIIPublicApi({ onSelectSpecies: (id) => { picked = id; } });
    const res = await api.importAnimalJson(rawAiReply);
    expect(res.id).toBe('starlight-fox');
    expect(picked).toBe('starlight-fox');
    expect(getPetToyBallVariant('starlight-fox')).toBe('deathroot');
    expect(getPetToyBallVariant('orange-cat')).toBe('yarn');
    expect(api.getAiPrompt('zh', 'rig3d-json')).toContain('Open Pet Spec v2.1');
    expect(api.getAiPrompt('zh', 'blender-mesh')).toContain('export_scene.gltf');
    expect(api.getAiPrompt('zh', 'coat-quick')).toContain('"kind": "coat"');
    expect(api.getAiPrompt('en', 'blender-mesh')).toContain('Auto-Rigging Bone Node');
    expect(api.getSchemaInfo().directImportExtensions).toContain('.glb');
    expect(api.getSchemaInfo().audioPresets).toHaveLength(12);

    // 5. Open Pet Spec v2.1 extra-action sync & starter template v2.1 fields
    expect(ANIMAL_PACK_SCHEMA_INFO.specName).toContain('v2.1');
    expect(ANIMAL_PACK_SCHEMA_INFO.baseAnimations).toHaveLength(16);
    expect(ANIMAL_PACK_SCHEMA_INFO.extraBehaviors.deepSleepInteraction.wakeByClicksOnPet).toBe(4);
    expect(ANIMAL_PACK_SCHEMA_INFO.extraBehaviors.deepSleepInteraction.freeDragAnywhere).toBe(true);
    expect(ANIMAL_PACK_SCHEMA_INFO.extraBehaviors.sleepVariants).toHaveLength(4);
    expect(ANIMAL_PACK_SCHEMA_INFO.extraBehaviors.pettingVariants).toHaveLength(4);
    expect(ANIMAL_PACK_SCHEMA_INFO.faceFields).toContain('mouthColor');
    expect(ANIMAL_PACK_SCHEMA_INFO.faceFields).toContain('tongueColor');

    expect(tpl.manifest.packVersion).toBe('2.1.0');
    expect(tpl.manifest.rig3d?.face?.mouthColor).toBe('#691D2E');
    expect(tpl.manifest.rig3d?.face?.tongueColor).toBe('#F38A9C');
    const readmeText = new TextDecoder().decode(tpl.files['README.txt']);
    const promptMdText = new TextDecoder().decode(tpl.files['AI_PROMPT.md']);
    expect(readmeText).toContain('4');
    expect(readmeText).toContain('mouthColor');
    expect(promptMdText).toContain('Open Pet Spec v2.1');
    expect(promptMdText).toContain('tongueColor');

    const modes: AiPetPromptMode[] = ['rig3d-json', 'blender-mesh', 'coat-quick'];
    for (const mode of modes) {
      const enPrompt = getAiPetCreatorPrompt('en', mode);
      expect(/[\u4e00-\u9fff]/.test(enPrompt), `EN ${mode} prompt must not contain CJK`).toBe(false);
      expect(enPrompt).toContain('v2.1');
      const zhPrompt = getAiPetCreatorPrompt('zh', mode);
      expect(zhPrompt).toContain('v2.1');
    }
  });
});
