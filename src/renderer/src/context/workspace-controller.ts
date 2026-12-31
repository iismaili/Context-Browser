import { comparisonAsTable } from '../../../shared/comparison';
import type { MapComparison } from './comparison-model';
import { ContextSearchSession, type SearchState } from './search-session';
import type { ContextClient } from './context-client';
import type { TabsStateSnapshot } from '../../../shared/ipc-contracts';
import {
  MAX_QUERY_LENGTH,
  type ContextMap,
  type Outcome,
  type Source,
} from '../../../shared/context-contracts';
import type { HistoryDeleteResult } from '../../../shared/context-ipc';
import { isAllowedNavigationUrl } from '../../../main/browser/url';
import {
  draftKey,
  notebookAsText,
  type NotebookAddRequest,
  type NotebookDraft,
  type NotebookEntry,
} from '../../../shared/notebook';
import { buildNotebook, buildReport } from '../../../shared/report';
import {
  answerPages,
  answerQuery,
  answersAsText,
  highlightAnswers,
  mergeAnswers,
  supportingSites,
  type ReadAllState,
  type TopicAnswer,
  type TopicAnswers,
} from './answer-model';
import {
  citeSummary,
  evidenceKey,
  summaryEvidence,
  summaryItems,
  type Evidence,
  type MapSummary,
} from './summary-model';
import {
  siteOf,
  isListedSite,
  NO_SITE_PREFERENCES,
  type SetSiteRequest,
  type SitePreferences,
} from '../../../shared/site-preferences';
import {
  MAX_QUESTION_LENGTH,
  MAX_QUESTION_PAGES,
  type MapAnswer,
} from '../../../shared/map-question';
import { linkToPassage } from '../../../shared/text-fragment';
import { MAX_MAP_HISTORY, MAX_SOURCE_FILTER_LENGTH, filterNodes, filterSources } from './map-model';

export const MAX_RECENT_MAPS = 40;
const MAX_ANSWERED_CONTEXTS = 60;
const MAX_QUESTIONS_PER_MAP = 10;

export type SourceOpenResult =
  'opened' | 'beside' | 'preview' | 'unavailable' | 'invalid' | 'failed';
export interface WorkspaceCapabilities {
  derive?: boolean;
  /** Read the pages of a selected context for answers. */
  readAnswers?: boolean;
  canDeriveMap?: (mapId: string) => boolean;
  /** Open a page in a new tab, or next to the graph. */
  openSource?: (url: string, beside: boolean) => Promise<SourceOpenResult>;
  /** Give the whole window back to the research. */
  closeBeside?: () => Promise<void>;
  saveReport?: (query: string, html: string) => Promise<void>;
  saveImage?: (query: string, png: Uint8Array) => Promise<void>;
  /** Resolves to false when the clipboard refused the text. */
  copyText?: (text: string) => Promise<boolean>;
  /** Start a search in a new tab. */
  research?: (query: string) => void;
}

/** Results about another subject. They stay on the map's list and can be brought back. */
export interface LeftOutPages {
  checking: boolean;
  pages: Source[];
}

/** A question of the user to the pages of a map. */
export interface MapQuestion {
  question: string;
  status: 'reading' | 'done' | 'failed';
  answer: MapAnswer | null;
  /** Pages that were looked at. */
  pages: number;
}

/** Something found on a map that can be kept in the notebook. */
export type Finding = Omit<NotebookAddRequest, 'mapId'>;

interface MapViewState {
  selectedNodeId: string | null;
  sourceFilter: string;
  nodeFilter: string;
}
interface HistoryEntry extends MapViewState {
  map: ContextMap;
  query: string;
}
type LastOperation = ({ kind: 'run' } | { kind: 'derive'; mapId: string; nodeId: string }) & {
  fresh?: boolean;
};

interface Branch {
  status: 'loading' | 'done' | 'error';
  sources: Source[];
}
export interface WorkspaceState extends MapViewState {
  branch?: Branch | undefined;
  tabId: string | null;
  query: string;
  search: SearchState;
  available: boolean;
  canDerive: boolean;
  canGoBack: boolean;
  canOpenSource: boolean;
  canSaveReport: boolean;
  canResearch: boolean;
  canSaveImage: boolean;
  /** Some answers were found and can be copied. */
  canCopyAnswers: boolean;
  canRetry: boolean;
  /** Answers of the selected context, or null when its pages are not read. */
  answers: TopicAnswers | null;
  /** Reading of all topics, or null when pages cannot be read. */
  readAll: ReadAllState | null;
  /** Answers found on several pages of the shown map. */
  highlights: TopicAnswer[];
  /** Short cited summary of the shown map, once it was asked for. */
  summary: MapSummary | null;
  /** "new" when there is something to summarize, "again" when more was read since. */
  canSummarize: 'new' | 'again' | null;
  /** Null when results are not judged, for example without the research engine. */
  leftOut: LeftOutPages | null;
  /** Questions asked to the shown map, newest first. */
  questions: readonly MapQuestion[];
  canAsk: boolean;
  /** The table asked for on the shown map. */
  comparison: MapComparison | null;
  canCompare: boolean;
  canCopy: boolean;
  /** Kept findings, newest first; null until they were read or without a notebook. */
  notebook: readonly NotebookEntry[] | null;
  sites: SitePreferences;
  canSetSites: boolean;
  /** Pages open next to the graph instead of in a new tab. */
  split: boolean;
  canSplit: boolean;
}

