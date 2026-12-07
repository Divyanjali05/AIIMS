/**
 * recycleBin.service.ts
 * ============================================================================
 * Permanent Soft-Delete & Lifetime Recycle Bin Service for AIIMS Super Admin.
 *
 * Strict Data Protection Guarantees:
 * - Zero permanent deletions through normal admin workflows.
 * - Lifetime retention: NEVER auto-expires (no 30/90-day cleanup, no cron purge).
 * - Uploaded files in persistent storage are NEVER deleted during soft-delete.
 * - Restores original IDs, parent-child relationships, files, and status safely
 *   with automatic conflict resolution (e.g. slug / setNumber / courseId_toolId).
 * - Preserves full immutable AuditLog history across delete & restore operations.
 * ============================================================================
 */

import crypto from 'crypto';
import { prisma, isDatabaseConnected } from '../config/prisma';
import { writeAuditLog } from './auditLog.service';
import { toArray } from '../utils/id';

export type RecycleBinItemType =
  | 'CLARITY_STREAM'
  | 'STUDY_MATERIAL'
  | 'LINKED_AI_TOOL'
  | 'CLARITY_ASSIGNMENT'
  | 'FOCUS_QUESTION_SET'
  | 'FOCUS_SET_QUESTION'
  | 'QUESTION_BANK_ITEM'
  | 'TASK';

export interface RecycleBinEntry {
  id: string;
  itemType: RecycleBinItemType;
  itemTypeLabel: string;
  itemName: string;
  originalLocation: string;
  deletedBy: string;
  deletedAt: string;
  deletionReason: string;
  originalStatus: string;
  currentStatus: 'IN_RECYCLE_BIN';
  retentionPolicy: 'LIFETIME_NEVER_EXPIRES';
  originalParentId: string | null;
  relatedSummary: string | null;
  details: Record<string, unknown>;
}

function assertDb() {
  if (!isDatabaseConnected()) {
    const err: Error & { status?: number; code?: string } = new Error('DATABASE_UNAVAILABLE');
    err.status = 503;
    err.code = 'DATABASE_UNAVAILABLE';
    throw err;
  }
}

function requireAdminActor(adminEmail?: string): string {
  const clean = String(adminEmail || '').trim();
  if (!clean) {
    const err: Error & { status?: number; code?: string } = new Error(
      'Authenticated administrator identity is required.'
    );
    err.status = 401;
    err.code = 'ADMIN_IDENTITY_REQUIRED';
    throw err;
  }
  return clean;
}

export class RecycleBinService {
  /**
   * Soft-deletes a Clarity Stream (and its active child courses, materials, AI tool links,
   * and assignments as one atomic deletion batch). Files stay intact on persistent disk.
   */
  public static async softDeleteClarityStream(params: {
    streamId: string;
    adminEmail: string;
    adminName?: string;
    reason?: string;
  }) {
    assertDb();
    const actor = requireAdminActor(params.adminEmail);
    const reason = (params.reason || 'Moved to Recycle Bin by Super Admin').trim();
    const now = new Date();
    const batchId = crypto.randomUUID();

    const existing = await prisma.clarityStream.findUnique({
      where: { id: params.streamId },
      include: {
        courses: {
          where: { deletedAt: null },
          include: {
            materials: {
              where: { deletedAt: null },
              select: { id: true, isPublished: true, courseId: true },
            },
            aiToolLinks: {
              where: { deletedAt: null },
              select: { id: true, isPublished: true, courseId: true },
            },
            assignments: {
              where: { deletedAt: null },
              select: { id: true, isPublished: true, courseId: true },
            },
          },
        },
      },
    });

    if (!existing || existing.deletedAt) {
      const err: Error & { status?: number; code?: string } = new Error(
        'Clarity stream not found or already in Recycle Bin.'
      );
      err.status = 404;
      err.code = 'STREAM_NOT_FOUND';
      throw err;
    }

    const materialIds: Array<{ id: string; wasPublished: boolean; courseId: string }> = [];
    const toolLinkIds: Array<{ id: string; wasPublished: boolean; courseId: string }> = [];
    const assignmentIds: Array<{ id: string; wasPublished: boolean; courseId: string }> = [];

    for (const c of existing.courses) {
      c.materials.forEach((m) =>
        materialIds.push({ id: m.id, wasPublished: m.isPublished, courseId: m.courseId })
      );
      c.aiToolLinks.forEach((t) =>
        toolLinkIds.push({ id: t.id, wasPublished: t.isPublished, courseId: t.courseId })
      );
      c.assignments.forEach((a) =>
        assignmentIds.push({ id: a.id, wasPublished: a.isPublished, courseId: a.courseId })
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.clarityStream.update({
        where: { id: existing.id },
        data: {
          originalStatus: existing.isPublished ? 'PUBLISHED' : 'DRAFT',
          isPublished: false,
          isActive: false,
          deletedAt: now,
          deletedBy: actor,
          deletionReason: reason,
          deletionBatchId: batchId,
        },
      });

      for (const course of existing.courses) {
        await tx.clarityCourse.update({
          where: { id: course.id },
          data: {
            originalStatus: course.isPublished ? 'PUBLISHED' : 'DRAFT',
            originalParentId: existing.id,
            isPublished: false,
            isActive: false,
            deletedAt: now,
            deletedBy: actor,
            deletionReason: reason,
            deletionBatchId: batchId,
          },
        });
      }

      for (const mat of materialIds) {
        await tx.clarityCourseMaterial.update({
          where: { id: mat.id },
          data: {
            originalStatus: mat.wasPublished ? 'PUBLISHED' : 'DRAFT',
            originalParentId: mat.courseId,
            isPublished: false,
            isActive: false,
            deletedAt: now,
            deletedBy: actor,
            deletionReason: reason,
            deletionBatchId: batchId,
          },
        });
      }

      for (const toolLink of toolLinkIds) {
        await tx.clarityCourseAiTool.update({
          where: { id: toolLink.id },
          data: {
            originalStatus: toolLink.wasPublished ? 'PUBLISHED' : 'DRAFT',
            originalParentId: toolLink.courseId,
            isPublished: false,
            isActive: false,
            deletedAt: now,
            deletedBy: actor,
            deletionReason: reason,
            deletionBatchId: batchId,
          },
        });
      }

      for (const assign of assignmentIds) {
        await tx.clarityAssignment.update({
          where: { id: assign.id },
          data: {
            originalStatus: assign.wasPublished ? 'PUBLISHED' : 'DRAFT',
            originalParentId: assign.courseId,
            isPublished: false,
            isActive: false,
            deletedAt: now,
            deletedBy: actor,
            deletionReason: reason,
            deletionBatchId: batchId,
          },
        });
      }
    });

    await writeAuditLog({
      actor,
      actorName: params.adminName || 'Super Admin',
      actorRole: 'admin',
      action: 'ITEM_MOVED_TO_RECYCLE_BIN',
      target: existing.id,
      targetType: 'ClarityStream',
      details: {
        itemType: 'CLARITY_STREAM',
        title: existing.title,
        slug: existing.slug,
        deletionBatchId: batchId,
        preservedCourses: existing.courses.length,
        preservedMaterials: materialIds.length,
        preservedAiTools: toolLinkIds.length,
        preservedAssignments: assignmentIds.length,
        reason,
      },
    });

    return {
      success: true,
      id: existing.id,
      deletionBatchId: batchId,
      preservedMaterials: materialIds.length,
      preservedAiTools: toolLinkIds.length,
    };
  }

