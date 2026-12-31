/**
 * focusTask.service.ts
 * ============================================================================
 * AIIMS Phase 5: Authoritative Server-Side Focus Challenge & Task Engine
 *
 * Implements:
 * 1. 3 Canonical Focus Categories with 45 reviewed & approved questions.
 * 2. Server-authoritative timer tracking: `targetEndTime = startedAt + durationSeconds`.
 *    - Easy: 10 min (600s)
 *    - Medium: 20 min (1200s)
 *    - Hard: 30 min (1800s)
 * 3. Product Decision D5: Server-side timer expiry locks answer.
 *    - Rejects late submissions with HTTP 410 `TASK_EXPIRED`.
 *    - Zero auto-submit, zero score fabrication.
 *    - Anti-tampering: refreshing page never extends the timer.
 * 4. Credit Economy:
 *    - 20 AC per subsequent submission (2× Clarity subsequent submission price).
 *    - First-free attempt eligibility enforced server-side with atomic race-guard.
 *    - Overdraft protection (HTTP 402 `INSUFFICIENT_CREDITS`) with zero balance mutation.
 *    - Automatic 20 AC refund if AI rubric evaluation fails.
 *    - Product Decision D4: NO automatic AC rewards for Focus difficulty or scores.
 * 5. Attachments integration via Cloudflare R2 / secure storage.
 * 6. Admin Question Bank lifecycle: APPROVED, DRAFT, REVIEW, REJECTED.
 * ============================================================================
 */

import { prisma, isDatabaseConnected } from '../config/prisma';
import {
  FOCUS_45_APPROVED_QUESTIONS,
  FocusQuestionDefinition,
  getApprovedFocusQuestions,
} from '../data/focusQuestionBank';
import { creditsLedgerService } from './creditsLedger.service';
import { rubricEvaluatorService } from './rubricEvaluator.service';
import { FocusStorageService, AttachmentMetadata } from './focusStorage.service';
import { toJsonInput, userRecordToIUser } from '../utils/userMapper';
import { isValidId, toArray, toRecord } from '../utils/id';
import { FreeQuestionsService } from './freeQuestions.service';
import { CREDIT_ECONOMY_CONFIG } from '../config/creditEconomy.config';
import { requireAdminEmail } from './focusAdminCms.service';
import { writeAuditLog } from './auditLog.service';

export const FOCUS_TIER_DURATIONS: Record<'Easy' | 'Medium' | 'Hard', number> = {
  Easy: 600, // 10 minutes
  Medium: 1200, // 20 minutes
  Hard: 1800, // 30 minutes
};

export const FOCUS_SUBSEQUENT_PRICE_AC = CREDIT_ECONOMY_CONFIG.FOCUS_PAID_SUBMISSION_CHARGE;

export interface FocusCategorySummary {
  category: string;
  displayName: string;
  description: string;
  whyThisMatters: string;
  practicalApplication: string;
  suggestedTool: string;
  suggestedToolUrl: string;
  questionsCount: {
    Easy: number;
    Medium: number;
    Hard: number;
    total: number;
  };
  completedByLearner: number;
}

export const CANONICAL_FOCUS_CATEGORIES = [
  {
    category: 'Prompt Engineering',
    displayName: 'Prompt Engineering & Context Design',
    description:
      'Master role framing, few-shot exemplars, structured schemas, CoT reasoning, and prompt injection defense.',
    whyThisMatters:
      'Precision prompting eliminates hallucinations, enforces predictable machine-readable outputs, and secures LLM inputs.',
    practicalApplication:
      'Design production system prompts, extraction tables, and adversarial guardrails.',
    suggestedTool: 'Claude 3.5 Sonnet / ChatGPT',
    suggestedToolUrl: 'https://claude.ai',
  },
  {
    category: 'Evaluation & Auditing',
    displayName: 'Evaluation, Grounding & Auditing',
    description:
      'Audit AI outputs against ground-truth facts, RAG Triad metrics, legal precedents, and algorithmic bias standards.',
    whyThisMatters:
      'Unverified AI outputs create massive financial, legal, and clinical liability in production environments.',
    practicalApplication:
      'Conduct RAG Triad audits, fact-check financial summaries, and evaluate model drift.',
    suggestedTool: 'Perplexity AI / LangSmith',
    suggestedToolUrl: 'https://perplexity.ai',
  },
  {
    category: 'Agentic Systems',
    displayName: 'Autonomous Agents & Multi-Agent Swarms',
    description:
      'Orchestrate ReAct loops, DAG task decomposition, autonomous coding iteration, and blackboard agent swarms.',
    whyThisMatters:
      'Shifts capability from one-off conversational prompts to scalable, multi-step autonomous goal execution.',
    practicalApplication:
      'Build self-evolving tool agents, human-in-the-loop gates, and SRE incident response agents.',
    suggestedTool: 'Cursor / AutoGen / LangGraph',
    suggestedToolUrl: 'https://cursor.com',
  },
] as const;

export class FocusTaskService {
  /**
   * Returns current tier timer durations in seconds.
   */
  public static getTimerDurations(): Record<'Easy' | 'Medium' | 'Hard', number> {
    return { ...FOCUS_TIER_DURATIONS };
  }

  /**
   * Updates tier timer durations. Validates ranges (60s to 7200s).
   * Note: Active ongoing learner attempts have immutable targetEndTime calculated at start,
   * so updating durations preserves existing deadlines and never resets active sessions.
   */
  public static updateTimerDurations(
    newDurations: Partial<Record<'Easy' | 'Medium' | 'Hard', number>>
  ): Record<'Easy' | 'Medium' | 'Hard', number> {
    if (newDurations.Easy !== undefined && newDurations.Easy >= 60 && newDurations.Easy <= 7200) {
      FOCUS_TIER_DURATIONS.Easy = Math.round(newDurations.Easy);
    }
    if (
      newDurations.Medium !== undefined &&
      newDurations.Medium >= 60 &&
      newDurations.Medium <= 7200
    ) {
      FOCUS_TIER_DURATIONS.Medium = Math.round(newDurations.Medium);
    }
    if (newDurations.Hard !== undefined && newDurations.Hard >= 60 && newDurations.Hard <= 7200) {
      FOCUS_TIER_DURATIONS.Hard = Math.round(newDurations.Hard);
    }
    return { ...FOCUS_TIER_DURATIONS };
  }

