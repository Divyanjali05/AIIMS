import { randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma, isDatabaseConnected, isPrismaErrorCode, withRetry } from '../config/prisma';
import {
  ICreditTransaction,
  ICreditLedger,
  CreditTransactionType,
  CreditTransactionCategory,
} from '../types/models';
import { isSafeKey, isValidId, toArray } from '../utils/id';
import { toJsonInput } from '../utils/userMapper';

export interface ExecuteTransactionParams {
  userId: string;
  type: CreditTransactionType;
  category?: CreditTransactionCategory | string;
  amount: number;
  allowZeroAmount?: boolean;
  reason: string;
  source: string;
  sourceId?: string;
  idempotencyKey?: string;
  relatedTaskId?: string;
  metadata?: Record<string, unknown>;
}

export interface TransactionResult {
  success: boolean;
  duplicate?: boolean;
  conflict?: boolean;
  code?: string;
  error?: string;
  balance?: number;
  previousBalance?: number;
  newBalance?: number;
  transaction?: {
    id?: string;
    type?: CreditTransactionType | string;
    amount?: number;
    [key: string]: unknown;
  };
}

export class CreditsLedgerService {
  /**
   * Helper to clean metadata so internal keys/secrets are never saved
   */
  private sanitizeMetadata(meta?: Record<string, unknown>): Record<string, unknown> {
    if (!meta) return {};
    const sanitized = { ...meta };
    delete sanitized.apiKey;
    delete sanitized.api_key;
    delete sanitized.secret;
    delete sanitized.authorization;
    delete sanitized.password;
    delete sanitized.token;
    return sanitized;
  }

