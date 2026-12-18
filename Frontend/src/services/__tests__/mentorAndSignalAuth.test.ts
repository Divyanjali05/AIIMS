import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Capacitor } from '@capacitor/core';
import { setAuthToken } from '../../api/client';
import { AIMentorProvider, MentorService } from '../mentorProvider';
import { ArXivHuggingFaceIngestionAdapter } from '../signalIngestionAdapter';
import type { LearnerProfileContext } from '../learnerProfileContext';
import type { LearnerState } from '../../context/LearnerContext';

function createSampleProfileContext(): LearnerProfileContext {
  return {
    profile: {
      name: 'Test Learner',
      role: 'Student',
      targetGoal: 'Master AI Engineering',
      stage: 'Analysis',
    },
    assessment: {
      isCompleted: true,
      completedAt: '2026-12-01T00:00:00.000Z',
      scores: {
        usageFrequency: 80,
        evaluationCapability: 75,
        workflowDesign: 65,
        strategicVision: 70,
        mentorshipReadiness: 60,
      },
      topCapability: 'Evaluation Capability',
      growthArea: 'Workflow Design',
      answeredQuestionsCount: 25,
    },
    clarity: {
      status: 'completed',
      selectedTopic: 'Prompt Engineering',
      completedTopics: ['Prompt Engineering'],
      reflectionsCount: 1,
      latestReflection: 'Reflected on constraints',
    },
    focus: {
      status: 'active',
      activeFocusTrack: 'Prompt Engineering',
      candidateFocusTrack: 'Prompt Engineering',
      history: [],
      activatedAt: '2026-12-02T00:00:00.000Z',
    },
    radar: {
      followedSignalCount: 1,
      investigatedSignalIds: [],
    },
    investigation: {
      isCompleted: false,
      selectedSignalId: null,
      userNotesCount: 0,
      latestNote: null,
    },
    relevance: { status: 'unlocked' },
    aiWallet: {
      toolCount: 0,
      primaryCategories: [],
      toolkitGaps: [],
      toolFamiliarityCount: {},
      currentTools: [],
    },
    journeyProgress: {
      completedStagesCount: 2,
      currentStageName: 'Analysis',
      progressPercent: 40,
      statusLabel: 'Analyzing',
    },
  };
}

function createSampleLearnerState(): LearnerState {
  return {
    profile: {
      id: 'usr-test-1',
      name: 'Test Learner',
      role: 'learner',
      college: 'MIT',
      track: 'Student',
      targetGoal: 'Master AI Engineering',
      stage: 'Analysis',
      aiimsCredits: 500,
    },
    assessment: {
      status: 'completed',
      answers: {},
      scores: {
        usageFrequency: 80,
        evaluationCapability: 75,
        workflowDesign: 65,
        strategicVision: 70,
        mentorshipReadiness: 60,
      },
    },
    analysis: {
      topCapability: 'Evaluation Capability',
      growthArea: 'Workflow Design',
    },
    clarity: {
      status: 'active',
      selectedAreas: ['Prompt Engineering'],
      completedTopics: ['Prompt Engineering'],
      reflections: { 'Prompt Engineering': 'Done' },
    },
    focus: {
      status: 'active',
      selectedTrack: 'Prompt Engineering',
      history: [],
    },
    radar: {
      followedSignalIds: [],
      investigatedSignalIds: [],
    },
    investigation: {
      status: 'unlocked',
      userNotes: {},
    },
    relevance: { status: 'unlocked' },
    mentor: { status: 'unlocked' },
    notifications: [],
  } as unknown as LearnerState;
}

