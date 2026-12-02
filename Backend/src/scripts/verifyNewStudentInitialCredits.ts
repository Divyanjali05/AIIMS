/**
 * verifyNewStudentInitialCredits.ts
 * ============================================================================
 * Live PostgreSQL & HTTP End-to-End Verification of New Student 500 AC Grant:
 *
 *  1. Snapshots all existing users' balances and credit_ledger counts.
 *  2. Registers a genuinely new student via POST /api/auth/register.
 *  3. Verifies HTTP response balance (500 AC) & transaction immediately.
 *  4. Verifies PostgreSQL users.aiims_credits=500, credit_ledger (1 row, +500 AC, WELCOME_BONUS),
 *     and reconcileBalance() isReconciled=true, discrepancy=0.
 *  5. Verifies GET /api/credits/ledger returns balance=500 & the +500 AC transaction.
 *  6. Verifies idempotency across:
 *     - Direct retry of grantInitialStudentCreditsWithClient -> duplicate: true, count=1
 *     - Repeated POST /api/auth/register -> 400 EMAIL_ALREADY_EXISTS
 *     - Repeated POST /api/auth/login + GET /api/auth/me + GET /api/learner/state -> count=1, bal=500
 *  7. Verifies Evaluators & Super Admin receive 0 welcome credits (blocked by ledger guard & invite flow).
 *  8. Confirms all pre-existing student/staff balances & ledger counts remain completely untouched.
 *
 * Cleans up only ephemeral test rows created by this run.
 * ============================================================================
 */
import assert from 'assert';
import jwt from 'jsonwebtoken';
import { config } from '../config/env';
import { prisma, connectDatabase, disconnectDatabase } from '../config/prisma';
import { creditsLedgerService } from '../services/creditsLedger.service';
import { setMockEmailSender, EmailOptions } from '../services/email.service';
import { app } from '../server';

