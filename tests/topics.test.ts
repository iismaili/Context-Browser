import { describe, expect, it } from 'vitest';
import { TfIdfContextClusterer } from '../src/main/context-engine/clustering';
import { groupByTopic, shortTitle } from '../src/main/context-engine/topics';
import type { ContextMap, Source } from '../src/shared/context-contracts';
import { buildNetwork } from '../src/renderer/src/context/network-model';

const food = [
  ["Bartın'da Ne Yenir?", 'https://bartindaneyenir.com/'],
  ['Bartın Nesi Meşhur? En Meşhur 15 Lezzet', 'https://a.example/1'],
  ["Bartın'ın meşhur 16 yemeği", 'https://a.example/2'],
  ['Bartın Yemekleri & Bartın Yemek Tarifi', 'https://a.example/3'],
  ['En iyi 10 Bartın Restoranları', 'https://a.example/4'],
  ['Bartın Yöresel Yemekler | 20 Eşsiz Lezzet', 'https://a.example/5'],
  ['Bartın Mutfağı', 'https://a.example/6'],
  ["Bartın'da maden ocağında patlama", 'https://a.example/gundem/7'],
  ['Bartın (il) - Vikipedi', 'https://tr.wikipedia.org/wiki/Bartin'],
].map(([title = '', url = ''], index): Source => ({ id: `src_${index}`, title, url, snippet: '' }));

describe('topic grouping', () => {
  it('names groups after what the pages offer and covers every page once', async () => {
    const nodes = await new TfIdfContextClusterer().cluster('bartında ne yenir', food);
    const labelOf = (id: string) => nodes.find((node) => node.resultIds.includes(id))?.label;
    expect(labelOf('src_1')).toBe('Neyi meşhur');
    expect(labelOf('src_2')).toBe('Neyi meşhur');
    expect(labelOf('src_3')).toBe('Yemek tarifleri');
    expect(labelOf('src_4')).toBe('Restoranlar ve mekânlar');
    expect(labelOf('src_5')).toBe('Yöresel mutfak');
    expect(labelOf('src_7')).toBe('Haberler');
    expect(labelOf('src_8')).toBe('Ansiklopedi');
    expect(nodes.at(-1)).toMatchObject({ label: 'Diğer sonuçlar', resultIds: ['src_0'] });
    expect(nodes.flatMap((node) => node.resultIds).sort()).toEqual(food.map((s) => s.id).sort());
  });

  it('ignores words of the query, which every page repeats', () => {
    const pages = [
      { title: 'Python kursu: ücretsiz', url: 'https://a.example/' },
      { title: 'Python kursu fiyatları', url: 'https://b.example/' },
    ];
    expect(groupByTopic('python kursu', pages, 8)).toEqual({
      groups: [{ label: 'Fiyatlar ve satış', members: [1] }],
      rest: [0],
    });
  });

  it('respects the group limit without losing pages', () => {
    const { groups, rest } = groupByTopic('bartında ne yenir', food, 4);
    expect(groups.length + (rest.length > 0 ? 1 : 0)).toBeLessThanOrEqual(4);
    expect([...groups.flatMap((group) => group.members), ...rest].sort()).toEqual(
      food.map((_, index) => index),
    );
  });

  it('shortens titles at a word boundary', () => {
    expect(shortTitle('SQLite WAL Mode | Example')).toBe('SQLite WAL Mode');
    expect(shortTitle('a'.repeat(5) + ' ' + 'b'.repeat(60)).length).toBeLessThanOrEqual(43);
  });

  it('gives every source title a row of its own in the graph', async () => {
    const results = Array.from({ length: 20 }, (_, i): Source => {
      const base = food[i % food.length]!;
      return { ...base, id: `src_${i}` };
    });
    const nodes = await new TfIdfContextClusterer().cluster('bartında ne yenir', results);
    const map = { query: 'bartında ne yenir', nodes, results } as unknown as ContextMap;
    const sources = buildNetwork(map).vertices.filter((vertex) => vertex.kind === 'source');
    expect(sources).toHaveLength(20);
    for (const side of [sources.filter((v) => v.x < 500), sources.filter((v) => v.x > 500)]) {
      const rows = side.map((v) => v.y).sort((a, b) => a - b);
      rows.slice(1).forEach((y, i) => expect(y - rows[i]!).toBeGreaterThanOrEqual(28));
    }
  });
});
