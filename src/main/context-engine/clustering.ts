import {
  cleanPlainText,
  MAX_CONTEXT_NODES,
  MAX_NODE_DESCRIPTION_LENGTH,
  MAX_NODE_LABEL_LENGTH,
  MAX_QUERY_LENGTH,
  MIN_NORMAL_CONTEXT_NODES,
  type ClusteringMode,
  type ConnectionStatus,
  type Id,
  type MapNode,
  type Point,
  type Source,
} from '../../shared/context-contracts';
import { createLogger, sanitizeErrorMessage } from '../../shared/logger';
import { REST_TOPIC } from '../../shared/page-answers';
import { isAllowedNavigationUrl } from '../browser/url';
import { executeBoundedFetch, SearchProviderError, type FetchLike } from './search-providers';
import { groupByTopic, shortTitle, type TopicGroup } from './topics';

const logger = createLogger('context-clustering');

/** Pages that fit no topic and are too few to split further. */
const REST_LABEL = REST_TOPIC;
const MIN_NAMED_TOPICS = 3;

const STOP_WORDS: ReadonlySet<string> = new Set<string>([
  // Turkish
  'acaba',
  'ama',
  'ancak',
  'artık',
  'aslında',
  'az',
  'bazı',
  'belki',
  'ben',
  'bile',
  'bir',
  'birçok',
  'biri',
  'birkaç',
  'biz',
  'bu',
  'buna',
  'bunda',
  'bundan',
  'bunlar',
  'bunu',
  'bunun',
  'burada',
  'çok',
  'çünkü',
  'da',
  'daha',
  'dahi',
  'de',
  'defa',
  'değil',
  'diğer',
  'diye',
  'dolayı',
  'en',
  'gibi',
  'göre',
  'hem',
  'hep',
  'hepsi',
  'her',
  'hiç',
  'için',
  'içinde',
  'ile',
  'ilgili',
  'ise',
  'işte',
  'kadar',
  'karşı',
  'kendi',
  'ki',
  'kim',
  'mı',
  'mi',
  'mu',
  'mü',
  'nasıl',
  'ne',
  'neden',
  'nedir',
  'nerede',
  'nereye',
  'niçin',
  'niye',
  'o',
  'olan',
  'olarak',
  'oldu',
  'olduğu',
  'olsa',
  'olup',
  'olur',
  'ona',
  'ondan',
  'onlar',
  'onu',
  'onun',
  'öyle',
  'pek',
  'rağmen',
  'sadece',
  'sen',
  'siz',
  'sonra',
  'şey',
  'öyle',
  'şu',
  'tüm',
  'üzere',
  'var',
  've',
  'veya',
  'ya',
  'yani',
  'yeni',
  'yerine',
  'yine',
  'yok',
  // English & web boilerplate
  'about',
  'after',
  'all',
  'also',
  'and',
  'any',
  'are',
  'been',
  'before',
  'being',
  'between',
  'both',
  'but',
  'can',
  'com',
  'could',
  'did',
  'does',
  'each',
  'for',
  'from',
  'guide',
  'had',
  'has',
  'have',
  'here',
  'how',
  'http',
  'https',
  'into',
  'its',
  'just',
  'more',
  'most',
  'net',
  'not',
  'now',
  'official',
  'only',
  'org',
  'other',
  'our',
  'out',
  'over',
  'overview',
  'page',
  'same',
  'see',
  'site',
  'some',
  'such',
  'than',
  'that',
  'the',
  'their',
  'them',
  'then',
  'there',
  'these',
  'they',
  'this',
  'those',
  'through',
  'under',
  'use',
  'using',
  'very',
  'was',
  'web',
  'were',
  'what',
  'when',
  'where',
  'which',
  'while',
  'who',
  'why',
  'wikipedia',
  'will',
  'with',
  'www',
  'you',
  'your',
]);

const TOKEN_SPLIT_REGEX = /[^\p{L}\p{N}]+/gu;

export type SparseVector = Map<string, number>;

export function tokenizeTerms(text: string, excludedTerms?: ReadonlySet<string>): string[] {
  const lower = text.toLocaleLowerCase('tr-TR');
  const rawTokens = lower.split(TOKEN_SPLIT_REGEX);
  const filtered: string[] = [];

  for (const token of rawTokens) {
    if (token.length < 2 || /^\d+$/.test(token)) {
      continue;
    }
    if (STOP_WORDS.has(token) || excludedTerms?.has(token)) {
      continue;
    }
    filtered.push(token);
  }

  return filtered;
}

export function buildTfIdfVectors(
  documents: readonly string[],
  excludedTerms?: ReadonlySet<string>,
): SparseVector[] {
  const tokenizedDocs = documents.map((doc) => {
    const unigrams = tokenizeTerms(doc, excludedTerms);
    const combined = [...unigrams];
    for (let i = 0; i + 1 < unigrams.length; i += 1) {
      const first = unigrams[i];
      const second = unigrams[i + 1];
      if (first && second) {
        combined.push(`${first}_${second}`);
      }
    }
    return combined;
  });
  return weightTfIdfFeatures(tokenizedDocs);
}