async function main() {
  console.log('================================================================');
  console.log('🎓 AIIMS New Student Initial 500 AC Allocation Verification');
  console.log('================================================================\n');

  await connectDatabase();

  // 1. Snapshot all existing users BEFORE test
  const preUsers = await prisma.user.findMany({
    select: { id: true, email: true, role: true, aiimsCredits: true },
  });
  const preLedgerCounts = new Map<string, number>();
  for (const u of preUsers) {
    const cnt = await prisma.creditLedger.count({ where: { userId: u.id } });
    preLedgerCounts.set(u.id, cnt);
  }
  const superAdmin = preUsers.find(
    (u) => u.role === 'admin' && u.email === 'admin@aiims.education'
  );
  const existingEval = preUsers.find((u) => u.role === 'evaluator');
  assert(superAdmin, 'Super Admin exists in PostgreSQL');
  assert(existingEval, 'Evaluator exists in PostgreSQL');

  // Ensure an existing institute exists (or omit instituteId for independent flow)
  const sampleInst = await prisma.institute.findFirst({ where: { status: 'ACTIVE' } });

  const suffix = Date.now();
  const newStudentEmail = `fresh_student_${suffix}@aiims.test`;
  const tempEvalEmail = `fresh_eval_${suffix}@aiims.test`;
  const strongPassword = `FreshStud#${suffix}!Aa`;
  let newStudentId: string | null = null;
  let newEvalId: string | null = null;
  let capturedOtp: string | null = null;

  setMockEmailSender(async (opts: EmailOptions) => {
    const m = opts.html.match(/\b(\d{6})\b/) || opts.text?.match(/\b(\d{6})\b/);
    if (m) capturedOtp = m[1];
  });

  const server = app.listen(0);
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 5097;
  const baseUrl = `http://127.0.0.1:${port}/api`;

  try {
    // 2. Register genuinely new Student via POST /api/auth/register
    const regPayload: Record<string, unknown> = {
      name: 'Fresh Test Student',
      email: newStudentEmail,
      password: strongPassword,
      track: 'Student',
      educationCategory: 'DEGREE',
      stream: 'TECH',
      streamSubCategory: 'Engineering & Technology',
      educationLevel: 'UNDERGRADUATE',
      programId: 'btech',
      programName: 'B.Tech / B.E.',
      specializationId: 'cse',
      specializationName: 'Computer Science & Engineering',
      yearOfStudy: 2,
      admissionYear: 2024,
      expectedGraduationYear: 2028,
      primaryGoal: 'MASTER_AI_SKILLS',
      ...(sampleInst
        ? { instituteId: sampleInst.id, instituteName: sampleInst.name }
        : { instituteName: 'Test Institute' }),
    };

    const regRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-client': 'mobile',
        'x-device-id': `dev-reg-${suffix}`,
      },
      body: JSON.stringify(regPayload),
    });
    const regJson: any = await regRes.json();
    assert(
      regRes.status === 201,
      `POST /api/auth/register returned 201 (got ${regRes.status}: ${JSON.stringify(regJson)})`
    );
    assert(regJson.token, 'Registration returned JWT token');
    assert(
      regJson.user?.role === 'learner',
      `Registered user role is 'learner' (got ${regJson.user?.role})`
    );
    assert(
      regJson.user?.aiimsCredits === 500,
      `Immediate user.aiimsCredits === 500 (got ${regJson.user?.aiimsCredits})`
    );
    assert(
      regJson.state?.credits?.balance === 500,
      `Immediate state.credits.balance === 500 (got ${regJson.state?.credits?.balance})`
    );
    assert(
      Array.isArray(regJson.state?.credits?.transactions) &&
        regJson.state.credits.transactions.length === 1 &&
        regJson.state.credits.transactions[0].amount === 500 &&
        regJson.state.credits.transactions[0].sourceId === 'WELCOME_BONUS',
      'Immediate registration state.credits.transactions includes the +500 AC WELCOME_BONUS entry'
    );
    newStudentId = String(regJson.user.id);
    console.log(
      `✅ [1] Registered new student ${newStudentEmail} (${newStudentId}) with 500 AC immediately.`
    );

    // 3. Direct PostgreSQL verification
    const dbStudent = await prisma.user.findUnique({ where: { id: newStudentId } });
    assert(
      dbStudent && dbStudent.aiimsCredits === 500,
      `PostgreSQL users.aiims_credits === 500 (got ${dbStudent?.aiimsCredits})`
    );

    const ledgerRows = await prisma.creditLedger.findMany({ where: { userId: newStudentId } });
    assert(
      ledgerRows.length === 1,
      `PostgreSQL credit_ledger has strictly 1 row (got ${ledgerRows.length})`
    );
    const wTx = ledgerRows[0];
    assert(
      wTx.type === 'EARN' &&
        wTx.category === 'REWARD' &&
        wTx.amount === 500 &&
        wTx.balanceBefore === 0 &&
        wTx.balanceAfter === 500 &&
        wTx.source === 'SYSTEM' &&
        wTx.sourceId === 'WELCOME_BONUS' &&
        wTx.idempotencyKey === `welcome::${newStudentId}` &&
        wTx.status === 'COMPLETED',
      `Ledger row matches authoritative +500 AC welcome transaction schema`
    );

    const recon = await creditsLedgerService.reconcileBalance(newStudentId);
    assert(
      recon.isReconciled &&
        recon.currentBalance === 500 &&
        recon.calculatedBalance === 500 &&
        recon.discrepancy === 0,
      `Ledger reconciliation passed (balance=${recon.currentBalance}, calc=${recon.calculatedBalance})`
    );
    console.log('✅ [2] PostgreSQL User + CreditLedger + reconciliation verified (500 AC).');

    // 4. Credits & Progress API (/api/credits/ledger)
    const authHeaders = {
      Authorization: `Bearer ${regJson.token}`,
      'Content-Type': 'application/json',
      'x-device-id': `dev-reg-${suffix}`,
    };
    const ledgerApiRes = await fetch(`${baseUrl}/credits/ledger`, { headers: authHeaders });
    assert(
      ledgerApiRes.status === 200,
      `GET /api/credits/ledger -> 200 (got ${ledgerApiRes.status})`
    );
    const ledgerApiJson: any = await ledgerApiRes.json();
    assert(
      ledgerApiJson.balance === 500 &&
        ledgerApiJson.totalEarned === 500 &&
        Array.isArray(ledgerApiJson.transactions) &&
        ledgerApiJson.transactions.length === 1 &&
        ledgerApiJson.transactions[0].amount === 500 &&
        ledgerApiJson.transactions[0].sourceId === 'WELCOME_BONUS',
      `GET /api/credits/ledger displays 500 AC and the +500 AC welcome transaction`
    );
    console.log('✅ [3] Credits & Progress ledger API verified (+500 AC transaction visible).');

    // 5. Idempotency: Retry grant, retry registration, repeated login, /auth/me, /learner/state
    const dupGrantRes = await prisma.$transaction((tx) =>
      creditsLedgerService.grantInitialStudentCreditsWithClient(tx, newStudentId!, 500)
    );
    assert(
      dupGrantRes.success && dupGrantRes.duplicate === true && dupGrantRes.balance === 500,
      'Direct retry of grantInitialStudentCreditsWithClient returned duplicate: true at 500 AC'
    );

    const dupRegRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(regPayload),
    });
    assert(
      dupRegRes.status === 400,
      `Duplicate registration rejected with 400 (got ${dupRegRes.status})`
    );

    // Login again + /auth/me + /learner/state
    capturedOtp = null;
    const loginRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-client': 'mobile',
        'x-device-id': `dev-reg-${suffix}`,
      },
      body: JSON.stringify({ email: newStudentEmail, password: strongPassword }),
    });
    const loginJson: any = await loginRes.json();
    assert(loginRes.status === 200, `Repeated login succeeded (got ${loginRes.status})`);
    let loginToken = loginJson.token;
    if (loginJson.otpRequired && loginJson.challengeId) {
      assert(capturedOtp, 'Captured OTP during repeated login');
      const otpRes = await fetch(`${baseUrl}/auth/otp/verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-client': 'mobile',
          'x-device-id': `dev-reg-${suffix}`,
        },
        body: JSON.stringify({ challengeId: loginJson.challengeId, otp: capturedOtp }),
      });
      const otpJson: any = await otpRes.json();
      assert(otpRes.status === 200 && otpJson.token, 'OTP verify succeeded');
      loginToken = otpJson.token;
    }

    const repeatHeaders = {
      Authorization: `Bearer ${loginToken}`,
      'x-device-id': `dev-reg-${suffix}`,
    };
    const meRes = await fetch(`${baseUrl}/auth/me`, { headers: repeatHeaders });
    const meJson: any = await meRes.json();
    assert(meRes.status === 200 && meJson.aiimsCredits === 500, `/auth/me preserves 500 AC`);

    const stateRes = await fetch(`${baseUrl}/learner/state`, { headers: repeatHeaders });
    const stateJson: any = await stateRes.json();
    assert(
      stateRes.status === 200 && stateJson.state?.credits?.balance === 500,
      `/learner/state preserves 500 AC`
    );

    const postRepeatLedgerCount = await prisma.creditLedger.count({
      where: { userId: newStudentId },
    });
    assert(
      postRepeatLedgerCount === 1,
      `Ledger count remains strictly 1 after repeated login & refresh (got ${postRepeatLedgerCount})`
    );
    console.log('✅ [4] Idempotency & zero duplicate credits on retry/login/refresh verified.');

    // 6. Staff Exclusion Checks (Evaluator & Super Admin receive NO welcome credits)
    const blockAdminGrant = await prisma.$transaction((tx) =>
      creditsLedgerService.grantInitialStudentCreditsWithClient(tx, superAdmin.id, 500)
    );
    assert(
      !blockAdminGrant.success && blockAdminGrant.code === 'STAFF_WELCOME_GRANT_FORBIDDEN',
      `Super Admin welcome grant blocked (${blockAdminGrant.code})`
    );
    const blockEvalGrant = await prisma.$transaction((tx) =>
      creditsLedgerService.grantInitialStudentCreditsWithClient(tx, existingEval.id, 500)
    );
    assert(
      !blockEvalGrant.success && blockEvalGrant.code === 'STAFF_WELCOME_GRANT_FORBIDDEN',
      `Evaluator welcome grant blocked (${blockEvalGrant.code})`
    );

    const adminJwt = jwt.sign(
      { userId: superAdmin.id, email: superAdmin.email, role: 'admin' },
      config.jwtSecret,
      { expiresIn: '5m' }
    );
    const evalCreateRes = await fetch(`${baseUrl}/admin/evaluators`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminJwt}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: 'Zero Credit Evaluator', email: tempEvalEmail }),
    });
    const evalCreateJson: any = await evalCreateRes.json();
    assert(evalCreateRes.status === 201, `Created temp evaluator (got ${evalCreateRes.status})`);
    newEvalId = String(evalCreateJson.evaluator.id);
    const dbEval = await prisma.user.findUnique({ where: { id: newEvalId } });
    const dbEvalLedger = await prisma.creditLedger.count({ where: { userId: newEvalId } });
    assert(
      dbEval && dbEval.aiimsCredits === 0 && dbEvalLedger === 0,
      `Newly invited Evaluator has 0 AC and 0 ledger rows (got bal=${dbEval?.aiimsCredits}, rows=${dbEvalLedger})`
    );
    console.log('✅ [5] Evaluator & Super Admin strictly excluded from initial welcome credits.');

    // 7. Existing Users Untouched Verification
    for (const prev of preUsers) {
      const curr = await prisma.user.findUnique({
        where: { id: prev.id },
        select: { aiimsCredits: true },
      });
      const currCnt = await prisma.creditLedger.count({ where: { userId: prev.id } });
      assert(
        curr && curr.aiimsCredits === prev.aiimsCredits && currCnt === preLedgerCounts.get(prev.id),
        `Pre-existing user ${prev.email} unchanged (bal=${curr?.aiimsCredits}, ledgerRows=${currCnt})`
      );
    }
    console.log(
      `✅ [6] All ${preUsers.length} pre-existing accounts and ledger histories preserved untouched.`
    );
  } finally {
    setMockEmailSender(null);
    server.close();
    const cleanupIds = [newStudentId, newEvalId].filter((id): id is string => Boolean(id));
    if (cleanupIds.length > 0) {
      await prisma.creditLedger
        .deleteMany({ where: { userId: { in: cleanupIds } } })
        .catch(() => {});
      await prisma.session.deleteMany({ where: { userId: { in: cleanupIds } } }).catch(() => {});
      await prisma.studentProfile
        .deleteMany({ where: { userId: { in: cleanupIds } } })
        .catch(() => {});
      await prisma.entrepreneurProfile
        .deleteMany({ where: { userId: { in: cleanupIds } } })
        .catch(() => {});
      await prisma.auditLog.deleteMany({ where: { target: { in: cleanupIds } } }).catch(() => {});
      await prisma.user.deleteMany({ where: { id: { in: cleanupIds } } }).catch(() => {});
    }
    await disconnectDatabase();
  }

  console.log('\n🎉 ALL NEW STUDENT 500 AC INITIAL ALLOCATION CHECKS PASSED!\n');
}

main().catch((err) => {
  console.error('\n❌ VERIFICATION FAILED:', err);
  process.exit(1);
});
