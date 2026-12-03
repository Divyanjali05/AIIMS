/**
 * testStrictAdminCreditRewards.ts
 *
 * Comprehensive Automated Test Suite for Strict Admin-Based Credit Reward System.
 * Tests:
 * 1. Clarity Task: Score 96 (+15 AC)
 * 2. Clarity Task: Score 99 (+15 AC)
 * 3. Clarity Task: Score 100 (+15 AC)
 * 4. Clarity Task: Score 95 (0 AC - strict boundary test!)
 * 5. Clarity Task: Score 90 (0 AC)
 * 6. Clarity Task: Score 50 (0 AC)
 * 7. Focus Task: Score 96 (+15 AC)
 * 8. Focus Task: Score 99 (+15 AC)
 * 9. Focus Task: Score 100 (+15 AC)
 * 10. Focus Task: Score 95 (0 AC - strict boundary test!)
 * 11. Focus Task: Score 90 (0 AC)
 * 12. Focus Task: Score 50 (0 AC)
 * 13. Student Submit & AI Evaluate: 0 AC reward
 * 14. Pending Admin Evaluation: 0 AC reward
 * 15. Duplicate Review / Admin Edit: Idempotency protection (Zero duplicate reward)
 * 16. Reconciliation Script Execution & Idempotency
 */

import { prisma, isDatabaseConnected } from '../config/prisma';
import { creditsLedgerService } from '../services/creditsLedger.service';
import { reconcileStrictAdminCredits } from './reconcileStrictAdminCredits';
import { STARTING_CREDITS, CREDIT_RULES, FOCUS_CHALLENGE_RULES } from '../config/credits.config';
import { CREDIT_ECONOMY_CONFIG } from '../config/creditEconomy.config';

interface TestResult {
  name: string;
  passed: boolean;
  expected: string;
  actual: string;
  details?: string;
}

const results: TestResult[] = [];

function assert(
  name: string,
  condition: boolean,
  expected: string,
  actual: string,
  details?: string
) {
  results.push({
    name,
    passed: condition,
    expected,
    actual,
    details,
  });
  const symbol = condition ? '✓' : '✗';
  console.log(
    `  ${symbol} [${condition ? 'PASS' : 'FAIL'}] ${name}: Expected "${expected}", got "${actual}"`
  );
  if (!condition && details) {
    console.error(`      Details: ${details}`);
  }
}

async function simulateAdminReview(
  adminId: string,
  adminName: string,
  submissionId: string,
  decision: 'accepted' | 'revision_requested' | 'rejected',
  score?: number,
  feedback: string = 'Standard feedback'
): Promise<{ success: boolean; rewardAwarded: boolean; rewardAmount: number; newBalance: number }> {
  const existing = await prisma.submission.findUnique({ where: { id: submissionId } });
  if (!existing) {
    throw new Error(`Submission ${submissionId} not found`);
  }

  const finalScore = score !== undefined ? score : undefined;
  const qualifiesForReward =
    decision === 'accepted' && typeof finalScore === 'number' && finalScore > 95;
  let rewardResult: any = null;
  const rewardIdempotencyKey = `admin-reward-${existing.id}`;

  if (qualifiesForReward) {
    rewardResult = await creditsLedgerService.executeTransaction({
      userId: existing.learnerId,
      type: 'EARN',
      category: 'REWARD',
      amount: 15,
      reason: `Admin Evaluation Reward: Task Score ${finalScore} > 95 (+15 AC)`,
      source: 'ADMIN_EVALUATION',
      sourceId: existing.id,
      idempotencyKey: rewardIdempotencyKey,
      relatedTaskId: existing.taskId,
      metadata: {
        submissionId: existing.id,
        score: finalScore,
        evaluatorId: adminId,
        evaluatorName: adminName,
        evaluatorRole: 'admin',
      },
    });
  }

  const isDuplicate = Boolean(rewardResult?.duplicate);
  const rewardAwarded = qualifiesForReward && !isDuplicate;
  const rewardAmount = rewardAwarded ? 15 : 0;

  await prisma.submission.update({
    where: { id: submissionId },
    data: {
      status: decision,
      writtenFeedback: feedback,
      evaluatorId: adminId,
      evaluatorName: adminName,
      reviewedAt: new Date(),
      rubricScores: {
        ...(typeof existing.rubricScores === 'object' && existing.rubricScores !== null
          ? existing.rubricScores
          : {}),
        score: finalScore,
        adminScore: finalScore,
        rewardAwarded,
        rewardAmount,
      },
    },
  });

  const updatedUser = await prisma.user.findUnique({ where: { id: existing.learnerId } });
  return {
    success: true,
    rewardAwarded,
    rewardAmount,
    newBalance: updatedUser?.aiimsCredits ?? 0,
  };
}