function weightTfIdfFeatures(tokenizedDocs: readonly string[][]): SparseVector[] {
  const docCount = tokenizedDocs.length;
  const docFreq = new Map<string, number>();
  for (const tokens of tokenizedDocs) {
    const uniqueInDoc = new Set(tokens);
    for (const term of uniqueInDoc) {
      docFreq.set(term, (docFreq.get(term) ?? 0) + 1);
    }
  }

  return tokenizedDocs.map((tokens) => {
    const termCounts = new Map<string, number>();
    for (const term of tokens) {
      termCounts.set(term, (termCounts.get(term) ?? 0) + 1);
    }

    const vec: SparseVector = new Map<string, number>();
    const totalTerms = Math.max(1, tokens.length);
    let normSq = 0;

    for (const [term, count] of termCounts.entries()) {
      const df = docFreq.get(term) ?? 1;
      const tf = count / totalTerms;
      const idf = Math.log((docCount + 1) / (df + 0.5)) + 1;
      const bigramBoost = term.includes('_') ? 1.15 : 1;
      const weight = tf * idf * bigramBoost;
      vec.set(term, weight);
      normSq += weight * weight;
    }

    const norm = Math.sqrt(normSq);
    if (norm > 0) {
      for (const [term, weight] of vec.entries()) {
        vec.set(term, weight / norm);
      }
    }
    return vec;
  });
}

// Keep CTA boilerplate out of TF-IDF context evidence; these are not topic labels.
const CONTEXT_BOILERPLATE = new Set([
  'click',
  'subscribe',
  'tıklayın',
  'okuyun',
  'paylaşın',
  'abone',
]);

function contextComparisonKey(term: string): string {
  return term.replace(/ı/g, 'i').replace(/â/g, 'a').replace(/î/g, 'i').replace(/û/g, 'u');
}

function contextFieldFeatures(text: string, excluded: ReadonlySet<string>): string[] {
  const tokens = text.normalize('NFKC').toLocaleLowerCase('tr-TR').split(TOKEN_SPLIT_REGEX);
  const features: string[] = [];
  let previous: string | undefined;
  for (const term of tokens) {
    if (
      term.length < 2 ||
      /^\d+$/.test(term) ||
      STOP_WORDS.has(term) ||
      CONTEXT_BOILERPLATE.has(term) ||
      excluded.has(contextComparisonKey(term))
    ) {
      // Do not manufacture a phrase across a discarded query/stop/boilerplate word.
      previous = undefined;
      continue;
    }
    features.push(term);
    if (previous !== undefined) {
      features.push(`${previous}_${term}`);
    }
    previous = term;
  }
  return features;
}

/** R15 field-aware vectors: repeated title weight, but no artificial title/snippet boundaries. */
export function buildContextVectors(query: string, sources: readonly Source[]): SparseVector[] {
  const excluded = new Set(tokenizeTerms(query.normalize('NFKC')).map(contextComparisonKey));
  const documents = sources.map((source) => {
    const title = contextFieldFeatures(source.title, excluded);
    const snippet = contextFieldFeatures(source.snippet, excluded);
    return [...title, ...title, ...snippet];
  });
  return weightTfIdfFeatures(documents);
}

export function cosineSimilarity(
  vecA: ReadonlyMap<string, number>,
  vecB: ReadonlyMap<string, number>,
): number {
  if (vecA.size === 0 || vecB.size === 0) {
    return 0;
  }
  const [smaller, larger] = vecA.size <= vecB.size ? [vecA, vecB] : [vecB, vecA];
  let dot = 0;
  for (const [term, weightA] of smaller.entries()) {
    const weightB = larger.get(term);
    if (weightB !== undefined) {
      dot += weightA * weightB;
    }
  }
  return Math.max(0, Math.min(1, dot));
}

export function computeConcentricPosition(index: number, total: number, radius = 240): Point {
  if (total <= 0) {
    return { x: 0, y: 0 };
  }
  const angle = (2 * Math.PI * index) / total - Math.PI / 2;
  return {
    x: Math.round(Math.cos(angle) * radius),
    y: Math.round(Math.sin(angle) * radius),
  };
}

function titleCaseTerm(term: string): string {
  return term
    .split('_')
    .map((part) =>
      part.length > 0 ? `${part.slice(0, 1).toLocaleUpperCase('tr-TR')}${part.slice(1)}` : part,
    )
    .join(' ');
}

export interface ClusterResultOutput {
  nodes: MapNode[];
  mode: ClusteringMode;
}