  /**
   * Acquires an exclusive PostgreSQL row lock on the target user row for the
   * duration of the active Prisma transaction (`SELECT ... FOR UPDATE`).
   */
  private async acquireUserRowLock(tx: Prisma.TransactionClient, userId: string): Promise<void> {
    const rawClient = tx as unknown as {
      $queryRaw?: (strings: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>;
    };
    if (typeof rawClient.$queryRaw === 'function') {
      await rawClient.$queryRaw`SELECT id FROM "users" WHERE id = ${userId} FOR UPDATE`;
    }
  }

  /**
   * Resolves a user row by UUID/id or email.
   */
  private async resolveUser(db: { user: typeof prisma.user }, userIdOrEmail: string) {
    const clean = userIdOrEmail.trim();
    if (!clean || !isSafeKey(clean)) return null;

    if (clean.includes('@')) {
      return db.user.findUnique({ where: { email: clean.toLowerCase() } });
    }

    if (isValidId(clean)) {
      const byId = await db.user.findUnique({ where: { id: clean } });
      if (byId) return byId;
    }

    return null;
  }

  /**
   * Anonymizes all credit ledger entries for a user, stripping identifying userId and metadata
   * while preserving transaction types, amounts, and balance progression for financial audit consistency.
   */
  public async anonymizeUserLedger(userId: string): Promise<void> {
    if (!userId || !isDatabaseConnected()) return;

    const user = await this.resolveUser(prisma, userId);
    const targetUserId = user ? user.id : userId;

    await prisma.creditLedger.updateMany({
      where: { userId: targetUserId },
      data: {
        userId: null,
        metadata: toJsonInput({}),
      },
    });
  }

  /**
   * Grants the initial welcome AI Credits (+500 AC) to a newly registered student account
   * inside an active Prisma transaction, with idempotency (`welcome::<userId>` + `WELCOME_BONUS`)
   * and strict exclusion of staff ('admin', 'evaluator') accounts.
   */
  public async grantInitialStudentCreditsWithClient(
    tx: Prisma.TransactionClient,
    userId: string,
    amount = 500
  ): Promise<TransactionResult> {
    if (!userId || typeof userId !== 'string' || !isSafeKey(userId)) {
      return { success: false, error: 'Valid userId is required' };
    }
    const user = await this.resolveUser(tx, userId);
    if (!user) {
      return { success: false, code: 'USER_NOT_FOUND', error: 'User account not found' };
    }
    if (user.role !== 'learner') {
      return {
        success: false,
        code: 'STAFF_WELCOME_GRANT_FORBIDDEN',
        error: 'Initial student credits are restricted exclusively to student/learner accounts.',
      };
    }

    const grantAmount = Math.round(Number(amount));
    if (!Number.isFinite(grantAmount) || grantAmount <= 0) {
      return { success: false, error: 'Initial student credit grant amount must be positive.' };
    }

    return this.executeTransactionWithClient(tx, {
      userId: user.id,
      type: 'EARN',
      category: 'REWARD',
      amount: grantAmount,
      reason: `Welcome Learning Grant (+${grantAmount} AC)`,
      source: 'SYSTEM',
      sourceId: 'WELCOME_BONUS',
      idempotencyKey: `welcome::${user.id}`,
      metadata: {
        grantType: 'NEW_STUDENT_INITIAL_GRANT',
        role: user.role,
        track: user.track,
      },
    });
  }

  /**
   * Executes a credit transaction inside an existing Prisma transaction client (`tx`).
   */
  public async executeTransactionWithClient(
    tx: Prisma.TransactionClient,
    params: ExecuteTransactionParams
  ): Promise<TransactionResult> {
    const {
      userId,
      type,
      category = type === 'EARN' ? 'REWARD' : type === 'SPEND' ? 'TASK_USAGE' : 'REFUND',
      amount,
      allowZeroAmount = false,
      reason,
      source,
      sourceId,
      idempotencyKey,
      relatedTaskId,
      metadata,
    } = params;

    if (!userId || typeof userId !== 'string' || userId.trim().length === 0 || !isSafeKey(userId)) {
      return { success: false, error: 'Valid userId is required' };
    }
    const rawAmount = Number(amount);
    if (!Number.isFinite(rawAmount) || (allowZeroAmount ? rawAmount < 0 : rawAmount <= 0)) {
      return { success: false, error: 'Transaction amount must be a positive number' };
    }
    const numAmount = Math.round(rawAmount);
    if (allowZeroAmount ? numAmount < 0 : numAmount <= 0) {
      return { success: false, error: 'Transaction amount must be a positive number' };
    }
    if (!['EARN', 'SPEND', 'REFUND', 'ADJUSTMENT'].includes(type)) {
      return { success: false, error: `Invalid transaction type: ${type}` };
    }

    // Policy Safeguards: Prevent any future prompt paste charges or automatic +15 AC task completion rewards
    if (
      type === 'SPEND' &&
      source !== 'AUDIT_ADJUSTMENT' &&
      (/prompt\s*paste\s*charge/i.test(params.reason || '') ||
        String(params.sourceId || '').startsWith('paste_') ||
        String(idempotencyKey || '').startsWith('paste-'))
    ) {
      return {
        success: false,
        code: 'PASTE_CHARGE_DISABLED',
        error: 'Prompt pasting is free (0 AC). Separate prompt paste charges are disabled.',
      };
    }

    if (type === 'EARN' && (source === 'CLARITY_TASK' || source === 'FOCUS_TASK')) {
      return {
        success: false,
        code: 'COMPLETION_REWARD_DISABLED',
        error:
          'Automatic task completion rewards are disabled. Positive credits are granted solely via evaluator finalization (> 95).',
      };
    }

    const initialUser = await this.resolveUser(tx, userId);
    if (!initialUser) {
      return {
        success: false,
        code: 'USER_NOT_FOUND',
        error: 'User account not found',
      };
    }

    const resolvedUserId = initialUser.id;
    await this.acquireUserRowLock(tx, resolvedUserId);

    const user = await tx.user.findUnique({ where: { id: resolvedUserId } });
    if (!user) {
      return {
        success: false,
        code: 'USER_NOT_FOUND',
        error: 'User account not found',
      };
    }

    const balanceBefore = user.aiimsCredits ?? 0;

    if (idempotencyKey) {
      const existingTx = await tx.creditLedger.findUnique({
        where: {
          userId_idempotencyKey: {
            userId: resolvedUserId,
            idempotencyKey,
          },
        },
      });

      if (existingTx) {
        const matches =
          existingTx.type === type &&
          existingTx.amount === numAmount &&
          existingTx.source === source &&
          (!sourceId || !existingTx.sourceId || existingTx.sourceId === sourceId);

        if (matches) {
          return {
            success: true,
            duplicate: true,
            balance: existingTx.balanceAfter,
            previousBalance: existingTx.balanceBefore,
            newBalance: existingTx.balanceAfter,
            transaction: existingTx as unknown as Record<string, unknown>,
          };
        }
        return {
          success: false,
          conflict: true,
          code: 'IDEMPOTENCY_KEY_CONFLICT',
          error: 'Idempotency key reuse with conflicting operation parameters',
        };
      }
    }

    const legacyTxs = toArray<ICreditTransaction>(user.transactionsData);
    if (type === 'EARN' && sourceId) {
      const existingEarnLedger = await tx.creditLedger.findFirst({
        where: {
          userId: resolvedUserId,
          type: 'EARN',
          sourceId,
        },
      });
      const existingEarnMirror = legacyTxs.some(
        (t) => t.sourceId === sourceId && (t.type === 'EARN' || !t.type)
      );

      if (existingEarnLedger || existingEarnMirror) {
        return {
          success: true,
          duplicate: true,
          balance: balanceBefore,
          previousBalance: balanceBefore,
          newBalance: balanceBefore,
          transaction: existingEarnLedger
            ? (existingEarnLedger as unknown as Record<string, unknown>)
            : undefined,
        };
      }
    }

    const txId = `tx-ledger-${Date.now()}-${randomUUID().substring(0, 8)}`;
    const nowStr = new Date().toISOString().replace('T', ' ').substring(0, 16);
    let actualBalanceBefore = balanceBefore;
    let actualBalanceAfter = balanceBefore;

    if (numAmount === 0) {
      actualBalanceBefore = balanceBefore;
      actualBalanceAfter = balanceBefore;
    } else if (type === 'SPEND') {
      if (balanceBefore < numAmount) {
        return {
          success: false,
          code: 'INSUFFICIENT_CREDITS',
          error: `Insufficient balance: ${balanceBefore} AC available, ${numAmount} AC requested`,
          balance: balanceBefore,
        };
      }

      const updated = await tx.user.updateMany({
        where: {
          id: resolvedUserId,
          aiimsCredits: { gte: numAmount },
        },
        data: {
          aiimsCredits: { decrement: numAmount },
        },
      });

      if (updated.count === 0) {
        const freshUser = await tx.user.findUnique({ where: { id: resolvedUserId } });
        const freshBal = freshUser?.aiimsCredits ?? 0;
        return {
          success: false,
          code: 'INSUFFICIENT_CREDITS',
          error: `Insufficient balance during atomic update (current: ${freshBal} AC)`,
          balance: freshBal,
        };
      }

      const freshUser = await tx.user.findUnique({ where: { id: resolvedUserId } });
      actualBalanceAfter = freshUser?.aiimsCredits ?? Math.max(0, balanceBefore - numAmount);
      actualBalanceBefore = actualBalanceAfter + numAmount;
    } else {
      await tx.user.updateMany({
        where: { id: resolvedUserId },
        data: {
          aiimsCredits: { increment: numAmount },
        },
      });

      const freshUser = await tx.user.findUnique({ where: { id: resolvedUserId } });
      actualBalanceAfter = freshUser?.aiimsCredits ?? balanceBefore + numAmount;
      actualBalanceBefore = actualBalanceAfter - numAmount;
    }

    const legacyTx: ICreditTransaction = {
      id: txId,
      transactionType: String(category),
      type: type === 'SPEND' ? 'SPEND' : 'EARN',
      source,
      sourceId,
      amount: numAmount,
      description: reason,
      timestamp: nowStr,
      previousBalance: actualBalanceBefore,
      newBalance: actualBalanceAfter,
    };

    await tx.user.update({
      where: { id: resolvedUserId },
      data: {
        transactionsData: toJsonInput([legacyTx, ...legacyTxs].slice(0, 200)),
      },
    });

    const ledgerEntry = await tx.creditLedger.create({
      data: {
        id: txId,
        userId: resolvedUserId,
        type,
        category: String(category),
        amount: numAmount,
        balanceBefore: actualBalanceBefore,
        balanceAfter: actualBalanceAfter,
        reason,
        source,
        sourceId: sourceId ?? null,
        idempotencyKey: idempotencyKey ?? null,
        status: 'COMPLETED',
        relatedTaskId: relatedTaskId ?? null,
        metadata: toJsonInput(this.sanitizeMetadata(metadata)),
      },
    });

    return {
      success: true,
      balance: actualBalanceAfter,
      previousBalance: actualBalanceBefore,
      newBalance: actualBalanceAfter,
      transaction: ledgerEntry as unknown as Record<string, unknown>,
    };
  }

  /**
   * Executes a credit transaction inside an atomic PostgreSQL transaction with
   * conditional balance checks, row locking, dual-ledger synchronization, and idempotency guards.
   */
  public async executeTransaction(params: ExecuteTransactionParams): Promise<TransactionResult> {
    const { userId, type, amount, allowZeroAmount = false, source, idempotencyKey } = params;

    // 1. Strict input validation
    if (!userId || typeof userId !== 'string' || userId.trim().length === 0 || !isSafeKey(userId)) {
      return { success: false, error: 'Valid userId is required' };
    }
    const rawAmount = Number(amount);
    if (!Number.isFinite(rawAmount) || (allowZeroAmount ? rawAmount < 0 : rawAmount <= 0)) {
      return { success: false, error: 'Transaction amount must be a positive number' };
    }
    const numAmount = Math.round(rawAmount);
    if (allowZeroAmount ? numAmount < 0 : numAmount <= 0) {
      return { success: false, error: 'Transaction amount must be a positive number' };
    }
    if (!['EARN', 'SPEND', 'REFUND', 'ADJUSTMENT'].includes(type)) {
      return { success: false, error: `Invalid transaction type: ${type}` };
    }

    // Policy Safeguards: Prevent any future prompt paste charges or automatic +15 AC task completion rewards
    if (
      type === 'SPEND' &&
      source !== 'AUDIT_ADJUSTMENT' &&
      (/prompt\s*paste\s*charge/i.test(params.reason || '') ||
        String(params.sourceId || '').startsWith('paste_') ||
        String(idempotencyKey || '').startsWith('paste-'))
    ) {
      return {
        success: false,
        code: 'PASTE_CHARGE_DISABLED',
        error: 'Prompt pasting is free (0 AC). Separate prompt paste charges are disabled.',
      };
    }

    if (type === 'EARN' && (source === 'CLARITY_TASK' || source === 'FOCUS_TASK')) {
      return {
        success: false,
        code: 'COMPLETION_REWARD_DISABLED',
        error:
          'Automatic task completion rewards are disabled. Positive credits are granted solely via evaluator finalization (> 95).',
      };
    }

    if (!isDatabaseConnected()) {
      return {
        success: false,
        code: 'DATABASE_UNAVAILABLE',
        error:
          'Database is currently unavailable. Credit transactions require PostgreSQL persistence.',
      };
    }

    try {
      return await withRetry(async () => {
        return await prisma.$transaction(async (tx) => {
          return this.executeTransactionWithClient(tx, params);
        });
      });
    } catch (err: unknown) {
      // Handle unique constraint collision on (userId, idempotencyKey)
      if (isPrismaErrorCode(err, 'P2002') && idempotencyKey) {
        const user = await this.resolveUser(prisma, userId);
        if (user) {
          const existingTx = await prisma.creditLedger.findUnique({
            where: {
              userId_idempotencyKey: {
                userId: user.id,
                idempotencyKey,
              },
            },
          });
          if (existingTx) {
            const matches =
              existingTx.type === type &&
              existingTx.amount === numAmount &&
              existingTx.source === source &&
              (!params.sourceId || !existingTx.sourceId || existingTx.sourceId === params.sourceId);
            if (matches) {
              return {
                success: true,
                duplicate: true,
                balance: existingTx.balanceAfter,
                previousBalance: existingTx.balanceBefore,
                newBalance: existingTx.balanceAfter,
                transaction: existingTx as unknown as Record<string, unknown>,
              };
            }
            return {
              success: false,
              conflict: true,
              code: 'IDEMPOTENCY_KEY_CONFLICT',
              error: 'Idempotency key reuse with conflicting operation parameters',
            };
          }
        }
      }

      console.error(
        '[CreditsLedgerService] Transaction failed and rolled back cleanly:',
        err instanceof Error ? err.message : err
      );
      return {
        success: false,
        error: 'Failed to record credit ledger entry; balance unchanged',
      };
    }
  }

  /**
   * Retrieves server-authoritative ledger history for a specific user
   */
  public async getLedgerHistory(
    userId: string,
    options?: {
      limit?: number;
      skip?: number;
      type?: CreditTransactionType;
      category?: CreditTransactionCategory | string;
    }
  ): Promise<{
    transactions: Array<{
      id?: string;
      type?: CreditTransactionType | string;
      amount: number;
      [key: string]: unknown;
    }>;
    total: number;
    balance: number;
    totalEarned: number;
    totalSpent: number;
    totalRefunded: number;
    /** Staff corrections that are included in the totals above. */
    adjustments?: { earned: number; spent: number; refunded: number };
    /** Entries of each type in the whole ledger, whatever filter or page was requested. */
    typeCounts?: { ALL: number; EARN: number; SPEND: number; REFUND: number };
  }> {
    if (
      !userId ||
      typeof userId !== 'string' ||
      userId.trim().length === 0 ||
      !isDatabaseConnected()
    ) {
      return {
        transactions: [],
        total: 0,
        balance: 0,
        totalEarned: 0,
        totalSpent: 0,
        totalRefunded: 0,
      };
    }

    const limit = Math.min(100, Math.max(1, options?.limit || 50));
    const skip = Math.max(0, options?.skip || 0);

    const user = await this.resolveUser(prisma, userId);
    const resolvedUserId = user ? user.id : userId;

    const whereClause: {
      userId: string;
      type?: string;
      category?: string;
      amount?: { not: number };
    } = { userId: resolvedUserId };
    if (options?.type) whereClause.type = options.type;
    // A free (0 AC) entry took nothing from the balance, so it is not listed or counted as a debit
    if (options?.type === 'SPEND') whereClause.amount = { not: 0 };
    if (options?.category) whereClause.category = String(options.category);

    const [transactions, total, allEntries] = await Promise.all([
      prisma.creditLedger.findMany({
        where: whereClause,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.creditLedger.count({ where: whereClause }),
      prisma.creditLedger.findMany({
        where: { userId: resolvedUserId },
        select: { type: true, amount: true, category: true, source: true },
      }),
    ]);

    const balance = user?.aiimsCredits ?? 0;
    let finalTxs: Array<Record<string, unknown>> = transactions as unknown as Array<
      Record<string, unknown>
    >;
    let finalTotal = total;

    const legacyTxs = user ? toArray<ICreditTransaction>(user.transactionsData) : [];
    if (transactions.length === 0 && legacyTxs.length > 0) {
      const mapped = legacyTxs
        .filter((t) => (!options?.type ? true : t.type === options.type))
        .filter((t) => options?.type !== 'SPEND' || Number(t.amount) !== 0)
        .map((t) => ({
          id: t.id,
          userId: resolvedUserId,
          type: t.type || 'EARN',
          category: t.transactionType || 'REWARD',
          amount: t.amount,
          balanceBefore: t.previousBalance ?? 0,
          balanceAfter: t.newBalance ?? 0,
          reason: t.description,
          source: t.source || 'SYSTEM',
          sourceId: t.sourceId,
          status: 'COMPLETED',
          createdAt: new Date(t.timestamp || Date.now()),
        }));
      finalTxs = mapped.slice(skip, skip + limit);
      finalTotal = mapped.length;
    }

    let totalEarned = 0;
    let totalSpent = 0;
    let totalRefunded = 0;
    // The part of each total above that came from staff corrections, not from learning activity
    const adjustments = { earned: 0, spent: 0, refunded: 0 };

    for (const entry of allEntries) {
      if (entry.type === 'EARN') totalEarned += entry.amount;
      else if (entry.type === 'SPEND') totalSpent += entry.amount;
      else if (entry.type === 'REFUND') totalRefunded += entry.amount;

      if (entry.category === 'ADMIN_ADJUSTMENT' || entry.source === 'ADMIN_REVERSAL') {
        if (entry.type === 'SPEND') adjustments.spent += entry.amount;
        else if (entry.type === 'REFUND') adjustments.refunded += entry.amount;
        else if (entry.type === 'EARN') adjustments.earned += entry.amount;
      }
    }

    if (allEntries.length === 0 && legacyTxs.length > 0) {
      for (const t of legacyTxs) {
        const txType = (t.type as string) || '';
        if (txType === 'SPEND') totalSpent += t.amount || 0;
        else if (txType === 'REFUND') totalRefunded += t.amount || 0;
        else totalEarned += t.amount || 0;
      }
    }

    const countedEntries: Array<{ type?: unknown; amount?: unknown }> =
      allEntries.length > 0 ? allEntries : legacyTxs;
    const typeCounts = { ALL: countedEntries.length, EARN: 0, SPEND: 0, REFUND: 0 };
    for (const entry of countedEntries) {
      const entryType = String(entry.type || 'EARN');
      // Same rule as the SPEND filter above: free entries stay in All but are not debits
      if (entryType === 'SPEND' && Number(entry.amount) === 0) continue;
      if (entryType === 'EARN' || entryType === 'SPEND' || entryType === 'REFUND') {
        typeCounts[entryType] += 1;
      }
    }

    // Format all entries consistently with reason, description, createdAt, and timestamp
    const normalizedTransactions = finalTxs.map((t: any) => ({
      ...t,
      reason: t.reason || t.description || 'Credit Transaction',
      description: t.description || t.reason || 'Credit Transaction',
      balanceBefore: typeof t.balanceBefore === 'number' ? t.balanceBefore : 0,
      balanceAfter: typeof t.balanceAfter === 'number' ? t.balanceAfter : 0,
      createdAt:
        t.createdAt instanceof Date
          ? t.createdAt.toISOString()
          : String(t.createdAt || t.timestamp || new Date().toISOString()),
      timestamp:
        t.timestamp ||
        (t.createdAt instanceof Date
          ? t.createdAt.toISOString()
          : String(t.createdAt || new Date().toISOString())),
    }));

    return {
      transactions: normalizedTransactions as Array<{
        id?: string;
        type?: CreditTransactionType | string;
        amount: number;
        [key: string]: unknown;
      }>,
      total: finalTotal,
      balance,
      totalEarned,
      totalSpent,
      totalRefunded,
      adjustments,
      typeCounts,
    };
  }

  /**
   * Retrieves server-authoritative balance for a user
   */
  public async getBalance(userId: string): Promise<number> {
    if (
      !userId ||
      typeof userId !== 'string' ||
      userId.trim().length === 0 ||
      !isDatabaseConnected()
    ) {
      return 0;
    }

    const user = await this.resolveUser(prisma, userId);
    return user?.aiimsCredits ?? 0;
  }

  /**
   * Reconciles user balance against the transaction ledger
   */
  public async reconcileBalance(userId: string): Promise<{
    isReconciled: boolean;
    currentBalance: number;
    calculatedBalance: number;
    discrepancy: number;
    entriesCount: number;
  }> {
    if (
      !userId ||
      typeof userId !== 'string' ||
      userId.trim().length === 0 ||
      !isDatabaseConnected()
    ) {
      return {
        isReconciled: true,
        currentBalance: 0,
        calculatedBalance: 0,
        discrepancy: 0,
        entriesCount: 0,
      };
    }

    const user = await this.resolveUser(prisma, userId);
    if (!user) {
      return {
        isReconciled: true,
        currentBalance: 0,
        calculatedBalance: 0,
        discrepancy: 0,
        entriesCount: 0,
      };
    }

    const currentBalance = user.aiimsCredits ?? 0;
    const ledgerEntries = await prisma.creditLedger.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: 'asc' },
    });

    let calculatedBalance = 0;
    if (ledgerEntries.length > 0) {
      for (const entry of ledgerEntries) {
        if (entry.type === 'EARN' || entry.type === 'REFUND' || entry.type === 'ADJUSTMENT') {
          calculatedBalance += entry.amount;
        } else if (entry.type === 'SPEND') {
          calculatedBalance -= entry.amount;
        }
      }
    } else {
      const legacyTxs = toArray<ICreditTransaction>(user.transactionsData);
      for (let i = legacyTxs.length - 1; i >= 0; i--) {
        const t = legacyTxs[i];
        if (t.type === 'EARN' || !t.type) calculatedBalance += t.amount;
        else if (t.type === 'SPEND') calculatedBalance -= t.amount;
      }
    }

    const discrepancy = currentBalance - calculatedBalance;
    return {
      isReconciled: discrepancy === 0,
      currentBalance,
      calculatedBalance,
      discrepancy,
      entriesCount: ledgerEntries.length,
    };
  }

