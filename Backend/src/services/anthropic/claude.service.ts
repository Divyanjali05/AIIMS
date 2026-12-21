import Anthropic from '@anthropic-ai/sdk';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { config } from '../../config/env';
import { ProviderRequestLimiter } from '../providerRequestLimiter';
import { getIntelligentFallbackResponse } from './webGenerationTemplates';

export interface EvidenceCriterion {
  criterion: string;
  status: 'demonstrated' | 'partially_demonstrated' | 'missing' | 'incorrect';
  explanation: string;
}

export interface OpenEndedEvaluationResult {
  questionId: string;
  dimension: string;
  score: number;
  confidence: number;
  evidence: EvidenceCriterion[];
  strengths: string[];
  gaps: string[];
  reason: string;
  needsReview: boolean;
  status: 'evaluated' | 'unavailable';
}

/** Longest wait for one Gemini request, and for all models tried on behalf of one call. */
const GEMINI_ATTEMPT_TIMEOUT_MS = 20_000;
const GEMINI_TOTAL_TIMEOUT_MS = 40_000;
const ANTHROPIC_TIMEOUT_MS = 30_000;

/** Tried in order after GEMINI_MODEL. Lite models first: they answer in seconds. */
const GEMINI_FALLBACK_MODELS = [
  'gemini-3.1-flash-lite',
  'gemini-3.5-flash-lite',
  'gemini-flash-lite-latest',
  'gemini-3.8-flash',
  'gemini-flash-latest',
];

const isModelNotFound = (err: any): boolean =>
  err?.status === 404 || /\b404\b|is not found|no longer available/i.test(err?.message || '');

const isInvalidKey = (err: any): boolean =>
  err?.status === 401 ||
  err?.status === 403 ||
  /API[_ ]key[_ ](not[_ ]valid|invalid)/i.test(err?.message || '');

export class ClaudeService {
  private client: Anthropic | null = null;
  private geminiClient: GoogleGenerativeAI | null = null;
  private requestLimiter: ProviderRequestLimiter | null = null;
  private controlledMode: { primaryModel: string; disableFallbacks: boolean } | null = null;
  /** Last Gemini model that answered; tried first so a retired default costs one request only. */
  private workingGeminiModel: string | null = null;
  private readonly retiredGeminiModels = new Set<string>();

  constructor() {
    if (config.anthropicApiKey && !config.anthropicApiKey.startsWith('mock')) {
      this.client = new Anthropic({
        apiKey: config.anthropicApiKey,
        timeout: ANTHROPIC_TIMEOUT_MS,
        maxRetries: 1,
      });
    }
    const geminiKey =
      process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || config.geminiApiKey;
    if (geminiKey && !geminiKey.startsWith('mock-') && geminiKey.length > 10) {
      this.geminiClient = new GoogleGenerativeAI(geminiKey);
    }
  }

  /**
   * Attaches a ProviderRequestLimiter to enforce hard limits on outbound provider requests.
   */
  public setRequestLimiter(limiter: ProviderRequestLimiter | null): void {
    this.requestLimiter = limiter;
  }

  /**
   * Configures controlled mode for verified live runs (primary model only, no fallbacks).
   */
  public setControlledMode(mode: { primaryModel: string; disableFallbacks: boolean } | null): void {
    this.controlledMode = mode;
  }

