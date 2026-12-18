import {
  AITool,
  TaskCategory,
  MarketTier,
  CanonicalDomainId,
  CANONICAL_DOMAIN_IDS,
  DOMAIN_SPEC_ALIASES,
  MARKET_TIER_CONFIG,
} from '../../types';

export interface DomainCard {
  id: string;
  title: string;
  description: string;
  category: TaskCategory;
  keyCapabilities: string[];
  subdomains: string[];
  targetAudience: 'student' | 'entrepreneur' | 'both';
  icon: string;
  tools?: Array<{
    id: string;
    name: string;
    provider: string;
    description: string;
    capabilities: string[];
    officialWebsite: string;
    pricingSummary: string;
    pricingType: string;
    freeTierAvailable: boolean;
    skillLevel?: string;
    marketTier?: MarketTier;
    pricingSourceUrl?: string;
    pricingVerifiedAt?: string;
    lastVerifiedAt?: string;
  }>;
  totalTools?: number;
  hasFreeTier?: boolean;
}

export interface DomainTaxonomyNode {
  domain: string;
  subdomains: string[];
  tasks: string[];
  capabilities: string[];
  categoryMapping: TaskCategory;
  keywords: string[];
}

/**
 * Domain Taxonomy Service — Vast Multi-Domain AI Ecosystem Taxonomy
 * Covers 35+ major domains, 100+ subdomains, and 300+ tasks.
 * Extensible: Allows dynamic domain discovery and sub-taxonomies without code changes.
 */