  /**
   * Safe AI-task execution lifecycle with atomic pre-deduction and guaranteed idempotent refund
   */
  public async executeTaskWithRefund<T>(params: {
    userId: string;
    cost: number;
    taskTitle: string;
    source: string;
    idempotencyKey?: string;
    taskFn: (operationId: string) => Promise<T>;
  }): Promise<{
    result: T;
    transaction?: ICreditLedger | Record<string, unknown>;
    balance: number;
  }> {
    const { userId, cost, taskTitle, source, idempotencyKey, taskFn } = params;
    const operationId = `op-${Date.now()}-${randomUUID().substring(0, 8)}`;

    let spendTxResult: TransactionResult | null = null;

    // 1. If cost > 0, atomically deduct BEFORE invoking external AI provider
    if (cost > 0) {
      spendTxResult = await this.executeTransaction({
        userId,
        type: 'SPEND',
        category: 'TASK_USAGE',
        amount: cost,
        reason: `AI Task Execution: ${taskTitle}`,
        source,
        sourceId: operationId,
        idempotencyKey: idempotencyKey || operationId,
        relatedTaskId: operationId,
      });

      if (!spendTxResult.success) {
        const errStatus = spendTxResult.code === 'DATABASE_UNAVAILABLE' ? 503 : 402;
        throw {
          status: errStatus,
          code: spendTxResult.code || 'INSUFFICIENT_CREDITS',
          message: spendTxResult.error || 'Failed to authorize credit deduction for AI task',
        };
      }
    }

    // 2. Execute external AI task
    try {
      const result = await taskFn(operationId);
      const currentBalance = await this.getBalance(userId);
      return {
        result,
        transaction: spendTxResult?.transaction,
        balance: currentBalance,
      };
    } catch (taskError: unknown) {
      const errorMsg = taskError instanceof Error ? taskError.message : String(taskError);
      // 3. Provider failure: atomically compensate and refund the learner
      if (cost > 0 && spendTxResult && spendTxResult.success && !spendTxResult.duplicate) {
        console.warn(
          `[CreditsLedgerService] Task failed for op ${operationId}. Issuing automatic refund of ${cost} AC`
        );
        const refundResult = await this.executeTransaction({
          userId,
          type: 'REFUND',
          category: 'REFUND',
          amount: cost,
          reason: `Automatic Refund: Failure during ${taskTitle}`,
          source,
          sourceId: operationId,
          idempotencyKey: `refund::${operationId}`,
          relatedTaskId: operationId,
          metadata: { originalError: errorMsg },
        });

        throw {
          status: 500,
          code: 'AI_PROVIDER_ERROR_REFUNDED',
          message: `AI provider execution failed. Your ${cost} AIIMS Credits have been safely refunded.`,
          refunded: true,
          refundAmount: cost,
          currentBalance: refundResult.balance,
          error: errorMsg,
        };
      }
      throw taskError;
    }
  }

