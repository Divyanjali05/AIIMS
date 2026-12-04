/**
 * seedClarityStreams.ts
 * ============================================================================
 * Idempotent, non-destructive backfill script for the AIIMS Clarity
 * Stream-Based Course Learning Platform:
 *
 *  1. Upserts the 3 canonical Clarity Streams (AI & Machine Learning,
 *     Cybersecurity & AI Defense, Internet of Things & Edge AI), each with
 *     1 published Course and 3 independent LearningLevels (Beginner,
 *     Intermediate, Advanced).
 *  2. Maps the 30 existing APPROVED Clarity QuestionBank questions
 *     (Understanding -> Beginner, Workflow -> Intermediate, AI Agents -> Advanced)
 *     into clarity_level_questions for the AI & Machine Learning course without
 *     duplicating or altering question_bank records.
 *  3. Links relevant existing active AiTool rows from ai_tools via
 *     clarity_course_ai_tools without duplicating ai_tools records.
 *  4. Creates ZERO dummy materials, quizzes, assignments, or fabricated questions.
 * ============================================================================
 */
import { prisma, connectDatabase, disconnectDatabase } from '../config/prisma';

const STREAM_DEFINITIONS = [
  {
    slug: 'ai-ml',
    title: 'AI & Machine Learning',
    tagline: 'Prompt craft, structured workflows & autonomous agent architecture',
    description:
      'Build conceptual clarity across foundational prompt engineering, multi-step AI orchestration workflows, and guardrail-driven autonomous agents.',
    category: 'Artificial Intelligence',
    iconKey: 'brain',
    accentColor: '#2563eb',
    sortOrder: 1,
    course: {
      slug: 'ai-prompt-workflows-agents',
      title: 'Prompt Engineering, Workflows & Autonomous AI Agents',
      subtitle: 'Master AI foundations from precision prompting to safe agentic execution',
      description:
        'A three-level conceptual course combining structured study resources, curated ecosystem AI tools, optional comprehension quizzes, and 30 real-world prompt engineering challenges.',
      estimatedHours: 8,
      levels: [
        {
          slug: 'beginner',
          levelNumber: 1,
          title: 'Beginner',
          subtitle: 'Foundational Prompt Understanding',
          description:
            'Master tone calibration, negative constraints, structured outputs, and explicit context boundaries to minimize AI hallucinations.',
          difficulty: 'Easy',
          legacyTopic: 'Understanding',
          sortOrder: 1,
        },
        {
          slug: 'intermediate',
          levelNumber: 2,
          title: 'Intermediate',
          subtitle: 'AI Workflow Orchestration',
          description:
            'Design repeatable multi-stage reasoning pipelines, schema enforcement checks, and human-in-the-loop verification gates.',
          difficulty: 'Medium',
          legacyTopic: 'Workflow',
          sortOrder: 2,
        },
        {
          slug: 'advanced',
          levelNumber: 3,
          title: 'Advanced',
          subtitle: 'Autonomous AI Agents',
          description:
            'Architect autonomous planning loops, strict stopping conditions, tool whitelists, and sandbox verification boundaries.',
          difficulty: 'Hard',
          legacyTopic: 'AI Agents',
          sortOrder: 3,
        },
      ],
      aiTools: [
        {
          toolId: 'tool-chatgpt',
          roleInCourse: 'Core Reasoning & Prompt Testing',
          usageNotes:
            'Practice structured prompting, JSON schema outputs, and persona calibration.',
        },
        {
          toolId: 'tool-claude',
          roleInCourse: 'Long-Context & Safety Verification',
          usageNotes:
            'Evaluate long-document extraction, instruction following, and edge-case critique.',
        },
        {
          toolId: 'tool-cursor',
          roleInCourse: 'Agentic Code & Workflow Lab',
          usageNotes:
            'Inspect multi-file context selection and constrained tool execution workflows.',
        },
        {
          toolId: 'tool-perplexity',
          roleInCourse: 'Grounded Citation Research',
          usageNotes: 'Compare ungrounded model generation against citation-backed RAG retrieval.',
        },
        {
          toolId: 'tool-gemini-pro',
          roleInCourse: 'Multimodal & Long-Context Analysis',
          usageNotes: 'Analyze architectural diagrams, long PDFs, and multi-modal inputs cleanly.',
        },
        {
          toolId: 'tool-deepseek',
          roleInCourse: 'Cost-Efficient Chain Reasoning',
          usageNotes: 'Benchmark structured step-by-step reasoning and deterministic formatting.',
        },
      ],
    },
  },
  {
    slug: 'cybersecurity',
    title: 'Cybersecurity & AI Defense',
    tagline: 'Threat modeling, prompt injection defense & AI governance',
    description:
      'Understand threat vectors in modern AI deployments, defensive architecture patterns, audit compliance, and secure prompting practices.',
    category: 'Security & Governance',
    iconKey: 'shield',
    accentColor: '#4f46e5',
    sortOrder: 2,
    course: {
      slug: 'ai-security-threat-modeling',
      title: 'AI Security, Threat Modeling & Safe Systems',
      subtitle: 'Conceptual foundations for defending AI applications and data pipelines',
      description:
        'Explore threat modeling frameworks, security checklists, and defensive governance workflows curated by AIIMS instructors.',
      estimatedHours: 6,
      levels: [
        {
          slug: 'beginner',
          levelNumber: 1,
          title: 'Beginner',
          subtitle: 'AI Threat & Privacy Fundamentals',
          description:
            'Core security concepts covering data leakage, PII sanitization, and trust boundaries.',
          difficulty: 'Easy',
          legacyTopic: null,
          sortOrder: 1,
        },
        {
          slug: 'intermediate',
          levelNumber: 2,
          title: 'Intermediate',
          subtitle: 'Prompt Injection & Defense Patterns',
          description:
            'Indirect injection isolation, input validation pipelines, and least-privilege tool scoping.',
          difficulty: 'Medium',
          legacyTopic: null,
          sortOrder: 2,
        },
        {
          slug: 'advanced',
          levelNumber: 3,
          title: 'Advanced',
          subtitle: 'Red-Teaming & Compliance Auditing',
          description:
            'Systemic adversarial testing, audit logging architectures, and automated policy guardrails.',
          difficulty: 'Hard',
          legacyTopic: null,
          sortOrder: 3,
        },
      ],
      aiTools: [
        {
          toolId: 'tool-claude',
          roleInCourse: 'Policy & Threat Review Assistant',
          usageNotes: 'Draft threat models and evaluate defensive policy constraints.',
        },
        {
          toolId: 'tool-cody',
          roleInCourse: 'Codebase Security Auditing',
          usageNotes: 'Trace authentication, RBAC, and validation boundaries across repositories.',
        },
        {
          toolId: 'tool-openlaw',
          roleInCourse: 'Governance & Compliance Templates',
          usageNotes: 'Review standard regulatory and AI disclosure compliance structures.',
        },
        {
          toolId: 'tool-perplexity',
          roleInCourse: 'CVE & Advisory Lookup',
          usageNotes: 'Verify current security advisories and OWASP LLM Top 10 references.',
        },
      ],
    },
  },
  {
    slug: 'iot',
    title: 'Internet of Things (IoT) & Edge AI',
    tagline: 'Sensor telemetry, embedded hardware specs & edge intelligence',
    description:
      'Study hardware specifications, microcontroller compute constraints, telemetry pipelines, and lightweight edge AI architectures.',
    category: 'Edge & Hardware',
    iconKey: 'cpu',
    accentColor: '#0284c7',
    sortOrder: 3,
    course: {
      slug: 'edge-intelligence-sensors',
      title: 'Edge Intelligence, Sensors & Connected Systems',
      subtitle: 'Hardware specifications, device telemetry, and on-device inference concepts',
      description:
        'Connect physical sensor hardware profiles with reliable edge telemetry and lightweight inference architecture.',
      estimatedHours: 6,
      levels: [
        {
          slug: 'beginner',
          levelNumber: 1,
          title: 'Beginner',
          subtitle: 'Embedded Systems & Sensor Basics',
          description:
            'Understand microcontroller architectures, power budgets, protocols, and sensor sampling.',
          difficulty: 'Easy',
          legacyTopic: null,
          sortOrder: 1,
        },
        {
          slug: 'intermediate',
          levelNumber: 2,
          title: 'Intermediate',
          subtitle: 'MQTT Telemetry & Gateway Pipelines',
          description:
            'Design fault-tolerant edge-to-cloud ingestion, buffering, and device OTA patterns.',
          difficulty: 'Medium',
          legacyTopic: null,
          sortOrder: 2,
        },
        {
          slug: 'advanced',
          levelNumber: 3,
          title: 'Advanced',
          subtitle: 'TinyML & Edge Inference Optimization',
          description:
            'Quantization trade-offs, hardware accelerator sizing, and offline anomaly detection.',
          difficulty: 'Hard',
          legacyTopic: null,
          sortOrder: 3,
        },
      ],
      aiTools: [
        {
          toolId: 'tool-deepseek',
          roleInCourse: 'Embedded Firmware Reasoning',
          usageNotes: 'Analyze C/C++ telemetry buffers and deterministic hardware state machines.',
        },
        {
          toolId: 'tool-aider',
          roleInCourse: 'Edge Pipeline CLI Assistant',
          usageNotes: 'Maintain structured gateway scripts and hardware configuration manifests.',
        },
        {
          toolId: 'tool-gemini-pro',
          roleInCourse: 'Datasheet & Schematic Synthesis',
          usageNotes: 'Cross-reference pinouts, voltage tolerances, and datasheet specifications.',
        },
      ],
    },
  },
] as const;