export interface ClusteringRequestOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface ContextClusterer {
  readonly mode: ClusteringMode;
  isConfigured(): boolean;
  cluster(
    query: string,
    results: readonly Source[],
    options?: ClusteringRequestOptions,
  ): Promise<MapNode[]>;
  testConnection?(signal?: AbortSignal): Promise<{ status: ConnectionStatus; latencyMs: number }>;
}

/**
 * Deterministic offline context clusterer (< 1s budget; typically < 5ms).
 * Groups pages by what they offer (see topics.ts); pages without a known topic are split by
 * TF-IDF similarity. Produces at most 8 nodes and gives each source one primary topic and at most one evidence-backed bridge.
 */
export class TfIdfContextClusterer implements ContextClusterer {
  public readonly mode: ClusteringMode = 'tfidf';

  public isConfigured(): boolean {
    return true;
  }

  public cluster(
    query: string,
    results: readonly Source[],
    options?: ClusteringRequestOptions,
  ): Promise<MapNode[]> {
    if (options?.signal?.aborted) {
      return Promise.reject(
        new SearchProviderError('CANCELLED', 'Kümeleme işlemi iptal edildi.', false),
      );
    }

    if (results.length === 0) {
      return Promise.resolve([]);
    }

    const { groups, rest } = groupByTopic(query, results, MAX_CONTEXT_NODES);
    const vectors = buildContextVectors(query, results);
    const evidence = buildPairwiseEvidence(vectors);

    const drafts: TopicGroup[] = [
      ...groups,
      ...this.groupRest(results, rest, groups.length, vectors, evidence),
    ];
    const secondary =
      results.length >= MIN_NORMAL_CONTEXT_NODES
        ? findSecondaryMemberships(
            drafts.map((d) => (d.label === REST_LABEL ? [] : [...d.members])),
            evidence,
          )
        : [];
    const usedLabels = new Set<string>();

    const nodes: MapNode[] = drafts.map((draft, index) => {
      const baseLabel = cleanPlainText(draft.label, MAX_NODE_LABEL_LENGTH) || `Grup ${index + 1}`;
      let label = baseLabel;
      let suffixIndex = index + 1;
      while (usedLabels.has(label.toLocaleLowerCase('tr-TR'))) {
        const suffix = ` (${suffixIndex++})`;
        label = cleanPlainText(baseLabel, MAX_NODE_LABEL_LENGTH - suffix.length) + suffix;
      }
      usedLabels.add(label.toLocaleLowerCase('tr-TR'));

      const members = [...draft.members, ...(secondary[index] ?? [])].flatMap(
        (member) => results[member] ?? [],
      );
      const sampleTitles = members
        .slice(0, 2)
        .map((source) => source.title)
        .filter((title) => title.length > 0)
        .join(' · ');

      return {
        id: `node_${index + 1}`,
        label,
        description: cleanPlainText(
          `${members.length} kaynak: ${sampleTitles}`,
          MAX_NODE_DESCRIPTION_LENGTH,
        ),
        subquery: cleanPlainText(
          label === REST_LABEL ? query : `${query} ${label.toLocaleLowerCase('tr-TR')}`,
          MAX_QUERY_LENGTH,
        ),
        resultIds: members.map((source) => source.id),
        position: computeConcentricPosition(index, drafts.length),
      };
    });

    return Promise.resolve(nodes);
  }

  /** Pages without a known topic: one group when few, otherwise split by wording. */
  private groupRest(
    results: readonly Source[],
    rest: readonly number[],
    topicCount: number,
    vectors: readonly SparseVector[],
    evidence: readonly PairEvidence[][],
  ): TopicGroup[] {
    if (!rest.length) return [];
    if (topicCount >= MIN_NAMED_TOPICS) return [{ label: REST_LABEL, members: rest }];
    const targetClusterCount = Math.min(
      rest.length,
      (topicCount ? MIN_NORMAL_CONTEXT_NODES : Math.min(MAX_CONTEXT_NODES, 6)) - topicCount,
    );
    const subset = rest.map((i) =>
      rest.map((j) => evidence[i]?.[j] ?? { similarity: 0, independentTerms: false }),
    );
    const medoidIndices = selectFurthestMedoids(subset, targetClusterCount);
    const groups = new Map<number, number[]>();
    for (const medoid of medoidIndices) {
      groups.set(medoid, [medoid]);
    }

    for (let docIdx = 0; docIdx < rest.length; docIdx += 1) {
      if (medoidIndices.includes(docIdx)) {
        continue;
      }

      let bestMedoid = medoidIndices[0] ?? 0;
      let bestScore = -1;

      for (const medoid of medoidIndices) {
        const score = subset[docIdx]?.[medoid]?.similarity ?? 0;
        if (
          score > bestScore ||
          (score === bestScore &&
            (groups.get(medoid)?.length ?? 0) < (groups.get(bestMedoid)?.length ?? 0))
        ) {
          bestScore = score;
          bestMedoid = medoid;
        }
      }
      groups.get(bestMedoid)?.push(docIdx);
    }

    return [...groups.values()].map((positions) => {
      const members = positions.flatMap((i) => rest[i] ?? []);
      const terms = extractDistinctiveClusterTerms(members, vectors, 2);
      const label =
        terms.map(titleCaseTerm).join(' & ') ||
        shortTitle(results[members[0] ?? 0]?.title ?? '') ||
        REST_LABEL;
      return { label, members };
    });
  }