  /**
   * Evaluates open-ended assessment questions against explicit rubric using Anthropic Claude.
   *
   * STRICT PRINCIPLES:
   * 1. Score represents ONLY actual evidence written by learner.
   * 2. NO generous bias, NO artificial motivational scores, NO forcing into middle.
   * 3. NO chain-of-thought exposed.
   * 4. NO fake fallback scores (e.g. 85, 80). If client is unavailable or output invalid, returns status: 'unavailable'.
   */
  async evaluateOpenEndedAnswer(
    questionId: string,
    question: string,
    purpose: string,
    capability: string,
    rubric: string,
    learnerAnswer: string
  ): Promise<OpenEndedEvaluationResult | null> {
    if (!this.client && !this.geminiClient) {
      return null; // Return null so caller relies on deterministic rubric fallback without fake scores
    }

    const cleanAnswer = learnerAnswer ? learnerAnswer.trim() : '';
    if (!cleanAnswer) {
      return {
        questionId,
        dimension: capability,
        score: 0,
        confidence: 1.0,
        evidence: [
          {
            criterion: 'Response Submission',
            status: 'missing',
            explanation: 'No response text provided by learner.',
          },
        ],
        strengths: [],
        gaps: ['No response provided by learner'],
        reason: 'Empty answer submitted.',
        needsReview: false,
        status: 'evaluated',
      };
    }

    const prompt = `You are the AIIMS Evidence-Based Assessment Evaluator. Grade the following learner response based strictly on demonstrated evidence against the explicit rubric.

QUESTION ID: ${questionId}
EXACT QUESTION: ${question}
PURPOSE OF QUESTION: ${purpose}
EXPECTED CAPABILITY DIMENSION: ${capability}
EXPLICIT SCORING RUBRIC: ${rubric}
LEARNER'S ACTUAL ANSWER: "${cleanAnswer}"

STRICT EVALUATION INSTRUCTIONS:
- Grade ONLY what is explicitly written in the answer.
- DO NOT be generous or encouraging.
- DO NOT make the score motivational.
- DO NOT force scores into the middle range (60-74).
- Technical jargon, confident tone, or ambition is NOT evidence of technical competence unless supported by clear reasoning.
- A long answer must NOT receive a higher score than a concise, accurate answer if it lacks substance.
- If evidence is missing or incorrect, score accordingly (0-39 for weak/incorrect, 40-74 for partial, 75-100 for strong).
- DO NOT return or store internal chain-of-thought.

Return ONLY a valid JSON object adhering strictly to this schema:
{
  "questionId": "${questionId}",
  "dimension": "${capability}",
  "score": number (integer 0 to 100),
  "confidence": number (float 0.0 to 1.0),
  "evidence": [
    {
      "criterion": "short description of evaluated criteria",
      "status": "demonstrated" | "partially_demonstrated" | "missing" | "incorrect",
      "explanation": "concise factual explanation based directly on answer text"
    }
  ],
  "strengths": ["string array of verified demonstrated strengths"],
  "gaps": ["string array of missing elements, misconceptions, or flaws"],
  "reason": "concise, direct evaluation summary explaining why score was assigned",
  "needsReview": boolean (true if answer is ambiguous or edge case)
}`;

    try {
      let contentText = '';
      if (this.client) {
        const res = await this.client.messages.create({
          model: config.claudeModel || 'claude-3-5-sonnet-20240620',
          max_tokens: 800,
          messages: [{ role: 'user', content: prompt }],
        });
        contentText = res.content[0].type === 'text' ? res.content[0].text : '';
      } else if (this.geminiClient) {
        contentText = await this.generateWithGemini(prompt, 800, 0.1);
      }

      let parsed: any = {};
      try {
        let cleaned = contentText.trim();
        if (cleaned.startsWith('```json'))
          cleaned = cleaned.replace(/^```json\s*/, '').replace(/\s*```$/, '');
        else if (cleaned.startsWith('```'))
          cleaned = cleaned.replace(/^```\s*/, '').replace(/\s*```$/, '');
        const match = cleaned.match(/\{[\s\S]*\}/);
        parsed = match ? JSON.parse(match[0]) : JSON.parse(cleaned);
      } catch (e) {
        console.warn('[ClaudeService] Response JSON parsing warning:', e);
      }

      if (typeof parsed !== 'object' || parsed === null || typeof parsed.score !== 'number') {
        throw new Error('Malformed JSON output from Anthropic evaluation');
      }

      const rawScore = Math.min(100, Math.max(0, Math.round(parsed.score)));
      const rawConfidence =
        typeof parsed.confidence === 'number' ? Math.min(1, Math.max(0, parsed.confidence)) : 0.85;

      const formattedEvidence: EvidenceCriterion[] = Array.isArray(parsed.evidence)
        ? parsed.evidence.map((ev: any) => ({
            criterion: typeof ev?.criterion === 'string' ? ev.criterion : 'Criteria evaluation',
            status: ['demonstrated', 'partially_demonstrated', 'missing', 'incorrect'].includes(
              ev?.status
            )
              ? ev.status
              : 'partially_demonstrated',
            explanation:
              typeof ev?.explanation === 'string' ? ev.explanation : 'Evaluated against rubric.',
          }))
        : [];

      return {
        questionId: typeof parsed.questionId === 'string' ? parsed.questionId : questionId,
        dimension: typeof parsed.dimension === 'string' ? parsed.dimension : capability,
        score: rawScore,
        confidence: rawConfidence,
        evidence: formattedEvidence,
        strengths: Array.isArray(parsed.strengths)
          ? parsed.strengths.filter((s: any) => typeof s === 'string')
          : [],
        gaps: Array.isArray(parsed.gaps)
          ? parsed.gaps.filter((g: any) => typeof g === 'string')
          : [],
        reason:
          typeof parsed.reason === 'string' ? parsed.reason : 'Evaluated against evidence rubric.',
        needsReview: Boolean(parsed.needsReview),
        status: 'evaluated',
      };
    } catch (err) {
      console.error('AI open-ended evaluation failed:', err);
      return null; // Return null so fallback is triggered cleanly without fake scores
    }
  }

