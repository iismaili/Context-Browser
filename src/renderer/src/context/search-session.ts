import type {
  ContextMap,
  Failure,
  Outcome,
  SearchRequestScope,
} from '../../../shared/context-contracts';
import type { ContextClient } from './context-client';

type SearchOperation =
  { kind: 'run'; query: string } | { kind: 'derive'; mapId: string; nodeId: string };

export type SearchState =
  | { status: 'idle' }
  | { status: 'loading'; requestId: string; operation: SearchOperation }
  | { status: 'cancelling'; requestId: string; operation: SearchOperation }
  | { status: 'success'; map: ContextMap }
  | { status: 'error'; error: Failure }
  | { status: 'cancelled'; acknowledged: boolean };

/**
 * One instance per tab. The UI owns these sessions and disposes them when tabs close.
 * Newer requests always win, even if cancelled or superseded transport replies arrive late.
 */
export class ContextSearchSession {
  private state: SearchState = { status: 'idle' };
  private activeRequest: SearchRequestScope | null = null;
  private generation = 0;
  private disposed = false;

  constructor(
    private readonly tabId: string,
    private readonly client: ContextClient,
    private readonly onChange: (state: SearchState) => void = () => {},
  ) {}

  public getState(): SearchState {
    return this.state;
  }

  public run(query: string, fresh = false): Promise<void> {
    return this.execute({ kind: 'run', query }, (scope) =>
      this.client.run({ ...scope, query, ...(fresh ? { fresh } : {}) }),
    );
  }

  public derive(mapId: string, nodeId: string, fresh = false): Promise<void> {
    return this.execute({ kind: 'derive', mapId, nodeId }, (scope) =>
      this.client.derive({ ...scope, mapId, nodeId, ...(fresh ? { fresh } : {}) }),
    );
  }

  public async cancel(): Promise<void> {
    const scope = this.activeRequest;
    if (this.disposed || !scope || this.state.status !== 'loading') {
      return;
    }
    const operation = this.state.operation;
    const generation = ++this.generation;
    this.activeRequest = null;
    this.publish({ status: 'cancelling', requestId: scope.requestId, operation });

    const result = await this.client.cancel(scope);
    if (this.disposed || generation !== this.generation) {
      return;
    }
    if (result.ok) {
      this.publish({ status: 'cancelled', acknowledged: result.data.cancelled });
    } else {
      this.publish({ status: 'error', error: result.error });
    }
  }

  /** Restore only a previously validated, renderer-owned map; no network request. */
  public restore(map: ContextMap): void {
    if (this.disposed || this.activeRequest || this.state.status === 'cancelling') return;
    ++this.generation;
    this.publish({ status: 'success', map });
  }

  /** Forget the shown map, for example after it was deleted from the history. */
  public clear(): void {
    if (this.disposed || this.activeRequest || this.state.status === 'cancelling') return;
    ++this.generation;
    this.publish({ status: 'idle' });
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    ++this.generation;
    if (this.activeRequest) {
      void this.client.cancel(this.activeRequest);
      this.activeRequest = null;
    }
    this.state = { status: 'idle' };
  }

  private async execute(
    operation: SearchOperation,
    request: (scope: SearchRequestScope) => Promise<Outcome<ContextMap>>,
  ): Promise<void> {
    if (this.disposed) {
      return;
    }
    const generation = ++this.generation;
    if (this.activeRequest) {
      void this.client.cancel(this.activeRequest);
    }
    const scope = { tabId: this.tabId, requestId: `req_${crypto.randomUUID()}` };
    this.activeRequest = scope;
    this.publish({ status: 'loading', requestId: scope.requestId, operation });

    const result = await request(scope);
    if (this.disposed || generation !== this.generation) {
      return;
    }
    this.activeRequest = null;
    if (result.ok) {
      this.publish({ status: 'success', map: result.data });
    } else if (result.error.code === 'CANCELLED') {
      this.publish({ status: 'cancelled', acknowledged: true });
    } else {
      // The renderer watchdog does not stop work in main. Request scoped cancellation
      // only for our own synthetic timeout; a late response cannot revive this search.
      if (result.error.code === 'TIMEOUT' && result.error.traceId.startsWith('renderer_'))
        void this.client.cancel(scope);
      this.publish({ status: 'error', error: result.error });
    }
  }

  private publish(state: SearchState): void {
    this.state = state;
    this.onChange(state);
  }
}