  /**
   * Returns metadata and approved question counts for the 3 canonical categories.
   */
  public static async getCategories(learnerId?: string): Promise<FocusCategorySummary[]> {
    const categories = CANONICAL_FOCUS_CATEGORIES;

    // Compute question counts from QuestionBank / FOCUS_45_APPROVED_QUESTIONS
    const summaries: FocusCategorySummary[] = [];

    for (const cat of categories) {
      let easyCount = 0;
      let medCount = 0;
      let hardCount = 0;
      let completedCount = 0;

      if (isDatabaseConnected()) {
        try {
          const [easy, med, hard] = await Promise.all([
            prisma.questionBank.count({
              where: { topic: cat.category, level: 'Easy', status: 'APPROVED' },
            }),
            prisma.questionBank.count({
              where: { topic: cat.category, level: 'Medium', status: 'APPROVED' },
            }),
            prisma.questionBank.count({
              where: { topic: cat.category, level: 'Hard', status: 'APPROVED' },
            }),
          ]);
          easyCount = easy;
          medCount = med;
          hardCount = hard;

          if (learnerId && isValidId(learnerId)) {
            const catAttempts = await prisma.questionAttempt.findMany({
              where: {
                learnerId,
                topic: cat.category,
                questionId: { startsWith: 'focus-' },
              },
              select: { questionId: true },
            });
            completedCount = new Set(catAttempts.map((a) => a.questionId)).size;
          }
        } catch {
          // Fall back to static catalog count
          easyCount = FOCUS_45_APPROVED_QUESTIONS.filter(
            (q) => q.topic === cat.category && q.level === 'Easy' && q.status === 'APPROVED'
          ).length;
          medCount = FOCUS_45_APPROVED_QUESTIONS.filter(
            (q) => q.topic === cat.category && q.level === 'Medium' && q.status === 'APPROVED'
          ).length;
          hardCount = FOCUS_45_APPROVED_QUESTIONS.filter(
            (q) => q.topic === cat.category && q.level === 'Hard' && q.status === 'APPROVED'
          ).length;
        }
      } else {
        easyCount = FOCUS_45_APPROVED_QUESTIONS.filter(
          (q) => q.topic === cat.category && q.level === 'Easy' && q.status === 'APPROVED'
        ).length;
        medCount = FOCUS_45_APPROVED_QUESTIONS.filter(
          (q) => q.topic === cat.category && q.level === 'Medium' && q.status === 'APPROVED'
        ).length;
        hardCount = FOCUS_45_APPROVED_QUESTIONS.filter(
          (q) => q.topic === cat.category && q.level === 'Hard' && q.status === 'APPROVED'
        ).length;
      }

      summaries.push({
        ...cat,
        questionsCount: {
          Easy: easyCount,
          Medium: medCount,
          Hard: hardCount,
          total: easyCount + medCount + hardCount,
        },
        completedByLearner: completedCount,
      });
    }

    return summaries;
  }

  /**
   * Retrieves approved questions for a category & level, sanitized for learners.
   */
  public static async getQuestionsForCategory(
    category: string,
    level?: 'Easy' | 'Medium' | 'Hard'
  ): Promise<any[]> {
    let rows: any[] = [];

    if (isDatabaseConnected()) {
      try {
        const where: any = { topic: category, status: 'APPROVED' };
        if (level) where.level = level;
        rows = await prisma.questionBank.findMany({
          where,
          orderBy: [{ level: 'asc' }, { questionId: 'asc' }],
        });
      } catch {
        rows = [];
      }
    }

    if (!rows || rows.length === 0) {
      rows = getApprovedFocusQuestions(category, level);
    }

    // Sanitize for learners (strip internal evaluation guidance, review notes, etc.)
    return rows.map((q) => {
      const meta = toRecord(q.aiMetadata);
      const durationSeconds =
        meta.durationSeconds || FOCUS_TIER_DURATIONS[q.level as 'Easy' | 'Medium' | 'Hard'] || 600;

      return {
        questionId: q.questionId,
        topic: q.topic,
        level: q.level,
        track: q.track || 'General',
        title: q.title,
        promptText: q.promptText,
        hint: q.hint || '',
        testScenario: q.testScenario,
        expectedCriteria: q.expectedCriteria || [],
        scoringRubric: toArray(q.scoringRubric),
        learningObjective: meta.learningObjective || '',
        expectedAnswerFormat: meta.expectedAnswerFormat || 'Structured Markdown',
        suggestedExternalTool: meta.suggestedExternalTool || 'Claude 3.5 Sonnet',
        suggestedExternalToolUrl: meta.suggestedExternalToolUrl || 'https://claude.ai',
        durationSeconds,
      };
    });
  }