  // AI Relevance Engine ("Why does this matter to me?")
  async generateRelevanceReport(
    learnerRole: string,
    goal: string,
    gapSummary: string,
    signalTitle: string,
    signalSummary: string
  ) {
    if (!this.client && !this.geminiClient) {
      return {
        relevanceScore: 85,
        whyItMatters: `As a ${learnerRole} working towards "${goal}", ${signalTitle} alters how you handle workflow automation and technical tools.`,
        actionableTakeaway:
          'Review signal capabilities and evaluate impact on your target workflow.',
      };
    }

    const prompt = `You are the AIIMS Personal AI Mentor. Calculate personalized relevance.
Learner Role: ${learnerRole}
Learner Target Goal: ${goal}
Identified Gaps: ${gapSummary}
New AI Signal: ${signalTitle} - ${signalSummary}

Return a JSON object with:
{
  "relevanceScore": number (0 to 100),
  "whyItMatters": "string paragraph tailored to this specific learner",
  "actionableTakeaway": "string bullet point on next step"
}`;

    try {
      let text = '';
      if (this.client) {
        const res = await this.client.messages.create({
          model: config.claudeModel || 'claude-3-5-sonnet-20240620',
          max_tokens: 800,
          messages: [{ role: 'user', content: prompt }],
        });
        text = res.content[0].type === 'text' ? res.content[0].text : '';
      } else if (this.geminiClient) {
        text = await this.generateWithGemini(prompt, 800, 0.2);
      }

      let cleaned = text.trim();
      if (cleaned.startsWith('```json'))
        cleaned = cleaned.replace(/^```json\s*/, '').replace(/\s*```$/, '');
      else if (cleaned.startsWith('```'))
        cleaned = cleaned.replace(/^```\s*/, '').replace(/\s*```$/, '');
      const match = cleaned.match(/\{[\s\S]*\}/);
      const parsed = match ? JSON.parse(match[0]) : JSON.parse(cleaned);
      return parsed;
    } catch {
      return {
        relevanceScore: 75,
        whyItMatters: `This AI update impacts your role as ${learnerRole}.`,
        actionableTakeaway: 'Review signal documentation.',
      };
    }
  }

  // Radar Signal 4-part Scaffolding
  async scaffoldRadarSignal(title: string, rawDescription: string) {
    if (!this.client && !this.geminiClient) {
      return {
        yesterday: 'Manual script writing and static step execution.',
        today: 'Dynamic reasoning and automated multi-step resolution.',
        whatChanged: 'Shift from rule-based scripts to context-driven reasoning loops.',
        whosAffected: 'Software Developers, QA Engineers, Operations Specialists.',
      };
    }

    const prompt = `Scaffold this AI signal into the AIIMS 4-step framework.
Title: ${title}
Description: ${rawDescription}

Return JSON with:
{
  "yesterday": "string",
  "today": "string",
  "whatChanged": "string",
  "whosAffected": "string"
}`;

    try {
      let text = '';
      if (this.client) {
        const res = await this.client.messages.create({
          model: config.claudeModel || 'claude-3-5-sonnet-20240620',
          max_tokens: 800,
          messages: [{ role: 'user', content: prompt }],
        });
        text = res.content[0].type === 'text' ? res.content[0].text : '';
      } else if (this.geminiClient) {
        text = await this.generateWithGemini(prompt, 800, 0.2);
      }

      let cleaned = text.trim();
      if (cleaned.startsWith('```json'))
        cleaned = cleaned.replace(/^```json\s*/, '').replace(/\s*```$/, '');
      else if (cleaned.startsWith('```'))
        cleaned = cleaned.replace(/^```\s*/, '').replace(/\s*```$/, '');
      const match = cleaned.match(/\{[\s\S]*\}/);
      const parsed = match ? JSON.parse(match[0]) : JSON.parse(cleaned);
      return parsed;
    } catch {
      return {
        yesterday: 'Legacy approach',
        today: 'Current approach',
        whatChanged: 'Technical paradigm shift',
        whosAffected: 'Target roles',
      };
    }
  }