export class DomainTaxonomyService {
  private static taxonomy: DomainTaxonomyNode[] = [
    {
      domain: 'Education & Learning',
      subdomains: [
        'Tutoring',
        'Exam Preparation',
        'Academic Writing',
        'Paper Summarization',
        'Language Learning',
        'Lesson Planning',
      ],
      tasks: [
        'Analyze textbook PDF',
        'Study exam material',
        'Generate lesson plan',
        'Summarize research paper',
        'Practice spoken language',
        'Citation management',
      ],
      capabilities: [
        'Document Analysis',
        'PDF Summarization',
        'Tutoring Q&A',
        'Language Practice',
        'Academic Citation',
      ],
      categoryMapping: 'Research & RAG',
      keywords: [
        'study',
        'student',
        'college',
        'exam',
        'paper',
        'pdf',
        'textbook',
        'homework',
        'learn',
        'teacher',
        'lesson',
        'academic',
        'telugu',
      ],
    },
    {
      domain: 'Software & Technology',
      subdomains: [
        'Coding Assistants',
        'Agentic Coding',
        'Debugging',
        'Web Development',
        'DevOps & CI/CD',
        'No-Code/Low-Code',
        'APIs & Cloud',
      ],
      tasks: [
        'Write Python code',
        'Refactor code repository',
        'Debug terminal error',
        'Create web app',
        'Automate API workflows',
        'No-code app building',
      ],
      capabilities: [
        'Code Completion',
        'Multi-file Agent Composer',
        'Terminal Traceback Debugging',
        'Repository Indexing',
        'API Integration',
      ],
      categoryMapping: 'Agentic Coding',
      keywords: [
        'code',
        'coding',
        'python',
        'javascript',
        'react',
        'vs code',
        'cursor',
        'github',
        'developer',
        'software',
        'app',
        'bug',
        'debug',
        'ide',
        'no-code',
        'fullstack',
        'backend',
      ],
    },
    {
      domain: 'Research & Knowledge',
      subdomains: [
        'Academic Research',
        'Market Research',
        'Fact Checking',
        'Document RAG',
        'Knowledge Discovery',
        'Patent Research',
      ],
      tasks: [
        'Search recent AI research papers',
        'Fact check current news',
        'Analyze 100-page PDF',
        'Synthesize market trends',
        'Literature review',
      ],
      capabilities: [
        'Live Web Search',
        'Verified Citations',
        'Deep RAG',
        'PDF Vector Indexing',
        'Source Verification',
      ],
      categoryMapping: 'Research & RAG',
      keywords: [
        'research',
        'perplexity',
        'paper',
        'literature',
        'fact check',
        'citations',
        'sources',
        'notebooklm',
        '100-page',
        'pdf',
        'market research',
        'deep dive',
      ],
    },
    {
      domain: 'Data & Analytics',
      subdomains: [
        'Spreadsheet Automation',
        'Excel & CSV Analysis',
        'Data Visualization',
        'SQL & Databases',
        'Statistical Modeling',
        'Predictive Analytics',
      ],
      tasks: [
        'Analyze Excel CSV file',
        'Generate interactive charts',
        'Automate repetitive Excel work',
        'SQL query optimization',
        'Statistical regression',
      ],
      capabilities: [
        'Python Sandbox Execution',
        'Chart Rendering',
        'CSV Data Ingestion',
        'Spreadsheet Processing',
        'SQL Querying',
      ],
      categoryMapping: 'Data Analysis',
      keywords: [
        'excel',
        'csv',
        'data',
        'charts',
        'graph',
        'spreadsheet',
        'pandas',
        'statistics',
        'sql',
        'analysis',
        'julius',
        'visualize',
      ],
    },
    {
      domain: 'Business',
      subdomains: [
        'Process Optimization',
        'Customer Feedback Analysis',
        'Business Strategy',
        'Lead Routing',
        'Operations Automation',
        'Project Management',
      ],
      tasks: [
        'Analyze customer review complaints',
        'Automate lead routing',
        'Summarize meeting notes',
        'Strategic business analysis',
        'Process mapping',
      ],
      capabilities: [
        'Customer Sentiment Analysis',
        'Meeting Summarization',
        'Workflow Automation',
        'Decision Support',
      ],
      categoryMapping: 'Automation',
      keywords: [
        'business',
        'customer reviews',
        'complaints',
        'operations',
        'strategy',
        'lead',
        'management',
        'work',
        'status report',
        'sales',
        'crm',
      ],
    },
    {
      domain: 'Marketing',
      subdomains: [
        'SEO Copywriting',
        'Social Media Content',
        'Email Marketing',
        'Brand Strategy',
        'Customer Research',
      ],
      tasks: [
        'Write blog post',
        'Generate social media copy',
        'SEO keyword research',
        'Create email campaign',
      ],
      capabilities: ['SEO Writing', 'Copy Generation', 'Content Planning'],
      categoryMapping: 'Reasoning & Writing',
      keywords: [
        'marketing',
        'seo',
        'blog',
        'social media',
        'copywriting',
        'campaign',
        'email',
        'content',
      ],
    },
    {
      domain: 'Design & Creative',
      subdomains: [
        'Graphic Design',
        'UI/UX Mockups',
        'Concept Art',
        '3D & Illustration',
        'Branding',
      ],
      tasks: [
        'Generate marketing images',
        'Create UI design mockups',
        'Concept art creation',
        'Brand logo ideas',
      ],
      capabilities: [
        'Photorealistic Image Generation',
        'Inpainting & Style Transfer',
        'UI Vector Drafting',
      ],
      categoryMapping: 'Image & Vision',
      keywords: [
        'image',
        'design',
        'photo',
        'picture',
        'midjourney',
        'art',
        'graphic',
        'logo',
        'ui',
        'ux',
        'concept art',
        'canva',
        'render',
      ],
    },
    {
      domain: 'Video',
      subdomains: [
        'Text-to-Video',
        'Image-to-Video Motion',
        'Video Editing',
        'Avatars',
        'Short-form Video',
      ],
      tasks: [
        'Create short AI video clips',
        'Animate image to video',
        'Add video subtitles',
        'Generate product video teasers',
      ],
      capabilities: [
        'Cinematic Video Generation',
        'Camera Motion Control',
        'Video Inpainting',
        'Avatar Synthesis',
      ],
      categoryMapping: 'Video',
      keywords: [
        'video',
        'animation',
        'movie',
        'reels',
        'youtube',
        'short video',
        'runway',
        'avatar',
        'motion',
        'teasers',
      ],
    },
    {
      domain: 'Audio & Voice',
      subdomains: [
        'Text-to-Speech',
        'Speech-to-Text',
        'Voice Cloning',
        'Telugu & Regional Voice',
        'Audio Editing',
        'Podcasting',
      ],
      tasks: [
        'Telugu voice generation',
        'Generate podcast audio summary',
        'Transcribe meeting audio',
        'Text to speech voiceover',
      ],
      capabilities: [
        'Text-to-Speech',
        'Voice Cloning',
        'Multilingual Audio',
        'Audio Transcription',
      ],
      categoryMapping: 'Multi-Modal',
      keywords: [
        'voice',
        'audio',
        'telugu',
        'speech',
        'text to speech',
        'podcast',
        'transcribe',
        'dubbing',
        'sound',
      ],
    },
    {
      domain: 'Health & Wellness',
      subdomains: [
        'Medical Research',
        'Clinical Documentation',
        'Patient Communication',
        'Health Education',
        'Wellness Coaching',
      ],
      tasks: [
        'Medical research paper lookup',
        'Clinical document summarization',
        'Wellness tracking insights',
      ],
      capabilities: [
        'Medical Literature Search',
        'Clinical Summarization',
        'Health Knowledge Retrieval',
      ],
      categoryMapping: 'Research & RAG',
      keywords: [
        'health',
        'medical',
        'doctor',
        'clinical',
        'patient',
        'wellness',
        'medicine',
        'hospital',
      ],
    },
    {
      domain: 'Finance',
      subdomains: [
        'Financial Analysis',
        'Personal Finance',
        'Bookkeeping',
        'Investment Research',
        'Algorithmic Trading',
      ],
      tasks: [
        'Financial model building',
        'Analyze stock earnings report',
        'Budget planning',
        'Expense tracking',
      ],
      capabilities: ['Financial Data Processing', 'Earnings Ingestion', 'Budget Modeling'],
      categoryMapping: 'Data Analysis',
      keywords: [
        'finance',
        'financial',
        'accounting',
        'budget',
        'stock',
        'investment',
        'earnings',
        'banking',
      ],
    },
    {
      domain: 'Legal',
      subdomains: [
        'Contract Analysis',
        'Legal Research',
        'Compliance Review',
        'IP & Patent Filing',
      ],
      tasks: ['Analyze contract clauses', 'Legal document auditing', 'Patent search'],
      capabilities: ['Contract Clause Analysis', 'Legal Retrieval', 'Compliance Auditing'],
      categoryMapping: 'Research & RAG',
      keywords: [
        'legal',
        'contract',
        'law',
        'compliance',
        'clause',
        'lawyer',
        'attorney',
        'patent',
      ],
    },
    {
      domain: 'HR & Recruitment',
      subdomains: [
        'Resume Screening',
        'Candidate Sourcing',
        'Employee Onboarding',
        'Performance Review',
      ],
      tasks: [
        'Screen resume applications',
        'Draft job descriptions',
        'Automate onboarding workflows',
      ],
      capabilities: ['Resume Parsing', 'Candidate Matching', 'HR Workflow Automation'],
      categoryMapping: 'Automation',
      keywords: [
        'hr',
        'recruitment',
        'hiring',
        'resume',
        'candidate',
        'interview',
        'onboarding',
        'talent',
      ],
    },
    {
      domain: 'Real Estate',
      subdomains: [
        'Property Valuation',
        'Virtual Staging',
        'Lease Auditing',
        'Real Estate Marketing',
      ],
      tasks: [
        'Generate virtual property tours',
        'Audit lease agreements',
        'Real estate listing copy',
      ],
      capabilities: [
        'Virtual Staging Synthesis',
        'Contract Auditing',
        'Property Listing Generation',
      ],
      categoryMapping: 'Image & Vision',
      keywords: [
        'real estate',
        'property',
        'housing',
        'lease',
        'tenant',
        'mortgage',
        'listing',
        'realtor',
      ],
    },
    {
      domain: 'Engineering',
      subdomains: ['CAD Design', 'Finite Element Analysis', 'PCB Design', 'Embedded Systems'],
      tasks: ['Generate CAD models', 'Circuit schematic review', 'Engineering calculation helper'],
      capabilities: ['CAD Script Generation', 'Schematic Inspection', 'Technical Math Solving'],
      categoryMapping: 'Agentic Coding',
      keywords: [
        'engineering',
        'cad',
        'circuit',
        'mechanical',
        'electrical',
        'civil',
        'schematic',
        'pcb',
      ],
    },
    {
      domain: 'Science',
      subdomains: [
        'Bioinformatics',
        'Chemical Synthesis',
        'Physics Simulation',
        'Lab Data Analysis',
      ],
      tasks: [
        'Protein structure analysis',
        'Chemical reaction prediction',
        'Genomic sequence analysis',
      ],
      capabilities: ['Bioinformatics Processing', 'Chemical Reaction Modeling', 'Data Synthesis'],
      categoryMapping: 'Data Analysis',
      keywords: [
        'science',
        'biology',
        'chemistry',
        'physics',
        'lab',
        'genomics',
        'protein',
        'scientific',
      ],
    },
    {
      domain: 'Government & GovTech',
      subdomains: [
        'Public Policy Research',
        'Citizen Services',
        'Grant Writing',
        'Regulatory Compliance',
      ],
      tasks: [
        'Draft policy briefing memo',
        'Write government grant proposal',
        'Citizen inquiry automation',
      ],
      capabilities: ['Policy Synthesis', 'Grant Writing Assistance', 'Public Record Querying'],
      categoryMapping: 'Reasoning & Writing',
      keywords: [
        'government',
        'govtech',
        'policy',
        'grant',
        'public sector',
        'civic',
        'regulation',
        'municipal',
      ],
    },
    {
      domain: 'Travel & Hospitality',
      subdomains: [
        'Itinerary Planning',
        'Hotel & Flight Optimization',
        'Guest Concierge',
        'Destination Guides',
      ],
      tasks: [
        'Create travel itinerary',
        'Automate guest support responses',
        'Local destination research',
      ],
      capabilities: [
        'Itinerary Generation',
        'Conversational Concierge',
        'Local Knowledge Retrieval',
      ],
      categoryMapping: 'Reasoning & Writing',
      keywords: [
        'travel',
        'hospitality',
        'hotel',
        'flight',
        'itinerary',
        'vacation',
        'tourism',
        'concierge',
      ],
    },
    {
      domain: 'Retail & E-commerce',
      subdomains: [
        'Product Catalog Management',
        'Customer Support Bots',
        'Price Intelligence',
        'Visual Search',
      ],
      tasks: [
        'Generate e-commerce product descriptions',
        'Automate customer refund tickets',
        'Competitor price monitoring',
      ],
      capabilities: [
        'Product Copy Generation',
        'Visual Product Matching',
        'E-commerce Bot Response',
      ],
      categoryMapping: 'Automation',
      keywords: [
        'retail',
        'e-commerce',
        'store',
        'shopify',
        'amazon',
        'product description',
        'checkout',
        'merchant',
      ],
    },
    {
      domain: 'Manufacturing',
      subdomains: [
        'Supply Chain Optimization',
        'Quality Inspection',
        'Predictive Maintenance',
        'Inventory Tracking',
      ],
      tasks: [
        'Predict machine maintenance schedules',
        'Visual defect inspection',
        'Supply chain bottleneck analysis',
      ],
      capabilities: ['Visual Defect Detection', 'Predictive Analytics', 'Supply Chain Modeling'],
      categoryMapping: 'Data Analysis',
      keywords: [
        'manufacturing',
        'factory',
        'supply chain',
        'inventory',
        'assembly',
        'quality control',
        'machinery',
      ],
    },
    {
      domain: 'Agriculture',
      subdomains: [
        'Crop Disease Diagnosis',
        'Yield Prediction',
        'Precision Farming',
        'Soil Analysis',
      ],
      tasks: [
        'Diagnose crop leaf disease from photo',
        'Predict harvest yield',
        'Soil health analysis',
      ],
      capabilities: ['Agricultural Image Diagnosis', 'Weather & Crop Yield Modeling'],
      categoryMapping: 'Image & Vision',
      keywords: [
        'agriculture',
        'farm',
        'farming',
        'crop',
        'soil',
        'harvest',
        'fertilizer',
        'agritech',
      ],
    },
    {
      domain: 'Media & Journalism',
      subdomains: [
        'Investigative Reporting',
        'Article Summarization',
        'News Aggregation',
        'Fact Checking',
      ],
      tasks: [
        'Verify news source claims',
        'Transcribe interview audio',
        'Summarize press releases',
      ],
      capabilities: ['Audio Transcription', 'Fact Verification', 'News Ingestion'],
      categoryMapping: 'Research & RAG',
      keywords: [
        'media',
        'journalism',
        'news',
        'press',
        'interview',
        'article',
        'reporting',
        'headline',
      ],
    },
    {
      domain: 'Communication & Languages',
      subdomains: ['Translation', 'Localization', 'Speech-to-Speech Translation', 'Subtitling'],
      tasks: [
        'Translate document into Telugu',
        'Generate bi-lingual video subtitles',
        'Real-time conversation translation',
      ],
      capabilities: ['Multilingual Translation', 'Subtitling', 'Speech-to-Speech Translation'],
      categoryMapping: 'Multi-Modal',
      keywords: [
        'translation',
        'language',
        'translate',
        'subtitles',
        'multilingual',
        'telugu',
        'hindi',
        'spanish',
      ],
    },
    {
      domain: 'Personal Productivity',
      subdomains: [
        'Task Management',
        'Email Triage',
        'Calendar Scheduling',
        'Personal Note Taking',
      ],
      tasks: ['Organize daily todo list', 'Draft email response', 'Synthesize daily meeting notes'],
      capabilities: ['Email Drafting', 'Task Extraction', 'Personal Knowledge Management'],
      categoryMapping: 'Reasoning & Writing',
      keywords: [
        'productivity',
        'personal',
        'todo',
        'notes',
        'calendar',
        'schedule',
        'routine',
        'time management',
      ],
    },
    {
      domain: 'Creator Economy',
      subdomains: [
        'YouTube Automation',
        'Podcast Production',
        'Thumbnail Generation',
        'Shorts & Reels Creation',
      ],
      tasks: [
        'Create YouTube video script',
        'Generate eye-catching thumbnail',
        'Edit short video clip',
      ],
      capabilities: ['Script Writing', 'Thumbnail Image Generation', 'Short Video Editing'],
      categoryMapping: 'Video',
      keywords: [
        'creator',
        'youtube',
        'podcast',
        'influencer',
        'thumbnail',
        'tiktok',
        'reels',
        'content creator',
      ],
    },
    {
      domain: 'Architecture & Construction',
      subdomains: ['Architectural Design', 'Floor Planning', '3D Visualization', 'Rendering'],
      tasks: ['Design a house outline', 'Floor plan rendering', 'Architectural 3D concept'],
      capabilities: ['3D Floor Plan Rendering', 'Architectural Concept Synthesis'],
      categoryMapping: 'Image & Vision',
      keywords: [
        'house',
        'architecture',
        'floor plan',
        'building',
        'construction',
        'home design',
        'render 3d',
      ],
    },
    {
      domain: 'Automotive',
      subdomains: ['Autonomous Vehicle Systems', 'Vehicle Telematics', 'Connected Car AI'],
      tasks: ['Vehicle diagnostic troubleshooting', 'Autonomous sensor data analysis'],
      capabilities: ['Telematics Data Processing', 'Diagnostic Guidance'],
      categoryMapping: 'Data Analysis',
      keywords: ['automotive', 'car', 'vehicle', 'driving', 'ev', 'telematics', 'auto'],
    },
    {
      domain: 'Sports',
      subdomains: ['Athlete Performance Analytics', 'Game Video Analysis', 'Sports Coaching'],
      tasks: ['Analyze match strategy video', 'Track athlete fitness telemetry'],
      capabilities: ['Video Movement Tracking', 'Sports Statistical Modeling'],
      categoryMapping: 'Video',
      keywords: [
        'sports',
        'athlete',
        'coaching',
        'fitness',
        'game',
        'football',
        'cricket',
        'performance',
      ],
    },
    {
      domain: 'Fashion',
      subdomains: ['Virtual Try-On', 'Apparel Design', 'Trend Forecasting'],
      tasks: ['Generate virtual clothing try-on', 'Forecast seasonal fashion trends'],
      capabilities: ['Virtual Apparel Rendering', 'Trend Analysis'],
      categoryMapping: 'Image & Vision',
      keywords: ['fashion', 'apparel', 'clothing', 'style', 'outfit', 'trend', 'wear'],
    },
    {
      domain: 'Food & Restaurants',
      subdomains: ['Recipe Generation', 'Menu Optimization', 'Kitchen Operations'],
      tasks: ['Generate custom dietary recipes', 'Calculate food cost margins'],
      capabilities: ['Recipe Synthesis', 'Menu Cost Analysis'],
      categoryMapping: 'Reasoning & Writing',
      keywords: ['food', 'restaurant', 'recipe', 'cooking', 'chef', 'menu', 'dining'],
    },
    {
      domain: 'Nonprofit & Social Impact',
      subdomains: ['Donor Management', 'Impact Reporting', 'Grant Writing'],
      tasks: ['Draft donor campaign letter', 'Synthesize social impact metrics'],
      capabilities: ['Grant Proposal Generation', 'Impact Report Synthesis'],
      categoryMapping: 'Reasoning & Writing',
      keywords: ['nonprofit', 'social impact', 'donor', 'charity', 'ngo', 'volunteer', 'cause'],
    },
    {
      domain: 'Career & Professional Development',
      subdomains: ['Resume Building', 'Interview Prep', 'Skill Gap Analysis', 'Portfolio Creation'],
      tasks: ['Practice mock AI job interview', 'Optimize resume for ATS', 'Identify skill gap'],
      capabilities: ['Mock Interview Q&A', 'Resume Analysis', 'Career Guidance'],
      categoryMapping: 'Reasoning & Writing',
      keywords: [
        'career',
        'resume',
        'job',
        'interview',
        'portfolio',
        'salary',
        'promotion',
        'skills',
      ],
    },
    {
      domain: 'Security & Risk',
      subdomains: [
        'Cybersecurity Auditing',
        'Vulnerability Scanning',
        'Threat Intelligence',
        'Fraud Detection',
      ],
      tasks: [
        'Audit code for security vulnerabilities',
        'Analyze suspicious network logs',
        'Fraud detection',
      ],
      capabilities: ['Static Code Security Auditing', 'Log Anomaly Detection'],
      categoryMapping: 'Agentic Coding',
      keywords: [
        'security',
        'cybersecurity',
        'vulnerability',
        'hack',
        'audit',
        'threat',
        'fraud',
        'risk',
      ],
    },
  ];

