import { describe, expect, it } from 'vitest';
import { getAiPetCreatorPrompt } from '../engine/aiPetPrompt';
import {
  getLocale,
  getLocalizedClipLabel,
  getLocalizedSpeciesLabel,
  onLocaleChange,
  setLocale,
  t,
} from '../i18n';

const CJK_RE = /[\u4e00-\u9fff]/;

function collectStringValues(obj: unknown, prefix = ''): [string, string][] {
  const out: [string, string][] = [];
  if (typeof obj === 'string') {
    out.push([prefix, obj]);
  } else if (typeof obj === 'function') {
    // Invoke formatter functions with sample arguments to verify their outputs too
    const sample = (obj as (...args: unknown[]) => unknown)('Sample', 4, 16, 2);
    if (typeof sample === 'string') {
      out.push([prefix, sample]);
    }
  } else if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj)) {
      out.push(...collectStringValues(v, prefix ? `${prefix}.${k}` : k));
    }
  }
  return out;
}

describe('Bilingual i18n coverage (zh / en)', () => {
  it('has zero Chinese characters in the English dictionary and English AI prompt', () => {
    const enStrings = collectStringValues(t('en'));
    expect(enStrings.length).toBeGreaterThan(100);
    for (const [key, val] of enStrings) {
      expect(val.trim().length, `EN key "${key}" should not be empty`).toBeGreaterThan(0);
      expect(CJK_RE.test(val), `EN key "${key}" must not contain CJK: ${val}`).toBe(false);
    }

    const enPrompt = getAiPetCreatorPrompt('en');
    expect(CJK_RE.test(enPrompt), 'English AI prompt must not contain CJK').toBe(false);
  });

  it('has non-empty Chinese translations and Chinese AI prompt', () => {
    const zhStrings = collectStringValues(t('zh'));
    const enStrings = collectStringValues(t('en'));
    expect(zhStrings.length).toBe(enStrings.length);
    for (const [key, val] of zhStrings) {
      expect(val.trim().length, `ZH key "${key}" should not be empty`).toBeGreaterThan(0);
    }

    const zhPrompt = getAiPetCreatorPrompt('zh');
    expect(CJK_RE.test(zhPrompt)).toBe(true);
  });

  it('switches locale cleanly and notifies subscribers', () => {
    const seen: string[] = [];
    const unsub = onLocaleChange((loc) => seen.push(loc));

    setLocale('en');
    expect(getLocale()).toBe('en');
    expect(getLocalizedSpeciesLabel('black-cat', 'fallback', 'en')).toBe('Black Cat');
    expect(getLocalizedSpeciesLabel('calico-cat', 'fallback', 'en')).toBe('Calico Cat');
    expect(getLocalizedSpeciesLabel('golden-shaded-cat', 'fallback', 'en')).toBe('Golden Shaded Cat');
    expect(getLocalizedSpeciesLabel('brown-dog', 'fallback', 'en')).toBe('Brown Dog');
    expect(getLocalizedSpeciesLabel('pug', 'fallback', 'en')).toBe('Pug');
    expect(getLocalizedSpeciesLabel('dachshund', 'fallback', 'en')).toBe('Dachshund');
    expect(getLocalizedSpeciesLabel('golden-retriever', 'fallback', 'en')).toBe('Golden Retriever');
    expect(getLocalizedSpeciesLabel('hamster', 'fallback', 'en')).toBe('Golden Hamster');
    expect(getLocalizedSpeciesLabel('mouse', 'fallback', 'en')).toBe('Mouse');
    expect(getLocalizedSpeciesLabel('rabbit', 'fallback', 'en')).toBe('Grey Rabbit');
    expect(getLocalizedSpeciesLabel('fox', 'fallback', 'en')).toBe('Red Fox');
    expect(getLocalizedSpeciesLabel('redpanda', 'fallback', 'en')).toBe('Red Panda');
    expect(getLocalizedSpeciesLabel('crab', 'fallback', 'en')).toBe('Red Crab');
    expect(getLocalizedSpeciesLabel('mainecoon', 'fallback', 'en')).toBe('Maine Coon');
    expect(getLocalizedSpeciesLabel('siamese', 'fallback', 'en')).toBe('Siamese Cat');
    expect(getLocalizedSpeciesLabel('jumping-spider', 'fallback', 'en')).toBe('Jumping Spider');
    expect(getLocalizedSpeciesLabel('tarantula', 'fallback', 'en')).toBe('Tarantula');
    expect(getLocalizedSpeciesLabel('black-widow', 'fallback', 'en')).toBe('Black Widow');
    expect(getLocalizedSpeciesLabel('maliketh-black-blade', 'fallback', 'en')).toBe(
      'Maliketh, the Black Blade'
    );
    expect(getLocalizedClipLabel('meow', 'dog', 'en')).toBe('Bark');
    expect(getLocalizedClipLabel('purr360', 'hamster', 'en')).toBe('Wash the face');
    expect(getLocalizedClipLabel('meow', 'rabbit', 'en')).toBe('Thump');
    expect(getLocalizedClipLabel('meow', 'spider', 'en')).toBe('Tap');

    setLocale('zh');
    expect(getLocale()).toBe('zh');
    expect(getLocalizedSpeciesLabel('black-cat', 'fallback', 'zh')).toBe('黑猫');
    expect(getLocalizedSpeciesLabel('calico-cat', 'fallback', 'zh')).toBe('三花猫');
    expect(getLocalizedSpeciesLabel('golden-shaded-cat', 'fallback', 'zh')).toBe('金渐层');
    expect(getLocalizedSpeciesLabel('mainecoon', 'fallback', 'zh')).toBe('缅因猫');
    expect(getLocalizedSpeciesLabel('siamese', 'fallback', 'zh')).toBe('暹罗猫');
    expect(getLocalizedSpeciesLabel('fox', 'fallback', 'zh')).toBe('红狐狸');
    expect(getLocalizedSpeciesLabel('redpanda', 'fallback', 'zh')).toBe('小熊猫');
    expect(getLocalizedSpeciesLabel('crab', 'fallback', 'zh')).toBe('红螃蟹');
    expect(getLocalizedSpeciesLabel('jumping-spider', 'fallback', 'zh')).toBe('跳蛛');
    expect(getLocalizedSpeciesLabel('mouse', 'fallback', 'zh')).toBe('小鼠');
    expect(getLocalizedSpeciesLabel('brown-dog', 'fallback', 'zh')).toBe('棕毛小狗');
    expect(getLocalizedSpeciesLabel('rabbit', 'fallback', 'zh')).toBe('灰毛兔');
    expect(getLocalizedSpeciesLabel('maliketh-black-blade', 'fallback', 'zh')).toBe(
      '玛利喀斯 · 黑剑大狗狗'
    );
    expect(getLocalizedClipLabel('meow', 'dog', 'zh')).toBe('汪叫');
    expect(getLocalizedClipLabel('purr360', 'hamster', 'zh')).toBe('搓脸洗脸');
    expect(getLocalizedClipLabel('meow', 'rabbit', 'zh')).toBe('跺脚');

    unsub();
    expect(seen.length).toBeGreaterThanOrEqual(1);
  });
});