  /**
   * Helper to reward credits
   */
  public async rewardCredits(
    userId: string,
    amount: number,
    category: CreditTransactionCategory | string = 'REWARD',
    reason: string = 'Credit reward',
    idempotencyKey?: string,
    sourceId?: string
  ): Promise<TransactionResult> {
    return this.executeTransaction({
      userId,
      type: 'EARN',
      category,
      amount,
      reason,
      source: 'system_reward',
      sourceId,
      idempotencyKey,
    });
  }

  /**
   * Helper to deduct credits
   */
  public async deductCredits(
    userId: string,
    amount: number,
    category: CreditTransactionCategory | string = 'TASK_USAGE',
    reason: string = 'Credit deduction',
    idempotencyKey?: string,
    sourceId?: string
  ): Promise<TransactionResult> {
    return this.executeTransaction({
      userId,
      type: 'SPEND',
      category,
      amount,
      reason,
      source: 'task_execution',
      sourceId,
      idempotencyKey,
    });
  }

  /**
   * Helper to refund credits
   */
  public async refundCredits(
    userId: string,
    amount: number,
    category: CreditTransactionCategory | string = 'REFUND',
    reason: string = 'Credit refund',
    idempotencyKey?: string,
    sourceId?: string
  ): Promise<TransactionResult> {
    return this.executeTransaction({
      userId,
      type: 'REFUND',
      category,
      amount,
      reason,
      source: 'task_refund',
      sourceId,
      idempotencyKey,
    });
  }

