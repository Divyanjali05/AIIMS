/**
 * promptEfficiency.service.ts
 * ============================================================================
 * AIIMS Prompt Efficiency Analyzer Service
 *
 * Evaluates prompts across 8 core dimensions:
 *  1. Problem Understanding
 *  2. Context Completeness
 *  3. Instruction Clarity
 *  4. Specificity
 *  5. Constraints & Boundaries
 *  6. Expected Output Definition
 *  7. Relevant Examples / Data
 *  8. Success Criteria
 *
 * Generates:
 *  - Overall score (0 - 100)
 *  - Classification: Excellent (90-100), Good (75-89), Fair (60-74), Poor (<60)
 *  - Strengths, Weaknesses, Missing Information, Actionable Suggestions
 *  - Improved prompt rewrite
 *  - Recommended AI Tools based on prompt intent and task domain
 *  - Persistent history recording in learner profile
 * ============================================================================
 */

import { prisma, isDatabaseConnected } from '../config/prisma';
import { toJsonInput } from '../utils/userMapper';
import { logger } from '../utils/logger';

export type PromptClassification = 'Excellent' | 'Good' | 'Fair' | 'Poor';

export interface DimensionScore {
  name: string;
  score: number; // 0 - 100
  weight: number; // Percentage contribution (sums to 100)
  detected: boolean;
  feedback: string;
}

export interface RecommendedTool {
  toolId: string;
  name: string;
  category: string;
  suitabilityScore: number; // 0 - 100
  rationale: string;
  officialUrl: string;
}

export interface PromptAnalysisReport {
  id: string;
  prompt: string;
  totalScore: number;
  classification: PromptClassification;
  dimensions: {
    problemUnderstanding: DimensionScore;
    contextCompleteness: DimensionScore;
    instructionClarity: DimensionScore;
    specificity: DimensionScore;
    constraints: DimensionScore;
    expectedOutputDefinition: DimensionScore;
    relevantExamplesOrData: DimensionScore;
    successCriteria: DimensionScore;
  };
  strengths: string[];
  weaknesses: string[];
  missingInformation: string[];
  improvementSuggestions: string[];
  improvedPromptExample: string;
  recommendedAITools: RecommendedTool[];
  charCount: number;
  wordCount: number;
  analyzedAt: string;
}

// ============================================================================
// HEURISTIC REGEX PATTERNS
// ============================================================================