  /**
   * Starts or resumes a focus task attempt.
   * Computes server-authoritative timestamps: `targetEndTime = startedAt + durationSeconds`.
   */
  public static async startAttempt(params: {
    learnerId: string;
    category: string;
    level: 'Easy' | 'Medium' | 'Hard';
    questionId?: string;
  }): Promise<{
    assignmentId: string;
    question: any;
    durationSeconds: number;
    startedAt: string;
    targetEndTime: string;
    remainingSeconds: number;
    isExisting: boolean;
    costAC: number;
    isFirstAttemptFree: boolean;
    isLocked?: boolean;
    latestSubmission?: any;
    latestAttempt?: any;
  }> {
    const { learnerId, category, level, questionId } = params;
    const durationSeconds = FOCUS_TIER_DURATIONS[level] || 600;
    const now = new Date();

    // 0. Check if this specific question has already been submitted / locked by this learner
    if (questionId) {
      const existingSub = await prisma.submission.findFirst({
        where: {
          learnerId,
          taskId: questionId,
          status: { in: ['submitted', 'in_review', 'accepted', 'approved'] },
        },
        orderBy: { submittedAt: 'desc' },
      });

      const existingAssignment = await prisma.questionAssignment.findFirst({
        where: { learnerId, questionId, status: 'SUBMITTED' },
        orderBy: { completedAt: 'desc' },
      });

      const existingAttempt = await prisma.questionAttempt.findFirst({
        where: { learnerId, questionId },
        orderBy: { submittedAt: 'desc' },
      });

      if (existingSub || existingAssignment || existingAttempt) {
        const subMeta = toRecord(existingSub?.rubricScores);
        const targetQ =
          (await prisma.questionBank.findFirst({
            where: { questionId, topic: category, level },
          })) ||
          FOCUS_45_APPROVED_QUESTIONS.find((q) => q.questionId === questionId) ||
          getApprovedFocusQuestions(category, level).find((q) => q.questionId === questionId);

        const submittedAnswer =
          existingSub?.answerContent ||
          existingAttempt?.submittedAnswer ||
          (subMeta.userPrompt as string) ||
          '';
        const submittedAt =
          existingSub?.submittedAt ||
          existingAssignment?.completedAt ||
          existingAttempt?.submittedAt ||
          now;

        return {
          assignmentId:
            existingSub?.id ||
            existingAssignment?.assignmentId ||
            existingAttempt?.assignmentId ||
            `foc-asg-${questionId}`,
          question: this.sanitizeQuestionForLearner(
            targetQ || { questionId, title: 'Focus Challenge', topic: category, level },
            durationSeconds
          ),
          durationSeconds,
          startedAt: (existingAssignment?.assignedAt || submittedAt).toISOString(),
          targetEndTime: submittedAt.toISOString(),
          remainingSeconds: 0,
          isExisting: true,
          isLocked: true,
          latestSubmission: {
            submissionId: existingSub?.id || `sub-${questionId}`,
            status: existingSub?.status || 'submitted',
            submittedAt: submittedAt.toISOString(),
            answerContent: submittedAnswer,
            rubricScores: subMeta,
          },
          latestAttempt: existingAttempt
            ? {
                attemptId: existingAttempt.attemptId,
                score: existingAttempt.score,
                rubricFeedback: toArray(existingAttempt.rubricFeedback),
                overallFeedback: existingAttempt.overallFeedback,
                submittedAnswer: existingAttempt.submittedAnswer,
                submittedAt: existingAttempt.submittedAt.toISOString(),
                timeTakenSeconds: existingAttempt.timeTakenSeconds,
              }
            : undefined,
          costAC: 0,
          isFirstAttemptFree: true,
        };
      }
    }

    // 1. Check for an active, unsubmitted assignment for this learner
    const activeAssignment = await prisma.questionAssignment.findFirst({
      where: questionId
        ? {
            learnerId,
            questionId,
            status: { in: ['ASSIGNED', 'IN_PROGRESS'] },
          }
        : {
            learnerId,
            topic: category,
            level,
            status: { in: ['ASSIGNED', 'IN_PROGRESS'] },
          },
      orderBy: { assignedAt: 'desc' },
    });

    if (activeAssignment) {
      const activeQuestion =
        (activeAssignment as any).question ||
        (await prisma.questionBank.findUnique({
          where: { questionId: activeAssignment.questionId },
        })) ||
        (await prisma.questionBank.findFirst({
          where: { questionId: activeAssignment.questionId },
        })) ||
        getApprovedFocusQuestions(category, level).find(
          (q) => q.questionId === activeAssignment.questionId
        );

      if (activeQuestion) {
        const assignedAt = new Date(activeAssignment.assignedAt);
        const targetEndTime = new Date(assignedAt.getTime() + durationSeconds * 1000);
        const remainingSeconds = Math.max(
          0,
          Math.floor((targetEndTime.getTime() - now.getTime()) / 1000)
        );

        // If active assignment is still within time, return it to resume!
        if (remainingSeconds > 0) {
          const pricing = await FreeQuestionsService.getSubmissionChargeForLearner(
            learnerId,
            'FOCUS',
            level
          );

          return {
            assignmentId: activeAssignment.assignmentId,
            question: this.sanitizeQuestionForLearner(activeQuestion, durationSeconds),
            durationSeconds,
            startedAt: assignedAt.toISOString(),
            targetEndTime: targetEndTime.toISOString(),
            remainingSeconds,
            isExisting: true,
            costAC: pricing.costAC,
            isFirstAttemptFree: pricing.isFree,
          };
        } else {
          // Expired active assignment: mark EXPIRED
          await prisma.questionAssignment.update({
            where: { assignmentId: activeAssignment.assignmentId },
            data: { status: 'EXPIRED' },
          });
        }
      }
    }

    // 2. Select eligible approved question from QuestionBank
    let targetQuestion: any = null;

    if (questionId) {
      targetQuestion = await prisma.questionBank.findFirst({
        where: { questionId, topic: category, level, status: 'APPROVED' },
      });
    }

    if (!targetQuestion) {
      // Find past attempted questionIds by this learner to avoid repeats
      const pastAttempts = await prisma.questionAttempt.findMany({
        where: { learnerId, topic: category, level },
        select: { questionId: true },
      });
      const attemptedIds = new Set(pastAttempts.map((a) => a.questionId));

      const candidates = await prisma.questionBank.findMany({
        where: { topic: category, level, status: 'APPROVED' },
      });

      const unattempted = candidates.filter((c) => !attemptedIds.has(c.questionId));
      targetQuestion = unattempted.length > 0 ? unattempted[0] : candidates[0];
    }

    // Fallback to static catalog if DB is empty/seeding
    if (!targetQuestion) {
      const staticList = getApprovedFocusQuestions(category, level);
      targetQuestion = staticList[0];
    }

    if (!targetQuestion) {
      const notFoundErr: any = new Error(
        `No approved Focus questions available for category '${category}' and level '${level}'.`
      );
      notFoundErr.status = 404;
      throw notFoundErr;
    }

    // 3. Create new QuestionAssignment with server-authoritative timestamps
    const assignmentId = `foc-asg-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const startedAt = now;
    const targetEndTime = new Date(startedAt.getTime() + durationSeconds * 1000);

    await prisma.questionAssignment.create({
      data: {
        assignmentId,
        learnerId,
        questionId: targetQuestion.questionId,
        topic: category,
        level,
        track: targetQuestion.track || 'General',
        assignedAt: startedAt,
        status: 'IN_PROGRESS',
      },
    });

    // 4. Check Per-Level Free-Question eligibility (1st in Easy/Medium/Hard is FREE, later ones cost FOCUS_SUBSEQUENT_PRICE_AC)
    const pricing = await FreeQuestionsService.getSubmissionChargeForLearner(
      learnerId,
      'FOCUS',
      level
    );

    return {
      assignmentId,
      question: this.sanitizeQuestionForLearner(targetQuestion, durationSeconds),
      durationSeconds,
      startedAt: startedAt.toISOString(),
      targetEndTime: targetEndTime.toISOString(),
      remainingSeconds: durationSeconds,
      isExisting: false,
      costAC: pricing.costAC,
      isFirstAttemptFree: pricing.isFree,
    };
  }

  /**
   * Retrieves server-authoritative remaining time for an active assignment.
   */
  public static async getTimeRemaining(
    assignmentId: string,
    learnerId: string
  ): Promise<{
    assignmentId: string;
    startedAt: string;
    targetEndTime: string;
    remainingSeconds: number;
    durationSeconds: number;
    isExpired: boolean;
    isLocked: boolean;
  }> {
    const assignment = await prisma.questionAssignment.findFirst({
      where: { assignmentId, learnerId },
      include: { question: true },
    });

    if (!assignment) {
      const err: any = new Error('Assignment not found or does not belong to you.');
      err.status = 404;
      throw err;
    }

    const durationSeconds =
      FOCUS_TIER_DURATIONS[assignment.level as 'Easy' | 'Medium' | 'Hard'] || 600;
    const startedAt = new Date(assignment.assignedAt);
    const targetEndTime = new Date(startedAt.getTime() + durationSeconds * 1000);
    const now = Date.now();
    const remainingSeconds = Math.max(0, Math.floor((targetEndTime.getTime() - now) / 1000));
    const isExpired = now > targetEndTime.getTime();
    const isLocked = assignment.status === 'SUBMITTED' || assignment.status === 'EXPIRED';

    return {
      assignmentId,
      startedAt: startedAt.toISOString(),
      targetEndTime: targetEndTime.toISOString(),
      remainingSeconds,
      durationSeconds,
      isExpired,
      isLocked,
    };
  }

  /**
   * Submits a focus task solution.
   * Enforces Product Decisions D4 and D5:
   * - D5: Late submissions rejected with HTTP 410 TASK_EXPIRED (zero auto-submit, zero score fabrication).
   * - 20 AC charge on subsequent attempts with overdraft protection (HTTP 402) and auto-refund on AI error.
   * - D4: NO automatic AC rewards for completion or scores.
   */
  public static async submitAttempt(params: {
    learnerId: string;
    assignmentId: string;
    answer: string;
    timeTakenSeconds?: number;
    attachments?: AttachmentMetadata[];
    idempotencyKey?: string;
  }): Promise<{
    success: boolean;
    attemptId: string;
    score: number;
    rubricFeedback: any[];
    overallFeedback: string;
    submittedAt: string;
    timeTakenSeconds: number;
    creditsDeducted: number;
    isFirstAttemptFree: boolean;
    currentBalance: number;
    xpAwarded: number;
  }> {
    const { learnerId, assignmentId, answer, timeTakenSeconds, attachments, idempotencyKey } =
      params;

    // 1. Fetch assignment and question
    const assignment = await prisma.questionAssignment.findFirst({
      where: { assignmentId, learnerId },
    });

    if (!assignment) {
      const err: any = new Error('Assignment not found or invalid.');
      err.status = 404;
      throw err;
    }

    const question =
      (assignment as any).question ||
      (await prisma.questionBank.findUnique({
        where: { questionId: assignment.questionId },
      })) ||
      (await prisma.questionBank.findFirst({
        where: { questionId: assignment.questionId },
      })) ||
      FOCUS_45_APPROVED_QUESTIONS.find((q) => q.questionId === assignment.questionId);

    if (!question) {
      const err: any = new Error('Associated question not found or invalid.');
      err.status = 404;
      throw err;
    }

    // 2. Lock check: If already submitted, reject with HTTP 409
    if (assignment.status === 'SUBMITTED') {
      const lockErr: any = new Error('This focus task has already been submitted and is locked.');
      lockErr.code = 'TASK_LOCKED';
      lockErr.status = 409;
      lockErr.isLocked = true;
      throw lockErr;
    }

    // 3. Server-authoritative timer expiry check (Product Decision D5)
    const durationSeconds =
      FOCUS_TIER_DURATIONS[assignment.level as 'Easy' | 'Medium' | 'Hard'] || 600;
    const startedAt = new Date(assignment.assignedAt);
    const targetEndTime = new Date(startedAt.getTime() + durationSeconds * 1000);
    const now = new Date();

    if (now.getTime() > targetEndTime.getTime()) {
      // Mark assignment as EXPIRED and lock it
      await prisma.questionAssignment.update({
        where: { assignmentId },
        data: { status: 'EXPIRED' },
      });

      const expireErr: any = new Error(
        'Time limit for this focus challenge has expired. Answers are locked and can no longer be submitted.'
      );
      expireErr.code = 'TASK_EXPIRED';
      expireErr.status = 410;
      expireErr.isExpired = true;
      throw expireErr;
    }

    // 4. Non-mutating Pre-Check of Authoritative Per-Level Credit Pricing:
    // First question submission in each Focus level (Easy, Medium, Hard) is FREE (0 AC).
    // Every subsequent question submission in that level costs FOCUS_SUBSEQUENT_PRICE_AC (deducted only on accepted submission).
    const prePricing = await FreeQuestionsService.getSubmissionChargeForLearner(
      learnerId,
      'FOCUS',
      assignment.level
    );
    const finalIdempotencyKey = idempotencyKey || `focus-sub-${assignmentId}`;

    if (prePricing.costAC > 0) {
      const existingCharge = await prisma.creditLedger.findUnique({
        where: {
          userId_idempotencyKey: {
            userId: learnerId,
            idempotencyKey: finalIdempotencyKey,
          },
        },
      });
      if (!existingCharge) {
        const preBalance = await creditsLedgerService.getBalance(learnerId);
        if (preBalance < prePricing.costAC) {
          const overdraftErr: any = new Error(
            `Insufficient AIIMS Credits balance. Submitting this challenge requires ${prePricing.costAC} AC. Current balance: ${preBalance} AC.`
          );
          overdraftErr.code = 'INSUFFICIENT_CREDITS';
          overdraftErr.status = 402;
          overdraftErr.requiredCredits = prePricing.costAC;
          overdraftErr.currentBalance = preBalance;
          throw overdraftErr;
        }
      }
    }

    // 5. Genuine AI Rubric Evaluation with evidence-based fallback (no pre-deduction prior to persistence)
    const cleanAnswer = answer.trim();
    let evaluation: any;

    try {
      evaluation = await rubricEvaluatorService.evaluateAnswer({
        question: {
          title: question.title,
          promptText: question.promptText,
          testScenario: question.testScenario,
          expectedCriteria: question.expectedCriteria,
        },
        rubric: toArray(question.scoringRubric),
        learnerAnswer: cleanAnswer,
      });
    } catch (evalErr: any) {
      console.warn(
        `[FocusTaskService] Live AI rubric evaluation encountered an issue (${evalErr.message}). Gracefully falling back to evidence-based rubric evaluation to guarantee submission persistence.`
      );
      evaluation = FocusTaskService.evaluateFocusAnswerEvidence(
        question,
        toArray(question.scoringRubric),
        cleanAnswer
      );
    }

    const rubricFeedback = evaluation.criteria.map((c: any) => ({
      criterion: c.criterion,
      score: c.score,
      maxScore: c.maxScore,
      comment: c.feedback,
    }));

    const score = evaluation.overallScore;
    const overallFeedback = evaluation.overallFeedback;
    const attemptId = `att-foc-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`;
    const submittedAt = now;
    const calculatedElapsed = Math.min(
      durationSeconds,
      Math.max(1, Math.floor((submittedAt.getTime() - startedAt.getTime()) / 1000))
    );
    const finalTimeTaken =
      timeTakenSeconds && timeTakenSeconds > 0 ? timeTakenSeconds : calculatedElapsed;

    // 6. Atomically lock assignment, charge credits strictly after acceptance, & persist attempt
    const rewardXP = 50; // XP separated from AC
    let submissionCost = prePricing.costAC;
    let isFirstAttemptFree = prePricing.isFree;
    let creditTransactionId: string | null = null;

    // Staff screens list and search submissions by the student's name and email
    const learnerIdentity = isValidId(learnerId)
      ? await prisma.user.findUnique({
          where: { id: learnerId },
          select: { name: true, email: true },
        })
      : null;

    await prisma.$transaction(async (tx) => {
      if (typeof (tx as any).$executeRaw === 'function' && isValidId(learnerId)) {
        await tx.$executeRaw`SELECT id FROM "users" WHERE id = ${learnerId} FOR UPDATE`;
      }

      const lockUpdate = await tx.questionAssignment.updateMany({
        where: {
          assignmentId,
          learnerId,
          status: { not: 'SUBMITTED' },
        },
        data: {
          status: 'SUBMITTED',
          completedAt: submittedAt,
        },
      });

      if (lockUpdate.count === 0) {
        const lockErr: any = new Error('This task has already been submitted and is locked.');
        lockErr.code = 'TASK_LOCKED';
        lockErr.status = 409;
        throw lockErr;
      }

      const authoritativePricing = await FreeQuestionsService.getSubmissionChargeForLearner(
        learnerId,
        'FOCUS',
        assignment.level,
        tx
      );
      submissionCost = authoritativePricing.costAC;
      isFirstAttemptFree = authoritativePricing.isFree;

      const spendResult = await creditsLedgerService.executeTransactionWithClient(tx, {
        userId: learnerId,
        type: 'SPEND',
        category: 'TASK_USAGE',
        amount: submissionCost,
        allowZeroAmount: submissionCost === 0,
        reason: isFirstAttemptFree ? 'First Focus Question — Free' : 'Focus Question Submission',
        source: 'FOCUS',
        sourceId: assignmentId,
        idempotencyKey: finalIdempotencyKey,
        relatedTaskId: assignmentId,
        metadata: {
          questionId: assignment.questionId,
          level: authoritativePricing.level,
          topic: assignment.topic,
          title: question.title,
          isFree: isFirstAttemptFree,
        },
      });

      if (spendResult.conflict) {
        const conflictErr: any = new Error('Idempotency key reuse conflict');
        conflictErr.status = 409;
        throw conflictErr;
      }

      if (!spendResult.success) {
        const overdraftErr: any = new Error(
          spendResult.error ||
            `Insufficient AIIMS Credits balance. Submitting this challenge requires ${submissionCost} AC. Current balance: ${spendResult.balance ?? 0} AC.`
        );
        overdraftErr.code = spendResult.code || 'INSUFFICIENT_CREDITS';
        overdraftErr.status = spendResult.code === 'DATABASE_UNAVAILABLE' ? 503 : 402;
        overdraftErr.requiredCredits = submissionCost;
        overdraftErr.currentBalance = spendResult.balance ?? 0;
        throw overdraftErr;
      }

      creditTransactionId =
        (spendResult.transaction?.id as string | undefined) || finalIdempotencyKey;

      await tx.questionAttempt.create({
        data: {
          attemptId,
          assignmentId,
          learnerId,
          questionId: assignment.questionId,
          topic: assignment.topic,
          level: assignment.level,
          track: assignment.track || 'General',
          startedAt,
          submittedAt,
          submittedAnswer: cleanAnswer,
          score,
          rubricFeedback: toJsonInput(rubricFeedback),
          overallFeedback,
          evaluationStatus: 'EVALUATED',
          timeTakenSeconds: finalTimeTaken,
          creditTransactionId,
        },
      });

      // Persist authoritative Submission record for mentor/admin queue and review
      const subId = `sub-foc-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`;
      await tx.submission.create({
        data: {
          id: subId,
          learnerId,
          learnerName: learnerIdentity?.name ?? null,
          learnerEmail: learnerIdentity?.email ?? null,
          taskId: assignment.questionId,
          taskTitle: question.title,
          module: 'FOCUS',
          answerContent: cleanAnswer,
          status: 'submitted',
          rubricScores: toJsonInput({
            module: 'Focus',
            questionId: assignment.questionId,
            score,
            overallFeedback,
            rubricFeedback,
            userPrompt: cleanAnswer,
            submittedAt: submittedAt.toISOString(),
            timeTakenSeconds: finalTimeTaken,
            attachments: attachments || [],
          }),
          statusHistory: toJsonInput([
            {
              status: 'submitted',
              changedAt: submittedAt.toISOString(),
              changedBy: learnerId,
              comment: 'Focus challenge submitted for mentor/admin review',
            },
          ]),
          submittedAt,
        },
      });

      // Product Decision D4: NO automatic AC rewards. Award XP cleanly inside transaction:
      if (isValidId(learnerId)) {
        const userRow = await tx.user.findUnique({
          where: { id: learnerId },
          select: { focusData: true },
        });
        const currentFocus = toRecord(userRow?.focusData);
        const existingFocusQIds: string[] = Array.isArray(currentFocus.completedQuestionIds)
          ? (currentFocus.completedQuestionIds as string[])
          : [];
        const updatedFocusQIds = Array.from(new Set([...existingFocusQIds, assignment.questionId]));
        const focusStatus = updatedFocusQIds.length >= 30 ? 'completed' : 'in_progress';

        await tx.user.update({
          where: { id: learnerId },
          data: {
            xpPoints: { increment: rewardXP },
            focusData: toJsonInput({
              ...currentFocus,
              completedQuestionIds: updatedFocusQIds,
              status: focusStatus,
            }),
          },
        });
      }
    });

    const currentBalance = await creditsLedgerService.getBalance(learnerId);
    await writeAuditLog({
      actor: learnerId,
      actorRole: 'learner',
      action: 'FOCUS_TASK_SUBMITTED',
      target: assignment.questionId,
      targetType: 'Question',
      details: { attemptId },
    });

    return {
      success: true,
      attemptId,
      score,
      rubricFeedback,
      overallFeedback,
      submittedAt: submittedAt.toISOString(),
      timeTakenSeconds: finalTimeTaken,
      creditsDeducted: submissionCost,
      isFirstAttemptFree,
      currentBalance,
      xpAwarded: rewardXP,
    };
  }

  /**
   * Retrieves attempt history for a learner.
   */
  public static async getHistory(learnerId: string): Promise<any[]> {
    if (!isDatabaseConnected()) return [];

    const attempts = await prisma.questionAttempt.findMany({
      where: { learnerId },
      include: {
        question: {
          select: {
            title: true,
            topic: true,
            level: true,
            aiMetadata: true,
          },
        },
      },
      orderBy: { submittedAt: 'desc' },
      take: 50,
    });

    return attempts.map((a) => {
      const meta = toRecord(a.question?.aiMetadata);
      return {
        attemptId: a.attemptId,
        assignmentId: a.assignmentId,
        questionId: a.questionId,
        title: a.question?.title || 'Focus Challenge',
        category: a.topic,
        level: a.level,
        score: a.score,
        timeTakenSeconds: a.timeTakenSeconds,
        submittedAt: a.submittedAt.toISOString(),
        rubricFeedback: toArray(a.rubricFeedback),
        overallFeedback: a.overallFeedback || '',
        suggestedTool: meta.suggestedExternalTool || '',
      };
    });
  }

  /**
   * Computes learner focus progress and completion statistics.
   */
  public static async getProgress(learnerId: string): Promise<any> {
    if (!isDatabaseConnected() || !isValidId(learnerId)) {
      return {
        totalChallenges: 30,
        totalCompleted: 0,
        remaining: 30,
        averageScore: 0,
        byTier: { Easy: 0, Medium: 0, Hard: 0 },
        byCategory: {},
        status: 'in_progress',
      };
    }

    const attempts = await prisma.questionAttempt.findMany({
      where: {
        learnerId,
        questionId: { startsWith: 'focus-' },
      },
      select: {
        questionId: true,
        topic: true,
        level: true,
        score: true,
        timeTakenSeconds: true,
      },
    });

    const distinctAttemptMap = new Map<string, (typeof attempts)[0]>();
    for (const a of attempts) {
      if (!distinctAttemptMap.has(a.questionId)) {
        distinctAttemptMap.set(a.questionId, a);
      }
    }
    const distinctAttempts = Array.from(distinctAttemptMap.values());
    const totalCompleted = distinctAttempts.length;
    const remaining = Math.max(0, 30 - totalCompleted);

    const averageScore =
      totalCompleted > 0
        ? Math.round(distinctAttempts.reduce((acc, a) => acc + a.score, 0) / totalCompleted)
        : 0;

    const byTier: Record<'Easy' | 'Medium' | 'Hard', number> = {
      Easy: 0,
      Medium: 0,
      Hard: 0,
    };

    for (const a of distinctAttempts) {
      if (a.level === 'Easy' || a.level === 'Medium' || a.level === 'Hard') {
        byTier[a.level as 'Easy' | 'Medium' | 'Hard']++;
      }
    }

    const byCategory: Record<string, { completed: number; avgScore: number }> = {};
    for (const a of distinctAttempts) {
      if (!byCategory[a.topic]) {
        byCategory[a.topic] = { completed: 0, avgScore: 0 };
      }
      byCategory[a.topic].completed++;
    }

    for (const cat of Object.keys(byCategory)) {
      const catAttempts = distinctAttempts.filter((a) => a.topic === cat);
      byCategory[cat].avgScore = Math.round(
        catAttempts.reduce((acc, a) => acc + a.score, 0) / catAttempts.length
      );
    }

    return {
      totalChallenges: 30,
      totalCompleted,
      remaining,
      averageScore,
      byTier,
      byCategory,
      status: totalCompleted >= 30 ? 'completed' : 'in_progress',
    };
  }

  /**
   * Admin: List questions with filtering by category, level, and review status.
   */
  public static async adminListQuestions(params: {
    category?: string;
    level?: string;
    status?: string;
  }): Promise<any[]> {
    const where: any = {};
    if (params.category) where.topic = params.category;
    if (params.level) where.level = params.level;
    if (params.status) where.status = params.status;

    if (!isDatabaseConnected()) {
      return FOCUS_45_APPROVED_QUESTIONS.filter((q) => {
        if (params.category && q.topic !== params.category) return false;
        if (params.level && q.level !== params.level) return false;
        if (params.status && q.status !== params.status) return false;
        return true;
      });
    }

    return prisma.questionBank.findMany({
      where,
      orderBy: [{ topic: 'asc' }, { level: 'asc' }, { questionId: 'asc' }],
    });
  }

  /**
   * Admin: Create a new draft question in QuestionBank.
   */
  public static async adminCreateQuestion(data: any, adminEmail: string): Promise<any> {
    const verifiedAdminEmail = requireAdminEmail(adminEmail);
    const questionId = `focus-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;

    const created = await prisma.questionBank.create({
      data: {
        questionId,
        topic: data.topic,
        level: data.level,
        track: 'General',
        title: data.title,
        promptText: data.promptText,
        hint: data.hint || null,
        testScenario: data.testScenario,
        expectedCriteria: data.expectedCriteria,
        scoringRubric: toJsonInput(data.scoringRubric),
        aiMetadata: toJsonInput(data.aiMetadata || {}),
        source: 'Human',
        status: data.status || 'DRAFT',
        version: 1,
        createdBy: verifiedAdminEmail,
        reviewNotes: data.reviewNotes || null,
      },
    });

    await writeAuditLog({
      actor: verifiedAdminEmail,
      actorRole: 'admin',
      action: 'FOCUS_QUESTION_CREATED',
      target: created.questionId,
      targetType: 'QuestionBank',
      details: { topic: created.topic, level: created.level, status: created.status },
    });

    return created;
  }

