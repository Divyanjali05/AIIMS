/**
 * resetStaffPassword.ts
 * ================================================================
 * Sets a new password for an existing Admin or Evaluator account.
 * The password is typed interactively (hidden) - it is never passed on the command line,
 * stored in code, or printed. Existing sessions for the account are invalidated.
 *
 * Usage (from Backend/):
 *   npx ts-node src/scripts/resetStaffPassword.ts <staff-email>
 * ================================================================
 */

import readline from 'readline';
import { randomBytes } from 'crypto';
import { prisma, connectDatabase, disconnectDatabase } from '../config/prisma';
import { hashPassword } from '../utils/userMapper';

const MIN_LENGTH = 8;

function describeDatabaseHost(): string {
  try {
    const url = new URL(process.env.DATABASE_URL || '');
    return url.hostname || '(unknown host)';
  } catch {
    return '(DATABASE_URL not set or invalid)';
  }
}

function askVisible(question: string): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

/** Reads a line without echoing it, printing '*' per character. Works in Windows terminals. */
function askHidden(question: string): Promise<string> {
  const stdin = process.stdin;
  if (!stdin.isTTY) return askVisible(question);
  process.stdout.write(question);
  return new Promise((resolve) => {
    let value = '';
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.removeListener('data', onData);
          process.stdout.write('\n');
          resolve(value);
          return;
        }
        if (ch === '\u0003') {
          stdin.setRawMode(false);
          process.stdout.write('\nCancelled. Nothing was changed.\n');
          process.exit(1);
        }
        if (ch === '\u007f' || ch === '\b') {
          if (value.length > 0) {
            value = value.slice(0, -1);
            process.stdout.write('\b \b');
          }
          continue;
        }
        if (ch >= ' ') {
          value += ch;
          process.stdout.write('*');
        }
      }
    };
    stdin.on('data', onData);
  });
}

async function main(): Promise<number> {
  const email = (process.argv[2] || '').trim().toLowerCase();
  if (!email || !email.includes('@')) {
    console.error('Usage: npx ts-node src/scripts/resetStaffPassword.ts <staff-email>');
    return 1;
  }

  const conn = await connectDatabase(3, 2000);
  if (!conn.connected) {
    console.error('❌ Could not connect to the database. Check DATABASE_URL in Backend/.env.');
    return 1;
  }

  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, email: true, role: true, isActive: true },
  });
  if (!user) {
    console.error(`❌ No account exists for ${email} in this database. Nothing was changed.`);
    return 1;
  }
  const role = String(user.role || '').toLowerCase();
  if (role !== 'admin' && role !== 'evaluator') {
    console.error(`❌ ${email} has role "${user.role}". This script only resets staff accounts.`);
    return 1;
  }

  console.log(`\nAccount:  ${user.email}  (role: ${user.role}, active: ${user.isActive})`);
  console.log(`Database: ${describeDatabaseHost()}\n`);

  console.log('Type a new password, or press Enter without typing to generate a strong one.');
  const typed = await askHidden(`New password (min ${MIN_LENGTH} characters): `);
  let password = typed;
  let generated = false;
  if (typed.length === 0) {
    // Generated passwords avoid terminal input problems entirely (24 random bytes -> 32 chars).
    password = randomBytes(24).toString('base64url');
    generated = true;
    console.log('No password typed: a strong random password will be generated.');
  } else {
    if (typed.length < MIN_LENGTH) {
      console.error(
        `❌ Password must be at least ${MIN_LENGTH} characters (received ${typed.length}). Nothing was changed.`
      );
      console.error('   Tip: run again and press Enter without typing to generate one instead.');
      return 1;
    }
    if (/adminsecurepass/i.test(typed)) {
      console.error(
        '❌ That password is based on the publicly leaked default. Choose another one.'
      );
      return 1;
    }
    const confirmation = await askHidden('Repeat new password: ');
    if (confirmation !== typed) {
      console.error('❌ Passwords do not match. Nothing was changed.');
      return 1;
    }
  }
  const proceed = await askVisible(`Type RESET to change the password for ${user.email}: `);
  if (proceed.trim() !== 'RESET') {
    console.log('Cancelled. Nothing was changed.');
    return 1;
  }

  await prisma.user.update({
    where: { id: user.id },
    data: {
      password: await hashPassword(password),
      mustChangePassword: false,
      activeSessionId: null,
    },
  });

  console.log(`✅ Password updated for ${user.email}. Existing sessions were signed out.`);
  if (generated) {
    console.log('\n   New password (shown once - save it in your password manager now):');
    console.log(`\n      ${password}\n`);
    console.log('   Do not paste it into chats, tickets or screenshots.');
  }
  return 0;
}

main()
  .then(async (code) => {
    await disconnectDatabase();
    process.exit(code);
  })
  .catch(async (err) => {
    console.error('❌ Password reset failed:', err instanceof Error ? err.message : err);
    await disconnectDatabase();
    process.exit(1);
  });
