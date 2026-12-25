import { ContextSearchSession, type SearchState } from './search-session';
import type { ContextClient } from './context-client';
import type { TabsStateSnapshot } from '../../../shared/ipc-contracts';
import { MAX_QUERY_LENGTH, type ContextMap } from '../../../shared/context-contracts';
import { isAllowedNavigationUrl } from '../../../main/browser/url';
import { MAX_MAP_HISTORY, MAX_SOURCE_FILTER_LENGTH, filterNodes, filterSources } from './map-model';

export const MAX_RECENT_MAPS = 40;

export type SourceOpenResult = 'opened' | 'preview' | 'unavailable' | 'invalid' | 'failed';
export interface WorkspaceCapabilities {
  derive?: boolean;
  canDeriveMap?: (mapId: string) => boolean;
  openSource?: (url: string) => Promise<SourceOpenResult>;
}

interface MapViewState {
  selectedNodeId: string | null;
  sourceFilter: string;
  nodeFilter: string;
}
interface HistoryEntry extends MapViewState {
  map: ContextMap;
  query: string;
}
type LastOperation = { kind: 'run' } | { kind: 'derive'; mapId: string; nodeId: string };

export interface WorkspaceState extends MapViewState {
  tabId: string | null;
  query: string;
  search: SearchState;
  available: boolean;
  canDerive: boolean;
  canGoBack: boolean;
  canOpenSource: boolean;
  canRetry: boolean;
}

interface TabWorkspace extends MapViewState {
  query: string;
  session: ContextSearchSession;
  history: HistoryEntry[];
  lastOperation: LastOperation | null;
  restoring: boolean;
}

/** Renderer-only state. Each open tab owns its draft, map exploration and search lifecycle. */
export class ContextWorkspaceController {
  private readonly sessions = new Map<string, TabWorkspace>();
  private activeTabId: string | null = null;
  private readonly recentMaps = new Map<string, ContextMap>();
  private disposed = false;

  constructor(
    private readonly client: ContextClient,
    private readonly available: boolean,
    private readonly onChange: (state: WorkspaceState) => void,
    private readonly capabilities: WorkspaceCapabilities = {},
  ) {}

  public getState(): WorkspaceState {
    const workspace = this.activeWorkspace();
    return {
      tabId: this.activeTabId,
      query: workspace?.query ?? '',
      search: workspace?.session.getState() ?? { status: 'idle' },
      available: this.available,
      selectedNodeId: workspace?.selectedNodeId ?? null,
      sourceFilter: workspace?.sourceFilter ?? '',
      nodeFilter: workspace?.nodeFilter ?? '',
      canDerive: this.canDerive(workspace),
      canGoBack: Boolean(workspace?.history.length) && !this.isBusy(workspace),
      canOpenSource: Boolean(this.capabilities.openSource),
      canRetry: Boolean(
        workspace &&
        this.available &&
        (workspace.lastOperation?.kind === 'derive'
          ? this.capabilities.derive
          : workspace.query.trim()),
      ),
    };
  }

  public syncTabs(snapshot: {
    tabs: Pick<TabsStateSnapshot['tabs'][number], 'id'>[];
    activeTabId: string | null;
  }): void {
    const ids = new Set(snapshot.tabs.map((tab) => tab.id));
    for (const [id, workspace] of this.sessions) {
      if (!ids.has(id)) {
        workspace.session.dispose();
        this.sessions.delete(id);
      }
    }
    const nextActive =
      snapshot.activeTabId && ids.has(snapshot.activeTabId) ? snapshot.activeTabId : null;
    if (nextActive === this.activeTabId) return;
    this.activeTabId = nextActive;
    if (nextActive && !this.sessions.has(nextActive)) {
      this.sessions.set(nextActive, {
        query: '',
        selectedNodeId: null,
        sourceFilter: '',
        nodeFilter: '',
        history: [],
        lastOperation: null,
        restoring: false,
        session: new ContextSearchSession(nextActive, this.client, (state) => {
          const workspace = this.sessions.get(nextActive);
          if (!workspace) return;
          if (state.status === 'success' && !workspace.restoring) {
            this.rememberMap(state.map);
            workspace.selectedNodeId = null;
            workspace.sourceFilter = '';
            workspace.nodeFilter = '';
            if (workspace.lastOperation?.kind === 'derive') workspace.query = state.map.query;
          }
          if (this.activeTabId === nextActive) this.publish();
        }),
      });
    }
    this.publish();
  }

