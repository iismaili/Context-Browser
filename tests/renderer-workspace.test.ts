import { describe, expect, it, vi } from 'vitest';
import { createDeterministicTestEngine } from '../src/main/context-engine';
import { createContextClient } from '../src/renderer/src/context/context-client';
import {
  ContextWorkspaceController,
  type WorkspaceState,
} from '../src/renderer/src/context/workspace-controller';

const TAB_A = 'tab_11111111-2222-3333-4444-555555555555';
const TAB_B = 'tab_99999999-8888-7777-6666-555555555555';
const tabs = [{ id: TAB_A }, { id: TAB_B }];

function fixture(available = true) {
  const engine = createDeterministicTestEngine();
  const run = vi.fn(engine.run.bind(engine));
  const cancel = vi.fn(engine.cancel.bind(engine));
  const client = createContextClient({ search: { run, cancel } });
  const states: WorkspaceState[] = [];
  const workspace = new ContextWorkspaceController(client, available, (state) =>
    states.push(state),
  );
  return { workspace, states, run, cancel };
}

describe('R02 context workspace tabs and render state', () => {
  it('keeps a draft and completed result isolated per browser tab', async () => {
    const { workspace } = fixture();
    workspace.syncTabs({ tabs, activeTabId: TAB_A });
    workspace.setQuery('Jaguar');
    await workspace.run();
    workspace.syncTabs({ tabs, activeTabId: TAB_B });
    expect(workspace.getState()).toMatchObject({
      tabId: TAB_B,
      query: '',
      search: { status: 'idle' },
    });
    workspace.setQuery('Python');
    await workspace.run();
    workspace.syncTabs({ tabs, activeTabId: TAB_A });
    expect(workspace.getState()).toMatchObject({
      tabId: TAB_A,
      query: 'Jaguar',
      search: { status: 'success', map: { query: 'Jaguar' } },
    });
    workspace.syncTabs({ tabs, activeTabId: TAB_B });
    expect(workspace.getState()).toMatchObject({
      tabId: TAB_B,
      query: 'Python',
      search: { status: 'success', map: { query: 'Python' } },
    });
  });

  it('does not invoke the engine without an active tab, connection or meaningful query', async () => {
    const offline = fixture(false);
    offline.workspace.syncTabs({ tabs, activeTabId: TAB_A });
    offline.workspace.setQuery('Jaguar');
    await offline.workspace.run();
    expect(offline.run).not.toHaveBeenCalled();

    const online = fixture();
    online.workspace.setQuery('ignored');
    await online.workspace.run();
    online.workspace.syncTabs({ tabs, activeTabId: TAB_A });
    online.workspace.setQuery(' \t ');
    await online.workspace.run();
    expect(online.run).not.toHaveBeenCalled();
  });

  it('cancels an active request when the owning browser tab closes', async () => {
    const { workspace, cancel } = fixture();
    workspace.syncTabs({ tabs, activeTabId: TAB_A });
    workspace.setQuery('__slow__');
    const pending = workspace.run();
    workspace.syncTabs({ tabs: [{ id: TAB_B }], activeTabId: TAB_B });
    await pending;
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(workspace.getState()).toMatchObject({ tabId: TAB_B, search: { status: 'idle' } });
    workspace.syncTabs({ tabs, activeTabId: TAB_A });
    expect(workspace.getState().query).toBe('');
  });

  it('does not re-publish on unrelated native tab updates or background search completion', async () => {
    const { workspace, states } = fixture();
    workspace.syncTabs({ tabs, activeTabId: TAB_A });
    workspace.setQuery('__slow__');
    const pending = workspace.run();
    workspace.syncTabs({ tabs, activeTabId: TAB_B });
    const count = states.length;
    workspace.syncTabs({ tabs, activeTabId: TAB_B });
    await pending;
    expect(states).toHaveLength(count);
    workspace.syncTabs({ tabs, activeTabId: TAB_A });
    expect(workspace.getState().search.status).toBe('success');
  });

  it('caps the query length, preserves it in failure state, and permits retry', async () => {
    const { workspace, run } = fixture();
    workspace.syncTabs({ tabs, activeTabId: TAB_A });
    workspace.setQuery('a'.repeat(501));
    expect(workspace.getState().query).toHaveLength(500);
    workspace.setQuery('__error_timeout__');
    await workspace.run();
    expect(workspace.getState()).toMatchObject({
      query: '__error_timeout__',
      search: { status: 'error', error: { code: 'TIMEOUT', retryable: true } },
    });
    await workspace.run();
    expect(run).toHaveBeenCalledTimes(2);
    workspace.setQuery('Jaguar');
    await workspace.run();
    expect(workspace.getState().search.status).toBe('success');
  });

  it('cancels search on request and disposes all tab sessions without late updates', async () => {
    const { workspace, states, cancel } = fixture();
    workspace.syncTabs({ tabs, activeTabId: TAB_A });
    workspace.setQuery('__slow__');
    const first = workspace.run();
    await workspace.cancel();
    await first;
    expect(workspace.getState().search).toMatchObject({ status: 'cancelled', acknowledged: true });
    const second = workspace.run();
    workspace.dispose();
    const count = states.length;
    await second;
    expect(states).toHaveLength(count);
    expect(workspace.getState()).toMatchObject({
      tabId: null,
      query: '',
      search: { status: 'idle' },
    });
    expect(cancel).toHaveBeenCalledTimes(2);
  });
});