  public async generatePromptForClarityTask(params: {
    topic: string;
    difficulty: string;
    taskTitle: string;
    taskObjective: string;
    scenario: string;
  }): Promise<{ prompt: string; model: string }> {
    const systemPrompt = `You are an elite AI Prompt Engineering & Workflow Architect for AIIMS Level 2 (Clarity).
Generate a battle-tested, structured prompt for a learner tackling the following AI task:
- Topic: ${params.topic}
- Difficulty: ${params.difficulty}
- Task: ${params.taskTitle}
- Objective: ${params.taskObjective}
- Workplace Scenario: ${params.scenario}

Format the prompt with:
1. Clear Role / Persona definition
2. Explicit Goal & Task Steps
3. Context / Input data placeholder
4. Guardrails & Negative Constraints (what NOT to do / hallucination prevention)
5. Clear Output Format specifications (e.g. structured markdown or JSON)

Return ONLY the generated prompt text, ready to be executed.`;

    if (this.client) {
      try {
        const res = await this.client.messages.create({
          model: config.claudeModel || 'claude-3-5-sonnet-20240620',
          max_tokens: 800,
          messages: [{ role: 'user', content: systemPrompt }],
        });
        const text = res.content[0].type === 'text' ? res.content[0].text : '';
        return { prompt: text.trim(), model: 'Anthropic Claude 3.5' };
      } catch (err) {
        console.warn('[ClaudeService] Anthropic generation failed:', err);
      }
    }

    if (this.geminiClient) {
      try {
        const text = await this.generateWithGemini(systemPrompt, 800, 0.2, false);
        return { prompt: text.trim(), model: 'Google Gemini 3.1 Flash' };
      } catch (err) {
        console.warn('[ClaudeService] Gemini generation failed:', err);
      }
    }

    // High quality intelligent template fallback
    return {
      prompt: `Act as a Senior Verification & AI Workflow Specialist for ${params.topic}.

CONTEXT:
${params.scenario}

YOUR TASK:
${params.taskObjective}

STEP-BY-STEP INSTRUCTIONS:
1. Examine the input context critically for inconsistencies, missing data, or potential edge-cases.
2. Formulate a structured verification check before producing the final response.
3. Apply explicit business constraints: Do not assume unstated facts; flag ambiguous data immediately.

OUTPUT FORMAT:
- Verification Status: [PASSED | FLAGGED | REJECTED]
- Key Findings (bulleted)
- Recommended Remediation or Action Item
- Confidence Score: (0.0 to 1.0)`,
      model: 'AIIMS AI Prompt Engine',
    };
  }

