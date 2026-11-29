/**
 * domainExplorer.service.ts
 * ============================================================================
 * AIIMS Level 3 Domain Tool Explorer Service
 *
 * Defines 10 canonical AI domains with verified official tools, learning tracks,
 * and real-world application guidance:
 *  1. Software Engineering & Architecture
 *  2. Data Science & Machine Learning
 *  3. UI/UX Design & Creative Media
 *  4. Business & Financial Modeling
 *  5. Scientific Research & Academic Discovery
 *  6. Marketing, Copywriting & Content
 *  7. Project Management & Productivity
 *  8. Cybersecurity & Cloud Infrastructure
 *  9. Healthcare & Medical Diagnostics
 * 10. Legal, Governance & Compliance
 * ============================================================================
 */

export interface DomainExplorerItem {
  id: string;
  name: string;
  icon: string;
  description: string;
  keyWorkflows: string[];
  learningTrackLevel: string;
  topTools: Array<{
    name: string;
    provider: string;
    officialUrl: string;
    pricingType: string;
    freeTier: boolean;
    primaryUseCase: string;
  }>;
}

export class DomainExplorerService {
  private static domains: DomainExplorerItem[] = [
    {
      id: 'software-engineering',
      name: 'Software Engineering & Architecture',
      icon: 'Code2',
      description:
        'Agentic coding, multi-file refactoring, code review, automated testing, and cloud infrastructure deployment.',
      keyWorkflows: [
        'Multi-file codebase indexing and semantic search',
        'Automated test suite generation (Jest, Vitest, Pytest)',
        'CI/CD pipeline configuration and error recovery',
        'Database migration and schema optimization',
      ],
      learningTrackLevel: 'Level 1 to Level 3',
      topTools: [
        {
          name: 'Claude 3.5 Sonnet',
          provider: 'Anthropic',
          officialUrl: 'https://claude.ai',
          pricingType: 'Freemium',
          freeTier: true,
          primaryUseCase: 'Complex software architecture reasoning and multi-step refactoring',
        },
        {
          name: 'GitHub Copilot',
          provider: 'GitHub / Microsoft',
          officialUrl: 'https://github.com/features/copilot',
          pricingType: 'Paid ($10/mo, Free for Students)',
          freeTier: true,
          primaryUseCase: 'In-IDE autocompletion, inline code fixes, and unit test generation',
        },
        {
          name: 'Cursor',
          provider: 'Anysphere',
          officialUrl: 'https://cursor.com',
          pricingType: 'Freemium',
          freeTier: true,
          primaryUseCase: 'Agentic code editor with multi-file composer and terminal debugging',
        },
      ],
    },
    {
      id: 'data-science',
      name: 'Data Science & Machine Learning',
      icon: 'BarChart3',
      description:
        'Exploratory data analysis, predictive modeling, data visualization, statistical testing, and ML pipeline design.',
      keyWorkflows: [
        'CSV/Parquet ingestion and automated data cleaning',
        'Feature engineering and importance analysis',
        'Interactive Python notebook sandbox execution',
        'Automated chart rendering (Matplotlib, Seaborn)',
      ],
      learningTrackLevel: 'Level 2 & Level 3',
      topTools: [
        {
          name: 'ChatGPT (Advanced Data Analysis)',
          provider: 'OpenAI',
          officialUrl: 'https://chatgpt.com',
          pricingType: 'Freemium',
          freeTier: true,
          primaryUseCase:
            'In-sandbox Python execution for statistical analysis and data transformation',
        },
        {
          name: 'Julius AI',
          provider: 'Julius',
          officialUrl: 'https://julius.ai',
          pricingType: 'Freemium',
          freeTier: true,
          primaryUseCase: 'Natural language dataset querying and publication-ready charting',
        },
      ],
    },
    {
      id: 'ui-ux-design',
      name: 'UI/UX Design & Creative Media',
      icon: 'Palette',
      description:
        'Generative design systems, responsive wireframing, high-fidelity prototypes, asset generation, and accessibility testing.',
      keyWorkflows: [
        'Design token generation and CSS variable theming',
        'Figma to production React component synthesis',
        'Microcopy tone calibration and internationalization',
        'WCAG AA/AAA automated contrast compliance auditing',
      ],
      learningTrackLevel: 'Level 1 & Level 2',
      topTools: [
        {
          name: 'v0 by Vercel',
          provider: 'Vercel',
          officialUrl: 'https://v0.dev',
          pricingType: 'Freemium',
          freeTier: true,
          primaryUseCase: 'Natural language prompt to Tailwind/React UI component generation',
        },
        {
          name: 'Midjourney',
          provider: 'Midjourney',
          officialUrl: 'https://midjourney.com',
          pricingType: 'Paid ($10/mo)',
          freeTier: false,
          primaryUseCase: 'High-resolution photorealistic imagery and concept art generation',
        },
      ],
    },
    {
      id: 'business-financial',
      name: 'Business & Financial Modeling',
      icon: 'TrendingUp',
      description:
        'Unit economics forecasting, DCF modeling, market size estimation, competitive analysis, and investor memo drafting.',
      keyWorkflows: [
        'Spreadsheet financial projection modeling',
        'CAC/LTV and cohort churn simulation',
        'Competitor matrix and feature gap analysis',
        'Pitch deck narrative and valuation framing',
      ],
      learningTrackLevel: 'Level 1 & Level 2',
      topTools: [
        {
          name: 'Claude 3.5 Sonnet',
          provider: 'Anthropic',
          officialUrl: 'https://claude.ai',
          pricingType: 'Freemium',
          freeTier: true,
          primaryUseCase: 'Nuanced financial reasoning and strategic memo writing',
        },
        {
          name: 'Finchat.io',
          provider: 'Finchat',
          officialUrl: 'https://finchat.io',
          pricingType: 'Freemium',
          freeTier: true,
          primaryUseCase: 'SEC 10-K/10-Q filing analysis and public equities benchmarking',
        },
      ],
    },
    {
      id: 'scientific-research',
      name: 'Scientific Research & Academic Discovery',
      icon: 'BookOpen',
      description:
        'Literature review, arXiv paper synthesis, hypothesis generation, citation network mapping, and protocol design.',
      keyWorkflows: [
        'Systematic literature search and citation extraction',
        'Comparative table generation of clinical/technical trials',
        'LaTeX mathematical formulation and proof validation',
        'Multi-paper cross-validation and counter-evidence lookup',
      ],
      learningTrackLevel: 'Level 2 & Level 3',
      topTools: [
        {
          name: 'Perplexity AI',
          provider: 'Perplexity',
          officialUrl: 'https://www.perplexity.ai',
          pricingType: 'Freemium',
          freeTier: true,
          primaryUseCase:
            'Real-time citation-backed academic synthesis with verifiable source links',
        },
        {
          name: 'Consensus',
          provider: 'Consensus NLP',
          officialUrl: 'https://consensus.app',
          pricingType: 'Freemium',
          freeTier: true,
          primaryUseCase: 'Evidence-based scientific paper consensus engine',
        },
      ],
    },
    {
      id: 'marketing-content',
      name: 'Marketing, Copywriting & Content',
      icon: 'Megaphone',
      description:
        'SEO strategy, conversion rate optimization copy, multi-channel campaign planning, and audience persona adaptation.',
      keyWorkflows: [
        'High-converting landing page headline formulation',
        'SEO keyword clustering and search intent mapping',
        'Email nurture sequence generation with A/B variants',
        'Brand voice consistency enforcement across channels',
      ],
      learningTrackLevel: 'Level 1',
      topTools: [
        {
          name: 'ChatGPT Plus',
          provider: 'OpenAI',
          officialUrl: 'https://chatgpt.com',
          pricingType: 'Freemium',
          freeTier: true,
          primaryUseCase: 'Creative ideation, long-form articles, and social media copy',
        },
        {
          name: 'Jasper AI',
          provider: 'Jasper',
          officialUrl: 'https://jasper.ai',
          pricingType: 'Paid ($39/mo)',
          freeTier: false,
          primaryUseCase: 'Enterprise brand voice management and multi-channel campaign workflows',
        },
      ],
    },
    {
      id: 'project-management',
      name: 'Project Management & Productivity',
      icon: 'CheckSquare',
      description:
        'Agile sprint planning, requirement traceability, meeting transcript action items, and task prioritization.',
      keyWorkflows: [
        'User story and acceptance criteria generation',
        'Meeting notes summarization with owner assignment',
        'Risk matrix and blocker mitigation planning',
        'Cross-functional status report drafting',
      ],
      learningTrackLevel: 'Level 1 & Level 2',
      topTools: [
        {
          name: 'Notion AI',
          provider: 'Notion Labs',
          officialUrl: 'https://notion.so',
          pricingType: 'Paid ($10/mo add-on)',
          freeTier: false,
          primaryUseCase: 'Integrated workspace search, document drafting, and task management',
        },
        {
          name: 'Otter.ai',
          provider: 'Otter',
          officialUrl: 'https://otter.ai',
          pricingType: 'Freemium',
          freeTier: true,
          primaryUseCase:
            'Automated meeting transcription, speaker identification, and action items',
        },
      ],
    },
    {
      id: 'cybersecurity-cloud',
      name: 'Cybersecurity & Cloud Infrastructure',
      icon: 'Shield',
      description:
        'Vulnerability triage, threat modeling, cloud IAM policy auditing, incident response playbooks, and log analysis.',
      keyWorkflows: [
        'Static code vulnerability analysis (SAST)',
        'AWS/GCP IAM least-privilege policy generation',
        'SIEM log pattern extraction and incident triaging',
        'Threat modeling using STRIDE / MITRE ATT&CK',
      ],
      learningTrackLevel: 'Level 3',
      topTools: [
        {
          name: 'Claude 3.5 Sonnet',
          provider: 'Anthropic',
          officialUrl: 'https://claude.ai',
          pricingType: 'Freemium',
          freeTier: true,
          primaryUseCase: 'Complex security architecture review and IAM policy validation',
        },
        {
          name: 'Microsoft Security Copilot',
          provider: 'Microsoft',
          officialUrl:
            'https://www.microsoft.com/en-us/security/business/ai-machine-learning/microsoft-security-copilot',
          pricingType: 'Enterprise SCU',
          freeTier: false,
          primaryUseCase:
            'Enterprise threat intelligence, Defender telemetry, and rapid incident response',
        },
      ],
    },
    {
      id: 'healthcare-medical',
      name: 'Healthcare & Medical Diagnostics',
      icon: 'Activity',
      description:
        'Clinical documentation, medical research synthesis, patient communication simplification, and trial protocol drafting.',
      keyWorkflows: [
        'Clinical trial eligibility criteria structuring',
        'Patient education material translation to plain language',
        'Medical literature summarization (PubMed grounding)',
        'HIPAA-compliant de-identified data processing',
      ],
      learningTrackLevel: 'Level 2 & Level 3',
      topTools: [
        {
          name: 'Google Med-Gemini',
          provider: 'Google',
          officialUrl: 'https://research.google/teams/applied-science/health/',
          pricingType: 'Research / Enterprise',
          freeTier: false,
          primaryUseCase:
            'Specialized clinical reasoning, medical imaging analysis, and EHR summarization',
        },
        {
          name: 'Ambience Healthcare',
          provider: 'Ambience',
          officialUrl: 'https://ambiencehealthcare.com',
          pricingType: 'Enterprise',
          freeTier: false,
          primaryUseCase: 'AI medical scribe and automated clinician documentation',
        },
      ],
    },
    {
      id: 'legal-governance',
      name: 'Legal, Governance & Compliance',
      icon: 'Scale',
      description:
        'Contract clause extraction, compliance auditing (GDPR, SOC2, HIPAA), legal research, and policy gap identification.',
      keyWorkflows: [
        'Master Services Agreement (MSA) clause comparison',
        'Data processing agreement (DPA) GDPR gap analysis',
        'Terms of service and privacy policy drafting',
        'Regulatory change tracking and compliance checklist generation',
      ],
      learningTrackLevel: 'Level 2 & Level 3',
      topTools: [
        {
          name: 'Harvey AI',
          provider: 'Harvey',
          officialUrl: 'https://www.harvey.ai',
          pricingType: 'Enterprise',
          freeTier: false,
          primaryUseCase: 'Contract analysis, legal due diligence, and regulatory compliance',
        },
        {
          name: 'Robin AI',
          provider: 'Robin AI',
          officialUrl: 'https://www.robinai.com',
          pricingType: 'Freemium',
          freeTier: true,
          primaryUseCase: 'Legal contract review, clause suggestion, and negotiation assistant',
        },
      ],
    },
  ];

  public static getDomains(): DomainExplorerItem[] {
    return this.domains;
  }

  public static getDomainById(id: string): DomainExplorerItem | undefined {
    return this.domains.find((d) => d.id === id || d.name.toLowerCase().includes(id.toLowerCase()));
  }
}
