import { RadarSignal } from '../types';
import { apiFetch, getApiBaseUrl, getAuthHeaders, parseApiJsonResponse } from '../api/client';

/**
 * Signal Ingestion Pipeline Architecture:
 * Signal Source -> Ingestion Adapter -> Normalizer -> RadarSignal -> Relevance Engine -> RadarScreen
 */

export interface ISignalIngestionAdapter {
  fetchLatestSignals(): Promise<RadarSignal[]>;
}

export class FallbackStaticIngestionAdapter implements ISignalIngestionAdapter {
  public async fetchLatestSignals(): Promise<RadarSignal[]> {
    return [
      {
        id: 'sig-1',
        title: 'Autonomous Tool-Calling Agents Shift Core Prompting Models',
        category: 'Tech Shift',
        source: 'ArXiv AI & Tech Release Feed',
        dateTime: 'September 2026',
        summary:
          'LLM providers are shipping native agent loop capabilities, reducing the need for line-by-line user instruction in favor of high-level goal specification.',
        scaffold: {
          yesterday:
            'Single-prompt back-and-forth chat requiring manual step-by-step instructions for every action.',
          today:
            'Goal-based agent execution with dynamic tool calling, autonomous file editing, and automated verification loops.',
          whatChanged:
            'Models execute multi-turn function calls internally before returning a final verified result.',
          whosAffected:
            'Software developers, product managers, and knowledge workers relying on repetitive multi-step workflows.',
        },
        previousState: 'Single-prompt manual execution',
        currentState: 'Autonomous goal delegation & tool calling',
        relevanceContext:
          'Directly impacts your workflow design and agentic task delegation goals.',
        investigationStatus: 'uninvestigated',
        isFollowed: true,
      },
      {
        id: 'sig-2',
        title: 'Context Windows Reach 2M Tokens with Instant Retrieval (RAG Hybrid)',
        category: 'Model Release',
        source: 'AI Industry Benchmark Bulletin',
        dateTime: 'September 2026',
        summary:
          'Extremely large context windows combined with local vector RAG enable full repository reasoning without manual chunking.',
        scaffold: {
          yesterday:
            'Frequent context loss and manual document truncation to fit 8K-32K token limits.',
          today:
            'Native 2M token context windows with near 100% recall on needle-in-a-haystack benchmarks.',
          whatChanged:
            'Attention mechanisms and sparse retrieval allow instant full-codebase context inclusion.',
          whosAffected:
            'Technical architects and researchers managing large document stores or codebases.',
        },
        previousState: 'Manual chunking and limited prompt context',
        currentState: 'Full-repository zero-loss context reasoning',
        relevanceContext:
          'High relevance for critical evaluation and large document analysis capabilities.',
        investigationStatus: 'uninvestigated',
        isFollowed: false,
      },
      {
        id: 'sig-3',
        title: 'Systematic AI Output Benchmarking Becomes Standard Policy',
        category: 'Role Shift',
        source: 'Enterprise Tech Governance Report',
        dateTime: 'August 2026',
        summary:
          'Organizations are instituting mandatory verification checklists and human-in-the-loop oversight before AI-generated code is deployed.',
        scaffold: {
          yesterday:
            'Ad-hoc copy-pasting of AI outputs without structured verification or audit logs.',
          today:
            'Formal evaluation protocols requiring human sign-off on security, compliance, and factual accuracy.',
          whatChanged: 'Emphasis shifted from prompt generation speed to output evaluation rigor.',
          whosAffected:
            'All AI-assisted professionals responsibility-bound for operational compliance.',
        },
        previousState: 'Unverified copy-paste adoption',
        currentState: 'Mandatory human verification and auditability',
        relevanceContext:
          'Essential context for evaluating AI accuracy and maintaining human judgment.',
        investigationStatus: 'uninvestigated',
        isFollowed: true,
      },
    ];
  }
}

export class ArXivHuggingFaceIngestionAdapter implements ISignalIngestionAdapter {
  private fallbackAdapter = new FallbackStaticIngestionAdapter();

  public async fetchLatestSignals(): Promise<RadarSignal[]> {
    try {
      const response = await apiFetch(`${getApiBaseUrl()}/radar/signals`, {
        method: 'GET',
        headers: getAuthHeaders(),
      });
      const rawItems = await parseApiJsonResponse<unknown>(
        response,
        `Ingestion endpoint returned status ${response.status}`
      );

      if (!response.ok) {
        const errMessage =
          rawItems &&
          typeof rawItems === 'object' &&
          'error' in rawItems &&
          typeof rawItems.error === 'string'
            ? rawItems.error
            : `Ingestion endpoint returned status ${response.status}`;
        throw new Error(errMessage);
      }

      if (!Array.isArray(rawItems) || rawItems.length === 0) {
        return await this.fallbackAdapter.fetchLatestSignals();
      }

      const readStr = (val: unknown): string | undefined =>
        typeof val === 'string' && val.trim().length > 0 ? val : undefined;

      const normalizedSignals: RadarSignal[] = rawItems
        .filter((item): item is Record<string, unknown> =>
          Boolean(item && typeof item === 'object')
        )
        .map((item, idx: number) => {
          const scaffoldRaw =
            item.scaffold && typeof item.scaffold === 'object'
              ? (item.scaffold as Record<string, unknown>)
              : {};
          const rawStatus = readStr(item.investigationStatus);
          const investigationStatus: RadarSignal['investigationStatus'] =
            rawStatus === 'in_progress' || rawStatus === 'completed' ? rawStatus : 'uninvestigated';

          return {
            id: readStr(item.id) || `sig-ingest-${idx + 1}`,
            title: readStr(item.title) || 'Untitled Technical Shift',
            category: (readStr(item.category) || 'Tech Shift') as RadarSignal['category'],
            source: readStr(item.source) || 'Technical AI Feed',
            dateTime: readStr(item.dateTime) || readStr(item.date) || 'Recent',
            summary:
              readStr(item.summary) ||
              readStr(item.description) ||
              'Technical development summary unavailable.',
            scaffold: {
              yesterday:
                readStr(scaffoldRaw.yesterday) ||
                readStr(item.yesterday) ||
                'Legacy approach requiring manual execution.',
              today:
                readStr(scaffoldRaw.today) ||
                readStr(item.today) ||
                'Modern approach utilizing AI assistance.',
              whatChanged:
                readStr(scaffoldRaw.whatChanged) ||
                readStr(item.whatChanged) ||
                'Automated capability upgrade.',
              whosAffected:
                readStr(scaffoldRaw.whosAffected) ||
                readStr(item.whosAffected) ||
                'Technical professionals.',
            },
            previousState: readStr(item.previousState),
            currentState: readStr(item.currentState),
            relevanceContext: readStr(item.relevanceContext),
            investigationStatus,
            isFollowed: !!item.isFollowed,
          };
        });

      if (normalizedSignals.length === 0) {
        return await this.fallbackAdapter.fetchLatestSignals();
      }

      return normalizedSignals;
    } catch (e) {
      console.warn('Signal Ingestion Adapter fallback activated:', e);
      return await this.fallbackAdapter.fetchLatestSignals();
    }
  }
}
