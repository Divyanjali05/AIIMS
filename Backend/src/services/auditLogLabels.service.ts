import { prisma } from '../config/prisma';
import { toRecord } from '../utils/id';

interface AuditRow {
  actor: string;
  actorName: string | null;
  target: string | null;
  targetType: string | null;
  details: unknown;
}

export interface AuditLabels {
  actorName: string | null;
  actorEmail: string | null;
  targetLabel: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const firstText = (record: Record<string, any>, keys: string[]): string => {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
};

const joinNameAndEmail = (name: string, email: string): string =>
  name && email && name !== email ? `${name} (${email})` : name || email;

/** Readable label taken from what the audit entry itself recorded. */
export function labelFromAuditDetails(details: Record<string, any>): string {
  const title = firstText(details, ['title', 'toolName', 'taskTitle', 'staffName', 'name']);
  const email = firstText(details, ['staffEmail', 'email', 'learnerEmail', 'userEmail']);
  return joinNameAndEmail(title, email);
}

/**
 * Adds one consistent actor (name + email) and a readable target to each audit row.
 * Older entries stored the actor as either a user id or an email address.
 */
export async function resolveAuditLabels(rows: AuditRow[]): Promise<AuditLabels[]> {
  const userIds = new Set<string>();
  const userEmails = new Set<string>();
  const submissionIds = new Set<string>();

  for (const row of rows) {
    if (row.actor.includes('@')) userEmails.add(row.actor.toLowerCase());
    else if (UUID.test(row.actor)) userIds.add(row.actor);
    if (row.target && row.targetType === 'User') userIds.add(row.target);
    if (row.target && row.targetType === 'Submission') submissionIds.add(row.target);
  }

  const [users, submissions] = await Promise.all([
    userIds.size || userEmails.size
      ? prisma.user.findMany({
          where: {
            OR: [{ id: { in: Array.from(userIds) } }, { email: { in: Array.from(userEmails) } }],
          },
          select: { id: true, name: true, email: true },
        })
      : [],
    submissionIds.size
      ? prisma.submission.findMany({
          where: { id: { in: Array.from(submissionIds) } },
          select: { id: true, taskTitle: true, learnerName: true },
        })
      : [],
  ]);

  const userByKey = new Map<string, { name: string; email: string }>();
  for (const user of users) {
    userByKey.set(user.id, user);
    userByKey.set(user.email.toLowerCase(), user);
  }
  const submissionById = new Map(submissions.map((s) => [s.id, s]));

  return rows.map((row) => {
    const actor = userByKey.get(row.actor) ?? userByKey.get(row.actor.toLowerCase());
    let targetLabel = '';
    if (row.target && row.targetType === 'User') {
      const user = userByKey.get(row.target);
      if (user) targetLabel = joinNameAndEmail(user.name, user.email);
    } else if (row.target && row.targetType === 'Submission') {
      const submission = submissionById.get(row.target);
      if (submission) {
        targetLabel = [submission.taskTitle, submission.learnerName].filter(Boolean).join(' – ');
      }
    }
    return {
      actorName: actor?.name || row.actorName,
      actorEmail: actor?.email ?? (row.actor.includes('@') ? row.actor : null),
      targetLabel: targetLabel || labelFromAuditDetails(toRecord(row.details)) || row.target,
    };
  });
}
