import { describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { DownloadTracker } from '../src/main/browser/downloads';
import { createIconLoader } from '../src/main/browser/site-icon';
import { suggest, type Suggestion } from '../src/renderer/src/context/omnibox-suggestions';
import { buildReport, reportFileName } from '../src/shared/report';
import type { ContextMap } from '../src/shared/context-contracts';

describe('address suggestions', () => {
  const entries: Suggestion[] = [
    { kind: 'tab', target: 'tab_1', label: 'Bartın Haber', detail: 'https://haber.example/' },
    { kind: 'bookmark', target: 'x', label: 'Bartın Haber', detail: 'https://haber.example/' },
    { kind: 'bookmark', target: 'y', label: 'Işık', detail: 'https://www.isik.example/' },
    { kind: 'search', target: 'map_1', label: 'ne yenir bartında', detail: '' },
  ];
  it('folds Turkish letters, needs every word and hides duplicates', () => {
    expect(suggest('  ', entries)).toEqual([]);
    expect(suggest('bartin', entries).map((item) => item.target)).toEqual(['tab_1', 'map_1']);
    expect(suggest('ISIK', entries).map((item) => item.target)).toEqual(['y']);
    expect(suggest('isik.ex', entries).map((item) => item.target)).toEqual(['y']);
    expect(suggest('bartın yenir', entries).map((item) => item.target)).toEqual(['map_1']);
    expect(suggest('bartın yok', entries)).toEqual([]);
  });
});

describe('research report', () => {
  const map = {
    query: '<b>yemek</b>',
    results: [
      {
        id: 's1',
        title: 'A <img src=x>',
        url: 'https://www.a.example/?a="1"',
        snippet: '<script>',
      },
      { id: 's2', title: 'Kötü', url: 'javascript:alert(1)', snippet: '' },
    ],
    nodes: [{ id: 'n1', label: 'Yemek', resultIds: ['s1', 's2', 'missing'] }],
  } as unknown as ContextMap;

  it('escapes website text and never links to a script', () => {
    const html = buildReport(
      map,
      () => [{ label: 'Pumpum <i>', quote: 'Q & A', sourceIds: ['s1'] }],
      new Date(0),
    );
    expect(html).not.toMatch(/<script|<img|<i>|javascript:/);
    expect(html).toContain('Pumpum &lt;i&gt;');
    expect(html).toContain('Q &amp; A');
    expect(html).toContain('href="https://www.a.example/?a=&quot;1&quot;"');
    expect(html).toContain('1 cevap');
    expect(buildReport(map, () => [], new Date(0))).not.toContain('yapay zekâ');
  });

  it('makes a safe file name', () => {
    expect(reportFileName('../bartında: ne/yenir?')).toBe('bartında ne yenir.pdf');
    expect(reportFileName('???')).toBe('arastirma.pdf');
  });
});

describe('downloads', () => {
  class Item extends EventEmitter {
    path = '';
    received = 0;
    cancel = vi.fn();
    getFilename = () => 'a.pdf';
    getSavePath = () => this.path;
    getReceivedBytes = () => this.received;
    getTotalBytes = () => 100;
  }
  const setup = () => {
    const reveal = vi.fn();
    const tracker = new DownloadTracker(reveal);
    const item = new Item();
    tracker.add(item);
    return { reveal, tracker, item };
  };

  it('appears after the place is chosen and can be shown when complete', () => {
    const { reveal, tracker, item } = setup();
    item.emit('updated', {}, 'progressing');
    expect(tracker.list()).toEqual([]);
    item.path = '/home/x/b.pdf';
    item.received = 40;
    item.emit('updated', {}, 'progressing');
    const [shown] = tracker.list();
    expect(shown).toMatchObject({ name: 'b.pdf', state: 'progressing', received: 40, total: 100 });
    expect(JSON.stringify(shown)).not.toContain('/home');
    expect(tracker.act(shown!.id, 'reveal')).toBe(false);
    item.emit('done', {}, 'completed');
    expect(tracker.act(shown!.id, 'reveal')).toBe(true);
    expect(reveal).toHaveBeenCalledWith('/home/x/b.pdf');
    expect(tracker.act(shown!.id, 'dismiss')).toBe(true);
    expect(item.cancel).not.toHaveBeenCalled();
    expect(tracker.list()).toEqual([]);
  });

  it('counts what closing would lose and lists files the app saved', () => {
    const { reveal, tracker, item } = setup();
    expect(tracker.activeCount()).toBe(0);
    item.path = '/x/b.pdf';
    item.emit('updated', {}, 'progressing');
    expect(tracker.activeCount()).toBe(1);
    item.emit('done', {}, 'completed');
    tracker.addSaved('/x/sayfa.pdf', 12);
    tracker.addSaved('/x/olmadi.pdf', null);
    expect(tracker.activeCount()).toBe(0);
    const [, saved, failed] = tracker.list();
    expect([saved?.state, failed?.state]).toEqual(['completed', 'failed']);
    expect(tracker.act(saved!.id, 'reveal')).toBe(true);
    expect(reveal).toHaveBeenCalledWith('/x/sayfa.pdf');
    expect(tracker.act(failed!.id, 'dismiss')).toBe(true);
  });

  it('cancels, reports failures and forgets a refused dialog', () => {
    const { tracker, item } = setup();
    item.emit('done', {}, 'cancelled');
    expect(tracker.list()).toEqual([]);
    const second = new Item();
    second.path = '/x/c.pdf';
    tracker.add(second);
    second.emit('updated', {}, 'interrupted');
    expect(tracker.list()[0]?.state).toBe('failed');
    expect(tracker.act(tracker.list()[0]!.id, 'cancel')).toBe(true);
    expect(second.cancel).toHaveBeenCalled();
    second.emit('done', {}, 'cancelled');
    expect(tracker.act('download_9', 'cancel')).toBe(false);
  });
});

describe('site icons', () => {
  const image = (body: BodyInit, type = 'image/png') =>
    Promise.resolve(new Response(body, { headers: { 'content-type': type } }));

  it('accepts bounded images once and refuses everything else', async () => {
    const fetchIcon = vi.fn((url: string) => {
      if (url.endsWith('/big')) return image('x'.repeat(40 * 1024));
      if (url.endsWith('/html')) return image('<p>', 'text/html');
      if (url.endsWith('/down')) return Promise.reject(new Error('offline'));
      return image('png');
    });
    const load = createIconLoader(fetchIcon);
    expect(await load('https://a.example/ok')).toBe('data:image/png;base64,cG5n');
    await load('https://a.example/ok');
    expect(fetchIcon).toHaveBeenCalledTimes(1);
    for (const bad of ['big', 'html', 'down'])
      expect(await load(`https://a.example/${bad}`)).toBeNull();
    fetchIcon.mockClear();
    expect(await load('file:///etc/passwd')).toBeNull();
    expect(await load('data:image/png;base64,AAAA')).toBeNull();
    expect(fetchIcon).not.toHaveBeenCalled();
  });
});