interface TabWorkspace extends MapViewState {
  query: string;
  session: ContextSearchSession;
  history: HistoryEntry[];
  lastOperation: LastOperation | null;
  restoring: boolean;
  /** Set while every topic of this map is being read. */
  readAll: { mapId: string } | null;
}

/** Renderer-only state. Each open tab owns its draft, map exploration and search lifecycle. */
export class ContextWorkspaceController {
  private readonly sessions = new Map<string, TabWorkspace>();
  private readonly branches = new Map<string, Branch>();
  private activeTabId: string | null = null;
  private readonly recentMaps = new Map<string, ContextMap>();
  private readonly answers = new Map<string, TopicAnswers>();
  private readonly reads = new Map<string, Promise<void>>();
  private readonly summaries = new Map<string, MapSummary>();
  /** Hidden result ids by map; a running judgement has a promise as well. */
  private readonly leftOut = new Map<string, ReadonlySet<string>>();
  private readonly judging = new Map<string, Promise<void>>();
  private readonly questions = new Map<string, readonly MapQuestion[]>();
  private readonly comparisons = new Map<string, MapComparison>();
  private notebook: readonly NotebookEntry[] | null = null;
  private kept: ReadonlySet<string> = new Set();
  private sites: SitePreferences = NO_SITE_PREFERENCES;
  private split = false;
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
      branch: this.branches.get(`${this.currentMap(workspace)?.id}:${workspace?.selectedNodeId}`),
      query: workspace?.query ?? '',
      search: workspace?.session.getState() ?? { status: 'idle' },
      available: this.available,
      selectedNodeId: workspace?.selectedNodeId ?? null,
      sourceFilter: workspace?.sourceFilter ?? '',
      nodeFilter: workspace?.nodeFilter ?? '',
      canDerive: this.canDerive(workspace),
      canGoBack: Boolean(workspace?.history.length) && !this.isBusy(workspace),
      canOpenSource: Boolean(this.capabilities.openSource),
      canSaveReport: Boolean(this.capabilities.saveReport),
      canResearch: Boolean(this.capabilities.research),
      canSaveImage: Boolean(this.capabilities.saveImage),
      canCopyAnswers: Boolean(this.capabilities.copyText && this.copyableAnswers(workspace)),
      canRetry: Boolean(
        workspace &&
        this.available &&
        (workspace.lastOperation?.kind === 'derive'
          ? this.capabilities.derive
          : workspace.query.trim()),
      ),
      answers: this.selectedAnswers(workspace),
      ...this.overview(workspace),
      ...this.summaryState(workspace),
      leftOut: this.leftOutPages(this.currentMap(workspace)),
      questions: this.questions.get(this.currentMap(workspace)?.id ?? '') ?? [],
      canAsk: Boolean(this.client.ask && this.capabilities.readAnswers),
      comparison: this.comparisons.get(this.currentMap(workspace)?.id ?? '') ?? null,
      canCompare: Boolean(this.client.compare && this.capabilities.readAnswers),
      canCopy: Boolean(this.capabilities.copyText),
      notebook: this.notebook,
      sites: this.sites,
      canSetSites: Boolean(this.client.setSite),
      split: this.split,
      canSplit: Boolean(this.capabilities.closeBeside),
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
        readAll: null,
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
          if (state.status === 'success') void this.judge(state.map);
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