  /**
   * Authoritative Assessment Submission Charge (-100 AC).
   * Authoritative Diagnostic Assessment Submission Fee (-100 AC).
   * Phase requirement: Deducts exactly 100 AC once per completed attempt
   * using atomic overdraft protection and deterministic attempt idempotency.
   */
  public async chargeAssessmentSubmission(
    userId: string,
    idempotencyKey?: string,
    attemptId?: string,
    tx?: Prisma.TransactionClient
  ): Promise<TransactionResult> {
    const key =
      idempotencyKey ||
      (attemptId
        ? `assessment::${userId}::attempt::${attemptId}`
        : `assessment::${userId}::charge`);
    const params: ExecuteTransactionParams = {
      userId,
      type: 'SPEND',
      category: 'TASK_USAGE',
      amount: 100,
      reason: 'Baseline Assessment Completion',
      source: 'ASSESSMENT',
      sourceId: attemptId || 'DIAGNOSTIC_ASSESSMENT_CHARGE',
      idempotencyKey: key,
      metadata: {
        attemptId: attemptId || 'default',
        module: 'ASSESSMENT',
      },
    };
    if (tx) {
      return this.executeTransactionWithClient(tx, params);
    }
    return this.executeTransaction(params);
  }

  /**
   * Diagnostic Assessment High-Score Bonus:
   * DISABLED under strict credit policy.
   * The ONLY permitted positive credit reward across AIIMS is:
   * Evaluator finalization of a Clarity or Focus task with score strictly > 95 (+10 AC).
   */
  public async awardAssessmentBonus(
    _userId: string,
    _score: number,
    _idempotencyKey?: string
  ): Promise<TransactionResult | null> {
    return null;
  }