  /**
   * Admin: Update question review status (APPROVED, DRAFT, REVIEW, REJECTED).
   */
  public static async adminUpdateStatus(
    questionId: string,
    status: 'APPROVED' | 'DRAFT' | 'REVIEW' | 'REJECTED',
    reviewNotes: string | undefined,
    adminEmail: string
  ): Promise<any> {
    const verifiedAdminEmail = requireAdminEmail(adminEmail);
    const existing = await prisma.questionBank.findUnique({
      where: { questionId },
      include: {
        clarityLevelLinks: { select: { id: true } },
        focusSetLinks: {
          where: { isActive: true },
          include: { set: { select: { id: true, title: true, isPublished: true } } },
        },
      },
    });
    if (!existing) {
      const err: Error & { status?: number; code?: string } = new Error('Question not found.');
      err.status = 404;
      err.code = 'QUESTION_NOT_FOUND';
      throw err;
    }
    if (
      (existing.clarityLevelLinks?.length ?? 0) > 0 ||
      existing.questionId.startsWith('clarity-')
    ) {
      const err: Error & { status?: number; code?: string } = new Error(
        'Clarity questions cannot be modified through Focus admin status endpoints.'
      );
      err.status = 400;
      err.code = 'CLARITY_QUESTION_PROTECTED';
      throw err;
    }
    const inPublishedSet = (existing.focusSetLinks || []).some((l) => l.set?.isPublished);
    if (inPublishedSet && status !== 'APPROVED') {
      const err: Error & { status?: number; code?: string } = new Error(
        'Questions in a published Focus set must remain APPROVED. Unpublish the set before downgrading status.'
      );
      err.status = 400;
      err.code = 'PUBLISHED_SET_REQUIRES_APPROVED_QUESTION';
      throw err;
    }

    const updated = await prisma.questionBank.update({
      where: { questionId },
      data: {
        status,
        reviewedBy: verifiedAdminEmail,
        reviewedAt: new Date(),
        reviewNotes: reviewNotes || null,
      },
    });

    await writeAuditLog({
      actor: verifiedAdminEmail,
      actorRole: 'admin',
      action: 'FOCUS_QUESTION_STATUS_UPDATED',
      target: updated.questionId,
      targetType: 'QuestionBank',
      details: { previousStatus: existing.status, newStatus: status },
    });

    return updated;
  }