  /** Delete one stored map, or all, and close it wherever a tab still shows it. */
  public async deleteHistory(mapId: string | null): Promise<Outcome<HistoryDeleteResult> | null> {
    if (!this.client.deleteHistory) return null;
    const result = await this.client.deleteHistory({ mapId });
    if (this.disposed || !result.ok) return result;
    const deleted = (id: string): boolean => mapId === null || id === mapId;
    for (const id of [...this.recentMaps.keys()]) if (deleted(id)) this.recentMaps.delete(id);
    for (const key of this.branches.keys())
      if (deleted(key.split(':')[0]!)) this.branches.delete(key);
    for (const key of [...this.answers.keys()])
      if (deleted(key.slice(0, key.indexOf(':')))) this.answers.delete(key);
    for (const id of [...this.summaries.keys()]) if (deleted(id)) this.summaries.delete(id);
    for (const id of [...this.leftOut.keys()]) if (deleted(id)) this.leftOut.delete(id);
    for (const id of [...this.questions.keys()]) if (deleted(id)) this.questions.delete(id);
    for (const id of [...this.comparisons.keys()]) if (deleted(id)) this.comparisons.delete(id);
    for (const workspace of this.sessions.values()) {
      workspace.history = workspace.history.filter((entry) => !deleted(entry.map.id));
      const shown = this.currentMap(workspace);
      if (!shown || !deleted(shown.id)) continue;
      workspace.query = '';
      workspace.selectedNodeId = null;
      workspace.sourceFilter = '';
      workspace.nodeFilter = '';
      workspace.lastOperation = null;
      workspace.session.clear();
    }
    this.publish();
    return result;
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

  private leftOutPages(map: ContextMap | null): LeftOutPages | null {
    if (!map) return null;
    const checking = this.judging.has(map.id);
    const off = this.leftOut.get(map.id);
    if (!checking && !off?.size) return null;
    return { checking, pages: map.results.filter(({ id }) => off?.has(id)) };
  }

  /** The map without results about another subject. Topics keep their ids. */
  private relevant(map: ContextMap): ContextMap {
    const off = this.leftOut.get(map.id);
    return off?.size ? { ...map, results: map.results.filter(({ id }) => !off.has(id)) } : map;
  }

  /** Judge the results of a map once. When that fails every result simply stays. */
  private judge(map: ContextMap): Promise<void> {
    const ask = this.client.relevance;
    const running = this.judging.get(map.id);
    if (running) return running;
    if (!ask || !this.capabilities.readAnswers || this.leftOut.has(map.id))
      return Promise.resolve();
    const judging = ask({ mapId: map.id })
      .then((result) => {
        if (this.disposed || !result.ok || !this.judging.has(map.id)) return;
        this.leftOut.set(map.id, new Set(result.data.off));
        while (this.leftOut.size > MAX_RECENT_MAPS) {
          const oldest = this.leftOut.keys().next().value;
          if (oldest === undefined) break;
          this.leftOut.delete(oldest);
        }
      })
      .catch(() => {})
      .finally(() => {
        this.judging.delete(map.id);
        if (!this.disposed) this.publish();
      });
    this.judging.set(map.id, judging);
    return judging;
  }

  /** Bring hidden results back; topics that were already read continue with them. */
  public restorePages(mapId: string, sourceIds: readonly string[]): void {
    const map = this.currentMap(this.activeWorkspace());
    const off = this.leftOut.get(mapId);
    if (map?.id !== mapId || !off) return;
    const before = this.relevant(map);
    this.leftOut.set(mapId, new Set([...off].filter((id) => !sourceIds.includes(id))));
    const after = this.relevant(map);
    for (const node of map.nodes) {
      const key = `${mapId}:${node.id}`;
      const state = this.answers.get(key);
      const known = answerPages(before, node, this.sites.blocked);
      const pages = answerPages(after, node, this.sites.blocked);
      const added = pages.filter((id) => !known.includes(id));
      // A topic being read right now takes its pages from its own queue.
      if (!state || state.status === 'reading' || added.length === 0) continue;
      this.answers.set(key, {
        ...state,
        status: 'paused',
        queue: [...state.queue, ...added],
        total: state.total + added.length,
      });
    }
    this.publish();
    const workspace = this.activeWorkspace();
    if (workspace?.selectedNodeId && !workspace.readAll)
      void this.readAnswers(workspace, map, workspace.selectedNodeId);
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

  public async expandBranch(mapId: string, nodeId: string): Promise<void> {
    const workspace = this.activeWorkspace();
    const map = this.currentMap(workspace);
    const tabId = this.activeTabId;
    if (
      !tabId ||
      map?.id !== mapId ||
      workspace?.selectedNodeId !== nodeId ||
      !this.canDerive(workspace)
    )
      return;
    const key = mapId + ':' + nodeId;
    const previous = this.branches.get(key);
    if (previous && previous.status !== 'error') return;
    const sites = new Map<string, Source>();
    const add = (sources: Source[]) => {
      for (const s of sources) {
        const host = siteOf(s.url);
        if (host && !sites.has(host) && !isListedSite(s.url, this.sites.blocked))
          sites.set(host, s);
      }
      return [...sites.values()];
    };
    const pending: Branch = {
      status: 'loading',
      sources: add(
        filterSources(map, nodeId, '').filter((s) => !this.leftOut.get(mapId)?.has(s.id)),
      ),
    };
    if (this.branches.size >= 32) this.branches.delete(this.branches.keys().next().value!);
    this.branches.set(key, pending);
    this.publish();
    const result = await this.client.derive({
      tabId,
      mapId,
      nodeId,
      requestId: 'req_' + crypto.randomUUID(),
      branch: true,
    });
    if (this.branches.get(key) !== pending) return;
    this.branches.set(
      key,
      result.ok
        ? {
            status: 'done',
            sources: add(result.data.results.map((s) => ({ ...s, id: 'branch_' + s.id }))),
          }
        : { ...pending, status: 'error' },
    );
    this.publish();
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
    // A running "read all" turns to the selected topic by itself.
    if (nodeId !== null && workspace.readAll?.mapId !== map.id)
      void this.readAnswers(workspace, map, nodeId);
  }

  private selectedAnswers(workspace: TabWorkspace | undefined): TopicAnswers | null {
    const map = this.currentMap(workspace);
    return (map && this.answers.get(`${map.id}:${workspace?.selectedNodeId}`)) ?? null;
  }

  private overview(
    workspace: TabWorkspace | undefined,
  ): Pick<WorkspaceState, 'readAll' | 'highlights'> {
    const map = this.currentMap(workspace);
    if (!map || !this.client.answers || !this.capabilities.readAnswers)
      return { readAll: null, highlights: [] };
    const topics = map.nodes.filter(
      (node) => answerPages(this.relevant(map), node, this.sites.blocked).length > 0,
    );
    const read = topics.flatMap((node) => this.answers.get(`${map.id}:${node.id}`) ?? []);
    return {
      readAll: {
        running: workspace?.readAll?.mapId === map.id,
        done: read.filter((state) => state.status === 'done').length,
        total: topics.length,
      },
      highlights: highlightAnswers(read, map),
    };
  }

  private evidence(map: ContextMap): Evidence[] {
    const topics = map.nodes.map((node) => this.answers.get(`${map.id}:${node.id}`));
    const read = topics.flatMap((topic) => topic ?? []);
    return summaryEvidence(
      this.relevant(map),
      read,
      highlightAnswers(read, map),
      this.sites.blocked,
    );
  }

  private summaryState(
    workspace: TabWorkspace | undefined,
  ): Pick<WorkspaceState, 'summary' | 'canSummarize'> {
    const map = this.currentMap(workspace);
    if (!map || !this.client.summary || !this.capabilities.readAnswers)
      return { summary: null, canSummarize: null };
    const summary = this.summaries.get(map.id) ?? null;
    const evidence = this.evidence(map);
    const waiting = summary?.status === 'writing' || workspace?.readAll?.mapId === map.id;
    return {
      summary,
      canSummarize:
        waiting || evidence.length === 0
          ? null
          : !summary
            ? 'new'
            : summary.status === 'failed' || summary.basis !== evidenceKey(evidence)
              ? 'again'
              : null,
    };
  }

  /** Summarize what was read of a map; every sentence keeps the passages it was checked with. */
  public async summarize(mapId: string): Promise<void> {
    const write = this.client.summary;
    const map = this.currentMap(this.activeWorkspace());
    if (map?.id !== mapId || !write || !this.capabilities.readAnswers) return;
    const previous = this.summaries.get(mapId);
    const evidence = this.evidence(map);
    if (previous?.status === 'writing' || evidence.length === 0) return;
    const basis = evidenceKey(evidence);
    this.storeSummary(mapId, { status: 'writing', sentences: [], questions: [], basis });
    const result = await write({
      mapId,
      items: summaryItems(map, evidence),
    });
    // Deleting the history also drops a summary that is still being written.
    if (this.disposed || !this.summaries.has(mapId)) return;
    this.storeSummary(mapId, {
      status: result.ok ? 'done' : 'failed',
      sentences: result.ok ? citeSummary(result.data, evidence) : [],
      questions: result.ok ? result.data.questions : [],
      basis,
    });
  }

  private storeSummary(mapId: string, summary: MapSummary): void {
    this.summaries.delete(mapId);
    this.summaries.set(mapId, summary);
    while (this.summaries.size > MAX_RECENT_MAPS) {
      const oldest = this.summaries.keys().next().value;
      if (oldest === undefined) break;
      this.summaries.delete(oldest);
    }
    this.publish();
  }

  /** Pages for a question to the whole map: not the hidden ones, not blocked sites. */
  private async pagesToRead(map: ContextMap): Promise<string[]> {
    const judging = this.judging.get(map.id);
    if (judging) await judging;
    return filterSources(this.relevant(map), null, '')
      .filter(({ url }) => !isListedSite(url, this.sites.blocked))
      .slice(0, MAX_QUESTION_PAGES)
      .map(({ id }) => id);
  }

  /** Ask the pages of the shown map. Hidden pages and blocked sites are not looked at. */
  public async askMap(mapId: string, text: string): Promise<void> {
    const ask = this.client.ask;
    const map = this.currentMap(this.activeWorkspace());
    const question = text.trim().replace(/\s+/g, ' ').slice(0, MAX_QUESTION_LENGTH);
    if (map?.id !== mapId || !ask || !this.capabilities.readAnswers || !question) return;
    const earlier = this.questions.get(mapId) ?? [];
    if (earlier.some(({ status }) => status === 'reading')) return;
    const kept = earlier
      .filter((item) => item.question !== question)
      .slice(0, MAX_QUESTIONS_PER_MAP - 1);
    const store = (item: MapQuestion): void => {
      this.questions.delete(mapId);
      this.questions.set(mapId, [item, ...kept]);
      while (this.questions.size > MAX_RECENT_MAPS) {
        const oldest = this.questions.keys().next().value;
        if (oldest === undefined) break;
        this.questions.delete(oldest);
      }
      this.publish();
    };
    store({ question, status: 'reading', answer: null, pages: 0 });
    const sourceIds = await this.pagesToRead(map);
    const result = sourceIds.length > 0 ? await ask({ mapId, question, sourceIds }) : null;
    // Deleting the history also drops a question that is still being answered.
    if (this.disposed || !this.questions.has(mapId)) return;
    store({
      question,
      status: result?.ok ? 'done' : 'failed',
      answer: result?.ok ? result.data : null,
      pages: sourceIds.length,
    });
  }

  /** One table per map; without criteria the pages suggest them. */
  public async compare(
    mapId: string,
    options: readonly string[],
    criteria: readonly string[],
  ): Promise<void> {
    const compare = this.client.compare;
    const map = this.currentMap(this.activeWorkspace());
    if (map?.id !== mapId || !compare || !this.capabilities.readAnswers) return;
    if (this.comparisons.get(mapId)?.status === 'reading') return;
    const store = (state: Pick<MapComparison, 'status' | 'result' | 'pages'>): void => {
      this.comparisons.delete(mapId);
      this.comparisons.set(mapId, { options, criteria, ...state });
      while (this.comparisons.size > MAX_RECENT_MAPS) {
        const oldest = this.comparisons.keys().next().value;
        if (oldest === undefined) break;
        this.comparisons.delete(oldest);
      }
      this.publish();
    };
    store({ status: 'reading', result: null, pages: 0 });
    const sourceIds = await this.pagesToRead(map);
    const result =
      sourceIds.length > 0
        ? await compare({ mapId, options: [...options], criteria: [...criteria], sourceIds })
        : null;
    // Deleting the history also drops a table that is still being filled.
    if (this.disposed || !this.comparisons.has(mapId)) return;
    store({
      status: result?.ok ? 'done' : 'failed',
      result: result?.ok ? result.data : null,
      pages: sourceIds.length,
    });
  }

  public async copyComparison(mapId: string): Promise<boolean> {
    const map = this.currentMap(this.activeWorkspace());
    const comparison = this.comparisons.get(mapId);
    if (map?.id !== mapId || !comparison?.result) return false;
    const text = comparisonAsTable(
      comparison.options,
      comparison.result,
      (id) => map.results.find((source) => source.id === id)?.url ?? '',
    );
    return (await this.capabilities.copyText?.(text)) === true;
  }

  public researchQuestion(mapId: string, question: string): void {
    if (this.summaries.get(mapId)?.questions.includes(question))
      this.capabilities.research?.(question);
  }

  private applyNotebook(result: Outcome<NotebookEntry[]> | undefined): boolean {
    if (this.disposed || !result?.ok) return false;
    this.notebook = result.data;
    this.kept = new Set(result.data.map(draftKey));
    this.publish();
    return true;
  }

  public async loadNotebook(): Promise<boolean> {
    return this.applyNotebook(await this.client.notebook?.list());
  }

  public isKept(map: ContextMap, { title, text, passages }: Finding): boolean {
    const quotes: NotebookDraft['quotes'] = passages.flatMap((passage) => {
      const source = map.results.find(({ id }) => id === passage.sourceId);
      return source ? [{ title: source.title, url: source.url, text: passage.text }] : [];
    });
    return this.kept.has(draftKey({ topic: map.query, title, text, quotes }));
  }

  public async keep(mapId: string, finding: Finding): Promise<boolean> {
    if (this.currentMap(this.activeWorkspace())?.id !== mapId) return false;
    return this.applyNotebook(await this.client.notebook?.add({ mapId, ...finding }));
  }

  public async setNotebookNote(id: string, note: string): Promise<boolean> {
    return this.applyNotebook(await this.client.notebook?.setNote({ id, note }));
  }

  /** null empties the notebook. */
  public async removeFromNotebook(id: string | null): Promise<boolean> {
    return this.applyNotebook(await this.client.notebook?.remove({ id }));
  }

  /** Open the page of a kept passage in a new tab, at that passage. */
  public async openNotebookQuote(id: string, index: number): Promise<SourceOpenResult> {
    const quote = this.notebook?.find((entry) => entry.id === id)?.quotes[index];
    if (!quote || !isAllowedNavigationUrl(quote.url)) return 'invalid';
    if (!this.capabilities.openSource) return 'unavailable';
    const target = linkToPassage(quote.url, quote.text);
    try {
      return await this.capabilities.openSource(
        isAllowedNavigationUrl(target) ? target : quote.url,
        false,
      );
    } catch {
      return 'failed';
    }
  }

  public async copyNotebook(entries: readonly NotebookEntry[]): Promise<boolean> {
    return (await this.capabilities.copyText?.(notebookAsText(entries))) === true;
  }

  public async saveNotebook(entries: readonly NotebookEntry[]): Promise<void> {
    await this.capabilities.saveReport?.('Araştırma defteri', buildNotebook(entries, new Date()));
  }

  public async loadSites(): Promise<void> {
    const result = await this.client.sites?.();
    if (this.disposed || !result?.ok) return;
    this.sites = result.data;
    this.publish();
  }

  /** Hide a site or put it first; the shown map follows at once, later searches too. */
  public async setSite(request: SetSiteRequest): Promise<boolean> {
    const result = await this.client.setSite?.(request);
    if (this.disposed || !result?.ok) return false;
    this.sites = result.data;
    this.publish();
    return true;
  }

  public async setSplit(on: boolean): Promise<void> {
    if (!this.capabilities.closeBeside || this.split === on) return;
    this.split = on;
    this.publish();
    if (!on) await this.capabilities.closeBeside();
  }

  /** Read the pages of a finished topic that failed before; the found answers stay. */
  public retryFailedPages(mapId: string, nodeId: string): Promise<void> {
    const workspace = this.activeWorkspace();
    const map = this.currentMap(workspace);
    const key = `${mapId}:${nodeId}`;
    const state = this.answers.get(key);
    if (!workspace || map?.id !== mapId || state?.status !== 'done' || !state.failed.length)
      return Promise.resolve();
    this.answers.set(key, {
      ...state,
      status: 'paused',
      read: state.read - state.failed.length,
      queue: state.failed,
      failed: [],
    });
    return this.readAnswers(workspace, map, nodeId);
  }

  /** Answers of the selected topic, or of the whole map when none is selected. */
  private copyableAnswers(workspace: TabWorkspace | undefined): string {
    const map = this.currentMap(workspace);
    if (!map) return '';
    const selected = workspace?.selectedNodeId;
    const topics = map.nodes
      .filter((node) => !selected || node.id === selected)
      .map((node) => ({
        label: node.label,
        answers: this.answers.get(`${map.id}:${node.id}`)?.answers ?? [],
      }));
    return answersAsText(map, topics, selected ? [] : this.overview(workspace).highlights);
  }

  public async copyAnswers(mapId: string): Promise<boolean> {
    const workspace = this.activeWorkspace();
    if (this.currentMap(workspace)?.id !== mapId) return false;
    const text = this.copyableAnswers(workspace);
    return text !== '' && (await this.capabilities.copyText?.(text)) === true;
  }

  public researchAnswer(mapId: string, label: string): void {
    const map = this.currentMap(this.activeWorkspace());
    if (map?.id === mapId) this.capabilities.research?.(answerQuery(map.query, label));
  }

  private needsReading(map: ContextMap, nodeId: string | null): boolean {
    const node = map.nodes.find((item) => item.id === nodeId);
    return (
      node !== undefined &&
      answerPages(this.relevant(map), node, this.sites.blocked).length > 0 &&
      this.answers.get(`${map.id}:${node.id}`)?.status !== 'done'
    );
  }

  private isShowing(workspace: TabWorkspace, map: ContextMap): boolean {
    return (
      !this.disposed &&
      [...this.sessions.values()].includes(workspace) &&
      this.currentMap(workspace)?.id === map.id
    );
  }

  /** Read every topic one after another, the selected one first; call again to stop. */
  public async toggleReadAll(mapId: string): Promise<void> {
    const workspace = this.activeWorkspace();
    const map = this.currentMap(workspace);
    if (!workspace || !map || map.id !== mapId || !this.capabilities.readAnswers) return;
    if (workspace.readAll?.mapId === map.id) {
      workspace.readAll = null;
      this.publish();
      return;
    }
    const job = { mapId: map.id };
    workspace.readAll = job;
    this.publish();
    while (workspace.readAll === job && this.isShowing(workspace, map)) {
      const next = [workspace.selectedNodeId, ...map.nodes.map((node) => node.id)].find((id) =>
        this.needsReading(map, id),
      );
      if (!next) break;
      await this.readAnswers(workspace, map, next);
      if (this.answers.get(`${map.id}:${next}`)?.status === 'unavailable') break;
    }
    if (workspace.readAll !== job) return;
    workspace.readAll = null;
    if (this.disposed) return;
    this.publish();
    const { readAll, canSummarize } = this.getState();
    if (canSummarize && readAll?.done === readAll?.total) await this.summarize(mapId);
  }

  /** One reader per topic: a second request waits for the running one. */
  private readAnswers(workspace: TabWorkspace, map: ContextMap, nodeId: string): Promise<void> {
    const key = `${map.id}:${nodeId}`;
    const running = this.reads.get(key);
    if (running) return running;
    const reading = this.readTopic(workspace, map, nodeId).finally(() => this.reads.delete(key));
    this.reads.set(key, reading);
    return reading;
  }

  /**
   * Read the context page by page so answers appear as they are found. Reading stops when the
   * user moves on, and continues with the next page when the context is selected again.
   */
  private async readTopic(workspace: TabWorkspace, map: ContextMap, nodeId: string): Promise<void> {
    const read = this.client.answers;
    const node = map.nodes.find((item) => item.id === nodeId);
    if (!read || !this.capabilities.readAnswers || !node) return;
    const judging = this.judging.get(map.id);
    if (judging) await judging;
    if (this.disposed) return;
    const pages = answerPages(this.relevant(map), node, this.sites.blocked);
    const key = `${map.id}:${nodeId}`;
    const previous = this.answers.get(key);
    const needsChecks =
      workspace.selectedNodeId === nodeId &&
      previous?.answers
        .slice(0, 20)
        .some(
          (a) =>
            a.candidateIndex !== undefined && !a.checked && supportingSites(map, a).length === 1,
        );
    if (
      pages.length === 0 ||
      previous?.status === 'reading' ||
      (previous?.status === 'done' && !needsChecks)
    )
      return;

    const store = (next: TopicAnswers): void => {
      this.answers.delete(key);
      this.answers.set(key, next);
      while (this.answers.size > MAX_ANSWERED_CONTEXTS) {
        const oldest = this.answers.keys().next().value;
        if (oldest === undefined) break;
        this.answers.delete(oldest);
      }
      if (!this.disposed && this.activeWorkspace() === workspace) this.publish();
    };
    let state: TopicAnswers = {
      ...(previous ?? { read: 0, failed: [], queue: pages, answers: [], points: {} }),
      total: previous?.total ?? pages.length,
      status: 'reading',
    };
    store(state);
    for (const sourceId of state.queue) {
      const result = await read({ mapId: map.id, nodeId, sourceId });
      if (this.disposed) return;
      if (!result.ok && result.error.code === 'UNAVAILABLE') {
        store({ ...state, status: 'unavailable' });
        return;
      }
      state = {
        ...state,
        read: state.read + 1,
        queue: state.queue.slice(1),
        failed: result.ok ? state.failed : [...state.failed, sourceId],
        answers: result.ok
          ? mergeAnswers(state.answers, sourceId, result.data, map.query, map)
          : state.answers,
        points:
          result.ok && result.data.points.length > 0
            ? { ...state.points, [sourceId]: result.data.points }
            : state.points,
      };
      if (state.queue.length > 0) {
        const watching =
          this.isShowing(workspace, map) &&
          (workspace.selectedNodeId === nodeId ||
            (workspace.readAll?.mapId === map.id &&
              !this.needsReading(map, workspace.selectedNodeId)));
        if (!watching) {
          store({ ...state, status: 'paused' });
          return;
        }
        store(state);
      }
    }
    // Pages brought back while the others were being read.
    const late = answerPages(this.relevant(map), node, this.sites.blocked).filter(
      (id) => !pages.includes(id),
    );
    if (late.length === 0) {
      // Only an explicitly opened branch initiates external candidate searches.
      if (workspace.selectedNodeId === nodeId && this.isShowing(workspace, map)) {
        const pending = state.answers
          .slice(0, 20)
          .filter(
            (a) =>
              a.candidateIndex !== undefined && !a.checked && supportingSites(map, a).length === 1,
          );
        const total = pending.length;
        let done = 0,
          errors = 0;
        const active = new Set<string>();
        const watching = () =>
          !this.disposed && workspace.selectedNodeId === nodeId && this.isShowing(workspace, map);
        const progress = () => {
          state = { ...state, checking: { done, total, label: [...active][0] ?? '', errors } };
          store(state);
        };
        const worker = async () => {
          while (watching()) {
            const item = pending.shift();
            const sourceId = item?.sourceIds[0];
            if (!item || !sourceId || item.candidateIndex === undefined) return;
            active.add(item.label);
            progress();
            const reply = await read({
              mapId: map.id,
              nodeId,
              sourceId,
              verifyIndex: item.candidateIndex,
            });
            if (this.disposed || !this.answers.has(key)) return;
            const proof = reply.ok ? reply.data.proof : undefined;
            if (!reply.ok) errors++;
            active.delete(item.label);
            done++;
            const answers = state.answers.map((a) =>
              a.id !== item.id
                ? a
                : { ...a, checked: true, ...(proof && proof.label === a.label ? { proof } : {}) },
            );
            state = {
              ...state,
              answers: answers.sort(
                (a, b) => supportingSites(map, b).length - supportingSites(map, a).length,
              ),
            };
            progress();
          }
        };
        await Promise.all(Array.from({ length: Math.min(total, 3) }, worker));
        if (this.disposed || !this.answers.has(key)) return;
        if (pending.length) {
          store({ ...state, status: 'paused' });
          return;
        }
      }
      store({ ...state, status: 'done' });
      return;
    }
    store({ ...state, status: 'paused', queue: late, total: state.total + late.length });
    await this.readTopic(workspace, map, nodeId);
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

  /** Whether the shown map can be searched again. */
  public canRefresh(): boolean {
    const workspace = this.activeWorkspace();
    return Boolean(
      workspace && this.available && this.currentMap(workspace) && !this.isBusy(workspace),
    );
  }

  /** Search the shown map again without the cache; "back" returns to the old results. */
  public refresh(): Promise<void> {
    const workspace = this.activeWorkspace();
    const map = this.currentMap(workspace);
    if (!workspace || !map || !this.canRefresh()) return Promise.resolve();
    if (workspace.history.length >= MAX_MAP_HISTORY) workspace.history.shift();
    workspace.history.push({
      map,
      query: map.query,
      selectedNodeId: workspace.selectedNodeId,
      sourceFilter: workspace.sourceFilter,
      nodeFilter: workspace.nodeFilter,
    });
    workspace.query = map.query;
    workspace.selectedNodeId = null;
    workspace.sourceFilter = '';
    workspace.nodeFilter = '';
    const { parentMapId, parentNodeId } = map;
    if (parentMapId && parentNodeId && this.capabilities.derive) {
      workspace.lastOperation = {
        kind: 'derive',
        mapId: parentMapId,
        nodeId: parentNodeId,
        fresh: true,
      };
      return workspace.session.derive(parentMapId, parentNodeId, true);
    }
    workspace.lastOperation = { kind: 'run', fresh: true };
    return workspace.session.run(map.query, true);
  }

  public retry(): Promise<void> {
    const workspace = this.activeWorkspace();
    if (!workspace || workspace.session.getState().status !== 'error' || !this.available)
      return Promise.resolve();
    const op = workspace.lastOperation;
    if (op?.kind === 'derive')
      return this.capabilities.derive
        ? workspace.session.derive(op.mapId, op.nodeId, op.fresh)
        : Promise.resolve();
    if (op?.fresh) return workspace.session.run(workspace.query, true);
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

  /** Open a result page, at the given passage when there is one. */
  public async openSource(
    mapId: string,
    sourceId: string,
    passage = '',
  ): Promise<SourceOpenResult> {
    const workspace = this.activeWorkspace();
    const map = this.currentMap(workspace);
    if (!workspace || map?.id !== mapId) return 'invalid';
    // A cited passage may belong to a page the current filter hides.
    const source =
      (passage || this.leftOut.get(mapId)?.has(sourceId)
        ? map.results
        : filterSources(map, workspace.selectedNodeId, workspace.sourceFilter)
      ).find((item) => item.id === sourceId) ??
      this.getState().branch?.sources.find(
        (s) => s.id === sourceId && !isListedSite(s.url, this.sites.blocked),
      );
    if (!source || !isAllowedNavigationUrl(source.url)) return 'invalid';
    if (!this.capabilities.openSource) return 'unavailable';
    try {
      const url = new URL(source.url).toString();
      const target = passage ? linkToPassage(url, passage) : url;
      return await this.capabilities.openSource(
        isAllowedNavigationUrl(target) ? target : url,
        this.split,
      );
    } catch {
      return 'failed';
    }
  }

  /** Save the shown map with the answers read so far. */
  public async saveReport(mapId: string): Promise<void> {
    const map = this.currentMap(this.activeWorkspace());
    if (map?.id !== mapId) return;
    const answers = (nodeId: string) => this.answers.get(`${map.id}:${nodeId}`)?.answers ?? [];
    const { highlights } = this.overview(this.activeWorkspace());
    await this.capabilities.saveReport?.(
      map.query,
      buildReport(
        this.relevant(map),
        answers,
        new Date(),
        highlights,
        this.summaries.get(map.id)?.sentences.map(({ text, citations }) => ({
          text,
          sourceIds: citations.map(({ sourceId }) => sourceId),
        })),
      ),
    );
  }

  public async saveImage(mapId: string, png: Uint8Array): Promise<void> {
    const map = this.currentMap(this.activeWorkspace());
    if (map?.id === mapId) await this.capabilities.saveImage?.(map.query, png);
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
    this.answers.clear();
    this.branches.clear();
    this.summaries.clear();
    this.leftOut.clear();
    this.questions.clear();
    this.comparisons.clear();
    this.judging.clear();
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