  /**
   * Authoritative AI Wallet Operation Charge (-100 AC).
   * Phase 3 requirement: Deducts exactly 100 AC once per valid operation
   * using atomic overdraft protection and deterministic idempotency key.
   */
  public async chargeWalletOperation(
    userId: string,
    operationName: string = 'AI Wallet Operation',
    idempotencyKey?: string,
    metadata?: Record<string, unknown>
  ): Promise<TransactionResult> {
    const cleanOp = operationName.trim() || 'AI Wallet Operation';
    return this.executeTransaction({
      userId,
      type: 'SPEND',
      category: 'TASK_USAGE',
      amount: 100,
      reason: `AI Wallet Operation Charge: ${cleanOp} (-100 AC)`,
      source: 'WALLET',
      sourceId: 'WALLET_OPERATION_CHARGE',
      idempotencyKey: idempotencyKey || `wallet::${userId}::${Date.now()}`,
      metadata: {
        operation: cleanOp,
        ...metadata,
      },
    });
  }

  /**
   * Prompt pasting is always free (0 AC).
   * Never deducts credits for pasting, editing, opening, or processing prompts.
   */
  public async processPasteEvent(params: {
    userId: string;
    pasteEventId: string;
    module: 'CLARITY' | 'FOCUS' | string;
    level: string;
    questionId: string;
    textLength?: number;
  }): Promise<{
    success: boolean;
    duplicate?: boolean;
    isFree?: boolean;
    creditsDeducted: number;
    balance?: number;
    code?: string;
    error?: string;
    pasteEventId: string;
  }> {
    const { userId, pasteEventId } = params;

    if (!userId || !pasteEventId) {
      return {
        success: false,
        creditsDeducted: 0,
        error: 'Missing required userId or pasteEventId',
        pasteEventId: pasteEventId || '',
      };
    }

    const user = isDatabaseConnected() ? await this.resolveUser(prisma, userId) : null;
    return {
      success: true,
      isFree: true,
      creditsDeducted: 0,
      balance: user?.aiimsCredits ?? 0,
      pasteEventId,
    };
  }