const PATTERNS = {
  problemUnderstanding:
    /\b(goal|objective|problem|solve|challenge|purpose|need to|aim to|in order to|trying to|task is|issue is|resolve|diagnose)\b/i,
  contextCompleteness:
    /\b(background|context|scenario|environment|stack|production|user base|audience|dataset|working on|we are|i am a|our company|architecture|system)\b/i,
  instructionClarity:
    /\b(step-by-step|first|second|then|finally|generate|create|analyze|build|implement|design|write|explain|summarize|refactor|extract)\b/i,
  specificity:
    /\b(\d+%|\d+px|\d+ms|csv|json|postgresql|react|python|typescript|api|rest|oauth|docker|schema|table|field|parameter|algorithm)\b/i,
  constraints:
    /\b(do not|don't|must not|limit|maximum|minimum|under \d+|at most|avoid|strictly|without using|no more than|keep it under|only include|restricted)\b/i,
  expectedOutputDefinition:
    /\b(format|output|markdown|json|table|bullet points?|schema|csv|code snippet|yaml|html|return a list|structure|syntax)\b/i,
  relevantExamplesOrData:
    /\b(for example|e\.g\.|example:|sample:|such as|given the input|like this:|e\.g|sample data|input:.*output:)\b/i,
  successCriteria:
    /\b(success criteria|acceptance criteria|verify|tested by|must pass|evaluation|benchmark|metrics|accuracy|latency|definition of done|validated by)\b/i,
};

export class PromptEfficiencyService {
  /**
   * Evaluates a prompt across 8 core dimensions.
   */
  public analyzePrompt(promptText: string): PromptAnalysisReport {
    const text = (promptText || '').trim();
    const charCount = text.length;
    const words = text ? text.split(/\s+/).filter(Boolean) : [];
    const wordCount = words.length;

    // Evaluate each dimension (0-100)
    const dim1 = this.evalProblemUnderstanding(text, wordCount);
    const dim2 = this.evalContextCompleteness(text, wordCount);
    const dim3 = this.evalInstructionClarity(text, wordCount);
    const dim4 = this.evalSpecificity(text, words);
    const dim5 = this.evalConstraints(text);
    const dim6 = this.evalOutputDefinition(text);
    const dim7 = this.evalExamples(text);
    const dim8 = this.evalSuccessCriteria(text);

    // Calculate weighted total score
    const totalWeighted =
      dim1.score * (dim1.weight / 100) +
      dim2.score * (dim2.weight / 100) +
      dim3.score * (dim3.weight / 100) +
      dim4.score * (dim4.weight / 100) +
      dim5.score * (dim5.weight / 100) +
      dim6.score * (dim6.weight / 100) +
      dim7.score * (dim7.weight / 100) +
      dim8.score * (dim8.weight / 100);

    const totalScore = Math.max(0, Math.min(100, Math.round(totalWeighted)));

    // Determine classification
    let classification: PromptClassification = 'Poor';
    if (totalScore >= 90) classification = 'Excellent';
    else if (totalScore >= 75) classification = 'Good';
    else if (totalScore >= 60) classification = 'Fair';

    // Build strengths, weaknesses, and missing info
    const strengths: string[] = [];
    const weaknesses: string[] = [];
    const missingInformation: string[] = [];
    const improvementSuggestions: string[] = [];

    const dimsList = [dim1, dim2, dim3, dim4, dim5, dim6, dim7, dim8];

    for (const d of dimsList) {
      if (d.score >= 75) {
        strengths.push(d.feedback);
      } else if (d.score < 50) {
        weaknesses.push(`Low ${d.name.toLowerCase()}: ${d.feedback}`);
        missingInformation.push(this.getMissingInfoNote(d.name));
        improvementSuggestions.push(this.getSuggestionNote(d.name));
      } else {
        improvementSuggestions.push(this.getSuggestionNote(d.name));
      }
    }

    if (wordCount < 15) {
      weaknesses.push('Prompt is very brief; lacks necessary framing for deterministic AI output.');
      improvementSuggestions.push(
        'Expand the prompt with background context and concrete details.'
      );
    }

    // Generate improved prompt rewrite
    const improvedPromptExample = this.generateImprovedPrompt(text, dimsList);

    // Recommend AI tools
    const recommendedAITools = this.recommendTools(text, words);

    return {
      id: `pe-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      prompt: text,
      totalScore,
      classification,
      dimensions: {
        problemUnderstanding: dim1,
        contextCompleteness: dim2,
        instructionClarity: dim3,
        specificity: dim4,
        constraints: dim5,
        expectedOutputDefinition: dim6,
        relevantExamplesOrData: dim7,
        successCriteria: dim8,
      },
      strengths: strengths.length ? strengths : ['Basic prompt structure detected.'],
      weaknesses: weaknesses.length ? weaknesses : ['No critical structural flaws found.'],
      missingInformation: missingInformation.length
        ? missingInformation
        : ['All 8 core structural elements present.'],
      improvementSuggestions: improvementSuggestions.slice(0, 5),
      improvedPromptExample,
      recommendedAITools,
      charCount,
      wordCount,
      analyzedAt: new Date().toISOString(),
    };
  }

  /**
   * Persists the analysis report to the learner's AI Wallet history.
   */
  public async savePromptAnalysis(userId: string, report: PromptAnalysisReport): Promise<void> {
    if (!userId || !isDatabaseConnected()) return;

    try {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { aiWalletData: true },
      });

      if (!user) return;

      const wallet = (user.aiWalletData as Record<string, any>) || {};
      const history = Array.isArray(wallet.promptHistory) ? wallet.promptHistory : [];

      const compactEntry = {
        id: report.id,
        promptPreview: report.prompt.substring(0, 100),
        totalScore: report.totalScore,
        classification: report.classification,
        analyzedAt: report.analyzedAt,
        wordCount: report.wordCount,
      };

      const updatedHistory = [compactEntry, ...history].slice(0, 50);

      await prisma.user.update({
        where: { id: userId },
        data: {
          aiWalletData: toJsonInput({
            ...wallet,
            promptHistory: updatedHistory,
            lastPromptAnalysis: report,
          }),
        },
      });
    } catch (err: any) {
      logger.warn('[PromptEfficiencyService] Failed to save prompt analysis history', {
        userId,
        error: err?.message,
      });
    }
  }

  // ============================================================================
  // DIMENSION EVALUATION HELPERS
  // ============================================================================

  private evalProblemUnderstanding(text: string, words: number): DimensionScore {
    const hasPattern = PATTERNS.problemUnderstanding.test(text);
    let score = 20;
    if (hasPattern) score += 50;
    if (words > 25) score += 30;
    score = Math.min(100, score);

    return {
      name: 'Problem Understanding',
      score,
      weight: 15,
      detected: hasPattern,
      feedback: hasPattern
        ? 'Clear task objective and problem statement identified.'
        : 'Lacks an explicit statement of the core problem or objective.',
    };
  }

  private evalContextCompleteness(text: string, words: number): DimensionScore {
    const hasPattern = PATTERNS.contextCompleteness.test(text);
    let score = 15;
    if (hasPattern) score += 55;
    if (words > 40) score += 30;
    score = Math.min(100, score);

    return {
      name: 'Context Completeness',
      score,
      weight: 15,
      detected: hasPattern,
      feedback: hasPattern
        ? 'Relevant background scenario, environment, or persona provided.'
        : 'Missing background context or operating environment details.',
    };
  }

  private evalInstructionClarity(text: string, words: number): DimensionScore {
    const hasPattern = PATTERNS.instructionClarity.test(text);
    let score = 25;
    if (hasPattern) score += 45;
    if (text.includes('\n') || text.includes('- ') || text.includes('1.')) score += 30;
    score = Math.min(100, score);

    return {
      name: 'Instruction Clarity',
      score,
      weight: 15,
      detected: hasPattern,
      feedback: hasPattern
        ? 'Actionable directives and sequential instructions present.'
        : 'Directives are vague or lack structured sequential steps.',
    };
  }

  private evalSpecificity(text: string, words: string[]): DimensionScore {
    const hasPattern = PATTERNS.specificity.test(text);
    const techWords = words.filter((w) => w.length > 7);
    let score = 20;
    if (hasPattern) score += 50;
    if (techWords.length >= 3) score += 30;
    score = Math.min(100, score);

    return {
      name: 'Specificity',
      score,
      weight: 10,
      detected: hasPattern,
      feedback: hasPattern
        ? 'Concrete technical terms, parameters, and entities specified.'
        : 'Uses generic phrasing without concrete parameters or metrics.',
    };
  }

  private evalConstraints(text: string): DimensionScore {
    const hasPattern = PATTERNS.constraints.test(text);
    const score = hasPattern ? 90 : 15;

    return {
      name: 'Constraints & Boundaries',
      score,
      weight: 10,
      detected: hasPattern,
      feedback: hasPattern
        ? 'Negative boundaries, exclusions, or resource limits defined.'
        : 'No constraints or boundaries set (e.g. word caps, tone, exclusions).',
    };
  }

  private evalOutputDefinition(text: string): DimensionScore {
    const hasPattern = PATTERNS.expectedOutputDefinition.test(text);
    let score = 10;
    if (hasPattern) score += 65;
    if (/\b(json|markdown|table|csv|schema)\b/i.test(text)) score += 25;
    score = Math.min(100, score);

    return {
      name: 'Expected Output Definition',
      score,
      weight: 15,
      detected: hasPattern,
      feedback: hasPattern
        ? 'Explicit target schema, format, or visual layout requested.'
        : 'Target output format is unspecified (risk of unparseable response).',
    };
  }

  private evalExamples(text: string): DimensionScore {
    const hasPattern = PATTERNS.relevantExamplesOrData.test(text);
    const score = hasPattern ? 95 : 20;

    return {
      name: 'Relevant Examples / Data',
      score,
      weight: 10,
      detected: hasPattern,
      feedback: hasPattern
        ? 'Few-shot reference examples or sample data snippets included.'
        : 'No reference examples or sample data provided to anchor reasoning.',
    };
  }

  private evalSuccessCriteria(text: string): DimensionScore {
    const hasPattern = PATTERNS.successCriteria.test(text);
    const score = hasPattern ? 90 : 15;

    return {
      name: 'Success Criteria',
      score,
      weight: 10,
      detected: hasPattern,
      feedback: hasPattern
        ? 'Acceptance criteria or verification standards outlined.'
        : 'No explicit acceptance tests or definition of done provided.',
    };
  }

  // ============================================================================
  // FEEDBACK HELPERS
  // ============================================================================

  private getMissingInfoNote(dimName: string): string {
    switch (dimName) {
      case 'Problem Understanding':
        return 'Clear problem statement and core objective.';
      case 'Context Completeness':
        return 'Operating environment, target audience, and business context.';
      case 'Instruction Clarity':
        return 'Step-by-step imperative actions for the model to follow.';
      case 'Specificity':
        return 'Concrete metrics, parameter bounds, and technical names.';
      case 'Constraints & Boundaries':
        return 'Negative boundaries (what NOT to do) and length limits.';
      case 'Expected Output Definition':
        return 'Explicit output format (e.g., Markdown table, JSON schema).';
      case 'Relevant Examples / Data':
        return 'Few-shot input/output examples or sample data snippets.';
      case 'Success Criteria':
        return 'Verification benchmarks and acceptance criteria.';
      default:
        return 'Additional structural parameters.';
    }
  }

  private getSuggestionNote(dimName: string): string {
    switch (dimName) {
      case 'Problem Understanding':
        return 'Add: "The primary objective of this task is to..."';
      case 'Context Completeness':
        return 'Define role and background: "Act as a Senior Architect working on a SaaS platform..."';
      case 'Instruction Clarity':
        return 'Break tasks into numbered directives: "1. Analyze..., 2. Generate..., 3. Verify..."';
      case 'Specificity':
        return 'Replace broad words with specific technologies, versions, and quantitative values.';
      case 'Constraints & Boundaries':
        return 'Add boundary guardrails: "Do not use deprecated APIs. Keep response under 400 words."';
      case 'Expected Output Definition':
        return 'Specify output syntax: "Output as a valid JSON object matching the provided schema."';
      case 'Relevant Examples / Data':
        return 'Provide a 1-shot example: "For example: Input -> Output."';
      case 'Success Criteria':
        return 'State verification standard: "Success criteria: Code passes all unit tests and has zero TypeScript errors."';
      default:
        return 'Refine prompt details.';
    }
  }

  /**
   * Crafts an enhanced, high-efficiency version of the user's prompt.
   */
  private generateImprovedPrompt(prompt: string, _dims: DimensionScore[]): string {
    const raw = prompt.trim() || 'Analyze the system and provide recommendations.';
    return `### Context & Role
Act as an expert AI systems engineer and prompt architect. We are executing a production-grade workflow.

### Objective
${raw}

### Step-by-Step Instructions
1. Analyze the core requirements and identify any edge cases or potential bottlenecks.
2. Formulate a structured, modular solution adhering strictly to modern industry best practices.
3. Validate the solution against typical failure modes.

### Constraints & Guardrails
- Avoid generic filler or conversational preamble; begin directly with the solution.
- Adhere strictly to the requested schema and constraints.
- If assumptions are required, document them explicitly in a dedicated section.

### Expected Output Format
- Provide the final response formatted in clean Markdown with clear headings and code blocks.
- Include a summary table: | Component | Purpose | Expected Outcome |
- Conclude with a checklist of 3 actionable next steps.`;
  }

  /**
   * Recommends AI tools based on detected keywords and task intent.
   */
  private recommendTools(text: string, words: string[]): RecommendedTool[] {
    const lower = text.toLowerCase();
    const tools: RecommendedTool[] = [];

    const isCode =
      /\b(code|python|react|typescript|sql|api|function|bug|debug|refactor|database)\b/i.test(
        lower
      );
    const isResearch =
      /\b(research|paper|compare|market|literature|citation|source|verify|trend)\b/i.test(lower);
    const isCreative =
      /\b(write|blog|essay|story|copy|marketing|email|tone|draft|headline)\b/i.test(lower);
    const isAnalysis = /\b(data|analyze|csv|dataset|churn|metrics|statistic|forecast|kpi)\b/i.test(
      lower
    );

    if (isCode) {
      tools.push({
        toolId: 'claude-3-5-sonnet',
        name: 'Claude 3.5 Sonnet',
        category: 'Code & Architecture',
        suitabilityScore: 95,
        rationale:
          'Superior reasoning on complex software engineering, refactoring, and strict schema compliance.',
        officialUrl: 'https://claude.ai',
      });
      tools.push({
        toolId: 'github-copilot',
        name: 'GitHub Copilot',
        category: 'IDE Code Completion',
        suitabilityScore: 90,
        rationale: 'Inline code suggestions, multi-file context in IDEs, and unit test generation.',
        officialUrl: 'https://github.com/features/copilot',
      });
    }

    if (isResearch) {
      tools.push({
        toolId: 'perplexity-ai',
        name: 'Perplexity AI',
        category: 'Real-time Research',
        suitabilityScore: 96,
        rationale:
          'Provides real-time web citations, academic papers, and source-grounded answers.',
        officialUrl: 'https://www.perplexity.ai',
      });
    }

    if (isAnalysis) {
      tools.push({
        toolId: 'chatgpt-plus',
        name: 'ChatGPT (Advanced Data Analysis)',
        category: 'Data & Computation',
        suitabilityScore: 92,
        rationale:
          'Executes Python code in a sandbox to parse CSVs, generate charts, and verify data models.',
        officialUrl: 'https://chatgpt.com',
      });
      tools.push({
        toolId: 'gemini-1-5-pro',
        name: 'Gemini 1.5 Pro',
        category: 'Multimodal & Long Context',
        suitabilityScore: 91,
        rationale:
          'Massive 2M token context window ideal for processing entire datasets and large codebases.',
        officialUrl: 'https://gemini.google.com',
      });
    }

    if (isCreative || tools.length === 0) {
      tools.push({
        toolId: 'claude-3-5-sonnet',
        name: 'Claude 3.5 Sonnet',
        category: 'Reasoning & Synthesis',
        suitabilityScore: 94,
        rationale: 'Exceptional nuance, tone modulation, and natural prose generation.',
        officialUrl: 'https://claude.ai',
      });
      tools.push({
        toolId: 'chatgpt-plus',
        name: 'ChatGPT Plus (GPT-4o)',
        category: 'General Intelligence',
        suitabilityScore: 90,
        rationale:
          'Fast, versatile general intelligence for brainstorming, writing, and synthesis.',
        officialUrl: 'https://chatgpt.com',
      });
    }

    return tools.slice(0, 3);
  }
}

export const promptEfficiencyService = new PromptEfficiencyService();