  public static getTaxonomy(): DomainTaxonomyNode[] {
    return this.taxonomy;
  }

  /**
   * Infer domains, subdomains, tasks, and capabilities from a natural language query
   */
  public static inferDomainFromQuery(query: string): {
    matchedDomains: string[];
    matchedSubdomains: string[];
    matchedTasks: string[];
    matchedCapabilities: string[];
    primaryCategory: TaskCategory;
  } {
    const q = query.toLowerCase();
    const matchedDomains: string[] = [];
    const matchedSubdomains: string[] = [];
    const matchedTasks: string[] = [];
    const matchedCapabilities: string[] = [];
    let bestCategoryMatch: TaskCategory = 'Reasoning & Writing';
    let maxKeywordScore = 0;

    for (const node of this.taxonomy) {
      let score = 0;
      for (const kw of node.keywords) {
        if (q.includes(kw)) score += 3;
      }
      for (const sub of node.subdomains) {
        if (q.includes(sub.toLowerCase())) {
          score += 5;
          matchedSubdomains.push(sub);
        }
      }
      for (const task of node.tasks) {
        const words = task.toLowerCase().split(' ');
        if (words.some((w) => w.length > 3 && q.includes(w))) {
          score += 2;
          matchedTasks.push(task);
        }
      }

      if (score > 0) {
        matchedDomains.push(node.domain);
        matchedCapabilities.push(...node.capabilities);
        if (score > maxKeywordScore) {
          maxKeywordScore = score;
          bestCategoryMatch = node.categoryMapping;
        }
      }
    }

    // Default fallbacks if no explicit keywords matched
    if (matchedDomains.length === 0) {
      if (q.includes('ai') || q.includes('tool') || q.includes('help')) {
        matchedDomains.push('Personal Productivity', 'Business & Operations');
      } else {
        matchedDomains.push('Education & Learning');
      }
    }

    return {
      matchedDomains: Array.from(new Set(matchedDomains)),
      matchedSubdomains: Array.from(new Set(matchedSubdomains)),
      matchedTasks: Array.from(new Set(matchedTasks)),
      matchedCapabilities: Array.from(new Set(matchedCapabilities)),
      primaryCategory: bestCategoryMatch,
    };
  }