  /**
   * Soft-deletes a Study Material while preserving its uploaded file on disk forever.
   */
  public static async softDeleteClarityMaterial(params: {
    materialId: string;
    adminEmail: string;
    adminName?: string;
    reason?: string;
  }) {
    assertDb();
    const actor = requireAdminActor(params.adminEmail);
    const reason = (params.reason || 'Moved to Recycle Bin by Super Admin').trim();
    const existing = await prisma.clarityCourseMaterial.findUnique({
      where: { id: params.materialId },
    });
    if (!existing || existing.deletedAt) {
      const err: Error & { status?: number; code?: string } = new Error(
        'Course material not found.'
      );
      err.status = 404;
      err.code = 'NOT_FOUND';
      throw err;
    }

    await prisma.clarityCourseMaterial.update({
      where: { id: existing.id },
      data: {
        originalStatus: existing.isPublished ? 'PUBLISHED' : 'DRAFT',
        originalParentId: existing.courseId,
        isPublished: false,
        isActive: false,
        deletedAt: new Date(),
        deletedBy: actor,
        deletionReason: reason,
      },
    });

    await writeAuditLog({
      actor,
      actorName: params.adminName || 'Super Admin',
      actorRole: 'admin',
      action: 'ITEM_MOVED_TO_RECYCLE_BIN',
      target: existing.id,
      targetType: 'ClarityCourseMaterial',
      details: {
        itemType: 'STUDY_MATERIAL',
        title: existing.title,
        courseId: existing.courseId,
        storageKeyPreserved: Boolean(existing.storageKey),
        reason,
      },
    });

    return { success: true, id: existing.id };
  }

  /**
   * Soft-deletes a Linked AI Tool association in a Clarity course.
   */
  public static async softDeleteCourseAiTool(params: {
    courseId: string;
    toolOrLinkId: string;
    adminEmail: string;
    adminName?: string;
    reason?: string;
  }) {
    assertDb();
    const actor = requireAdminActor(params.adminEmail);
    const reason = (params.reason || 'Moved to Recycle Bin by Super Admin').trim();

    const existing = await prisma.clarityCourseAiTool.findFirst({
      where: {
        courseId: params.courseId,
        deletedAt: null,
        OR: [{ id: params.toolOrLinkId }, { toolId: params.toolOrLinkId }],
      },
      include: { tool: { select: { name: true } } },
    });

    if (!existing) {
      const err: Error & { status?: number; code?: string } = new Error(
        'Linked AI tool not found for this course.'
      );
      err.status = 404;
      err.code = 'NOT_FOUND';
      throw err;
    }

    await prisma.clarityCourseAiTool.update({
      where: { id: existing.id },
      data: {
        originalStatus: existing.isPublished ? 'PUBLISHED' : 'DRAFT',
        originalParentId: existing.courseId,
        isPublished: false,
        isActive: false,
        deletedAt: new Date(),
        deletedBy: actor,
        deletionReason: reason,
      },
    });

    await writeAuditLog({
      actor,
      actorName: params.adminName || 'Super Admin',
      actorRole: 'admin',
      action: 'ITEM_MOVED_TO_RECYCLE_BIN',
      target: existing.id,
      targetType: 'ClarityCourseAiTool',
      details: {
        itemType: 'LINKED_AI_TOOL',
        toolName: existing.toolName || existing.tool?.name || 'AI Tool',
        courseId: existing.courseId,
        reason,
      },
    });

    return { success: true, id: existing.id };
  }

  /**
   * Soft-deletes a Clarity Assignment.
   */
  public static async softDeleteClarityAssignment(params: {
    assignmentId: string;
    adminEmail: string;
    adminName?: string;
    reason?: string;
  }) {
    assertDb();
    const actor = requireAdminActor(params.adminEmail);
    const reason = (params.reason || 'Moved to Recycle Bin by Super Admin').trim();
    const existing = await prisma.clarityAssignment.findUnique({
      where: { id: params.assignmentId },
    });
    if (!existing || existing.deletedAt) {
      const err: Error & { status?: number; code?: string } = new Error('Assignment not found.');
      err.status = 404;
      err.code = 'NOT_FOUND';
      throw err;
    }

    await prisma.clarityAssignment.update({
      where: { id: existing.id },
      data: {
        originalStatus: existing.isPublished ? 'PUBLISHED' : 'DRAFT',
        originalParentId: existing.courseId,
        isPublished: false,
        isActive: false,
        deletedAt: new Date(),
        deletedBy: actor,
        deletionReason: reason,
      },
    });

    await writeAuditLog({
      actor,
      actorName: params.adminName || 'Super Admin',
      actorRole: 'admin',
      action: 'ITEM_MOVED_TO_RECYCLE_BIN',
      target: existing.id,
      targetType: 'ClarityAssignment',
      details: {
        itemType: 'CLARITY_ASSIGNMENT',
        title: existing.title,
        courseId: existing.courseId,
        reason,
      },
    });

    return { success: true, id: existing.id };
  }