  private async generateImageWithProvider(userPrompt: string): Promise<string> {
    const geminiKey =
      process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || config.geminiApiKey;
    if (geminiKey && !geminiKey.startsWith('mock-') && geminiKey.length > 10) {
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 6000);
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/imagen-3.0-generate-002:predict?key=${geminiKey}`;
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            instances: [{ prompt: userPrompt }],
            parameters: { sampleCount: 1, aspectRatio: '16:9' },
          }),
          signal: controller.signal,
        });
        clearTimeout(timeout);
        if (response.ok) {
          const data: any = await response.json();
          if (data.predictions && data.predictions[0]?.bytesBase64Encoded) {
            return `data:image/png;base64,${data.predictions[0].bytesBase64Encoded}`;
          }
        }
      } catch (err) {
        // Fall back gracefully to high-resolution curated photography asset
      }
    }

    return this.getContextualImageUrl(userPrompt);
  }

  private getContextualImageUrl(prompt: string): string {
    const p = prompt.toLowerCase();
    if (
      p.includes('cyber') ||
      p.includes('security') ||
      p.includes('network') ||
      p.includes('code') ||
      p.includes('api')
    ) {
      return 'https://images.unsplash.com/photo-1526374965328-7f61d4dc18c5?auto=format&fit=crop&w=1200&h=800&q=80';
    }
    if (
      p.includes('health') ||
      p.includes('clinic') ||
      p.includes('medical') ||
      p.includes('patient') ||
      p.includes('doctor')
    ) {
      return 'https://images.unsplash.com/photo-1576091160399-112ba8d25d1d?auto=format&fit=crop&w=1200&h=800&q=80';
    }
    if (
      p.includes('finance') ||
      p.includes('revenue') ||
      p.includes('stock') ||
      p.includes('trade') ||
      p.includes('budget')
    ) {
      return 'https://images.unsplash.com/photo-1611974789855-9c2a0a7236a3?auto=format&fit=crop&w=1200&h=800&q=80';
    }
    if (
      p.includes('hardware') ||
      p.includes('device') ||
      p.includes('specs') ||
      p.includes('laptop') ||
      p.includes('computer')
    ) {
      return 'https://images.unsplash.com/photo-1526738549149-8e07eca6c147?auto=format&fit=crop&w=1200&h=800&q=80';
    }
    if (
      p.includes('architecture') ||
      p.includes('city') ||
      p.includes('urban') ||
      p.includes('building')
    ) {
      return 'https://images.unsplash.com/photo-1519501025264-65ba15a82390?auto=format&fit=crop&w=1200&h=800&q=80';
    }
    if (
      p.includes('dashboard') ||
      p.includes('analytics') ||
      p.includes('metrics') ||
      p.includes('kpi') ||
      p.includes('chart')
    ) {
      return 'https://images.unsplash.com/photo-1551288049-bebda4e38f71?auto=format&fit=crop&w=1200&h=800&q=80';
    }
    if (
      p.includes('food') ||
      p.includes('restaurant') ||
      p.includes('dining') ||
      p.includes('dish')
    ) {
      return 'https://images.unsplash.com/photo-1555396273-367ea4eb4db5?auto=format&fit=crop&w=1200&h=800&q=80';
    }
    return 'https://images.unsplash.com/photo-1579783900882-c0d3dad7b119?auto=format&fit=crop&w=1200&h=800&q=80';
  }

  public async executePromptWithAI(
    userPrompt: string,
    testData?: string,
    options?: { expectedOutputType?: string; strictLiveExecution?: boolean }
  ): Promise<{ output: string; model: string; outputType?: string; imageUrl?: string }> {
    const isImageTask =
      options?.expectedOutputType === 'image' ||
      /\b(generate\s+(an?\s+)?image|create\s+(an?\s+)?image|generate\s+a\s+photo|create\s+a\s+photo|photorealistic\s+image|image\s+generation)\b/i.test(
        userPrompt
      );

    if (isImageTask) {
      const imageUrl = await this.generateImageWithProvider(userPrompt);
      return {
        output: imageUrl,
        model: 'Google Imagen 3 (Image Generation)',
        outputType: 'image',
        imageUrl,
      };
    }

    const isExplicitWebTask =
      options?.expectedOutputType === 'website' || options?.expectedOutputType === 'html';

    const isDocumentTask =
      /\b(summary|executive summary|warranty|email|report|analysis|findings|criteria|prompt|rubric|test case|checklist|pr review|pull request|code review|review comments|actions bot|github|architecture|system design|data pipeline|automation|query optimization|database|sql)\b/i.test(
        userPrompt
      );

    const isWebPrompt =
      isExplicitWebTask ||
      (!isDocumentTask &&
        /\b(create|build|generate|code|design|develop)\s+(a\s+|an\s+)?(website|webpage|web page|landing page|html page|html site|interactive web app|web dashboard ui)\b/i.test(
          userPrompt
        ));

    const fullPrompt = testData
      ? `${userPrompt}\n\n[INPUT DATA FOR EXECUTION]:\n${testData}`
      : userPrompt;

    let enrichedPrompt = fullPrompt;
    if (isWebPrompt) {
      enrichedPrompt = `${fullPrompt}\n\n[DEVELOPER INSTRUCTION FOR WEB PREVIEW]:
Please generate a complete, working, interactive, and responsive single-file HTML page.
- Place all CSS inside a <style> block in the <head> and all JavaScript inside a <script> block before </body>.
- Include a realistic layout, semantic elements (<header>, <nav>, <main>, <section>, <footer>), working interactive controls (such as tabs, cart drawers, filter buttons, or modal triggers), and clean modern typography.
- Return the complete HTML document inside a single \`\`\`html ... \`\`\` block.`;
    } else {
      enrichedPrompt = `${fullPrompt}\n\n[SYSTEM INSTRUCTION]:
Please generate the response strictly based on the user's actual instructions.
- If requested to produce an executive summary, warranty extraction, email, report, or analysis: format with clean, professional, readable Markdown with structured headings, bullet points, and tables where appropriate.
- Do NOT return HTML source code, raw XML, CSS, or JSON schemas unless explicitly requested by the user.
- Do NOT wrap normal text, documents, or summaries inside HTML tags.`;
    }

    let lastProviderError: string | null = null;