  /**
   * Extensible registration for new dynamic domains discovered from backend feeds
   */
  public static registerDynamicDomain(domainNode: DomainTaxonomyNode): void {
    const exists = this.taxonomy.some(
      (t) => t.domain.toLowerCase() === domainNode.domain.toLowerCase()
    );
    if (!exists) {
      this.taxonomy.push(domainNode);
    }
  }

  public static registerDomain(domainNode: Partial<DomainTaxonomyNode> & { domain: string }): void {
    const fullNode: DomainTaxonomyNode = {
      domain: domainNode.domain,
      subdomains: domainNode.subdomains || [],
      tasks: domainNode.tasks || [],
      capabilities: domainNode.capabilities || [],
      categoryMapping: domainNode.categoryMapping || 'Automation',
      keywords: domainNode.keywords || domainNode.domain.toLowerCase().split(' '),
    };
    this.registerDynamicDomain(fullNode);
  }

  /**
   * 13 Canonical Domain Categories for Structured Tool Discovery
   * Phase 3 Build Plan requirement: Organize AI tools into 13 meaningful domain categories.
   */
  public static readonly CANONICAL_DOMAINS: ReadonlyArray<
    Omit<DomainCard, 'tools' | 'totalTools' | 'hasFreeTier'>
  > = [
    {
      id: 'video-editing',
      title: 'Video Editing & Generation',
      description:
        'Cinematic video generation, timeline editing, automatic subtitling, and camera motion controls.',
      category: 'Video',
      keyCapabilities: [
        'Cinematic Video Generation',
        'Camera Motion Control',
        'Timeline Video Editing',
        'Video Inpainting',
        'Automatic Subtitling',
      ],
      subdomains: [
        'Text-to-Video',
        'Image-to-Video Motion',
        'Timeline Video Editing',
        'Subtitling',
        'Avatars',
      ],
      targetAudience: 'both',
      icon: 'Video',
    },
    {
      id: 'data-analytics',
      title: 'Data Analytics & Intelligence',
      description:
        'Natural language tabular data analysis, automated regression modeling, interactive chart generation, and SQL querying.',
      category: 'Data Analysis',
      keyCapabilities: [
        'Python Sandbox Execution',
        'Chart Rendering',
        'CSV Data Ingestion',
        'Statistical Modeling',
        'SQL Generation',
      ],
      subdomains: [
        'Excel & CSV Analysis',
        'Data Visualization',
        'Statistical Modeling',
        'SQL & Databases',
        'Predictive Analytics',
      ],
      targetAudience: 'both',
      icon: 'BarChart2',
    },
    {
      id: 'graphic-design',
      title: 'Graphic Design & Visual Arts',
      description:
        'Photorealistic image generation, UI/UX concept mockups, vector asset generation, inpainting, and branding.',
      category: 'Image & Vision',
      keyCapabilities: [
        'Photorealistic Image Generation',
        'Inpainting & Style Transfer',
        'UI Vector Drafting',
        'Concept Art Synthesis',
        'Background Removal',
      ],
      subdomains: [
        'Graphic Design',
        'UI/UX Mockups',
        'Concept Art',
        '3D & Illustration',
        'Branding & Social Assets',
      ],
      targetAudience: 'both',
      icon: 'Palette',
    },
    {
      id: 'reasoning-writing',
      title: 'Reasoning & Long-Form Writing',
      description:
        'Advanced cognitive reasoning, academic literature synthesis, contextual thesis drafting, and multilingual paper writing.',
      category: 'Reasoning & Writing',
      keyCapabilities: [
        'Chain-of-Thought Reasoning',
        'Academic Writing',
        'Contextual Synthesis',
        'Multilingual Drafting',
      ],
      subdomains: [
        'Academic Writing',
        'Document Synthesis',
        'Thesis Drafting',
        'Multilingual Text',
      ],
      targetAudience: 'both',
      icon: 'BookOpen',
    },
    {
      id: 'agentic-coding',
      title: 'Agentic Coding & Software Engineering',
      description:
        'Repository-wide code comprehension, automated test authoring, multi-file code editing, and full-stack scaffolding.',
      category: 'Agentic Coding',
      keyCapabilities: [
        'Multi-file Agent Composer',
        'Terminal Traceback Debugging',
        'Code Completion',
        'Component Scaffolding',
      ],
      subdomains: [
        'Coding Assistants',
        'Agentic Coding',
        'Debugging',
        'Web Development',
        'DevOps & CI/CD',
      ],
      targetAudience: 'both',
      icon: 'Code',
    },
    {
      id: 'research-rag',
      title: 'Research & Grounded Citations',
      description:
        'Real-time web-grounded research, academic document indexing, verified citations, and zero-hallucination paper summarization.',
      category: 'Research & RAG',
      keyCapabilities: [
        'Live Web Search',
        'Verified Citations',
        'Deep Document RAG',
        'PDF Vector Indexing',
      ],
      subdomains: [
        'Academic Research',
        'Market Research',
        'Fact Checking',
        'Document RAG',
        'Knowledge Discovery',
      ],
      targetAudience: 'both',
      icon: 'Search',
    },
    {
      id: 'presentation',
      title: 'Presentation & Pitch Deck Generation',
      description:
        'One-click structured presentation generation, visual layout formatting, interactive slides, and executive deck drafting.',
      category: 'Presentation',
      keyCapabilities: [
        'Automated Slide Layouts',
        'Visual Presentation Synthesis',
        'Executive Pitch Decks',
        'Interactive Embeds',
      ],
      subdomains: [
        'Slide Deck Generation',
        'Investor Decks',
        'Visual Outlines',
        'Interactive Slides',
      ],
      targetAudience: 'both',
      icon: 'Layers',
    },
    {
      id: 'automation',
      title: 'Workflow Automation & Integration',
      description:
        'Visual multi-step API integration, conditional event routing, trigger-based workflow orchestration, and SaaS connectors.',
      category: 'Automation',
      keyCapabilities: [
        'Multi-step Webhook Routing',
        'SaaS App Integration',
        'Data Transformation Pipelines',
        'Scheduled Jobs',
      ],
      subdomains: [
        'Process Optimization',
        'Operations Automation',
        'API Workflows',
        'Event Triggers',
      ],
      targetAudience: 'both',
      icon: 'Zap',
    },
    {
      id: 'audio-voice',
      title: 'Audio & Voice Synthesis',
      description:
        'Natural voice cloning, multilingual text-to-speech, high-accuracy audio transcription, and podcast production.',
      category: 'Multi-Modal',
      keyCapabilities: [
        'Multilingual Text-to-Speech',
        'Voice Cloning',
        'Audio Transcription',
        'Audio Restoration',
      ],
      subdomains: [
        'Text-to-Speech',
        'Speech-to-Text',
        'Voice Cloning',
        'Multilingual Dubbing',
        'Podcasting',
      ],
      targetAudience: 'both',
      icon: 'Volume2',
    },
    {
      id: 'business-operations',
      title: 'Business Operations & Strategy',
      description:
        'Executive decision support, meeting transcript intelligence, operational workflow mapping, and process optimization.',
      category: 'Automation',
      keyCapabilities: [
        'Meeting Summarization',
        'Decision Support',
        'Workflow Mapping',
        'Action Item Extraction',
      ],
      subdomains: [
        'Operations Management',
        'Business Strategy',
        'Meeting Intelligence',
        'Executive Backlog',
      ],
      targetAudience: 'entrepreneur',
      icon: 'Briefcase',
    },
    {
      id: 'marketing-growth',
      title: 'Marketing & Growth Content',
      description:
        'Audience targeting copy, high-converting social media generation, SEO keyword optimization, and email campaigns.',
      category: 'Reasoning & Writing',
      keyCapabilities: [
        'SEO Copywriting',
        'Campaign Drafting',
        'Social Content Strategy',
        'Conversion Optimization',
      ],
      subdomains: ['SEO Copywriting', 'Social Media Content', 'Email Marketing', 'Brand Voice'],
      targetAudience: 'both',
      icon: 'Send',
    },
    {
      id: 'health-medical',
      title: 'Health & Clinical Research',
      description:
        'Clinical literature search, medical documentation review, biomedical data synthesis, and evidence summarization.',
      category: 'Research & RAG',
      keyCapabilities: [
        'Biomedical Literature Search',
        'Clinical Summarization',
        'Evidence Extraction',
        'PubMed Grounding',
      ],
      subdomains: [
        'Medical Research',
        'Clinical Documentation',
        'Biomedical RAG',
        'Health Knowledge',
      ],
      targetAudience: 'both',
      icon: 'Activity',
    },
    {
      id: 'legal-compliance',
      title: 'Legal & Contract Analysis',
      description:
        'Automated contract clause extraction, regulatory compliance review, IP filing assistance, and legal document auditing.',
      category: 'Research & RAG',
      keyCapabilities: [
        'Contract Clause Analysis',
        'Regulatory Compliance Auditing',
        'Legal Retrieval',
        'Redlining Suggestions',
      ],
      subdomains: ['Contract Analysis', 'Clause Extraction', 'Compliance Review', 'Risk Flagging'],
      targetAudience: 'both',
      icon: 'Shield',
    },
  ];

