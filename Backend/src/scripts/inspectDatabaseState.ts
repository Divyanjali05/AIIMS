import { prisma, connectDatabase, disconnectDatabase } from '../config/prisma';

async function inspect() {
  await connectDatabase();
  console.log('--- DATABASE RECORD COUNTS ---');

  const usersCount = await prisma.user.count();
  const studentsCount = await prisma.user.count({ where: { role: 'learner' } });
  const staffCount = await prisma.user.count({
    where: { role: { in: ['evaluator', 'reviewer', 'mentor'] } },
  });
  const adminsCount = await prisma.user.count({
    where: { role: { in: ['admin', 'super_admin'] } },
  });

  const submissionsCount = await prisma.submission.count();
  const claritySubs = await prisma.submission.count({ where: { module: 'CLARITY' } });
  const focusSubs = await prisma.submission.count({ where: { module: 'FOCUS' } });
  const pendingSubs = await prisma.submission.count({
    where: { status: { in: ['submitted', 'resubmitted'] } },
  });
  const finalizedSubs = await prisma.submission.count({
    where: { status: { in: ['finalized', 'accepted'] } },
  });

  const ledgerCount = await prisma.creditLedger.count();
  const auditLogsCount = await prisma.auditLog.count();
  const sessionsCount = await prisma.session.count();
  const tasksCount = await prisma.task.count();
  const toolReportsCount = await prisma.toolReport.count();
  const institutesCount = await prisma.institute.count();
  const cohortsCount = await prisma.cohort.count();

  console.log(
    `Users total: ${usersCount} (Learners: ${studentsCount}, Staff: ${staffCount}, Admins: ${adminsCount})`
  );
  console.log(
    `Submissions total: ${submissionsCount} (Clarity: ${claritySubs}, Focus: ${focusSubs}, Pending: ${pendingSubs}, Finalized: ${finalizedSubs})`
  );
  console.log(`CreditLedger total: ${ledgerCount}`);
  console.log(`AuditLogs total: ${auditLogsCount}`);
  console.log(`Sessions total: ${sessionsCount}`);
  console.log(`Tasks total: ${tasksCount}`);
  console.log(`ToolReports total: ${toolReportsCount}`);
  console.log(`Institutes: ${institutesCount}, Cohorts: ${cohortsCount}`);

  console.log('\n--- SAMPLE RECENT USERS ---');
  const sampleUsers = await prisma.user.findMany({
    take: 5,
    orderBy: { createdAt: 'desc' },
    select: { id: true, name: true, email: true, role: true, aiimsCredits: true, track: true },
  });
  console.log(JSON.stringify(sampleUsers, null, 2));

  console.log('\n--- SAMPLE RECENT SUBMISSIONS ---');
  const sampleSubs = await prisma.submission.findMany({
    take: 5,
    orderBy: { submittedAt: 'desc' },
    select: {
      id: true,
      learnerId: true,
      learnerName: true,
      module: true,
      status: true,
      score: true,
      taskTitle: true,
    },
  });
  console.log(JSON.stringify(sampleSubs, null, 2));

  await disconnectDatabase();
}

inspect().catch((err) => {
  console.error('Inspection failed:', err);
  process.exit(1);
});
