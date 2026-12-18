/**
 * seedAdminUser.ts
 * ================================================================
 * Administrative account seeder for AIIMS.
 * Creates / updates default Super Admin and Operations Admin accounts.
 *
 * Usage:
 *   npm --prefix Backend run seed:admin
 *   npx ts-node src/scripts/seedAdminUser.ts
 * ================================================================
 */

import { prisma, connectDatabase, disconnectDatabase } from '../config/prisma';
import { hashPassword } from '../utils/userMapper';

export async function seedAdminUsers() {
  console.log('===============================================================');
  console.log('🛡️  AIIMS Administrative Account Seeder');
  console.log('===============================================================\n');

  const conn = await connectDatabase(3, 1000);
  if (!conn.connected) {
    console.warn('⚠️  Could not connect to PostgreSQL database at localhost:5433.');
    console.warn('Please ensure PostgreSQL is active to persist credentials to the database.\n');
    return false;
  }

  // SECURITY: never hardcode staff passwords (this repository is public). The initial password is
  // read from SEED_ADMIN_PASSWORD, applied ONLY when an account is first created, and the account
  // must change it at first sign-in. Re-running this script never resets an existing password.
  const seedPassword = (process.env.SEED_ADMIN_PASSWORD || '').trim();
  if (seedPassword.length < 8) {
    console.error(
      '❌ SEED_ADMIN_PASSWORD must be set to a strong password of at least 8 characters. Aborting.'
    );
    await disconnectDatabase();
    return false;
  }
  const hashedPassword = await hashPassword(seedPassword);

  // 1. Super Admin Account (canonical 'admin' role)
  const superAdmin = await prisma.user.upsert({
    where: { email: 'admin@aiims.education' },
    update: {
      role: 'admin',
      isActive: true,
      bindingStatus: 'UNBOUND',
      deviceIdHash: '',
      activeSessionId: null,
    },
    create: {
      name: 'AIIMS Super Administrator',
      email: 'admin@aiims.education',
      password: hashedPassword,
      mustChangePassword: true,
      role: 'admin',
      isActive: true,
      college: 'AIIMS Executive Board',
      targetGoal: 'Platform Governance',
      stage: 'Applying',
      track: 'Student',
      aiimsCredits: 0,
      xpPoints: 500,
      bindingStatus: 'UNBOUND',
      deviceIdHash: '',
      activeSessionId: null,
    },
  });

  // 2. Operations Evaluator Account (consolidated per 3-role standard)
  const opsAdmin = await prisma.user.upsert({
    where: { email: 'admin@aiims.edu' },
    update: {
      role: 'evaluator',
      name: 'AIIMS Operations Evaluator',
      isActive: true,
      bindingStatus: 'UNBOUND',
      deviceIdHash: '',
      activeSessionId: null,
    },
    create: {
      name: 'AIIMS Operations Evaluator',
      email: 'admin@aiims.edu',
      password: hashedPassword,
      mustChangePassword: true,
      role: 'evaluator',
      isActive: true,
      college: 'AIIMS Operations',
      targetGoal: 'Ecosystem Management',
      stage: 'Applying',
      track: 'Student',
      aiimsCredits: 0,
      xpPoints: 250,
      bindingStatus: 'UNBOUND',
      deviceIdHash: '',
      activeSessionId: null,
    },
  });

  // 3. Evaluator Account
  const evaluator = await prisma.user.upsert({
    where: { email: 'evaluator@aiims.edu' },
    update: {
      role: 'evaluator',
      isActive: true,
      bindingStatus: 'UNBOUND',
      deviceIdHash: '',
      activeSessionId: null,
    },
    create: {
      name: 'AIIMS Chief Evaluator',
      email: 'evaluator@aiims.edu',
      password: hashedPassword,
      mustChangePassword: true,
      role: 'evaluator',
      isActive: true,
      college: 'AIIMS Evaluation Board',
      targetGoal: 'Submission Quality Assurance',
      stage: 'Applying',
      track: 'Student',
      aiimsCredits: 0,
      xpPoints: 200,
      bindingStatus: 'UNBOUND',
      deviceIdHash: '',
      activeSessionId: null,
    },
  });

  console.log('✅ Administrator & Staff accounts successfully configured:');
  console.log(`   - Super Admin: ${superAdmin.email} (Role: ${superAdmin.role})`);
  console.log(`   - Operations Admin: ${opsAdmin.email} (Role: ${opsAdmin.role})`);
  console.log(`   - Evaluator: ${evaluator.email} (Role: ${evaluator.role})`);
  console.log('   - New accounts use SEED_ADMIN_PASSWORD and must change it at first sign-in.');
  console.log('   - Existing account passwords were NOT changed.\n');

  await disconnectDatabase();
  return true;
}

if (require.main === module) {
  seedAdminUsers()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('❌ Seeding failed:', err);
      process.exit(1);
    });
}
