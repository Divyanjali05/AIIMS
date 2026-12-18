import { describe, it, expect } from 'vitest';
import { FreeQuestionsService } from '../freeQuestions.service';
import {
  CREDIT_ECONOMY_CONFIG,
  FREE_QUESTIONS_DEFINITIONS,
} from '../../config/creditEconomy.config';
import { promptEfficiencyService } from '../promptEfficiency.service';
import { toolInferenceService } from '../toolInference.service';
import { DomainExplorerService } from '../wallet/domainExplorer.service';
import { ToolComparisonService } from '../wallet/toolComparison.service';
import { compareToolsSchema, compareCustomToolsSchema } from '../../schemas/wallet.schema';
import type { AIProvider } from '../wallet/aiProvider.service';

describe('AIIMS Master Credit Economy & AI Tool Discovery Pipeline', () => {
  describe('1. Free Questions Service & Credit Economy Config', () => {
    it('should identify all 6 canonical free questions accurately', () => {
      // 3 Clarity free questions
      expect(
        FreeQuestionsService.isFreeQuestion(
          'CLARITY',
          'Understanding',
          FREE_QUESTIONS_DEFINITIONS.CLARITY.Level1_Q1
        )
      ).toBe(true);
      expect(
        FreeQuestionsService.isFreeQuestion(
          'CLARITY',
          'Workflow',
          FREE_QUESTIONS_DEFINITIONS.CLARITY.Level2_Q1
        )
      ).toBe(true);
      expect(
        FreeQuestionsService.isFreeQuestion(
          'CLARITY',
          'Agentic',
          FREE_QUESTIONS_DEFINITIONS.CLARITY.Level3_Q1
        )
      ).toBe(true);

      // 3 Focus free questions
      expect(
        FreeQuestionsService.isFreeQuestion(
          'FOCUS',
          'Easy',
          FREE_QUESTIONS_DEFINITIONS.FOCUS.Level1_Q1
        )
      ).toBe(true);
      expect(
        FreeQuestionsService.isFreeQuestion(
          'FOCUS',
          'Medium',
          FREE_QUESTIONS_DEFINITIONS.FOCUS.Level2_Q1
        )
      ).toBe(true);
      expect(
        FreeQuestionsService.isFreeQuestion(
          'FOCUS',
          'Hard',
          FREE_QUESTIONS_DEFINITIONS.FOCUS.Level3_Q1
        )
      ).toBe(true);
    });

    it('should charge 0 AC for free questions, 15 AC for Clarity paid questions, and 25 AC for Focus paid questions', () => {
      // Free questions
      expect(
        FreeQuestionsService.getSubmissionCharge('CLARITY', 'Understanding', 'clarity-und-01')
      ).toBe(0);
      expect(FreeQuestionsService.getSubmissionCharge('FOCUS', 'Easy', 'focus-pe-easy-01')).toBe(0);
      expect(
        FreeQuestionsService.getPasteCharge('CLARITY', 'Understanding', 'clarity-und-01')
      ).toBe(0);

      // Paid Clarity question (15 AC)
      expect(
        FreeQuestionsService.getSubmissionCharge('CLARITY', 'Understanding', 'clarity-und-02')
      ).toBe(CREDIT_ECONOMY_CONFIG.PAID_SUBMISSION_CHARGE); // 15 AC
      expect(
        FreeQuestionsService.getPasteCharge('CLARITY', 'Understanding', 'clarity-und-02')
      ).toBe(0);

      // Paid Focus question (25 AC)
      expect(FreeQuestionsService.getSubmissionCharge('FOCUS', 'Easy', 'focus-pe-easy-02')).toBe(
        CREDIT_ECONOMY_CONFIG.FOCUS_PAID_SUBMISSION_CHARGE
      ); // 25 AC

      expect(CREDIT_ECONOMY_CONFIG.PAID_SUBMISSION_CHARGE).toBe(15);
      expect(CREDIT_ECONOMY_CONFIG.FOCUS_PAID_SUBMISSION_CHARGE).toBe(25);
      expect(CREDIT_ECONOMY_CONFIG.PROMPT_PASTE_CHARGE).toBe(0);
      expect(CREDIT_ECONOMY_CONFIG.INITIAL_WALLET_GRANT).toBe(500);
      expect(CREDIT_ECONOMY_CONFIG.HIGH_SCORE_THRESHOLD).toBe(95);
      expect(CREDIT_ECONOMY_CONFIG.HIGH_SCORE_DEFAULT_REWARD).toBe(10);
    });
  });

  describe('2. Prompt Efficiency Analyzer (8 Dimensions)', () => {
    it('should evaluate prompts across all 8 core dimensions', () => {
      const detailedPrompt = `
Act as a Senior Database Administrator.
Objective: We need to diagnose and resolve an intermittent connection pool exhaustion issue in our PostgreSQL 15 production cluster.
Background context: Our Kubernetes microservices cluster handles 5,000 queries per second with Node.js PgPool clients.
Instructions:
1. Analyze connection starvation failure modes under high concurrency.
2. Outline recommended PgBouncer transaction-pooling configuration parameters.
3. Provide step-by-step diagnostic queries.
Constraints:
- Do not suggest horizontal read-replica scaling.
- Keep response under 500 words.
Expected output format:
- Format response as Markdown tables and SQL code snippets.
Relevant example:
- For example: max_connections = 200, pool_mode = transaction.
Success criteria:
- Verified by zero idle connections in transaction state and sub-5ms pool wait latency.
      `;

      const report = promptEfficiencyService.analyzePrompt(detailedPrompt);

      expect(report).toBeDefined();
      expect(report.totalScore).toBeGreaterThanOrEqual(80);
      expect(['Good', 'Excellent']).toContain(report.classification);

      // Verify all 8 dimensions are present
      expect(report.dimensions.problemUnderstanding).toBeDefined();
      expect(report.dimensions.contextCompleteness).toBeDefined();
      expect(report.dimensions.instructionClarity).toBeDefined();
      expect(report.dimensions.specificity).toBeDefined();
      expect(report.dimensions.constraints).toBeDefined();
      expect(report.dimensions.expectedOutputDefinition).toBeDefined();
      expect(report.dimensions.relevantExamplesOrData).toBeDefined();
      expect(report.dimensions.successCriteria).toBeDefined();

      // Check feedback and rewrite
      expect(report.strengths.length).toBeGreaterThan(0);
      expect(report.improvedPromptExample).toBeDefined();
      expect(report.recommendedAITools.length).toBeGreaterThan(0);
    });

    it('should classify vague brief prompts as Poor and provide improvement suggestions', () => {
      const vaguePrompt = 'Write code for a bot.';
      const report = promptEfficiencyService.analyzePrompt(vaguePrompt);

      expect(report.totalScore).toBeLessThan(60);
      expect(report.classification).toBe('Poor');
      expect(report.weaknesses.length).toBeGreaterThan(0);
      expect(report.missingInformation.length).toBeGreaterThan(0);
      expect(report.improvementSuggestions.length).toBeGreaterThan(0);
    });
  });

  describe('3. AI Tool Inference Engine', () => {
    it('should correctly infer Perplexity AI with citation evidence', () => {
      const perplexityContent = `
According to recent AI benchmark evaluations [1], Claude 3.5 Sonnet leads on SWE-bench.
Sources:
[1] https://evals.anthropic.com/benchmarks
Related questions:
View sources for model latency.
      `;

      const result = toolInferenceService.inferTool(perplexityContent);

      expect(result.likelyTool).toBe('Perplexity AI');
      expect(result.isProven).toBe(true);
      expect(result.confidence).toBeGreaterThanOrEqual(50);
      expect(result.status).toBe('INFERRED_UNCONFIRMED');
      expect(result.evidence.length).toBeGreaterThan(0);
    });

    it('should return Insufficient Evidence when text lacks distinct tool signatures (< 30% confidence)', () => {
      const genericContent =
        'The sun rises in the east and sets in the west. Water boils at 100 degrees Celsius.';
      const result = toolInferenceService.inferTool(genericContent);

      expect(result.likelyTool).toBe('Insufficient Evidence');
      expect(result.isProven).toBe(false);
      expect(result.status).toBe('UNCONFIRMED');
      expect(result.confidence).toBeLessThan(30);
    });
  });

  describe('4. Level 3 Domain Tool Explorer', () => {
    it('should contain all 10 canonical AI domains with verified tools', () => {
      const domains = DomainExplorerService.getDomains();

      expect(domains.length).toBe(10);

      const expectedDomainIds = [
        'software-engineering',
        'data-science',
        'ui-ux-design',
        'business-financial',
        'scientific-research',
        'marketing-content',
        'project-management',
        'cybersecurity-cloud',
        'healthcare-medical',
        'legal-governance',
      ];

      for (const id of expectedDomainIds) {
        const found = domains.find((d) => d.id === id);
        expect(found).toBeDefined();
        expect(found!.topTools.length).toBeGreaterThan(0);
        expect(found!.topTools[0].officialUrl).toMatch(/^https?:\/\//);
        expect(found!.keyWorkflows.length).toBeGreaterThan(0);
      }
    });
  });

  describe('5. Level 2 Tool Comparison Engine (10 Dimensions)', () => {
    it('should generate a 10-dimension comparison matrix for selected tools', () => {
      const result = ToolComparisonService.compareToolsForRequirement(
        ['tool-chatgpt', 'tool-claude'],
        'Compare code reasoning and context capabilities'
      );

      expect(result).toBeDefined();
      expect(result.tools.length).toBe(2);
      expect(result.comparisonCriteria.length).toBe(10);

      const criteriaNames = result.comparisonCriteria.map((c) => c.criterion);
      expect(criteriaNames.some((c) => c.includes('Primary Capability'))).toBe(true);
      expect(criteriaNames.some((c) => c.includes('Context Window'))).toBe(true);
      expect(criteriaNames.some((c) => c.includes('Code Generation'))).toBe(true);
      expect(criteriaNames.some((c) => c.includes('Web Search'))).toBe(true);
      expect(criteriaNames.some((c) => c.includes('Multimodal'))).toBe(true);
      expect(criteriaNames.some((c) => c.includes('Pricing'))).toBe(true);
      expect(criteriaNames.some((c) => c.includes('Data Privacy'))).toBe(true);
      expect(criteriaNames.some((c) => c.includes('Learning Scenarios'))).toBe(true);
    });

    it('should preserve userRequirement and legacy toolAId/toolBId in compareToolsSchema and tailor synthesis', () => {
      const parsedReq = compareToolsSchema.safeParse({
        toolIds: ['tool-copilot', 'tool-gemini-pro'],
        userRequirement: 'IDE code completion inside VS Code',
      });
      expect(parsedReq.success).toBe(true);
      if (parsedReq.success) {
        expect(parsedReq.data.userRequirement).toBe('IDE code completion inside VS Code');
      }

      const parsedLegacy = compareToolsSchema.safeParse({
        toolAId: 'tool-cursor',
        toolBId: 'tool-copilot',
        task: 'Coding assistance',
      });
      expect(parsedLegacy.success).toBe(true);
      if (parsedLegacy.success) {
        expect(parsedLegacy.data.task).toBe('Coding assistance');
      }

      const invalidSingle = compareToolsSchema.safeParse({ toolIds: ['tool-copilot'] });
      expect(invalidSingle.success).toBe(false);

      const comparison = ToolComparisonService.compareToolsForRequirement(
        ['tool-copilot', 'tool-gemini-pro'],
        'IDE code completion inside VS Code'
      );
      expect(comparison.userRequirement).toBe('IDE code completion inside VS Code');
      expect(comparison.overallSynthesis).toContain('IDE code completion inside VS Code');
      expect(comparison.overallSynthesis).toContain('GitHub Copilot');
      expect(comparison.fitAnalysis['tool-copilot'].whyItFits).toContain(
        'IDE code completion inside VS Code'
      );

      const msCopilotComparison = ToolComparisonService.compareToolsForRequirement(
        ['tool-gemini-pro', 'tool-microsoft-copilot'],
        'Microsoft 365 office productivity and web citations'
      );
      expect(msCopilotComparison.tools.map((t) => t.id)).toEqual([
        'tool-gemini-pro',
        'tool-microsoft-copilot',
      ]);
      expect(msCopilotComparison.overallSynthesis).toContain('Microsoft Copilot');
    });

    it('should validate compareCustomToolsSchema and compare unlisted custom tools safely with or without AI', async () => {
      expect(
        compareCustomToolsSchema.safeParse({
          customTools: [{ name: 'Antigravity' }],
        }).success
      ).toBe(false);

      expect(
        compareCustomToolsSchema.safeParse({
          toolIds: ['tool-gemini-pro'],
          customTools: [{ name: 'Antigravity' }, { name: 'Readdy AI' }],
          userRequirement: 'Build interactive React apps',
        }).success
      ).toBe(true);

      const mockLiveAiProvider: AIProvider = {
        name: 'Mock Gemini',
        isAvailable: () => true,
        getStatus: () => 'READY',
        assessToolCandidate: async () => ({
          rawResponse: '{}',
          modelUsed: 'mock-model',
          providerName: 'Mock Gemini',
          status: 'SUCCESS',
          isAIAssessed: true,
        }),
        generateStructuredJson: async () => ({
          rawResponse: '{}',
          modelUsed: 'mock-model',
          providerName: 'Mock Gemini',
          status: 'SUCCESS',
          isAIAssessed: true,
          parsedJson: {
            taskDomain: 'Software & Technology',
            customTools: [
              {
                inputId: 'custom-antigravity-1',
                displayName: 'Antigravity',
                provider: 'Google',
                category: 'Agentic Coding',
                shortDescription: 'Agentic IDE and autonomous coding assistant.',
                pricingSummary: 'Check vendor site (unverified)',
                freePlan: 'Check vendor site',
                domains: ['Software & Technology'],
                skillLevel: 'Intermediate',
                capabilities: ['Agentic coding', 'Workspace edits'],
                strengths: ['Full-stack orchestration'],
                limitations: ['Preview release'],
                modelArchitecture: 'Gemini Frontier',
                bestScenario: 'Multi-file repository refactoring',
              },
              {
                inputId: 'custom-ready-ai-2',
                displayName: 'Readdy AI',
                provider: 'Readdy',
                category: 'Reasoning & Writing',
                shortDescription: 'AI-assisted UI and web prototype builder.',
                pricingSummary: 'Freemium (unverified)',
                freePlan: 'Check vendor site',
                domains: ['Design & Creative'],
                skillLevel: 'Beginner',
                capabilities: ['UI generation', 'Wireframe scaffolding'],
                strengths: ['Rapid UI mockups'],
                limitations: ['Limited custom backend control'],
                modelArchitecture: 'Proprietary UI generator',
                bestScenario: 'Quick marketing & landing page prototypes',
              },
            ],
            fitAnalysis: {
              'custom-antigravity-1': {
                whyItFits: 'Handles full-stack code edits.',
                bestSuitedScenario: 'End-to-end engineering',
                keyTradeoff: 'Higher setup complexity',
              },
              'custom-ready-ai-2': {
                whyItFits: 'Fast UI prototyping.',
                bestSuitedScenario: 'Initial visual mockups',
                keyTradeoff: 'Less suited for custom backend APIs',
              },
            },
            overallSynthesis:
              'For "Build interactive React apps", Antigravity leads on full-stack code workflows while Readdy AI excels at rapid UI prototyping.',
          },
        }),
      };

      const aiResult = await ToolComparisonService.compareWithCustomToolsAsync({
        customTools: [{ name: 'Antigravity' }, { name: 'Ready AI' }],
        userRequirement: 'Build interactive React apps',
        aiProviderOverride: mockLiveAiProvider,
      });

      expect(aiResult.containsUnverifiedTools).toBe(true);
      expect(aiResult.isAIAssessed).toBe(true);
      expect(aiResult.aiProviderUsed).toBe('Mock Gemini');
      expect(aiResult.tools.length).toBe(2);
      expect(aiResult.tools[0].verificationStatus).toBe('UNVERIFIED');
      expect(aiResult.tools[0].officialWebsite).toBe('');
      expect(aiResult.comparisonCriteria.length).toBe(10);
      expect(aiResult.overallSynthesis).toContain('Antigravity');

      const offlineProvider: AIProvider = {
        name: 'Offline Rule Engine',
        isAvailable: () => false,
        getStatus: () => 'CONFIG_ERROR',
        assessToolCandidate: async () => ({
          rawResponse: '',
          modelUsed: 'none',
          providerName: 'Offline Rule Engine',
          status: 'CONFIG_ERROR',
          isAIAssessed: false,
        }),
      };

      const offlineResult = await ToolComparisonService.compareWithCustomToolsAsync({
        customTools: [{ name: 'Antigravity' }, { name: 'Ready AI' }],
        userRequirement: 'Build interactive React apps',
        aiProviderOverride: offlineProvider,
      });

      expect(offlineResult.containsUnverifiedTools).toBe(true);
      expect(offlineResult.isAIAssessed).toBe(false);
      expect(offlineResult.tools[0].pricingDetails.type).toBe('UNKNOWN');
      expect(offlineResult.overallSynthesis).toContain('not yet in the verified');

      const promotedResult = await ToolComparisonService.compareWithCustomToolsAsync({
        customTools: [{ name: 'Gemini 1.5 Pro' }, { name: 'Microsoft Copilot' }],
        userRequirement: 'Web research',
        aiProviderOverride: offlineProvider,
      });
      expect(promotedResult.containsUnverifiedTools).toBe(false);
      expect(promotedResult.tools.map((t) => t.id)).toEqual([
        'tool-gemini-pro',
        'tool-microsoft-copilot',
      ]);
    });
  });
});