  /** Bounded history, hydrated from main-process SQLite when available. */
  public getRecentMaps(): readonly ContextMap[] {
    return [...this.recentMaps.values()].reverse();
  }

  public async loadHistory(): Promise<'loaded' | 'session' | 'failed'> {
    if (!this.client.listHistory) return 'session';
    const result = await this.client.listHistory();
    if (this.disposed || !result.ok) return 'failed';
    // Preserve searches finished while the history request was in progress.
    const live = [...this.recentMaps.values()];
    this.recentMaps.clear();
    for (const map of [...result.data].reverse()) this.rememberMap(map);
    for (const map of live) this.rememberMap(map);
    this.publish();
    return 'loaded';
  }

  public reopenRecentMap(mapId: string, nodeId?: string): boolean {
    const workspace = this.activeWorkspace();
    const map = this.recentMaps.get(mapId);
    if (
      !workspace ||
      !map ||
      this.isBusy(workspace) ||
      (nodeId !== undefined && !map.nodes.some((node) => node.id === nodeId))
    )
      return false;
    workspace.query = map.query;
    workspace.history = [];
    workspace.selectedNodeId = nodeId ?? null;
    workspace.sourceFilter = '';
    workspace.nodeFilter = '';
    workspace.lastOperation = null;
    workspace.restoring = true;
    this.rememberMap(map);
    workspace.session.restore(map);
    workspace.restoring = false;
    return true;
  }

  private rememberMap(map: ContextMap): void {
    this.recentMaps.delete(map.id);
    this.recentMaps.set(map.id, map);
    while (this.recentMaps.size > MAX_RECENT_MAPS) {
      const first = this.recentMaps.keys().next().value;
      if (first === undefined) break;
      this.recentMaps.delete(first);
    }
  }

  public setQuery(query: string): void {
    const workspace = this.activeWorkspace();
    if (!workspace) return;
    const limited = query.slice(0, MAX_QUERY_LENGTH);
    if (workspace.query !== limited) {
      workspace.query = limited;
      this.publish();
    }
  }

  public run(): Promise<void> {
    const workspace = this.activeWorkspace();
    if (!workspace || !this.available || !workspace.query.trim()) {
      return Promise.resolve();
    }
    workspace.history = [];
    workspace.lastOperation = { kind: 'run' };
    workspace.selectedNodeId = null;
    workspace.sourceFilter = '';
    workspace.nodeFilter = '';
    return workspace.session.run(workspace.query);
  }

  public selectNode(mapId: string, nodeId: string | null): void {
    const workspace = this.activeWorkspace();
    const map = this.currentMap(workspace);
    if (
      !workspace ||
      map?.id !== mapId ||
      (nodeId !== null && !filterNodes(map, workspace.nodeFilter).some((n) => n.id === nodeId))
    )
      return;
    if (workspace.selectedNodeId !== nodeId) {
      workspace.selectedNodeId = nodeId;
      this.publish();
    }
  }

  public setNodeFilter(mapId: string, filter: string): void {
    const workspace = this.activeWorkspace();
    const map = this.currentMap(workspace);
    if (!workspace || map?.id !== mapId) return;
    const limited = filter.slice(0, MAX_SOURCE_FILTER_LENGTH);
    if (workspace.nodeFilter === limited) return;
    workspace.nodeFilter = limited;
    if (
      workspace.selectedNodeId &&
      !filterNodes(map, limited).some((node) => node.id === workspace.selectedNodeId)
    ) {
      workspace.selectedNodeId = null;
    }
    this.publish();
  }

