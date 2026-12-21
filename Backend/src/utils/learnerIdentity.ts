import { prisma } from '../config/prisma';
import { escapeLikePattern } from './queryParams';

interface LearnerIdentityRow {
  learnerId: string;
  learnerName?: string | null;
  learnerEmail?: string | null;
}

/**
 * Fills in the student's name and email on submission rows that were saved without them.
 * Focus submissions stored only the learner id, so staff screens showed a placeholder instead.
 */
export async function withLearnerIdentity<T extends LearnerIdentityRow>(rows: T[]): Promise<T[]> {
  const missing = Array.from(
    new Set(
      rows
        .filter((row) => row.learnerId && (!row.learnerName || !row.learnerEmail))
        .map((row) => row.learnerId)
    )
  );
  if (missing.length === 0) return rows;

  const users = await prisma.user.findMany({
    where: { id: { in: missing } },
    select: { id: true, name: true, email: true },
  });
  const byId = new Map(users.map((user) => [user.id, user]));
  return rows.map((row) => {
    const user = byId.get(row.learnerId);
    if (!user) return row;
    return {
      ...row,
      learnerName: row.learnerName || user.name,
      learnerEmail: row.learnerEmail || user.email,
    };
  });
}

/** Ids of the accounts whose name or email contains the search term (already trimmed). */
export async function findLearnerIdsMatching(term: string): Promise<string[]> {
  const pattern = escapeLikePattern(term);
  const users = await prisma.user.findMany({
    where: {
      OR: [
        { name: { contains: pattern, mode: 'insensitive' } },
        { email: { contains: pattern, mode: 'insensitive' } },
      ],
    },
    select: { id: true },
  });
  return users.map((user) => user.id);
}
