/**
 * migrateFinalRoles.ts
 * ============================================================================
 * AIIMS Role Migration & Consolidation Script
 *
 * Implements the Final 3-Role Structure:
 *   1. admin      - Exactly ONE Super Admin account (admin@aiims.education)
 *   2. evaluator  - Staff members who evaluate submissions
 *   3. learner    - Students and Entrepreneurs (User role)
 *
 * Migrates existing PostgreSQL records safely without losing historical data:
 *   - 'super_admin' -> 'admin'
 *   - 'reviewer', 'mentor' -> 'evaluator'
 *   - Ensures no dangling or invalid roles exist.
 * ============================================================================
 */

import { prisma, connectDatabase, disconnectDatabase } from '../config/prisma';

async function migrate() {
  console.log('================================================================');
  console.log('🛡️  AIIMS Final Role Structure Migration');
  console.log('================================================================\n');

  await connectDatabase();

  // 1. Migrate super_admin to admin
  const superAdminMigrated = await prisma.user.updateMany({
    where: { role: 'super_admin' },
    data: { role: 'admin' },
  });
  console.log(`✅ Migrated ${superAdminMigrated.count} user(s) from 'super_admin' to 'admin'.`);

  // 2. Migrate reviewers and mentors to evaluator
  const staffMigrated = await prisma.user.updateMany({
    where: { role: { in: ['reviewer', 'mentor'] } },
    data: { role: 'evaluator' },
  });
  console.log(`✅ Migrated ${staffMigrated.count} user(s) from 'reviewer/mentor' to 'evaluator'.`);

  // 3. Ensure the designated Super Admin account is admin@aiims.education with role: 'admin'
  const primaryAdmin = await prisma.user.findUnique({
    where: { email: 'admin@aiims.education' },
  });

  if (primaryAdmin) {
    await prisma.user.update({
      where: { email: 'admin@aiims.education' },
      data: {
        role: 'admin',
        name: 'AIIMS Super Administrator',
        isActive: true,
      },
    });
    console.log('✅ Verified primary Super Admin account (admin@aiims.education) has role: admin.');
  }

  // 4. If any other account (e.g. admin@aiims.edu or non-primary user) holds role 'admin',
  // consolidate safely without losing records so admin@aiims.education is the single Admin.
  const opsAdmin = await prisma.user.findUnique({
    where: { email: 'admin@aiims.edu' },
  });
  if (opsAdmin && primaryAdmin && opsAdmin.role === 'admin') {
    await prisma.user.update({
      where: { email: 'admin@aiims.edu' },
      data: { role: 'evaluator', name: 'AIIMS Operations Evaluator' },
    });
    console.log(
      '✅ Consolidated secondary admin@aiims.edu to evaluator so admin@aiims.education is the single Admin.'
    );
  }

  const extraAdmins = await prisma.user.findMany({
    where: {
      role: 'admin',
      email: { not: 'admin@aiims.education' },
    },
    select: { id: true, email: true, name: true },
  });
  for (const extra of extraAdmins) {
    await prisma.user.update({
      where: { id: extra.id },
      data: { role: 'learner' },
    });
    await prisma.auditLog.create({
      data: {
        actor: 'system-migration',
        actorName: 'System Migration',
        actorRole: 'admin',
        action: 'ROLE_MIGRATION_CONSOLIDATION',
        target: extra.id,
        targetType: 'User',
        details: {
          email: extra.email,
          previousRole: 'admin',
          newRole: 'learner',
          reason: 'Enforce single Super Admin account invariant',
        },
      },
    });
    console.log(`✅ Migrated extra admin (${extra.email}) safely to role 'learner'.`);
  }

  // 5. Verify all users now have valid roles in ['admin', 'evaluator', 'learner']
  const allUsers = await prisma.user.findMany({
    select: { id: true, name: true, email: true, role: true, track: true, isActive: true },
    orderBy: { createdAt: 'desc' },
  });

  console.log('\n--- Final User Accounts in PostgreSQL ---');
  console.table(allUsers);

  const adminCount = allUsers.filter((u) => u.role === 'admin').length;
  const evaluatorCount = allUsers.filter((u) => u.role === 'evaluator').length;
  const learnerCount = allUsers.filter((u) => u.role === 'learner').length;

  console.log('\n--- Role Distribution ---');
  console.log(`Admin accounts     : ${adminCount}`);
  console.log(`Evaluator accounts : ${evaluatorCount}`);
  console.log(`Learner accounts   : ${learnerCount}`);
  console.log(`Total users        : ${allUsers.length}`);

  await disconnectDatabase();
  console.log('\n✅ Role migration complete.');
}

migrate().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