  public testConnection(): Promise<{ status: ConnectionStatus; latencyMs: number }> {
    return Promise.resolve({ status: 'ok', latencyMs: 1 });
  }
}

// Build evidence-based bridges using only original group members, never a propagated bridge.
const MIN_BRIDGE_SIMILARITY = 0.35;
const MIN_PRIMARY_SIMILARITY = 0.3;
const MIN_RELATIVE_BRIDGE_SIMILARITY = 0.7;

function hasSharedTerms(a: SparseVector, b: SparseVector): boolean {
  const [smaller, larger] = a.size <= b.size ? [a, b] : [b, a];
  let shared = 0;
  for (const term of smaller.keys()) {
    // Bigrams cannot count as a second independent piece of lexical evidence.
    if (!term.includes('_') && larger.has(term) && ++shared >= 2) {
      return true;
    }
  }
  return false;
}

interface PairEvidence {
  similarity: number;
  independentTerms: boolean;
}

/** At most n(n-1)/2 unique cosine calculations for one graph (n <= 20). */
function buildPairwiseEvidence(vectors: readonly SparseVector[]): PairEvidence[][] {
  const evidence = vectors.map((): PairEvidence[] => []);
  vectors.forEach((vector, left) => {
    for (let right = left + 1; right < vectors.length; right += 1) {
      const other = vectors[right];
      if (!other) {
        continue;
      }
      const pair = {
        similarity: cosineSimilarity(vector, other),
        independentTerms: hasSharedTerms(vector, other),
      };
      const leftRow = evidence[left];
      const rightRow = evidence[right];
      if (leftRow && rightRow) {
        leftRow[right] = pair;
        rightRow[left] = pair;
      }
    }
  });
  return evidence;
}

function findSecondaryMemberships(
  primaryGroups: readonly number[][],
  evidence: readonly PairEvidence[][],
): number[][] {
  const secondary = primaryGroups.map((): number[] => []);
  const affinity = (sourceIndex: number, members: readonly number[]): number => {
    let best = 0;
    for (const member of members) {
      const pair = evidence[sourceIndex]?.[member];
      if (member !== sourceIndex && pair?.independentTerms) {
        best = Math.max(best, pair.similarity);
      }
    }
    return best;
  };

  primaryGroups.forEach((primary, primaryIndex) => {
    for (const sourceIndex of primary) {
      // A singleton is its own representative; require particularly strong secondary evidence.
      const primaryScore = primary.length === 1 ? 1 : affinity(sourceIndex, primary);
      if (primaryScore < MIN_PRIMARY_SIMILARITY) {
        continue;
      }
      let bestGroup = -1;
      let bestScore = 0;
      primaryGroups.forEach((candidate, candidateIndex) => {
        if (candidateIndex === primaryIndex) {
          return;
        }
        const score = affinity(sourceIndex, candidate);
        if (
          score >= MIN_BRIDGE_SIMILARITY &&
          score >= primaryScore * MIN_RELATIVE_BRIDGE_SIMILARITY &&
          score > bestScore
        ) {
          bestScore = score;
          bestGroup = candidateIndex;
        }
      });
      if (bestGroup !== -1) {
        secondary[bestGroup]?.push(sourceIndex);
      }
    }
  });
  return secondary;
}

function selectFurthestMedoids(evidence: readonly PairEvidence[][], k: number): number[] {
  const n = evidence.length;
  if (n === 0 || k <= 0) {
    return [];
  }
  const target = Math.min(n, k);
  const selected: number[] = [0];
  const selectedSet = new Set<number>([0]);

  while (selected.length < target) {
    let bestCandidate = -1;
    let lowestMaxSimilarity = Infinity;

    for (let i = 0; i < n; i += 1) {
      if (selectedSet.has(i)) {
        continue;
      }
      let maxSimToSelected = 0;
      for (const sel of selected) {
        const sim = evidence[i]?.[sel]?.similarity ?? 0;
        if (sim > maxSimToSelected) {
          maxSimToSelected = sim;
        }
      }
      if (maxSimToSelected < lowestMaxSimilarity) {
        lowestMaxSimilarity = maxSimToSelected;
        bestCandidate = i;
      }
    }

    if (bestCandidate === -1) {
      break;
    }
    selected.push(bestCandidate);
    selectedSet.add(bestCandidate);
  }

  return selected;
}