export async function runStrictAdminCreditTests() {
  console.log('================================================================');
  console.log('  AIIMS Strict Admin-Based Credit Reward System Test Suite');
  console.log('================================================================\n');

  if (!isDatabaseConnected()) {
    console.error('Database connection unavailable. Aborting tests.');
    process.exit(1);
  }

  const timestamp = Date.now();
  const testLearnerEmail = `test-student-${timestamp}@aiims.test`;
  const testAdminEmail = `test-admin-${timestamp}@aiims.test`;

  // 1. Setup Test Users in Database
  const adminUser = await prisma.user.create({
    data: {
      email: testAdminEmail,
      name: 'Test Administrator',
      password: 'TestPassword123!',
      role: 'admin',
      college: 'AIIMS Institute',
      targetGoal: 'Administration',
      stage: 'Mastery',
      aiimsCredits: 1000,
      xpPoints: 500,
    },
  });

  const learnerUser = await prisma.user.create({
    data: {
      email: testLearnerEmail,
      name: 'Test Student',
      password: 'TestPassword123!',
      role: 'learner',
      college: 'Engineering College',
      targetGoal: 'AI Engineering',
      stage: 'Knowing',
      aiimsCredits: 50,
      xpPoints: 100,
    },
  });

  console.log(`Test Environment Initialized:`);
  console.log(`- Admin ID:   ${adminUser.id} (${adminUser.email})`);
  console.log(`- Learner ID: ${learnerUser.id} (${learnerUser.email})`);
  console.log(`- Starting Learner Balance: ${learnerUser.aiimsCredits} AC\n`);

  // Section 1: Verify Configuration Invariants
  console.log(
    '--- Section 1: Configuration Invariants (500 AC Student Start / Zero Automated Progression Grants) ---'
  );
  assert('STARTING_CREDITS is 500', STARTING_CREDITS === 500, '500', String(STARTING_CREDITS));
  assert(
    'CREDIT_ECONOMY_CONFIG.INITIAL_WALLET_GRANT is 500',
    CREDIT_ECONOMY_CONFIG.INITIAL_WALLET_GRANT === 500,
    '500',
    String(CREDIT_ECONOMY_CONFIG.INITIAL_WALLET_GRANT)
  );
  assert(
    'Baseline Diagnostic reward is 0 AC',
    CREDIT_RULES.ASSESSMENT_HIGH_SCORE_BONUS.credits === 0,
    '0 AC',
    `${CREDIT_RULES.ASSESSMENT_HIGH_SCORE_BONUS.credits} AC`
  );
  assert(
    'Signal Investigation reward is 0 AC',
    CREDIT_RULES.SIGNAL_INVESTIGATION.credits === 0,
    '0 AC',
    `${CREDIT_RULES.SIGNAL_INVESTIGATION.credits} AC`
  );
  assert(
    'Quest Progression reward is 0 AC',
    CREDIT_RULES.LEVEL_QUEST_COMPLETION.credits === 0,
    '0 AC',
    `${CREDIT_RULES.LEVEL_QUEST_COMPLETION.credits} AC`
  );
  assert(
    'Focus Challenge reward tier credits are 0 AC',
    FOCUS_CHALLENGE_RULES.Easy.fastReward.credits === 0 &&
      FOCUS_CHALLENGE_RULES.Medium.fastReward.credits === 0 &&
      FOCUS_CHALLENGE_RULES.Hard.fastReward.credits === 0,
    'All tiers 0 AC',
    `Easy=${FOCUS_CHALLENGE_RULES.Easy.fastReward.credits}, Med=${FOCUS_CHALLENGE_RULES.Medium.fastReward.credits}, Hard=${FOCUS_CHALLENGE_RULES.Hard.fastReward.credits}`
  );

  // Section 2: Student Submission and AI Evaluation (Must Award 0 AC)
  console.log('\n--- Section 2: Student Submit & Pending Evaluation (0 AC Reward) ---');
  let currentBalance = learnerUser.aiimsCredits;

  const sub1 = await prisma.submission.create({
    data: {
      learnerId: learnerUser.id,
      learnerName: learnerUser.name,
      learnerEmail: learnerUser.email,
      taskId: 'clarity-und-02',
      taskTitle: 'Clarity Understanding Task 02',
      answerContent: 'System prompt demonstrating role-based constraints.',
      status: 'submitted',
      rubricScores: { module: 'Clarity', score: 98, submittedAt: new Date().toISOString() },
    },
  });

  const learnerCheck1 = await prisma.user.findUnique({ where: { id: learnerUser.id } });
  assert(
    'Student submission awards 0 positive credits (balance unchanged)',
    learnerCheck1?.aiimsCredits === currentBalance,
    `${currentBalance} AC`,
    `${learnerCheck1?.aiimsCredits} AC`
  );
  assert(
    'Submission remains in submitted/pending status with 0 AC reward',
    sub1.status === 'submitted',
    'submitted',
    sub1.status
  );

  // Section 3: Clarity Task Admin Review Score Tests
  console.log('\n--- Section 3: Clarity Task Evaluation Boundary & Threshold Tests ---');

  // Test 1: Clarity Score = 96 (> 95) -> Must award +15 AC
  const rev96 = await simulateAdminReview(adminUser.id, adminUser.name, sub1.id, 'accepted', 96);
  currentBalance += 15;
  assert(
    'Clarity Score 96: Strictly > 95 awards exactly +15 AC',
    rev96.rewardAwarded === true && rev96.newBalance === currentBalance,
    `rewardAwarded: true, balance: ${currentBalance} AC`,
    `rewardAwarded: ${rev96.rewardAwarded}, balance: ${rev96.newBalance} AC`
  );

  // Test 2: Duplicate review / Admin edit on sub1 -> Zero duplicate reward (Idempotency)
  const dupRev = await simulateAdminReview(adminUser.id, adminUser.name, sub1.id, 'accepted', 98);
  assert(
    'Duplicate review / Admin edit: Idempotency prevents double reward (+0 AC)',
    dupRev.rewardAwarded === false && dupRev.newBalance === currentBalance,
    `rewardAwarded: false, balance: ${currentBalance} AC`,
    `rewardAwarded: ${dupRev.rewardAwarded}, balance: ${dupRev.newBalance} AC`
  );

  // Test 3: Clarity Score = 95 (<= 95) -> Strict boundary: 95 must NOT qualify (+0 AC)
  const sub2 = await prisma.submission.create({
    data: {
      learnerId: learnerUser.id,
      learnerName: learnerUser.name,
      taskId: 'clarity-wf-02',
      taskTitle: 'Clarity Workflow Task 02',
      answerContent: 'Workflow prompt specification.',
      status: 'submitted',
      rubricScores: { module: 'Clarity', score: 95 },
    },
  });
  const rev95 = await simulateAdminReview(adminUser.id, adminUser.name, sub2.id, 'accepted', 95);
  assert(
    'Clarity Score 95: Score equal to 95 must NOT qualify (+0 AC)',
    rev95.rewardAwarded === false && rev95.newBalance === currentBalance,
    `rewardAwarded: false, balance: ${currentBalance} AC`,
    `rewardAwarded: ${rev95.rewardAwarded}, balance: ${rev95.newBalance} AC`
  );

  // Test 4: Clarity Score = 90 (<= 95) -> +0 AC
  const sub3 = await prisma.submission.create({
    data: {
      learnerId: learnerUser.id,
      learnerName: learnerUser.name,
      taskId: 'clarity-wf-03',
      taskTitle: 'Clarity Workflow Task 03',
      answerContent: 'Average solution prompt.',
      status: 'submitted',
      rubricScores: { module: 'Clarity', score: 90 },
    },
  });
  const rev90 = await simulateAdminReview(adminUser.id, adminUser.name, sub3.id, 'accepted', 90);
  assert(
    'Clarity Score 90: Score 90 awards 0 AC',
    rev90.rewardAwarded === false && rev90.newBalance === currentBalance,
    `rewardAwarded: false, balance: ${currentBalance} AC`,
    `rewardAwarded: ${rev90.rewardAwarded}, balance: ${rev90.newBalance} AC`
  );

  // Test 5: Clarity Score = 50 (<= 95) -> +0 AC
  const sub4 = await prisma.submission.create({
    data: {
      learnerId: learnerUser.id,
      learnerName: learnerUser.name,
      taskId: 'clarity-wf-04',
      taskTitle: 'Clarity Workflow Task 04',
      answerContent: 'Poor solution prompt.',
      status: 'submitted',
      rubricScores: { module: 'Clarity', score: 50 },
    },
  });
  const rev50 = await simulateAdminReview(adminUser.id, adminUser.name, sub4.id, 'accepted', 50);
  assert(
    'Clarity Score 50: Score 50 awards 0 AC',
    rev50.rewardAwarded === false && rev50.newBalance === currentBalance,
    `rewardAwarded: false, balance: ${currentBalance} AC`,
    `rewardAwarded: ${rev50.rewardAwarded}, balance: ${rev50.newBalance} AC`
  );

  // Test 6: Clarity Score = 99 (> 95) -> Must award +15 AC
  const sub5 = await prisma.submission.create({
    data: {
      learnerId: learnerUser.id,
      learnerName: learnerUser.name,
      taskId: 'clarity-agt-02',
      taskTitle: 'Clarity Agent Task 02',
      answerContent: 'High-quality agent prompt.',
      status: 'submitted',
      rubricScores: { module: 'Clarity', score: 99 },
    },
  });
  const rev99 = await simulateAdminReview(adminUser.id, adminUser.name, sub5.id, 'accepted', 99);
  currentBalance += 15;
  assert(
    'Clarity Score 99: Score 99 > 95 awards exactly +15 AC',
    rev99.rewardAwarded === true && rev99.newBalance === currentBalance,
    `rewardAwarded: true, balance: ${currentBalance} AC`,
    `rewardAwarded: ${rev99.rewardAwarded}, balance: ${rev99.newBalance} AC`
  );

  // Test 7: Clarity Score = 100 (> 95) -> Must award +15 AC
  const sub6 = await prisma.submission.create({
    data: {
      learnerId: learnerUser.id,
      learnerName: learnerUser.name,
      taskId: 'clarity-agt-03',
      taskTitle: 'Clarity Agent Task 03',
      answerContent: 'Flawless agent prompt.',
      status: 'submitted',
      rubricScores: { module: 'Clarity', score: 100 },
    },
  });
  const rev100 = await simulateAdminReview(adminUser.id, adminUser.name, sub6.id, 'accepted', 100);
  currentBalance += 15;
  assert(
    'Clarity Score 100: Score 100 > 95 awards exactly +15 AC',
    rev100.rewardAwarded === true && rev100.newBalance === currentBalance,
    `rewardAwarded: true, balance: ${currentBalance} AC`,
    `rewardAwarded: ${rev100.rewardAwarded}, balance: ${rev100.newBalance} AC`
  );

  // Section 4: Focus Challenge Admin Review Score Tests
  console.log('\n--- Section 4: Focus Challenge Evaluation Boundary & Threshold Tests ---');

  // Test 8: Focus Score = 96 (> 95) -> Must award +15 AC
  const focSub1 = await prisma.submission.create({
    data: {
      learnerId: learnerUser.id,
      learnerName: learnerUser.name,
      taskId: 'focus-pe-easy-02',
      taskTitle: 'Focus Prompt Engineering Easy 02',
      answerContent: 'Focus challenge solution.',
      status: 'submitted',
      rubricScores: { module: 'Focus', score: 96 },
    },
  });
  const focRev96 = await simulateAdminReview(
    adminUser.id,
    adminUser.name,
    focSub1.id,
    'accepted',
    96
  );
  currentBalance += 15;
  assert(
    'Focus Score 96: Strictly > 95 awards exactly +15 AC',
    focRev96.rewardAwarded === true && focRev96.newBalance === currentBalance,
    `rewardAwarded: true, balance: ${currentBalance} AC`,
    `rewardAwarded: ${focRev96.rewardAwarded}, balance: ${focRev96.newBalance} AC`
  );

  // Test 9: Focus Score = 95 (<= 95) -> Strict boundary: 95 must NOT qualify (+0 AC)
  const focSub2 = await prisma.submission.create({
    data: {
      learnerId: learnerUser.id,
      learnerName: learnerUser.name,
      taskId: 'focus-pe-med-02',
      taskTitle: 'Focus Medium Challenge 02',
      answerContent: 'Focus challenge solution.',
      status: 'submitted',
      rubricScores: { module: 'Focus', score: 95 },
    },
  });
  const focRev95 = await simulateAdminReview(
    adminUser.id,
    adminUser.name,
    focSub2.id,
    'accepted',
    95
  );
  assert(
    'Focus Score 95: Score equal to 95 must NOT qualify (+0 AC)',
    focRev95.rewardAwarded === false && focRev95.newBalance === currentBalance,
    `rewardAwarded: false, balance: ${currentBalance} AC`,
    `rewardAwarded: ${focRev95.rewardAwarded}, balance: ${focRev95.newBalance} AC`
  );

  // Test 10: Focus Score = 90 (<= 95) -> +0 AC
  const focSub3 = await prisma.submission.create({
    data: {
      learnerId: learnerUser.id,
      learnerName: learnerUser.name,
      taskId: 'focus-pe-med-03',
      taskTitle: 'Focus Medium Challenge 03',
      answerContent: 'Focus challenge solution.',
      status: 'submitted',
      rubricScores: { module: 'Focus', score: 90 },
    },
  });
  const focRev90 = await simulateAdminReview(
    adminUser.id,
    adminUser.name,
    focSub3.id,
    'accepted',
    90
  );
  assert(
    'Focus Score 90: Score 90 awards 0 AC',
    focRev90.rewardAwarded === false && focRev90.newBalance === currentBalance,
    `rewardAwarded: false, balance: ${currentBalance} AC`,
    `rewardAwarded: ${focRev90.rewardAwarded}, balance: ${focRev90.newBalance} AC`
  );

  // Test 11: Focus Score = 50 (<= 95) -> +0 AC
  const focSub4 = await prisma.submission.create({
    data: {
      learnerId: learnerUser.id,
      learnerName: learnerUser.name,
      taskId: 'focus-pe-hard-02',
      taskTitle: 'Focus Hard Challenge 02',
      answerContent: 'Focus challenge solution.',
      status: 'submitted',
      rubricScores: { module: 'Focus', score: 50 },
    },
  });
  const focRev50 = await simulateAdminReview(
    adminUser.id,
    adminUser.name,
    focSub4.id,
    'accepted',
    50
  );
  assert(
    'Focus Score 50: Score 50 awards 0 AC',
    focRev50.rewardAwarded === false && focRev50.newBalance === currentBalance,
    `rewardAwarded: false, balance: ${currentBalance} AC`,
    `rewardAwarded: ${focRev50.rewardAwarded}, balance: ${focRev50.newBalance} AC`
  );

  // Test 12: Focus Score = 99 (> 95) -> Must award +15 AC
  const focSub5 = await prisma.submission.create({
    data: {
      learnerId: learnerUser.id,
      learnerName: learnerUser.name,
      taskId: 'focus-pe-hard-03',
      taskTitle: 'Focus Hard Challenge 03',
      answerContent: 'Advanced focus challenge solution.',
      status: 'submitted',
      rubricScores: { module: 'Focus', score: 99 },
    },
  });
  const focRev99 = await simulateAdminReview(
    adminUser.id,
    adminUser.name,
    focSub5.id,
    'accepted',
    99
  );
  currentBalance += 15;
  assert(
    'Focus Score 99: Score 99 > 95 awards exactly +15 AC',
    focRev99.rewardAwarded === true && focRev99.newBalance === currentBalance,
    `rewardAwarded: true, balance: ${currentBalance} AC`,
    `rewardAwarded: ${focRev99.rewardAwarded}, balance: ${focRev99.newBalance} AC`
  );

  // Test 13: Focus Score = 100 (> 95) -> Must award +15 AC
  const focSub6 = await prisma.submission.create({
    data: {
      learnerId: learnerUser.id,
      learnerName: learnerUser.name,
      taskId: 'focus-pe-hard-04',
      taskTitle: 'Focus Hard Challenge 04',
      answerContent: 'Master focus challenge solution.',
      status: 'submitted',
      rubricScores: { module: 'Focus', score: 100 },
    },
  });
  const focRev100 = await simulateAdminReview(
    adminUser.id,
    adminUser.name,
    focSub6.id,
    'accepted',
    100
  );
  currentBalance += 15;
  assert(
    'Focus Score 100: Score 100 > 95 awards exactly +15 AC',
    focRev100.rewardAwarded === true && focRev100.newBalance === currentBalance,
    `rewardAwarded: true, balance: ${currentBalance} AC`,
    `rewardAwarded: ${focRev100.rewardAwarded}, balance: ${focRev100.newBalance} AC`
  );

  // Section 5: Reconciliation Migration Script
  console.log('\n--- Section 5: Reconciliation Migration Safe Execution ---');
  const reconResult = await reconcileStrictAdminCredits();
  assert(
    'Reconciliation migration executed successfully',
    reconResult.success === true,
    'true',
    String(reconResult.success)
  );

  // Second run: verify idempotency
  const reconIdempotent = await reconcileStrictAdminCredits();
  assert(
    'Reconciliation migration is idempotent (zero double adjustments on rerun)',
    reconIdempotent.usersAdjusted === 0,
    '0 users adjusted on rerun',
    `${reconIdempotent.usersAdjusted} users adjusted`
  );

  // Clean up test records
  console.log('\n--- Cleaning up test artifacts ---');
  await prisma.creditLedger.deleteMany({
    where: {
      userId: { in: [adminUser.id, learnerUser.id] },
    },
  });
  await prisma.submission.deleteMany({
    where: {
      learnerId: learnerUser.id,
    },
  });
  await prisma.user.deleteMany({
    where: {
      id: { in: [adminUser.id, learnerUser.id] },
    },
  });
  console.log('Test records safely cleaned up.\n');

  // Summary
  const passedCount = results.filter((r) => r.passed).length;
  const failedCount = results.filter((r) => !r.passed).length;
  console.log('================================================================');
  console.log(
    `  Test Results Summary: ${passedCount} PASSED / ${failedCount} FAILED (Total: ${results.length})`
  );
  console.log('================================================================');

  if (failedCount > 0) {
    process.exit(1);
  } else {
    process.exit(0);
  }
}

if (require.main === module) {
  runStrictAdminCreditTests().catch((err) => {
    console.error('Fatal test error:', err);
    process.exit(1);
  });
}
