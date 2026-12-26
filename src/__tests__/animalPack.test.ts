import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, afterEach } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import {
  AnimalPackError,
  buildAnimalZip,
  createStarterTemplateZip,
  parseAnimalZip,
  type AnimalPackManifest,
} from '../engine/animalPack';
import {
  animalRegistry,
  CatClips,
  CatRig,
  getAllSpeciesOrder,
  resolveCoatKey,
} from '../engine/catRuntime';
import { inferClipFromPose, selectDirectionalView } from '../engine/spriteRenderer';
import { createCursorXIIPublicApi } from '../engine/publicApi';

const TINY_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89, 0x00, 0x00, 0x00,
  0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49,
  0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

afterEach(() => {
  animalRegistry.clearImportedForTest();
});

describe('Open Custom Animal ZIP Pack parser & auto-discovery', () => {
  it('parses the bundled Maliketh the Black Blade .zip pack cleanly with zero warnings', async () => {
    const zipPath = resolve(process.cwd(), 'public/animals/maliketh-black-blade.zip');
    const bytes = new Uint8Array(readFileSync(zipPath));
    const parsed = parseAnimalZip(bytes, {
      filename: 'maliketh-black-blade.zip',
      source: 'bundled',
    });

    expect(parsed.id).toBe('maliketh-black-blade');
    expect(parsed.manifest.kind).toBe('sprite');
    expect(parsed.manifest.name).toContain('黑剑大狗狗');
    expect(parsed.manifest.speech).toEqual({ loud: 'AWOO!', soft: 'WOOF' });
    expect(parsed.manifest.audio?.preset).toBe('wolf');
    expect(parsed.manifest.fxTheme?.style).toBe('destined-death');
    expect(parsed.manifest.props?.weapon).toBe('sprites/blade.png');
    expect(parsed.report.mode).toBe('manifest');
    expect(parsed.report.warnings).toHaveLength(0);
    expect(parsed.report.clipCount).toBe(16);
    expect(parsed.files['avatar.png']).toBeDefined();
    expect(parsed.files['sprites/idle.png']).toBeDefined();
    expect(parsed.files['sprites/back.png']).toBeDefined();
    expect(parsed.files['sprites/walk.png']).toBeDefined();
    expect(parsed.files['sprites/walk_2.png']).toBeDefined();
    expect(parsed.files['sprites/run.png']).toBeDefined();
    expect(parsed.files['sprites/run_2.png']).toBeDefined();
    expect(parsed.files['sprites/sit.png']).toBeDefined();
    expect(parsed.files['sprites/sleep.png']).toBeDefined();
    expect(parsed.files['sprites/roll.png']).toBeDefined();
    expect(parsed.files['sprites/slash.png']).toBeDefined();
    expect(parsed.files['sprites/rune_paw.png']).toBeDefined();
    expect(parsed.files['sprites/slam.png']).toBeDefined();
    expect(parsed.files['sprites/howl.png']).toBeDefined();
    expect(parsed.files['sprites/happy.png']).toBeDefined();
    expect(parsed.files['sprites/dizzy.png']).toBeDefined();
    expect(parsed.files['sprites/blade.png']).toBeDefined();

    // Verify 8-way directional selection & automatic horizontal mirroring
    const loaded = await animalRegistry.registerParsedPack(parsed, { persist: false });
    const leftView = selectDirectionalView(loaded, 'walk', -Math.PI * 0.5);
    const rightView = selectDirectionalView(loaded, 'walk', Math.PI * 0.5);
    const backRightView = selectDirectionalView(loaded, 'walk', Math.PI * 0.75);
    const backLeftView = selectDirectionalView(loaded, 'walk', -Math.PI * 0.75);

    expect(leftView?.spec.frames[0]).toBe('sprites/walk.png');
    expect(leftView?.flipX).toBe(false);
    expect(rightView?.spec.frames[0]).toBe('sprites/walk.png');
    expect(rightView?.flipX).toBe(true);
    expect(backRightView?.spec.frames[0]).toBe('sprites/back.png');
    expect(backRightView?.flipX).toBe(false);
    expect(backLeftView?.spec.frames[0]).toBe('sprites/back.png');
    expect(backLeftView?.flipX).toBe(true);
  });

  it('auto-discovers sprites, directions, sprite sheets, and audio from a zero-manifest ZIP with nested folder & macOS metadata', () => {
    const rawZip = zipSync({
      '__MACOSX/shiba/._idle.png': strToU8('junk'),
      'shiba/.DS_Store': strToU8('junk'),
      'shiba/avatar.png': TINY_PNG,
      'shiba/idle_front_left.png': TINY_PNG,
      'shiba/walk_left_1.png': TINY_PNG,
      'shiba/walk_left_2.png': TINY_PNG,
      'shiba/run_4x1.png': TINY_PNG,
      'shiba/sit.png': TINY_PNG,
      'shiba/sleep.png': TINY_PNG,
      'shiba/back_right.png': TINY_PNG,
      'shiba/slash.png': TINY_PNG,
      'shiba/sounds/bark1.wav': strToU8('RIFFWAVE'),
    });

    const parsed = parseAnimalZip(rawZip, { filename: 'my-shiba.zip' });
    expect(parsed.report.mode).toBe('auto-discovered');
    expect(parsed.id).toBe('shiba');
    expect(parsed.manifest.avatar).toBe('avatar.png');
    expect(parsed.manifest.clips?.walk?.views.left?.frames).toEqual([
      'walk_left_1.png',
      'walk_left_2.png',
    ]);
    expect(parsed.manifest.clips?.run?.views.frontLeft?.sheet).toEqual({
      file: 'run_4x1.png',
      cols: 4,
      rows: 1,
    });
    expect(parsed.manifest.clips?.pawLeft?.views.frontLeft?.frames).toEqual(['slash.png']);
    expect(parsed.manifest.views?.backRight?.frames).toEqual(['back_right.png']);
    expect(parsed.manifest.audio?.clips?.meow1).toBe('sounds/bark1.wav');
    expect(parsed.report.soundCount).toBe(1);
  });

  it('supports procedural 3D coat packs, template ZIP round-trip, and window.CursorXII public API lifecycle', async () => {
    // 1. Starter template round-trip
    const tplZip = createStarterTemplateZip();
    const tplParsed = parseAnimalZip(tplZip, { filename: 'template.zip' });
    expect(tplParsed.id).toBe('starter-shiba-template');
    expect(tplParsed.report.warnings).toHaveLength(0);

    // 2. Custom procedural coat ZIP
    const coatManifest: AnimalPackManifest = {
      format: 'cursor-xii-animal',
      version: 1,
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

  it('rejects non-ZIP inputs, empty archives, and path-traversal entries safely', () => {
    expect(() => parseAnimalZip(strToU8('not a zip file at all'))).toThrow(AnimalPackError);

    const traversalZip = zipSync({
      '../escape.png': TINY_PNG,
    });
    expect(() => parseAnimalZip(traversalZip)).toThrow(AnimalPackError);

    const badJsonZip = zipSync({
      'manifest.json': strToU8('{ broken json'),
    });
    expect(() => parseAnimalZip(badJsonZip)).toThrow(AnimalPackError);
  });

  it('infers core animation clips accurately from live CatClips poses', () => {
    expect(inferClipFromPose(CatClips.clips.sleep.pose(0.4))).toBe('sleep');
    expect(inferClipFromPose(CatClips.clips.loading.pose(0.3))).toBe('loading');
    expect(inferClipFromPose(CatClips.clips.spinFall.pose(0.5))).toBe('spinFall');
    expect(inferClipFromPose(CatClips.clips.purr360.pose(0.4))).toBe('purr360');
    expect(inferClipFromPose(CatClips.clips.sit.pose(0.2))).toBe('sit');
    expect(inferClipFromPose(CatClips.clips.roll.pose(0.5))).toBe('roll');
    expect(inferClipFromPose(CatClips.clips.meow.pose(0.4))).toBe('meow');
  });
});