function extractDistinctiveClusterTerms(
  memberIndices: readonly number[],
  vectors: readonly SparseVector[],
  maxTerms: number,
): string[] {
  const aggregate = new Map<string, number>();
  const support = new Map<string, number>();
  for (const idx of memberIndices) {
    const vec = vectors[idx];
    if (!vec) {
      continue;
    }
    for (const [term, weight] of vec.entries()) {
      aggregate.set(term, (aggregate.get(term) ?? 0) + weight);
      support.set(term, (support.get(term) ?? 0) + 1);
    }
  }

  const ranked = [...aggregate.entries()]
    .map(([term, weight]): [string, number] => [
      term,
      weight * (0.5 + 0.5 * ((support.get(term) ?? 0) / memberIndices.length)),
    ])
    .sort((a, b) => b[1] - a[1]);
  const chosen: string[] = [];

  for (const [term] of ranked) {
    if (chosen.length >= maxTerms) {
      break;
    }
    const parts = term.split('_');
    const overlapsExisting = chosen.some((existing) => {
      const existingParts = existing.split('_');
      return parts.some((p) => existingParts.includes(p));
    });
    if (!overlapsExisting) {
      chosen.push(term);
    }
  }

  return chosen;
}

interface PrivacyBoundedPromptPayload {
  query: string;
  results: Array<{ id: string; title: string; snippet: string }>;
  minClusters: number;
  maxClusters: number;
}

function buildPrivacyBoundedClusteringPayload(
  query: string,
  results: readonly Source[],
): PrivacyBoundedPromptPayload {
  const minClusters =
    results.length < MIN_NORMAL_CONTEXT_NODES ? results.length : MIN_NORMAL_CONTEXT_NODES;
  const maxClusters = Math.min(MAX_CONTEXT_NODES, results.length);

  return {
    query,
    // Privacy boundary (docs/SECURITY_PRIVACY.md): only query + bounded id/title/snippet (no URLs/cookies)
    results: results.slice(0, 20).map((src) => ({
      id: src.id,
      title: cleanPlainText(src.title, 160),
      snippet: cleanPlainText(src.snippet, 320),
    })),
    minClusters,
    maxClusters,
  };
}

function buildSystemInstruction(): string {
  return [
    'You are a semantic search clustering engine for Context Browser.',
    'Group the provided search results into distinct semantic contexts.',
    'Return strictly a JSON object with a single key "nodes" containing an array of objects:',
    '{"nodes":[{"label":"string","description":"string","subquery":"string","resultIds":["src_..."]}]}',
    'Rules:',
    '- Every provided result id MUST appear in at least one node.resultIds.',
    '- Never invent resultIds that were not provided.',
    '- Do not produce duplicate or empty nodes.',
    '- Match the language of the query for labels and descriptions.',
  ].join('\n');
}

/**
 * Validates and repairs raw LLM/Ollama JSON nodes so producer invariants
 * (valid IDs, 100% result coverage, <= 8 nodes) always hold.
 */