  public setSourceFilter(mapId: string, filter: string): void {
    const workspace = this.activeWorkspace();
    if (!workspace || this.currentMap(workspace)?.id !== mapId) return;
    const limited = filter.slice(0, MAX_SOURCE_FILTER_LENGTH);
    if (workspace.sourceFilter !== limited) {
      workspace.sourceFilter = limited;
      this.publish();
    }
  }

  public derive(mapId: string, nodeId: string): Promise<void> {
    const workspace = this.activeWorkspace();
    const map = this.currentMap(workspace);
    if (
      !workspace ||
      !map ||
      map.id !== mapId ||
      !this.canDerive(workspace) ||
      !filterNodes(map, workspace.nodeFilter).some((n) => n.id === nodeId)
    ) {
      return Promise.resolve();
    }
    workspace.history.push({
      map,
      query: workspace.query,
      selectedNodeId: nodeId,
      sourceFilter: workspace.sourceFilter,
      nodeFilter: workspace.nodeFilter,
    });
    workspace.lastOperation = { kind: 'derive', mapId, nodeId };
    return workspace.session.derive(mapId, nodeId);
  }

  public retry(): Promise<void> {
    const workspace = this.activeWorkspace();
    if (!workspace || workspace.session.getState().status !== 'error' || !this.available)
      return Promise.resolve();
    const op = workspace.lastOperation;
    if (op?.kind === 'derive')
      return this.capabilities.derive
        ? workspace.session.derive(op.mapId, op.nodeId)
        : Promise.resolve();
    return this.run();
  }

  public goBack(): void {
    const workspace = this.activeWorkspace();
    if (!workspace || this.isBusy(workspace)) return;
    const previous = workspace.history.pop();
    if (!previous) return;
    workspace.query = previous.query;
    workspace.selectedNodeId = previous.selectedNodeId;
    workspace.sourceFilter = previous.sourceFilter;
    workspace.nodeFilter = previous.nodeFilter;
    workspace.lastOperation = null;
    workspace.restoring = true;
    workspace.session.restore(previous.map);
    workspace.restoring = false;
  }

  public async openSource(mapId: string, sourceId: string): Promise<SourceOpenResult> {
    const workspace = this.activeWorkspace();
    const map = this.currentMap(workspace);
    if (!workspace || map?.id !== mapId) return 'invalid';
    const source = filterSources(map, workspace.selectedNodeId, workspace.sourceFilter).find(
      (item) => item.id === sourceId,
    );
    if (!source || !isAllowedNavigationUrl(source.url)) return 'invalid';
    if (!this.capabilities.openSource) return 'unavailable';
    try {
      return await this.capabilities.openSource(new URL(source.url).toString());
    } catch {
      return 'failed';
    }
  }

  public cancel(): Promise<void> {
    return this.activeWorkspace()?.session.cancel() ?? Promise.resolve();
  }

  public dispose(): void {
    this.disposed = true;
    this.activeTabId = null;
    for (const { session } of this.sessions.values()) session.dispose();
    this.sessions.clear();
    this.recentMaps.clear();
  }

  private canDerive(workspace: TabWorkspace | undefined): boolean {
    const map = this.currentMap(workspace);
    return Boolean(
      map &&
      workspace &&
      this.available &&
      this.capabilities.derive &&
      workspace.history.length < MAX_MAP_HISTORY &&
      (this.capabilities.canDeriveMap?.(map.id) ?? true),
    );
  }

  private currentMap(workspace: TabWorkspace | undefined): ContextMap | null {
    const state = workspace?.session.getState();
    return state?.status === 'success' ? state.map : null;
  }

  private isBusy(workspace: TabWorkspace | undefined): boolean {
    const status = workspace?.session.getState().status;
    return status === 'loading' || status === 'cancelling';
  }

  private activeWorkspace(): TabWorkspace | undefined {
    return this.activeTabId === null ? undefined : this.sessions.get(this.activeTabId);
  }

  private publish(): void {
    this.onChange(this.getState());
  }
}