  /**
   * Returns all 13 canonical domain cards populated with active, verified tools from the catalog.
   * Strict invariant: Only active and verified tools are included (unverified/discovered/rejected suppressed).
   */
  public static getThirteenDomainCards(allTools: AITool[] = []): DomainCard[] {
    const verifiedTools = allTools.filter(
      (t) =>
        t.activeStatus &&
        t.verificationStatus !== 'UNVERIFIED' &&
        t.verificationStatus !== 'DISCOVERED' &&
        t.verificationStatus !== 'REJECTED' &&
        t.verificationStatus !== 'PENDING_VERIFICATION'
    );

    return this.CANONICAL_DOMAINS.map((domainMeta) => {
      const matchingTools = verifiedTools.filter((t) => {
        // Direct category mapping match
        const matchesCategory = t.category === domainMeta.category;
        // Direct domain array match
        const matchesDomain = (t.domains || []).some(
          (d) =>
            d.toLowerCase().includes(domainMeta.id) ||
            d.toLowerCase().includes(domainMeta.title.toLowerCase()) ||
            domainMeta.title.toLowerCase().includes(d.toLowerCase())
        );
        // Explicit domain ID match in subdomains or task mappings
        const matchesTaskOrSub =
          (t.subdomains || []).some((s) =>
            domainMeta.subdomains.some((ds) => ds.toLowerCase() === s.toLowerCase())
          ) ||
          (t.taskMappings || []).some((tm) =>
            domainMeta.keyCapabilities.some((kc) => kc.toLowerCase().includes(tm.toLowerCase()))
          );

        return matchesCategory || matchesDomain || matchesTaskOrSub;
      });

      // Deduplicate tools within this card
      const uniqueToolsMap = new Map<string, (typeof matchingTools)[0]>();
      for (const t of matchingTools) {
        if (!uniqueToolsMap.has(t.id)) {
          uniqueToolsMap.set(t.id, t);
        }
      }
      const uniqueTools = Array.from(uniqueToolsMap.values());

      const formattedTools = uniqueTools.map((t) => ({
        id: t.id,
        name: t.name,
        provider: t.provider,
        description: t.shortDescription || t.description,
        capabilities: t.capabilities || [],
        officialWebsite: t.officialWebsite || t.websiteUrl || '',
        pricingSummary: t.pricingDetails?.summary || t.pricing || 'Free tier available',
        pricingType: t.pricingDetails?.type || 'FREEMIUM',
        freeTierAvailable: Boolean(t.pricingDetails?.freeTierAvailable ?? true),
        skillLevel: t.skillLevel || 'Beginner',
        marketTier: t.marketTier ?? null,
        pricingSourceUrl: t.pricingSourceUrl,
        pricingVerifiedAt: t.pricingVerifiedAt,
        lastVerifiedAt: t.pricingDetails?.lastVerifiedAt || t.lastVerifiedAt || '2026-11',
      }));

      return {
        ...domainMeta,
        tools: formattedTools,
        totalTools: formattedTools.length,
        hasFreeTier: formattedTools.some((t) => t.freeTierAvailable),
      };
    });
  }

