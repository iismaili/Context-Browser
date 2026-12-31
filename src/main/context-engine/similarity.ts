import {
  DEFAULT_CROSS_LINKS_LIMIT,
  MAX_CROSS_LINKS_LIMIT,
  MIN_CROSS_LINK_SIMILARITY,
  type ContextMap,
  type CrossLink,
  type CrossLinksPage,
  type MapNode,
} from '../../shared/context-contracts';
import { buildTfIdfVectors, cosineSimilarity, tokenizeTerms } from './clustering';
import { sourceIdentityKey } from './source-quality';

export interface CrossLinkEngineOptions {
  threshold?: number;
}

interface NodeDescriptor {
  mapId: string;
  nodeId: string;
  text: string;
  tokens: Set<string>;
  urls: Set<string>;
}

function isDirectTreeRelative(mapA: ContextMap, mapB: ContextMap): boolean {
  return mapA.parentMapId === mapB.id || mapB.parentMapId === mapA.id;
}

function buildNodeDescriptor(map: ContextMap, node: MapNode): NodeDescriptor {
  const urlById = new Map<string, string>();
  for (const src of map.results) {
    urlById.set(src.id, sourceIdentityKey(src.url));
  }

  const urls = new Set<string>();
  const relatedTitles: string[] = [];
  for (const resId of node.resultIds) {
    const url = urlById.get(resId);
    if (url) {
      urls.add(url);
    }
    const found = map.results.find((item) => item.id === resId);
    if (found) {
      relatedTitles.push(found.title);
    }
  }

  const text = `${node.label} ${node.label} ${node.description} ${node.subquery} ${relatedTitles.join(' ')}`;
  const tokens = new Set(tokenizeTerms(text));

  return {
    mapId: map.id,
    nodeId: node.id,
    text,
    tokens,
    urls,
  };
}

function jaccardSimilarity(setA: ReadonlySet<string>, setB: ReadonlySet<string>): number {
  if (setA.size === 0 || setB.size === 0) {
    return 0;
  }
  let intersection = 0;
  for (const item of setA) {
    if (setB.has(item)) {
      intersection += 1;
    }
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function parseOffsetCursor(cursor?: string): number | null {
  if (cursor === undefined) {
    return 0;
  }
  const match = /^offset:(\d+)$/.exec(cursor);
  if (!match) {
    return null;
  }
  const parsed = Number(match[1]);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    return null;
  }
  return parsed;
}

/**
 * Computes semantic cross-links across distinct ContextMaps (excluding self and direct
 * parent/child derivation edges per P08-04) with similarity >= 0.75.
 */
export class CrossLinkSimilarityEngine {
  private readonly threshold: number;

  public constructor(options: CrossLinkEngineOptions = {}) {
    this.threshold = options.threshold ?? MIN_CROSS_LINK_SIMILARITY;
  }

  public computeCrossLinks(
    sourceMap: ContextMap,
    allMaps: readonly ContextMap[],
    options: { cursor?: string; limit?: number } = {},
  ): CrossLinksPage | null {
    const offset = parseOffsetCursor(options.cursor);
    if (offset === null) {
      return null;
    }

    const limit = Math.min(
      MAX_CROSS_LINKS_LIMIT,
      Math.max(1, options.limit ?? DEFAULT_CROSS_LINKS_LIMIT),
    );

    const candidateMaps = allMaps.filter(
      (candidate) =>
        candidate.id !== sourceMap.id &&
        !isDirectTreeRelative(sourceMap, candidate) &&
        candidate.nodes.length > 0,
    );

    if (sourceMap.nodes.length === 0 || candidateMaps.length === 0) {
      return { items: [], nextCursor: null };
    }

    const sourceDescriptors = sourceMap.nodes.map((node) => buildNodeDescriptor(sourceMap, node));
    const candidateDescriptors: NodeDescriptor[] = [];
    for (const candidateMap of candidateMaps) {
      for (const node of candidateMap.nodes) {
        candidateDescriptors.push(buildNodeDescriptor(candidateMap, node));
      }
    }

    const corpus = [
      ...sourceDescriptors.map((d) => d.text),
      ...candidateDescriptors.map((d) => d.text),
    ];
    const vectors = buildTfIdfVectors(corpus);
    const sourceVectors = vectors.slice(0, sourceDescriptors.length);
    const candidateVectors = vectors.slice(sourceDescriptors.length);

    const matches: CrossLink[] = [];

    sourceDescriptors.forEach((srcDesc, srcIdx) => {
      const srcVec = sourceVectors[srcIdx] ?? new Map<string, number>();

      candidateDescriptors.forEach((candDesc, candIdx) => {
        const candVec = candidateVectors[candIdx] ?? new Map<string, number>();
        const tfidfCos = cosineSimilarity(srcVec, candVec);
        const tokenJaccard = jaccardSimilarity(srcDesc.tokens, candDesc.tokens);
        const urlOverlap = jaccardSimilarity(srcDesc.urls, candDesc.urls);

        // Weighted hybrid semantic similarity bounded in [0, 1]
        const blended = Math.min(1, tfidfCos * 0.65 + tokenJaccard * 0.35 + urlOverlap * 0.25);
        const rounded = Number(blended.toFixed(4));

        if (rounded >= this.threshold) {
          matches.push({
            sourceMapId: srcDesc.mapId,
            sourceNodeId: srcDesc.nodeId,
            targetMapId: candDesc.mapId,
            targetNodeId: candDesc.nodeId,
            similarity: rounded,
          });
        }
      });
    });

    matches.sort((a, b) => {
      if (b.similarity !== a.similarity) {
        return b.similarity - a.similarity;
      }
      if (a.targetMapId !== b.targetMapId) {
        return a.targetMapId.localeCompare(b.targetMapId);
      }
      return a.targetNodeId.localeCompare(b.targetNodeId);
    });

    const pageItems = matches.slice(offset, offset + limit);
    const nextOffset = offset + limit;
    const nextCursor = nextOffset < matches.length ? `offset:${nextOffset}` : null;

    return {
      items: pageItems,
      nextCursor,
    };
  }
}