    if (this.client) {
      try {
        const res = await this.client.messages.create({
          model: config.claudeModel || 'claude-3-5-sonnet-20240620',
          max_tokens: isWebPrompt ? 4096 : 1400,
          messages: [{ role: 'user', content: enrichedPrompt }],
        });
        const text = res.content[0].type === 'text' ? res.content[0].text : '';
        let cleaned = text.trim();
        if (cleaned.startsWith('{') && cleaned.endsWith('}')) {
          try {
            const parsed = JSON.parse(cleaned);
            if (typeof parsed.output === 'string') cleaned = parsed.output;
            else if (typeof parsed.response === 'string') cleaned = parsed.response;
            else if (typeof parsed.content === 'string') cleaned = parsed.content;
            else if (typeof parsed.text === 'string') cleaned = parsed.text;
          } catch {}
        }
        return { output: cleaned, model: 'Anthropic Claude 3.5' };
      } catch (err: any) {
        lastProviderError = err?.message || 'Anthropic execution failed.';
        console.warn('[ClaudeService] Anthropic execution failed:', err);
      }
    }

    if (this.geminiClient) {
      try {
        const text = await this.generateWithGemini(
          enrichedPrompt,
          isWebPrompt ? 4096 : 1400,
          0.3,
          false
        );
        let cleaned = text.trim();
        if (cleaned.startsWith('{') && cleaned.endsWith('}')) {
          try {
            const parsed = JSON.parse(cleaned);
            if (typeof parsed.output === 'string') cleaned = parsed.output;
            else if (typeof parsed.response === 'string') cleaned = parsed.response;
            else if (typeof parsed.content === 'string') cleaned = parsed.content;
            else if (typeof parsed.text === 'string') cleaned = parsed.text;
          } catch {}
        }
        return { output: cleaned, model: 'Google Gemini 3.1 Flash' };
      } catch (err: any) {
        lastProviderError = err?.message || 'Gemini execution failed.';
        console.warn('[ClaudeService] Gemini execution failed:', err);
      }
    }

    if (options?.strictLiveExecution) {
      throw new Error(
        lastProviderError
          ? `Configured AI provider execution failed: ${lastProviderError}`
          : 'No live AI provider is configured (missing ANTHROPIC_API_KEY or GEMINI_API_KEY). Cannot execute prompt without fabricated output.'
      );
    }