describe('Phase 3 Regression: Shared Authenticated apiFetch & Response Parsing', () => {
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    setAuthToken(null);
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(false);
    vi.stubGlobal('window', {
      location: {
        origin: 'https://app.aiims.test',
        protocol: 'https:',
        hostname: 'app.aiims.test',
      },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal('document', {
      cookie: 'aiims_csrf=browser-csrf-token-123',
    });
  });

  afterEach(() => {
    setAuthToken(null);
    vi.unstubAllGlobals();
    if (originalWindow !== undefined) globalThis.window = originalWindow;
    if (originalDocument !== undefined) globalThis.document = originalDocument;
    if (originalFetch !== undefined) globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('AIMentorProvider transmits credentials: include, X-CSRF-Token, and device headers on web', async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => {
      return new Response(
        JSON.stringify({
          message: 'Stay focused on measurable rubric design.',
          observationType: 'observation',
          relatedStage: 'Analysis',
          provider: 'ai_service',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const provider = new AIMentorProvider();
    const res = await provider.getObservation(
      createSampleProfileContext(),
      createSampleLearnerState()
    );

    expect(res.provider).toBe('ai_service');
    expect(res.message).toContain('measurable rubric design');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toMatch(/\/api\/ai\/mentor$/);
    expect(init?.credentials).toBe('include');
    const headers = (init?.headers || {}) as Record<string, string>;
    expect(headers['X-CSRF-Token']).toBe('browser-csrf-token-123');
    expect(headers['Content-Type']).toBe('application/json');
  });

  it('AIMentorProvider & SignalIngestionAdapter attach Bearer + X-Client: mobile on native mobile and reject poisoned localStorage origins', async () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    setAuthToken('mobile-jwt-token-xyz');

    const storage = new Map<string, string>([
      ['aiims_api_base_url', 'https://attacker.example/api'],
    ]);
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storage.set(k, v);
      },
      removeItem: (k: string) => {
        storage.delete(k);
      },
    });

    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).endsWith('/ai/mentor')) {
        return new Response(
          JSON.stringify({
            message: 'Use explicit evaluation criteria.',
            observationType: 'observation',
            relatedStage: 'Analysis',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const adapter = new ArXivHuggingFaceIngestionAdapter();
    const signals = await adapter.fetchLatestSignals();
    expect(signals.length).toBeGreaterThan(0);

    const mentorProvider = new AIMentorProvider();
    const mentorRes = await mentorProvider.getObservation(
      createSampleProfileContext(),
      createSampleLearnerState()
    );
    expect(mentorRes.provider).toBe('ai_service');

    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const [calledUrl, init] of fetchMock.mock.calls as Array<[string, RequestInit?]>) {
      expect(String(calledUrl)).not.toContain('attacker.example');
      const headers = (init?.headers || {}) as Record<string, string>;
      expect(headers['Authorization']).toBe('Bearer mobile-jwt-token-xyz');
      expect(headers['X-Client']).toBe('mobile');
    }
  });

  it('MentorService handles HTTP 500 non-JSON HTML and malformed JSON 200 without SyntaxError and activates DeterministicMentorProvider fallback', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response('<html><body>502 Bad Gateway</body></html>', {
          status: 500,
          statusText: 'Internal Server Error',
          headers: { 'Content-Type': 'text/html' },
        });
      })
    );

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fallback500 = await MentorService.getMentorObservation(
      createSampleProfileContext(),
      createSampleLearnerState(),
      'How should I structure evals?'
    );
    expect(fallback500.provider).toBe('deterministic');
    expect(fallback500.message).toContain('Prompt Engineering');
    expect(warnSpy).toHaveBeenCalled();

    // Also verify HTTP 200 returning invalid HTML/non-JSON does NOT throw unhandled SyntaxError
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response('<html>Proxy Intercept</html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        });
      })
    );

    const provider = new AIMentorProvider();
    await expect(
      provider.getObservation(createSampleProfileContext(), createSampleLearnerState())
    ).rejects.toThrow('AI Mentor API returned malformed or non-compliant response');

    const fallback200 = await MentorService.getMentorObservation(
      createSampleProfileContext(),
      createSampleLearnerState()
    );
    expect(fallback200.provider).toBe('deterministic');

    // Network failure (e.g. offline/DNS failure) also falls back without crashing callers
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      })
    );
    const fallbackNetwork = await MentorService.getMentorObservation(
      createSampleProfileContext(),
      createSampleLearnerState()
    );
    expect(fallbackNetwork.provider).toBe('deterministic');
  });

  it('ArXivHuggingFaceIngestionAdapter handles HTTP 500 HTML, non-JSON 200, malformed payloads, network failure, and valid arrays cleanly', async () => {
    const adapter = new ArXivHuggingFaceIngestionAdapter();

    // 1. Valid normalized response preserves all fields and skips invalid array items
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response(
          JSON.stringify([
            null,
            {
              id: 'sig-live-1',
              title: 'Tool Calling Benchmark Shift',
              category: 'Model Release',
              summary: 'Structured outputs improved accuracy.',
              isFollowed: true,
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      })
    );

    const liveSignals = await adapter.fetchLatestSignals();
    expect(liveSignals).toHaveLength(1);
    expect(liveSignals[0]!.id).toBe('sig-live-1');
    expect(liveSignals[0]!.isFollowed).toBe(true);

    // 2. Non-JSON 500 response triggers static fallback gracefully without unhandled JSON parse errors
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response('<html>500 Error</html>', {
          status: 500,
          headers: { 'Content-Type': 'text/html' },
        });
      })
    );

    const fallback500 = await adapter.fetchLatestSignals();
    expect(fallback500.length).toBeGreaterThanOrEqual(3);
    expect(fallback500[0]!.id).toBe('sig-1');
    expect(warnSpy).toHaveBeenCalled();

    // 3. HTTP 200 with malformed/non-JSON body also falls back cleanly
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response('not-json', {
          status: 200,
          headers: { 'Content-Type': 'text/plain' },
        });
      })
    );

    const fallbackBadJson = await adapter.fetchLatestSignals();
    expect(fallbackBadJson.length).toBeGreaterThanOrEqual(3);
    expect(fallbackBadJson[0]!.id).toBe('sig-1');

    // 4. Malformed JSON primitive/array of invalid entries and network failure fall back safely
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response(JSON.stringify({ unexpected: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      })
    );
    const fallbackMalformedObj = await adapter.fetchLatestSignals();
    expect(fallbackMalformedObj.length).toBeGreaterThanOrEqual(3);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('NetworkError when attempting to fetch resource');
      })
    );
    const fallbackNetwork = await adapter.fetchLatestSignals();
    expect(fallbackNetwork.length).toBeGreaterThanOrEqual(3);
    expect(fallbackNetwork[0]!.id).toBe('sig-1');
  });
});
