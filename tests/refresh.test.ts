import { describe, expect, it, vi } from 'vitest';
import { createDeterministicTestEngine } from '../src/main/context-engine';
import type { ContextClient } from '../src/renderer/src/context/context-client';
import { ContextWorkspaceController } from '../src/renderer/src/context/workspace-controller';
import { validateSearchRunRequest } from '../src/shared/context-contracts';

describe('searching again', () => {
  const scope = { tabId: 'tab_1', requestId: 'req_1' };

  it('accepts only a boolean flag', () => {
    const request = { ...scope, query: 'Jaguar' };
    expect(validateSearchRunRequest({ ...request, fresh: true })).toMatchObject({
      value: { fresh: true },
    });
    expect(validateSearchRunRequest(request)).toEqual({ ok: true, value: request });
    expect(validateSearchRunRequest({ ...request, fresh: 'yes' }).ok).toBe(false);
  });

  it('skips the cache only when asked and then answers from the new results', async () => {
    const engine = createDeterministicTestEngine();
    const run = async (id: string, fresh?: boolean) => {
      const result = await engine.run({
        tabId: 'tab_1',
        requestId: id,
        query: 'Jaguar',
        ...(fresh ? { fresh } : {}),
      });
      if (!result.ok) throw new Error('map expected');
      return result.data;
    };
    const first = await run('req_1');
    expect((await run('req_2')).id).toBe(first.id);
    const again = await run('req_3', true);
    expect(again).toMatchObject({ cached: false });
    expect(again.id).not.toBe(first.id);
    expect((await run('req_4')).id).toBe(again.id);
  });

  it('refreshes the shown map, retries without the cache and can go back', async () => {
    const engine = createDeterministicTestEngine();
    let offline = false;
    const run = vi.fn((request: Parameters<typeof engine.run>[0]) =>
      offline
        ? Promise.resolve({
            ok: false as const,
            error: { code: 'OFFLINE' as const, message: '', retryable: true, traceId: 't' },
          })
        : engine.run(request),
    );
    const client = { run, cancel: vi.fn() } as unknown as ContextClient;
    const controller = new ContextWorkspaceController(client, true, () => {});
    controller.syncTabs({ tabs: [{ id: 'tab_1' }], activeTabId: 'tab_1' });
    expect(controller.canRefresh()).toBe(false);
    controller.setQuery('Jaguar');
    await controller.run();
    const shown = () => {
      const { search } = controller.getState();
      return search.status === 'success' ? search.map.id : search.status;
    };
    const first = shown();
    offline = true;
    controller.setQuery('taslak');
    await controller.refresh();
    expect(run).toHaveBeenLastCalledWith(expect.objectContaining({ query: 'Jaguar', fresh: true }));
    expect(shown()).toBe('error');
    offline = false;
    await controller.retry();
    expect(run).toHaveBeenLastCalledWith(expect.objectContaining({ fresh: true }));
    expect(shown()).not.toBe(first);
    controller.goBack();
    expect(shown()).toBe(first);
  });
});