export function repairAndValidateModelNodes(
  rawJson: unknown,
  query: string,
  results: readonly Source[],
): MapNode[] {
  if (results.length === 0) {
    return [];
  }

  let parsedObj: unknown = rawJson;
  if (typeof rawJson === 'string') {
    const trimmed = rawJson.trim();
    const fenceStripped = trimmed.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
    parsedObj = JSON.parse(fenceStripped) as unknown;
  }

  if (typeof parsedObj !== 'object' || parsedObj === null || Array.isArray(parsedObj)) {
    throw new SearchProviderError('UNAVAILABLE', 'Model geçersiz kümeleme çıktısı üretti.', true);
  }

  const rawNodes = (parsedObj as Record<string, unknown>)['nodes'];
  if (!Array.isArray(rawNodes) || rawNodes.length === 0) {
    throw new SearchProviderError('UNAVAILABLE', 'Model boş bağlam listesi döndürdü.', true);
  }

  const validSourceMap = new Map<Id, Source>();
  for (const src of results) {
    validSourceMap.set(src.id, src);
  }

  const sanitizedDrafts: Array<{
    label: string;
    description: string;
    subquery: string;
    resultIds: Id[];
  }> = [];

  const coveredIds = new Set<Id>();

  for (const item of rawNodes.slice(0, MAX_CONTEXT_NODES)) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      continue;
    }
    const rec = item as Record<string, unknown>;
    const label = cleanPlainText(rec['label'], MAX_NODE_LABEL_LENGTH);
    const description = cleanPlainText(rec['description'] ?? label, MAX_NODE_DESCRIPTION_LENGTH);
    const subquery = cleanPlainText(rec['subquery'] ?? `${query} ${label}`, MAX_QUERY_LENGTH);

    const rawResultIds = Array.isArray(rec['resultIds']) ? rec['resultIds'] : [];
    const uniqueValidIds: Id[] = [];
    const localSeen = new Set<Id>();

    for (const candidateId of rawResultIds) {
      if (
        typeof candidateId === 'string' &&
        validSourceMap.has(candidateId) &&
        !localSeen.has(candidateId)
      ) {
        localSeen.add(candidateId);
        coveredIds.add(candidateId);
        uniqueValidIds.push(candidateId);
      }
    }

    if (label.length > 0 && subquery.length > 0 && uniqueValidIds.length > 0) {
      sanitizedDrafts.push({
        label,
        description: description.length > 0 ? description : label,
        subquery,
        resultIds: uniqueValidIds,
      });
    }
  }

  if (sanitizedDrafts.length === 0) {
    throw new SearchProviderError(
      'UNAVAILABLE',
      'Model çıktısında geçerli kaynak eşleşmesi bulunamadı.',
      true,
    );
  }

  // Ensure 100% of search results are covered by assigning any omitted source to the best matching node
  const uncoveredSources = results.filter((src) => !coveredIds.has(src.id));
  if (uncoveredSources.length > 0) {
    const nodeTexts = sanitizedDrafts.map(
      (draft) => `${draft.label} ${draft.description} ${draft.subquery}`,
    );
    const sourceTexts = uncoveredSources.map((src) => `${src.title} ${src.snippet}`);
    const allVectors = buildTfIdfVectors([...nodeTexts, ...sourceTexts]);
    const nodeVectors = allVectors.slice(0, sanitizedDrafts.length);
    const uncoveredVectors = allVectors.slice(sanitizedDrafts.length);

    uncoveredSources.forEach((src, idx) => {
      const srcVec = uncoveredVectors[idx] ?? new Map<string, number>();
      let bestNodeIdx = 0;
      let bestScore = -1;

      nodeVectors.forEach((nodeVec, nodeIdx) => {
        const sim = cosineSimilarity(srcVec, nodeVec);
        if (sim > bestScore) {
          bestScore = sim;
          bestNodeIdx = nodeIdx;
        }
      });

      sanitizedDrafts[bestNodeIdx]?.resultIds.push(src.id);
    });
  }

  return sanitizedDrafts.map((draft, idx) => ({
    id: `node_${idx + 1}`,
    label: draft.label,
    description: draft.description,
    subquery: draft.subquery,
    resultIds: draft.resultIds,
    position: computeConcentricPosition(idx, sanitizedDrafts.length),
  }));
}

export interface CloudLlmClustererOptions {
  getApiKey: () => string | null | undefined;
  isConsentGranted: () => boolean;
  endpoint?: string;
  model?: string;
  fetchImpl?: FetchLike;
  defaultTimeoutMs?: number;
}

export class CloudLlmClusterer implements ContextClusterer {
  public readonly mode: ClusteringMode = 'llm';
  private readonly getApiKey: () => string | null | undefined;
  private readonly isConsentGranted: () => boolean;
  private readonly endpoint: string;
  private readonly model: string;
  private readonly fetchImpl: FetchLike;
  private readonly defaultTimeoutMs: number;

  public constructor(options: CloudLlmClustererOptions) {
    this.getApiKey = options.getApiKey;
    this.isConsentGranted = options.isConsentGranted;
    this.endpoint = options.endpoint ?? 'https://api.openai.com/v1/chat/completions';
    this.model = options.model ?? 'gpt-4o-mini';
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? 4500;
  }

  public isConfigured(): boolean {
    const key = this.getApiKey();
    return (
      this.isConsentGranted() &&
      typeof key === 'string' &&
      key.trim().length > 0 &&
      isAllowedNavigationUrl(this.endpoint)
    );
  }