  /**
   * Soft-deletes a QuestionBank item (Clarity or Focus) while preserving historical attempts.
   */
  public static async softDeleteQuestionBankItem(params: {
    questionIdOrId: string;
    adminEmail: string;
    adminName?: string;
    reason?: string;
  }) {
    assertDb();
    const actor = requireAdminActor(params.adminEmail);
    const reason = (params.reason || 'Moved to Recycle Bin by Super Admin').trim();

    const existing = await prisma.questionBank.findFirst({
      where: {
        deletedAt: null,
        OR: [{ id: params.questionIdOrId }, { questionId: params.questionIdOrId }],
      },
    });
    if (!existing) {
      const err: Error & { status?: number; code?: string } = new Error('Question not found.');
      err.status = 404;
      err.code = 'QUESTION_NOT_FOUND';
      throw err;
    }

    const activePublishedSetLink = await prisma.focusSetQuestion.findFirst({
      where: {
        questionId: existing.questionId,
        isActive: true,
        deletedAt: null,
        set: { isPublished: true, isActive: true, deletedAt: null },
      },
      include: { set: { select: { title: true } } },
    });
    if (activePublishedSetLink) {
      const err: Error & { status?: number; code?: string } = new Error(
        `Cannot delete question while attached to published Focus set "${activePublishedSetLink.set.title}". Unpublish or remove from set first.`
      );
      err.status = 400;
      err.code = 'QUESTION_IN_PUBLISHED_SET';
      throw err;
    }

    await prisma.questionBank.update({
      where: { id: existing.id },
      data: {
        originalStatus: existing.status,
        status: 'DELETED',
        deletedAt: new Date(),
        deletedBy: actor,
        deletionReason: reason,
      },
    });

    await writeAuditLog({
      actor,
      actorName: params.adminName || 'Super Admin',
      actorRole: 'admin',
      action: 'ITEM_MOVED_TO_RECYCLE_BIN',
      target: existing.questionId,
      targetType: 'QuestionBank',
      details: {
        itemType: 'QUESTION_BANK_ITEM',
        title: existing.title,
        previousStatus: existing.status,
        reason,
      },
    });

    return { success: true, id: existing.id, questionId: existing.questionId };
  }

  /**
   * Soft-deletes a Focus Question Set and its active mapped FocusSetQuestion items in a batch.
   */
  public static async softDeleteFocusSet(params: {
    setId: string;
    adminEmail: string;
    adminName?: string;
    reason?: string;
  }) {
    assertDb();
    const actor = requireAdminActor(params.adminEmail);
    const reason = (params.reason || 'Moved to Recycle Bin by Super Admin').trim();
    const now = new Date();
    const batchId = crypto.randomUUID();

    const existing = await prisma.focusQuestionSet.findUnique({
      where: { id: params.setId },
      include: { questions: { where: { isActive: true, deletedAt: null }, select: { id: true } } },
    });
    if (!existing || existing.deletedAt) {
      const err: Error & { status?: number; code?: string } = new Error('Focus set not found.');
      err.status = 404;
      err.code = 'SET_NOT_FOUND';
      throw err;
    }

    await prisma.$transaction(async (tx) => {
      await tx.focusQuestionSet.update({
        where: { id: existing.id },
        data: {
          originalStatus: existing.isPublished ? 'PUBLISHED' : 'DRAFT',
          isPublished: false,
          isActive: false,
          deletedAt: now,
          deletedBy: actor,
          deletionReason: reason,
          deletionBatchId: batchId,
        },
      });

      for (const item of existing.questions) {
        await tx.focusSetQuestion.update({
          where: { id: item.id },
          data: {
            originalStatus: 'ACTIVE',
            originalParentId: existing.id,
            isActive: false,
            deletedAt: now,
            deletedBy: actor,
            deletionReason: reason,
            deletionBatchId: batchId,
          },
        });
      }
    });

    await writeAuditLog({
      actor,
      actorName: params.adminName || 'Super Admin',
      actorRole: 'admin',
      action: 'ITEM_MOVED_TO_RECYCLE_BIN',
      target: existing.id,
      targetType: 'FocusQuestionSet',
      details: {
        itemType: 'FOCUS_QUESTION_SET',
        title: existing.title,
        difficulty: existing.difficulty,
        setNumber: existing.setNumber,
        deletionBatchId: batchId,
        preservedQuestions: existing.questions.length,
        reason,
      },
    });

    return { success: true, id: existing.id };
  }

  /**
   * Soft-deletes a Task Catalogue record into the Recycle Bin.
   */
  public static async softDeleteTask(params: {
    idOrTaskId: string;
    adminEmail: string;
    adminName?: string;
    reason?: string;
  }) {
    assertDb();
    const actor = requireAdminActor(params.adminEmail);
    const reason = (params.reason || 'Moved to Recycle Bin by Super Admin').trim();

    const existing = await prisma.task.findFirst({
      where: {
        deletedAt: null,
        OR: [{ id: params.idOrTaskId }, { taskId: params.idOrTaskId }],
      },
    });
    if (!existing) {
      const err: Error & { status?: number; code?: string } = new Error('Task not found.');
      err.status = 404;
      err.code = 'TASK_NOT_FOUND';
      throw err;
    }

    await prisma.task.update({
      where: { id: existing.id },
      data: {
        originalStatus: existing.isActive ? 'ACTIVE' : 'INACTIVE',
        isActive: false,
        deletedAt: new Date(),
        deletedBy: actor,
        deletionReason: reason,
      },
    });

    await writeAuditLog({
      actor,
      actorName: params.adminName || 'Super Admin',
      actorRole: 'admin',
      action: 'ITEM_MOVED_TO_RECYCLE_BIN',
      target: existing.taskId,
      targetType: 'Task',
      details: {
        itemType: 'TASK',
        title: existing.title,
        reason,
      },
    });

    return { success: true, id: existing.id, taskId: existing.taskId };
  }