  public static readonly DOMAIN_ICON_MAP: Record<string, string> = {
    'Education & Learning': 'BookOpen',
    'Software & Technology': 'Code',
    'Research & Knowledge': 'Compass',
    'Data & Analytics': 'BarChart2',
    Business: 'Briefcase',
    Marketing: 'Send',
    'Design & Creative': 'Palette',
    Video: 'Video',
    'Audio & Voice': 'Volume2',
    'Health & Wellness': 'Activity',
    Finance: 'DollarSign',
    Legal: 'Shield',
    'HR & Recruitment': 'Users',
    'Real Estate': 'Home',
    Engineering: 'Cpu',
    Science: 'Atom',
    'Government & GovTech': 'Landmark',
    'Travel & Hospitality': 'Plane',
    'Retail & E-commerce': 'ShoppingBag',
    Manufacturing: 'Factory',
    Agriculture: 'Sprout',
    'Media & Journalism': 'Newspaper',
    'Communication & Languages': 'Globe',
    'Personal Productivity': 'Zap',
    'Creator Economy': 'Sparkles',
    'Architecture & Construction': 'Building',
    Automotive: 'Car',
    Sports: 'Trophy',
    Fashion: 'Shirt',
    'Food & Restaurants': 'Utensils',
    'Nonprofit & Social Impact': 'Heart',
    'Career & Professional Development': 'GraduationCap',
    'Security & Risk': 'Lock',
  };

