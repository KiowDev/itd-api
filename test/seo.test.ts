import type { HeadConfig, PageData } from 'vitepress';
import { describe, expect, it } from 'vitest';
import { applySeo, canonicalUrl, pageTitle } from '../guides/web/seo';

const site = { title: 'itd-api', lang: 'ru-RU', description: 'Общее описание', head: [] };
const page = (relativePath: string, title = 'Пример'): PageData => ({
  relativePath,
  filePath: relativePath,
  title,
  description: '',
  headers: [],
  frontmatter: {},
});

function jsonLd(data: PageData): string {
  applySeo(data, site);
  const head: HeadConfig[] = data.frontmatter.head;
  const scripts = head.filter(
    ([tag, attrs]) => tag === 'script' && attrs.type === 'application/ld+json',
  );
  expect(scripts).toHaveLength(1);
  const json = scripts[0]?.[2];
  if (!json) throw new Error(`Нет JSON-LD для ${data.relativePath}`);
  return json;
}

describe('метаданные документации', () => {
  it.each([
    ['index.md', ''],
    ['guides/index.md', 'guides/'],
    ['reference/client.md', 'reference/client'],
    ['api/generated/core/index.md', 'api/generated/core/'],
    ['api/generated/core/classes/ItdClient.md', 'api/generated/core/classes/ItdClient'],
    ['пример.md', '%D0%BF%D1%80%D0%B8%D0%BC%D0%B5%D1%80'],
    ['%D0%BF%D1%80%D0%B8%D0%BC%D0%B5%D1%80.md', '%D0%BF%D1%80%D0%B8%D0%BC%D0%B5%D1%80'],
  ])('сохраняет публичный путь %s', (source, path) => {
    expect(canonicalUrl(source)).toBe(`https://kiowdev.github.io/itd-api/${path}`);
  });

  it('согласует OG с titleTemplate VitePress', () => {
    const data = page('index.md', 'itd-api');
    expect(pageTitle(data, site)).toBe('itd-api');
    data.title = 'Пример';
    expect(pageTitle(data, site)).toBe('Пример | itd-api');
    data.titleTemplate = false;
    expect(pageTitle(data, site)).toBe('Пример');
    data.titleTemplate = ':title — справочник';
    expect(pageTitle(data, site)).toBe('Пример — справочник');
    data.titleTemplate = 'SDK';
    expect(pageTitle(data, site)).toBe('Пример | SDK');
  });

  it('сохраняет ручные метаданные и не накапливает теги', () => {
    const data = page('quickstart/index.md');
    data.frontmatter.description = 'Ручное описание';
    data.frontmatter.head = [['meta', { property: 'og:title', content: 'Ручной OG' }]];
    applySeo(data, site);
    const first = structuredClone(data.frontmatter.head);
    applySeo(data, site);
    expect(data.frontmatter.head).toEqual(first);
    expect(data.description).toBe('Ручное описание');
    expect(data.frontmatter.head).toContainEqual([
      'meta',
      { property: 'og:title', content: 'Ручной OG' },
    ]);
    const globalSite = {
      ...site,
      head: [
        ['meta', { property: 'og:image', content: 'https://example.com/card.png' }],
      ] as HeadConfig[],
    };
    const other = page('reference/index.md');
    applySeo(other, globalSite);
    expect(other.frontmatter.head.some((tag: HeadConfig) => tag[1].property === 'og:image')).toBe(
      false,
    );
  });

  it('указывает пакет TypeDoc и пропускает 404', () => {
    const core = page('api/generated/core/classes/ItdClient.md', 'Class: ItdClient');
    const cache = page('api/generated/cache/interfaces/Options.md', 'Interface: Options');
    applySeo(core, site);
    applySeo(cache, site);
    expect(core.description).toContain('ItdClient — класс itd-api');
    expect(cache.description).toContain('Options — интерфейс @itd-api/cache');
    const missing = page('404.md');
    applySeo(missing, site);
    expect(missing.frontmatter.head).toBeUndefined();
  });

  it('описывает сайт на главной и оглавление в разделе', () => {
    const home = JSON.parse(jsonLd(page('index.md')));
    expect(home).toMatchObject({
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: site.title,
      url: canonicalUrl('index.md'),
      inLanguage: site.lang,
    });
    expect(home.breadcrumb).toBeUndefined();
    const section = JSON.parse(jsonLd(page('reference/index.md')));
    expect(section['@type']).toBe('CollectionPage');
    expect(section.breadcrumb.itemListElement).toHaveLength(2);
    expect(section.mainEntity).toBeUndefined();
  });

  it.each([
    ['quickstart/index.md', ['guides/index.md']],
    ['reference/itd-events/yatz.md', ['reference/index.md']],
    ['packages/testing/server.md', ['packages/index.md', 'packages/testing.md']],
    ['api/generated/core/classes/ItdClient.md', ['api/index.md', 'api/generated/core/index.md']],
  ] as const)('строит навигацию для %s', (path, parents) => {
    const data = page(path);
    const schema = JSON.parse(jsonLd(data));
    expect(schema.mainEntity).toEqual({ '@type': 'TechArticle', headline: data.title });
    expect(schema.description).toBe(data.description);
    expect(schema.breadcrumb.itemListElement).toEqual(
      ['index.md', ...parents, path].map((source, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name: expect.any(String),
        item: canonicalUrl(source),
      })),
    );
  });

  it('экранирует HTML в JSON-LD и сохраняет ручную разметку', () => {
    const data = page('reference/client.md', '</script><script>');
    const json = jsonLd(data);
    expect(json).not.toContain('<');
    expect(JSON.parse(json).name).toBe(data.title);
    data.frontmatter.head = [['script', { type: 'application/ld+json' }, '{}']];
    expect(jsonLd(data)).toBe('{}');
  });
});
