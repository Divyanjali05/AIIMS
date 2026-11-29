import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { prisma } from '../../config/prisma';
import { resetPrismaTestDouble, uninstallPrismaTestDouble } from './helpers/prismaTestDouble';
import { FreeQuestionsService } from '../freeQuestions.service';
import {
  CREDIT_ECONOMY_CONFIG,
  FREE_QUESTIONS_DEFINITIONS,
} from '../../config/creditEconomy.config';
import { creditsLedgerService } from '../creditsLedger.service';
import { rewardApprovalService } from '../rewardApproval.service';
import { promptEfficiencyService } from '../promptEfficiency.service';
import { toolInferenceService } from '../toolInference.service';
import { DomainExplorerService } from '../wallet/domainExplorer.service';
import { ToolComparisonService } from '../wallet/toolComparison.service';
import { defaultAssessment, defaultAnalysis } from '../../utils/userMapper';

describe('AIIMS Post-Implementation Audit & End-to-End Validation', () => {
  beforeEach(() => {
    resetPrismaTestDouble();
  });

  afterAll(() => {
    uninstallPrismaTestDouble();
  });

  // Helper to create seed user with credits
  async function seedUser(id: string, credits: number = 500, role: string = 'learner') {
    return await prisma.user.create({
      data: {
        id,
        email: `${id}@example.com`,
        name: `User ${id}`,
        role,
        aiimsCredits: credits,
        assessmentStatus: 'not_started',
        assessmentData: defaultAssessment(),
        analysisData: defaultAnalysis(),
      },
    });
  }

  // ==========================================================================
  // 1. Credit Economy Verification (Exact Business Rules)
  // ==========================================================================
  describe('1. Credit Economy Verification', () => {
    it('1.1 Initial wallet grant is +500 AC and cannot be duplicated', async () => {
      const userId = 'user-welcome-test-01';
      await seedUser(userId, 0);

      // Award initial grant
      const tx1 = await creditsLedgerService.executeTransaction({
        userId,
        type: 'EARN',
        category: 'REWARD',
        amount: CREDIT_ECONOMY_CONFIG.INITIAL_WALLET_GRANT, // 500
        reason: 'Welcome Learning Grant (+500 AC)',
        source: 'SYSTEM',
        sourceId: 'WELCOME_BONUS',
        idempotencyKey: `welcome::${userId}`,
      });

      expect(tx1.success).toBe(true);
      expect(tx1.newBalance).toBe(500);

      // Verify wallet balance
      const balance1 = await creditsLedgerService.getBalance(userId);
      expect(balance1).toBe(500);

      // Attempt duplicate welcome grant
      const tx2 = await creditsLedgerService.executeTransaction({
        userId,
        type: 'EARN',
        category: 'REWARD',
        amount: CREDIT_ECONOMY_CONFIG.INITIAL_WALLET_GRANT,
        reason: 'Welcome Learning Grant (+500 AC)',
        source: 'SYSTEM',
        sourceId: 'WELCOME_BONUS',
        idempotencyKey: `welcome::${userId}`,
      });

      expect(tx2.duplicate).toBe(true);
      expect(tx2.newBalance).toBe(500);

      // Balance remains strictly 500 AC (no double award)
      const balance2 = await creditsLedgerService.getBalance(userId);
      expect(balance2).toBe(500);
    });

    it('1.2 Exactly 6 canonical questions charge 0 AC submission and 0 AC paste', async () => {
      const freeCases = [
        { mod: 'CLARITY', lvl: 'Understanding', qId: FREE_QUESTIONS_DEFINITIONS.CLARITY.Level1_Q1 },
        { mod: 'CLARITY', lvl: 'Workflow', qId: FREE_QUESTIONS_DEFINITIONS.CLARITY.Level2_Q1 },
        { mod: 'CLARITY', lvl: 'Agentic', qId: FREE_QUESTIONS_DEFINITIONS.CLARITY.Level3_Q1 },
        { mod: 'FOCUS', lvl: 'Easy', qId: FREE_QUESTIONS_DEFINITIONS.FOCUS.Level1_Q1 },
        { mod: 'FOCUS', lvl: 'Medium', qId: FREE_QUESTIONS_DEFINITIONS.FOCUS.Level2_Q1 },
        { mod: 'FOCUS', lvl: 'Hard', qId: FREE_QUESTIONS_DEFINITIONS.FOCUS.Level3_Q1 },
      ];

      const userId = 'user-free-audit-01';
      await seedUser(userId, 500);

      for (const fc of freeCases) {
        expect(FreeQuestionsService.isFreeQuestion(fc.mod, fc.lvl, fc.qId)).toBe(true);
        expect(FreeQuestionsService.getSubmissionCharge(fc.mod, fc.lvl, fc.qId)).toBe(0);
        expect(FreeQuestionsService.getPasteCharge(fc.mod, fc.lvl, fc.qId)).toBe(0);

        // Process paste event on free question
        const pasteRes = await creditsLedgerService.processPasteEvent({
          userId,
          pasteEventId: `paste-free-${fc.qId}`,
          module: fc.mod,
          level: fc.lvl,
          questionId: fc.qId,
          textLength: 150,
        });

        expect(pasteRes.success).toBe(true);
        expect(pasteRes.isFree).toBe(true);
        expect(pasteRes.creditsDeducted).toBe(0);
      }

      // Balance remains intact at 500 AC
      const finalBal = await creditsLedgerService.getBalance(userId);
      expect(finalBal).toBe(500);
    });

    it('1.3 Paid question submissions deduct exactly 15 AC and paste events deduct 5 AC', async () => {
      const userId = 'user-paid-audit-01';
      await seedUser(userId, 500);

      // Paid Clarity submission (15 AC)
      const claritySub = await creditsLedgerService.executeTransaction({
        userId,
        type: 'SPEND',
        category: 'TASK_USAGE',
        amount: CREDIT_ECONOMY_CONFIG.PAID_SUBMISSION_CHARGE,
        reason: 'Clarity AI Task Submission (-15 AC)',
        source: 'CLARITY',
        sourceId: 'clarity-und-02',
        idempotencyKey: 'clarity-sub-asg-paid-01',
        relatedTaskId: 'clarity-und-02',
      });

      expect(claritySub.success).toBe(true);
      expect(claritySub.newBalance).toBe(485);

      // Paid Focus submission (15 AC)
      const focusSub = await creditsLedgerService.executeTransaction({
        userId,
        type: 'SPEND',
        category: 'TASK_USAGE',
        amount: CREDIT_ECONOMY_CONFIG.PAID_SUBMISSION_CHARGE,
        reason: 'Focus Task Submission (-15 AC)',
        source: 'FOCUS',
        sourceId: 'focus-pe-easy-02',
        idempotencyKey: 'focus-sub-asg-paid-02',
        relatedTaskId: 'focus-pe-easy-02',
      });

      expect(focusSub.success).toBe(true);
      expect(focusSub.newBalance).toBe(470);

      // Paid prompt paste event (5 AC)
      const pasteRes = await creditsLedgerService.processPasteEvent({
        userId,
        pasteEventId: 'paste-paid-evt-01',
        module: 'CLARITY',
        level: 'Understanding',
        questionId: 'clarity-und-02',
        textLength: 200,
      });

      expect(pasteRes.success).toBe(true);
      expect(pasteRes.isFree).toBe(false);
      expect(pasteRes.creditsDeducted).toBe(5);
      expect(pasteRes.balance).toBe(465);

      const bal = await creditsLedgerService.getBalance(userId);
      expect(bal).toBe(465);
    });

    it('1.4 High-performance Clarity/Focus reward (+10 AC) requires score >= 95% and Admin approval', async () => {
      const adminId = 'admin-audit-01';
      const learnerId = 'learner-high-perf-01';
      await seedUser(adminId, 0, 'admin');
      await seedUser(learnerId, 450);

      // Create QuestionBank question
      await prisma.questionBank.create({
        data: {
          questionId: 'clarity-perf-01',
          topic: 'Understanding',
          level: 'Easy',
          title: 'Advanced Constraints Challenge',
          promptText: 'Design a system',
          testScenario: 'Scenario',
        },
      });

      // Create QuestionAttempt with 96% score
      const attemptId = 'att-high-score-01';
      await prisma.questionAttempt.create({
        data: {
          attemptId,
          assignmentId: 'asg-perf-01',
          learnerId,
          questionId: 'clarity-perf-01',
          topic: 'Understanding',
          level: 'Easy',
          submittedAnswer: 'Exemplary solution with comprehensive reasoning.',
          score: 96,
        },
      });

      // Query eligible rewards
      const eligible = await rewardApprovalService.getEligibleRewards({ status: 'PENDING' });
      expect(eligible.items.some((i) => i.attemptId === attemptId)).toBe(true);

      // Admin approves reward
      const approveRes = await rewardApprovalService.approveReward({
        attemptId,
        adminId,
        adminName: 'Lead Admin',
        rewardAmount: 10,
        note: 'Outstanding constraint enforcement',
      });

      expect(approveRes.success).toBe(true);
      expect(approveRes.rewardAmount).toBe(10);
      expect(approveRes.newBalance).toBe(460); // 450 + 10

      // Learner balance is now 460 AC
      const finalBal = await creditsLedgerService.getBalance(learnerId);
      expect(finalBal).toBe(460);

      // Verify second approval attempt is strictly rejected
      const repeatRes = await rewardApprovalService.approveReward({
        attemptId,
        adminId,
        rewardAmount: 10,
      });

      expect(repeatRes.success).toBe(false);
      expect(repeatRes.error).toContain('already been approved');
      expect(await creditsLedgerService.getBalance(learnerId)).toBe(460);
    });
  });

  // ==========================================================================
  // 2. Real Database Verification & Ledger Reconciliation
  // ==========================================================================
  describe('2. Real Database Verification & Reconciliation', () => {
    it('2.1 Wallet balance strictly equals mathematical sum of ledger entries', async () => {
      const userId = 'user-reconcile-01';
      await seedUser(userId, 500);

      // Seed 1: Initial grant in ledger
      await prisma.creditLedger.create({
        data: {
          userId,
          type: 'EARN',
          category: 'REWARD',
          amount: 500,
          balanceBefore: 0,
          balanceAfter: 500,
          reason: 'Initial Grant',
          source: 'SYSTEM',
          sourceId: 'WELCOME_BONUS',
          idempotencyKey: `welcome::${userId}`,
        },
      });

      // Action 1: Spend 15 AC
      await creditsLedgerService.executeTransaction({
        userId,
        type: 'SPEND',
        category: 'TASK_USAGE',
        amount: 15,
        reason: 'Task 1',
        source: 'CLARITY',
        idempotencyKey: `spend-1-${userId}`,
      });

      // Action 2: Spend 5 AC (paste)
      await creditsLedgerService.executeTransaction({
        userId,
        type: 'SPEND',
        category: 'TASK_USAGE',
        amount: 5,
        reason: 'Paste 1',
        source: 'CLARITY',
        idempotencyKey: `spend-2-${userId}`,
      });

      // Action 3: Earn 10 AC (High-score reward)
      await creditsLedgerService.executeTransaction({
        userId,
        type: 'EARN',
        category: 'REWARD',
        amount: 10,
        reason: 'High-score bonus',
        source: 'REWARD_APPROVAL',
        idempotencyKey: `earn-1-${userId}`,
      });

      // Action 4: Refund 15 AC
      await creditsLedgerService.executeTransaction({
        userId,
        type: 'REFUND',
        category: 'REFUND',
        amount: 15,
        reason: 'Provider timeout refund',
        source: 'CLARITY',
        idempotencyKey: `refund-1-${userId}`,
      });

      // Calculate ledger sum
      const allTx = await prisma.creditLedger.findMany({ where: { userId } });
      let calculatedSum = 0;
      for (const t of allTx) {
        if (t.type === 'EARN' || t.type === 'REFUND') calculatedSum += t.amount;
        else if (t.type === 'SPEND') calculatedSum -= t.amount;
      }

      // Expected: 500 - 15 - 5 + 10 + 15 = 505 AC
      expect(calculatedSum).toBe(505);

      // Verify User table row
      const userRow = await prisma.user.findUnique({ where: { id: userId } });
      expect(userRow?.aiimsCredits).toBe(505);
      expect(userRow?.aiimsCredits).toBe(calculatedSum);

      // Verify each transaction has valid balance progression
      for (const t of allTx) {
        expect(t.id).toBeDefined();
        expect(typeof t.id).toBe('string');
        const expectedDiff = t.type === 'EARN' || t.type === 'REFUND' ? t.amount : -t.amount;
        expect(t.balanceAfter - t.balanceBefore).toBe(expectedDiff);
      }
    });
  });

  // ==========================================================================
  // 3. Duplicate and Abuse Testing
  // ==========================================================================
  describe('3. Duplicate and Abuse Testing', () => {
    it('3.1 Replayed paste event IDs deduct 0 AC and do not alter balance', async () => {
      const userId = 'user-paste-replay-01';
      await seedUser(userId, 500);

      const pasteEventId = 'unique-paste-id-9988';

      // First paste event -> -5 AC
      const first = await creditsLedgerService.processPasteEvent({
        userId,
        pasteEventId,
        module: 'CLARITY',
        level: 'Workflow',
        questionId: 'clarity-wf-02', // paid
        textLength: 100,
      });

      expect(first.success).toBe(true);
      expect(first.creditsDeducted).toBe(5);
      expect(first.balance).toBe(495);

      // Second paste event with identical pasteEventId -> 0 AC deducted
      const second = await creditsLedgerService.processPasteEvent({
        userId,
        pasteEventId,
        module: 'CLARITY',
        level: 'Workflow',
        questionId: 'clarity-wf-02',
        textLength: 100,
      });

      expect(second.success).toBe(true);
      expect(second.duplicate).toBe(true);
      expect(second.creditsDeducted).toBe(0);
      expect(second.balance).toBe(495);

      // Ensure balance remains strictly 495 AC
      const finalBal = await creditsLedgerService.getBalance(userId);
      expect(finalBal).toBe(495);
    });

    it('3.2 Concurrent parallel submissions with same idempotency key execute exactly once', async () => {
      const userId = 'user-race-submit-01';
      await seedUser(userId, 500);

      const idempotencyKey = `clarity-sub-race-${Date.now()}`;

      // Launch 5 concurrent submissions simultaneously
      const results = await Promise.all([
        creditsLedgerService.executeTransaction({
          userId,
          type: 'SPEND',
          amount: 15,
          reason: 'Race Submission',
          source: 'CLARITY',
          idempotencyKey,
        }),
        creditsLedgerService.executeTransaction({
          userId,
          type: 'SPEND',
          amount: 15,
          reason: 'Race Submission',
          source: 'CLARITY',
          idempotencyKey,
        }),
        creditsLedgerService.executeTransaction({
          userId,
          type: 'SPEND',
          amount: 15,
          reason: 'Race Submission',
          source: 'CLARITY',
          idempotencyKey,
        }),
        creditsLedgerService.executeTransaction({
          userId,
          type: 'SPEND',
          amount: 15,
          reason: 'Race Submission',
          source: 'CLARITY',
          idempotencyKey,
        }),
        creditsLedgerService.executeTransaction({
          userId,
          type: 'SPEND',
          amount: 15,
          reason: 'Race Submission',
          source: 'CLARITY',
          idempotencyKey,
        }),
      ]);

      const primary = results.filter((r) => r.success && !r.duplicate);
      const duplicates = results.filter((r) => r.duplicate);

      // Exactly 1 charged, 4 recognized as duplicates
      expect(primary.length).toBe(1);
      expect(duplicates.length).toBe(4);

      // Exactly 15 AC deducted (500 - 15 = 485)
      const balance = await creditsLedgerService.getBalance(userId);
      expect(balance).toBe(485);
    });

    it('3.3 Insufficient wallet balance blocks submission with INSUFFICIENT_CREDITS and zero deduction', async () => {
      const userId = 'user-poor-01';
      await seedUser(userId, 10); // Balance 10 AC (< 15 AC required)

      const result = await creditsLedgerService.executeTransaction({
        userId,
        type: 'SPEND',
        amount: 15,
        reason: 'Paid Submission',
        source: 'FOCUS',
        idempotencyKey: 'fail-sub-01',
      });

      expect(result.success).toBe(false);
      expect(result.code).toBe('INSUFFICIENT_CREDITS');
      expect(result.balance).toBe(10);

      // Balance remains strictly unchanged at 10 AC
      const finalBal = await creditsLedgerService.getBalance(userId);
      expect(finalBal).toBe(10);
    });
  });

  // ==========================================================================
  // 4. Free Question Verification & Tamper Protection
  // ==========================================================================
  describe('4. Free Question Verification & Backend Enforcement', () => {
    it('4.1 Only canonical 6 questions are recognized as free regardless of client parameters', () => {
      // 6 Canonical free IDs
      expect(
        FreeQuestionsService.isFreeQuestion('CLARITY', 'Understanding', 'clarity-und-01')
      ).toBe(true);
      expect(FreeQuestionsService.isFreeQuestion('CLARITY', 'Workflow', 'clarity-wf-01')).toBe(
        true
      );
      expect(FreeQuestionsService.isFreeQuestion('CLARITY', 'Agentic', 'clarity-agt-01')).toBe(
        true
      );
      expect(FreeQuestionsService.isFreeQuestion('FOCUS', 'Easy', 'focus-pe-easy-01')).toBe(true);
      expect(FreeQuestionsService.isFreeQuestion('FOCUS', 'Medium', 'focus-pe-med-01')).toBe(true);
      expect(FreeQuestionsService.isFreeQuestion('FOCUS', 'Hard', 'focus-pe-hard-01')).toBe(true);

      // Falsified attempt: passing wrong question ID with free parameters
      expect(
        FreeQuestionsService.isFreeQuestion('CLARITY', 'Understanding', 'clarity-und-02')
      ).toBe(false);
      expect(FreeQuestionsService.isFreeQuestion('CLARITY', 'Workflow', 'clarity-wf-05')).toBe(
        false
      );
      expect(FreeQuestionsService.isFreeQuestion('FOCUS', 'Easy', 'focus-pe-easy-02')).toBe(false);
      expect(FreeQuestionsService.isFreeQuestion('FOCUS', 'Hard', 'focus-pe-hard-09')).toBe(false);

      // Case insensitive & whitespace trimmed resilience
      expect(
        FreeQuestionsService.isFreeQuestion('clarity', 'understanding', '  clarity-und-01  ')
      ).toBe(true);
    });
  });

  // ==========================================================================
  // 5. Prompt Intelligence Verification (5 Test Scenarios)
  // ==========================================================================
  describe('5. Prompt Intelligence Verification (5 Prompt Scenarios)', () => {
    it('5.1 Scenario 1: Vague Prompt ("write code for a chatbot")', () => {
      const res = promptEfficiencyService.analyzePrompt('write code for a chatbot');
      expect(res.totalScore).toBeLessThan(60);
      expect(res.classification).toBe('Poor');
      expect(res.weaknesses.length).toBeGreaterThan(0);
      expect(res.missingInformation.length).toBeGreaterThan(0);
      expect(res.improvedPromptExample).toBeDefined();
    });

    it('5.2 Scenario 2: Well-Structured Prompt (All 8 dimensions covered)', () => {
      const fullPrompt = `
Act as a Principal Software Engineer.
Objective: Diagnose an intermittent race condition in our PostgreSQL credit ledger transaction handler.
Background: Our system runs Node.js microservices processing 1,000 concurrent credit mutations per second.
Instructions:
1. Review the row-level locking strategy and select-for-update semantics.
2. Formulate a deterministic idempotency verification algorithm.
3. Provide step-by-step SQL queries to detect ledger balance drift.
Constraints:
- Do not introduce Redis or external distributed locks.
- Keep total response length under 600 words.
Expected output format:
- Format response with clear Markdown headers, a table of failure modes, and code blocks.
Relevant example:
- For example: SELECT * FROM users WHERE id = $1 FOR UPDATE.
Success criteria:
- Validated by zero deadlocks under 500 concurrent Vitest simulations.
      `;

      const res = promptEfficiencyService.analyzePrompt(fullPrompt);
      expect(res.totalScore).toBeGreaterThanOrEqual(80);
      expect(['Good', 'Excellent']).toContain(res.classification);
      expect(res.dimensions.problemUnderstanding.score).toBeGreaterThanOrEqual(70);
      expect(res.dimensions.constraints.score).toBeGreaterThanOrEqual(70);
      expect(res.dimensions.expectedOutputDefinition.score).toBeGreaterThanOrEqual(70);
      expect(res.dimensions.relevantExamplesOrData.score).toBeGreaterThanOrEqual(70);
      expect(res.dimensions.successCriteria.score).toBeGreaterThanOrEqual(70);
    });

    it('5.3 Scenario 3: Prompt with Missing Context (flags context completeness weakness)', () => {
      const noContextPrompt = `
Generate a SQL query to select all active users.
Constraints: Keep under 100 words. Output as SQL block. Success criteria: verified by database.
      `;
      const res = promptEfficiencyService.analyzePrompt(noContextPrompt);
      expect(res.dimensions.contextCompleteness.score).toBeLessThan(50);
      expect(
        res.missingInformation.some(
          (m) => m.toLowerCase().includes('environment') || m.toLowerCase().includes('context')
        )
      ).toBe(true);
    });

    it('5.4 Scenario 4: Prompt with No Expected Output Definition (flags output schema missing)', () => {
      const noOutputPrompt = `
Analyze the customer feedback dataset to determine sentiment.
Background: We run an e-commerce platform with 10k monthly reviews.
Objective is to identify top complaints.
Constraints: Avoid generic summaries.
      `;
      const res = promptEfficiencyService.analyzePrompt(noOutputPrompt);
      expect(res.dimensions.expectedOutputDefinition.score).toBeLessThan(50);
      expect(res.missingInformation.some((m) => m.toLowerCase().includes('output'))).toBe(true);
    });

    it('5.5 Scenario 5: Prompt with Clear Constraints & Negative Boundaries', () => {
      const constraintsPrompt = `
Write a REST API endpoint in TypeScript.
Constraints:
- Do not use any third-party npm packages.
- Must not use any type.
- Limit response strictly under 200 words.
      `;
      const res = promptEfficiencyService.analyzePrompt(constraintsPrompt);
      expect(res.dimensions.constraints.detected).toBe(true);
      expect(res.dimensions.constraints.score).toBeGreaterThanOrEqual(80);
    });
  });

  // ==========================================================================
  // 6. AI Tool Inference Verification
  // ==========================================================================
  describe('6. AI Tool Inference Verification', () => {
    it('6.1 Accurately fingerprints explicit tool signatures', () => {
      // Perplexity with inline bracketed citations and sources
      const perp = toolInferenceService.inferTool(
        'Research shows LLMs plateau on reasoning [1][2]. Sources:\n[1] https://arxiv.org/abs/1234'
      );
      expect(perp.likelyTool).toBe('Perplexity AI');
      expect(perp.isProven).toBe(true);
      expect(perp.confidence).toBeGreaterThanOrEqual(50);

      // ChatGPT with characteristic disclaimer
      const gpt = toolInferenceService.inferTool(
        'As an AI language model, I do not have access to real-time information. Certainly! Here is a breakdown:'
      );
      expect(gpt.likelyTool).toBe('ChatGPT');
      expect(gpt.isProven).toBe(true);
      expect(gpt.confidence).toBeGreaterThanOrEqual(50);

      // Claude with artifact tag
      const claude = toolInferenceService.inferTool(
        '<antArtifact identifier="chart">Here is how I would approach this with nuance.</antArtifact>'
      );
      expect(claude.likelyTool).toBe('Claude');
      expect(claude.isProven).toBe(true);

      // GitHub Copilot with suggestion comment
      const copilot = toolInferenceService.inferTool(
        '// github copilot suggestion\nfunction calculateBalance() { return 500; }'
      );
      expect(copilot.likelyTool).toBe('GitHub Copilot');
      expect(copilot.isProven).toBe(true);
    });

    it('6.2 Returns "Insufficient Evidence" when confidence < 30% without claiming certainty', () => {
      const generic =
        'A compiler translates source code into machine code for execution on a processor.';
      const res = toolInferenceService.inferTool(generic);

      expect(res.likelyTool).toBe('Insufficient Evidence');
      expect(res.isProven).toBe(false);
      expect(res.status).toBe('UNCONFIRMED');
      expect(res.confidence).toBeLessThan(30);
      expect(res.evidence.some((e) => e.includes('lacks distinct stylistic'))).toBe(true);
    });
  });

  // ==========================================================================
  // 7. Tool Discovery, Comparison & Domain Explorer
  // ==========================================================================
  describe('7. Tool Discovery, 10-Dimension Comparison & Domain Explorer', () => {
    it('7.1 Level 3 Domain Explorer returns all 10 canonical domains with verified links', () => {
      const domains = DomainExplorerService.getDomains();
      expect(domains.length).toBe(10);

      for (const d of domains) {
        expect(d.id).toBeDefined();
        expect(d.name).toBeDefined();
        expect(d.keyWorkflows.length).toBeGreaterThan(0);
        expect(d.topTools.length).toBeGreaterThan(0);
        for (const t of d.topTools) {
          expect(t.officialUrl).toMatch(/^https:\/\//);
          expect(t.name).toBeDefined();
          expect(t.provider).toBeDefined();
        }
      }
    });

    it('7.2 Level 2 Tool Comparison outputs all 10 dimensions for compared tools', () => {
      const comp = ToolComparisonService.compareToolsForRequirement([
        'tool-chatgpt',
        'tool-claude',
      ]);
      expect(comp.tools.length).toBe(2);
      expect(comp.comparisonCriteria.length).toBe(10);

      const criteria = comp.comparisonCriteria.map((c) => c.criterion);
      expect(criteria.some((c) => c.includes('Primary Capability'))).toBe(true);
      expect(criteria.some((c) => c.includes('Model Architecture'))).toBe(true);
      expect(criteria.some((c) => c.includes('Context Window'))).toBe(true);
      expect(criteria.some((c) => c.includes('Code Generation'))).toBe(true);
      expect(criteria.some((c) => c.includes('Web Search'))).toBe(true);
      expect(criteria.some((c) => c.includes('Multimodal'))).toBe(true);
      expect(criteria.some((c) => c.includes('Pricing'))).toBe(true);
      expect(criteria.some((c) => c.includes('Ecosystem'))).toBe(true);
      expect(criteria.some((c) => c.includes('Data Privacy'))).toBe(true);
      expect(criteria.some((c) => c.includes('Learning Scenarios'))).toBe(true);
    });
  });
});
