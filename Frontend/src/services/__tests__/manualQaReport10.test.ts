import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FormattedText } from '../../components/common/FormattedText';
import { getGrowthAreas } from '../../components/analysis/GrowthAreas';
import type { AITool } from '../../types';
import {
  clearAllDrafts,
  draftKeyFor,
  hasOwnDraft,
  readDraft,
  setDraftOwner,
  writeDraft,
} from '../../utils/draftStorage';
import { splitColumnBlocks } from '../../utils/materialContent';
import { suggestTools } from '../promptToolAnalysis';

describe('QA report 10 BUG-004: drafts belong to one learner', () => {
  beforeEach(() => {
    const store: Record<string, string> = {};
    Object.defineProperties(store, {
      getItem: { value: (k: string) => (k in store ? store[k] : null) },
      setItem: { value: (k: string, v: string) => (store[k] = String(v)) },
      removeItem: { value: (k: string) => delete store[k] },
    });
    vi.stubGlobal('localStorage', store);
    setDraftOwner('');
  });

  it('hides a draft from the next learner on the same browser', () => {
    setDraftOwner('learner_a');
    writeDraft(draftKeyFor('aiims_focus_draft_q1'), 'my answer');
    setDraftOwner('learner_b');
    expect(readDraft(draftKeyFor('aiims_focus_draft_q1'))).toBe('');
    expect(hasOwnDraft('aiims_focus_draft_')).toBe(false);
    setDraftOwner('learner_a');
    expect(readDraft(draftKeyFor('aiims_focus_draft_q1'))).toBe('my answer');
  });

  it('removes drafts without an owner at sign-in and every draft at sign-out', () => {
    writeDraft('aiims_clarity_draft_q1', 'old');
    writeDraft('aiims_theme', 'dark');
    setDraftOwner('learner_a');
    expect(readDraft('aiims_clarity_draft_q1')).toBe('');
    writeDraft(draftKeyFor('aiims_clarity_draft_q1'), 'new');
    clearAllDrafts();
    expect(hasOwnDraft('aiims_clarity_draft_')).toBe(false);
    expect(readDraft('aiims_theme')).toBe('dark');
  });
});

const tool = (id: string, extra: Partial<AITool>): AITool =>
  ({
    id,
    name: id,
    category: '',
    description: '',
    tasks: [],
    capabilities: [],
    strengths: [],
    domains: [],
    pricingDetails: { type: 'FREE', freeTierAvailable: true, verified: true },
    verificationStatus: 'VERIFIED',
    ...extra,
  }) as unknown as AITool;

describe('QA report 10 BUG-014: prompt analysis suggests related tools only', () => {
  const catalog = [
    tool('fish-audio', {
      category: 'audio-voice' as never,
      domains: ['audio-voice', 'agentic-coding'],
      capabilities: ['Voice Generation', 'Voice Cloning'],
      description: 'Voice model with an API for interactive applications.',
    }),
    tool('cursor', { category: 'Agentic Coding' as never, tasks: ['Write Python code'] }),
    tool('chat', {
      category: 'Reasoning & Writing' as never,
      tasks: ['Generate boilerplate code'],
      capabilities: ['Code Generation'],
    }),
  ];

  it('does not offer a voice tool for a coding prompt', () => {
    const ids = suggestTools('Write code for a chatbot.', catalog, []).recommendedTools.map(
      (r) => r.tool.id
    );
    expect(ids).toEqual(['cursor', 'chat']);
  });

  it('still offers it for a voice prompt', () => {
    const [first] = suggestTools('Create a voice over', catalog, []).recommendedTools;
    expect(first.tool.id).toBe('fish-audio');
  });
});

describe('QA report 10 BUG-033: a low score always says what to improve', () => {
  it('gives a next step when scoring found no gap', () => {
    expect(getGrowthAreas({ capabilityKey: 'checkingAI', score: 40 }, {})).toHaveLength(1);
    expect(getGrowthAreas({ capabilityKey: 'checkingAI', score: 80 }, {})).toEqual([]);
  });
});

describe('QA report 10 BUG-042: AI output is formatted without running its HTML', () => {
  const render = (text: string) => renderToStaticMarkup(createElement(FormattedText, { text }));

  it('formats bold, italic and bullets', () => {
    const html = render('* **Plan** the work\n* a *small* step');
    expect(html).toContain('<strong>Plan</strong>');
    expect(html).toContain('<em>small</em>');
    expect(html).not.toContain('*');
  });

  it('leaves multiplication alone and escapes HTML', () => {
    const html = render('2*3*4 and 2 * 3 * 4 <img src=x onerror=alert(1)>');
    expect(html).toContain('2*3*4 and 2 * 3 * 4');
    expect(html).not.toContain('<img');
  });
});

describe('QA report 10 BUG-066: study guide columns', () => {
  it('reads columns lined up with spaces, including a one-space gap', () => {
    const text = [
      'THREAT MODELLING',
      '',
      '  What are we building?     Draw the parts.',
      '  What will we do about it? Reduce the risk.',
      '',
      'Read more.',
    ].join('\n');
    expect(splitColumnBlocks(text)).toEqual([
      { text: 'THREAT MODELLING\n' },
      {
        rows: [
          ['What are we building?', 'Draw the parts.'],
          ['What will we do about it?', 'Reduce the risk.'],
        ],
      },
      { text: '\nRead more.' },
    ]);
  });

  it('keeps ordinary text and code blocks as they are', () => {
    const text = 'One sentence.  Another one.\nA longer paragraph.\n```\na  b\nc  d\n```';
    expect(splitColumnBlocks(text)).toEqual([{ text }]);
  });
});