  public static readonly DOMAIN_DESCRIPTION_MAP: Record<string, string> = {
    'Education & Learning':
      'AI tutoring, academic writing, research paper summarization, and exam preparation.',
    'Software & Technology':
      'Agentic coding, multi-file refactoring, code review, debugging, and terminal workflows.',
    'Research & Knowledge':
      'Deep academic literature discovery, semantic paper search, fact-checking, and citation analysis.',
    'Data & Analytics':
      'Tabular data analysis, automated regression modeling, interactive charts, and SQL querying.',
    Business:
      'Executive decision support, pitch decks, workflow orchestration, and competitive intelligence.',
    Marketing: 'Growth copywriting, SEO optimization, email campaigns, and audience engagement.',
    'Design & Creative':
      'Photorealistic image synthesis, vector art, UI mockups, and visual branding.',
    Video: 'Cinematic video generation, timeline editing, automatic subtitling, and AI avatars.',
    'Audio & Voice':
      'Voice cloning, studio speech synthesis, podcast editing, and music generation.',
    'Health & Wellness':
      'Clinical literature review, diagnostic assistance, symptom analysis, and wellness tracking.',
    Finance:
      'Financial modeling, portfolio analysis, automated accounting, and valuation synthesis.',
    Legal: 'Contract analysis, legal clause extraction, regulatory compliance, and risk auditing.',
    'HR & Recruitment':
      'Talent sourcing, resume parsing, candidate evaluation, and interview planning.',
    'Real Estate':
      'Property valuation, market comps, virtual staging, and architectural floorplans.',
    Engineering:
      'CAD design, structural simulation, thermal analysis, and embedded systems modeling.',
    Science: 'Molecular dynamics, bioinformatics, protein folding, and experimental simulation.',
    'Government & GovTech':
      'Civic services, policy analysis, public records retrieval, and constituent comms.',
    'Travel & Hospitality':
      'Itinerary planning, dynamic pricing, concierge bots, and guest sentiment analysis.',
    'Retail & E-commerce':
      'Product catalog tagging, recommendation engines, inventory forecasting, and pricing.',
    Manufacturing:
      'Predictive maintenance, supply chain optimization, and production defect detection.',
    Agriculture:
      'Crop yield prediction, satellite soil analysis, pest detection, and precision irrigation.',
    'Media & Journalism':
      'Fact-checking, automated news drafting, investigative journalism, and headline synthesis.',
    'Communication & Languages':
      'Real-time multilingual translation, cultural localization, and speech-to-speech chat.',
    'Personal Productivity':
      'Calendar scheduling, automated email triage, note-taking, and daily habit tracking.',
    'Creator Economy':
      'Thumbnail generation, YouTube script drafting, short-form clipping, and sponsorships.',
    'Architecture & Construction':
      'BIM modeling, generative architectural layouts, site safety, and cost estimation.',
    Automotive:
      'Autonomous driving perception, telemetry analysis, predictive maintenance, and EV routing.',
    Sports: 'Athletic performance analytics, video play breakdown, and game strategy modeling.',
    Fashion: 'Virtual try-on, trend forecasting, apparel pattern design, and sustainable supply.',
    'Food & Restaurants':
      'Recipe formulation, menu engineering, kitchen inventory, and food safety compliance.',
    'Nonprofit & Social Impact':
      'Grant proposal drafting, donor engagement, impact assessment, and volunteer routing.',
    'Career & Professional Development':
      'Mock interview simulation, resume tailoring, skill gap analysis, and career mapping.',
    'Security & Risk':
      'Static code security auditing, threat detection, log anomaly analysis, and fraud prevention.',
  };