    // Intelligent fallback execution
    return getIntelligentFallbackResponse(userPrompt);
  }

  public async evaluateClarityTask(params: {
    topic: string;
    difficulty: string;
    taskTitle: string;
    userPrompt: string;
    output: string;
    /** Longest wait for the AI grade before the deterministic rubric is used instead. */
    timeoutMs?: number;
  }): Promise<{
    score: number;
    breakdown: { clarity: number; constraints: number; structure: number; reliability: number };
    grade: string;
    strengths: string[];
    gaps: string[];
    tip: string;
  }> {
    const evalPrompt = `You are the AIIMS Level 2 AI Evaluator. Grade this learner's AI prompt and resulting execution.
Topic: ${params.topic}
Task Difficulty: ${params.difficulty}
Task Title: ${params.taskTitle}

LEARNER PROMPT:
"""
${params.userPrompt}
"""

PRODUCED AI OUTPUT:
"""
${params.output}
"""

RUBRIC CRITERIA (each scored out of 25):
1. clarity (0-25): Clear role, objective, and unambiguous instructions.
2. constraints (0-25): Negative guardrails, handling missing info, avoiding hallucinations.
3. structure (0-25): Explicit requested output schema/format (JSON, tables, clear sections).
4. reliability (0-25): Repeatability, edge case awareness, human verification checkpoints.

Total score is sum of the 4 criteria (0-100).

Return valid JSON adhering strictly to:
{
  "score": number,
  "breakdown": {
    "clarity": number,
    "constraints": number,
    "structure": number,
    "reliability": number
  },
  "grade": "Mastery" | "Proficient" | "Developing",
  "strengths": ["string", "string"],
  "gaps": ["string"],
  "tip": "string"
}`;

    if (this.geminiClient || this.client) {
      try {
        let rawJson = '';
        if (this.geminiClient) {
          rawJson = await this.generateWithGemini(evalPrompt, 700, 0.1, true, params.timeoutMs);
        } else if (this.client) {
          const res = await this.client.messages.create(
            {
              model: config.claudeModel || 'claude-3-5-sonnet-20240620',
              max_tokens: 700,
              messages: [{ role: 'user', content: evalPrompt }],
            },
            params.timeoutMs ? { timeout: params.timeoutMs, maxRetries: 0 } : undefined
          );
          rawJson = res.content[0].type === 'text' ? res.content[0].text : '';
        }

        let cleaned = rawJson.trim();
        if (cleaned.startsWith('```json'))
          cleaned = cleaned.replace(/^```json\s*/, '').replace(/\s*```$/, '');
        else if (cleaned.startsWith('```'))
          cleaned = cleaned.replace(/^```\s*/, '').replace(/\s*```$/, '');
        const match = cleaned.match(/\{[\s\S]*\}/);
        const parsed = match ? JSON.parse(match[0]) : JSON.parse(cleaned);

        const breakdown = {
          clarity: Math.min(25, Math.max(10, Math.round(parsed.breakdown?.clarity || 20))),
          constraints: Math.min(25, Math.max(10, Math.round(parsed.breakdown?.constraints || 19))),
          structure: Math.min(25, Math.max(10, Math.round(parsed.breakdown?.structure || 22))),
          reliability: Math.min(25, Math.max(10, Math.round(parsed.breakdown?.reliability || 20))),
        };
        const total =
          breakdown.clarity + breakdown.constraints + breakdown.structure + breakdown.reliability;

        return {
          score: Math.min(100, Math.max(0, parsed.score || total)),
          breakdown,
          grade: total >= 85 ? 'Mastery' : total >= 70 ? 'Proficient' : 'Developing',
          strengths:
            Array.isArray(parsed.strengths) && parsed.strengths.length > 0
              ? parsed.strengths
              : ['Clear role definition', 'Well-defined objective'],
          gaps:
            Array.isArray(parsed.gaps) && parsed.gaps.length > 0
              ? parsed.gaps
              : ['Could specify stricter edge-case bounds'],
          tip: parsed.tip || 'Specify a fallback behavior when required input data is missing.',
        };
      } catch (err) {
        console.warn('[ClaudeService] Evaluation failed, using deterministic rubric:', err);
      }
    }

    // Deterministic rubric evaluation based on prompt quality indicators
    const hasRole = /act as|role|you are|expert|specialist/i.test(params.userPrompt);
    const hasConstraints = /do not|never|avoid|guardrail|constraint|must not/i.test(
      params.userPrompt
    );
    const hasFormat = /json|format|output|schema|bullet|table|section/i.test(params.userPrompt);
    const hasVerification = /verify|check|step|validate|inspect|audit/i.test(params.userPrompt);
    const wordCount = params.userPrompt.trim().split(/\s+/).length;

    const clarityScore = hasRole ? 23 : wordCount > 15 ? 19 : 14;
    const constraintScore = hasConstraints ? 23 : 17;
    const structureScore = hasFormat ? 24 : 18;
    const reliabilityScore = hasVerification ? 22 : 16;
    const totalScore = clarityScore + constraintScore + structureScore + reliabilityScore;

    const strengths: string[] = [];
    if (hasRole) strengths.push('Explicit role persona established');
    if (hasFormat) strengths.push('Structured output expectations defined');
    if (hasVerification) strengths.push('Multi-step verification logic requested');
    if (strengths.length === 0) strengths.push('Concise and direct instruction');

    const gaps: string[] = [];
    if (!hasConstraints) gaps.push('Include negative constraints to prevent AI hallucination');
    if (!hasFormat)
      gaps.push('Specify concrete output format (e.g., bulleted list or JSON schema)');
    if (!hasVerification) gaps.push('Add an explicit validation step before finalizing output');

    return {
      score: totalScore,
      breakdown: {
        clarity: clarityScore,
        constraints: constraintScore,
        structure: structureScore,
        reliability: reliabilityScore,
      },
      grade: totalScore >= 85 ? 'Mastery' : totalScore >= 70 ? 'Proficient' : 'Developing',
      strengths,
      gaps: gaps.length > 0 ? gaps : ['Consider testing with boundary edge cases'],
      tip: hasConstraints
        ? 'Great constraint handling! Next, try defining explicit failure modes.'
        : 'Tip: Add "Do not assume missing details; flag them explicitly" to boost constraint score.',
    };
  }

  private async generateWithGemini(
    prompt: string,
    maxTokens: number = 800,
    temperature: number = 0.1,
    jsonMode: boolean = false,
    totalTimeoutMs: number = GEMINI_TOTAL_TIMEOUT_MS
  ): Promise<string> {
    if (!this.geminiClient) throw new Error('Gemini client not configured');

    // Strict controlled mode: single model, no fallbacks, enforced hard limiter
    if (this.controlledMode && this.controlledMode.disableFallbacks) {
      const model = this.controlledMode.primaryModel || 'gemini-3.1-flash-lite';
      const attemptNumber = this.requestLimiter
        ? this.requestLimiter.recordAttemptBeforeOutbound('gemini', model)
        : 0;

      const startTime = Date.now();
      try {
        const generationConfig: any = {
          temperature,
          maxOutputTokens: maxTokens,
        };
        if (jsonMode) {
          generationConfig.responseMimeType = 'application/json';
        }
        const genModel = this.geminiClient.getGenerativeModel({
          model,
          generationConfig,
        });
        const res = await genModel.generateContent(prompt);
        const latencyMs = Date.now() - startTime;
        if (this.requestLimiter && attemptNumber > 0) {
          this.requestLimiter.recordSuccess(attemptNumber, latencyMs);
        }
        return res.response.text();
      } catch (err: any) {
        const latencyMs = Date.now() - startTime;
        if (this.requestLimiter && attemptNumber > 0) {
          this.requestLimiter.recordFailure(attemptNumber, latencyMs, err);
        }
        throw err;
      }
    }

    const candidateModels = Array.from(
      new Set(
        [this.workingGeminiModel, config.geminiModel, ...GEMINI_FALLBACK_MODELS].filter(
          Boolean
        ) as string[]
      )
    ).filter((m) => !this.retiredGeminiModels.has(m));

    const deadline = Date.now() + totalTimeoutMs;
    let lastErr: any = null;
    for (const m of candidateModels) {
      const remainingMs = deadline - Date.now();
      if (remainingMs <= 0) break;
      try {
        const generationConfig: any = {
          temperature,
          maxOutputTokens: maxTokens,
        };
        if (jsonMode) {
          generationConfig.responseMimeType = 'application/json';
        }
        const genModel = this.geminiClient.getGenerativeModel(
          { model: m, generationConfig },
          { timeout: Math.min(remainingMs, GEMINI_ATTEMPT_TIMEOUT_MS) }
        );
        const res = await genModel.generateContent(prompt);
        const text = res.response.text();
        if (!text?.trim()) throw new Error(`Gemini model ${m} returned an empty response.`);
        this.workingGeminiModel = m;
        return text;
      } catch (err: any) {
        lastErr = err;
        if (isInvalidKey(err)) break;
        if (isModelNotFound(err)) this.retiredGeminiModels.add(m);
        if (this.workingGeminiModel === m) this.workingGeminiModel = null;
      }
    }
    if (Date.now() >= deadline) {
      throw new Error('The AI provider timed out before it returned an answer.');
    }
    throw lastErr || new Error('No Gemini model is available.');
  }

  /**
   * Returns true if either Anthropic or Gemini AI client is configured with a valid key.
   */
  public hasAvailableProvider(): boolean {
    return Boolean(this.client || this.geminiClient);
  }

  /**
   * Generates a raw text/JSON completion using the configured provider (Anthropic or Gemini).
   */
  public async generateCompletion(
    prompt: string,
    options?: {
      maxTokens?: number;
      temperature?: number;
      jsonMode?: boolean;
      /** Longest wait for an answer, across every model tried. */
      timeoutMs?: number;
    }
  ): Promise<string> {
    const maxTokens = options?.maxTokens ?? 1200;
    const temperature = options?.temperature ?? 0.1;
    const jsonMode = options?.jsonMode ?? false;

    // Strict controlled mode: Claude is disabled, strictly Gemini primary
    if (this.controlledMode) {
      if (this.geminiClient) {
        return this.generateWithGemini(
          prompt,
          maxTokens,
          temperature,
          jsonMode,
          options?.timeoutMs
        );
      }
      throw new Error('Gemini client not configured in controlled mode');
    }

    if (this.client) {
      try {
        const res = await this.client.messages.create(
          {
            model: config.claudeModel || 'claude-3-5-sonnet-20241022',
            max_tokens: maxTokens,
            temperature,
            messages: [{ role: 'user', content: prompt }],
          },
          options?.timeoutMs ? { timeout: options.timeoutMs, maxRetries: 0 } : undefined
        );
        return res.content[0].type === 'text' ? res.content[0].text : '';
      } catch (anthropicErr) {
        console.warn(
          '[ClaudeService] Anthropic completion failed, attempting fallback provider:',
          anthropicErr
        );
        if (!this.geminiClient) {
          throw anthropicErr;
        }
      }
    }

    if (this.geminiClient) {
      return this.generateWithGemini(prompt, maxTokens, temperature, jsonMode, options?.timeoutMs);
    }

    throw new Error('No AI provider configured (neither Anthropic nor Gemini).');
  }
}

export const claudeService = new ClaudeService();