export async function runClarityStreamsSeed(): Promise<void> {
  let mappedQuestionsCount = 0;
  let linkedToolsCount = 0;

  for (const streamDef of STREAM_DEFINITIONS) {
    const stream = await prisma.clarityStream.upsert({
      where: { slug: streamDef.slug },
      update: {
        title: streamDef.title,
        tagline: streamDef.tagline,
        description: streamDef.description,
        category: streamDef.category,
        iconKey: streamDef.iconKey,
        accentColor: streamDef.accentColor,
        sortOrder: streamDef.sortOrder,
        isPublished: true,
        isActive: true,
      },
      create: {
        slug: streamDef.slug,
        title: streamDef.title,
        tagline: streamDef.tagline,
        description: streamDef.description,
        category: streamDef.category,
        iconKey: streamDef.iconKey,
        accentColor: streamDef.accentColor,
        sortOrder: streamDef.sortOrder,
        isPublished: true,
        isActive: true,
      },
    });

    const courseDef = streamDef.course;
    const course = await prisma.clarityCourse.upsert({
      where: {
        streamId_slug: {
          streamId: stream.id,
          slug: courseDef.slug,
        },
      },
      update: {
        title: courseDef.title,
        subtitle: courseDef.subtitle,
        description: courseDef.description,
        estimatedHours: courseDef.estimatedHours,
        sortOrder: 1,
        isPublished: true,
        isActive: true,
      },
      create: {
        streamId: stream.id,
        slug: courseDef.slug,
        title: courseDef.title,
        subtitle: courseDef.subtitle,
        description: courseDef.description,
        estimatedHours: courseDef.estimatedHours,
        sortOrder: 1,
        isPublished: true,
        isActive: true,
      },
    });

    for (const lvlDef of courseDef.levels) {
      const level = await prisma.clarityLearningLevel.upsert({
        where: {
          courseId_slug: {
            courseId: course.id,
            slug: lvlDef.slug,
          },
        },
        update: {
          levelNumber: lvlDef.levelNumber,
          title: lvlDef.title,
          subtitle: lvlDef.subtitle,
          description: lvlDef.description,
          difficulty: lvlDef.difficulty,
          legacyTopic: lvlDef.legacyTopic,
          sortOrder: lvlDef.sortOrder,
          isPublished: true,
          isActive: true,
        },
        create: {
          courseId: course.id,
          slug: lvlDef.slug,
          levelNumber: lvlDef.levelNumber,
          title: lvlDef.title,
          subtitle: lvlDef.subtitle,
          description: lvlDef.description,
          difficulty: lvlDef.difficulty,
          legacyTopic: lvlDef.legacyTopic,
          sortOrder: lvlDef.sortOrder,
          isPublished: true,
          isActive: true,
        },
      });

      if (lvlDef.legacyTopic) {
        const existingQuestions = await prisma.questionBank.findMany({
          where: {
            topic: lvlDef.legacyTopic,
            status: { in: ['APPROVED', 'ACTIVE'] },
          },
          select: { questionId: true },
          orderBy: { questionId: 'asc' },
        });

        for (let i = 0; i < existingQuestions.length; i++) {
          const q = existingQuestions[i];
          await prisma.clarityLevelQuestion.upsert({
            where: {
              levelId_questionId: {
                levelId: level.id,
                questionId: q.questionId,
              },
            },
            update: { sortOrder: i + 1 },
            create: {
              levelId: level.id,
              questionId: q.questionId,
              sortOrder: i + 1,
              mappedBy: 'SYSTEM_BACKFILL',
            },
          });
          mappedQuestionsCount++;
        }
      }
    }

    // Link only real verified AI tools that currently exist in ai_tools
    const requestedToolIds = courseDef.aiTools.map((t) => t.toolId);
    const existingTools = await prisma.aiTool.findMany({
      where: { id: { in: requestedToolIds }, activeStatus: true },
      select: { id: true },
    });
    const validToolSet = new Set(existingTools.map((t) => t.id));

    for (let idx = 0; idx < courseDef.aiTools.length; idx++) {
      const toolLink = courseDef.aiTools[idx];
      if (!validToolSet.has(toolLink.toolId)) continue;
      await prisma.clarityCourseAiTool.upsert({
        where: {
          courseId_toolId: {
            courseId: course.id,
            toolId: toolLink.toolId,
          },
        },
        update: {
          roleInCourse: toolLink.roleInCourse,
          usageNotes: toolLink.usageNotes,
          sortOrder: idx + 1,
          isPublished: true,
        },
        create: {
          courseId: course.id,
          toolId: toolLink.toolId,
          roleInCourse: toolLink.roleInCourse,
          usageNotes: toolLink.usageNotes,
          sortOrder: idx + 1,
          isPublished: true,
        },
      });
      linkedToolsCount++;
    }
  }

  console.log(
    `[ClaritySeed] Streams synced idempotently. Mapped questions: ${mappedQuestionsCount}, Linked AI tools: ${linkedToolsCount}.`
  );
}

if (require.main === module) {
  (async () => {
    try {
      await connectDatabase();
      await runClarityStreamsSeed();
    } catch (err) {
      console.error('[ClaritySeed] Failed:', err);
      process.exitCode = 1;
    } finally {
      await disconnectDatabase();
    }
  })();
}