  public async cluster(
    query: string,
    results: readonly Source[],
    options: ClusteringRequestOptions = {},
  ): Promise<MapNode[]> {
    if (!this.isConsentGranted()) {
      throw new SearchProviderError(
        'DENIED',
        'Bulut LLM kullanımı için kullanıcı gizlilik onayı verilmemiş.',
        false,
      );
    }
    const apiKey = this.getApiKey()?.trim();
    if (!apiKey) {
      throw new SearchProviderError(
        'PROVIDER_AUTH',
        'Bulut LLM API anahtarı yapılandırılmamış.',
        false,
      );
    }
    if (!isAllowedNavigationUrl(this.endpoint)) {
      throw new SearchProviderError('INVALID_INPUT', 'Bulut LLM uç noktası geçersiz.', false);
    }
    if (results.length === 0) {
      return [];
    }

    const payload = buildPrivacyBoundedClusteringPayload(query, results);
    const response = await executeBoundedFetch(
      this.fetchImpl,
      new URL(this.endpoint),
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: this.model,
          temperature: 0.1,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: buildSystemInstruction() },
            { role: 'user', content: JSON.stringify(payload) },
          ],
        }),
      },
      options.timeoutMs ?? this.defaultTimeoutMs,
      options.signal,
    );

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new SearchProviderError('PROVIDER_AUTH', 'LLM kimlik doğrulaması başarısız.', false);
      }
      if (response.status === 429) {
        throw new SearchProviderError('RATE_LIMIT', 'LLM istek sınırına ulaşıldı.', true);
      }
      throw new SearchProviderError('UNAVAILABLE', 'Bulut LLM yanıt veremedi.', true);
    }

    const body: unknown = await response.json();
    const content = extractOpenAiMessageContent(body);
    return repairAndValidateModelNodes(content, query, results);
  }

  public async testConnection(
    signal?: AbortSignal,
  ): Promise<{ status: ConnectionStatus; latencyMs: number }> {
    const started = performance.now();
    if (!this.isConfigured()) {
      return { status: 'unavailable', latencyMs: 0 };
    }
    try {
      const sample: Source[] = [
        {
          id: 'src_1_health',
          title: 'Context Browser Architecture',
          url: 'https://example.com/arch',
          snippet: 'Semantic clustering health check.',
        },
      ];
      const opts: ClusteringRequestOptions = { timeoutMs: 3500 };
      if (signal) {
        opts.signal = signal;
      }
      await this.cluster('context browser', sample, opts);
      return { status: 'ok', latencyMs: Math.round(performance.now() - started) };
    } catch (error: unknown) {
      if (error instanceof SearchProviderError) {
        if (error.code === 'PROVIDER_AUTH') {
          return { status: 'auth_error', latencyMs: Math.round(performance.now() - started) };
        }
        if (error.code === 'RATE_LIMIT') {
          return { status: 'rate_limited', latencyMs: Math.round(performance.now() - started) };
        }
      }
      return { status: 'unavailable', latencyMs: Math.round(performance.now() - started) };
    }
  }
}

export interface OllamaClustererOptions {
  getBaseUrl: () => string | null | undefined;
  model?: string;
  fetchImpl?: FetchLike;
  defaultTimeoutMs?: number;
}

export class OllamaClusterer implements ContextClusterer {
  public readonly mode: ClusteringMode = 'ollama';
  private readonly getBaseUrl: () => string | null | undefined;
  private readonly model: string;
  private readonly fetchImpl: FetchLike;
  private readonly defaultTimeoutMs: number;

  public constructor(options: OllamaClustererOptions) {
    this.getBaseUrl = options.getBaseUrl;
    this.model = options.model ?? 'llama3.2';
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? 5000;
  }

  public isConfigured(): boolean {
    const baseUrl = this.getBaseUrl()?.trim();
    return typeof baseUrl === 'string' && isAllowedNavigationUrl(baseUrl);
  }

  public async cluster(
    query: string,
    results: readonly Source[],
    options: ClusteringRequestOptions = {},
  ): Promise<MapNode[]> {
    const baseUrl = this.getBaseUrl()?.trim();
    if (!baseUrl || !isAllowedNavigationUrl(baseUrl)) {
      throw new SearchProviderError(
        'UNAVAILABLE',
        'Ollama yerel sunucu adresi yapılandırılmamış.',
        false,
      );
    }
    if (results.length === 0) {
      return [];
    }

    const payload = buildPrivacyBoundedClusteringPayload(query, results);
    const chatUrl = new URL('/api/chat', baseUrl);

    const response = await executeBoundedFetch(
      this.fetchImpl,
      chatUrl,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          model: this.model,
          stream: false,
          format: 'json',
          messages: [
            { role: 'system', content: buildSystemInstruction() },
            { role: 'user', content: JSON.stringify(payload) },
          ],
        }),
      },
      options.timeoutMs ?? this.defaultTimeoutMs,
      options.signal,
    );

    if (!response.ok) {
      throw new SearchProviderError('UNAVAILABLE', 'Ollama kümeleme yanıtı alınamadı.', true);
    }

    const body: unknown = await response.json();
    const content = extractOllamaMessageContent(body);
    return repairAndValidateModelNodes(content, query, results);
  }

  public async testConnection(
    signal?: AbortSignal,
  ): Promise<{ status: ConnectionStatus; latencyMs: number }> {
    const started = performance.now();
    const baseUrl = this.getBaseUrl()?.trim();
    if (!baseUrl || !isAllowedNavigationUrl(baseUrl)) {
      return { status: 'unavailable', latencyMs: 0 };
    }
    try {
      const tagsUrl = new URL('/api/tags', baseUrl);
      const response = await executeBoundedFetch(
        this.fetchImpl,
        tagsUrl,
        { method: 'GET', headers: { Accept: 'application/json' } },
        2500,
        signal,
      );
      return {
        status: response.ok ? 'ok' : 'unavailable',
        latencyMs: Math.round(performance.now() - started),
      };
    } catch {
      return { status: 'unavailable', latencyMs: Math.round(performance.now() - started) };
    }
  }
}