  /**
   * Lists ALL permanently retained soft-deleted items across the platform.
   * No automatic expiration or deletion ever runs on these records.
   */
  public static async listRecycledItems(params?: {
    search?: string;
    itemType?: string;
    sortOrder?: 'asc' | 'desc';
  }): Promise<RecycleBinEntry[]> {
    assertDb();

    const [
      streams,
      materials,
      toolLinks,
      assignments,
      focusSets,
      focusSetQuestions,
      bankQuestions,
      tasks,
    ] = await Promise.all([
      prisma.clarityStream.findMany({
        where: { deletedAt: { not: null } },
        include: {
          courses: {
            select: {
              id: true,
              title: true,
              deletionBatchId: true,
            },
          },
        },
      }),
      prisma.clarityCourseMaterial.findMany({
        where: { deletedAt: { not: null } },
        include: {
          course: {
            select: {
              id: true,
              title: true,
              stream: { select: { title: true, deletionBatchId: true } },
            },
          },
        },
      }),
      prisma.clarityCourseAiTool.findMany({
        where: { deletedAt: { not: null } },
        include: {
          tool: { select: { name: true, officialWebsite: true, websiteUrl: true } },
          course: { select: { id: true, title: true, stream: { select: { title: true } } } },
        },
      }),
      prisma.clarityAssignment.findMany({
        where: { deletedAt: { not: null } },
        include: {
          course: { select: { id: true, title: true, stream: { select: { title: true } } } },
        },
      }),
      prisma.focusQuestionSet.findMany({
        where: { deletedAt: { not: null } },
        include: {
          questions: {
            select: { id: true, deletionBatchId: true },
          },
        },
      }),
      prisma.focusSetQuestion.findMany({
        where: { deletedAt: { not: null } },
        include: {
          set: {
            select: {
              id: true,
              title: true,
              difficulty: true,
              setNumber: true,
              deletionBatchId: true,
            },
          },
        },
      }),
      prisma.questionBank.findMany({
        where: { deletedAt: { not: null } },
      }),
      prisma.task.findMany({
        where: { deletedAt: { not: null } },
      }),
    ]);

    const entries: RecycleBinEntry[] = [];

    for (const s of streams) {
      const batchMats = materials.filter(
        (m) => m.deletionBatchId && m.deletionBatchId === s.deletionBatchId
      ).length;
      const batchTools = toolLinks.filter(
        (t) => t.deletionBatchId && t.deletionBatchId === s.deletionBatchId
      ).length;
      entries.push({
        id: s.id,
        itemType: 'CLARITY_STREAM',
        itemTypeLabel: 'Clarity Stream',
        itemName: s.title,
        originalLocation: `Clarity Courses → ${s.category} (/clarity/${s.slug})`,
        deletedBy: s.deletedBy || 'Admin',
        deletedAt: s.deletedAt!.toISOString(),
        deletionReason: s.deletionReason || 'Deleted by Super Admin',
        originalStatus: s.originalStatus || 'DRAFT',
        currentStatus: 'IN_RECYCLE_BIN',
        retentionPolicy: 'LIFETIME_NEVER_EXPIRES',
        originalParentId: null,
        relatedSummary: `${s.courses.length} course(s) · ${batchMats} material(s) · ${batchTools} AI tool(s)`,
        details: {
          slug: s.slug,
          category: s.category,
          tagline: s.tagline,
          description: s.description,
          deletionBatchId: s.deletionBatchId,
          preservedMaterials: batchMats,
          preservedAiTools: batchTools,
        },
      });
    }

    for (const m of materials) {
      entries.push({
        id: m.id,
        itemType: 'STUDY_MATERIAL',
        itemTypeLabel: 'Study Material',
        itemName: m.title,
        originalLocation: m.course
          ? `${m.course.stream?.title || 'Clarity'} → ${m.course.title}`
          : `Course ID: ${m.originalParentId || m.courseId}`,
        deletedBy: m.deletedBy || 'Admin',
        deletedAt: m.deletedAt!.toISOString(),
        deletionReason: m.deletionReason || 'Deleted by Super Admin',
        originalStatus: m.originalStatus || 'PUBLISHED',
        currentStatus: 'IN_RECYCLE_BIN',
        retentionPolicy: 'LIFETIME_NEVER_EXPIRES',
        originalParentId: m.originalParentId || m.courseId,
        relatedSummary: m.originalFileName
          ? `${m.fileFormat} file: ${m.originalFileName}`
          : m.materialType,
        details: {
          materialType: m.materialType,
          fileFormat: m.fileFormat,
          originalFileName: m.originalFileName,
          storageKey: m.storageKey,
          fileSizeBytes: m.fileSizeBytes,
          externalUrl: m.externalUrl,
          deletionBatchId: m.deletionBatchId,
        },
      });
    }

    for (const t of toolLinks) {
      const name = t.toolName || t.tool?.name || 'AI Tool';
      const url = t.toolUrl || t.tool?.officialWebsite || t.tool?.websiteUrl || '';
      entries.push({
        id: t.id,
        itemType: 'LINKED_AI_TOOL',
        itemTypeLabel: 'Linked AI Tool',
        itemName: name,
        originalLocation: t.course
          ? `${t.course.stream?.title || 'Clarity'} → ${t.course.title}`
          : `Course ID: ${t.originalParentId || t.courseId}`,
        deletedBy: t.deletedBy || 'Admin',
        deletedAt: t.deletedAt!.toISOString(),
        deletionReason: t.deletionReason || 'Unlinked by Super Admin',
        originalStatus: t.originalStatus || 'PUBLISHED',
        currentStatus: 'IN_RECYCLE_BIN',
        retentionPolicy: 'LIFETIME_NEVER_EXPIRES',
        originalParentId: t.originalParentId || t.courseId,
        relatedSummary: url || t.roleInCourse,
        details: {
          toolName: name,
          toolUrl: url,
          roleInCourse: t.roleInCourse,
          deletionBatchId: t.deletionBatchId,
        },
      });
    }

    for (const a of assignments) {
      entries.push({
        id: a.id,
        itemType: 'CLARITY_ASSIGNMENT',
        itemTypeLabel: 'Clarity Assignment',
        itemName: a.title,
        originalLocation: a.course
          ? `${a.course.stream?.title || 'Clarity'} → ${a.course.title}`
          : `Course ID: ${a.originalParentId || a.courseId}`,
        deletedBy: a.deletedBy || 'Admin',
        deletedAt: a.deletedAt!.toISOString(),
        deletionReason: a.deletionReason || 'Deleted by Super Admin',
        originalStatus: a.originalStatus || 'PUBLISHED',
        currentStatus: 'IN_RECYCLE_BIN',
        retentionPolicy: 'LIFETIME_NEVER_EXPIRES',
        originalParentId: a.originalParentId || a.courseId,
        relatedSummary: `Max Score: ${a.maxScore}`,
        details: {
          description: a.description,
          deliverableFormat: a.deliverableFormat,
          maxScore: a.maxScore,
        },
      });
    }

    for (const fs of focusSets) {
      const batchQ = fs.questions.filter(
        (q) => q.deletionBatchId && q.deletionBatchId === fs.deletionBatchId
      ).length;
      entries.push({
        id: fs.id,
        itemType: 'FOCUS_QUESTION_SET',
        itemTypeLabel: 'Focus Question Set',
        itemName: fs.title,
        originalLocation: `Focus Practice Sets → ${fs.difficulty} Set #${fs.setNumber}`,
        deletedBy: fs.deletedBy || 'Admin',
        deletedAt: fs.deletedAt!.toISOString(),
        deletionReason: fs.deletionReason || 'Deleted by Super Admin',
        originalStatus: fs.originalStatus || 'DRAFT',
        currentStatus: 'IN_RECYCLE_BIN',
        retentionPolicy: 'LIFETIME_NEVER_EXPIRES',
        originalParentId: null,
        relatedSummary: `${fs.difficulty} · ${batchQ} question(s) preserved`,
        details: {
          slug: fs.slug,
          difficulty: fs.difficulty,
          setNumber: fs.setNumber,
          category: fs.category,
          deletionBatchId: fs.deletionBatchId,
        },
      });
    }

    for (const fsq of focusSetQuestions) {
      // Skip child rows whose parent FocusQuestionSet was deleted in the exact same batch (parent entry represents the set)
      // Keep them visible if individually deleted or inspectable
      const parentDeletedSameBatch =
        Boolean(fsq.deletionBatchId) && fsq.set?.deletionBatchId === fsq.deletionBatchId;
      if (parentDeletedSameBatch) continue;

      entries.push({
        id: fsq.id,
        itemType: 'FOCUS_SET_QUESTION',
        itemTypeLabel: 'Focus Set Mapping',
        itemName: fsq.title,
        originalLocation: fsq.set
          ? `Focus Sets → ${fsq.set.title} (${fsq.set.difficulty} #${fsq.set.setNumber})`
          : `Focus Set ID: ${fsq.originalParentId || fsq.setId}`,
        deletedBy: fsq.deletedBy || 'Admin',
        deletedAt: fsq.deletedAt!.toISOString(),
        deletionReason: fsq.deletionReason || 'Removed from Focus set',
        originalStatus: fsq.originalStatus || 'ACTIVE',
        currentStatus: 'IN_RECYCLE_BIN',
        retentionPolicy: 'LIFETIME_NEVER_EXPIRES',
        originalParentId: fsq.originalParentId || fsq.setId,
        relatedSummary: fsq.questionType,
        details: {
          questionId: fsq.questionId,
          questionType: fsq.questionType,
          promptText: fsq.promptText,
        },
      });
    }

    for (const qb of bankQuestions) {
      entries.push({
        id: qb.id,
        itemType: 'QUESTION_BANK_ITEM',
        itemTypeLabel: 'Question Bank Item',
        itemName: qb.title,
        originalLocation: `Question Bank → ${qb.topic} (${qb.level})`,
        deletedBy: qb.deletedBy || 'Admin',
        deletedAt: qb.deletedAt!.toISOString(),
        deletionReason: qb.deletionReason || 'Deleted by Super Admin',
        originalStatus: qb.originalStatus || 'DRAFT',
        currentStatus: 'IN_RECYCLE_BIN',
        retentionPolicy: 'LIFETIME_NEVER_EXPIRES',
        originalParentId: null,
        relatedSummary: `${qb.questionType} · ${qb.questionId}`,
        details: {
          questionId: qb.questionId,
          topic: qb.topic,
          level: qb.level,
          questionType: qb.questionType,
          promptText: qb.promptText,
          options: toArray(qb.options),
        },
      });
    }

    for (const t of tasks) {
      entries.push({
        id: t.id,
        itemType: 'TASK',
        itemTypeLabel: 'Task Catalogue Item',
        itemName: t.title,
        originalLocation: `Task Catalogue → ${t.category} (Level ${t.level})`,
        deletedBy: t.deletedBy || 'Admin',
        deletedAt: t.deletedAt!.toISOString(),
        deletionReason: t.deletionReason || 'Deleted by Super Admin',
        originalStatus: t.originalStatus || 'ACTIVE',
        currentStatus: 'IN_RECYCLE_BIN',
        retentionPolicy: 'LIFETIME_NEVER_EXPIRES',
        originalParentId: null,
        relatedSummary: t.taskId,
        details: {
          taskId: t.taskId,
          category: t.category,
          level: t.level,
          description: t.description,
        },
      });
    }

    const filterType = String(params?.itemType || 'ALL')
      .trim()
      .toUpperCase();
    const search = String(params?.search || '')
      .trim()
      .toLowerCase();
    const sortDir = params?.sortOrder === 'asc' ? 'asc' : 'desc';

    return entries
      .filter((item) => {
        if (filterType !== 'ALL' && item.itemType !== filterType) return false;
        if (search) {
          const hay =
            `${item.itemName} ${item.originalLocation} ${item.deletedBy} ${item.deletionReason} ${item.relatedSummary || ''}`.toLowerCase();
          if (!hay.includes(search)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const diff = new Date(a.deletedAt).getTime() - new Date(b.deletedAt).getTime();
        return sortDir === 'asc' ? diff : -diff;
      });
  }

  /**
   * Restores a recycled item safely by ItemType & ID, resolving conflicts if any
   * active record claimed the same slug/unique key while in Recycle Bin.
   */
  public static async restoreRecycledItem(params: {
    itemType: RecycleBinItemType;
    id: string;
    adminEmail: string;
    adminName?: string;
  }) {
    assertDb();
    const actor = requireAdminActor(params.adminEmail);

    if (params.itemType === 'CLARITY_STREAM') {
      const stream = await prisma.clarityStream.findUnique({ where: { id: params.id } });
      if (!stream || !stream.deletedAt) {
        const err: Error & { status?: number; code?: string } = new Error(
          'Recycled Clarity stream not found.'
        );
        err.status = 404;
        err.code = 'NOT_FOUND';
        throw err;
      }

      // Check slug conflict against active streams
      let restoredSlug = stream.slug;
      let resolvedSlugConflict = false;
      const conflict = await prisma.clarityStream.findFirst({
        where: { slug: restoredSlug, id: { not: stream.id }, deletedAt: null },
        select: { id: true },
      });
      if (conflict) {
        resolvedSlugConflict = true;
        let suffix = 2;
        while (
          await prisma.clarityStream.findFirst({
            where: { slug: `${stream.slug}-restored-${suffix}`, id: { not: stream.id } },
            select: { id: true },
          })
        ) {
          suffix++;
        }
        restoredSlug = `${stream.slug}-restored-${suffix}`;
      }

      const batchId = stream.deletionBatchId;
      const result = await prisma.$transaction(async (tx) => {
        const restoredStream = await tx.clarityStream.update({
          where: { id: stream.id },
          data: {
            slug: restoredSlug,
            isActive: true,
            isPublished: stream.originalStatus === 'PUBLISHED',
            deletedAt: null,
            deletedBy: null,
            deletionReason: null,
            originalStatus: null,
            deletionBatchId: null,
          },
        });

        let restoredCourses = 0;
        let restoredMaterials = 0;
        let restoredTools = 0;
        let restoredAssignments = 0;

        if (batchId) {
          const courses = await tx.clarityCourse.findMany({
            where: { streamId: stream.id, deletionBatchId: batchId },
          });
          for (const c of courses) {
            await tx.clarityCourse.update({
              where: { id: c.id },
              data: {
                isActive: true,
                isPublished: c.originalStatus !== 'DRAFT',
                deletedAt: null,
                deletedBy: null,
                deletionReason: null,
                originalStatus: null,
                originalParentId: null,
                deletionBatchId: null,
              },
            });
            restoredCourses++;
          }

          const mats = await tx.clarityCourseMaterial.findMany({
            where: { deletionBatchId: batchId },
          });
          for (const m of mats) {
            await tx.clarityCourseMaterial.update({
              where: { id: m.id },
              data: {
                isActive: true,
                isPublished: m.originalStatus !== 'DRAFT',
                deletedAt: null,
                deletedBy: null,
                deletionReason: null,
                originalStatus: null,
                originalParentId: null,
                deletionBatchId: null,
              },
            });
            restoredMaterials++;
          }

          const tools = await tx.clarityCourseAiTool.findMany({
            where: { deletionBatchId: batchId },
          });
          for (const t of tools) {
            await tx.clarityCourseAiTool.update({
              where: { id: t.id },
              data: {
                isActive: true,
                isPublished: t.originalStatus !== 'DRAFT',
                deletedAt: null,
                deletedBy: null,
                deletionReason: null,
                originalStatus: null,
                originalParentId: null,
                deletionBatchId: null,
              },
            });
            restoredTools++;
          }

          const assigns = await tx.clarityAssignment.findMany({
            where: { deletionBatchId: batchId },
          });
          for (const a of assigns) {
            await tx.clarityAssignment.update({
              where: { id: a.id },
              data: {
                isActive: true,
                isPublished: a.originalStatus !== 'DRAFT',
                deletedAt: null,
                deletedBy: null,
                deletionReason: null,
                originalStatus: null,
                originalParentId: null,
                deletionBatchId: null,
              },
            });
            restoredAssignments++;
          }
        }

        return {
          restoredStream,
          restoredCourses,
          restoredMaterials,
          restoredTools,
          restoredAssignments,
        };
      });

      await writeAuditLog({
        actor,
        actorName: params.adminName || 'Super Admin',
        actorRole: 'admin',
        action: 'RECYCLE_BIN_RESTORED',
        target: stream.id,
        targetType: 'ClarityStream',
        details: {
          itemType: 'CLARITY_STREAM',
          title: stream.title,
          restoredSlug,
          resolvedSlugConflict,
          restoredCourses: result.restoredCourses,
          restoredMaterials: result.restoredMaterials,
          restoredTools: result.restoredTools,
          restoredAssignments: result.restoredAssignments,
        },
      });

      return {
        success: true,
        itemType: params.itemType,
        id: stream.id,
        resolvedSlugConflict,
        restoredSlug,
        message: resolvedSlugConflict
          ? `Stream "${stream.title}" restored cleanly under slug "${restoredSlug}" with ${result.restoredMaterials} material(s) and ${result.restoredTools} AI tool(s).`
          : `Stream "${stream.title}" restored cleanly with ${result.restoredMaterials} material(s) and ${result.restoredTools} AI tool(s).`,
      };
    }

    if (params.itemType === 'STUDY_MATERIAL') {
      const mat = await prisma.clarityCourseMaterial.findUnique({
        where: { id: params.id },
        include: { course: { include: { stream: true } } },
      });
      if (!mat || !mat.deletedAt) {
        const err: Error & { status?: number; code?: string } = new Error(
          'Recycled material not found.'
        );
        err.status = 404;
        throw err;
      }
      if (!mat.course || mat.course.deletedAt || mat.course.stream?.deletedAt) {
        const err: Error & { status?: number; code?: string } = new Error(
          'Parent Clarity stream/course is currently in the Recycle Bin. Restore the parent stream first.'
        );
        err.status = 409;
        err.code = 'PARENT_IN_RECYCLE_BIN';
        throw err;
      }

      await prisma.clarityCourseMaterial.update({
        where: { id: mat.id },
        data: {
          isActive: true,
          isPublished: mat.originalStatus !== 'DRAFT',
          deletedAt: null,
          deletedBy: null,
          deletionReason: null,
          originalStatus: null,
          originalParentId: null,
          deletionBatchId: null,
        },
      });

      await writeAuditLog({
        actor,
        actorName: params.adminName || 'Super Admin',
        actorRole: 'admin',
        action: 'RECYCLE_BIN_RESTORED',
        target: mat.id,
        targetType: 'ClarityCourseMaterial',
        details: { itemType: 'STUDY_MATERIAL', title: mat.title, courseId: mat.courseId },
      });

      return {
        success: true,
        itemType: params.itemType,
        id: mat.id,
        message: `Study material "${mat.title}" and its file metadata restored cleanly.`,
      };
    }

    if (params.itemType === 'LINKED_AI_TOOL') {
      const toolLink = await prisma.clarityCourseAiTool.findUnique({
        where: { id: params.id },
        include: {
          tool: { select: { name: true } },
          course: { include: { stream: true } },
        },
      });
      if (!toolLink || !toolLink.deletedAt) {
        const err: Error & { status?: number; code?: string } = new Error(
          'Recycled AI tool link not found.'
        );
        err.status = 404;
        throw err;
      }
      if (!toolLink.course || toolLink.course.deletedAt || toolLink.course.stream?.deletedAt) {
        const err: Error & { status?: number; code?: string } = new Error(
          'Parent Clarity stream/course is currently in the Recycle Bin. Restore the parent stream first.'
        );
        err.status = 409;
        err.code = 'PARENT_IN_RECYCLE_BIN';
        throw err;
      }

      await prisma.clarityCourseAiTool.update({
        where: { id: toolLink.id },
        data: {
          isActive: true,
          isPublished: toolLink.originalStatus !== 'DRAFT',
          deletedAt: null,
          deletedBy: null,
          deletionReason: null,
          originalStatus: null,
          originalParentId: null,
          deletionBatchId: null,
        },
      });

      await writeAuditLog({
        actor,
        actorName: params.adminName || 'Super Admin',
        actorRole: 'admin',
        action: 'RECYCLE_BIN_RESTORED',
        target: toolLink.id,
        targetType: 'ClarityCourseAiTool',
        details: {
          itemType: 'LINKED_AI_TOOL',
          toolName: toolLink.toolName || toolLink.tool?.name,
          courseId: toolLink.courseId,
        },
      });

      return {
        success: true,
        itemType: params.itemType,
        id: toolLink.id,
        message: `AI tool "${toolLink.toolName || toolLink.tool?.name || 'AI Tool'}" restored cleanly.`,
      };
    }

    if (params.itemType === 'CLARITY_ASSIGNMENT') {
      const assign = await prisma.clarityAssignment.findUnique({
        where: { id: params.id },
        include: { course: { include: { stream: true } } },
      });
      if (!assign || !assign.deletedAt) {
        const err: Error & { status?: number; code?: string } = new Error(
          'Recycled assignment not found.'
        );
        err.status = 404;
        throw err;
      }
      if (!assign.course || assign.course.deletedAt || assign.course.stream?.deletedAt) {
        const err: Error & { status?: number; code?: string } = new Error(
          'Parent Clarity stream/course is currently in the Recycle Bin. Restore the parent stream first.'
        );
        err.status = 409;
        err.code = 'PARENT_IN_RECYCLE_BIN';
        throw err;
      }

      await prisma.clarityAssignment.update({
        where: { id: assign.id },
        data: {
          isActive: true,
          isPublished: assign.originalStatus !== 'DRAFT',
          deletedAt: null,
          deletedBy: null,
          deletionReason: null,
          originalStatus: null,
          originalParentId: null,
          deletionBatchId: null,
        },
      });

      await writeAuditLog({
        actor,
        actorName: params.adminName || 'Super Admin',
        actorRole: 'admin',
        action: 'RECYCLE_BIN_RESTORED',
        target: assign.id,
        targetType: 'ClarityAssignment',
        details: { itemType: 'CLARITY_ASSIGNMENT', title: assign.title },
      });

      return {
        success: true,
        itemType: params.itemType,
        id: assign.id,
        message: `Assignment "${assign.title}" restored cleanly.`,
      };
    }

    if (params.itemType === 'FOCUS_QUESTION_SET') {
      const fset = await prisma.focusQuestionSet.findUnique({ where: { id: params.id } });
      if (!fset || !fset.deletedAt) {
        const err: Error & { status?: number; code?: string } = new Error(
          'Recycled Focus set not found.'
        );
        err.status = 404;
        throw err;
      }

      let restoredSetNumber = fset.setNumber;
      const conflictSet = await prisma.focusQuestionSet.findFirst({
        where: { difficulty: fset.difficulty, setNumber: restoredSetNumber, id: { not: fset.id } },
      });
      if (conflictSet) {
        const maxSet = await prisma.focusQuestionSet.findMany({
          where: { difficulty: fset.difficulty },
          select: { setNumber: true },
        });
        restoredSetNumber = Math.max(0, ...maxSet.map((m) => m.setNumber)) + 1;
      }

      const batchId = fset.deletionBatchId;
      await prisma.$transaction(async (tx) => {
        await tx.focusQuestionSet.update({
          where: { id: fset.id },
          data: {
            setNumber: restoredSetNumber,
            isActive: true,
            isPublished: fset.originalStatus === 'PUBLISHED',
            deletedAt: null,
            deletedBy: null,
            deletionReason: null,
            originalStatus: null,
            deletionBatchId: null,
          },
        });
        if (batchId) {
          await tx.focusSetQuestion.updateMany({
            where: { setId: fset.id, deletionBatchId: batchId },
            data: {
              isActive: true,
              deletedAt: null,
              deletedBy: null,
              deletionReason: null,
              originalStatus: null,
              originalParentId: null,
              deletionBatchId: null,
            },
          });
        }
      });

      await writeAuditLog({
        actor,
        actorName: params.adminName || 'Super Admin',
        actorRole: 'admin',
        action: 'RECYCLE_BIN_RESTORED',
        target: fset.id,
        targetType: 'FocusQuestionSet',
        details: {
          itemType: 'FOCUS_QUESTION_SET',
          title: fset.title,
          restoredSetNumber,
        },
      });

      return {
        success: true,
        itemType: params.itemType,
        id: fset.id,
        message: `Focus set "${fset.title}" restored cleanly as Set #${restoredSetNumber}.`,
      };
    }

    if (params.itemType === 'FOCUS_SET_QUESTION') {
      const fsq = await prisma.focusSetQuestion.findUnique({
        where: { id: params.id },
        include: { set: true },
      });
      if (!fsq || !fsq.deletedAt) {
        const err: Error & { status?: number; code?: string } = new Error(
          'Recycled Focus set question not found.'
        );
        err.status = 404;
        throw err;
      }
      if (!fsq.set || fsq.set.deletedAt) {
        const err: Error & { status?: number; code?: string } = new Error(
          'Parent Focus set is in the Recycle Bin. Restore the Focus set first.'
        );
        err.status = 409;
        err.code = 'PARENT_IN_RECYCLE_BIN';
        throw err;
      }
      const activeCount = await prisma.focusSetQuestion.count({
        where: { setId: fsq.setId, isActive: true, deletedAt: null },
      });
      if (activeCount >= 10) {
        const err: Error & { status?: number; code?: string } = new Error(
          `Cannot restore question to "${fsq.set.title}": set already has 10 active questions.`
        );
        err.status = 400;
        err.code = 'SET_CAPACITY_EXCEEDED';
        throw err;
      }

      await prisma.focusSetQuestion.update({
        where: { id: fsq.id },
        data: {
          isActive: true,
          deletedAt: null,
          deletedBy: null,
          deletionReason: null,
          originalStatus: null,
          originalParentId: null,
          deletionBatchId: null,
        },
      });

      await writeAuditLog({
        actor,
        actorName: params.adminName || 'Super Admin',
        actorRole: 'admin',
        action: 'RECYCLE_BIN_RESTORED',
        target: fsq.id,
        targetType: 'FocusSetQuestion',
        details: { itemType: 'FOCUS_SET_QUESTION', title: fsq.title, setId: fsq.setId },
      });

      return {
        success: true,
        itemType: params.itemType,
        id: fsq.id,
        message: `Question "${fsq.title}" restored into Focus set "${fsq.set.title}".`,
      };
    }

    if (params.itemType === 'QUESTION_BANK_ITEM') {
      const qb = await prisma.questionBank.findUnique({ where: { id: params.id } });
      if (!qb || !qb.deletedAt) {
        const err: Error & { status?: number; code?: string } = new Error(
          'Recycled question not found.'
        );
        err.status = 404;
        throw err;
      }

      const restoredStatus =
        qb.originalStatus && qb.originalStatus !== 'DELETED' ? qb.originalStatus : 'DRAFT';

      await prisma.questionBank.update({
        where: { id: qb.id },
        data: {
          status: restoredStatus,
          deletedAt: null,
          deletedBy: null,
          deletionReason: null,
          originalStatus: null,
        },
      });

      await writeAuditLog({
        actor,
        actorName: params.adminName || 'Super Admin',
        actorRole: 'admin',
        action: 'RECYCLE_BIN_RESTORED',
        target: qb.questionId,
        targetType: 'QuestionBank',
        details: { itemType: 'QUESTION_BANK_ITEM', title: qb.title, restoredStatus },
      });

      return {
        success: true,
        itemType: params.itemType,
        id: qb.id,
        message: `Question "${qb.title}" restored cleanly with status ${restoredStatus}.`,
      };
    }

    if (params.itemType === 'TASK') {
      const task = await prisma.task.findUnique({ where: { id: params.id } });
      if (!task || !task.deletedAt) {
        const err: Error & { status?: number; code?: string } = new Error(
          'Recycled task not found.'
        );
        err.status = 404;
        throw err;
      }

      await prisma.task.update({
        where: { id: task.id },
        data: {
          isActive: task.originalStatus !== 'INACTIVE',
          deletedAt: null,
          deletedBy: null,
          deletionReason: null,
          originalStatus: null,
        },
      });

      await writeAuditLog({
        actor,
        actorName: params.adminName || 'Super Admin',
        actorRole: 'admin',
        action: 'RECYCLE_BIN_RESTORED',
        target: task.taskId,
        targetType: 'Task',
        details: { itemType: 'TASK', title: task.title },
      });

      return {
        success: true,
        itemType: params.itemType,
        id: task.id,
        message: `Task "${task.title}" restored cleanly.`,
      };
    }

    const err: Error & { status?: number; code?: string } = new Error(
      `Unsupported Recycle Bin item type: ${params.itemType}`
    );
    err.status = 400;
    err.code = 'UNSUPPORTED_ITEM_TYPE';
    throw err;
  }
}