  /**
   * Admin inspection of platform credit ledger across all learners.
   * Supports filtering by userId, transaction type, category, source/module, and pagination.
   */
  public async getAdminLedger(options?: {
    limit?: number;
    skip?: number;
    userId?: string;
    type?: string;
    category?: string;
    source?: string;
  }): Promise<{
    transactions: Array<Record<string, unknown>>;
    total: number;
    stats: {
      totalEarned: number;
      totalSpent: number;
      totalRefunded: number;
    };
  }> {
    if (!isDatabaseConnected()) {
      return {
        transactions: [],
        total: 0,
        stats: { totalEarned: 0, totalSpent: 0, totalRefunded: 0 },
      };
    }

    const limit = Math.min(100, Math.max(1, options?.limit || 50));
    const skip = Math.max(0, options?.skip || 0);

    const whereClause: Record<string, unknown> = {};
    if (options?.userId) {
      const user = await this.resolveUser(prisma, options.userId);
      whereClause.userId = user ? user.id : options.userId;
    }
    if (options?.type) {
      whereClause.type = options.type;
    }
    if (options?.category) {
      whereClause.category = options.category;
    }
    if (options?.source) {
      whereClause.source = options.source;
    }

    const [transactions, total, statsGroup] = await Promise.all([
      prisma.creditLedger.findMany({
        where: whereClause,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.creditLedger.count({ where: whereClause }),
      prisma.creditLedger.groupBy({
        by: ['type'],
        where: whereClause,
        _sum: { amount: true },
      }),
    ]);

    let totalEarned = 0;
    let totalSpent = 0;
    let totalRefunded = 0;

    for (const group of statsGroup) {
      const amt = group._sum.amount || 0;
      if (group.type === 'EARN') totalEarned += amt;
      else if (group.type === 'SPEND') totalSpent += amt;
      else if (group.type === 'REFUND') totalRefunded += amt;
    }

    return {
      transactions: transactions as unknown as Array<Record<string, unknown>>,
      total,
      stats: {
        totalEarned,
        totalSpent,
        totalRefunded,
      },
    };
  }

  /**
   * Reverses a specific ledger transaction atomically and idempotently without modifying or deleting
   * the original CreditLedger row, preserving a complete immutable audit trail.
   */
  public async reverseCreditTransaction(params: {
    userId: string;
    targetTransactionId: string;
    reason: string;
    actor?: { id: string; name?: string; email?: string };
  }): Promise<TransactionResult> {
    const { userId, targetTransactionId, reason, actor } = params;

    if (!userId || typeof userId !== 'string' || !userId.trim() || !isSafeKey(userId)) {
      return { success: false, error: 'Valid userId is required' };
    }
    if (
      !targetTransactionId ||
      typeof targetTransactionId !== 'string' ||
      !targetTransactionId.trim() ||
      !isSafeKey(targetTransactionId)
    ) {
      return { success: false, error: 'Valid targetTransactionId is required' };
    }
    const cleanReason = typeof reason === 'string' ? reason.trim() : '';
    if (!cleanReason) {
      return { success: false, error: 'A reversal reason is required for the audit ledger' };
    }
    if (!isDatabaseConnected()) {
      return {
        success: false,
        code: 'DATABASE_UNAVAILABLE',
        error: 'Database is currently unavailable. Reversal requires PostgreSQL persistence.',
      };
    }

    const reversalKey = `reversal::${targetTransactionId}`;

    try {
      return await withRetry(async () => {
        return await prisma.$transaction(async (tx) => {
          const initialUser = await this.resolveUser(tx, userId);
          if (!initialUser) {
            return {
              success: false,
              code: 'USER_NOT_FOUND',
              error: 'User account not found',
            };
          }

          await this.acquireUserRowLock(tx, initialUser.id);
          const user = await tx.user.findUnique({ where: { id: initialUser.id } });
          if (!user) {
            return {
              success: false,
              code: 'USER_NOT_FOUND',
              error: 'User account not found',
            };
          }

          const originalTx = await tx.creditLedger.findUnique({
            where: { id: targetTransactionId },
          });
          if (!originalTx || originalTx.userId !== user.id) {
            return {
              success: false,
              code: 'TRANSACTION_NOT_FOUND',
              error: 'Target transaction not found for this learner account',
            };
          }

          if (
            originalTx.amount <= 0 ||
            !['EARN', 'SPEND', 'REFUND', 'ADJUSTMENT'].includes(originalTx.type)
          ) {
            return {
              success: false,
              code: 'INVALID_REVERSAL_TARGET',
              error: `Transaction type ${originalTx.type} with amount ${originalTx.amount} cannot be reversed`,
            };
          }

          const existingReversal = await tx.creditLedger.findFirst({
            where: {
              userId: user.id,
              OR: [
                { idempotencyKey: reversalKey },
                { source: 'ADMIN_REVERSAL', sourceId: originalTx.id },
              ],
            },
          });

          if (existingReversal) {
            return {
              success: false,
              duplicate: true,
              code: 'ALREADY_REVERSED',
              error: 'Target transaction has already been reversed',
              balance: user.aiimsCredits ?? 0,
              previousBalance: user.aiimsCredits ?? 0,
              newBalance: user.aiimsCredits ?? 0,
              transaction: existingReversal as unknown as Record<string, unknown>,
            };
          }

          const reversalType: CreditTransactionType =
            originalTx.type === 'SPEND' ? 'REFUND' : 'SPEND';

          return this.executeTransactionWithClient(tx, {
            userId: user.id,
            type: reversalType,
            category: 'ADMIN_ADJUSTMENT',
            amount: originalTx.amount,
            reason: cleanReason,
            source: 'ADMIN_REVERSAL',
            sourceId: originalTx.id,
            idempotencyKey: reversalKey,
            metadata: {
              reversedTransactionId: originalTx.id,
              originalType: originalTx.type,
              originalAmount: originalTx.amount,
              originalReason: originalTx.reason,
              originalSource: originalTx.source,
              ...(actor
                ? {
                    reversedById: actor.id,
                    reversedByName: actor.name,
                    reversedByEmail: actor.email,
                  }
                : {}),
            },
          });
        });
      });
    } catch (err: unknown) {
      if (isPrismaErrorCode(err, 'P2002')) {
        const user = await this.resolveUser(prisma, userId);
        const existingReversal = user
          ? await prisma.creditLedger.findFirst({
              where: { userId: user.id, idempotencyKey: reversalKey },
            })
          : null;
        return {
          success: false,
          duplicate: true,
          code: 'ALREADY_REVERSED',
          error: 'Target transaction has already been reversed',
          balance: user?.aiimsCredits ?? 0,
          transaction: existingReversal
            ? (existingReversal as unknown as Record<string, unknown>)
            : undefined,
        };
      }
      console.error(
        '[CreditsLedgerService] Reversal transaction failed and rolled back cleanly:',
        err instanceof Error ? err.message : err
      );
      return {
        success: false,
        error: 'Failed to reverse transaction; balance unchanged',
      };
    }
  }

  /**
   * Retained empty no-op stub only for legacy script compatibility; zero mutable memory stores exist.
   */
  public _resetMemoryStoreForTests(): void {
    // No-op: PostgreSQL Prisma is the sole persistence store.
  }
}

export const creditsLedgerService = new CreditsLedgerService();