export interface FallbackClusteringOptions {
  preferredMode?: ClusteringMode;
  cloudLlm?: ContextClusterer;
  ollama?: ContextClusterer;
  tfidf?: ContextClusterer;
}

export class FallbackClusteringOrchestrator {
  private preferredMode: ClusteringMode;
  private readonly cloudLlm: ContextClusterer | undefined;
  private readonly ollama: ContextClusterer | undefined;
  private readonly tfidf: ContextClusterer;

  public constructor(options: FallbackClusteringOptions = {}) {
    this.preferredMode = options.preferredMode ?? 'llm';
    this.cloudLlm = options.cloudLlm;
    this.ollama = options.ollama;
    this.tfidf = options.tfidf ?? new TfIdfContextClusterer();
  }

  public setPreferredMode(mode: ClusteringMode): void {
    this.preferredMode = mode;
  }

  public getPreferredMode(): ClusteringMode {
    return this.preferredMode;
  }

  public getClusterer(mode: ClusteringMode): ContextClusterer | undefined {
    if (mode === 'llm') {
      return this.cloudLlm;
    }
    if (mode === 'ollama') {
      return this.ollama;
    }
    return this.tfidf;
  }

  public async clusterWithFallback(
    query: string,
    results: readonly Source[],
    options: ClusteringRequestOptions = {},
  ): Promise<ClusterResultOutput> {
    if (options.signal?.aborted) {
      throw new SearchProviderError('CANCELLED', 'Kümeleme isteği iptal edildi.', false);
    }

    if (results.length === 0) {
      return { nodes: [], mode: this.resolveActiveFallbackMode() };
    }

    const candidates = this.buildCandidateChain();

    for (const candidate of candidates) {
      try {
        const nodes = await candidate.cluster(query, results, options);
        return { nodes, mode: candidate.mode };
      } catch (error: unknown) {
        if (
          options.signal?.aborted ||
          (error instanceof SearchProviderError && error.code === 'CANCELLED')
        ) {
          throw new SearchProviderError('CANCELLED', 'Kümeleme isteği iptal edildi.', false);
        }

        logger.warn('Clusterer failed; falling back to next local/offline clusterer', {
          failedMode: candidate.mode,
          reason: sanitizeErrorMessage(error),
        });
      }
    }

    const fallbackNodes = await this.tfidf.cluster(query, results, options);
    return { nodes: fallbackNodes, mode: 'tfidf' };
  }

  private resolveActiveFallbackMode(): ClusteringMode {
    const chain = this.buildCandidateChain();
    return chain[0]?.mode ?? 'tfidf';
  }

  private buildCandidateChain(): ContextClusterer[] {
    const chain: ContextClusterer[] = [];
    if (this.preferredMode === 'llm') {
      if (this.cloudLlm?.isConfigured()) {
        chain.push(this.cloudLlm);
      }
      if (this.ollama?.isConfigured()) {
        chain.push(this.ollama);
      }
    } else if (this.preferredMode === 'ollama') {
      if (this.ollama?.isConfigured()) {
        chain.push(this.ollama);
      }
    }
    chain.push(this.tfidf);
    return chain;
  }
}

function extractOpenAiMessageContent(body: unknown): string {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new SearchProviderError('UNAVAILABLE', 'Geçersiz LLM yanıt biçimi.', true);
  }
  const choices = (body as Record<string, unknown>)['choices'];
  if (!Array.isArray(choices) || choices.length === 0) {
    throw new SearchProviderError('UNAVAILABLE', 'LLM yanıtında seçim bulunamadı.', true);
  }
  const firstChoice: unknown = choices[0];
  if (typeof firstChoice !== 'object' || firstChoice === null) {
    throw new SearchProviderError('UNAVAILABLE', 'Geçersiz LLM seçim nesnesi.', true);
  }
  const message = (firstChoice as Record<string, unknown>)['message'];
  if (typeof message !== 'object' || message === null) {
    throw new SearchProviderError('UNAVAILABLE', 'LLM mesaj alanı eksik.', true);
  }
  const content = (message as Record<string, unknown>)['content'];
  if (typeof content !== 'string' || content.trim().length === 0) {
    throw new SearchProviderError('UNAVAILABLE', 'LLM mesaj içeriği boş.', true);
  }
  return content;
}

function extractOllamaMessageContent(body: unknown): string {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new SearchProviderError('UNAVAILABLE', 'Geçersiz Ollama yanıt biçimi.', true);
  }
  const message = (body as Record<string, unknown>)['message'];
  if (typeof message === 'object' && message !== null) {
    const content = (message as Record<string, unknown>)['content'];
    if (typeof content === 'string' && content.trim().length > 0) {
      return content;
    }
  }
  const responseText = (body as Record<string, unknown>)['response'];
  if (typeof responseText === 'string' && responseText.trim().length > 0) {
    return responseText;
  }
  throw new SearchProviderError('UNAVAILABLE', 'Ollama yanıt içeriği boş.', true);
}