  /**
   * Returns all 33 canonical domain cards populated with active, verified tools from the catalog.
   * Matches tools across categories, domains, subdomains, capabilities, and tasks.
   */
  public static getAllThirtyThreeDomainCards(allTools: AITool[] = []): DomainCard[] {
    const verifiedTools = allTools.filter(
      (t) =>
        t.activeStatus &&
        t.verificationStatus !== 'UNVERIFIED' &&
        t.verificationStatus !== 'DISCOVERED' &&
        t.verificationStatus !== 'REJECTED' &&
        t.verificationStatus !== 'PENDING_VERIFICATION'
    );

    return this.taxonomy.map((node) => {
      const nodeDomainLower = node.domain.toLowerCase();
      const slug = node.domain
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '');

      const matchingTools = verifiedTools.filter((t) => {
        // Direct category match
        const matchesCategory = t.category === node.categoryMapping;
        // Direct domain array match
        const matchesDomain = (t.domains || []).some((d: string) => {
          const dLower = d.toLowerCase();
          return (
            dLower === nodeDomainLower ||
            dLower.includes(nodeDomainLower) ||
            nodeDomainLower.includes(dLower) ||
            dLower.includes(slug)
          );
        });
        // Subdomain match
        const matchesSubdomain = (t.subdomains || []).some((s: string) =>
          node.subdomains.some((ds) => ds.toLowerCase() === s.toLowerCase())
        );
        // Tasks or capabilities match
        const matchesTaskOrCap =
          (t.taskMappings || []).some(
            (tm: string) =>
              node.capabilities.some((kc) => kc.toLowerCase().includes(tm.toLowerCase())) ||
              node.tasks.some((task) => task.toLowerCase().includes(tm.toLowerCase()))
          ) ||
          (t.capabilities || []).some((cap: string) =>
            node.capabilities.some((kc) => kc.toLowerCase() === cap.toLowerCase())
          );
        // Keywords match
        const matchesKeyword = (t.tags || []).some((tag: string) =>
          node.keywords.some((kw) => kw.toLowerCase() === tag.toLowerCase())
        );

        return (
          matchesDomain || matchesCategory || matchesSubdomain || matchesTaskOrCap || matchesKeyword
        );
      });

      // Deduplicate tools within this card
      const uniqueToolsMap = new Map<string, (typeof matchingTools)[0]>();
      for (const t of matchingTools) {
        if (!uniqueToolsMap.has(t.id)) {
          uniqueToolsMap.set(t.id, t);
        }
      }
      const uniqueTools = Array.from(uniqueToolsMap.values());

      const formattedTools = uniqueTools.map((t) => ({
        id: t.id,
        name: t.name,
        provider: t.provider,
        description: t.shortDescription || t.description,
        capabilities: t.capabilities || [],
        officialWebsite: t.officialWebsite || t.websiteUrl || '',
        pricingSummary: t.pricingDetails?.summary || t.pricing || 'Free tier available',
        pricingType: t.pricingDetails?.type || 'FREEMIUM',
        freeTierAvailable: Boolean(t.pricingDetails?.freeTierAvailable ?? true),
        skillLevel: t.skillLevel || 'Beginner',
        marketTier: t.marketTier ?? null,
        pricingSourceUrl: t.pricingSourceUrl,
        pricingVerifiedAt: t.pricingVerifiedAt,
        lastVerifiedAt: t.pricingDetails?.lastVerifiedAt || t.lastVerifiedAt || '2026-11',
      }));

      return {
        id: slug,
        title: node.domain,
        description:
          DomainTaxonomyService.DOMAIN_DESCRIPTION_MAP[node.domain] ||
          `AI tools and capabilities for ${node.domain}.`,
        category: node.categoryMapping,
        keyCapabilities: node.capabilities,
        subdomains: node.subdomains,
        targetAudience: 'both' as const,
        icon: DomainTaxonomyService.DOMAIN_ICON_MAP[node.domain] || 'Compass',
        tools: formattedTools,
        totalTools: formattedTools.length,
        hasFreeTier: formattedTools.some((t) => t.freeTierAvailable),
      };
    });
  }

  /**
   * Automatic primary recommendation for a domain card: the best market tier wins,
   * and catalog order breaks ties. Returns undefined when the domain has no tools.
   */
  public static pickPrimaryTool(
    card: DomainCard
  ): NonNullable<DomainCard['tools']>[number] | undefined {
    const tier = (tool: { marketTier?: MarketTier | null }) =>
      tool.marketTier ?? Number.MAX_SAFE_INTEGER;
    return [...(card.tools ?? [])].sort((a, b) => tier(a) - tier(b))[0];
  }

  /**
   * Resolves an arbitrary string (spec name, legacy synonym, or canonical ID) to a canonical domain ID.
   */
  public static resolveCanonicalDomainId(input: string): CanonicalDomainId | undefined {
    if (!input || typeof input !== 'string') return undefined;
    const normalized = input.trim().toLowerCase();
    return DOMAIN_SPEC_ALIASES[normalized];
  }

  /**
   * Retrieves canonical domain metadata by canonical ID or spec alias.
   */
  public static getCanonicalDomain(
    input: string
  ): (typeof DomainTaxonomyService.CANONICAL_DOMAINS)[number] | undefined {
    const resolvedId = this.resolveCanonicalDomainId(input);
    if (!resolvedId) return undefined;
    return this.CANONICAL_DOMAINS.find((d) => d.id === resolvedId);
  }
}

export const CANONICAL_DOMAINS = DomainTaxonomyService.CANONICAL_DOMAINS;