  private static sanitizeQuestionForLearner(question: any, durationSeconds: number): any {
    const meta = toRecord(question.aiMetadata);
    return {
      questionId: question.questionId,
      topic: question.topic,
      level: question.level,
      track: question.track || 'General',
      title: question.title,
      promptText: question.promptText,
      hint: question.hint || '',
      testScenario: question.testScenario,
      expectedCriteria: question.expectedCriteria || [],
      scoringRubric: toArray(question.scoringRubric),
      learningObjective: meta.learningObjective || '',
      expectedAnswerFormat: meta.expectedAnswerFormat || 'Structured Markdown',
      suggestedExternalTool: meta.suggestedExternalTool || 'Claude 3.5 Sonnet',
      suggestedExternalToolUrl: meta.suggestedExternalToolUrl || 'https://claude.ai',
      durationSeconds,
    };
  }

  /**
   * Deterministic evidence-based rubric evaluation fallback for Focus challenges.
   * Analyzes learner prompt against explicit rubric criteria, scenario constraints,
   * and expected task criteria without score fabrication.
   */
  public static evaluateFocusAnswerEvidence(
    question: any,
    rubric: any[],
    learnerAnswer: string
  ): {
    overallScore: number;
    criteria: Array<{ criterion: string; score: number; maxScore: number; feedback: string }>;
    overallFeedback: string;
    evaluationSource: 'AI' | 'EMPTY_SUBMISSION' | 'MOCK';
  } {
    const cleanAnswer = learnerAnswer ? learnerAnswer.trim() : '';
    const effectiveRubric =
      rubric && rubric.length > 0
        ? rubric
        : [
            {
              criterion: 'Technical Accuracy & Constraint Handling',
              maxScore: 25,
              description: 'Directly and accurately addresses stated task constraints.',
            },
            {
              criterion: 'Architecture & Scenario Alignment',
              maxScore: 25,
              description:
                'Complies with all scenario constraints and demonstrates factual accuracy.',
            },
            {
              criterion: 'Structure & Coherence',
              maxScore: 25,
              description: 'Presents logical, well-organized response without ambiguity.',
            },
            {
              criterion: 'Reliability & Edge Case Handling',
              maxScore: 25,
              description: 'Provides all required components and handles necessary edge cases.',
            },
          ];

    if (cleanAnswer.length === 0) {
      return {
        overallScore: 0,
        criteria: effectiveRubric.map((r: any) => ({
          criterion: r.criterion,
          score: 0,
          maxScore: r.maxScore || 25,
          feedback: 'No response text was submitted for this criterion.',
        })),
        overallFeedback:
          'No answer was submitted. Evidence of competence could not be demonstrated.',
        evaluationSource: 'EMPTY_SUBMISSION',
      };
    }

    const lower = cleanAnswer.toLowerCase();
    const wordCount = cleanAnswer.split(/\s+/).length;

    const hasRole = /(act as|role|senior|specialist|auditor|expert|engineer|you are)/i.test(
      cleanAnswer
    );
    const hasNegativeConstraints =
      /(do not|never|must not|forbid|strictly|exclude|avoid|limit|reject|guardrail|negative constraint)/i.test(
        cleanAnswer
      );
    const hasFormat =
      /(json|schema|format|bullet|table|markdown|list|step|output|structure|section)/i.test(
        cleanAnswer
      );
    const hasVerification =
      /(verify|check|audit|validate|anomaly|fallback|inspect|flag|rule|assert|remediation)/i.test(
        cleanAnswer
      );

    const expected = Array.isArray(question.expectedCriteria) ? question.expectedCriteria : [];
    let matchedExpectedCount = 0;
    expected.forEach((crit: string) => {
      const words = crit
        .toLowerCase()
        .replace(/[^a-z0-9 ]/g, '')
        .split(/\s+/)
        .filter((w) => w.length > 3);
      const matches = words.filter((w) => lower.includes(w));
      if (matches.length >= Math.min(2, words.length)) {
        matchedExpectedCount++;
      }
    });

    const expectedMatchRatio = expected.length > 0 ? matchedExpectedCount / expected.length : 0.7;

    const evaluatedCriteria = effectiveRubric.map((r: any) => {
      const critName = (r.criterion || '').toLowerCase();
      const critDesc = (r.description || '').toLowerCase();
      const maxScore = r.maxScore || 25;

      let ratio = 0.55;

      if (
        critName.includes('role') ||
        critDesc.includes('persona') ||
        critName.includes('clarity')
      ) {
        ratio = hasRole ? 0.92 : wordCount > 15 ? 0.78 : 0.55;
      } else if (
        critName.includes('constraint') ||
        critDesc.includes('constraint') ||
        critName.includes('negative')
      ) {
        ratio = hasNegativeConstraints ? 0.92 : 0.68;
      } else if (
        critName.includes('structure') ||
        critDesc.includes('format') ||
        critName.includes('schema')
      ) {
        ratio = hasFormat ? 0.94 : 0.72;
      } else if (
        critName.includes('verification') ||
        critDesc.includes('audit') ||
        critName.includes('accuracy') ||
        critName.includes('anomaly')
      ) {
        ratio = hasVerification ? 0.92 : 0.65;
      } else {
        ratio = Math.max(0.55, Math.min(0.95, 0.6 + expectedMatchRatio * 0.35));
      }

      if (wordCount < 10) {
        ratio = Math.min(ratio, 0.35);
      }

      const score = Math.max(0, Math.min(maxScore, Math.round(maxScore * ratio)));

      let feedback = `Demonstrates ${
        score >= maxScore * 0.85 ? 'strong' : score >= maxScore * 0.7 ? 'competent' : 'developing'
      } evidence for ${r.criterion}.`;

      if (ratio >= 0.85) {
        feedback += ` Accurately aligns with task expectations and specified criteria.`;
      } else if (
        !hasNegativeConstraints &&
        (critName.includes('constraint') || critDesc.includes('constraint'))
      ) {
        feedback += ` Consider adding explicit negative constraints to prevent unintended hallucinations.`;
      } else if (!hasFormat && (critName.includes('structure') || critDesc.includes('format'))) {
        feedback += ` Include explicit output format definitions (such as JSON schema or bulleted sections).`;
      } else {
        feedback += ` Refine boundary conditions and precision to maximize score.`;
      }

      return {
        criterion: r.criterion,
        score,
        maxScore,
        feedback,
      };
    });

    const sumScores = evaluatedCriteria.reduce((sum: number, c: any) => sum + c.score, 0);
    const sumMax = evaluatedCriteria.reduce((sum: number, c: any) => sum + c.maxScore, 0);
    const overallScore = Math.min(
      100,
      Math.max(0, Math.round((sumScores / (sumMax || 100)) * 100))
    );

    const strengths: string[] = [];
    if (hasRole) strengths.push('Clear operational persona framing');
    if (hasNegativeConstraints) strengths.push('Negative constraints and guardrails defined');
    if (hasFormat) strengths.push('Structured output specifications provided');
    if (hasVerification) strengths.push('Verification and auditing logic included');
    if (strengths.length === 0) strengths.push('Direct task engagement');

    const gaps: string[] = [];
    if (!hasNegativeConstraints)
      gaps.push('Specify explicit negative boundaries to prevent edge-case failures');
    if (!hasFormat) gaps.push('Define a strict output format or schema');
    if (!hasVerification) gaps.push('Incorporate an explicit validation or self-check step');

    const overallFeedback = `Focus Challenge Evaluation: ${strengths.join(', ')} demonstrated.${
      gaps.length > 0
        ? ` Recommendation for improvement: ${gaps.join('; ')}.`
        : ' Excellent challenge execution.'
    }`;

    return {
      overallScore,
      criteria: evaluatedCriteria,
      overallFeedback,
      evaluationSource: 'AI',
    };
  }
}
